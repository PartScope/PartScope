import { map3, cross3 as cross, add3 as plus, scale3 as times, isPoint as xyz } from './axes.ts'
import type { CpuInfo, CoolerInfo, SlotSeat, Bounds, FanSlide } from './hardware.ts'
import type { CaseFit, GpuPlacement } from './fit-state.ts'
import type {
  PsuInfo,
  ChassisInfo,
  FanInfo,
  BuildConfig,
  Selection,
  SelectedRows,
  FitState,
  FitContext,
  BoardInfo,
  PsuPosition,
  Triple,
  Pair,
  PsuMount,
  FanMount,
  GpuInfo,
  InventoryRow,
  CaseFanCheck,
  SupplyPlacement,
  FanPlacement,
  ModelComponent,
  ContactSample,
  CoolingRun,
  ClearanceSample,
  HardwareRole,
  GpuClearance,
  GpuBasis,
  RearPlate,
  ContactProfile,
  ReportIssue,
  RiserSpec,
  IssueLevel,
} from './types.ts'
import { boardSlideMoves } from './case-adjustments.ts'
import { boardFit, boardOrigin } from './specs-board.ts'
import { CpuSocket } from './specs-platform.ts'
import { DriveForm, CardLayout, PegMount } from './specs-storage.ts'
export { boardOrigin }
import { PsuForm } from './specs-power.ts'
import { fanDepthLimit, railConflict } from './attachment-limits.ts'
import { profileCheckKey } from './case-profiles.ts'
// One millimetre-space solver feeds both the rule list and 3D mounting.
// Never infer a board origin from the outer box, which includes pins & feet.
import {
  insertAt,
  compatibleSeat,
  matchesCaseFanPattern,
  fanPitchLabel,
  matchesFanPitch,
  matchesCaseFanPitch,
  fanGroup,
  fanExhaust,
  radiatorChoices,
} from './cooling.ts'
import { blockFan, finishFans, pairedSpeed } from './fan-bank.ts'
import { fanBounds, inletAway, removedFanKeys, fanContact } from './fan-pose.ts'
import { packagePlanes, seatOffset } from './cpu-seat.ts'
import { gpuLimits, occupiedFan } from './bay-clearance.ts'
import { cardOverlaps, checkRearDirect, checkRiser, rearPowerAxis, riserHidden } from './riser.ts'
import { fastenerBounds } from './fasteners.ts'
import { gpuCards, gpuWindows, gpuSeat, gpuTip, directGpuBox, gpuFrame, gpuBackBoxes } from './gpu-frames.ts'
import { CardProfile } from './specs-storage.ts'
import { cardTrial, cardEdgeAt, slotCount } from './expansion.ts'
import { sandwichBracketReview } from './sandwich-seat.ts'
import { reference, plateRegistration, plateRegistrationAt, alternatePlate } from './pcie.ts'
import { bearingDepth, registerStandoffs, postInstructions } from './board-posts.ts'
import { checkRearConnectors } from './rear-connectors.ts'
import { measurePowerBay, powerBayReport } from './power-bay.ts'
export { bearingDepth }
const mm = (x: number) => Math.round(x * 100) / 100
const midpoint = (a: Bounds) => map3(a.min, (v, i) => (v + a.max[i]) / 2)
const along = (origin: Triple, axis: Triple, len: number) => plus(origin, times(axis, len))
const box = (center: Triple, size: Triple) => ({
  min: plus(center, times(size, -0.5)),
  max: plus(center, times(size, 0.5)),
})
const move = (br: Bounds, offset: Triple) => ({ min: plus(br.min, offset), max: plus(br.max, offset) })
const overlap = (a: Bounds, b: Bounds) =>
  map3(a.min, (v, i) => Math.min(a.max[i], b.max[i]) - Math.max(v, b.min[i]))
const xy = (a: Bounds, b: Bounds) =>
  overlap(a, b)
    .slice(0, 2)
    .every((v) => v > 0.01)
const fmt = (v: number) => mm(v) + ' mm'
const pitchText = (p: number | Pair) => (Array.isArray(p) ? p.map(mm).join(' × ') + ' mm' : fmt(p))

export function psuSeat(seat: PsuMount, p: PsuInfo) {
  const { into, across, at } = seat,
    depth = p.size[0]
  const axes: SupplyPlacement['axes'] = [into, cross(across, into), across]
  const center = along(at, into, depth / 2)
  const size = map3(center, (_, k) => axes.reduce((n, a, i) => n + Math.abs(a[k]) * p.size[i]!, 0))
  return { center, axes, size, box: box(center, size) }
}

// Seat axes are depth, height, breadth. PSU GLBs point +X at the AC face,
// +Y across the shell and +Z at the fan, matching placement.plan().
// An outer envelope can disprove adequate service space, never prove it.
export function outletSpace(h: ChassisInfo, seat: SupplyPlacement, p: PsuInfo) {
  const axis = p?.sideClearanceAxis
  if (
    !(p?.sideClearance && p.sideClearance > 0) ||
    !xyz(axis) ||
    !xyz(h.size) ||
    !xyz(h.center) ||
    !seat?.axes
  )
    return
  const d = map3(seat.axes[0], (v, k) => -axis[0] * v - axis[1] * seat.axes[2][k] - axis[2] * seat.axes[1][k])
  const i = d.findIndex((v) => Math.abs(Math.abs(v) - 1) < 1e-6)
  if ((i !== 0 && i !== 1 && i !== 2) || d.some((v, j) => i !== j && Math.abs(v) > 1e-6)) return
  const sign = Math.sign(d[i])
  const outer = h.center[i] + (sign * h.size[i]) / 2
  const face = seat.box[sign === 1 ? 'max' : 'min'][i]
  return { axis: d, required: p.sideClearance, upperBound: mm(sign * (outer - face)) }
}
// Package boxes are in chassis XYZ. A projection can overlap along X even
// though the two bodies are in separate vertical chambers. Only a shared
// interval on both other axes permits a one-dimensional face clearance.
export function powerClearance(part: Bounds, supply: Bounds) {
  const lengths = map3(overlap(part, supply), (d) => (Math.abs(d) < 1e-9 ? 0 : d))
  const separation = lengths.map((d) => Math.max(0, -d))
  const distance = Math.hypot(...separation)
  const common = Math.min(...lengths)
  const axis: keyof typeof clearanceName =
    lengths.filter((d) => d < 0).length > 1
      ? 'diagonal'
      : (['x', 'y', 'z'] as const)[lengths.indexOf(common)]!
  const span: [number[], number[]] = [[], []]
  for (const i of [0, 1, 2] as const) {
    if (lengths[i] < 0) {
      const before = part.max[i] < supply.min[i]
      span[0].push(before ? part.max[i] : part.min[i])
      span[1].push(before ? supply.min[i] : supply.max[i])
    } else {
      const lo = Math.max(part.min[i], supply.min[i])
      const hi = Math.min(part.max[i], supply.max[i])
      const shared = i === 2 ? hi : (lo + hi) / 2
      span[0].push(shared)
      span[1].push(shared)
    }
  }
  return { axis, distance, overlap: Math.max(0, common), span }
}
const clearanceName = { x: '横向', y: '垂直', z: '沿板面法向', diagonal: '斜向' }
export function fanSeat(seat: FanMount, f: FanInfo, config: BuildConfig = {}): FanPlacement {
  // Hole pitch and nominal fan class choose a rail. The physical frame
  // determines clearance and the plane where an edge wire leaves the rim.
  const width =
    f.frameWidth != null &&
    f.pitch != null &&
    Number.isFinite(f.frameWidth) &&
    f.frameWidth >= f.pitch &&
    f.frameWidth <= f.diameter + 5
      ? f.frameWidth
      : f.diameter
  const exhaust = fanExhaust(seat, config)
  const size = fanBounds({ ...seat, exhaust }, f, width, f.thickness)
  const center = along(seat.at, seat.into, f.thickness / 2)
  // A grille protrudes on one side only. Anchor at the middle of the
  // actual frame while using the complete envelope for clearances.
  const hub = along(
    center,
    seat.into,
    ((inletAway({ ...seat, exhaust }) ? -1 : 1) * (f.guard?.depth || 0)) / 2,
  )
  return { ...seat, extent: size, center, hub, exhaust, box: box(center, size) }
}
// Transformed mechanical sub-volumes of a top-flow heatsink. Its fan,
// base and fin stack occupy different heights. A single outer box would
// wrongly reject memory under the fins and the PSU below their overhang.
const turn = (p: Triple, n = 0): Triple => {
  const [x, y, z] = p
  return (
    (
      [
        [x, y, z],
        [-y, x, z],
        [-x, -y, z],
        [y, -x, z],
      ] as Triple[]
    )[((n % 4) + 4) % 4] || p
  )
}
const turned = (a: Bounds, n?: number) => {
  const u = turn(a.min, n),
    v = turn(a.max, n)
  return { min: map3(u, (x, i) => Math.min(x, v[i])), max: map3(u, (x, i) => Math.max(x, v[i])) }
}
function exchange(v: Selection, config: BuildConfig) {
  const f = v.fan,
    s = v.cooler?.swapMount
  return f &&
    s?.fans?.includes(config.fan ?? '') &&
    f.diameter === s.diameter &&
    f.thickness === s.thickness &&
    matchesFanPitch(f, s.pitch) &&
    xyz(s.at) &&
    xyz(s.into)
    ? s
    : null
}
// Alternative rear assemblies use rigid moves registered to the chassis,
// never changes to the motherboard or to the shape of a power inlet.
export function rearOptions(h: ChassisInfo) {
  if (!Array.isArray(h?.rearOptions)) return []
  return h.rearOptions.filter(
    (o) =>
      o &&
      typeof o.id === 'string' &&
      /^[A-Za-z0-9_-]{1,40}$/.test(o.id) &&
      typeof o.label === 'string' &&
      Array.isArray(o.moves) &&
      o.moves.length &&
      o.moves.every(
        (m) =>
          Array.isArray(m?.ids) &&
          m.ids.every((id) => typeof id === 'string') &&
          xyz(m.translation) &&
          [0, 1, 2, 3].includes(m.turns ?? 0),
      ) &&
      Array.isArray(o.fans) &&
      o.fans.every(
        (f) =>
          xyz(f?.at) &&
          xyz(f?.into) &&
          h.mounts?.fans?.some((a) => a.id === f.id && a.owner === f.owner && a.size === f.size),
      ),
  )
}
function gpuPowerAxis(h: ChassisInfo, g: GpuInfo, frame: GpuBasis) {
  const socket = g.powerSocket
  if (!xyz(socket?.at) || !xyz(socket?.out) || !xyz(g.edge?.tip) || !Number.isFinite(h.sideInnerZ?.positive))
    return
  const tip = g.edge.tip
  const offset = map3(socket.at, (n, i) => n - tip[i])
  const vector = (v: Triple) => v.reduce<Triple>((p, n, i) => along(p, frame.axes[i]!, n), [0, 0, 0])
  const at = plus(frame.at, vector(offset)),
    out = vector(socket.out)
  if (out[2] <= 0.01 || Math.abs(Math.hypot(...out) - 1) > 0.001) return
  const distance = (h.sideInnerZ!.positive - at[2]) / out[2]
  return { distance: mm(distance), at, end: along(at, out, distance) }
}
export function fanChoices(h: ChassisInfo, f: FanInfo, v: Selection, config: BuildConfig) {
  const rear = rearOptions(h).find((m) => m.id === config?.rearMount)
  const options =
    (f && h?.mounts?.fans.filter((a) => a.size === f.diameter))?.map(
      (a) => rear?.fans.find((g) => g.id === a.id) || a,
    ) || []
  if (v?.cooler?.radiator || f?.mountPatterns) {
    const rails = v?.cooler?.radiator ? radiatorChoices(h, v.cooler.radiator) : []
    const busy = rails.find((r) => r.id === config?.rail) || rails[0]
    const cost = (a: FanMount) =>
      (busy?.fanIds.includes(a.id) ? 2 : 0) + (compatibleSeat(a, f, v?.psu) ? 0 : 1)
    options.sort((a, b) => cost(a) - cost(b))
  }
  if (v && config?.fanSlot === 'cooler' && exchange(v, config))
    return [...options, { id: 'cooler', label: 'CPU 散热器 · 改用下置 ' + f.diameter + ' mm' }]
  return options
}
function coldPlate(v: Selection, origin: Triple) {
  const b = v.board,
    cpu = b?.mount?.cpu
  if (!cpu) return
  const [x, y] = midpoint(cpu)
  return plus([x, y, cpu.max[2] + topOffset(v.cpu, b)], origin)
}
export function coolerParts(v: Selection, config: BuildConfig, origin: Triple) {
  const t = v.cooler,
    seat = coldPlate(v, origin)
  if (!seat || !Array.isArray(t?.zones)) return
  const swap = config.fanSlot === 'cooler' && config.fanCount !== 2 && exchange(v, config)
  const zones = t.zones
    .filter((g) => xyz(g?.min) && xyz(g?.max) && (!swap || !['fan', 'clip'].includes(g.role ?? '')))
    .map((g) => ({ id: g.id, label: g.label, ...move(turned(g, t.turns), seat) }))
  let replacement: FanPlacement | undefined
  if (swap && v.fan) {
    replacement = fanSeat(
      {
        id: 'cooler',
        owner: 'cooler',
        size: v.fan.diameter,
        pitch: swap.pitch,
        at: plus(seat, turn(swap.at, t.turns)),
        into: turn(swap.into, t.turns),
        label: '下置 ' + v.fan.diameter + ' mm',
      },
      v.fan,
    )
    zones.push({ id: 'fan', label: replacement.label, ...replacement.box })
    for (const [i, wire] of (swap.wires || []).entries()) {
      if (!wire.length || !wire.every(xyz)) continue
      const points = wire.map((p) => turn(p, t.turns)),
        radius = (swap.wireDiameter || 1) * 0.5
      for (let j = 1; j < points.length; j++) {
        const a = points[j - 1]!,
          b = points[j]!
        zones.push({
          id: 'spring-' + i + '-' + j,
          label: '换装扣具',
          min: map3(a, (x, k) => seat[k] + Math.min(x, b[k]) - radius),
          max: map3(a, (x, k) => seat[k] + Math.max(x, b[k]) + radius),
        })
      }
    }
  }
  return { zones, seat, replacement }
}

export function topOffset(cpu: CpuInfo | undefined, board?: BoardInfo, part?: ModelComponent) {
  const planes = packagePlanes(cpu)
  if (planes) return planes.height + seatOffset(board, part)
  return CpuSocket.is(cpu?.socket, CpuSocket.LGA1851) ? 4.12 : cpu ? 5.12 : 6
}
// Fit data belongs to one exact board revision and contact plane. Substituting
// a cooler fan, another socket stack or a different shell invalidates that part.
export function sameRelease(row: InventoryRow | undefined, ref?: string) {
  return !!row?.product?._bundle?.version && ref === row.id + '@' + row.product._bundle.version
}
function validContact(q: Bounds) {
  return xyz(q?.min) && xyz(q?.max) && q.min.every((value, i) => value <= q.max[i]!)
}
function validGroup(group?: ContactSample[]): group is ContactSample[] {
  return (
    Array.isArray(group) &&
    group.every((q) => validContact(q) && typeof q.host === 'string' && typeof q.name === 'string')
  )
}
function validWitness(sample?: ClearanceSample): sample is ClearanceSample {
  return (
    sample != null &&
    Number.isFinite(sample.gap) &&
    sample.gap >= 0 &&
    Array.isArray(sample.span) &&
    sample.span.length === 2 &&
    sample.span.every(xyz)
  )
}
// Re-evaluate the vertical space over physically selected modules, including
// a rotated cooler and the alternative lower wire. With no DIMM datum we
// cannot claim extra clearance from removing a fan.
export function swappedRamMargin(v: Selection, rows: SelectedRows, fit: FitState) {
  if (!v.cooler?.changedFans || v.cooler.radiator) return
  return zoneRamMargin(v, rows, fit, overhangs(v))
}

function overhangs(v: Selection) {
  const base = coldPlate(v, [0, 0, 0])
  if (!base || !Array.isArray(v.cooler?.zones)) return []
  return v.cooler.zones
    .filter(
      (z) => validContact(z) && (z.id === 'fins' || ['fan', 'clip', 'pipe', 'fins'].includes(z.role ?? '')),
    )
    .map((g) => ({ ...g, ...move(turned(g, v.cooler?.turns), base) }))
}

function zoneRamMargin(
  v: Selection,
  rows: SelectedRows,
  fit: FitState,
  zones: (Bounds & { label?: string })[],
) {
  const f = v.board?.rules?.frame,
    summary = rows.memory?.product?.assembly
  if (!fit.dimm?.length || f?.turns || !v.memory?.height || !zones.length) return
  const kit = fit.memoryBridge

  if (kit) {
    if (!kit.boxes) return
    const gaps: { id: string; part: string | undefined; gap: number }[] = []
    for (const body of kit.boxes)
      for (const q of zones)
        if (xy(body, q) && q.max[2] > body.min[2])
          gaps.push({ id: body.label, part: q.label, gap: mm(q.min[2] - body.max[2]) })
    return gaps.sort((a, b) => a.gap - b.gap)[0]
  }
  if (!summary?.width || !summary.depth) return
  const { width, depth } = summary
  const seats = fit.dimm.map((id) => f?.seats?.[id])
  if (!seats.every((s): s is SlotSeat => xyz(s?.at) && xyz(s.axis))) return
  const gaps: { id: string | undefined; part: string | undefined; gap: number }[] = []
  for (const [
    i,
    {
      at: [x, y, z],
      axis,
    },
  ] of seats.entries()) {
    const size: Pair = [
      Math.abs(axis[0]) * width + Math.abs(axis[1]) * depth,
      Math.abs(axis[1]) * width + Math.abs(axis[0]) * depth,
    ]
    const body = box([x, -y, z + v.memory.height / 2], [...size, v.memory.height])
    for (const q of zones)
      if (xy(body, q) && q.max[2] > z)
        gaps.push({ id: fit.dimm[i], part: q.label, gap: mm(q.min[2] - body.max[2]) })
  }
  return gaps.sort((a, b) => a.gap - b.gap)[0]
}
function sameFanLifts(lifts: CoolingRun['fanLifts'], slides?: FanSlide[]): slides is FanSlide[] {
  return (
    Array.isArray(slides) &&
    !!lifts &&
    slides.length === Object.keys(lifts).length &&
    slides.every((s) => s.raise === lifts[s.id])
  )
}
export function matchingSurvey(
  rows: SelectedRows,
  role: HardwareRole = 'cooler',
  profile: string | undefined,
  cooler?: CoolerInfo,
) {
  const root = rows?.[role]?.product?.coolerSurvey
  if (!root) return
  const studies = [root, ...(Array.isArray(root.variants) ? root.variants : [])]
  const paired = studies.filter((s) => sameRelease(rows.board, s?.board))
  const slides = cooler?.airFit?.slides
  const lifted = slides?.length
    ? paired.filter((s) => sameFanLifts(s.runs?.[cooler?.turns ?? 0]?.fanLifts, slides))
    : []
  const studiesAtHeight = lifted.length ? lifted : paired
  const shells = studiesAtHeight.filter((s) => sameRelease(rows.chassis, s.chassis))
  return shells.find((s) => s.caseProfile === profile) || shells[0] || studiesAtHeight[0]
}
function matingSample(
  v: Selection,
  rows: SelectedRows,
  config: BuildConfig,
  study = matchingSurvey(rows, 'cooler', v.chassis?.activeProfile?.id, v.cooler),
) {
  if (
    !study ||
    (v.cooler?.frontFit || v.cooler?.airFit)?.offset.some(Boolean) ||
    !sameRelease(rows.board, study.board) ||
    config.fanSlot === 'cooler' ||
    !v.cpu ||
    !CpuSocket.same(v.cpu.socket, v.board?.socket)
  )
    return
  const base = coldPlate(v, [0, 0, 0])
  const chosen = insertAt(v.cooler?.modules, config.insert).current?.id
  const runs =
    study.defaultInsert && chosen !== study.defaultInsert ? study.byInsert?.[chosen ?? ''] : study.runs
  if (!v.cooler || v.cooler.turns == null) return
  const run = runs?.[v.cooler.turns]
  if (!xyz(base) || !xyz(run?.offset) || run.offset.some((x, i) => Math.abs(x - base[i]!) > 0.01)) return
  if (![run.board, run.extension, run.chassis].every(validGroup)) return
  // A raised stock fan is still the measured fan, as long as both the clip
  // positions and all moving owners match. A swap invalidates that evidence.
  if (run.fanLifts) {
    const slides = v.cooler?.airFit?.slides
    if (!sameFanLifts(run.fanLifts, slides)) return
    const moving = slides.filter((s) => s.raise > 0).flatMap((s) => s.parts)
    const removed = v.cooler.removedForSwap || []
    if (moving.length === removed.length && moving.every((id) => removed.includes(id))) return run
  }
  if (v.cooler?.changedFans && !v.cooler.radiator) {
    // Preserve witnesses for unmoved bars, caps and fins. Clearances to
    // the removed rotor envelope do not apply to its replacement.
    const removed = new Set(v.cooler.removedForSwap)
    const kept = (hits: ContactSample[]) => hits.filter((h) => h.part && !removed.has(h.part))
    return {
      ...run,
      board: kept(run.board),
      chassis: kept(run.chassis),
      extension: kept(run.extension),
      rear:
        run.rear &&
        Object.fromEntries(
          Object.entries(run.rear)
            .filter(([, v]) => validGroup(v))
            .map(([k, v]) => [k, kept(v)]),
        ),
      extensionGap: undefined,
      dimms: undefined,
      dimmSets: [],
    }
  }
  return run
}

// Top-mounted fans can sit above a stepped fin stack. A single RAM
// height cannot describe both mounting directions on the same motherboard.
function topFan(t?: CoolerInfo) {
  return (
    Array.isArray(t?.fanSites) &&
    t.fanSites.some((s) => (s?.mount === 'wire' || s?.mount === 'screw') && s.into?.[2] > 0.99)
  )
}

function dimmWitnesses(run: CoolingRun | undefined, rows: SelectedRows, fit: FitState) {
  if (fit.memoryBridge || !fit.dimm?.length) return
  const kit = [run?.dimms, ...(Array.isArray(run?.dimmSets) ? run.dimmSets : [])].find(
    (d) => d && sameRelease(rows.memory, d.model),
  )
  if (kit && fit.dimm.every((id) => validWitness(kit.slots?.[id]))) return kit.slots
}

// Pump orientation is an installation choice. Inspect the rigid outlet
// relative to the actual CPU pad and to the fitted board keepouts. Rotating
// a pump moves both collars, so both hoses must still reach the selected rail.
export function alternatePumpTurns(
  { v, fit, unplaced }: Pick<FitContext, 'v' | 'fit' | 'unplaced'>,
  config: BuildConfig,
) {
  const t = v.cooler,
    c = fit.case,
    ports = c?.loop?.ports
  const hoses = t?.radiator?.hoses,
    fields = v.board?.mount?.outliers
  if (
    config.pumpTurn != null ||
    config.coolerTurn != null ||
    !Array.isArray(t?.mountTurns) ||
    t.mountTurns.length < 2 ||
    !xyz(c?.coldPlate) ||
    !xyz(c.origin) ||
    !xyz(t.contact) ||
    !Array.isArray(fields) ||
    !ports?.length ||
    !Array.isArray(hoses) ||
    hoses.length !== ports.length ||
    ['board', 'cpu', 'cooler', 'chassis'].some((k) => unplaced.has(k))
  )
    return []
  const sleeves = t.loopLeads?.fixed?.filter((q) => !q.only && xyz(q.bootSize) && xyz(q.bootCenter)) || []
  if (!sleeves.length) return []
  const { coldPlate, origin } = c
  const { contact } = t
  const center = map3(coldPlate, (x, i) => x - origin[i])
  const blocked = (n: number) =>
    sleeves.some((lead) => {
      const { bootCenter, bootSize } = lead
      if (!bootCenter || !bootSize) return false
      const zone = move(
        turned(
          {
            min: map3(bootCenter, (x, k) => x - bootSize[k] / 2),
            max: map3(bootCenter, (x, k) => x + bootSize[k] / 2),
          },
          n,
        ),
        center,
      )
      return fields.some((q) => validContact(q) && Math.min(...overlap(zone, q)) > 0.1)
    })
  if (!blocked(fit.coolerTurn ?? 0)) return []
  const reach = (n: number) =>
    Math.min(
      ...hoses.map((h, i) => {
        const port = ports[i]
        if (!xyz(h?.from) || !xyz(port?.to) || !(h.length > 0)) return -Infinity
        const p = plus(
          coldPlate,
          turn(
            map3(h.from, (x, k) => x - contact[k]),
            n,
          ),
        )
        return h.length - Math.hypot(...map3(p, (x, k) => x - port.to[k]))
      }),
    )
  return t.mountTurns
    .filter((n) => n !== fit.coolerTurn && !blocked(n) && reach(n) >= 0)
    .sort((a, b) => reach(b) - reach(a))
}

// Only a measured collision and a verified alternative may change the
// default. Respect explicit choices and independent daughtercard checks.
export function clearCoolerTurn(v: Selection, rows: SelectedRows, fit: FitState, config: BuildConfig) {
  if (
    config.coolerTurn != null ||
    fit.coolerTurn !== 0 ||
    !v.cooler ||
    (v.cooler.mountTurns && !v.cooler.mountTurns.includes(2)) ||
    v.cooler.frontFit ||
    v.cooler.airFit ||
    !topFan(v.cooler) ||
    v.cooler.changedFans ||
    (fit.extension && !fit.extension.omitted)
  )
    return
  const profile = v.chassis?.activeProfile?.id
  const study = matchingSurvey(rows, 'cooler', profile)
  if (!study) return
  const first = matingSample(v, rows, config, study)
  if (!first?.board.length) return
  const alt = { ...v, cooler: { ...v.cooler, turns: 2 } }
  const second = matingSample(alt, rows, config, study)
  if (!second || second.board.length) return
  if (sameRelease(rows.chassis, study.chassis) && profile === study.caseProfile && second.chassis.length)
    return
  if (v.memory) {
    const slots = dimmWitnesses(second, rows, fit)
    if (
      !slots ||
      !fit.dimm ||
      fit.dimm.some((id) => !slots[id] || slots[id].gap <= 0 || slots[id].intersections?.length)
    )
      return
  }
  v.cooler = alt.cooler
  fit.coolerTurn = 2
  fit.coolerAutoClearance = true
}

// Envelopes are conservative. A missing survey can justify a warning,
// never a mesh intersection or the automatic removal of a component.
function checkTopFan(
  { v, rows, fit, unplaced, add }: Pick<FitContext, 'v' | 'rows' | 'fit' | 'unplaced' | 'add'>,
  run: CoolingRun | undefined,
  measuredDimm: ReturnType<typeof dimmWitnesses>,
) {
  if (!v.cpu || !v.cooler || !topFan(v.cooler)) return
  const zones = overhangs(v)
  const warn = (key: string, title: string, id: string, part: string) =>
    add(
      'check',
      ['cooler', key],
      title,
      id + ' · ' + part + '。按当前装向和分段外廓估算，请核对实物间隙或切换装向。',
      v.cooler?.orientationUrl || rows.cooler?.url,
      'cooler',
    )
  if (!measuredDimm && !unplaced.has('memory') && !Number.isFinite(v.cooler.ramClearance)) {
    const near = zoneRamMargin(v, rows, fit, zones)
    if (near && near.gap < 0 && near.id && near.part)
      warn('memory', '散热器与内存包络重叠', near.id, near.part)
  }
  if (run && !v.cooler.changedFans) return
  const parts = v.board?.mount?.outliers
  if (!Array.isArray(parts)) return
  for (const zone of zones) {
    if (run && !['fan', 'clip'].includes(zone.role ?? '')) continue
    const hit = parts.find(
      (q) =>
        validContact(q) &&
        !v.board?.extension?.members?.includes(q.id) &&
        Math.min(...overlap(zone, q)) > 0.1,
    )
    if (hit) return warn('board', '散热器与主板包络重叠', hit.id, zone.label || zone.id)
  }
}

export function checkCoolerMating({
  v,
  rows,
  fit,
  config,
  unplaced,
  add,
}: Pick<FitContext, 'v' | 'rows' | 'fit' | 'config' | 'unplaced' | 'add'>) {
  if (!v.cooler || fit.coolerTurn == null || ['board', 'cooler', 'cpu'].some((k) => unplaced.has(k))) return
  const liquid = !!v.cooler?.radiator
  const mode = liquid
    ? ['朝内存出管', '向上出管', '朝后板出管', '朝显卡出管'][fit.coolerTurn]
    : fit.coolerTurn
      ? '反装'
      : '正装'
  const study = matchingSurvey(rows, 'cooler', v.chassis?.activeProfile?.id, v.cooler)
  const run = matingSample(v, rows, config, study)
  const ext = fit.extension
  const variant = fit.case?.rear
  const shell = variant ? run?.rear?.[variant.id] : run?.chassis
  const verifiedCase =
    run &&
    fit.case &&
    study &&
    validGroup(shell) &&
    sameRelease(rows.chassis, study.chassis) &&
    v.chassis?.activeProfile?.id === study.caseProfile &&
    run.bracketRemoved === !!fit.case.removeSideBracket &&
    !unplaced.has('chassis')
  if (fit.coolerTurn && !liquid && v.chassis && !verifiedCase)
    add(
      'check',
      ['cooler', 'chassis'],
      '反装 · 核对后板净空',
      topFan(v.cooler)
        ? '请核对鳍片、风扇与后板的间隙。'
        : '当前组合没有对应的后板交线数据，请核对鳍片、下置风扇与交流入口。',
      rows.chassis?.url,
      'cooler',
    )
  const measuredDimm = dimmWitnesses(run, rows, fit)
  checkTopFan({ v, rows, fit, unplaced, add }, run, measuredDimm)
  if (!run || !study) return
  if (validGroup(run.mating) && run.mating.length) {
    const touch = run.mating.flatMap(({ sections, ...link }) =>
      (Array.isArray(sections) ? sections : link.face === 'shoulder' ? [link] : [])
        .filter(validContact)
        .map((section) => ({ ...link, ...section, key: 'board', mating: true })),
    )
    if (touch.length) {
      fit.fixedContact = touch
      const shoulder = touch.some((x) => x.face === 'shoulder')
      add(
        'note',
        ['cooler', 'board'],
        (shoulder ? '安装扣具' : '背面扣具') + ' · ' + touch.length + ' 处贴合',
        shoulder
          ? '承压肩与安装面贴合，未测得穿入。螺纹、预紧力和实物公差需另行核对。'
          : '固定件的最高面与主板背面共面，可在冷头测量里查看各接触点。仍需核对绝缘垫和实物公差。',
        rows.cooler?.url,
        'cooler',
      )
    }
  }
  if (ext && !ext.omitted && ext.coolerGap != null && ext.coolerGap > 0)
    add(
      'ok',
      ['cooler', 'board'],
      mode + ' · 竖卡净距约 ' + fmt(ext.coolerGap),
      '保留 ' + ext.name + '，取散热器总成与竖卡网格间的最短距离。装配公差和线束另计。',
      v.cooler.orientationUrl,
      'cooler',
    )
  const contacts: NonNullable<FitState['intersections']> = []
  const slots = fit.dimm || []
  // A single-stick witness does not cover a shared frame or a changed bore group.
  if (measuredDimm && !unplaced.has('memory')) {
    fit.coolerMemory = slots
      .map((id) => ({ id, ...measuredDimm[id]!, gap: mm(measuredDimm[id]!.gap) }))
      .sort((a, b) => a.gap - b.gap)
    const nearest = fit.coolerMemory[0]!
    for (const q of fit.coolerMemory)
      if (validGroup(q.intersections)) {
        for (const item of q.intersections) contacts.push({ ...item, host: q.id, name: q.id, key: 'memory' })
      }
    const blocked = contacts.length > 0
    add(
      blocked ? 'bad' : nearest.gap < 1 ? 'check' : 'ok',
      ['memory', 'cooler'],
      blocked
        ? (liquid ? '冷头' : '散热器') + '与 ' + contacts[0]!.host + ' 模型相交'
        : '散热器至 ' + nearest.id + ' 约 ' + fmt(nearest.gap),
      (blocked
        ? liquid
          ? '冷头出管端占用内存空间。可切换出管方向检查其他部件。'
          : '请切换散热器装向或更换内存。'
        : '按当前装向和插槽计算网格最短距离。') +
        fit.coolerMemory.map((m) => m.id + ' 约 ' + fmt(m.gap)).join('，') +
        (blocked ? '。保留两件显示交线，请勿据此直接装配。' : '。内存限高单独核对。'),
      v.cooler.orientationUrl,
      'cooler',
    )
  }
  for (const key of ['extension', 'board', 'chassis'] as const) {
    if ((key === 'chassis' && !verifiedCase) || (key === 'extension' && (!ext || ext.omitted))) continue
    const hits = key === 'chassis' ? shell : run[key]
    if (!hits?.length) continue
    for (const hit of hits) {
      const { sections, ...contact } = hit
      if (Array.isArray(sections) && sections.length && sections.every(validContact)) {
        for (const { min, max } of sections) contacts.push({ ...contact, min, max, key })
      } else contacts.push({ ...contact, key })
    }
    if (key === 'extension') continue
    const sleeves = hits.filter((h) => h.part?.startsWith('lead-boot/'))
    if (sleeves.length) {
      const names = [...new Set(sleeves.map((h) => h.name.split(' · ')[0]))].join('、')
      const fallback = Object.entries(study.runs || {}).find(
        ([turn, other]) =>
          +turn !== fit.coolerTurn && other.board?.every((t) => !t.part?.startsWith('lead-boot/')),
      )
      add(
        'bad',
        ['cooler', key],
        mode + ' · 泵线压套与' + names + '相交',
        '压套是固定件，弯曲线缆无法消除这处相交。' +
          (fallback
            ? '可尝试' + ['朝内存', '向上', '朝后板', '朝显卡'][+fallback[0]] + '出管，再核对装配净空。'
            : '请调整出管方向并复查。'),
        rows[key]?.url,
        'cooler',
      )
    }
    const names = [
      ...new Set(hits.filter((h) => !sleeves.includes(h)).map(({ name }) => name.split(' · ')[0])),
    ].join('、')
    if (!names) continue
    add(
      'warn',
      ['cooler', key],
      mode + ' · ' + (key === 'chassis' ? '机箱' : '主板') + '模型有交线',
      (key === 'chassis' && v.chassis && rearOptions(v.chassis).length
        ? '交流入口' + (variant?.label || '下置') + '。'
        : '') +
        '与' +
        names +
        '相交。' +
        (fit.case?.cooler ? '点「查看交线」可定位。' : '') +
        '实物间隙仍需复核。',
      (key === 'chassis' && variant?.url) || rows[key]?.url,
      'cooler',
    )
  }
  if (contacts.length) fit.intersections = contacts
}
// Always show the installed daughtercard until explicitly removed. A fit
// warning must never silently remove hardware, storage or front-panel I/O.
export function expansionChoice(
  v: Selection,
  config: BuildConfig,
  fit: FitState,
  rows: SelectedRows,
): FitState['extension'] {
  const { board: b, chassis: h, psu: p } = v
  const ext = b?.extension
  if (!b || !ext?.members?.length) return
  const members = ext.members
  const mode = config.omitCard === true ? 'off' : 'on'
  const uses = fit.storage
    ? [
        ...new Set(
          fit.storage.units
            .filter(
              (u) =>
                (DriveForm.is(u.row?.info.form, DriveForm.SATA) && b.rules?.sataNote) ||
                ext.slots?.includes(u.position || u.choice.slot || ''),
            )
            .map((u) => u.role),
        ),
      ]
    : (['drive', 'second'] as const).filter(
        (k) =>
          v[k] &&
          ((DriveForm.is(v[k].form, DriveForm.SATA) && b.rules?.sataNote) ||
            ext.slots?.includes(
              fit[k]?.slot?.name || config[k === 'drive' ? 'driveSlot' : 'secondSlot'] || '',
            )),
      )
  const result: NonNullable<FitState['extension']> = {
    name: ext.name,
    mode,
    uses,
    omitted: mode === 'off',
    hits: [],
    coolerHits: [],
  }
  if (!b.mount?.outliers) return result
  const relative = coolerParts(v, config, [0, 0, 0])
  if (
    !result.omitted &&
    relative &&
    (!v.cpu || CpuSocket.same(v.cpu.socket, b.socket)) &&
    v.cooler &&
    CpuSocket.has(v.cooler.sockets, b.socket)
  ) {
    const sample = matingSample(v, rows, config)
    if (
      sample &&
      sample.extensionGap != null &&
      Number.isFinite(sample.extensionGap) &&
      sample.extensionGap >= 0
    ) {
      result.coolerCheck = 'mesh'
      result.coolerGap = mm(sample.extensionGap)
      result.coolerHits = [...new Set(sample.extension.map((a) => a.host))]
      result.coolerClear = result.coolerGap > 0 && !result.coolerHits.length
      if (result.coolerClear && validWitness(sample.extensionWitness))
        result.span = sample.extensionWitness.span
    } else {
      // A specification-only CPU has no measured IHS plane. Orientation may
      // still be suggested if all registered zone boxes are strictly apart.
      const card = b.mount.outliers.filter((a) => members.includes(a.id))
      if (card.length && relative.zones.length) {
        result.coolerCheck = 'bounds'
        const distances = card.map((a) => Math.max(...relative.zones.map((q) => Math.min(...overlap(a, q)))))
        result.coolerHits = card.filter((_, i) => distances[i]! > 0.5).map((a) => a.id)
        result.coolerClear = distances.every((d) => d < 0)
      }
    }
  }
  if (
    h?.mounts?.psu &&
    powerKnown(p) &&
    PsuForm.has(h.power, p.factor) &&
    boardFit(h, b).fits &&
    p.size[0] <= h.maxPsu &&
    matchesPowerPosition(powerPosition(h, config, p), p)
  ) {
    const origin = boardOrigin(h, b),
      psu = psuSeat(mountFor(h, config, p), p)
    const hits = b.mount.outliers
      .map((a) => ({ id: a.id, overlap: overlap(move(a, origin), psu.box) }))
      .filter((a) => a.overlap[0] > 0.5 && a.overlap[1] > 0 && a.overlap[2] > 0)
    if (hits.length && hits.every((a) => members.includes(a.id))) {
      result.hits = hits.map((a) => a.id)
      result.intrusion = mm(Math.max(...hits.map((a) => a.overlap[0])))
    }
  }
  return result
}
// Only the mounting interface is variable. Width, length, obstacles and cable
// endpoints all follow this one placement and the original part library.
type PowerFrame = { mounts?: { psu?: Pick<PsuMount, 'positions'> } }
export function powerPositions(h?: PowerFrame): PsuPosition[] {
  const a = h?.mounts?.psu?.positions
  if (!Array.isArray(a) || !a.length || a.length > 16) return []
  return a.filter(
    (o) =>
      o &&
      typeof o.id === 'string' &&
      /^[a-z0-9._-]{1,36}$/i.test(o.id) &&
      typeof o.label === 'string' &&
      (!o.offset || xyz(o.offset)) &&
      (!o.into || xyz(o.into)) &&
      (!o.across || xyz(o.across)) &&
      (!o.depth || (Array.isArray(o.depth) && o.depth.length === 2 && o.depth.every(Number.isFinite))) &&
      [o.hide, o.blocks, o.move, o.show, o.factors].every(
        (a) => !a || (Array.isArray(a) && a.every((k) => typeof k === 'string')),
      ) &&
      (!o.moves ||
        (Array.isArray(o.moves) &&
          o.moves.every(
            (m) =>
              m &&
              Array.isArray(m.ids) &&
              m.ids.every((k) => typeof k === 'string') &&
              xyz(m.translation) &&
              (!m.rotation || xyz(m.rotation)),
          ))),
  )
}
// Visibility comes from the same mount as the occupied ports. Unselected
// hardware stays in the accessory kit, including on an empty chassis.
export function parkedHardware(
  h: PowerFrame & Pick<ChassisInfo, 'activeProfile' | 'caseParts'>,
  selected?: PsuPosition,
  installed?: boolean,
) {
  const shown = new Set(installed ? selected?.show : [])
  const hidden = new Set(selected?.hide)
  for (const id of h?.activeProfile?.hide || []) hidden.add(id)
  for (const item of h?.caseParts?.removed || []) for (const id of item.owners) hidden.add(id)
  for (const p of powerPositions(h)) for (const id of p.show || []) if (!shown.has(id)) hidden.add(id)
  return hidden
}
// An empty chassis uses the stock ribbon bend. The installed assembly
// selects one bend after card and motherboard placement has settled.
export function emptyCaseHidden(h: ChassisInfo) {
  const hidden = parkedHardware(h, undefined, false)
  for (const key of riserHidden(h, undefined)) hidden.add(key)
  return hidden
}

function chooseRiserFold({ v, fit, unplaced }: Pick<FitContext, 'v' | 'fit' | 'unplaced'>) {
  const h = v.chassis,
    c = fit.case,
    seat = c?.riser,
    folds = h?.mounts?.gpu?.riser?.folds
  if (!h || !seat || !folds?.length || !h.keepouts?.length || unplaced.has('chassis')) return
  seat.fold = folds[0]
  if (!v.board || !xyz(c.origin) || unplaced.has('board')) return
  // Profile solids already include the common movement of both sockets.
  const obstacles = (v.board.mount?.outliers || [])
    .filter(
      (q) =>
        validContact(q) &&
        q.min[2] < 0 &&
        !(fit.extension?.omitted && v.board?.extension?.members?.includes(q.id)),
    )
    .map((q) => move(q, c.origin))
  const card = gpuCards({ fit, v }).find(
    (q) => q.bank === 'riser' && q.place !== false && !unplaced.has(q.assetKey),
  )
  if (card) {
    const g = card.info,
      data = g.cableBounds,
      frame = { at: c.rearLocks?.[card.key]?.at ?? seat.at, axes: seat.axes }
    const back = gpuBackBoxes(g, frame)
    if (back.length) obstacles.push(...back)
    else if (
      data?.version === 1 &&
      data.frame?.base === 'edge.tip' &&
      data.frame?.unit === 'mm' &&
      data.frame?.axes?.join?.() === 'tail,awayFromBoard,fanSide' &&
      xyz(g.edge?.tip) &&
      xyz(data.frame.tip) &&
      data.frame.tip.every((n, i) => Math.abs(n - g.edge!.tip![i]!) <= 0.001)
    )
      obstacles.push(...gpuBackBoxes({ edge: g.edge, backKeepouts: data.boxes }, frame))
  }
  if (!obstacles.length) return
  // Compare the portion of each ribbon envelope occupied by nearby parts.
  // Use the worst overlap per slice so nested GPU boxes do not count twice.
  // A small difference from coarse bounds (e.g. screw springs) cannot justify
  // displacing the stock bend. This is a preference, never a fit verdict.
  let best = Infinity
  for (const key of folds) {
    let volume = 0,
      occupied = 0
    for (const q of h.keepouts) {
      if (q.owner !== key || !validContact(q)) continue
      const dims = map3(q.max, (v, i) => v - q.min[i])
      volume += dims[0] * dims[1] * dims[2]
      let peak = 0
      for (const solid of obstacles) {
        const [x, y, z] = overlap(q, solid)
        if (x > 0 && y > 0 && z > 0) peak = Math.max(peak, x * y * z)
      }
      occupied += peak
    }
    if (!volume) return
    const score = occupied / volume
    if (score + 0.01 < best) {
      best = score
      seat.fold = key
    }
  }
}

// Apply measured observations after all mounting checks. A joint observation
// is only evidence for the tested releases, with all of them still installed.
export function finishCaseHardware(ctx: Pick<FitContext, 'v' | 'rows' | 'fit' | 'unplaced' | 'add'>) {
  const { v, rows, fit, unplaced, add } = ctx
  const h = v.chassis,
    c = fit.case
  if (!h || !c || unplaced.has('chassis')) return
  chooseRiserFold(ctx)
  if (!Array.isArray(h.observedContacts)) return
  for (const report of h.observedContacts) {
    if (!['board', 'psu', 'gpu'].includes(report?.key)) continue
    const { key, id, refVersion, riserMount, label, text, when } = report
    if (typeof label !== 'string' || typeof text !== 'string' || !label || !text) continue
    if (riserMount !== undefined && riserMount !== c.riser?.id) continue
    if (!sameRelease(rows[key], id + '@' + refVersion)) continue
    const extra = Object.keys(when || {}) as (keyof NonNullable<typeof when> & HardwareRole)[]
    if (when && (unplaced.has(key) || extra.some((k) => unplaced.has(k) || !sameRelease(rows[k], when[k]))))
      continue
    add(
      'check',
      ['chassis', key, ...extra],
      label,
      text,
      h.manual || rows.chassis?.url,
      key,
      'observedContact',
    )
  }
}

type PowerFit = { factor: unknown; size: Triple }
type PowerRequirements = Pick<PsuPosition, 'depth'> & { factors?: readonly unknown[] }
export const powerKnown = (p?: PowerFit): p is Pick<PsuInfo, 'factor' | 'size'> =>
  !!p &&
  PsuForm.of(p?.factor) !== undefined &&
  Array.isArray(p.size) &&
  p.size.length === 3 &&
  p.size.every((n) => Number.isFinite(n) && n > 0)
export function matchesPowerPosition(position: PowerRequirements | undefined, p: PowerFit) {
  const depth = p?.size?.[0]
  return (
    PsuForm.of(p?.factor) !== undefined &&
    (!position?.factors?.length || PsuForm.has(position.factors, p.factor)) &&
    (!position?.depth || (depth >= position.depth[0] && depth <= position.depth[1]))
  )
}
// A saved mount is a physical choice, even if a new PSU no longer fits.
// Auto placement follows registration order and shares its result with bays.
export function powerPosition(h: ChassisInfo | undefined, config: BuildConfig, p?: PsuInfo) {
  const choices = powerPositions(h)
  const requested = choices.find((m) => m.id === config.psuMount)
  if (requested || !p || PsuForm.of(p.factor) === undefined) return requested || choices[0]
  return (
    choices.find((m) => matchesPowerPosition(m, p)) ||
    choices.find((m) => PsuForm.has(m.factors, p.factor)) ||
    choices[0]
  )
}
export function mountFor(
  h: ChassisInfo,
  config: BuildConfig,
  p?: PsuInfo,
): PsuMount & { position?: PsuPosition } {
  if (!h.mounts) throw Error('Missing chassis mounts')
  const base: PsuMount & { variants?: (PsuMount & { id: string; factors: string[] })[] } = h.mounts.psu
  const position = powerPosition(h, config, p)
  if (position) {
    const { offset = [0, 0, 0], into = base.into, across = base.across } = position
    return {
      ...base,
      at: plus(plus(base.at, offset), position.seatDelta || [0, 0, 0]),
      into,
      across,
      position,
    }
  }
  const alt = base.variants?.find((m) => m.id === config.psuMount && PsuForm.has(m.factors, p?.factor))
  return alt || base
}
export function checkCase({
  v,
  rows,
  fit,
  config,
  add,
  unplaced,
}: Pick<FitContext, 'v' | 'rows' | 'fit' | 'config' | 'add' | 'unplaced'>) {
  const { chassis: h, board: b, psu: p, cooler: t } = v
  const m = h?.mounts
  const origin = m && boardOrigin(h, b)
  const rearSockets = h && checkRearConnectors({ board: b, chassis: h, origin, fit, add, unplaced })
  if (!m || !origin) return
  const url = rows.chassis?.url
  if (CardLayout.is(h.layout, CardLayout.DIRECT) && !PegMount.is(b?.pegMount?.kind, PegMount.REAR_DIRECT))
    add(
      'note',
      ['chassis', 'board'],
      '直插布局 · 无转接线',
      '显卡直接插入主板 PCIe 插槽。' +
        (h.sideRad?.length ? '侧面可选 ' + h.sideRad.join(' / ') + ' mm 冷排，需核对水室、风扇和管路。' : ''),
      url,
    )
  const board = b?.mount
  const thickness = bearingDepth(m.board, board)
  const mounted = b && !unplaced.has('board')
  const c: CaseFit = { origin, fans: [], gpus: [], metrics: [], accessories: fit.expansion?.accessories }
  fit.case = c
  if (h.activeProfile) c.activeProfile = h.activeProfile
  if (h.caseParts) c.accessoryMoves = h.caseParts.moves
  if (mounted && h.boardSlides?.length) {
    c.boardSlides = boardSlideMoves(h, b, p, config)
    for (const slide of c.boardSlides) {
      if (slide.offset > 0 || slide.manual)
        add(
          slide.limited ? 'check' : 'note',
          ['chassis', 'board'],
          slide.limited
            ? '滑轨已到限位'
            : slide.manual
              ? '手动调整滑轨'
              : slide.allowance > slide.minimum
                ? '为主板供电线留出通道'
                : '按主板宽度调整',
          slide.label +
            ' · ' +
            mm(slide.width) +
            ' mm · ' +
            mm(slide.offset) +
            ' / ' +
            mm(slide.travel) +
            ' mm',
          slide.source,
        )
    }
  }
  const removed = (m.fans || []).filter(
    (s) => s.installed?.length && Array.isArray(config.removedFans) && config.removedFans.includes(s.id),
  )
  if (removed.length) {
    c.removedFans = removed.map((s) => s.id)
    add(
      'note',
      ['chassis', 'fan'],
      '已手动拆下原装风扇',
      removed.map((f) => f.label).join('、') + ' 已移除，检查和管线计算使用拆下后的净空。',
      h.manual,
    )
  }
  const powerMount = mountFor(h, config, p)
  if (powerMount.position) {
    c.powerMount = powerMount.position
    if (c.powerMount.estimatedFace)
      add('check', ['psu', 'chassis'], 'SFX 支架孔位待核', c.powerMount.note ?? '', c.powerMount.url, 'psu')
    if (config.psuMount && config.psuMount !== c.powerMount.id)
      add(
        'check',
        ['chassis', 'psu'],
        '电源挂位已更新',
        '清单中的挂位在此版本不可用，暂用' + c.powerMount.label + '。',
        h.manual,
      )
  }
  const rear = rearOptions(h).find((m) => m.id === config.rearMount)
  if (rear) {
    c.rear = rear
    add(
      'note',
      ['chassis', 'cooler'],
      '后置交流入口 · ' + rear.label,
      '后架、交流入口和后置风扇孔位随安装方向调整。机内延长线的实际走向需要另行核实。',
      rear.url || h.manual,
      'chassis',
    )
  }
  const metric = (label: string, used: number, limit: number | undefined, key: string, comment = '') => {
    if (limit == null || !Number.isFinite(used) || !Number.isFinite(limit)) return
    c.metrics.push({ label, key, used: mm(used), limit: mm(limit), free: mm(limit - used), comment })
  }
  if (CardLayout.is(h.layout, CardLayout.RISER)) checkRiser({ v, rows, fit, config, add, unplaced })
  if (CardLayout.is(h.layout, CardLayout.BKB)) checkRearDirect({ v, fit, add, unplaced })
  // A physical opening, the moving edge and the fastener registration
  // must refer to the same slot, even when the board starts on window 2.
  const registerPlate = (
    id: string,
    role: string,
    first: number,
    seat: SlotSeat | undefined,
    tip: Triple | undefined,
    plate?: RearPlate,
    profile?: ContactProfile,
    bank = 'direct',
  ) => {
    const receiver = gpuWindows(h, bank)?.receiver
    if (!mounted || !receiver) return
    const r = bank === 'rear' ? c.rearDirect : bank === 'riser' ? c.riser : undefined
    const reg = r
      ? plateRegistrationAt(
          receiver,
          first,
          r.at,
          r.axes,
          tip,
          plate,
          (m.gpu.riser as (RiserSpec & { engagement?: { range: Pair } }) | undefined)?.engagement,
        )
      : plateRegistration(receiver, first, origin, seat, tip, plate, profile)
    if (!reg) return
    ;(c.rearLocks ??= {})[id] = reg
    const names = reg.locks.map((l) => l.position).join('、')
    const margin = mm(Math.min(...reg.locks.map((l) => l.clearance)))
    const delta = mm(Math.max(...reg.locks.map((l) => Math.max(Math.abs(l.above), Math.abs(l.below)))))
    const pin = margin < 0 ? '螺杆超出孔边 ' + -margin + ' mm' : '螺杆至孔边最小余量 ' + margin + ' mm'
    const stop = reg.limited
      ? reg.obstacles.length
        ? '锁紧位置与 ' + reg.obstacles.join('、') + ' 相交。'
        : '锁紧位置超出已核对的插入范围。'
      : ''
    const depth = reg.proven && !r ? '卡边离板面基准 ' + mm(reg.depth) + ' mm。' : ''
    const result = reg.seated ? '按模型孔位与承压面计算。' : '保留插槽位置，未装入偏离的固定螺钉。'
    add(
      reg.seated ? 'note' : 'check',
      [role, 'board', 'chassis'],
      (role === 'gpu' ? '显卡' : '扩展卡') + '挡片 · ' + (reg.seated ? '固定点对齐' : '核对固定点'),
      '第 ' + names + ' 槽。' + pin + '，压紧面最大偏差 ' + delta + ' mm。' + depth + stop + result,
      url,
      role,
    )
  }
  const orientedBox = c.gpu
  const gpuList = gpuCards({ fit, v, rows })
  c.gpus = []
  const orient = gpuList.find((q) => q.place !== false && q.bank !== 'direct')
  if (c.riser && orient) c.riser.cardKey = orient.key
  if (c.rearDirect && orient) c.rearDirect.cardKey = orient.key
  delete c.gpu
  for (const card of gpuList) {
    const { key, assetKey, bank, position, location, first, span, info: g, row } = card
    if (!g?.size || !row || card.place === false) continue
    const oriented = bank === 'riser' ? c.riser : bank === 'rear' ? c.rearDirect : undefined
    const windows = gpuWindows(h, bank)
    if (!windows || (bank !== 'direct' && !oriented)) {
      unplaced.add(assetKey)
      continue
    }
    const unit: GpuPlacement = { key, assetKey, bank, position, location, first, firstSlot: first, span }
    c.gpus.push(unit)
    const main = key === 'gpu'
    const independent = bank === 'direct' && windows !== m.gpu
    const report: ReportIssue = main
      ? add
      : (level, keys, label, ...rest) =>
          add(level, keys, (location || key) + ' · ' + row.name + ' · ' + label, ...rest)
    const wanted = windows.receiver?.profile ?? (windows.lowProfile ? 'low' : 'full')
    let plate = g.rearPlate
    if (g.rearPlates) {
      const { current } = insertAt(g.modules, wanted)
      const option = current?.id === wanted && g.rearPlates[wanted]
      if (option && CardProfile.same(option.profile, wanted) && current.ids.length) {
        unit.gpuBracket = wanted
        plate = option
        report(
          'note',
          ['gpu', 'chassis'],
          '显卡挡板',
          wanted === 'low' ? '已按机箱开口选用半高挡板。' : '已按机箱开口选用全高挡板。',
          url,
          'gpu',
        )
      } else {
        report('bad', ['gpu', 'chassis'], '显卡挡板不匹配', '显卡缺少与机箱开口对应的挡板。', url)
        unplaced.add(assetKey)
      }
    } else if (
      (plate?.profile || g.profile || windows.lowProfile) &&
      !CardProfile.same(plate?.profile ?? g.profile, wanted)
    ) {
      report(
        'bad',
        ['gpu', 'chassis'],
        '显卡挡板不匹配',
        windows.lowProfile ? '该组开口仅支持半高挡板。' : '该组开口要求全高挡板。',
        url,
      )
      unplaced.add(assetKey)
    }
    const start = windows.firstPosition ?? 1
    const slotLimit = !oriented && !independent ? h.gpuDepthBySlot?.[position - 1] : undefined
    const pitch = windows.receiver?.pitch || reference.pitch
    const depth = independent ? (windows.gpuD ?? windows.slots * pitch) : h.gpuD
    const depthLimit = oriented?.depth ?? Math.min(slotLimit ?? depth, depth)
    const capacity = oriented?.capacity ?? Math.max(0, windows.slots - first)
    const required = bank === 'rear' || depth > windows.slots * pitch + 1e-4 ? span : slotCount(g)
    if (
      bank === 'riser' &&
      !unplaced.has(assetKey) &&
      g.size[2] <= depthLimit &&
      sandwichBracketReview(h, span)
    ) {
      report(
        'check',
        ['gpu', 'chassis'],
        '核对双槽挡板与后框间隙',
        '2.00 槽档位的部分双槽挡板与后框或横梁局部相交。请核对挡板折边，散热器高度允许时优先选 2.25 槽或更宽档位。',
        h.manual,
        'chassis',
      )
    }
    if (bank === 'direct' && (position < start || slotLimit === 0 || g.size[2] > depthLimit)) {
      report(
        'bad',
        ['gpu', 'chassis'],
        position < start || slotLimit === 0 ? '该插槽没有对应显卡开口' : '显卡厚度超出该槽限值',
        '主板第 ' +
          position +
          ' 槽，显卡厚 ' +
          fmt(g.size[2]) +
          '，当前允许 ' +
          fmt(position < start ? 0 : depthLimit) +
          '。',
        url,
        'gpu',
      )
      unplaced.add(assetKey)
    } else if (!oriented && !independent && h.gpuDepthBySlot && slotLimit == null) {
      report(
        'check',
        ['gpu', 'chassis'],
        '显卡槽位限厚待核',
        '机箱未列出主板第 ' + position + ' 槽的厚度限制。',
        url,
        'gpu',
      )
    }
    if (required > capacity) {
      report(
        'bad',
        ['gpu', 'chassis'],
        '显卡占用槽数超限',
        '需要 ' +
          required +
          ' 个挡片位，' +
          (oriented?.label || '机箱') +
          '提供 ' +
          capacity +
          ' 个。' +
          (bank === 'riser' && first && required <= windows.slots
            ? '请把转接座装回原位。'
            : first && !oriented
              ? '所选槽对应机箱第 ' + (first + 1) + ' 挡。'
              : ''),
        url,
      )
      unplaced.add(assetKey)
    }
    if (!main && (g.rad || g.radiator)) {
      unplaced.add(assetKey)
      report(
        'bad',
        ['gpu', 'chassis'],
        '附加显卡冷排尚无独立挂位',
        '请将带独立冷排的显卡设为主显卡，再选择冷排安装位置。',
        row.url,
        'gpu',
      )
      continue
    }
    const local = new Set(unplaced)
    if (!main) {
      local.delete('gpu')
      if (unplaced.has(assetKey)) local.add('gpu')
    }
    const limits: GpuClearance = independent
      ? {
          length: windows.maxLength ?? windows.maxGpu,
          width: windows.gpuH,
          removed: [],
        }
      : gpuLimits(h, g, { ...fit, case: unit }, local, report)
    if (local.has('gpu')) unplaced.add(assetKey)
    for (const [dim, n, limit] of [
      ['长度', g.size[0], limits.length],
      ['高度', g.size[1], limits.width],
      ['厚度', g.size[2], depthLimit],
    ] as const) {
      if (limit != null && (!main || independent) && n > limit && !unplaced.has(assetKey)) {
        report(
          'bad',
          ['gpu', 'chassis'],
          '显卡' + dim + '超限',
          fmt(n) + '，当前上限 ' + fmt(limit) + '。',
          url,
        )
        unplaced.add(assetKey)
      }
    }
    unit.gpuClearance = { ...limits }
    if (limits.length != null && Number.isFinite(limits.length))
      unit.gpuMargin = mm(limits.length - g.size[0])
    const removalNote = (key: 'length' | 'width') => {
      const labels = limits.removed?.filter((o) => o[key] !== undefined).map((o) => o.label)
      return labels?.length ? '按拆下' + labels.join('、') + '后计算' : ''
    }
    const gauge = (label: string, value: number, max: number | undefined, note: string) =>
      metric(main ? label : (location || key) + ' · ' + label, value, max, 'gpu', note)
    gauge('卡长', g.size[0], limits.length, removalNote('length'))
    gauge('卡高', g.size[1], limits.width, removalNote('width'))
    const thicknessNote =
      slotLimit != null
        ? '主板第 ' + position + ' 槽'
        : oriented?.depth != null && oriented.depth < h.gpuD
          ? '按当前档位测至侧板内平面，未计挡片及侧板折边'
          : ''
    gauge(
      '卡厚',
      g.size[2],
      depthLimit,
      [g.slotEnvelope ? '按 ' + g.slots + ' 槽包络估算' : '', thicknessNote].filter(Boolean).join('，'),
    )
    const seat = gpuSeat(b, card)
    const tip = gpuTip(card)
    const profile =
      (card.socket && cardTrial(card.socket, g, fit.expansion)) ??
      seat?.engagement?.profiles?.[row.id + '@' + row.product?._bundle?.version]
    if (!unplaced.has(assetKey)) registerPlate(key, 'gpu', first, seat, tip, plate, profile, bank)
    const lock = c.rearLocks?.[key]
    const lift = lock?.lift ?? card.insertion?.lift ?? 0
    const frame = mounted ? gpuFrame(seat, origin, lift) : undefined
    if (g.backKeepouts?.length && !unplaced.has(assetKey)) {
      const pose = oriented ? { at: lock?.at ?? oriented.at, axes: oriented.axes } : frame
      unit.backBoxes = gpuBackBoxes(g, pose, tip)
    }
    if (oriented) {
      unit.gpu = orientedBox
      if (lock?.lift && unit.gpu) unit.gpu = move(unit.gpu, times(oriented.axes[1], lock.lift))
    } else {
      const corner = windows.at && plus(windows.at, [0, -first * pitch, 0])
      unit.gpu = directGpuBox(g, frame || undefined, corner, tip)
    }
    if (main) {
      c.firstSlot = first
      c.gpu = unit.gpu
      if (unit.gpuBracket) c.gpuBracket = unit.gpuBracket
      if (limits.removed) c.gpuClearance = unit.gpuClearance
      fit.gpuMargin = unit.gpuMargin
    }
    if (!unplaced.has(assetKey)) {
      const documented = !independent && h.gpuSupport?.includes(row.name)
      if (documented)
        report(
          'ok',
          ['chassis', 'gpu'],
          '原厂列为支持',
          row.name + ' 在机箱厂商列出的显卡之中。适用原装 ' + windows.slots + ' 槽布局。',
          url,
          'gpu',
        )
      if (mounted) {
        const effective = tip && { ...g, edge: { ...g.edge, tip } }
        if (oriented) unit.gpuFeed = rearPowerAxis(h, g, { ...oriented, at: lock?.at || oriented.at })
        else if (frame && effective) unit.gpuFeed = gpuPowerAxis(h, effective, frame)
        // The legacy riser gauge uses its second dimension for card height.
        if (main && bank !== 'riser') c.gpuFeed = unit.gpuFeed
      }
      const clearance = [limits.length, limits.width, depthLimit]
      if (xyz(g.installation) && g.installation.some((n, i) => n > (clearance[i] ?? Infinity))) {
        report(
          'check',
          ['gpu', 'chassis'],
          '显卡安装预留与实物外廓不同',
          '显卡手册要求预留 ' +
            g.installation.join(' × ') +
            ' mm，机箱限值 ' +
            clearance.map((n) => (n != null && Number.isFinite(n) ? mm(n) : '待核对')).join(' × ') +
            ' mm。' +
            (documented ? '机箱厂商列为支持。' : '') +
            '请复核插槽挡片、卡扣与侧板。',
          g.installationUrl || row.url,
          'gpu',
        )
      }
      report(
        'check',
        ['gpu', 'chassis'],
        unit.gpuFeed?.distance != null
          ? (unit.gpuFeed.boundary === 'extent' ? '供电口轴线至机箱外廓约 ' : '供电口轴线至侧板约 ') +
              fmt(unit.gpuFeed.distance)
          : '复核挡片与供电插头',
        (limits.removed?.length ? '拆下' + limits.removed.map((o) => o.label).join('、') + '后，' : '') +
          (m.fans?.some((seat) => seat.reducesGpuLength) ? '未扣风扇的卡长余量 ' : '卡长余量 ') +
          (unit.gpuMargin != null && Number.isFinite(unit.gpuMargin) ? fmt(unit.gpuMargin) : '待核对') +
          '，限高 ' +
          (limits.width != null && Number.isFinite(limits.width) ? fmt(limits.width) : '待核对') +
          '。' +
          (g.slotEnvelope
            ? '以双槽空间代替实测厚度，长方体轮廓未扣除挡片压条、螺钉和 PCB 插槽的让位。'
            : '') +
          (unit.gpuFeed?.boundary === 'extent'
            ? '沿出线方向估算至机箱外廓，未扣板件、插头及折弯空间。请核对线材。'
            : unit.gpuFeed
              ? '沿插座中心出线方向测至侧板内平面，未扣插头、线束和弯折半径。请核对线材。'
              : '请核对插头弯折、锁扣与侧板。'),
        row.url,
      )
    }
  }
  for (const card of fit.expansion?.cards || [])
    if (card.place && card.socket && card.first != null) {
      if (!card.row) continue
      const { info } = card.row,
        slot = card.socket
      registerPlate(
        card.key,
        'aic',
        card.first,
        slot.seat,
        cardEdgeAt(info, slot.mechanical),
        alternatePlate(card.bracket ?? undefined) || info.rearPlate,
        cardTrial(slot, info, fit.expansion),
      )
    }
  if (powerKnown(p)) {
    metric('电源深度', p.size[0], h.maxPsu, 'psu', h.psuLengthBasis === 'reference' ? '为参考值' : '')
    const position = c.powerMount
    if (!unplaced.has('psu') && position?.factors?.length && !PsuForm.has(position.factors, p.factor)) {
      add(
        'check',
        ['psu', 'chassis'],
        '电源安装孔位待核实',
        '当前支架按 ' +
          position.factors.join(' / ') +
          ' 孔位定位。' +
          (PsuForm.has(h.power, p.factor) ? '机箱标称支持 ' + p.factor + '，' : '') +
          '尚未定位该规格的固定孔或转接件，暂不装入。',
        position.url || h.manual,
        'psu',
      )
      unplaced.add('psu')
    }
    if (
      !unplaced.has('psu') &&
      position?.depth &&
      (p.size[0] < position.depth[0] || p.size[0] > position.depth[1])
    ) {
      add(
        'check',
        ['psu', 'chassis'],
        '超出已校核的支架深度',
        position.label + ' 已定位 ' + position.depth.join('–') + ' mm 深的电源，请换挂位或核对绑带。',
        position.url || h.manual,
        'psu',
      )
      unplaced.add('psu')
    }
    if (!unplaced.has('psu')) c.psu = psuSeat(powerMount, p)
    const gap = c.psu && outletSpace(h, c.psu, p)
    if (gap) {
      c.outletSpace = gap
      const short = gap.upperBound < gap.required
      add(
        short && p.sideClearanceGrade === 'verified' ? 'bad' : 'check',
        ['psu', 'chassis'],
        short ? '侧出线净空不足' : '侧出线净空待核',
        '模组侧至机箱外廓最多 ' +
          fmt(gap.upperBound) +
          '，要求留出 ' +
          fmt(gap.required) +
          (short ? '。请换电源位置或机箱。' : '。还需扣除侧板、内框和走线障碍。'),
        p.sideClearanceSource || rows.psu?.url,
        'psu',
      )
    }
  }
  if (mounted && board) {
    const { io, trayZ } = m.board
    const posts = registerStandoffs(m.board, board, origin)
    if (posts && 'points' in posts && posts.points) c.posts = posts
    if (posts && Number.isFinite(posts.worst)) {
      c.error = mm(posts.worst)
      const adjust = postInstructions(posts)
      add(
        posts.ok ? (adjust ? 'note' : 'ok') : 'check',
        ['board', 'chassis'],
        posts.ok ? '对齐 ' + posts.count + ' 个主板安装孔' : '核对主板支柱',
        adjust + '板面至柱顶 ' + thickness + ' mm，孔心最大偏差 ' + fmt(posts.worst) + '。',
        h.manual,
        'chassis',
      )
    } else add('check', ['board', 'chassis'], '核对安装孔', '尚不能逐一对应板上安装孔与机箱支柱。', h.manual)
    if (board.io) {
      const br = move(board.io, origin)
      c.rearOffset = mm(Math.hypot(...([1, 2] as const).map((i) => midpoint(br)[i] - midpoint(io)[i])))
      add(
        'check',
        ['board', 'chassis'],
        '后置 I/O 窗口',
        '开口 ' +
          fmt(io.max[1] - io.min[1]) +
          ' × ' +
          fmt(io.max[2] - io.min[2]) +
          '，挡板外沿与窗口中心偏差 ' +
          fmt(c.rearOffset) +
          '。另核卡舌和止口。',
        h.manual,
      )
    }
    const parts = board.outliers.filter(
      (a) =>
        !c.accessories?.some((e) => e.omitted && e.members.includes(a.id)) &&
        !(config.omitCard && b.extension?.members?.includes(a.id)),
    )
    if (trayZ != null && thickness != null && Number.isFinite(trayZ)) {
      // Rear sockets have their own aperture report, including the deepest
      // projection in the absence of drawings. Keep checking other outliers.
      const deepest = parts
        .filter((a) => a.min[0] >= 0 && !rearSockets?.has(a.id))
        .sort((a, b) => a.min[2] - b.min[2])[0]
      if (deepest) {
        const available = origin[2] - thickness - trayZ
        const depth = -deepest.min[2] - thickness
        c.trayGap = mm(available - depth)
        const sample = rows.board && rows.chassis?.product?.trayChecks?.[profileCheckKey(h, rows.board.id)]
        if (
          rows.board &&
          sample?.source &&
          (sample.source === rows.board.product?.modelUrl ||
            sample.source === 'partscope:' + rows.board.id + '@' + rows.board.product?._bundle?.version)
        ) {
          // The longest rear socket may clear an opening entirely. Report
          // the closest installed part, not a fictitious solid tray there.
          const close = Array.isArray(sample.near)
            ? sample.near
                .filter(
                  (q) =>
                    q?.frame === m.board.owner &&
                    Number.isFinite(q.gap) &&
                    q.gap >= 0 &&
                    parts.some((p) => p.id === q.part && !rearSockets?.has(p.id)),
                )
                .sort((a, b) => a.gap - b.gap)[0]
            : undefined
          if (close) c.traySurface = { ...close }
        }
        if (c.trayGap < 1.5) {
          const gap = c.traySurface?.gap
          const local =
            gap === undefined
              ? ''
              : gap < 0.001
                ? c.traySurface?.part + ' 与托盘模型接触或相交。'
                : '计入开孔后，' + c.traySurface?.part + ' 至托盘的模型间隙约 ' + fmt(gap) + '。'
          const delta = c.trayGap < 0 ? '超出平面 ' + fmt(-c.trayGap) : '平面余量 ' + fmt(c.trayGap)
          add(
            'check',
            ['board', 'chassis'],
            '背面净空临界',
            deepest.id +
              ' 从板底伸出约 ' +
              fmt(depth) +
              '，支柱高 ' +
              fmt(available) +
              '，' +
              delta +
              '。' +
              local +
              '请实测局部开孔和公差。',
            h.manual,
            'board',
          )
        }
      }
    }
    if (c.psu && p && thickness != null && board.width != null && board.height != null) {
      const pcb = {
        min: plus(origin, [0, -board.height, -thickness]),
        max: plus(origin, [board.width, 0, 0]),
      }
      const base = { id: 'PCB', ...powerClearance(pcb, c.psu.box) }
      // Only in-plane, directly opposed faces are a board-edge dimension.
      if (!base.overlap && (base.axis === 'x' || base.axis === 'y')) {
        c.boardPsuAxis = base.axis
        c.boardPsuGap = mm(base.distance)
        c.boardPsuSpan = base.span
      }
      // A fixed I/O shield can reach the PSU before the PCB does. Use the
      // same registration tolerance for both, including adjustable brackets.
      const alignmentTolerance = 0.2
      if (base.overlap > alignmentTolerance) {
        add(
          'bad',
          ['board', 'psu', 'chassis'],
          '电源与主板重叠',
          '电源与基板包围盒在三个方向均重叠，' +
            clearanceName[base.axis] +
            '重叠约 ' +
            fmt(base.overlap) +
            '。核对电源安装方向、托架与主板版型。',
          h.manual,
          'psu',
        )
        unplaced.add('psu')
      } else {
        const accessories = parts.map((a) => ({ id: a.id, ...powerClearance(move(a, origin), c.psu!.box) }))
        const colliding = accessories.filter((q) => q.overlap > alignmentTolerance)
        const nearest = accessories.reduce(
          (a, q) => (q.distance < a.distance || q.overlap > a.overlap ? q : a),
          base,
        )
        c.psuGap = mm(nearest.distance)
        if (nearest.overlap > 0) c.psuOverlap = mm(nearest.overlap)
        c.psuGapAxis = nearest.axis
        c.nearestPart = nearest.id
        const dimension = clearanceName[nearest.axis] + '包围盒距离'
        if (colliding.length) {
          const removable = colliding.every((a) => b.extension?.members?.includes(a.id))
          add(
            'bad',
            ['board', 'psu', 'chassis'],
            removable ? '竖卡与电源包络相交' : '主板附件与电源包络相交',
            colliding.map((a) => a.id).join('、') +
              ' 与电源包围盒相交，其中 ' +
              nearest.id +
              clearanceName[nearest.axis] +
              '重叠约 ' +
              fmt(nearest.overlap) +
              '。' +
              (removable
                ? p.factor +
                  ' 规格符合机箱。' +
                  (fit.extension?.uses?.length
                    ? '选中的硬盘依赖竖卡，请先更换盘位。'
                    : '取下 ' + b.extension?.name + ' 可释放此空间。')
                : '请更换部件或核实支架。'),
            removable ? b.extension?.url : h.manual,
            'board',
          )
          unplaced.add('psu')
        } else if (c.psuGap < 2)
          add(
            'check',
            ['board', 'psu', 'chassis'],
            '预留供电线折弯空间',
            (nearest.id === 'PCB' ? '板边' : nearest.id) +
              ' 至电源的' +
              dimension +
              '仅 ' +
              fmt(c.psuGap) +
              '。先接主板供电，再装电源。插头与线束需实物复核。',
            h.manual,
            'psu',
          )
        else
          add(
            'note',
            ['board', 'psu', 'chassis'],
            c.boardPsuGap != null ? '主板与电源间距 ' + fmt(c.boardPsuGap) : '主板与电源包围盒间距',
            (fit.extension && !fit.extension.omitted ? fit.extension.name + ' 已装入。' : '') +
              (base.axis === 'x' || base.axis === 'y' ? '板边' : '基板') +
              '至电源的' +
              clearanceName[base.axis] +
              '包围盒距离约 ' +
              fmt(base.distance) +
              '。' +
              (nearest.id === 'PCB'
                ? ''
                : '最近的附件为 ' + nearest.id + '，' + dimension + '约 ' + fmt(c.psuGap) + '。') +
              '未计插头和线束。',
            h.manual,
            'psu',
          )
      }
    }
  } else if (mounted)
    add('check', ['board', 'chassis'], '安装基准待核对', '仅按板型对齐，缺少同版主板机械数据。', url)
  // Keep power clearance local to each card. A remote installation does
  // not turn the motherboard's other PCIe slots into riser positions.
  for (const card of c.gpus) {
    const { gpu, assetKey, bank } = card
    if (!gpu || !c.psu || !p || unplaced.has('psu')) continue
    const main = assetKey === 'gpu'
    const label = main ? '' : (card.location || card.key) + ' · '
    // A rejected card still has a candidate pose. Measure it without
    // treating the comparison as an installation or routing cables to it.
    if (m.psu.gpuBay) {
      const item = gpuList.find((q) => q.assetKey === assetKey)!
      const seat =
        bank === 'riser'
          ? c.riser
          : bank === 'rear'
            ? c.rearDirect
            : gpuFrame(gpuSeat(b, item), origin, c.rearLocks?.[card.key]?.lift ?? item.insertion?.lift ?? 0)
      if (seat) {
        const frame = { axes: seat.axes, at: c.rearLocks?.[card.key]?.at ?? seat.at }
        const bay = measurePowerBay(h, c.psu, p, item.info, frame, gpuTip(item))
        if (bay) {
          card.powerBay = bay
          const report = powerBayReport(bay, unplaced.has(assetKey))
          add(report.level, ['gpu', 'chassis', 'psu'], label + report.label, report.text, h.manual, 'chassis')
        }
      }
    }
    if (unplaced.has(assetKey)) continue
    if (bank !== 'direct') {
      if (gpuOverlap(c, card, { ...c.psu, size: p.size }, 0.2)) {
        unplaced.add(assetKey)
        add(
          'bad',
          ['gpu', 'chassis', 'psu'],
          label + (bank === 'rear' ? '背面显卡与电源空间重叠' : '转接显卡与电源空间重叠'),
          bank === 'rear'
            ? '背面显卡和电源的安装包络相交。请调整电源挂位或换用更短的显卡。'
            : c.riser?.label + ' 下两者安装包络相交。请调整转接座或电源挂位，复核卡尾与电源外壳。',
          h.manual,
          'chassis',
        )
      }
      continue
    }
    const [x, y, z] = map3(overlap(c.psu.box, gpu), (d) => (Math.abs(d) < 1e-9 ? 0 : d))
    if (x <= 0 || z <= 0) continue
    if (y > 0) {
      unplaced.add(main ? 'psu' : assetKey)
      add(
        'bad',
        ['psu', 'gpu', 'chassis'],
        label + '电源侵入显卡区域',
        '两者垂直重叠 ' + fmt(y) + '。',
        h.manual,
      )
    } else if (powerMount.into[1] < -0.99 && c.psu.box.min[1] >= gpu.max[1]) {
      card.cableGap = mm(-y)
      c.cableGap = Math.min(c.cableGap ?? Infinity, card.cableGap)
      add(
        'check',
        ['psu', 'gpu', 'chassis'],
        label + '电源模组出线空间 ' + fmt(card.cableGap),
        '电源出线面到显卡上方的包络距离，未扣除插头与线缆。',
        h.manual,
      )
    } else {
      card.gpuPsuGap = mm(-y)
      if (main) c.gpuPsuGap = card.gpuPsuGap
      add(
        'note',
        ['psu', 'gpu', 'chassis'],
        label + '电源与显卡垂直间距 ' + fmt(card.gpuPsuGap),
        '按外壳包络测量。隔板、进风空间与出线方向另行核对。',
        h.manual,
      )
    }
  }
  const details = mounted ? coolerParts(v, config, origin) : null
  if (fit.fanSet?.length) {
    checkFanBank({ v, rows, fit, config, add, unplaced, c, details })
  } else checkUnit({ v, rows, fit, config, add, unplaced, c, details })
  if (t && fit.air != null) {
    if (mounted && board?.cpu) {
      const cpu = board.cpu,
        die = plus(midpoint(cpu), origin)
      const base = origin[2] + cpu.max[2] + topOffset(v.cpu, v.board)
      c.cooler = box(
        [die[0] + (t.dual && !config.singleFan ? 12.5 : 0), die[1], base + fit.air / 2],
        [t.dual && config.singleFan ? 127 : t.size[0], t.size[1], fit.air],
      )
      if (details) {
        const br = turned(box(t.offset || [0, 0, fit.air / 2], t.size), t.turns)
        c.cooler = move(br, details.seat)
        c.coolerZones = details.zones
        if (v.cooler?.modules) c.coolerInsert = insertAt(v.cooler.modules, config.insert).current?.id
        c.coldPlate = details.seat
        if (!unplaced.has('cooler')) {
          for (const card of c.gpus) {
            if (!card.backBoxes?.length || unplaced.has(card.assetKey)) continue
            const hits = new Map<string, { part: string; depth: number }>()
            for (const body of card.backBoxes) {
              for (const part of details.zones) {
                const depth = Math.min(...overlap(body, part))
                const name = body.label || body.id || '显卡背板'
                if (depth > 0.01 && depth > (hits.get(name)?.depth ?? 0))
                  hits.set(name, { part: part.label || part.id, depth })
              }
            }
            if (hits.size)
              add(
                'warn',
                ['gpu', 'cooler'],
                (card.location ? card.location + ' · ' : '') + '显卡背面与散热器可能干涉',
                [...hits]
                  .map(([name, hit]) => name + ' 与 ' + hit.part + ' 的包络重叠约 ' + fmt(hit.depth))
                  .join('，') + '。请核对局部轮廓，尝试调整散热器朝向或更换安装槽。',
                rows.gpu?.url,
                'cooler',
              )
          }
          const rail = m.fans.filter((s) => h.groups?.sideBracket?.includes(s.owner) && s.into[2] < -0.99)
          const railZ = Math.min(...rail.map((a) => a.at[2]))
          const exceedsSide =
            h.maxAirWithSideBracket != null &&
            Number.isFinite(h.maxAirWithSideBracket) &&
            fit.air > h.maxAirWithSideBracket
          if (
            exceedsSide ||
            (c.cooler.max[2] > railZ && rail.some((s) => xy(c.cooler!, box(s.at, [s.size, s.size, 1]))))
          ) {
            const occupied = c.fans.some((s) => h.groups?.sideBracket?.includes(s.owner))
            c.removeSideBracket = true
            add(
              occupied ? 'bad' : 'check',
              ['chassis', 'cooler', ...(occupied ? ['fan'] : [])],
              occupied ? '侧扇需要已移除的支架' : '拆下侧面风扇支架',
              '鳍片超出支架所在平面约 ' +
                fmt(exceedsSide ? fit.air - h.maxAirWithSideBracket! : c.cooler.max[2] - railZ) +
                '。试装保留机箱侧网，取下侧支架和固定件。' +
                (occupied ? '请移除侧扇或另选安装位。' : '该位置不能再装侧扇或冷排。'),
              h.manual,
              occupied ? 'fan' : 'chassis',
            )
            if (occupied) {
              if (!fit.fanSet) unplaced.add('fan')
              else {
                for (const seat of c.fans)
                  if (h.groups?.sideBracket?.includes(seat.owner)) blockFan(fit, seat, '侧扇需要已移除的支架')
                finishFans(fit, unplaced)
              }
            }
          }
          if (c.psu && !unplaced.has('psu')) {
            // Only parts at a matching height and depth constrain the
            // horizontal separation. Keep the PSU visible when a fan fouls it.
            const clear = details.zones
              .map((g) => ({ label: g.label, d: overlap(g, c.psu!.box) }))
              .filter(({ d }) => d[1] > 0 && d[2] > 0)
              .sort((a, b) => b.d[0] - a.d[0])[0]
            if (clear) {
              const free = (c.coolerPsuGap = mm(-clear.d[0]))
              const severe = free < -0.5,
                tight = free < 2
              const label = clear.label || '散热器'
              if (tight) {
                add(
                  severe ? 'bad' : 'check',
                  ['cooler', 'psu', 'chassis'],
                  severe ? label + ' 与电源位置重叠' : label + ' 紧邻电源',
                  '电源规格符合。按当前孔位，' +
                    label +
                    ' 与电源侧壁' +
                    (free < 0 ? '重叠约 ' + fmt(-free) : '相距约 ' + fmt(free)) +
                    '。' +
                    (severe
                      ? '请核对风扇位置、支架与其他可用扣具。'
                      : '这里接近图像配准误差，需实测风扇角垫、扣具和电源折边。'),
                  h.manual,
                  'cooler',
                )
                if (severe) unplaced.add('cooler')
              }
            }
          }
        }
      }
    }
    // The rated height assumes a reference socket. Measure from the installed
    // IHS, never the lowest mesh of a bracket or an offset cooler envelope.
    const seat = mounted && !unplaced.has('cpu') && packagePlanes(v.cpu) && coldPlate(v, origin)
    const wall = h.sideInnerZ?.positive
    const panelLimit = seat && wall != null && Number.isFinite(wall) ? mm(wall - seat[2]) : Infinity
    let limit = Math.min(h.maxAir, panelLimit)
    if (c.cooler && !unplaced.has('fan')) {
      const cooler = c.cooler,
        base = seat ? seat[2] : cooler.min[2]
      for (const seat of c.fans)
        if (
          seat.owner !== 'cooler' &&
          seat.into[2] < -0.99 &&
          seat.box.max[2] > base &&
          xy(cooler, seat.box)
        ) {
          limit = Math.min(limit, mm(seat.box.min[2] - base))
        }
    }
    const panel = limit < h.maxAir && limit === panelLimit
    if (panel) {
      fit.airMargin = mm(limit - fit.air)
      add(
        fit.airMargin < 0 ? 'bad' : fit.airMargin < 1 ? 'check' : 'ok',
        ['chassis', 'cooler', 'board', 'cpu'],
        fit.airMargin < 0 ? '散热器超出侧板内表面 ' + fmt(-fit.airMargin) : '侧板净空 ' + fmt(fit.airMargin),
        '机箱限高 ' +
          fmt(h.maxAir) +
          '，模型中处理器顶面至侧板内表面 ' +
          fmt(limit) +
          '，散热器装配高度 ' +
          fmt(fit.air) +
          '。' +
          (fit.airMargin < 1 ? '请核对主板支柱、处理器高度和侧板厚度。' : ''),
        h.manual || url,
        'cooler',
      )
      if (fit.airMargin < 0) unplaced.add('cooler')
    } else if (limit < h.maxAir) {
      fit.airMargin = mm(limit - fit.air)
      add(
        fit.airMargin < 0 ? 'bad' : 'check',
        ['fan', 'cooler', 'chassis'],
        fit.airMargin < 0 ? '侧扇挡住散热器' : '计入侧扇后余量 ' + fmt(fit.airMargin),
        '根据散热器与侧扇投影，限高从 ' +
          fmt(h.maxAir) +
          ' 降到约 ' +
          fmt(limit) +
          '。以处理器顶面估算，另需核对吸风距离。',
        h.manual,
        'fan',
      )
      if (fit.airMargin < 0) unplaced.add('cooler')
    }
    if (limit === h.maxAir && fit.airMargin != null && fit.airMargin >= 0)
      add(
        fit.airMargin < 1 ? 'check' : 'ok',
        ['chassis', 'cooler'],
        (t.radiator ? '冷头高度余量 ' : '风冷高度余量 ') + fmt(fit.airMargin),
        '机箱限高 ' +
          fmt(h.maxAir) +
          '，散热器装配高度 ' +
          fmt(fit.air) +
          '。' +
          (fit.airMargin < 1 ? '标称高度已触及限值，请实测侧网、热管和紧固件。' : ''),
        url,
        'cooler',
      )
    c.airLimit = limit
    if (c.swapFan && unplaced.has('cooler') && !fit.fanSet) unplaced.add('fan')
    metric(
      t.radiator ? '冷头高度' : '风冷高度',
      fit.air,
      limit,
      'cooler',
      panel ? '按侧板内表面计算' : limit < h.maxAir ? '已扣除侧扇占用' : '',
    )
  }
}

function gpuOverlap(c: CaseFit, card: GpuPlacement, other: Bounds | SupplyPlacement, eps = 0.5) {
  if (!card.gpu) return false
  const mount = card.bank === 'rear' ? c.rearDirect : card.bank === 'riser' ? c.riser : null
  if (mount?.size)
    return cardOverlaps(
      { gpu: card.gpu, riser: mount },
      'box' in other ? { ...other, ...other.box } : other,
      eps,
    )
  return Math.min(...overlap(card.gpu, 'box' in other ? other.box : other)) > eps
}

// Resolve the front bank only after fan replacement and radiator choices.
// Each graphics card has its own actual occupied volume and length margin.
export function checkStockGpu(
  { v, fit, unplaced, add }: Pick<FitContext, 'v' | 'fit' | 'unplaced' | 'add'>,
  replacedFans: (chassis: ChassisInfo, fit: FitState, unplaced: Set<string>) => string[],
) {
  const { chassis: h } = v,
    c = fit.case
  const extra = fit.expansion?.gpus || []
  for (const card of extra) {
    if (!card.place || !card.info) continue
    if (unplaced.has('board')) unplaced.add(card.assetKey)
    if (!h?.mounts) {
      const info = card.info
      if (info.rad || info.radiator) {
        unplaced.add(card.assetKey)
        add(
          'bad',
          ['gpu', 'chassis'],
          '附加显卡冷排尚无独立挂位',
          '请将带独立冷排的显卡设为主显卡，再选择冷排安装位置。',
          card.row?.url,
        )
      } else if (h && [h.maxGpu, h.gpuH, h.gpuD].some((n, i) => n > 0 && info.size[i]! > n)) {
        unplaced.add(card.assetKey)
        add(
          'bad',
          ['gpu', 'chassis'],
          card.socket?.id + ' · 附加显卡尺寸超限',
          '显卡长、高或厚度超过机箱标称限制。',
          h.manual,
        )
      }
    }
  }
  if (!h || !c || unplaced.has('board')) {
    for (const entry of extra) {
      if (!entry.place || !unplaced.has(entry.assetKey)) continue
      entry.place = false
      entry.reason ||=
        entry.info?.rad || entry.info?.radiator ? '附加显卡冷排尚无独立挂位' : '未通过主板或机箱安装检查'
    }
    return
  }
  const mounts = h.mounts?.fans || []
  const removed = new Set([...replacedFans(h, fit, unplaced), ...(h.activeProfile?.hide || [])])
  const fans: (FanMount & { thickness: number; box: Bounds })[] = []
  for (const seat of mounts) {
    const t = seat.installedThickness
    if (!seat.installed?.length || seat.installed.some((id) => removed.has(id)) || t == null || !(t > 0))
      continue
    const center = along(seat.at, seat.into, t / 2)
    const size = fanBounds(seat, undefined, seat.size, t)
    fans.push({ ...seat, thickness: t, box: box(center, size) })
  }
  if (!unplaced.has('fan'))
    for (const seat of c.fans || [])
      fans.push({ ...seat, thickness: seat.info?.thickness ?? v.fan?.thickness ?? 0 })
  const front = fans
    .filter((f) => f.reducesGpuLength === true && f.thickness > 0)
    .sort((a, b) => b.thickness - a.thickness)[0]
  const side = fans
    .filter((f) => f.reducesGpuThickness === true && f.thickness > 0)
    .sort((a, b) => b.thickness - a.thickness)[0]
  const installed: GpuPlacement[] = []
  for (const card of c.gpus || []) {
    const { gpu, assetKey, bank, key } = card
    const main = key === 'gpu'
    const g = main ? v.gpu : extra.find((q) => q.key === key)?.info
    if (!gpu || !g?.size || !card.gpuClearance) continue
    const label = main ? '' : (card.location || key) + ' · '
    const independent = bank === 'direct' && (c.riser || c.rearDirect)
    if (side && !independent && Number.isFinite(h.gpuD)) {
      const metric = c.metrics.find((m) => m.key === 'gpu' && m.label === label + '卡厚')
      const limit = Math.max(0, Math.min(metric?.limit ?? Infinity, h.gpuD - side.thickness))
      const free = mm(limit - g.size[2])
      card.gpuClearance.thickness = mm(limit)
      if (main) c.gpuClearance = card.gpuClearance
      const comment = '按' + side.label + '占用 ' + fmt(side.thickness) + ' 计算'
      if (metric)
        Object.assign(metric, {
          limit: mm(limit),
          free,
          comment: [metric.comment, comment].filter(Boolean).join('，'),
        })
      if (g.size[2] > limit + 1e-6 && !unplaced.has(assetKey)) {
        unplaced.add(assetKey)
        add(
          'bad',
          ['gpu', 'fan', 'chassis'],
          label + '安装侧扇后显卡过厚',
          comment +
            '，限厚 ' +
            fmt(limit) +
            '，显卡厚 ' +
            fmt(g.size[2]) +
            '。请移除对应风扇、改用薄扇或换用较薄的显卡。',
          h.manual,
          'fan',
        )
      }
    }
    const cable = h.mounts?.gpu.heightWithCable
    if (cable && !independent && !unplaced.has(assetKey)) {
      const steps = cable.steps.filter((s) => fans.some((fan) => s.fanSlots.includes(fan.id)))
      const limit = Math.min(cable.maximum, ...steps.map((s) => s.limit))
      const left = mm(limit - g.size[1])
      card.gpuClearance.heightWithCable = limit
      const powered = g.powerSocket || g.powerSockets?.length || g.gpu8 || g.gpu16
      if (left < 0) unplaced.add(assetKey)
      if (left < 0 || powered)
        add(
          left < 0 ? 'bad' : 'check',
          ['gpu', 'chassis', ...(steps.length ? ['fan'] : [])],
          label + (left < 0 ? '卡身超过含线限高' : '显卡含线限高 ' + fmt(limit)),
          (steps.length ? '当前风扇布局下，' : '') +
            '卡身高 ' +
            fmt(g.size[1]) +
            (left < 0
              ? '，超过限高 ' + fmt(-left) + '。'
              : '，卡顶以上余 ' + fmt(left) + '。还需核对插头出线方向、插座下沉量及折弯空间。'),
          cable.source,
          'gpu',
        )
    }
    if (front && !independent && Number.isFinite(h.maxGpu)) {
      const limit = Math.max(0, Math.min(card.gpuClearance.length ?? h.maxGpu, h.maxGpu - front.thickness))
      card.gpuClearance.length = limit
      card.gpuMargin = mm(limit - g.size[0])
      if (main) {
        c.gpuClearance = card.gpuClearance
        fit.gpuMargin = card.gpuMargin
      }
      const metric = c.metrics.find((m) => m.key === 'gpu' && m.label === label + '卡长')
      const comment = '按' + front.label + '占用 ' + fmt(front.thickness) + ' 计算'
      if (metric)
        Object.assign(metric, {
          limit: mm(limit),
          free: card.gpuMargin,
          comment: [metric.comment, comment].filter(Boolean).join('，'),
        })
      if (!unplaced.has(assetKey)) {
        const bad = g.size[0] > limit + 1e-6
        if (bad) unplaced.add(assetKey)
        add(
          bad ? 'bad' : 'note',
          ['gpu', 'fan', 'chassis'],
          label + (bad ? '风扇占用后显卡过长' : '安装风扇后卡长余量 ' + fmt(card.gpuMargin)),
          comment +
            '，限长 ' +
            fmt(limit) +
            '，当前显卡长 ' +
            fmt(g.size[0]) +
            '。' +
            (bad ? '请移除前部风扇、改用薄扇或更换较短的显卡。' : ''),
          h.manual,
          'fan',
        )
      }
    }
    if (unplaced.has(assetKey)) continue
    const hits = (b: Bounds) => b && gpuOverlap(c, card, b)
    const hit = fans.find((s) => hits(s.box))
    if (hit && (!main || independent || c.rearDirect || mounts.some((f) => f.reducesGpuLength))) {
      unplaced.add(assetKey)
      add(
        'bad',
        ['gpu', 'chassis', 'fan'],
        label + hit.label + ' 与显卡空间重叠',
        '显卡与风扇外框的安装包络相交。请先拆下该位风扇或换用更小的显卡。',
        h.manual,
        'fan',
      )
      continue
    }
    if (!main) {
      for (const [owner, rail] of [
        ['cooler', c.loop],
        ['gpu', c.gpuLoop],
      ] as const) {
        if (!rail || unplaced.has(owner)) continue
        const solids = [
          ...(rail.solids || [rail.box]),
          ...(rail.ports || []).flatMap((p) => p.collar || []),
          ...fastenerBounds(rail.fixture),
        ]
        const obstacle = solids.find(hits)
        if (!obstacle) continue
        unplaced.add(assetKey)
        add(
          'bad',
          [...new Set(['gpu', 'chassis', owner])],
          label + '附加显卡与冷排空间重叠',
          (owner === 'gpu' ? '主显卡' : '处理器') +
            '冷排的' +
            (obstacle.label || '安装包络') +
            '与显卡相交。请改选插槽或冷排位置。',
          h.manual,
          owner,
        )
        break
      }
      if (unplaced.has(assetKey)) continue
    }
    const blocker = installed.find((prev) =>
      prev.bank === 'direct' ? prev.gpu && hits(prev.gpu) : gpuOverlap(c, prev, gpu),
    )
    if (blocker) {
      unplaced.add(assetKey)
      add(
        'bad',
        ['gpu', 'board', 'chassis'],
        label + '显卡安装空间重叠',
        '显卡外廓与 ' + (blocker.location || blocker.key) + ' 上的显卡相交。请调整插槽或改用较薄的显卡。',
        h.manual,
      )
      continue
    }
    installed.push(card)
  }
  for (const entry of extra) {
    if (!entry.place || !unplaced.has(entry.assetKey)) continue
    entry.place = false
    entry.reason ||= '未通过机箱或附件安装检查'
  }
}

function checkUnit({ v, rows, fit, config, add, unplaced, c, details, quarter }: CaseFanCheck) {
  const { chassis: h, fan: f, psu: p, cooler: t } = v
  if (!h) return
  const url = rows.chassis?.url
  if (f && config.fanSlot === 'cooler') {
    if (!t?.swapMount || !details?.replacement || unplaced.has('cooler')) {
      unplaced.add('fan')
      add(
        'bad',
        ['fan', 'cooler'],
        '下置风扇无法安装',
        '请选择已核对过尺寸、孔距和扣具的单枚风扇。没有可用散热器时，请切回机箱风扇位。',
        t?.spec || url,
        'fan',
      )
    } else {
      const swap = t.swapMount
      c.fans = [details.replacement]
      c.swapFan = true
      add(
        'check',
        ['fan', 'cooler'],
        '另配 ' + swap.clip + ' 风扇扣',
        '已取下原配风扇与扣具。' + (swap.note || '需核对第三方换扇方案。'),
        swap.url,
        'fan',
      )
    }
  } else if (f) {
    const available = fanChoices(h, f, v, config).filter((a): a is FanMount => 'at' in a && a.id !== 'cooler')
    const slot = config.fanSlot ? available.find((a) => a.id === config.fanSlot) : available[0]
    if (slot && !matchesCaseFanPattern(slot, f, quarter)) {
      unplaced.add('fan')
      add(
        'bad',
        ['fan', 'chassis'],
        '风扇安装孔型未匹配',
        f.mountNote || '该风扇为专用固定结构。只按外框尺寸无法确定孔型兼容性。',
        rows.fan?.url,
        'fan',
      )
    } else if (slot?.pitch && (f.pitch || f.mountPatterns) && !matchesCaseFanPitch(f, slot, quarter)) {
      unplaced.add('fan')
      add(
        'bad',
        ['fan', 'chassis'],
        '风扇孔距不符',
        '外框尺寸相同，但安装孔距分别为 ' +
          (fanPitchLabel(f) || '—') +
          ' mm 和 ' +
          pitchText(slot.pitch) +
          '。',
        h.manual,
      )
    } else if (
      !slot ||
      (config.fanCount === 2 && available.filter((a) => fanGroup(a) === fanGroup(slot)).length < 2)
    ) {
      add(
        'bad',
        ['fan', 'chassis'],
        '风扇位不匹配',
        h.fanSizes?.length
          ? '请选择已登记的 ' + h.fanSizes.join(' / ') + ' mm 风扇位。'
          : '此机箱没有独立风扇安装位。',
        h.manual,
      )
      unplaced.add('fan')
    } else {
      const pair = available.find((a) => fanGroup(a) === fanGroup(slot) && a.id !== slot.id)
      c.fans = (config.fanCount === 2 ? [slot, pair!] : [slot]).map((a) => fanSeat(a, f, config))
      if (f.pattern && !slot.pattern && f.mountNote) {
        add('check', ['fan', 'chassis'], '复核风扇安装孔与螺钉', f.mountNote, rows.fan?.url, 'fan')
      }
      if (slot.pitch && f.pitch && !matchesFanPitch(f, slot.pitch, quarter))
        add(
          'check',
          ['fan', 'chassis'],
          '风扇需要另配对穿螺栓',
          '孔距相差 0.5 mm。按 M3 对穿螺栓估算可穿过扇框，请核对支架通孔、螺栓长度和螺母空间。',
          rows.fan?.url,
        )
      if (f.guard && f.nominal && f.thickness !== f.nominal)
        add(
          'note',
          ['fan', 'chassis'],
          '已计入进风面护网',
          '裸框 ' + fmt(f.nominal) + '，安装护网后厚 ' + fmt(f.thickness) + '。',
          rows.fan?.url,
        )
      if (f.guard && f.guard.depth > 0 && c.fans.some((fan) => !inletAway(fan)))
        add(
          'check',
          ['fan', 'chassis'],
          '进风护网朝向支架',
          '护网使扇框距安装面约 ' +
            fmt(f.guard.depth) +
            '。请核实支撑垫、螺钉有效长度和滤网净空，也可在风扇选项中拆下护网。',
          rows.fan?.url,
          'fan',
        )
      add(
        'note',
        ['fan', 'chassis'],
        c.fans.map((a) => a.label).join(' + '),
        c.fans.length +
          ' 枚 ' +
          f.diameter +
          ' × ' +
          f.thickness +
          ' mm 风扇。' +
          (f.pitch ? '孔距 ' + pitchText(slot.pitch ?? f.pitch) + '，请复核支架。' : ''),
        h.manual,
        'fan',
      )
      for (const seat of c.fans) {
        if (occupiedFan(fit, seat, add, h.manual)) unplaced.add('fan')
        const depth = fanDepthLimit(seat, v.gpu)
        if (depth < f.thickness) {
          unplaced.add('fan')
          add(
            'bad',
            ['fan', 'chassis'],
            seat.label + ' 厚度超限',
            '该位置最多 ' + fmt(depth) + '，当前厚 ' + fmt(f.thickness) + '。',
            h.manual,
            'fan',
          )
        }
        if (c.powerMount?.blocks?.includes(seat.id)) {
          unplaced.add('fan')
          add(
            'bad',
            ['fan', 'psu', 'chassis'],
            seat.label + ' 和电源架共用安装孔',
            c.powerMount.label + ' 占用该组孔位，请换挂位或风扇位。',
            h.manual,
            'chassis',
          )
        }
        if (seat.requirePsu?.length && p && !PsuForm.has(seat.requirePsu, p.factor)) {
          unplaced.add('fan')
          add(
            'bad',
            ['fan', 'psu', 'chassis'],
            seat.label + ' 需要更换电源安装方式',
            seat.note || '此位置只登记了 ' + seat.requirePsu.join(' / ') + ' 电源。',
            h.manual,
            'fan',
          )
        } else if (seat.note)
          add('check', ['fan', 'chassis'], seat.label + ' 安装条件', seat.note, h.manual, 'fan')
        if (details && !unplaced.has('cooler') && Math.abs(seat.into[0]) > 0.99) {
          const blocker = details.zones.find((volume) => Math.min(...overlap(volume, seat.box)) > 1)
          if (blocker) {
            unplaced.add('fan')
            add(
              'bad',
              ['fan', 'cooler', 'chassis'],
              seat.label + ' 被散热器占用',
              '与' + (blocker.label || '散热器') + '的安装空间重叠。请更换风扇位置或调整散热器。',
              h.manual,
              'fan',
            )
          }
        }
        for (const [key, limit] of [
          ['psu', c.psu?.box],
          ['gpu', c.gpu],
        ] as const) {
          if (!limit || unplaced.has(key)) continue
          const d = overlap(limit, seat.box)
          if (key === 'gpu' && (seat.reducesGpuLength || seat.reducesGpuThickness)) continue
          if (
            Math.min(...d) > 0.5 &&
            (key !== 'gpu' || !(c.riser || c.rearDirect) || cardOverlaps(c, seat.box, 0.5))
          ) {
            unplaced.add('fan')
            add(
              'bad',
              ['fan', key, 'chassis'],
              seat.label + ' 与' + (key === 'gpu' ? '显卡' : '电源') + '干涉',
              '当前风扇厚度 ' + fmt(f.thickness) + '，请换位或改用更薄的风扇。',
              h.manual,
            )
          }
        }
      }
    }
  }
}

// A bad seat must not turn off another fan or remove the wrong stock unit.
function checkFanBank({ v, rows, fit, config, add, unplaced, c, details }: CaseFanCheck) {
  const h = v.chassis
  if (!h || !fit.fanSet) return
  for (const unit of fit.fanSet) {
    const { choice: o, row, info } = unit
    const consider = (
      level: IssueLevel,
      keys: string[],
      label: string,
      text: string,
      url?: string,
      jump = 'fan',
    ) => {
      if (level === 'bad') {
        unit.blocked = true
        unit.reason ??= label
      }
      add(level, keys, label, text, url, jump)
    }
    if (!row) {
      consider(
        'bad',
        ['fan'],
        '风扇型号未载入',
        o.slot + ' · ' + o.id + '。可更换该位风扇或从清单移除。',
        h.manual,
      )
      continue
    }
    const state: CaseFit = { ...c, fans: [], swapFan: false }
    const invalid = new Set(unplaced)
    invalid.delete('fan')
    checkUnit({
      quarter: o.quarter,
      v: { ...v, fan: info },
      rows: { ...rows, fan: row },
      fit,
      config: { ...config, fan: o.id, fanSlot: o.slot, fanCount: 1, reverseFan: o.reverse, bareFan: o.bare },
      add: consider,
      unplaced: invalid,
      c: state,
      details,
    })
    if (invalid.has('fan') || !state.fans.length) {
      unit.blocked = true
      continue
    }
    const seat = state.fans[0]!
    if (c.fans.some((other) => railConflict(other, seat))) {
      consider('bad', ['fan', 'chassis'], '安装导轨已占用', '同一组导轨只能安装在一个面。', h.manual)
      continue
    }
    const hit = c.fans.find(
      (s) =>
        s.id === seat.id ||
        (s.owner !== 'cooler' &&
          seat.owner !== 'cooler' &&
          ((fanGroup(s) === fanGroup(seat) && s.size !== seat.size && s.exclusiveSize !== false) ||
            Math.min(...overlap(s.box, seat.box)) > 0.05)),
    )
    if (hit) {
      consider(
        'bad',
        ['fan', 'chassis'],
        seat.label + ' 与 ' + hit.label + ' 争位',
        '风扇外框重叠或共用不同轨距的支架。请更换孔组或取下其中一把。',
        h.manual,
      )
      continue
    }
    seat.quarter = o.quarter || 0
    seat.removedKeys = removedFanKeys(o, info)
    for (const prior of c.fans) {
      const other = fit.fanSet.find((q) => q.choice.slot === prior.id)
      if (!other) continue
      const contact = fanContact({ ...other, seat: prior }, { ...unit, seat })
      if (!contact) continue
      const { level, title, detail } = contact
      unit.notice = title + '。' + detail
      if (level === 'bad') unit.reason = unit.notice
      consider(level, ['fan', 'chassis'], title, detail, h.manual)
      if (unit.blocked) break
    }
    if (unit.blocked) continue
    if (state.swapFan) c.swapFan = true
    c.fans.push({
      ...seat,
      ...pairedSpeed(h, o),
      insert: insertAt(info?.modules, o.insert).current?.id,
      device: row.id,
      bare: !!o.bare,
      info,
      proxy: !row.product,
      assetKey: 'fan@' + o.slot,
    })
  }
  finishFans(fit, unplaced)
}
