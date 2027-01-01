import type { StoragePosition, FanPlacement } from './fit-state.ts'
import type { GpuInfo, Bounds } from './hardware.ts'
import type {
  FitState,
  ChassisInfo,
  ReportIssue,
  FitContext,
  GpuObstruction,
  Triple,
  MountedRadiator,
  GpuClearance,
  GpuPlacement,
} from './types.ts'
import { carrierBox, housingHit } from './optical.ts'

// Storage claims a physical seat before optional chassis hardware can be
// removed. A parent carrier owns every opening in its stack, even if empty.
const seats = (fit: Pick<FitState, 'storage'>) =>
  fit.storage?.positions?.filter((p) => p.group === 'chassis') || []
const reference = (bay: StoragePosition, limits: GpuObstruction) => limits.bays?.includes(bay.id.slice(5))
// Occupying an opening and removing its supporting tray are independent
// conflicts. Never let a hole-pattern exception override a removed owner.
const losesTray = (bay: StoragePosition, mount: { hide?: string[]; retain?: string[] }) =>
  !!bay.owner && !!mount.hide?.includes(bay.owner) && !mount.retain?.includes(bay.owner)
const fanFace = (bay: StoragePosition, fan: FanPlacement) =>
  losesTray(bay, fan) || bay.fanSlots?.includes(fan.id) || bay.donor?.fanSlots?.includes(fan.id)
// A rail can reserve an entire bank of alternative fan pitches while only
// the longer radiators reach the drive bay. A borrowed fan mount is always
// exclusive, even when the case has an explicit list of affected radiators.
const affected = (bay: StoragePosition, rail: MountedRadiator) =>
  losesTray(bay, rail) ||
  bay.donor?.fanSlots?.some((id) => rail.fanIds.includes(id)) ||
  (bay.rails ? bay.rails.includes(rail.id) : bay.fanSlots?.some((id) => rail.fanIds.includes(id)))
const owners = (busy: StoragePosition[], fit: Pick<FitState, 'storage'>) => [
  ...new Set(
    busy.map((b) =>
      b.taken === 'system'
        ? 'drive'
        : fit.storage.adapters?.some((a) => a.key === b.taken && a.spec?.row)
          ? 'bay'
          : 'second',
    ),
  ),
]
const names = (busy: StoragePosition[]) => busy.map((p) => p.label + '（' + p.by + '）').join('、')
const railParts = (rail: MountedRadiator) => [...rail.solids, ...rail.ports.flatMap((p) => p.collar || [])]
function housingOwners(fit: FitState, parts: Bounds[]) {
  return new Set(
    (fit.storage?.adapters || [])
      .filter((a) => !a.reason && a.spec && housingHit(carrierBox(a.spec, a.place), parts))
      .map((a) => a.key),
  )
}
const exceeds = (o: GpuObstruction, [length, width]: Triple) =>
  length > (o.length ?? Infinity) || width > (o.width ?? Infinity)
const excess = (o: GpuObstruction, [length, width]: Triple) =>
  [
    length > (o.length ?? Infinity) ? '卡长 ' + length + ' mm，限长 ' + o.length + ' mm' : '',
    width > (o.width ?? Infinity) ? '卡高 ' + width + ' mm，限高 ' + o.width + ' mm' : '',
  ]
    .filter(Boolean)
    .join('。')

// GPU size[1] is the board-to-panel dimension, called card width on
// some case drawings. Keep both original maxima on the immutable chassis.
export function gpuLimits(
  h: ChassisInfo,
  g: GpuInfo,
  fit: Pick<FitState, 'storage' | 'gpuMargin'> & { case?: FitState['case'] | GpuPlacement },
  unplaced: Set<string>,
  add: ReportIssue,
): GpuClearance & { length: number; width: number } {
  const registered = h.mounts?.gpu.obstructions
  if (!registered?.length) return { length: h.maxGpu, width: h.gpuH, removed: [] }
  const available = seats(fit)
  // A bare mounting wall is permanent. Only the installed drive protrudes
  // into the GPU envelope. Keep the original chassis reusable after removal.
  const parts = registered.flatMap((o) => {
    if (!o.driveDepth) return [o]
    const busy = available.filter((b) => b.taken && reference(b, o))
    if (!busy.length) return []
    const values = busy.map((b) => {
      const d = fit.storage.units.find((u) => u.key === b.taken)?.row?.info
      const depth = d?.height ?? d?.thickness
      return depth != null && depth > 0 ? Math.max(0, h.maxGpu - depth) : o.length!
    })
    return [{ ...o, length: +Math.min(...values).toFixed(3) }]
  })
  for (const o of parts) {
    if (!exceeds(o, g.size)) continue
    const busy = available.filter((b) => b.taken && reference(b, o))
    if (!busy.length) continue
    const roles = owners(busy, fit)
    unplaced.add('gpu')
    add(
      'bad',
      ['gpu', 'chassis', ...roles],
      o.label + ' 已占用',
      excess(o, g.size) +
        '。保留' +
        names(busy) +
        (o.driveDepth
          ? '。请将硬盘移至其他盘位或更换短卡。'
          : '。请先移动硬盘或转接架，再拆下' + o.label + '，也可更换显卡。'),
      h.manual,
      roles[0],
    )
  }
  const removed: GpuObstruction[] = [],
    limits = { length: h.maxGpu, width: h.gpuH, removed }
  for (const o of parts) {
    if (!o.driveDepth && !unplaced.has('gpu') && !unplaced.has('board') && exceeds(o, g.size)) removed.push(o)
    else
      for (const key of ['length', 'width'] as const)
        if (o[key] != null && o[key] < limits[key]) limits[key] = o[key]
  }
  fit.gpuMargin = +(limits.length - g.size[0]).toFixed(2)
  if (fit.case) fit.case.gpuClearance = limits
  return limits
}

export function occupiedRail(
  fit: FitState,
  rail: MountedRadiator,
  role: string,
  add: ReportIssue,
  url?: string,
) {
  const hits = housingOwners(fit, railParts(rail))
  const busy = seats(fit).filter((b) => b.taken && (affected(b, rail) || hits.has(b.taken)))
  if (!busy.length) return false
  const roles = owners(busy, fit)
  add(
    'bad',
    [role, 'chassis', ...roles],
    rail.label + ' 与盘位冲突',
    '保留' +
      names(busy) +
      '。' +
      (hits.size
        ? '冷排或接管与盘笼包络相交。请调整沿轨偏移、方向或安装位。'
        : '请改选冷排位置或先移走占用该处的设备。'),
    url,
    roles[0],
  )
  return true
}

export function occupiedFan(fit: FitState, fan: FanPlacement, add: ReportIssue, url?: string) {
  const hits = housingOwners(fit, [fan.box])
  const busy = seats(fit).filter((b) => b.taken && (fanFace(b, fan) || hits.has(b.taken)))
  if (!busy.length) return false
  const roles = owners(busy, fit)
  add(
    'bad',
    ['fan', 'chassis', ...roles],
    fan.label + ' 与盘位冲突',
    '保留' + names(busy) + '。请改选风扇位置或先移走占用该处的设备。',
    url,
    roles[0],
  )
  return true
}

// A failed loop, rejected GPU or stale saved rail must leave hardware
// visible, available to the picker and present in cable keepouts.
export function finishBayClearance({
  v,
  fit,
  unplaced,
  add,
}: Pick<FitContext, 'v' | 'fit' | 'unplaced' | 'add'>) {
  const c = fit.case
  if (!c) return
  const available = seats(fit)
  const cooling = unplaced.has('fan')
    ? []
    : c.fans.filter((f) => f.box).map((f) => ({ label: f.label, parts: [f.box] }))
  if (!unplaced.has('fan'))
    for (const b of available) {
      if (b.disabled) continue
      const conflicts = c.fans.filter((q) => fanFace(b, q)).map((q) => q.id)
      if (!conflicts.length) continue
      b.conflicts = conflicts
      b.blocked = conflicts[0]
      b.disabled = '已装风扇占用同一安装面'
    }
  const limits = c.gpuClearance
  if (v.chassis && v.gpu && limits?.removed.length && unplaced.has('gpu')) {
    const restored = gpuLimits(v.chassis, v.gpu, fit, unplaced, add)
    for (const [label, limit] of [
      ['卡长', restored.length],
      ['卡高', restored.width],
    ] as const) {
      const m = c.metrics.find((m) => m.key === 'gpu' && m.label === label)
      if (m) {
        m.limit = limit
        m.free = +(limit - m.used).toFixed(2)
        m.comment = ''
      }
    }
  }
  // A longer secondary card may need a removable cage that the main card
  // clears. Keep per-card limits separate and take the union only after
  // the PSU, fan and radiator checks have decided which cards can stay.
  const removals = new Map<string, { part: GpuObstruction; size: Triple; location?: string }>()
  if (v.gpu && !unplaced.has('gpu')) {
    for (const o of c.gpuClearance?.removed || []) removals.set(o.id, { part: o, size: v.gpu.size })
  }
  for (const unit of c.gpus || []) {
    if (unit.key === 'gpu' || unplaced.has(unit.assetKey)) continue
    const card = fit.expansion?.gpus?.find((g) => g.key === unit.key)
    if (!card?.place || !card.info?.size) continue
    for (const o of unit.gpuClearance?.removed || []) {
      if (!removals.has(o.id)) removals.set(o.id, { part: o, size: card.info.size, location: unit.location })
    }
  }
  if (c.gpus?.some((g) => g.key !== 'gpu')) c.gpuRemovals = Array.from(removals.values(), ({ part }) => part)
  for (const { part: o, size, location } of removals.values()) {
    add(
      'check',
      ['gpu', 'chassis', ...(o.bays?.length ? ['second'] : [])],
      '拆下' + o.label,
      (location ? location + ' · ' : '') +
        excess(o, size) +
        '。' +
        (o.note || '试装已取下该限位件及随附紧固件。'),
      v.chassis?.manual,
      'gpu',
    )
    for (const b of available)
      if (reference(b, o)) {
        b.disabled ||= o.label + ' 已为显卡拆下'
        b.blockedBy = 'gpu'
      }
  }
  for (const [role, rail] of [
    ['cooler', c.loop],
    ['gpu', c.gpuLoop],
  ] as const) {
    if (!rail || unplaced.has(role)) continue
    cooling.push({ label: rail.label, parts: railParts(rail) })
    for (const b of available)
      if (affected(b, rail)) {
        b.disabled ||= rail.label + (losesTray(b, rail) ? ' 需要拆下此盘托' : ' 占用同一安装面')
        b.blockedBy = role
      }
  }
  if (cooling.length) for (const b of available) if (b.external) b.cooling = cooling
}
