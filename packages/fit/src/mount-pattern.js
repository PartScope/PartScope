// Two independent interfaces. Distances are mm in the rail's mounting
// plane. U is the travel axis and V = inward × U. A 180° reversal changes
// both coordinates of the moving part, never the receiving slots.
const pos = (v) => Number.isFinite(v) && v > 0 && v < 1000
const pair = (a) =>
  Array.isArray(a) && a.length === 2 && a.every((x) => Number.isFinite(x) && Math.abs(x) <= 5000)
const dot = (a, b) => a.reduce((n, x, i) => n + x * b[i], 0)
const cross = ([x, y, z], [a, b, c]) => [y * c - z * b, z * a - x * c, x * b - y * a]
const minus = (a, b) => a.map((x, i) => x - b[i])
const sign = (flip) => (flip ? -1 : 1)
const eps = 1e-7
const issue = (reason, ranges = []) => ({ ok: false, reason, ranges })
const clamp = (n, a, b) => Math.min(b, Math.max(a, n))
const joint = (a, b) => [Math.max(a[0], b[0]), Math.min(a[1], b[1])]
const good = (r) => r[1] + eps >= r[0]
function merge(ranges) {
  const result = []
  for (const r of ranges.filter(good).sort((a, b) => a[0] - b[0])) {
    const end = result.at(-1)
    if (!end || r[0] > end[1] + eps) result.push([...r])
    else end[1] = Math.max(r[1], end[1])
  }
  return result
}
// Convert the convex opening measured in the GLB to *inward* unit edge
// normals. This accounts for the flat facets of a drilled / stamped slot.
export function throat(profile) {
  if (!Array.isArray(profile) || profile.length < 3 || profile.length > 128 || !profile.every(pair)) return
  const constraints = []
  for (const [i, [x, y]] of profile.entries()) {
    const [xx, yy] = profile[(i + 1) % profile.length]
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
    if (c >= -eps || profile.some(([u, v]) => a * u + b * v < c - 1e-4)) return
    constraints.push([a, b, c])
  }
  return constraints
}
function allowance(edges, x, y, r) {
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
export function validatePlate(data) {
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
export function validCarrier(c) {
  const washer = c?.washer
  return (
    c?.version === 1 &&
    pos(c.sheet) &&
    pos(c.headroom) &&
    pair(c.travel) &&
    good(c.travel) &&
    (!washer ||
      (pos(washer.outside) && pos(washer.inside) && pos(washer.height) && washer.outside > washer.inside)) &&
    Array.isArray(c.slots) &&
    c.slots.length >= 1 &&
    c.slots.length <= 256 &&
    c.slots.every((s) => pair(s?.at) && typeof s.owner === 'string' && s.owner.length > 0) &&
    (!c.stops ||
      (Array.isArray(c.stops) &&
        c.stops.length <= 128 &&
        c.stops.every((s) => pair(s?.at) && pos(s.radius) && pos(s.depth)))) &&
    !!throat(c.profile)
  )
}
export function mountPattern(loop, seat, flip = false, request) {
  const c = seat?.carrier,
    m = loop?.mount
  if (!validCarrier(c) || !validatePlate(m)) return issue('缺少可配准的机箱槽孔或冷排背面安装孔。')
  const holeRadius = m.fastener.major / 2,
    head = m.fastener,
    w = c.washer
  const reach = c.sheet + (w?.height || 0)
  const depth = head.length == null ? head.insert : head.length - reach
  if (head.major > m.bore + eps) return issue('螺杆外径大于冷排最窄通孔。')
  if (head.height + (w?.height || 0) > c.headroom + eps) return issue('螺钉头或垫片顶住外盖。')
  if (depth <= 0 || depth >= m.depth - eps) return issue('螺钉未进入安装孔或伸入排芯。')
  if (w && (w.inside + eps < head.major || w.inside >= head.head))
    return issue('垫片孔径与螺杆或头部不匹配。')
  const edge = throat(c.profile),
    outer = (w?.outside || head.head) / 2
  const ys = c.profile.map((v) => v[1])
  if (2 * outer <= Math.max(...ys) - Math.min(...ys)) return issue('螺钉头无法跨过长槽，需核对垫片。')
  const holes = m.holes.map((p) => p.map((v) => sign(flip) * v))
  let ranges = [c.travel]
  const fits = []
  for (const [i, [u, v]] of holes.entries()) {
    if (holes.slice(0, i).some(([x, y]) => Math.hypot(x - u, y - v) < 2 * outer - eps))
      return issue('两处紧固件的头部相交或安装孔重复。')
    const group = []
    for (const [slot, s] of c.slots.entries()) {
      const dx = u - s.at[0],
        dy = v - s.at[1]
      const limits = allowance(edge, dx, dy, holeRadius)
      if (limits) group.push({ slot, owner: s.owner, limits, dx, dy })
    }
    if (!group.length) return issue('第 ' + (i + 1) + ' 个安装孔未对准接收槽。')
    fits.push(group)
    ranges = merge(ranges.flatMap((r) => group.map((g) => joint(r, g.limits))))
    if (!ranges.length) return issue('各孔可移动的区间没有交集。')
  }
  const offset = minus(loop.center, loop.at)
  const along = sign(flip) * dot(offset, loop.along),
    across = sign(flip) * dot(offset, cross(loop.into, loop.along))
  const halfLength = loop.size[0] / 2,
    halfWidth = loop.size[1] / 2
  // Remove only the interval where the end of a stop reaches the tank.
  // Keep disconnected windows disconnected, even if the UX uses a slider.
  for (const stop of c.stops || []) {
    if (stop.depth <= dot(offset, loop.into) - loop.size[2] / 2) continue
    const dy = Math.max(0, Math.abs(stop.at[1] - across) - halfWidth)
    if (dy >= stop.radius) continue
    const extent = halfLength + Math.sqrt(stop.radius ** 2 - dy ** 2)
    const x = stop.at[0] - along
    ranges = ranges
      .flatMap(([l, h]) => [
        [l, Math.min(h, x - extent - eps)],
        [Math.max(l, x + extent + eps), h],
      ])
      .filter(good)
  }
  if (!ranges.length) return issue('冷排水室与导轨止挡重叠。')
  const nearest = (goal) =>
    ranges.map(([l, h]) => clamp(goal, l, h)).sort((a, b) => Math.abs(a - goal) - Math.abs(b - goal))[0]
  const slide = Number.isFinite(request) ? request : nearest(0)
  if (Math.abs(nearest(slide) - slide) > eps)
    return { ...issue('当前偏移超出共同可用区间，请调整安装位置。', ranges), suggested: nearest(slide) }
  const side = cross(seat.into, seat.along)
  const at = seat.at.map((v, i) => v + seat.along[i] * slide)
  const screws = []
  for (const [i, [u, v]] of holes.entries()) {
    const choices = fits[i]
      .filter((g) => g.limits[0] <= slide + eps && g.limits[1] + eps >= slide)
      .map((g) => {
        const clearance = Math.min(...edge.map(([a, b, c]) => a * (g.dx + slide) + b * g.dy - c - holeRadius))
        return { ...g, clearance }
      })
    const hit = choices.sort((a, b) => b.clearance - a.clearance)[0]
    if (!hit || hit.clearance < -1e-5) return issue('锁紧位置未通过全部槽孔复验。')
    screws.push({
      id: i + 1,
      owner: hit.owner,
      slot: hit.slot,
      clearance: hit.clearance,
      at: at.map((x, k) => x + seat.along[k] * u + side[k] * v),
    })
  }
  return {
    ok: true,
    at,
    slide,
    ranges,
    screws,
    into: seat.into,
    sheet: c.sheet,
    washer: w,
    depth,
    fastener: head,
    grade: head.grade || 'inferred',
    tipGap: m.depth - depth,
    headGap: c.headroom - head.height - (w?.height || 0),
    clearance: Math.min(...screws.map((s) => s.clearance)),
  }
}
