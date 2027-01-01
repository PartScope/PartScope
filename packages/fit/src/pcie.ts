import { map3, isPoint as point3, cross3 as cross, sub3 as sub, dot3 as dot } from './axes.ts'
import type {
  HardwareProduct,
  RigFields,
  Triple,
  CardBracket,
  CardEdge,
  ContactProfile,
  Pair,
  RearReceiver,
  RearPlate,
} from './types.ts'
import type { SlotSeat } from './hardware.ts'
import { CardProfile } from './specs-storage.ts'
export { gpuPlugPins, gpuPlugSize } from './gpu-plug.ts'
// Drawing space is X right, Y down. In the authored GLB the south edge
// points along -Y. All consumers register the physical tip of the tongue.
export const x16Size: Triple = [84.3, 7, 1.57]
export const pcbStack = 1.536
export const reference = {
  pitch: 20.32,
  keyToTipX: 30,
  keyToFace: 59.05,
  fixing: 5.08,
  lock: 105.035,
  sheet: 0.835,
}
export const drawings = {
  waterforce: {
    key: 68.715,
    south: 145.41,
    surface: -9.92,
    width: 245,
    height: 146,
    header: 'power-12v2x6-open',
    inlet: [217.42, 8.63],
  },
  gpu: {
    key: 70.01,
    south: 145.86,
    surface: -26.9,
    width: 357.6,
    height: 149.3,
    header: 'power-12v2x6-covered',
    inlet: [241.683, 4.93],
  },
}
export { point3 }
export function tongueSize(s?: number[]) {
  return point3(s) && s.every((v, i) => Math.abs(v - x16Size[i]!) < 0.01)
}
function edgeOf(id: string, center: Triple): CardEdge {
  return {
    id,
    center,
    tip: [center[0], center[1] - x16Size[1] / 2, center[2]],
    out: [0, -1, 0],
    size: [...x16Size],
  }
}
export function cardInterface(p: HardwareProduct, info: RigFields) {
  if (p.type !== 2) return
  const drawing =
    p.recipe?.engine === 'partscope/recipe@1' &&
    !!p.recipe.stock?.['pcie-x16'] &&
    (p.id === 'waterforce' || p.id === 'gpu') &&
    drawings[p.id]
  if (drawing) {
    const { key, south, surface, width, height, inlet, header } = drawing
    info.edge ??= edgeOf('x16', [
      key + reference.keyToTipX - width / 2,
      height / 2 - south + 3.5,
      surface - pcbStack / 2,
    ])
    info.bracketSlots ??= 2
    if (point3(info.edge.tip)) info.rearPlate ??= standardPlate(info.edge.tip)
    // The cooler overhangs the end of its own I/O bracket at the rear.
    info.removeSlots ??= Math.max(info.bracketSlots, Math.ceil((info.size?.[2] ?? 0) / reference.pitch) || 0)
    // Centre of the two power rows at the mouth of the stock socket.
    if (!info.powerSocket && p.recipe?.stock?.[header])
      info.powerSocket = {
        at: [inlet[0]! - width / 2, height / 2 - inlet[1]!, surface + 4.9],
        out: [0, 1, 0],
        up: [0, 0, -1],
        grade: 'inferred',
      }
    return
  }
  if (info.edge?.tip) return
  const d = p.data?.dimensions
  const edge = p.data?.components?.find(
    (c) => /^(x16|pcie-adapter-edge)$/i.test(c.id) && c.kind === 'contact',
  )
  // A vendor's outer dimensions include extraneous lips and are unsuitable
  // for translating an archived component table to its GLB origin.
  if (!(
    d &&
    d.width != null &&
    d.height != null &&
    d.width > 0 &&
    d.height > 0 &&
    d.unit === 'mm' &&
    point3(edge?.center) &&
    tongueSize(edge.size)
  ))
    return
  const [x, y, z] = edge.center
  info.edge = edgeOf(edge.id, [x - d.width * 0.5, d.height * 0.5 - y, z])
}

// Hold-down coordinates are in the component's GLB frame (mm), referred
// to the same insertion tip as the tongue. The cabinet is never moved to
// line up with a graphics card. Only the actual slots provide tolerance.
export function standardPlate(tip: Triple): RearPlate {
  const { lock, sheet, keyToTipX, keyToFace, fixing, pitch } = reference
  return {
    profile: CardProfile.FULL,
    sheet,
    points: [0, 1].map((i) => ({
      at: [tip[0] - keyToTipX - keyToFace - fixing, tip[1] + lock, tip[2] + 0.315 + i * pitch],
      radius: 2.27,
      travel: 1.06,
    })),
  }
}
export function alternatePlate(bracket?: CardBracket): RearPlate | undefined {
  const g = bracket?.geometry
  if (!bracket || !point3(g?.holdDown) || !Number.isFinite(g.holdSlotWidth)) return
  return {
    profile: bracket.profile,
    sheet: g.sheet,
    points: [{ at: g.holdDown, radius: g.holdSlotWidth / 2, travel: 0 }],
  }
}
const fixed = (x: number) => +x.toFixed(4)
const pair = (v?: number[]): v is Pair =>
  Array.isArray(v) && v.length === 2 && v.every(Number.isFinite) && v[0]! <= v[1]!
// A new card can carry a paired measurement for an older socket. Never
// expand the board's permitted travel, even if the card admits a wider span.
function engagementRange(
  engagement: Pick<NonNullable<SlotSeat['engagement']>, 'range'> | null | undefined,
  nominal: number | undefined,
  profile?: Partial<ContactProfile>,
) {
  const range = engagement?.range
  if (
    !profile?.boardSha256 ||
    !pair(profile.range) ||
    profile.nominal == null ||
    nominal == null ||
    !Number.isFinite(profile.nominal) ||
    Math.abs(profile.nominal - nominal) > 0.0001
  )
    return range
  if (range == null) return profile.range
  if (pair(range)) return [Math.max(range[0], profile.range[0]), Math.min(range[1], profile.range[1])]
}
const canReach = (range: number[] | undefined, t: number) =>
  pair(range) && range[0] - 1e-5 <= t && t <= range[1] + 1e-5

// Project the card onto an actual contact interval. Keep the authored
// depth if it is usable, otherwise leave a small margin inside the nearest
// valid interval. A flange is a separate constraint and can still fail.
export function insertionDepth(
  engagement: Pick<NonNullable<SlotSeat['engagement']>, 'range'> | null | undefined,
  nominal: number | undefined,
  profile?: Partial<ContactProfile>,
):
  | { depth: number; lift: number; blocked?: false }
  | { blocked: true; lift?: never; depth?: never }
  | undefined {
  const range = engagementRange(engagement, nominal, profile),
    span = profile?.windows
  if (
    nominal == null ||
    !Number.isFinite(nominal) ||
    !pair(range) ||
    !Array.isArray(span) ||
    !span.every(pair)
  )
    return
  const candidates: { depth: number; lift: number }[] = []
  for (const [from, to] of span) {
    const lo = Math.max(range[0], from),
      hi = Math.min(range[1], to)
    if (hi <= lo) continue
    if (nominal >= lo && nominal <= hi) return { depth: nominal, lift: 0 }
    const margin = Math.min(0.05, (hi - lo) / 2)
    const depth = Math.max(lo + margin, Math.min(hi - margin, nominal))
    candidates.push({ depth, lift: depth - nominal })
  }
  if (!candidates.length) return { blocked: true }
  return candidates.sort((a, b) => Math.abs(a.lift) - Math.abs(b.lift))[0]
}
const offset = (p: Triple, d: number, v: Triple) => map3(p, (x, i) => x + d * v[i])
// Lift is measured along the insertion axis, positive toward the side
// panel. A device can only use a tested interval from this socket and
// card revision. Untested pairs keep their original insertion datum.
export function plateRegistration(
  receiver: RearReceiver,
  first: number,
  origin: [number, number, number],
  seat: SlotSeat | undefined,
  tip: Triple | undefined,
  plate?: RearPlate,
  profile?: ContactProfile,
) {
  if (!point3(origin) || !point3(seat?.at)) return
  const [x, y, z] = seat.at,
    [a, b, c] = seat.axis || [1, 0, 0]
  const u: [number, number, number] = [a, -b, c],
    h: [number, number, number] = [0, 0, 1]
  return plateRegistrationAt(
    receiver,
    first,
    [origin[0] + x, origin[1] - y, origin[2] + z],
    [u, h, cross(u, h)],
    tip,
    plate,
    seat.engagement,
    z,
    profile,
  )
}
// Receiver axes are physical directions in case space. A riser can put
// its slot on another plane, or move all its windows to a second row.
export function plateRegistrationAt(
  receiver: RearReceiver,
  first: number,
  base: Triple,
  axes: [Triple, Triple, Triple],
  tip: Triple | undefined,
  plate?: RearPlate,
  engagement?: Pick<NonNullable<SlotSeat['engagement']>, 'range'>,
  nominal = 0,
  profile?: ContactProfile,
) {
  if (
    !receiver ||
    receiver.version !== 1 ||
    !plate ||
    !CardProfile.same(plate.profile, receiver.profile) ||
    !Number.isInteger(first) ||
    first < 0 ||
    !point3(tip) ||
    !point3(base) ||
    !Array.isArray(plate.points) ||
    !plate.points.length ||
    !Number.isFinite(plate.sheet) ||
    plate.sheet <= 0 ||
    !Array.isArray(axes) ||
    axes.length !== 3 ||
    ![...axes, receiver.out, receiver.across, receiver.up].every(
      (d) => point3(d) && Math.abs(Math.hypot(...d) - 1) < 1e-4,
    )
  )
    return
  const [u, h, n] = axes
  if (
    dot(cross(u, h), n) < 0.99999 ||
    dot(u, receiver.out) > -0.9999 ||
    dot(n, receiver.across) < 0.9999 ||
    dot(h, receiver.up) < 0.9999
  )
    return
  const rows: {
    position: number
    at: Triple
    clearance: number
    screws: string[]
    adjustment: number
    below: number
    gripOK: boolean
    above: number
  }[] = []
  for (const [i, cut] of plate.points.entries()) {
    const win = receiver.windows?.[i + first],
      lock = win?.lock
    if (
      !win ||
      !point3(cut?.at) ||
      !point3(lock?.at) ||
      !point3(lock.axis) ||
      !(lock.shankRadius > 0) ||
      !(cut.radius > 0) ||
      dot(lock.axis, h) < 0.9999 ||
      Math.abs(Math.hypot(...lock.axis) - 1) > 1e-4
    )
      return
    const bearing: Triple | null = point3(lock.bearingAt)
      ? lock.bearingAt
      : h[2] > 0.99999 && lock.bearingZ != null && Number.isFinite(lock.bearingZ)
        ? [lock.at[0], lock.at[1], lock.bearingZ]
        : null
    if (!bearing) return
    const [dx, dy, dz] = sub(cut.at, tip)
    const at = map3(base, (v, k) => v + dx * u[k] + dy * h[k] + dz * n[k])
    const miss = sub(at, lock.at),
      lateral = dot(miss, n),
      longitudinal = dot(miss, u)
    const drift = Math.hypot(longitudinal, Math.max(0, Math.abs(lateral) - (cut.travel || 0)))
    const clearance = cut.radius - lock.shankRadius - drift
    const gap = dot(sub(bearing, lock.at), h),
      canTighten = canReach(lock.grip, plate.sheet)
    const adjustment = canTighten ? plate.sheet - gap : 0
    const screws = lock.screws ?? win.cover?.slice(1) ?? []
    rows.push({
      position: win.position,
      at,
      clearance,
      screws,
      adjustment,
      below: dot(miss, h),
      gripOK: !lock.grip || canTighten,
      above: dot(sub(bearing, at), h) - plate.sheet + adjustment,
    })
  }
  const deck = rows.map((r) => -r.below)
  const target = (Math.min(...deck) + Math.max(...deck)) / 2
  const range = engagementRange(engagement, nominal, profile),
    span = profile?.windows
  const tested = Array.isArray(span) && span.every(pair)
  const valid = (w: number) => canReach(range, w) && (!tested || span.some((r) => canReach(r, w)))
  // If there is no rigid survey, only a measured riser (relative zero)
  // may specify its own usable travel. A nominally aligned screw does
  // not justify forcing the board past a solid shoulder.
  const proven = pair(range) && (tested || nominal === 0)
  const required = nominal + target
  const movable =
    proven &&
    valid(required) &&
    rows.every(
      (q) =>
        q.clearance >= -1e-5 &&
        q.gripOK &&
        Math.abs(q.below + target) <= 0.05 &&
        Math.abs(q.above - target) <= 0.05,
    )
  const fallback = proven && !movable ? insertionDepth(engagement, nominal, profile) : undefined
  const lift = movable ? target : (fallback?.lift ?? 0)
  const safe = !proven || valid(nominal + lift)
  const locks = rows.map((row) => {
    const { position, at, clearance, screws, adjustment } = row
    const below = row.below + lift,
      above = row.above - lift
    const seated =
      safe && row.gripOK && clearance >= -1e-5 && Math.abs(below) <= 0.05 && Math.abs(above) <= 0.05
    return {
      position,
      at: map3(offset(at, lift, h), fixed),
      clearance: fixed(clearance),
      below: fixed(below),
      above: fixed(above),
      screws,
      seated,
      ...(seated && Math.abs(adjustment) > 1e-5 ? { move: map3(h, (v) => fixed(v * adjustment)) } : {}),
    }
  })
  const obstacles =
    proven && !valid(required)
      ? [
          ...new Set(
            (profile?.interference || [])
              .filter((hit) => hit.ranges?.some((interval) => canReach(interval, required)))
              .map((q) => q.id),
          ),
        ]
      : []
  return {
    first,
    locks,
    seated: locks.every((l) => l.seated),
    lift: fixed(lift),
    depth: fixed(nominal + lift),
    target: fixed(required),
    proven,
    limited: proven && !valid(required),
    obstacles,
    at: map3(offset(base, lift, h), fixed),
  }
}
