import { map3 } from './axes.ts'
import type { WireGate } from './routes.ts'
import type { Bounds, Plug, Wire, RoutedWire, Triple, SampledPath, RoutingWorld } from './types.ts'
// Millimetres in the assembled case, as in routingSpace. Anchors identify
// hardware on which ties are allowed. Only solid members can support a tie.
import { Vector3 } from 'three'

export type RetainerLine = Pick<
  Partial<Wire>,
  | 'kind'
  | 'id'
  | 'radius'
  | 'plugs'
  | 'commonPlug'
  | 'fromStraight'
  | 'toStraight'
  | 'cores'
  | 'module'
  | 'family'
  | 'bundle'
>
export interface TieRoute {
  path?: (Partial<SampledPath> & Pick<SampledPath, 'getPoint'>) | null
  report?: Pick<RoutedWire['report'], 'ok' | 'joint'>
}
type Piece =
  Plug | NonNullable<TieRoute['path']> | Pick<SampledPath['pieces'][number], 'start' | 'end' | 'radius'>
interface Run {
  i: number
  h: RetainerLine
  piece: Piece
  d: 0 | 1
  lo: number
  hi: number
  radius: number
  at: (v: number) => Triple
}
export interface Tube {
  a: Triple
  b: Triple
  i: number
  r: number
  piece: Piece
}
export interface Disk extends Run {
  p: Triple
  primary?: boolean
}
type Plane = { x: number; z: number; h: number }
type Rib = Bounds & { owner?: string }
export interface Retainer {
  id: string
  owner?: string
  anchor?: string
  style?: string
  label: string
  channel?: string
  at: Triple
  axis: Triple
  lines: number[]
  names: string[]
  width: number
  thickness: number
  length: number
  inner: Triple[]
  outer: Triple[]
  lock: ReturnType<typeof profile>['lock']
  bounds: Bounds
}
const vec = (a: Triple | Vector3) => (a instanceof Vector3 ? a.toArray() : a)
const valid = (a?: number[]) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const axis = (i: number) => map3([0, 1, 2], (d) => +(i === d))
const clamp = (a: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, a))
const mid = (a: number, b: number) => (a + b) / 2
const center = (b: Bounds, k: number) => mid(b.min[k]!, b.max[k]!)
const extent = (b: Bounds, k: number) => b.max[k]! - b.min[k]!
const sizeBox = (at: Triple, size: Triple) => ({
  min: map3(at, (v, i) => v - size[i]! / 2),
  max: map3(at, (v, i) => v + size[i]! / 2),
})
const encloses = (a: Bounds, b: Bounds, d: number) =>
  a.min.every((v, i) => v + d <= b.min[i]! && a.max[i]! - d >= b.max[i]!)
const overlaps = (a: Bounds, b: Bounds, d = 0) =>
  a.min.every((v, i) => v <= b.max[i]! + d && a.max[i]! >= b.min[i]! - d)
function box(b?: (Rib & { bounds?: Rib }) | null): Rib | undefined {
  if (!b) return
  const raw = b?.bounds || b
  const min = vec(raw?.min),
    max = vec(raw?.max)
  if (!valid(min) || !valid(max) || min.some((v, i) => v > max[i]!)) return
  return { min, max, owner: b.owner || raw.owner }
}
const samples = 64
const normals = Array.from({ length: samples }, (_, i): [number, number] => {
  const t = (2 * Math.PI * i) / samples
  return [Math.cos(t), Math.sin(t)]
})
const clearance = 0.075
const skin = 0.54
const web = 3.0

// Independently enclose installed plug bodies, including their strain relief.
// Their owner may differ from that of the component on which they are seated.
function plugBox(plug: Plug) {
  const { at, axis, up, size, depth } = plug
  if (!valid(at) || !valid(axis) || !(size?.[0] > 0 && size[1] > 0) || !(depth > 0)) return
  const z = new Vector3(...axis).normalize()
  const y = new Vector3(...(valid(up) ? up : Math.abs(z.y) < 0.95 ? [0, 1, 0] : [0, 0, 1]))
  const x = y.cross(z).normalize()
  const b = z.clone().cross(x)
  const d = depth * 1.12
  return sizeBox(
    map3(at, (v, i) => v + (d * z.getComponent(i)) / 2),
    map3(
      at,
      (_, i) =>
        Math.abs(x.getComponent(i)) * (size[0] + 1.6) +
        Math.abs(b.getComponent(i)) * (size[1] + 2.4) +
        Math.abs(z.getComponent(i)) * d,
    ),
  )
}

function paths(lines: RetainerLine[], solved: TieRoute[], boxes: Bounds[], minCos = 0.995) {
  const runs: Run[] = [],
    tubes: Tube[] = []
  for (const [i, h] of lines.entries()) {
    const fit = solved[i],
      path = fit?.path
    const r = h?.radius ?? NaN,
      length = path?.length ?? path?.getLength?.() ?? NaN
    if (!path || fit.report?.ok === false) continue
    if (
      !Number.isFinite(r) ||
      !(r > 0) ||
      !Number.isFinite(length) ||
      !(length > 0) ||
      typeof path.getPoint !== 'function'
    )
      return { runs: [], tubes: [] }
    for (const p of [...(h.plugs || []), h.commonPlug]) {
      const b = p && plugBox(p)
      if (b) boxes.push(b)
      const elbow = p?.elbow
      if (elbow && p) {
        const foot = plugBox({ ...p, depth: elbow.top ?? elbow.rise + elbow.size[1] / 2 })
        const lateral = plugBox({
          ...elbow,
          axis: map3(elbow.axis, (x) => -x),
          depth: elbow.reach,
        })
        if (foot && lateral) boxes.push(foot, lateral)
      }
    }
    const sample = (s: number) => vec(path.getPoint(s / length))
    // A bundle opens out to the width of the plug rows. Protect that sweep
    // from ties on *other* leads too. Use the largest supported transition
    // lengths, independently of pin count, with a one-step arc-length bound.
    const head = Math.max(h.fromStraight || 0, h.cores ? Math.min(0.29 * length, 25) : 0)
    const tail = Math.max(h.toStraight || 0, h.cores ? Math.min(0.29 * length, 23) : 0)
    function flare(plug: Plug | undefined, end: boolean, span: number) {
      if (!h.cores || !plug || !plugBox(plug)) return
      const range = Math.min(0.29 * length, end ? 23 : 25, span),
        steps = Math.ceil(range / 2)
      const dx = Math.max(1.3 * r, Math.hypot(plug.size[0], plug.size[1]) / 2 + 0.2)
      const point = (j: number) => sample(end ? length - (range * j) / steps : (range * j) / steps)
      for (let j = 0; j < steps; j++) {
        const t = j / steps
        const bound = dx + (1.3 * r - dx) * t * t * (3 - 2 * t)
        tubes.push({ a: point(j), b: point(j + 1), r: bound + range / (2 * steps), i, piece: plug })
      }
    }
    flare(h.plugs?.[0], false, head)
    flare(h.commonPlug || h.plugs?.[1], true, tail)
    // A straight section has an exact constant tangent. Arcs block a proposed
    // band but cannot support one. The sagitta closes gaps between capsules.
    const pieces: Pick<SampledPath['pieces'][number], 'start' | 'end' | 'radius'>[] =
      path.pieces || (path.isLineCurve3 ? [{ start: 0, end: length }] : [])
    // Unknown curve types cannot safely host a band. If arc-length samples
    // are available, retain the entire curve as an obstacle.
    if (!pieces.length) {
      if (!path.getPointAt) return { runs: [], tubes: [] }
      const steps = Math.min(2048, Math.ceil(length / 2))
      let a = vec(path.getPointAt(0))
      for (let j = 1; j <= steps; j++) {
        const b = vec(path.getPointAt(j / steps))
        tubes.push({ a, b, r: r + length / (2 * steps), i, piece: path })
        a = b
      }
      continue
    }
    for (const piece of pieces) {
      const { start, end, radius } = piece,
        l = end - start
      if (!(l > 0)) continue
      const n = radius ? Math.ceil(l / Math.min(10, Math.sqrt(0.32 * radius))) : 1
      const cap = r + (radius ? radius * (1 - Math.cos(l / (2 * n * radius))) : 0)
      let a = sample(start)
      for (let j = 1; j <= n; j++) {
        const b = sample(start + (l * j) / n)
        tubes.push({ a, b, r: cap, i, piece })
        a = b
      }
      if (radius || h.kind !== 'wire' || l < web) continue
      const p = sample(start),
        q = sample(end)
      const d = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]) ? 0 : 1
      const cos = Math.abs(q[d] - p[d]) / l
      if (cos < minCos) continue
      // Never gather the individual conductors where they open into plug rows.
      const s = Math.max(start + r + web / 2 + 0.2, head + web / 2)
      const t = Math.min(end - r - web / 2 - 0.2, length - tail - web / 2)
      if (s >= t) continue
      const lo = sample(s)[d],
        hi = sample(t)[d]
      runs.push({
        i,
        h,
        piece,
        d,
        lo: Math.min(lo, hi),
        hi: Math.max(lo, hi),
        radius: r / cos + (web * 0.5 * Math.sqrt(Math.max(0, 1 - cos * cos))) / cos,
        at: (v: number) => map3(p, (x, k) => x + ((q[k]! - x) * (v - p[d])) / (q[d] - p[d])),
      })
    }
  }
  return { runs, tubes }
}

// Each plane is tangent to the convex hull of the cable disks and a rounded
// enclosing rectangle around the rib. Intersect adjacent supports, rather
// than joining points on circles with chords that would cut into insulation.
function ring(planes: Plane[], offset: number, at: Triple, u: 0 | 1) {
  return planes.map((a, i) => {
    const b = planes[(i + 1) % planes.length]!,
      det = a.x * b.z - b.x * a.z
    const p: Triple = [...at]
    p[u] += ((a.h + offset) * b.z - (b.h + offset) * a.z) / det
    p[2] += ((b.h + offset) * a.x - (a.h + offset) * b.x) / det
    return p
  })
}
function profile(rib: Bounds | null, at: Triple, d: 0 | 1, width: number, disks: Disk[], style?: string) {
  const u = d === 0 ? 1 : 0,
    half = rib ? extent(rib, 2) * 0.5 : 0
  // The keep-out describes the *minimum* web between punched slots. Their
  // semicircular ends extend into both passages away from the centreline.
  const R = rib ? extent(rib, d) * 0.5 : 0
  const edge = R - Math.sqrt(Math.max(0, R * R - (width / 2) ** 2))
  const foot = rib ? extent(rib, u) * 0.5 + edge + 0.09 : 0
  const round = Math.min(0.58, half)
  // A pierced sheet bridge has room for one thin web beneath it. Keep the
  // clasp on the accessible cable side. A short flat land supports its sole
  // on the outer tangent of the bundle, even for a single round lead.
  const outside = !rib || style === 'bridge'
  const sign = !rib ? -1 : (outside ? 1 : -1) * Math.sign(disks[0]!.p[2]! - at[2])
  const base: Triple = [...at],
    size: Triple = [0, 0, 1.86]
  size[d] = width + 1.04
  size[u] = outside ? Math.min(6, width + 1.4) : Math.min(7.2, foot * 2 - 0.08)
  let stand = half + 0.025
  if (outside) {
    let tip = -Infinity
    for (const c of disks) {
      const far = sign * (c.p[2] - at[2]) + c.radius + clearance
      if (far > tip) {
        tip = far
        base[u] = c.p[u]
      }
    }
    stand = tip
  }
  const planes = normals.map(([x, z]: [number, number]) => {
    let back = rib ? Math.abs(x) * foot + Math.abs(z) * (half - round) + round + 0.025 : -Infinity
    if (outside) {
      const seat = x * (base[u] - at[u]) + Math.abs(x) * (size[u] / 2 - 0.16) + sign * z * stand
      back = Math.max(back, seat)
    }
    const h = disks.reduce(
      (support, c) => Math.max(support, x * (c.p[u] - at[u]) + z * (c.p[2] - at[2]) + c.radius + clearance),
      back,
    )
    return { x, z, h }
  })
  const inner = ring(planes, 0, at, u),
    outer = ring(planes, skin, at, u)
  base[2] += sign * (stand + skin + size[2] / 2)
  const lock = { at: base, size, sign, ...sizeBox(base, size) }
  const body: Bounds = { min: [...at], max: [...at] }
  body.min[d] -= width / 2
  body.max[d] += width / 2
  let length = 0
  for (let i = 0; i < outer.length; i++) {
    const p = outer[i]!,
      q = outer[(i + 1) % outer.length]!,
      a = inner[i]!,
      b = inner[(i + 1) % inner.length]!
    for (const j of [u, 2] as const) {
      body.min[j]! = Math.min(body.min[j]!, p[j])
      body.max[j]! = Math.max(body.max[j]!, p[j])
    }
    length += Math.hypot(p[u] - q[u] + a[u] - b[u], p[2] - q[2] + a[2] - b[2]) / 2
  }
  const bounds = {
    min: map3(body.min, (v, i) => Math.min(v, lock.min[i]!)),
    max: map3(body.max, (v, i) => Math.max(v, lock.max[i]!)),
  }
  return { planes, inner, outer, body, bounds, lock, length }
}

// SAT for an extruded convex annulus against each rigid box. The owner's
// *other* members stay in the test, including the two lips around a slot.
function blockedByBox(
  shape: ReturnType<typeof profile>,
  at: Triple,
  u: 0 | 1,
  obstacle: Bounds,
  support: boolean,
) {
  if (!overlaps(shape.bounds, obstacle, clearance)) return false
  if (overlaps(shape.lock, obstacle, clearance)) return true
  if (!overlaps(shape.body, obstacle, clearance)) return false
  const dx = center(obstacle, u) - at[u],
    dz = center(obstacle, 2) - at[2]
  const w = extent(obstacle, u) / 2,
    h = extent(obstacle, 2) / 2
  const gap = support ? 0.015 : clearance
  let inside = true
  for (const n of shape.planes) {
    const c = dx * n.x + dz * n.z,
      span = Math.abs(n.x) * w + Math.abs(n.z) * h
    if (c - span > n.h + skin + gap) return false
    if (c + span > n.h - gap) inside = false
  }
  // The selected physical rib alone is allowed inside the tie.
  return !support || !inside
}

function clip(tube: Tube, bounds: Bounds, at: Triple, u: 0 | 1, planes?: Plane[]) {
  const { a, b } = tube,
    r = tube.r + clearance
  let low = 0,
    high = 1
  for (const k of [0, 1, 2] as const) {
    const v = b[k] - a[k],
      lo = bounds.min[k] - r - a[k],
      hi = bounds.max[k] + r - a[k]
    if (!v) {
      if (lo > 0 || hi < 0) return false
      continue
    }
    low = Math.max(low, (v > 0 ? lo : hi) / v)
    high = Math.min(high, (v > 0 ? hi : lo) / v)
    if (high < low) return false
  }
  if (planes)
    for (const n of planes) {
      const h = n.h + skin + r - (a[u] - at[u]) * n.x - (a[2] - at[2]) * n.z
      const v = (b[u] - a[u]) * n.x + (b[2] - a[2]) * n.z
      if (!v) {
        if (h < 0) return false
        continue
      }
      if (v > 0) high = Math.min(high, h / v)
      else low = Math.max(low, h / v)
      if (high < low) return false
    }
  return true
}

// Long structural rails can be wrapped at an opening between two cross ribs.
// Test actual free spans at both edges of the web. For short ribs use the
// middle, where clearance through both rounded slots is greatest.
function stations(rib: Rib, d: 0 | 1, anchor: WireGate, runs: Run[], boxes: Rib[], width: number) {
  const u = d === 0 ? 1 : 0,
    midpoint = center(rib, d)
  if (extent(rib, d) <= width * 3) return new Set([midpoint])
  const lo = rib.min[d] + width * 0.5 + 0.3,
    hi = rib.max[d] - width * 0.5 - 0.3
  const positions = new Set([midpoint, clamp(anchor.at[d], lo, hi)])
  for (const run of runs) {
    const a = Math.max(lo, run.lo),
      b = Math.min(hi, run.hi)
    if (a < b) positions.add(mid(a, b))
  }
  const intervals = boxes
    .filter(
      (b) =>
        b !== rib &&
        b.owner === rib.owner &&
        b.min[2] <= rib.max[2] &&
        b.max[2] >= rib.min[2] &&
        b.min[u] <= rib.max[u] + width &&
        b.max[u] >= rib.min[u] - width &&
        b.min[d] < hi &&
        b.max[d] > lo,
    )
    .sort((a, b) => a.min[d] - b.min[d])
  let x = lo
  for (const b of intervals) {
    if (x + width + 0.3 < b.min[d]) positions.add(mid(x, b.min[d]))
    x = Math.max(x, b.max[d])
  }
  if (x + width + 0.3 < hi) positions.add(mid(x, hi))
  return positions
}

const sameGroup = (a: Disk, b: Disk) =>
  Boolean((a.h.bundle && a.h.bundle === b.h.bundle) || (a.h.family && a.h.family === b.h.family))
function groups(local: Disk[], u: 0 | 1) {
  const choices = new Map<string, Disk[]>()
  // Parallel runs over the same supporting member may share one loop.
  // Independent leads are eligible if their envelopes are close together.
  for (const first of local) {
    const members = [first]
    const record = () =>
      choices.set(
        members
          .map((m) => m.i)
          .sort((a, b) => a - b)
          .join(','),
        members.slice(),
      )
    record()
    for (const c of local) {
      if (members.some((m) => m.i === c.i)) continue
      if (
        !members.some(
          (m) =>
            Math.hypot(c.p[u] - m.p[u], c.p[2] - m.p[2]) - m.radius - c.radius <=
            (sameGroup(m, c) ? 1.25 : 0.65) * Math.max(c.radius, m.radius) + 0.65,
        )
      )
        continue
      members.push(c)
      record()
    }
  }
  return [...choices.values()].sort((a, b) => b.length - a.length)
}

// The two sides of a loop can cross a support plane at different positions.
// Require one whole leg, including both skins and the finite web width, to
// pass through the declared opening. The adjacent rib and other leg remain
// subject to the ordinary full-volume test against every installed wall.
function threadsSlot(
  shape: ReturnType<typeof profile>,
  anchor: WireGate,
  rib: Rib,
  at: Triple,
  d: 0 | 1,
  width: number,
) {
  const slot = anchor.tieSlot
  if (!slot) return anchor.style !== 'bridge' && anchor.style !== 'rail'
  const { axis: across, maxWidth, maxThickness } = slot
  if (
    ![0, 1, 2].includes(across) ||
    across === d ||
    !valid(slot.at) ||
    !valid(slot.size) ||
    slot.size.some((n) => n <= 0) ||
    !(maxWidth >= width) ||
    !(maxThickness >= skin) ||
    Math.abs(at[d]! - slot.at[d]!) + width / 2 > slot.size[d]! / 2
  )
    return false
  const along = 3 - across - d
  const left = slot.at[along]! - slot.size[along]! / 2
  const right = slot.at[along]! + slot.size[along]! / 2
  // Restrict the test to the solid thickness. The free throat may extend
  // beyond the sheet on both faces to help a route turn through the opening.
  const low = Math.max(rib.min[across]!, slot.at[across]! - slot.size[across]! / 2)
  const high = Math.min(rib.max[across]!, slot.at[across]! + slot.size[across]! / 2)
  if (low > high || slot.at[across]! < low || slot.at[across]! > high) return false
  const inside = (ring: Triple[], value: number, side: number) => {
    let crossing = -Infinity
    for (let i = 0; i < ring.length; i++) {
      const a = ring[i]!,
        b = ring[(i + 1) % ring.length]!
      if (a[across]! === b[across]! || (a[across]! - value) * (b[across]! - value) > 0) continue
      const t = (value - a[across]!) / (b[across]! - a[across]!)
      crossing = Math.max(crossing, side * (a[along]! + t * (b[along]! - a[along]!)))
    }
    const point = side * crossing
    return point >= left && point <= right
  }
  return [-1, 1].some((side) =>
    [low, slot.at[across]!, high].every((v) => inside(shape.inner, v, side) && inside(shape.outer, v, side)),
  )
}

export function pickRetainers(lines: RetainerLine[], solved: TieRoute[], scene: RoutingWorld) {
  const bands: Retainer[] = [],
    byLine = lines.map((): Retainer[] => []),
    result = { bands, byLine }
  const anchors = scene?.tray?.anchors?.filter(
    (a) =>
      a?.owner &&
      a.style !== 'strap' &&
      (!a.role || a.role === 'anchor') &&
      valid(a.at) &&
      valid(a.size) &&
      a.size.every((n) => n > 0),
  )
  const limits = box(scene?.bounds)
  if (!anchors?.length || !limits || !solved?.length) return result
  const boxes = (scene.obstacles || []).map(box).filter((b) => b != null)
  const { runs, tubes } = paths(lines, solved, boxes)
  const variants: { band: Retainer; coverage: number; cost: number }[] = []
  for (const rib of boxes) {
    if (!rib.owner || extent(rib, 2) < 0.2) continue
    const allowed = anchors.filter(
      (a) => a.owner === rib.owner && (!a.thickness || Math.abs(extent(rib, 2) - a.thickness) < 0.1),
    )
    if (!allowed.length) continue
    for (const d of [0, 1] as const) {
      const u = d === 0 ? 1 : 0
      const width = Math.min(web, extent(rib, d) - 0.7)
      if (width < 2 || extent(rib, u) < 2.1 || extent(rib, u) > width * 5 || extent(rib, 2) > width * 3)
        continue
      const adjacent = runs.filter((r) => r.d === d && r.lo < rib.max[d] && r.hi > rib.min[d])
      if (!adjacent.length) continue
      const nearest = (a: WireGate) =>
        Math.hypot(...a.at.map((v, j) => Math.max(0, Math.abs(v - center(rib, j)) - extent(rib, j) / 2)))
      const eligible = allowed
        .filter(
          (a) =>
            (a.axis == null || a.axis === d) &&
            (!a.tieSlot ||
              (valid(a.tieSlot.at) &&
                valid(a.tieSlot.size) &&
                Math.abs(a.tieSlot.at[d] - center(rib, d)) <= (a.tieSlot.size[d] + extent(rib, d)) / 2)),
        )
        .sort((a, b) => nearest(a) - nearest(b))
      if (!eligible.length) continue
      const positions = stations(rib, d, eligible[0]!, adjacent, boxes, width)
      for (const a of eligible) {
        const v = a.tieSlot?.at[d]
        if (v != null && v >= rib.min[d] + width / 2 && v <= rib.max[d] - width / 2) positions.add(v)
      }
      for (const v of positions) {
        const at: Triple = [center(rib, 0), center(rib, 1), center(rib, 2)]
        at[d]! = v
        const anchor = eligible.reduce((a, b) =>
          Math.hypot(...a.at.map((x, k) => x - at[k]!)) <= Math.hypot(...b.at.map((x, k) => x - at[k]!))
            ? a
            : b,
        )
        const disks: Disk[] = []
        for (const run of adjacent) {
          if (v < run.lo || v > run.hi) continue
          const p = run.at(v)
          const reach = Math.abs(p[2] - at[2]) - extent(rib, 2) / 2 - run.radius
          if (reach < clearance || reach > Math.min(34, anchor.size[2] + run.radius)) continue
          // A punched bridge can capture the neighbour of the lead over
          // its centre, provided the whole loop still threads the eye.
          const offset = Math.abs(p[u] - at[u])
          const primary = offset <= extent(rib, u) * 0.5 + run.radius + 1.7
          if (!primary && (!anchor.tieSlot || offset > anchor.size[u] * 0.5 + run.radius)) continue
          disks.push({ ...run, p, primary })
        }
        for (const group of groups(disks, u)) {
          if (!group.some((c) => c.primary)) continue
          if (group.some((c) => (c.p[2] - at[2]) * (group[0]!.p[2]! - at[2]) < 0)) continue
          const shape = profile(rib, at, d, width, group, anchor.style)
          if (!threadsSlot(shape, anchor, rib, at, d, width)) continue
          if (!encloses(limits, shape.bounds, clearance)) continue
          if (boxes.some((b) => blockedByBox(shape, at, u, b, b === rib))) continue
          const members = new Map(group.map((g) => [g.i, g.piece]))
          if (
            tubes.some(
              (t) =>
                clip(t, shape.lock, at, u) ||
                (members.get(t.i) !== t.piece && clip(t, shape.body, at, u, shape.planes)),
            )
          )
            continue
          const coverage = group.filter((r) => group.some((q) => r.i !== q.i && sameGroup(q, r))).length
          const cost =
            shape.length +
            group.reduce((a, c) => a + Math.abs(c.p[u] - at[u]), 0) +
            0.015 * Math.hypot(...anchor.at.map((x, k) => x - at[k]!))
          const indices = [...members.keys()].sort((a, b) => a - b)
          const band = {
            id: String(anchor.id || rib.owner) + '-' + d + '-' + map3(at, (n) => n.toFixed(2)).join('_'),
            owner: rib.owner,
            anchor: anchor.id,
            style: anchor.style,
            label: anchor.label || rib.owner,
            at,
            axis: axis(d),
            lines: indices,
            names: indices.map((i) => lines[i]!.id ?? String(i)),
            width,
            thickness: skin,
            length: shape.length,
            inner: shape.inner,
            outer: shape.outer,
            lock: shape.lock,
            bounds: shape.bounds,
          }
          variants.push({ band, coverage, cost })
        }
      }
    }
  }
  variants.sort(
    (a, b) => b.band.lines.length - a.band.lines.length || b.coverage - a.coverage || a.cost - b.cost,
  )
  for (const { band } of variants) {
    if (bands.some((other) => overlaps(band.bounds, other.bounds, 0.65))) continue
    if (
      band.lines.some((i) =>
        byLine[i]!.some(
          (other) =>
            Math.hypot(...band.at.map((x, j) => x - other.at[j]!)) < Math.max(40, lines[i]!.radius! * 12),
        ),
      )
    )
      continue
    bands.push(band)
    for (const i of band.lines) byLine[i]!.push(band)
  }
  return result
}

export {
  profile,
  encloses,
  overlaps,
  blockedByBox,
  clip,
  paths,
  box,
  sizeBox,
  skin,
  web,
  clearance,
  axis,
  groups,
  threadsSlot,
}
