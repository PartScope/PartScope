import type { Triple, Pair, RadiatorMount, MountResult, RadiatorFan } from './types.ts'
import type { Radiator } from './hardware.ts'
// Two independent interfaces. Distances are mm in the rail's mounting
// plane. U is the travel axis and V = inward × U. A 180° reversal changes
// both coordinates of the moving part, never the receiving slots.
import { map3, cross3 as cross, sub3 as minus, dot3 as dot, isPoint } from './axes.ts'
import type { RailCarrier as Carrier } from '../../contract/src/chassis.ts'
type Plate = NonNullable<Radiator['mount']>
const pos = (v?: number): v is number => v !== undefined && Number.isFinite(v) && v > 0 && v < 1000
const pair = (a?: number[]): a is Pair =>
  Array.isArray(a) && a.length === 2 && a.every((x) => Number.isFinite(x) && Math.abs(x) <= 5000)
const sign = (flip: boolean) => (flip ? -1 : 1)
const eps = 1e-7
const issue = (reason: string, ranges: Pair[] = []) => ({ ok: false as const, reason, ranges })
const clamp = (n: number, a: number, b: number) => Math.min(b, Math.max(a, n))
const joint = (a: [number, number], b: [number, number]): [number, number] => [
  Math.max(a[0], b[0]),
  Math.min(a[1], b[1]),
]
const good = (r: [number, number]) => r[1] + eps >= r[0]
function merge(ranges: Pair[]) {
  const result: Pair[] = []
  for (const r of ranges.filter(good).sort((a, b) => a[0] - b[0])) {
    const end = result.at(-1)
    if (!end || r[0] > end[1] + eps) result.push([...r])
    else end[1] = Math.max(r[1], end[1])
  }
  return result
}
// Convert the convex opening measured in the GLB to *inward* unit edge
// normals. This accounts for the flat facets of a drilled / stamped slot.
export function throat(profile: Pair[]) {
  if (!Array.isArray(profile) || profile.length < 3 || profile.length > 128 || !profile.every(pair)) return
  const constraints: Triple[] = []
  for (const [i, [x, y]] of profile.entries()) {
    const [xx, yy] = profile[(i + 1) % profile.length]!
    const l = Math.hypot(xx - x, yy - y)
    if (l < eps) return
    let a = (y - yy) / l,
      b = (xx - x) / l,
      c = a * x + b * y
    if (c > 0) {
      a = -a
      b = -b
      c = -c
    }
    if (c >= -eps || profile.some(([u, v]: [number, number]) => a * u + b * v < c - 1e-4)) return
    constraints.push([a, b, c])
  }
  return constraints
}
function allowance(edges: Triple[], x: number, y: number, r: number): Pair | undefined {
  let lower = -Infinity,
    upper = Infinity
  for (const [a, b, c] of edges) {
    const d = c + r - a * x - b * y
    if (Math.abs(a) < eps) {
      if (d > eps) return
    } else if (a > 0) lower = Math.max(lower, d / a)
    else upper = Math.min(upper, d / a)
    if (lower > upper + eps) return
  }
  return [lower, upper]
}
export function validatePlate(data?: Plate): data is Plate {
  const bolt = data?.fastener
  return (
    data?.version === 1 &&
    pos(data.bore) &&
    pos(data.depth) &&
    Array.isArray(data.holes) &&
    data.holes.length >= 3 &&
    data.holes.length <= 64 &&
    data.holes.every(pair) &&
    pos(bolt?.shaft) &&
    pos(bolt.major) &&
    bolt.major >= bolt.shaft &&
    pos(bolt.head) &&
    bolt.head > bolt.major &&
    pos(bolt.height) &&
    pos(bolt.insert) &&
    (bolt.length == null || pos(bolt.length))
  )
}
export function validCarrier(c?: Carrier): c is Carrier {
  const washer = c?.washer
  const banks = c?.requiredBanks
  return (
    c?.version === 1 &&
    pos(c.sheet) &&
    pos(c.headroom) &&
    pair(c.travel) &&
    good(c.travel) &&
    (c.throughFans === undefined || typeof c.throughFans === 'boolean') &&
    (banks === undefined ||
      (c.throughFans === true &&
        Array.isArray(banks) &&
        banks.length > 0 &&
        banks.length <= 16 &&
        banks.every((i) => Number.isInteger(i) && i >= 0 && i < 16) &&
        new Set(banks).size === banks.length &&
        pair(c.bearing))) &&
    (c.bearing === undefined || (c.throughFans === true && pair(c.bearing) && c.bearing[0] < c.bearing[1])) &&
    (c.overhang === undefined || (!!banks && pos(c.overhang))) &&
    (!washer ||
      (pos(washer.outside) && pos(washer.inside) && pos(washer.height) && washer.outside > washer.inside)) &&
    Array.isArray(c.slots) &&
    c.slots.length >= 1 &&
    c.slots.length <= 256 &&
    c.slots.every(
      (s) =>
        pair(s?.at) &&
        typeof s.owner === 'string' &&
        s.owner.length > 0 &&
        (s.profile === undefined || !!throat(s.profile)),
    ) &&
    (!c.stops ||
      (Array.isArray(c.stops) &&
        c.stops.length <= 128 &&
        c.stops.every((s) => pair(s?.at) && pos(s.radius) && pos(s.depth)))) &&
    !!throat(c.profile)
  )
}
// A short carrier can clamp a complete fan through to the core while the
// remaining fans bolt only to the core. Match by physical row after turning
// the loop. Missing holes in a supported row must never become optional.
function fanSupport(loop: Radiator, carrier: Carrier, flip: boolean, holes: Pair[], headRadius: number) {
  const fans = Array.isArray(loop.fans) ? loop.fans : []
  const count = fans.length
  const width = (loop.span ?? 0) / count
  const vector = isPoint
  if (
    !loop.into ||
    !loop.along ||
    !loop.at ||
    !loop.center ||
    !loop.size ||
    !count ||
    !pos(width) ||
    holes.length !== 4 * count ||
    !fans.every((f) => vector(f?.center)) ||
    ![loop.into, loop.along, loop.at, loop.size, loop.center].every(vector)
  )
    return issue('风扇穿装需逐位登记扇框和四角安装孔。')
  const side = cross(loop.into, loop.along)
  const { at, along } = loop
  const xy = (point: Triple): [number, number] => {
    const delta = minus(point, at)
    return [sign(flip) * dot(delta, along), -sign(flip) * dot(delta, side)]
  }
  const rows = fans
    .map((f, index) => {
      const [u, v] = xy(f.center)
      const depth = f.frameDepth ?? f.thickness ?? loop.fanThickness
      return { f, index, u, v, depth }
    })
    .sort((a, b) => a.u - b.u)
  const required = carrier.requiredBanks || rows.map((_, i) => i)
  if (required.some((i) => i >= count)) return issue('支架与冷排扇位数量不符。')
  const grip = rows[required[0]!]!.depth
  if (!pos(grip)) return issue('支承位置缺少可夹紧的风扇。')
  const held = new Set<number>(),
    selected: number[] = [],
    hideScrews: string[] = []
  const fasteners = (f: RadiatorFan) =>
    f.fastenerParts?.length ? f.fastenerParts : [f.screws].flat().filter((k) => k != null)
  const travel: Pair = [...carrier.travel]
  const support = carrier.bearing
  const margin = 0.01
  const core = dot(minus(loop.center, loop.at), loop.into) + loop.size[2] / 2
  if (!pos(core) || Math.abs(core - loop.size[2]) > 0.05)
    return issue('冷排基准不在排体背面，无法确认穿装面。')
  for (const [bank, { f, index, u, v, depth }] of rows.entries()) {
    const fixed = required.includes(bank)
    const pattern = holes.map((p, i) => ({ p, i })).filter(({ p }) => Math.abs(p[0] - u) < width / 2)
    if (pattern.length !== 4 || (bank && u - rows[bank - 1]!.u < width - 0.1))
      return issue('风扇中心距与冷排四孔分组不符。')
    if (!fixed && f.mountDepth === 0) continue
    if (!pos(depth)) return issue('未取得风扇夹持厚度。')
    if (!fixed) {
      if (!support) return issue('未登记外伸扇框的支承边界。')
      // The free row still needs space below the core. The longitudinal
      // edge must miss its screw heads and any projecting fan frame.
      const right = u > (support[0] + support[1]) / 2
      const edge = (distance: number, radius: number) => {
        if (right) travel[0] = Math.max(travel[0], support[1] - distance + radius + margin)
        else travel[1] = Math.min(travel[1], support[0] - distance - radius - margin)
      }
      for (const { p } of pattern) edge(p[0], Math.max(headRadius, (f.fastener?.head || 0) / 2))
      const extent = Math.max(depth, (f.mountDepth ?? f.thickness ?? depth) - (f.fastenerDepth || 0))
      if (extent > grip + eps) edge(u, width / 2)
      if (extent > grip + (carrier.overhang || 0) + eps) return issue('外伸风扇超过支架下方可用空间。')
      continue
    }
    if (
      Math.abs(depth - grip) > 0.05 ||
      (f.mountDepth ?? f.thickness ?? depth) - (f.fastenerDepth || 0) > depth + 0.05
    )
      return issue('风扇夹持面不共面或护网挡住支架。')
    const free = f.envelopeDepth ?? f.thickness
    const uncompressed = f.thickness != null && free != null && free > f.thickness ? free - f.thickness : 0
    if (
      !f.changed &&
      Math.abs(dot(minus(f.center, loop.at), loop.into) - (depth + uncompressed) / 2 - core) > 0.25
    )
      return issue('风扇未贴合冷排夹持面。')
    const pitch = f.pitch
    const corners: Pair[] =
      Array.isArray(f.holes) && f.holes.length === 4 && f.holes.every(vector)
        ? f.holes.map(xy)
        : pos(pitch) && !f.holes
          ? [-1, 1].flatMap((x) => [-1, 1].map((y): Pair => [u + (x * pitch) / 2, v + (y * pitch) / 2]))
          : []
    for (const { p, i } of pattern) {
      const j = corners.findIndex(([x, y]) => Math.hypot(x - p[0], y - p[1]) <= 0.15)
      if (j < 0 || held.has(i)) return issue('支承扇框的四个通孔与冷排螺孔未对齐。')
      corners.splice(j, 1)
      if (support) {
        travel[0] = Math.max(travel[0], support[0] - p[0] + headRadius)
        travel[1] = Math.min(travel[1], support[1] - p[0] - headRadius)
      }
      held.add(i)
    }
    selected.push(index)
    hideScrews.push(...fasteners(f))
  }
  if (!good(travel)) return issue('外伸扇框或螺钉头与支架端部相碰。')
  if (
    rows.some(
      ({ index, f }) => !selected.includes(index) && fasteners(f).some((key) => hideScrews.includes(key)),
    )
  )
    return issue('支架两侧的风扇螺钉需要独立分件。')
  return { held, travel, grip, core, selected, hideScrews, ok: true as const }
}

export function mountPattern(
  loop: Radiator | undefined,
  seat: RadiatorMount,
  flip = false,
  request?: number,
): MountResult {
  if (seat?.clamp) {
    // A fixed spring jaw retains the entire stack. There is no threaded
    // interface to register or slide along, even if the core has holes.
    const { min, max } = seat.clamp
    const total = loop?.stackDepth
    if (
      seat.carrier ||
      seat.sandwich ||
      total == null ||
      ![min, max, total].every((n) => Number.isFinite(n) && n > 0) ||
      min > max ||
      total < min - eps ||
      total > max + eps
    )
      return issue('冷排与风扇总厚不在夹具行程内。')
    return {
      ok: true,
      at: [...seat.at],
      into: seat.into,
      slide: 0,
      ranges: [[0, 0]],
      screws: [],
      clamp: { min, max, total },
    }
  }
  const c = seat?.carrier,
    m = loop?.mount
  if (
    !loop?.center ||
    !loop.at ||
    !loop.size ||
    !loop.into ||
    !loop.along ||
    !validCarrier(c) ||
    !validatePlate(m)
  )
    return issue('缺少可配准的机箱槽孔或冷排背面安装孔。')
  const holeRadius = m.fastener.major / 2,
    head = m.fastener,
    w = c.washer
  const outer = (w?.outside || head.head) / 2
  const holes = m.holes.map(([u, v]): [number, number] => [
    sign(flip) * u,
    sign(flip) * (c.throughFans ? -v : v),
  ])
  const support = c.throughFans ? fanSupport(loop, c, flip, holes, outer) : undefined
  if (support && !support.ok) return support
  const grip = support?.grip || 0
  const reach = c.sheet + grip + (w?.height || 0)
  const depth = head.length == null ? head.insert : head.length - reach
  if (head.major > m.bore + eps) return issue('螺杆外径大于冷排最窄通孔。')
  if (head.height + (w?.height || 0) > c.headroom + eps) return issue('螺钉头或垫片顶住外盖。')
  if (depth <= 0 || depth >= m.depth - eps) return issue('螺钉未进入安装孔或伸入排芯。')
  if (w && (w.inside + eps < head.major || w.inside >= head.head))
    return issue('垫片孔径与螺杆或头部不匹配。')
  const slotProfiles = new Map<Pair[], Triple[] | null | undefined>()
  const edges = c.slots.map((s) => {
    const profile = s.profile || c.profile
    if (!slotProfiles.has(profile)) {
      const ys = profile.map((v) => v[1])
      slotProfiles.set(profile, 2 * outer > Math.max(...ys) - Math.min(...ys) ? throat(profile) : null)
    }
    return slotProfiles.get(profile)
  })
  if (!edges.some(Boolean)) return issue('螺钉头无法跨过长槽，需核对垫片。')
  let ranges = [support?.travel || c.travel]
  const fits: { slot: number; owner: string; limits: Pair; dx: number; dy: number }[][] = []
  for (const [i, [u, v]] of holes.entries()) {
    if (holes.slice(0, i).some(([x, y]) => Math.hypot(x - u, y - v) < 2 * outer - eps))
      return issue('两处紧固件的头部相交或安装孔重复。')
    if (support && !support.held.has(i)) continue
    const group: (typeof fits)[number] = []
    for (const [slot, s] of c.slots.entries()) {
      if (!edges[slot]) continue
      const dx = u - s.at[0],
        dy = v - s.at[1]
      const limits = allowance(edges[slot]!, dx, dy, holeRadius)
      if (limits) group.push({ slot, owner: s.owner, limits, dx, dy })
    }
    if (!group.length) return issue('第 ' + (i + 1) + ' 个安装孔未对准接收槽。')
    fits[i] = group
    ranges = merge(ranges.flatMap((r) => group.map((g) => joint(r, g.limits))))
    if (!ranges.length) return issue('各孔可移动的区间没有交集。')
  }
  const offset = minus(loop.center, loop.at)
  const along = sign(flip) * dot(offset, loop.along),
    across = sign(flip) * (support ? -1 : 1) * dot(offset, cross(loop.into, loop.along))
  const halfLength = loop.size[0] / 2,
    halfWidth = loop.size[1] / 2
  // Remove only the interval where the end of a stop reaches the tank.
  // Keep disconnected windows disconnected, even if the UX uses a slider.
  for (const stop of c.stops || []) {
    if (stop.depth <= (support ? grip : dot(offset, loop.into) - loop.size[2] / 2)) continue
    const dy = Math.max(0, Math.abs(stop.at[1] - across) - halfWidth)
    if (dy >= stop.radius) continue
    const extent = halfLength + Math.sqrt(stop.radius ** 2 - dy ** 2)
    const x = stop.at[0] - along
    ranges = ranges
      .flatMap(([l, h]: Pair): Pair[] => [
        [l, Math.min(h, x - extent - eps)],
        [Math.max(l, x + extent + eps), h],
      ])
      .filter(good)
  }
  if (!ranges.length) return issue('冷排水室与导轨止挡重叠。')
  const nearest = (goal: number) =>
    ranges
      .map(([l, h]: [number, number]) => clamp(goal, l, h))
      .sort((a, b) => Math.abs(a - goal) - Math.abs(b - goal))[0]!
  const slide = request != null && Number.isFinite(request) ? request : nearest(0)
  if (Math.abs(nearest(slide) - slide) > eps)
    return { ...issue('当前偏移超出共同可用区间，请调整安装位置。', ranges), suggested: nearest(slide) }
  const side = cross(seat.into, seat.along)
  const at = map3(seat.at, (v, i) => v + seat.along[i] * slide)
  const screws: {
    id: number
    owner: string
    slot: number
    clearance: number
    at: [number, number, number]
  }[] = []
  for (const [i, [u, v]] of holes.entries()) {
    if (!fits[i]) continue
    const choices = fits[i]
      .filter((g) => g.limits[0] <= slide + eps && g.limits[1] + eps >= slide)
      .map((g) => {
        const clearance = Math.min(
          ...edges[g.slot]!.map(([a, b, c]) => a * (g.dx + slide) + b * g.dy - c - holeRadius),
        )
        return { ...g, clearance }
      })
    const hit = choices.sort((a, b) => b.clearance - a.clearance)[0]
    if (!hit || hit.clearance < -1e-5) return issue('锁紧位置未通过全部槽孔复验。')
    screws.push({
      id: i + 1,
      owner: hit.owner,
      slot: hit.slot,
      clearance: hit.clearance,
      at: map3(at, (x, k) => x + seat.along[k] * u + side[k] * v + grip * seat.into[k]),
    })
  }
  return {
    ok: true,
    at,
    slide,
    ranges,
    screws,
    into: seat.into,
    sheet: c.sheet + grip,
    ...(support
      ? {
          fanSupport: {
            grip,
            core: support.core,
            selected: support.selected,
            hideScrews: support.hideScrews,
          },
        }
      : {}),
    washer: w,
    depth,
    fastener: head,
    grade: head.grade || 'inferred',
    tipGap: m.depth - depth,
    headGap: c.headroom - head.height - (w?.height || 0),
    clearance: Math.min(...screws.map((s) => s.clearance)),
  }
}
