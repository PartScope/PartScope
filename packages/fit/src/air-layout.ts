import { map3 } from './axes.ts'
import type { CoolerInfo } from './hardware.ts'
import type {
  BuildConfig,
  FanSite,
  BoardInfo,
  HardwareProduct,
  Inventory,
  MemoryInfo,
  FanSlide,
  Triple,
  Pair,
  SlotSeat,
} from './types.ts'
import { CpuSocket } from './specs-platform.ts'
import { replacement, rotorList } from './cooling-fans.ts'

interface TowerContext {
  board?: BoardInfo
  memory?: MemoryInfo
  summary?: HardwareProduct['assembly']
  index?: Inventory
}
const point = (a?: number[]): a is Triple => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const names = (a?: string[]): a is string[] => Array.isArray(a) && a.every((k) => typeof k === 'string')
const zero: Triple = [0, 0, 0]
function plus(a: Triple, b: Triple): Triple
function plus(a: Triple | undefined, b: Triple): Triple | undefined
function plus(a: Triple | undefined, b: Triple) {
  return point(a) ? map3(a, (x, i) => x + b[i]) : a
}
function shiftSeat(seat: FanSite, d: Triple): FanSite {
  const move = (p: Triple) => plus(p, d)
  return {
    ...seat,
    at: move(seat.at),
    center: plus(seat.center, d),
    holes: seat.holes?.map(move),
    ...(seat.mounts
      ? {
          mounts: seat.mounts.map((m) => ({
            ...m,
            at: plus(m.at, d),
            holes: m.holes?.map(move),
            wires: m.wires?.map((w) => w.map(move)),
          })),
        }
      : {}),
    ...(d.some(Boolean) ? { trialProof: false } : {}),
  }
}

function mountPose(t: CoolerInfo, socket: string | undefined, config: BuildConfig) {
  const positions = (Array.isArray(t.mountPositions) ? t.mountPositions : []).filter(
    (p) =>
      typeof p?.id === 'string' &&
      point(p.offset) &&
      p.offset[2] === 0 &&
      names(p.fixed ?? []) &&
      names(p.fixedZones ?? []) &&
      (!p.sockets || CpuSocket.has(p.sockets, socket)),
  )
  const position = positions.find((p) => p.id === config.coolerPosition) || positions[0]
  const offset = position?.offset || zero
  const turns = (t.turns || 0) % 4
  const [x, y] = offset
  const local =
    (
      [
        [x, y, 0],
        [y, -x, 0],
        [-x, -y, 0],
        [-y, x, 0],
      ] as Triple[]
    )[turns] || offset
  return { positions, position, offset, local: map3(local, (n) => n || 0) }
}

// Project only populated sockets into the unrotated tower frame. Do not
// raise the opposite fan for a one-bank build or ignore a removed fan.
function dimmFootprints(t: CoolerInfo, config: BuildConfig, { board: b, memory, summary }: TowerContext) {
  const cpu = b?.mount?.cpu
  if (!b || !cpu || !point(cpu.min) || !point(cpu.max) || !memory) return
  const count = config.count || memory.kit || 2
  const order = (
    { 1: b.one, 2: b.two, 4: b.four, 6: b.six, 8: b.eight } as Record<number, string[] | undefined>
  )[count]
  const names = count === 1 && config.dimmSlot ? [config.dimmSlot] : order
  const width = summary?.width ?? memory.width
  const depth = summary?.depth ?? memory.thickness
  if (
    !Array.isArray(names) ||
    names.length !== count ||
    width == null ||
    depth == null ||
    !(width > 0) ||
    !(depth > 0)
  )
    return
  const slots = names.map((k) => b.rules?.frame?.seats?.[k])
  if (!slots.every((s): s is SlotSeat & { axis: Triple } => !!s && point(s.at) && point(s.axis))) return
  const [cx, cy] = map3(cpu.min, (v, i) => (v + cpu.max[i]) / 2)
  const turn = t.turns || 0
  return slots.map(({ at: [x, y], axis }, i) => {
    const u = x - cx,
      v = -y - cy
    const center = (
      [
        [u, v],
        [v, -u],
        [-u, -v],
        [-v, u],
      ] as Pair[]
    )[turn] ?? [u, v]
    const half = ([0, 1] as const).map(
      (k) => (Math.abs(axis[k]) * width + Math.abs(axis[1 - k]!) * depth) / 2,
    )
    return { id: names[i]!, center, half: turn % 2 ? half.reverse() : half }
  })
}

// Each wire clip has its own height range and moving group. Mounting studs
// stay on the board. Expose this pose to both the solids and GLB renderer.
function adjustableTower(
  t: CoolerInfo,
  socket: string | undefined,
  ramHeight: number | undefined,
  config: BuildConfig,
  context: TowerContext,
): CoolerInfo {
  const { positions, position, offset, local } = mountPose(t, socket, config)
  const sites = Array.isArray(t.fanSites) ? t.fanSites : []
  if ((!positions.length && !sites.some((s) => s.heightAdjust)) || !point(t.size) || !Array.isArray(t.zones))
    return t
  const dimms = dimmFootprints(t, config, context)
  const choices = rotorList(config.rotors, config).filter((q) => q.owner === 'cooler')
  const stationary = new Set(position?.fixedZones || [])
  const groups = new Map<string, FanSlide>(),
    adjustments = new Map<string, FanSlide>()
  for (const site of sites) {
    const a = site.heightAdjust
    if (
      !a ||
      ![a.min, a.max, a.step, a.ramBase].every(Number.isFinite) ||
      a.step <= 0 ||
      a.min < 0 ||
      a.max < a.min ||
      a.ramBase < 0 ||
      !names(site.fanParts) ||
      !names(site.fanZones)
    )
      continue
    const choice = choices.find((q) => q.slot === site.id)
    const change = choice && replacement(site, context.index?.lookup.get(choice.id), choice)
    if (change?.off) continue
    const zones = new Set([...site.fanZones, ...(site.clipZones || [])])
    const bodies = change?.zone ? [change.zone] : t.zones.filter((z) => zones.has(z.id))
    const under = dimms?.filter((d) =>
      bodies.some((z) =>
        ([0, 1] as const).every(
          (i) =>
            d.center[i] + d.half[i]! > z.min[i] + local[i] && d.center[i] - d.half[i]! < z.max[i] + local[i],
        ),
      ),
    )
    const base = a.ramBase + (change?.zone ? (site.size - change.info.diameter) / 2 : 0)
    const need =
      ramHeight == null || !Number.isFinite(ramHeight) || under?.length === 0
        ? 0
        : Math.max(0, ramHeight - base)
    // A clip can be lifted further to clear its cable outlet. Round to the
    // next real detent and never lower it through an installed module.
    const stop = (mm: number) =>
      Math.min(a.max, +(a.min + Math.max(0, Math.ceil((mm - a.min - 1e-6) / a.step)) * a.step).toFixed(6))
    const auto = stop(need)
    const value = config.towerLifts?.[site.id]
    const manual = value != null && Number.isFinite(value) && value > 0 && value <= a.max
    const raise = manual ? Math.max(auto, stop(value)) : auto
    const lift: Triple = [0, 0, raise],
      parts = [...site.fanParts, ...(site.clipParts || [])]
    const unit = {
      id: site.id,
      label: site.label ?? site.id,
      lift,
      parts,
      raise,
      auto,
      manual,
      step: a.step,
      max: a.max,
      base,
      need,
      source: a.source,
      slots: under?.map((d) => d.id),
      shift: plus(local, lift),
    }
    for (const id of zones) groups.set(id, unit)
    adjustments.set(site.id, unit)
  }
  const slides = [...adjustments.values()]
  const zones = t.zones.map((z) => {
    const d = stationary.has(z.id) ? zero : (groups.get(z.id)?.shift ?? local)
    return { ...z, min: plus(z.min, d), max: plus(z.max, d) }
  })
  const height = Math.max(t.size[2], ...zones.map((z) => z.max[2]))
  const moved = slides.filter((q) => q.raise > 0)
  const center = t.offset || [0, 0, t.size[2] / 2]
  return {
    ...t,
    zones,
    airFit: { positions, position: position?.id, offset, local, fixed: position?.fixed || [], slides },
    size: [t.size[0], t.size[1], height],
    offset: plus([center[0], center[1], height / 2], local),
    ...(moved.length ? { changedFans: true, removedForSwap: moved.flatMap((q) => q.parts) } : {}),
    fanSites: sites.map((s) => shiftSeat(s, adjustments.get(s.id)?.shift ?? local)),
    fanLeads: t.fanLeads?.map((q) => {
      const d = adjustments.get(q.registeredFanSite || q.id)?.shift ?? local
      return {
        ...q,
        origin: plus(q.origin, d),
        exit: plus(q.exit, d),
        fixed: Array.isArray(q.fixed) ? q.fixed.map((p) => plus(p, d)) : q.fixed,
      }
    }),
  }
}

// Coordinates are relative to the IHS. The socket offset is in board
// coordinates while the intake fan and its spring clips turn with the sink.
export function towerLayout(
  t: CoolerInfo,
  socket: string | undefined,
  ramHeight: number | undefined,
  config: BuildConfig,
  context: TowerContext = {},
): CoolerInfo {
  const rule = t?.frontFan
  if (t && !rule) return adjustableTower(t, socket, ramHeight, config, context)
  const front = rule && Array.isArray(t.fanSites) && t.fanSites.find((s) => s?.id === rule.site)
  if (
    !front ||
    !point(rule.axis) ||
    rule.axis[0] !== 0 ||
    rule.axis[1] !== 0 ||
    rule.axis[2] !== 1 ||
    !point(t.size) ||
    !names(front.fanParts) ||
    !names(front.fanZones) ||
    !names(front.clipParts ?? []) ||
    !names(front.clipZones ?? []) ||
    !t.fanSites ||
    !t.fanSites.every(
      (s) => s && (!s.holes || Array.isArray(s.holes)) && (!s.mounts || Array.isArray(s.mounts)),
    ) ||
    (t.fanLeads != null && !Array.isArray(t.fanLeads)) ||
    !point(front.center || front.at) ||
    !Array.isArray(t.zones) ||
    ![rule.min, rule.max, rule.step, rule.ramBase, rule.ramLimit, rule.singleDepth, rule.singleHeight].every(
      Number.isFinite,
    ) ||
    rule.step <= 0 ||
    rule.min < 0 ||
    rule.ramBase < 0 ||
    rule.singleDepth > t.size[0] ||
    rule.max < rule.min ||
    rule.ramLimit < rule.ramBase ||
    rule.singleDepth <= 0 ||
    rule.singleHeight <= 0
  )
    return t
  const { positions, position, offset, local } = mountPose(t, socket, config)
  const reversed = t.turns === 2
  const choice = rotorList(config.rotors, config).find((q) => q.owner === 'cooler' && q.slot === front.id)
  const single = choice ? choice.id === 'off' : !!config.singleFan
  const need =
    single || reversed || ramHeight == null || !Number.isFinite(ramHeight)
      ? 0
      : Math.max(0, ramHeight - rule.ramBase)
  const raise = single ? 0 : Math.min(rule.max, Math.max(rule.min, Math.ceil(need / rule.step) * rule.step))
  const lift = map3(rule.axis, (x) => x * raise)
  const frontShift = plus(local, lift)
  const parts = [...front.fanParts, ...(front.clipParts || [])]
  const zones = new Set([...front.fanZones, ...(front.clipZones || [])])
  const stationary = new Set(position?.fixedZones || [])
  const depth = single ? rule.singleDepth : t.size[0],
    height = single ? rule.singleHeight : t.size[2] + raise
  const center = t.offset || [0, 0, t.size[2] / 2]
  const sign = Math.sign((front.center || front.at)[0])
  return {
    ...t,
    frontFit: {
      site: front.id,
      positions,
      position: position?.id,
      offset,
      local,
      fixed: position?.fixed || [],
      parts,
      lift,
      raise,
      single,
      need,
      ramHeight,
    },
    size: [depth, t.size[1], height],
    offset: plus([center[0] + (sign * (depth - t.size[0])) / 2, center[1], height / 2], local),
    ...(single || raise ? { changedFans: true, removedForSwap: parts } : {}),
    ...(single ? { fitHidden: [...(t.fitHidden || []), ...parts] } : {}),
    zones: t.zones
      .filter((z) => !single || !zones.has(z.id))
      .map((z) => {
        const d = stationary.has(z.id) ? zero : zones.has(z.id) ? frontShift : local
        return { ...z, min: plus(z.min, d), max: plus(z.max, d) }
      }),
    fanSites: t.fanSites.map((s) => shiftSeat(s, s === front ? frontShift : local)),
    fanLeads: t.fanLeads
      ?.filter((q) => !single || (q.registeredFanSite || q.id) !== front.id)
      .map((q) => {
        const d = (q.registeredFanSite || q.id) === front.id ? frontShift : local
        return {
          ...q,
          origin: plus(q.origin, d),
          exit: plus(q.exit, d),
          fixed: Array.isArray(q.fixed) ? q.fixed.map((p) => plus(p, d)) : q.fixed,
        }
      }),
  }
}
