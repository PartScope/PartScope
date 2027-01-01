import type { ValidLoop } from './cooling.ts'
import type { Bounds, Radiator, Hose } from './hardware.ts'
import type { CaseFit, MountedRadiator } from './fit-state.ts'
import type {
  ChassisInfo,
  SelectedRows,
  Selection,
  BuildConfig,
  FitContext,
  RejectedSteps,
  Triple,
  Pair,
  RadiatorMount,
  RadiatorFan,
  FanMount,
  IssueLevel,
  MountResult,
  HardwareMove,
  Barrier,
} from './types.ts'
import { railConflict } from './attachment-limits.ts'
import { bearingDepth } from './board-posts.ts'
import { fanBounds } from './fan-pose.ts'
import { mountPattern } from './mount-pattern.ts'
import { occupiedRail } from './bay-clearance.ts'
import { blockFan, finishFans } from './fan-bank.ts'
import { sameRelease } from './case-fit.ts'
import { fanGroup, radiatorChoices, validLoop } from './cooling.ts'

// Independent bases for the pump contact and the radiator screw grid. Both
// the rule list and the renderer consume this rigid transform, in mm.
import { add3, sub3 as sub, dot3 as dot, cross3 as cross, map3, axes as indices } from './axes.ts'
type Frame = [Triple, Triple, Triple]
type Rail = RadiatorMount | MountedRadiator
type LoopRole = 'cooler' | 'gpu'
const shift = (o: Triple, a: Triple, d: number) => map3(o, (v, i) => v + d * a[i])
const axes = (x: Triple, z: Triple): Frame => [x, cross(z, x), z]
const basis: Frame = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
]
const transform = (rotate: (v: Triple) => Triple): Frame => [
  rotate(basis[0]),
  rotate(basis[1]),
  rotate(basis[2]),
]
const fixed = (q: number) => Math.round(q * 100) / 100
const mm = (v: number) => fixed(v) + ' mm'
const collides = (a: Bounds, b?: Bounds) =>
  b && indices.every((i) => Math.min(a.max[i], b.max[i]!) - Math.max(a.min[i], b.min[i]!) > 0.5)
const extent = (s: Triple, b: Frame) =>
  map3(s, (_, i) => indices.reduce<number>((n, j) => n + s[j] * Math.abs(b[j][i]), 0))
const bounds = (p: Triple, s: Triple) => ({ min: shift(p, s, -0.5), max: shift(p, s, 0.5) })
export function portBounds(
  to: Triple,
  toAxis: Triple,
  sections: Hose['collar'],
  owner: string | undefined,
  label: string,
) {
  const collar: (Barrier & { port?: string; collarPlane: { center: Triple; axis: Triple; half: number } })[] =
    []
  for (const row of Array.isArray(sections) ? sections.slice(0, 8) : []) {
    if (
      ![row?.length, row?.radius].every((v) => Number.isFinite(v) && v > 0 && v < 100) ||
      !Number.isFinite(row.offset) ||
      row.offset < 0 ||
      row.offset > 100
    )
      continue
    const center = shift(to, toAxis, -row.offset - row.length / 2)
    const size = map3(
      toAxis,
      (v) => row.length * Math.abs(v) + 2 * row.radius * Math.sqrt(Math.max(0, 1 - v * v)),
    )
    collar.push({
      ...bounds(center, size),
      port: owner,
      label,
      collarPlane: { center, axis: toAxis, half: row.length / 2 },
    })
  }
  return collar
}
// The rail can have a shallow obstruction above the shorter tank envelope.
// Only accept the longer assembly when its *mounted* fan bank is between
// the mating plane and the core. A deep pull fan on the far side cannot help.
function steppedBank(r: ValidLoop, seat: RadiatorMount) {
  const step = seat.stepClearance
  if (!step || r.size[0] <= step.above) return
  const gap = dot(sub(r.center, r.at), r.into) - r.size[2] / 2
  const fans = r.fans || []
  const depth = (f: RadiatorFan) => f.frameDepth ?? f.thickness ?? f.mountDepth ?? r.stackDepth - r.size[2]
  const thin = r.stackDepth - r.size[2] < step.minFan || fans.some((f) => depth(f) < step.minFan)
  const seated =
    !thin &&
    gap >= step.minFan - 0.001 &&
    Math.abs(r.stackDepth - gap - r.size[2]) < 0.1 &&
    fans.length > 0 &&
    fans.every(
      (f) =>
        Array.isArray(f.center) &&
        Math.abs(depth(f) - gap) < 0.1 &&
        Math.abs(dot(sub(f.center, r.at), r.into) - gap / 2) < 0.1,
    )
  return { seated, thin, minFan: step.minFan, gap }
}

export function radiatorPose(
  r: ValidLoop,
  seat: RadiatorMount,
  flip = false,
  railOffset?: number,
): MountedRadiator {
  const fixture = mountPattern(r, seat, flip, railOffset)
  if (fixture.ok) seat = { ...seat, at: fixture.at }
  // A fan-side carrier faces the opposite way to the radiator's back
  // mounting face. Rotate the complete remote assembly around U so both
  // hose ports, the electrical exits and the fan frames follow one pose.
  const support = fixture.fanSupport
  if (support)
    seat = {
      ...seat,
      at: shift(seat.at, seat.into, support.grip + support.core),
      into: map3(seat.into, (n) => -n),
    }
  const src = axes(r.along, r.into)
  const dst = axes(
    map3(seat.along, (v) => (flip ? -v : v)),
    seat.into,
  )
  const rotate = (v: Triple) =>
    map3(v, (_, i) => indices.reduce<number>((n, j) => n + dst[j][i] * dot(v, src[j]), 0))
  // The rail datum is the contact face on the fan side. In a sandwich,
  // move the radiator out by its own thickness plus the intervening rail.
  // The row of fan axes follows the opposite face of that rail.
  const gap = seat.sandwich?.sheet || 0
  const datum = gap ? shift(seat.at, seat.into, -r.size[2] - gap) : seat.at
  const point = (p: Triple) => add3(datum, rotate(sub(p, r.at)))
  // FLUX Pro Noctua manual, PDF p.39(A); Summit Builder's Guide, PDF p.49.
  // The front fans stay outside the carrier. The tank attaches on the other
  // side, with its outlets facing the chamber. Turn the complete core around
  // the longitudinal axis through its mid-plane, never just its hose ends.
  // Only a symmetric hole pattern can use the same screws after this turn.
  const reverseCore =
    gap > 0 &&
    fixture.ok &&
    seat.into[0] > 0.999 &&
    seat.at[0] > 0 &&
    r.hoses?.length === 2 &&
    r.hoses.every((h) => dot(h.toAxis, r.into) > 0.999) &&
    r.mount &&
    r.mount.holes.every(([u, v]) => r.mount!.holes.some(([x, y]) => Math.hypot(x - u, y + v) < 0.01))
  const coreAt = reverseCore ? shift(datum, seat.into, r.size[2]) : datum
  const coreRotate = reverseCore
    ? (v: Triple) => sub(shift([0, 0, 0], dst[0], 2 * dot(v, r.along)), rotate(v))
    : rotate
  const corePoint = (p: Triple) => add3(coreAt, coreRotate(sub(p, r.at)))
  // The old fan screws disappear with the original fan. Fit the new
  // screws through the replacement frame into the inner face of the core.
  // Hole coordinates may be measured at any depth along their axes.
  if (fixture.ok) {
    for (const [i, fan] of (r.fans || []).entries()) {
      if (support?.selected.includes(i)) continue
      const f = fan.fastener
      if (
        !fan.changed ||
        !Number.isFinite(fan.frameDepth) ||
        fan.frameDepth == null ||
        !(fan.frameDepth > 0) ||
        fan.fastenerDepth == null ||
        fan.frameDepth == null ||
        !Number.isFinite(fan.fastenerDepth) ||
        !f ||
        !Array.isArray(fan.holes) ||
        fan.holes.length !== 4 ||
        !fan.holes.every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) ||
        ![f.shaft, f.major, f.head, f.height, f.insert].every((v) => Number.isFinite(v) && v > 0 && v < 30) ||
        f.shaft > f.major ||
        f.major >= f.head ||
        Math.abs(f.height - fan.fastenerDepth) > 0.05
      )
        continue
      const screws = fan.holes.map((hole) => {
        const p = point(hole)
        return { at: shift(p, seat.into, r.size[2] - dot(sub(p, datum), seat.into)) }
      })
      fixture.fanSets ??= []
      fixture.fanSets.push({
        fastener: f,
        depth: f.insert,
        sheet: gap + fan.frameDepth,
        screws,
        into: map3(seat.into, (x) => -x),
      })
    }
  }
  if (gap && fixture.ok) {
    fixture.sandwich = seat.sandwich
    const screws = fixture.screws
    const fans = r.fans || []
    // A factory bank already contains its long screws. Only generate
    // replacement hardware for altered or empty seats.
    for (const screw of screws) {
      const projected = fans
        .map((f) => ({ f, d: Math.hypot(...sub(point(f.center), screw.at)) }))
        .sort((a, b) => a.d - b.d)
      const f = projected[0]?.f
      if (f?.changed && !fixture.fanSets?.some((s) => s.fastener === f.fastener))
        screw.grip = f.frameDepth ?? f.mountDepth
    }
  }
  // Tube nipples can extend past an end tank. The base point belongs to
  // the hole grid, not necessarily to the middle of the aluminium block.
  const step = steppedBank(r, seat)
  const offset = step?.seated ? -step.gap : r.stackDepth + gap - r.size[2]
  const center = shift(point(r.center), seat.into, offset / 2)
  const size = extent([r.size[0], r.size[1], r.stackDepth + gap], dst)
  return {
    id: seat.id,
    ...(step ? { step } : {}),
    fixture,
    moves: seat.moves,
    hide: seat.hide,
    retain: seat.retain,
    railGroup: seat.railGroup,
    railFace: seat.railFace,
    inspect: seat.carrier?.inspect,
    steps: seat.carrier?.steps,
    label: seat.label,
    at: coreAt,
    ...(reverseCore ? { fanAxes: transform(rotate) } : {}),
    ...(gap ? { fanAt: shift(datum, seat.into, gap), fanGap: gap } : {}),
    into: seat.into,
    along: dst[0],
    owner: seat.owner,
    axes: transform(coreRotate),
    center,
    size,
    box: bounds(center, size),
    // The end tank projects past the rotor bank. Keep these as separate
    // solids so a hose can depart its collar alongside the last fan.
    solids: [
      { label: '冷排水室', ...bounds(corePoint(r.center), extent(r.size, dst)) },
      ...(r.fans?.length ? r.fans : [{ center: r.at }])
        .map((f: Pick<RadiatorFan, 'center' | 'mountDepth' | 'thickness' | 'fastenerDepth'>, index) => {
          const width = r.span / (r.fans?.length || 1)
          const pos = point(f.center)
          // Long through bolts replace the clamped row's original screw heads.
          // The free end keeps its entire frame and original fasteners.
          const depth = support?.selected.includes(index)
            ? support.grip
            : (f.mountDepth ??
              (support && f.thickness != null
                ? f.thickness + (f.fastenerDepth || 0)
                : r.stackDepth - r.size[2]))
          if (!depth) return null
          const at = step?.seated
            ? pos
            : shift(pos, seat.into, r.size[2] + gap + depth / 2 - dot(sub(pos, datum), seat.into))
          return {
            label: '冷排风扇',
            ...bounds(
              at,
              extent(
                [r.fans?.length ? width : r.span, Math.max(r.size[1], r.fans?.length ? width : 0), depth],
                dst,
              ),
            ),
          }
        })
        .filter((f) => f != null),
    ],
    fanIds: seat.fanIds,
    flip,
    ports: (r.hoses || []).map((h) => {
      const to = corePoint(h.to),
        toAxis = coreRotate(h.toAxis)
      const collar = portBounds(to, toAxis, h.collar, h.toOwner, '冷排接管压环')
      return { to, toAxis, collar }
    }),
  }
}

type FanOccupant = Pick<FanMount, 'id' | 'installed'> &
  (Pick<FanMount, 'group' | 'owner' | 'at' | 'size'> | { group?: never })
type FanOccupancy = {
  groups?: Pick<NonNullable<ChassisInfo['groups']>, 'accessories'>
  mounts?: { fans?: FanOccupant[] }
}
type FanChange = Pick<FanMount, 'hide' | 'retain'> &
  (
    | Pick<FanMount, 'id' | 'group' | 'installed' | 'owner' | 'at' | 'size'>
    | { group?: never; installed?: never }
  )
type LoopChange = Pick<MountedRadiator, 'hide' | 'retain' | 'fanIds'>
type FanChanges = Pick<CaseFit, 'removedFans'> & {
  fans?: FanChange[]
  loop?: LoopChange
  gpuLoop?: LoopChange
}
export function replacedFans(
  chassis: FanOccupancy,
  fit: { case?: FanChanges },
  unplaced: Pick<ReadonlySet<string>, 'has'>,
) {
  const where = fit.case
  const fans = where?.fans || []
  const attachments = chassis?.mounts?.fans || []
  // A conversion rail is supplied loose. Only a successful installation
  // can claim it. The renderer, rigid tests and cable solver share this set.
  const removed = new Set(chassis?.groups?.accessories || [])
  for (const seat of attachments)
    if (where?.removedFans?.includes(seat.id)) for (const part of seat.installed || []) removed.add(part)
  if (!unplaced.has('fan'))
    for (const target of fans) {
      if (!target.group && !target.installed) continue
      for (const s of attachments)
        if (
          s.id === target.id ||
          (s.group &&
            fanGroup(s) === fanGroup(target) &&
            s.at.every((q, i) => Math.abs(q - target.at[i]!) < (s.size + target.size) / 2 - 0.5))
        )
          for (const part of s.installed || []) removed.add(part)
    }
  for (const [role, plate] of [
    ['cooler', where?.loop],
    ['gpu', where?.gpuLoop],
  ] as const)
    if (plate && !unplaced.has(role))
      for (const s of attachments)
        if (plate.fanIds.includes(s.id)) for (const part of s.installed || []) removed.add(part)
  const keep = new Set<string>()
  for (const f of [
    ...(unplaced.has('fan') ? [] : fans),
    ...(unplaced.has('cooler') ? [] : [where?.loop]),
    ...(unplaced.has('gpu') ? [] : [where?.gpuLoop]),
  ]) {
    for (const id of f?.hide || []) removed.add(id)
    for (const id of f?.retain || []) keep.add(id)
  }
  return [...removed].filter((id) => !keep.has(id))
}

// The two witness points are in case millimetres. The gap is the distance
// between surfaces, not extra thickness available along the radiator axis.
// Ignore the survey if either bank has moved, lost a member or been swapped.
function stockFanGap(
  rows: SelectedRows,
  role: LoopRole,
  c: CaseFit,
  loop: ValidLoop,
  pose: MountedRadiator,
  fan: FanMount,
) {
  const product = rows[role]?.product
  const survey = product?.coolerSurvey
  if (!survey || loop.changedFans || c.rear) return
  const mounted = new Set(fan.installed)
  const arms: { move?: string[]; hide?: string[]; moves?: HardwareMove[] }[] = [
    c.powerMount,
    c.riser,
    c.loop,
    c.gpuLoop,
    ...c.fans,
  ].filter((a) => a != null)
  if (
    arms.some((arm) =>
      [arm.move, arm.hide, ...(arm.moves || []).map((m) => m.ids)].some((ids) =>
        ids?.some((id) => mounted.has(id)),
      ),
    )
  )
    return
  const studies = [survey, ...(Array.isArray(survey.variants) ? survey.variants : [])]
  for (const study of studies) {
    if (!sameRelease(rows.chassis, study?.chassis)) continue
    const group = study.stockFans
    if (!Array.isArray(group?.samples) || (group.model && group.model !== product.assembly?.hash)) continue
    const found = group.samples.find(
      (q) =>
        q?.seat === fan.id &&
        q.rail === pose.id &&
        q.flip === pose.flip &&
        Number.isFinite(q.slide) &&
        Math.abs(q.slide - (pose.fixture.slide ?? NaN)) < 0.0001,
    )
    if (!found || !mounted.has(found.host) || !loop.parts.includes(found.part)) continue
    const { gap, span, host, part } = found
    if (
      !Number.isFinite(gap) ||
      gap < 0 ||
      gap >= 50 ||
      !Array.isArray(span) ||
      span.length !== 2 ||
      !span.every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) ||
      Math.abs(Math.hypot(...sub(span[0], span[1])) - gap) > 0.001
    )
      continue
    return { role, seat: fan.id, label: fan.label, host, part, span, gap }
  }
}

const overlapRail = (a: Rail, b?: Rail) =>
  a && b && (railConflict(a, b) || a.id === b.id || a.fanIds.some((id) => b.fanIds.includes(id)))
function pickRail(seats: RadiatorMount[], id: string | undefined, occupied?: Rail) {
  return id ? seats.find((a) => a.id === id) : seats.find((a) => !overlapRail(a, occupied)) || seats[0]
}

function withinCardLimit(seats: RadiatorMount[], length: number) {
  const compatible = seats.filter((s) => s.maxGpuLength == null || length <= s.maxGpuLength)
  // Preserve a diagnostic rail if every available one is blocked.
  return compatible.length ? compatible : seats
}
// A fan-tray conversion is the secondary position. Keep the standard
// radiator rail for a GPU explicitly assigned there, or for a GPU that
// cannot fit on the converted tray. Never move an explicitly pinned CPU.
function choosePairedRail(
  seats: RadiatorMount[],
  h: ChassisInfo | undefined,
  v: Selection,
  config: BuildConfig,
  role: string,
  rail: string | undefined,
  occupied: MountedRadiator | undefined,
  unplaced: Set<string>,
) {
  if (!rail && !unplaced.has('gpu') && v.gpu?.size) seats = withinCardLimit(seats, v.gpu.size[0])
  const preferred = pickRail(seats, rail, occupied)
  if (
    role !== 'cooler' ||
    rail ||
    unplaced.has('gpu') ||
    !validLoop(v.gpu?.radiator) ||
    !seats.some((seat) => seat.railFace === 'fan-conversion')
  )
    return preferred
  const fits = (
    seat: RadiatorMount,
    loop: Radiator | undefined,
    flip: boolean | undefined,
    offset?: number,
  ) => {
    if (!validLoop(loop)) return false
    const trial = mountPattern(loop, seat, !!flip, offset)
    return (
      trial.ok &&
      occupiedDepth(loop, seat, trial) <= (seat.limit ?? Infinity) &&
      loop.size[0] <= (seat.maxLength ?? Infinity) &&
      loop.size[1] <= (seat.maxWidth ?? Infinity)
    )
  }
  const gpu = v.gpu
  const available = radiatorChoices(h, gpu.radiator).filter(
    (seat) =>
      (!config.gpuRail || seat.id === config.gpuRail) &&
      (seat.maxGpuLength == null || gpu.size[0] <= seat.maxGpuLength) &&
      fits(seat, gpu.radiator, config.flipGpuRail, config.gpuRailOffset),
  )
  return (
    seats.find(
      (cpu) =>
        available.some((gpu) => !overlapRail(cpu, gpu)) &&
        fits(cpu, v.cooler?.radiator, config.flipRail, config.railOffset),
    ) || preferred
  )
}
function occupiedDepth(loop: ValidLoop, seat: RadiatorMount, fixture: MountResult) {
  const support = fixture?.fanSupport
  return support
    ? Math.max(loop.size[2] + support.grip, loop.stackDepth - (seat.carrier?.overhang || 0))
    : loop.stackDepth
}
// Resolve stepped rails before planning any intersecting fan or drive bay.
// All points in the catalogue remain in their original home frame.
export function registerStackSteps(v: Selection, config: BuildConfig, excluded?: RejectedSteps) {
  const h = v.chassis,
    mounts = h?.mounts
  if (!h || !mounts?.radiators?.some((s) => s.stackSteps?.length)) return
  const pending: { id: string; role: LoopRole; step: NonNullable<RadiatorMount['stackSteps']>[number] }[] =
      [],
    translations = new Map<string, Triple>()
  let first: Rail | undefined
  for (const role of ['cooler', 'gpu'] as const) {
    if (excluded?.has(role)) continue
    const loop = v[role]?.radiator
    if (!loop?.stackDepth) continue
    const pinned = role === 'gpu' ? config.gpuRail : config.rail
    let seats = radiatorChoices(h, loop)
    if (!pinned && !excluded?.has('gpu') && v.gpu?.size) seats = withinCardLimit(seats, v.gpu.size[0])
    const target = pickRail(seats, pinned, first)
    if (!target || overlapRail(target, first)) continue
    first ??= target
    const step = target.stackSteps?.find((a) => loop.stackDepth! <= a.limit + 0.0001)
    if (!step) continue
    for (const move of step.moves) for (const id of move.ids) translations.set(id, move.translation)
    pending.push({ id: target.id, role, step })
  }
  if (!pending.length) return
  const seat = <S extends FanMount | RadiatorMount>(s: S) => {
    const t = translations.get(s.owner),
      staged = pending.find((p) => p.id === s.id)
    if (!t && !staged) return s
    return {
      ...s,
      ...(t ? { at: add3(s.at, t) } : {}),
      ...(staged
        ? {
            moves: [...(('moves' in s && s.moves) || []), ...staged.step.moves],
            activeStep: staged.step.limit,
          }
        : {}),
    }
  }
  v.chassis = {
    ...h,
    mounts: { ...mounts, fans: mounts.fans.map(seat), radiators: mounts.radiators.map(seat) },
  }
  return pending
}
// Sweep each fan independently along the slot. A thicker fan beyond the
// short support can extend below the mounting plane, past a short PCB but
// not a deeper one. Preserve disconnected intervals and explicit offsets.
function fanTravel(pose: MountedRadiator, axis: Triple, pcb: Bounds) {
  const { slide = 0 } = pose.fixture
  let { ranges } = pose.fixture
  for (const fan of pose.solids.slice(1)) {
    let lo = -Infinity,
      hi = Infinity
    for (const i of indices) {
      const speed = axis[i]
      const first = pcb.min[i]! - fan.max[i]! - 0.1
      const last = pcb.max[i]! - fan.min[i] + 0.1
      if (Math.abs(speed) < 1e-7) {
        if (first >= 0 || last <= 0) {
          hi = -Infinity
          break
        }
        continue
      }
      lo = Math.max(lo, slide + Math.min(first / speed, last / speed))
      hi = Math.min(hi, slide + Math.max(first / speed, last / speed))
    }
    if (lo < hi)
      ranges = ranges
        .flatMap(([a, b]): Pair[] => [
          [a, Math.min(b, lo)],
          [Math.max(a, hi), b],
        ])
        .filter(([a, b]) => a <= b)
  }
  return ranges
}

// Test the actual straight hose section in any of the three mounting
// orientations. Its flat end starts at the collar, not one radius behind it.
function blockedStub(pose: MountedRadiator, hoses: Hose[], obstacles: Bounds[]) {
  return pose.ports.some(({ to, toAxis }, i) => {
    const axis = toAxis.findIndex((x) => Math.abs(x) > 0.999999)
    const hose = hoses[i]
    if (axis < 0 || !hose || !(hose.radius > 0)) return false
    // Even a zero-length straight starts with a full-diameter exit disk.
    const end = to[axis]! + toAxis[axis]! * Math.max(0, hose.toStraight || 0)
    const lo = Math.min(to[axis]!, end),
      hi = Math.max(to[axis]!, end)
    const a = (axis + 1) % 3,
      b = (axis + 2) % 3
    return obstacles.some(({ min, max }) => {
      if (!min || !max || min[axis]! >= hi || max[axis]! <= lo) return false
      const gap = (j: number) => Math.max(0, min[j]! - to[j]!, to[j]! - max[j]!)
      return Math.hypot(gap(a), gap(b)) < hose.radius - 1e-4
    })
  })
}

// For a remote radiator facing the board, its two stubs have to reach
// the tray opening. Respect an explicit zero just like any manual slide.
export function clearPortSlide(
  r: ValidLoop,
  target: RadiatorMount,
  flip: boolean,
  offset: number | undefined,
  obstacles?: Bounds[],
  pcb?: Bounds | null,
) {
  let initial = radiatorPose(r, target, flip, offset)
  if (initial.fixture.ok && initial.fixture.fanSupport && pcb) {
    const ranges = fanTravel(initial, target.along, pcb)
    const slide = initial.fixture.slide
    const suggested = ranges
      .map(([a, b]) => Math.min(b, Math.max(a, slide)))
      .sort((a, b) => Math.abs(a - slide) - Math.abs(b - slide))[0]
    if (suggested == null || (offset != null && Math.abs(suggested - slide) > 1e-7)) {
      const reason =
        '冷排风扇与主板边沿重叠。' +
        (suggested == null ? '请换薄扇或改用其他挂位。' : '请沿轨调整至 ' + mm(suggested) + '。')
      initial.fixture = { ok: false, reason, ranges, suggested, blockedBy: 'board' }
      return initial
    }
    if (Math.abs(suggested - slide) > 1e-7) initial = radiatorPose(r, target, flip, suggested)
    initial.fixture.ranges = ranges
  }
  if (offset != null || !initial.fixture?.ok || !obstacles?.length) return initial
  const swivel = r.hoses.some((h) => h.swivel)
  const needsSlide = blockedStub(initial, r.hoses, obstacles)
  if (!needsSlide && !swivel) return initial
  const obstructed = (pose: MountedRadiator) =>
    blockedStub(pose, r.hoses, obstacles) ||
    (swivel &&
      pose.ports.some(({ to, toAxis }, i) => {
        const axis = toAxis.findIndex((x) => Math.abs(x) > 0.99999)
        if (axis < 0) return false
        const radius = r.hoses[i]!.radius + 0.45
        return obstacles.some((b) => {
          if (!b.min || !b.max) return false
          // Only check sheets that must be crossed before reaching the board side.
          const t = toAxis[axis]!
          if (
            axis !== 2 ||
            t * to[axis]! >= 0 ||
            (t > 0
              ? b.max[axis]! < to[axis]! || b.min[axis]! > 0
              : b.min[axis]! > to[axis]! || b.max[axis]! < 0)
          )
            return false
          return (
            Math.hypot(...to.slice(0, 2).map((v, j) => Math.max(b.min[j]! - v, v - b.max[j]!, 0))) < radius
          )
        })
      }))
  if (!obstructed(initial)) return initial
  const { slide, ranges } = initial.fixture
  const points = new Set<number>()
  for (const [lo, hi] of ranges || []) {
    points.add(lo)
    points.add(hi)
    const step = Math.max(0.2, (hi - lo) / 96)
    for (let j = 1; j <= 96 && lo + j * step < hi; j++)
      points.add(+(Math.ceil(lo / step) * step + (j - 1) * step).toFixed(3))
  }
  for (const x of [...points].sort((a, b) => Math.abs(a - slide) - Math.abs(b - slide))) {
    const pose = radiatorPose(r, target, flip, x)
    if (pose.fixture.ok && !obstructed(pose)) {
      // A short slide may free the rubber while leaving the wider crimp
      // or the radiator end tank in the wall. Try the next legal screw
      // group on this same rail, keeping the specified orientation.
      if (needsSlide) {
        const parts = [...pose.solids, ...pose.ports.flatMap((p) => p.collar || [])]
        if (obstacles.some((b) => b.min && b.max && parts.some((p) => collides(p, b)))) continue
      }
      pose.fixture.ranges = ranges
      return pose
    }
  }
  return initial
}

// A front bank may fit as a box while blocking the *top* radiator's
// outlets. Test the other carrier's actual collars and its straight hose
// runs against the front assembly. Keep every manually selected offset.
function frontBankPose(
  initial: MountedRadiator,
  r: ValidLoop,
  target: RadiatorMount,
  flip: boolean,
  offset: number | undefined,
  h: ChassisInfo | undefined,
  other: Radiator | undefined,
  config: BuildConfig,
) {
  if (!h || !initial.fanAxes) return initial
  let pose = initial
  if (offset == null && validLoop(other) && initial.fixture.ranges.length > 1) {
    const rail = pickRail(radiatorChoices(h, other), config.gpuRail, target)
    const remote =
      rail &&
      !overlapRail(rail, target) &&
      clearPortSlide(other, rail, !!config.flipGpuRail, config.gpuRailOffset, h.keepouts)
    if (remote && remote.fixture.ok) {
      const parts = [...remote.solids, ...remote.ports.flatMap((p) => p.collar || [])]
      const conflict = (candidate: MountedRadiator) =>
        blockedStub(remote, other.hoses, candidate.solids) ||
        blockedStub(candidate, r.hoses, remote.solids) ||
        candidate.solids.some((s) => parts.some((p) => collides(s, p)))
      if (conflict(initial)) {
        const shifts = initial.fixture.ranges
          .map(([lo, hi]) => (lo + hi) / 2)
          .sort(
            (a, b) => Math.abs(a - (initial.fixture.slide ?? 0)) - Math.abs(b - (initial.fixture.slide ?? 0)),
          )
        for (const x of shifts) {
          const candidate = radiatorPose(r, target, flip, x)
          if (candidate.fixture.ok && !conflict(candidate)) {
            pose = candidate
            break
          }
        }
      }
    }
  }
  // Summit Builder's Guide, PDF p.49, "360 without Air Guide". Only the
  // detachable duct named by this carrier is removed, never drive cages.
  const guide =
    pose.inspect?.includes('scoop') &&
    !pose.retain?.includes('scoop') &&
    h.keepouts?.filter((b) => b.owner === 'scoop')
  if (
    guide &&
    guide.length &&
    (blockedStub(pose, r.hoses, guide) ||
      guide.some((b) => pose.ports.some((p) => p.collar?.some((part) => collides(part, b)))))
  ) {
    pose.hide = [...new Set([...(pose.hide || []), 'scoop'])]
    pose.steps = ['先取下前导风罩，为下端水管接头让位。', ...(pose.steps || [])]
  }
  return pose
}

export function checkLoop(
  {
    rows,
    v,
    fit,
    config,
    unplaced,
    add,
    rejectedSteps,
  }: Pick<FitContext, 'rows' | 'v' | 'fit' | 'config' | 'unplaced' | 'add' | 'rejectedSteps'>,
  role: LoopRole = 'cooler',
) {
  const h = v.chassis,
    r = v[role]?.radiator,
    graphics = role === 'gpu'
  const [rail, flip, offset] = graphics
    ? [config.gpuRail, config.flipGpuRail, config.gpuRailOffset]
    : [config.rail, config.flipRail, config.railOffset]
  const ref = h?.manual || rows.chassis?.url || rows[role]?.url
  const show = (severity: IssueLevel, message: string, detail: string, roles: string[] = [role, 'chassis']) =>
    add(severity, roles, (graphics ? '显卡 · ' : '') + message, detail, ref, role)
  if (!validLoop(r)) {
    show('check', '冷排基准不完整', '保留整套选件，需核对螺孔、安装面和水管端点后才能实装。')
    unplaced.add(role)
    return
  }
  if (rejectedSteps?.has(role)) {
    unplaced.add(role)
    const reasons = rejectedSteps.get(role)!
    if (reasons.length)
      for (const issue of reasons)
        add(issue.level, issue.keys, issue.label, issue.text, issue.url, issue.jump)
    else show('bad', '冷排挂位未生效', '当前配置无法使用联动支架，已恢复原始位置。')
    return
  }
  const seats = radiatorChoices(h, r)
  const occupied = graphics && !unplaced.has('cooler') ? fit.case?.loop : undefined
  const shares = (a: Rail) => overlapRail(a, occupied)
  const target = choosePairedRail(seats, h, v, config, role, rail, occupied, unplaced)
  if (!target || !fit.case || !h?.mounts) {
    const possible =
      !h || h.topRad >= r.span || h.sideRad?.includes(r.span) || h.rearRad === r.span || seats.length > 0
    show(
      !possible || seats.length ? 'bad' : 'check',
      !possible
        ? graphics
          ? '无法安装 ' + r.span + ' 冷排'
          : '无 ' + r.span + ' mm 冷排位'
        : seats.length
          ? '冷排位置不可用'
          : '冷排安装面待定位',
      !possible
        ? '当前机箱没有支持这一标称规格的冷排支架。'
        : seats.length
          ? '请选择当前机箱中已登记的安装位。'
          : '请选用有相应冷排安装基准的机箱。未定位时保留清单，不装入总成。',
    )
    unplaced.add(role)
    return
  }
  const c = fit.case
  if (target.maxGpuLength != null && !unplaced.has('gpu') && v.gpu && v.gpu.size[0] > target.maxGpuLength) {
    show(
      'bad',
      target.maxGpuLength ? '显卡超出冷排挂位限长' : '冷排占用显卡舱',
      target.label +
        (target.maxGpuLength
          ? ' 限制显卡长度为 ' + mm(target.maxGpuLength) + '，所选显卡长 ' + mm(v.gpu.size[0]) + '。'
          : ' 需要空出显卡舱。请改用其他挂位或移除独立显卡。'),
      [...new Set([role, 'chassis', 'gpu'])],
    )
    unplaced.add(role)
    return
  }
  if (c.powerMount?.blocks?.some((id) => id === target.id || target.fanIds.includes(id))) {
    show(
      'bad',
      '冷排与电源架共用安装孔',
      c.powerMount.label + ' 占用' + target.label + '的支架，换挂位后可重新试装。',
      [role, 'chassis', 'psu'],
    )
    unplaced.add(role)
    return
  }
  const board = unplaced.has('board') ? undefined : v.board?.mount
  const thickness = bearingDepth(h.mounts.board, board)
  const pcb =
    board &&
    c.origin &&
    board.width != null &&
    board.width > 0 &&
    board.height != null &&
    board.height > 0 &&
    thickness != null &&
    thickness > 0
      ? {
          min: add3(c.origin, [0, -board.height, -thickness]),
          max: add3(c.origin, [board.width, 0, 0]),
        }
      : null
  const initial = clearPortSlide(r, target, !!flip, offset, h.keepouts, pcb)
  const other = !graphics && !unplaced.has('gpu') ? v.gpu?.radiator : undefined
  const pose = frontBankPose(initial, r, target, !!flip, offset, h, other, config)
  const fixtureKey = graphics ? 'gpuLoopFit' : 'loopFit'
  const mount = pose.fixture
  const checkLimits = () => {
    let failure: string | undefined
    const railLimit = c.powerMount?.radiatorLimits?.find((rule) => rule.ids.includes(target.id))
    for (const [name, used, limit, note] of [
      ['挂位允许排体厚度', r.size[2], railLimit?.maxRadiator, railLimit?.note],
      ['冷排全长', r.size[0], target.maxLength],
      ['冷排宽度', r.size[1], target.maxWidth],
      [
        mount.fanSupport ? '支架上方含扇厚度' : '含扇厚度',
        occupiedDepth(r, target, mount),
        Math.min(target.limit ?? Infinity, target.stackSteps?.at(-1)?.limit ?? Infinity),
      ],
      ['夹层外侧排体厚度', r.size[2], target.sandwich?.maxRadiator],
      ['夹层内侧风扇与护网', r.stackDepth - r.size[2], target.sandwich?.maxFan],
    ] as const) {
      if (limit == null || !Number.isFinite(limit)) continue
      const free = fixed(limit - used)
      c.metrics.push({ label: name, used, limit, free, key: role })
      if (free < 0) {
        unplaced.add(role)
        const label = name + '超出 ' + mm(-free)
        failure ??= label
        show(
          'bad',
          label,
          target.label + ' 限制 ' + mm(limit) + '，所选组件为 ' + mm(used) + '。' + (note || ''),
        )
      }
    }
    return failure
  }
  if (pose.step && !pose.step.seated) {
    // The holes may line up without a seat for the bank. Sliding along
    // the rail cannot fix the clamping face or the available depth.
    const limit = checkLimits()
    const { thin, minFan } = pose.step
    const reason = limit ?? (thin ? '风扇厚度不足以避开台阶' : '长冷排需确认风扇安装面')
    c[fixtureKey] = { ok: false, reason, ranges: [] }
    if (unplaced.has(role)) return
    show(
      thin ? 'bad' : 'check',
      reason,
      '排体长 ' +
        mm(r.size[0]) +
        '，超过 ' +
        mm(target.stepClearance!.above) +
        ' 时需要在支架和排体之间安装至少 ' +
        mm(minFan) +
        ' 厚的风扇。请核实风扇位置及长螺钉。',
    )
    unplaced.add(role)
    return
  }
  c[fixtureKey] = mount
  if (!mount.ok) {
    show(
      (r.mount && target.carrier) || target.clamp ? 'bad' : 'check',
      mount.blockedBy === 'board'
        ? '冷排风扇与主板冲突'
        : target.clamp
          ? '冷排夹具不匹配'
          : '冷排安装孔未配准',
      mount.reason + ' 暂不装入水冷总成。',
    )
    unplaced.add(role)
    return
  }
  c[graphics ? 'gpuLoop' : 'loop'] = pose
  // Keep a valid hole pattern available to the adjustment slider even
  // when the current offset projects a tank into an occupied drive bay.
  if (occupiedRail(fit, pose, role, add, ref)) {
    unplaced.add(role)
    return
  }
  const overlaps = (b: Bounds) => pose.solids.some((part) => collides(part, b))
  if (occupied && (shares(target) || (occupied.solids || [occupied.box]).some(overlaps))) {
    show('bad', '两套冷排共用安装空间', '已保留 CPU 冷排，请改选显卡冷排位置或更换散热方案。', [
      'gpu',
      'cooler',
      'chassis',
    ])
    unplaced.add(role)
    return
  }
  if (mount.clamp)
    show(
      'note',
      target.label + ' · 弹簧夹持',
      '含扇厚度 ' + mm(mount.clamp.total) + '，夹持范围 ' + mm(mount.clamp.min) + ' – ' + mm(mount.clamp.max),
    )
  else
    show(
      'note',
      target.label + ' · ' + mount.screws.length + ' 孔已对齐',
      '沿轨偏移 ' +
        mm(mount.slide) +
        '，螺杆与长槽最小侧隙 ' +
        mm(mount.clearance!) +
        '。紧固件为试配模型，螺纹和可用长度待实物核对。',
    )
  if (target.activeStep)
    show(
      'note',
      '支架联动 · ' + mm(target.activeStep) + ' 档',
      '按总厚选择安装档，随动支架和风扇使用同一组偏移。',
    )
  if (mount.fanSupport)
    show(
      'check',
      '长螺钉穿过风扇锁入冷排',
      '支架夹持风扇厚 ' + mm(mount.fanSupport.grip) + '。请核对长螺钉有效长度和未固定端的扇框净空。',
    )
  if (target.sandwich)
    show(
      'check',
      '支架夹装 · 间隔 ' + mm(target.sandwich.sheet),
      '排体和风扇分别贴合支架两面。保留原扇时请确认长螺钉穿过夹层后的有效旋入长度。',
    )
  if (pose.hide?.includes('scoop') && !target.hide?.includes('scoop'))
    show('check', '拆下前导风罩', '下端接头占用导风罩位置，装回前架前须先卸下导风罩。')
  // Catalog measurements for the complete three-part assembly expire on
  // any change to the chassis or PSU edition or either mounting position.
  const survey = rows[role]?.product?.coolerSurvey
  if (
    !r.changedFans &&
    c.powerMount &&
    !c.rear &&
    c.psu &&
    !unplaced.has('psu') &&
    sameRelease(rows.chassis, survey?.chassis) &&
    sameRelease(rows.psu, survey?.mounts?.psu) &&
    survey?.mounts &&
    Array.isArray(survey.mounts.samples)
  ) {
    const clearance = survey.mounts.samples.find(
      (o) =>
        o?.rail === pose.id &&
        o.mount === c.powerMount?.id &&
        o.flip === pose.flip &&
        Math.abs((o.slide ?? 0) - mount.slide) < 0.0001,
    )
    if (
      clearance &&
      Number.isFinite(clearance.gap) &&
      clearance.gap >= 0 &&
      typeof clearance.bracket === 'string'
    ) {
      c[graphics ? 'gpuRadiatorGap' : 'radiatorGap'] = clearance
      if (clearance.gap < 1 && !collides(pose.box, c.psu.box)) {
        show(
          'check',
          '冷排与电源安装件净距不足 1 mm',
          clearance.bracket +
            ' 与冷排总成的模型间距约 ' +
            mm(clearance.gap) +
            '。请核实绑带、折边和安装公差。',
          ['psu', role, 'chassis'],
        )
      }
    }
  }
  checkLimits()
  for (const [key, b, label] of [
    ['psu', c.psu?.box, '电源'],
    ['gpu', c.gpu, '显卡'],
    ['cooler', c.cooler, v.cooler?.radiator ? '冷头' : '处理器散热器'],
  ] as const) {
    if (!b || unplaced.has(key) || !overlaps(b)) continue
    show(
      'bad',
      '冷排与' + label + '空间重叠',
      target.label + ' 包含风扇和护网的总厚度为 ' + mm(r.stackDepth) + '，请调整安装位置。',
      [...new Set([role, key, 'chassis'])],
    )
    unplaced.add(role)
  }
  if (unplaced.has(role)) return
  if (target.railFace === 'fan-conversion') {
    const installed = h.mounts.fans.filter(
      (fan) => target.fanIds.includes(fan.id) && fan.installed?.length && !c.removedFans?.includes(fan.id),
    )
    const removed = installed.flatMap((fan) => fan.installed || [])
    pose.conversion = { removed, slots: installed.map((fan) => fan.id) }
    show(
      'check',
      target.label + ' · 改装预览',
      (target.carrier?.steps || []).join(' ') || '此处为原风扇支架，请另核实排体、管口和线束余量。',
      [role, 'chassis', 'fan'],
    )
  }
  const conflicts = unplaced.has('fan')
    ? []
    : c.fans.filter(
        (s) =>
          railConflict(s, pose) ||
          pose.fanIds.includes(s.id) ||
          overlaps(s.box) ||
          pose.ports.some((p, i) =>
            p.collar.length
              ? p.collar.some((z) => collides(z, s.box))
              : p.to.every(
                  (v, j) =>
                    v >= s.box.min[j]! - r.hoses[i]!.radius && v <= s.box.max[j]! + r.hoses[i]!.radius,
                ),
          ),
      )
  for (const conflict of conflicts) {
    add(
      'bad',
      ['fan', role, 'chassis'],
      conflict.label + ' 已被冷排占用',
      '保留冷排总成。可在散热器或显卡选项中直接换扇，也可为机箱风扇选择其他空位。',
      ref,
      'fan',
    )
    if (fit.fanSet) blockFan(fit, conflict, '已被冷排占用')
    else unplaced.add('fan')
  }
  finishFans(fit, unplaced)
  const removed = new Set(replacedFans(h, fit, unplaced))
  for (const f of h.mounts.fans) {
    if (!f.installedThickness || !f.installed?.length || f.installed.some((key) => removed.has(key))) continue
    const size = fanBounds(f, undefined, f.size, f.installedThickness)
    const fan = bounds(shift(f.at, f.into, f.installedThickness / 2), size)
    const gap = fixed(
      Math.min(
        ...pose.solids.map((b) =>
          Math.max(...fan.min.map((x, i) => Math.max(x - b.max[i]!, b.min[i]! - fan.max[i]!))),
        ),
      ),
    )
    const measured = stockFanGap(rows, role, c, r, pose, f)
    if (measured && (gap <= 15 || measured.gap <= 15)) {
      const d = measured.gap
      ;(c.stockFanGaps ??= []).push(measured)
      // Coincident triangles alone cannot distinguish a seated face from
      // interference. Keep an existing hard overlap blocked in that case.
      const blocked = d === 0 && gap < -0.5
      if (blocked) unplaced.add(role)
      show(
        blocked ? 'bad' : d < 1 ? 'check' : 'ok',
        d === 0 ? '冷排与原装风扇模型接触' : '冷排至原装扇实模净距 ' + mm(d),
        f.label +
          (d < 1
            ? ' 与冷排间隙不足 1 mm，请复核安装公差。'
            : ' 与冷排总成按原装位置测量，取模型表面最近两点。'),
      )
      continue
    }
    if (gap > 15) continue
    if (gap < -0.5) unplaced.add(role)
    c.metrics.push({
      label: '冷排至原装扇',
      key: role,
      comment: '按外廓估算',
      used: r.stackDepth,
      limit: fixed(r.stackDepth + gap),
      free: gap,
    })
    show(
      gap < -0.5 ? 'bad' : 'check',
      gap < 0 ? '冷排侵入原装风扇包络' : '冷排至原装扇外廓估算 ' + mm(gap),
      f.label +
        ' 按含附件厚度 ' +
        mm(f.installedThickness) +
        ' 估算。可从机箱或水冷安装选项中拆下原装风扇，或调转冷排。',
    )
  }
  const lengths = r.hoses.map((h) => h.nominal ?? h.length)
  const note =
    '水管标称 ' +
    [...new Set(lengths)].join(' / ') +
    ' mm。装配后按接头方向和允许弯曲量计算路径，详见「管线」。'
  show('check', target.label + ' · 含扇 ' + mm(r.stackDepth), '排体 ' + r.size.join(' × ') + ' mm。' + note)
}
