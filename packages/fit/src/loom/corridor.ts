import type { ContactBox } from './contact.ts'
import { map3 } from '../axes.ts'
import type {
  RoutingWorld,
  Wire,
  WireGate,
  Installation,
  Strand,
  Conductor,
  Bounds,
  Triple,
  InstalledWire,
} from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { rearFeed, rearArrival } from './rear-feed.ts'
import { Field, type TraceOptions } from './lattice.ts'
import { chains, blocks, fixedContacts, scan, obstacles, stats, norm, polylen } from './contact.ts'
import { freeze, bending, bendFloor, curvature, push, resample } from './relax.ts'
import { hits, wires, V, F } from './native.ts'
import { fanWires } from './fanpaths.ts'
import { service } from './clearance.ts'
const add = (a: Triple, b: Triple, c = 1): Triple => [a[0] + b[0] * c, a[1] + b[1] * c, a[2] + b[2] * c]
const diff = (a: Triple, b: Triple): Triple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const mul = (a: Triple, c: number): Triple => [a[0] * c, a[1] * c, a[2] * c]
const mix = (a: Triple, b: Triple, t: number): Triple => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
  a[2] + (b[2] - a[2]) * t,
]
const clip = (n: number, l = 0, h = 1) => Math.min(h, Math.max(l, n))
const unit = (v: Triple) => mul(v, 1 / (Math.hypot(...v) || 1))
const smooth = (t: number) => clip(t) ** 2 * (3 - 2 * clip(t))
const Halton = (n: number, b: number) => {
  let f = 1,
    r = 0
  for (n++; n > 0; n = Math.floor(n / b)) {
    f /= b
    r += f * (n % b)
  }
  return r
}
type Aperture = WireGate & { axis: 0 | 1 | 2 }
type Corridor = { h: Wire; r: number; R: number; world: RoutingWorld; plane: number; f?: Field | null }
type BundleContext = Pick<Corridor, 'h'> & { R?: number } & Pick<ReturnType<typeof movingScan>, 'scan'> & {
    i: number
  }
export interface SolveOptions extends TraceOptions {
  guides?: string[]
  firstSide?: number
  sag?: number
  points?: Triple[]
  count?: number
  pitch?: number
  behindAccess?: boolean
  limit?: number
  seed?: number
  searchLine?: Wire
  searchBounds?: Bounds
  fieldScale?: number
  scoreField?: (field: Field, h: Wire, world: RoutingWorld, n: number) => void
  debug?: (
    points: NonNullable<ReturnType<typeof propose>>,
    test: ReturnType<typeof settle>,
    ctx: Corridor,
  ) => void
}
export type PortalGate = Pick<WireGate, 'id' | 'axis' | 'gate' | 'label' | 'open' | 'guideOnly'> & {
  tieSlot?: WireGate['tieSlot'] | boolean
}
type PortalOpening = PortalGate & { axis: 0 | 1 | 2; id: string; gate: NonNullable<WireGate['gate']> }
export function portals(world: { tray?: { windows?: PortalGate[]; passages?: PortalGate[] } }) {
  const t = world.tray
  return [...(t?.windows || []), ...(t?.passages || [])]
    .filter(
      (q): q is PortalOpening =>
        !!q.id && (q.axis === 0 || q.axis === 1 || q.axis === 2) && !!q.gate && !q.tieSlot && !q.guideOnly,
    )
    .map((q) => ({
      id: q.id,
      label: q.label,
      axis: q.axis,
      at: q.gate.at,
      size: q.gate.size,
      open: !!q.open,
    }))
}
const scaleOf = (h: Wire) => (h.flatFan ? 1.36 : Math.max(0.6, h.radius || 1.65))
const routeRadius = (h: Wire) => (h.flatFan ? 8 : Math.max(6, F.bendLimits(h).radius))
function guidePoint(z: Aperture, p: Triple, q: Triple, r: number, sign: number, f: Field, n: number) {
  const center = z.at,
    size = z.size
  const transverse: [0 | 1 | 2, 0 | 1 | 2] = z.axis === 0 ? [1, 2] : z.axis === 1 ? [0, 2] : [0, 1],
    [u, w] = transverse
  const axis: Triple = [0, 0, 0]
  axis[z.axis] = 1
  const A = transverse.map((k) => Math.max(0, size[k] / 2 - r - 0.5))
  const candidates: { a: Triple; cost: number }[] = []
  for (let i = 0; i < 152; i++) {
    const j = i + 1 + 17 * n
    let x = clip(q[u] - center[u], -A[0]!, A[0]!),
      y = clip(q[w] - center[w], -A[1]!, A[1]!)
    if (i) {
      x = A[0]! * (2 * Halton(j, 2) - 1)
      y = A[1]! * (2 * Halton(j, 3) - 1)
    }
    const a: Triple = [...center]
    a[u] += x
    a[w] += y
    let cost = 0
    for (let k = -11; k <= 9; k += 2.7) {
      let g = f.costAt(add(a, axis, k))
      cost += g === 255 ? 125 : g * 0.09
    }
    const target = norm(a, q)
    cost += norm(a, p) * 0.12 + target + Math.abs(y) * 0.06 + Math.abs(x) * 0.14
    candidates.push({ a, cost })
  }
  const best = candidates.sort((a, b) => a.cost - b.cost)
  const diverse: Triple[] = []
  for (let item of best) {
    if (!diverse.some((a) => norm(a, item.a) < 4.8)) diverse.push(item.a)
    if (diverse.length > n + 2) break
  }
  return diverse[n % diverse.length]
}
function fillet(points: Triple[], width: number, step = 1.65) {
  if (points.length <= 2) return points
  const p = resample(points, step),
    n = p.length,
    r = Math.ceil((width * 2.6) / step)
  const d1 = unit(diff(p[1]!, p[0]!)),
    d2 = unit(diff(p[n - 1]!, p[n - 2]!)),
    out: Triple[] = []
  for (let i = 0; i < n; i++) {
    let sum = 0,
      x = 0,
      y = 0,
      z = 0
    for (let j = -r; j <= r; j++) {
      const w = Math.exp(-0.5 * ((j * step) / width) ** 2),
        k = i + j
      const q = k < 0 ? add(p[0]!, d1, k * step) : k >= n ? add(p[n - 1]!, d2, (k - n + 1) * step) : p[k]!
      x += w * q[0]
      y += w * q[1]
      z += w * q[2]!
      sum += w
    }
    out.push([x / sum, y / sum, z / sum])
  }
  return out
}
function streamline(p: Triple[], field: Field, clear: number, cells?: Uint8Array) {
  // Remove voxel stair steps. Test sweeps against the inflated grid.
  const out = [p[0]!]
  for (let i = 0; i < p.length - 1;) {
    let stop = i + 1
    for (let j = p.length - 1; j > i + 1; j--) {
      const a = p[i]!,
        b = p[j]!,
        d = norm(a, b),
        n = Math.ceil(d / (0.62 * field.step))
      let ok = true
      for (let k = 1; k < n; k++) {
        const v = field.costAt(mix(a, b, k / n), cells)
        if (v >= 255 || (k > 2 && k < n - 2 && v > clear)) {
          ok = false
          break
        }
      }
      if (ok) {
        stop = j
        break
      }
    }
    i = stop
    out.push(p[i]!)
  }
  return out
}
function endpoint(h: Wire, src: boolean, len: number) {
  const p = src ? h.from : h.to,
    axis = src ? h.fromAxis : h.toAxis
  return add(p, axis, len)
}
function propose(ctx: Corridor, gate: Aperture | null | undefined, n: number, opts: SolveOptions = {}) {
  const { f, h, r, R, world, plane } = ctx
  const a = h.from,
    b = h.to
  const v = gate && f && guidePoint(gate, a, b, r, 1, f, n)
  const d1 = h.fromStraight || 3,
    d2 = h.toStraight || 3
  const extra = [1.05, 1.65, 0.67, 1.25, 1.1, 1.85][n % 6]!
  const x = endpoint(h, true, d1 + extra * R),
    y = endpoint(h, false, d2 + (1.1 + 0.36 * Halton(n, 3)) * R)
  const left = endpoint(h, true, d1),
    right = endpoint(h, false, d2)
  const axis = gate?.axis ?? 2
  const sign = v ? Math.sign(x[axis] - v[axis] || v[axis] - y[axis]) || 1 : 1
  const feed = rearFeed(h, world.tray)
  const rear = feed?.candidates.some((w) => w.id === gate?.id)
  const pass = rear ? -1 : (opts.firstSide ?? (n % 3 === 2 ? -sign : sign))
  const dz: Triple = [0, 0, 0]
  dz[axis] = pass
  const march = Math.max(clip(0.76 * R, 4, 10), (gate?.size?.[axis] || 0) * 0.5 + r + 0.4)
  const enter = v ? add(v, dz, march) : null,
    leave = v ? add(v, dz, -march) : null
  const seed = (a: Triple, b: Triple, s: Triple, t: Triple, back: boolean) => {
    if (!f) return
    const settings: TraceOptions = {
      axis1: s,
      axis2: t,
      plate: world.tray?.plane,
      channel: world.tray?.channel,
      strap: back ? 0.55 : 0.22,
      turn: [1.6, 2.7, 1.25, 0.65][n % 4]!,
      bias: n < 2 ? 1.24 : 1.1,
      front: h.family === 'pwm' && h.flatFan ? 0.34 : 0.12,
      ...opts,
    }
    if (v && axis === 2 && Math.abs(v[2] - plane) < 14) {
      // If the two ends are on opposite faces, force the crossing to be the selected one.
      if (back && a[2] < plane + 1 && b[2] < plane + 1) settings.zMax = plane - 0.4
      if (!back && a[2] > plane - 1 && b[2] > plane - 1) settings.zMin = plane + 0.4
    }
    if (back && rear && feed) settings.cells = f.behindDeck(feed, r)
    const run = f.trace(a, b, settings)
    if (!run) return
    return streamline(run, f, n % 3 === 0 ? 17 : n % 3 === 1 ? 24 : 12, settings.cells)
  }
  let guide: Triple[] | undefined
  if (opts.points?.length) guide = [x, ...opts.points, y]
  else if (v && enter && leave && f) {
    let first: Triple[] | undefined
    const targets: { t: Triple; u: Triple; direction: Triple }[] = []
    if (axis === 2 && pass < 0 && opts.guides?.length) {
      for (const tag of opts.guides) {
        const tie = [
          ...(world.tray?.anchors || []),
          ...(world.tray?.passages || []),
          ...(world.tray?.windows || []),
        ].find((q) => q.id === tag)
        if (!tie || (tie.axis !== 0 && tie.axis !== 1 && tie.axis !== 2)) continue
        const k: 0 | 1 | 2 = tie.axis,
          z = tie.gate || tie
        const direction: Triple = [0, 0, 0]
        direction[k] = Math.sign(enter[k] - x[k]) || 1
        const opts: { mid: [number, number, number]; w: number; cost: number }[] = []
        for (let j = 0; j < 60; j++) {
          const mid = map3(z.at, (x, i) =>
            k === i
              ? x
              : x +
                (Halton(j + n * 9, i === 2 ? 5 : i === 1 ? 3 : 2) - 0.5) *
                  Math.max(0, z.size[i] - 2 * r - 1.5),
          )
          const w = Math.max(8, z.size[k] / 2 + 3)
          let cost = norm(mid, x) + norm(mid, enter)
          for (let t = -w; t <= w; t += 2.5) cost += f.costAt(add(mid, direction, t)) * 0.28
          opts.push({ mid, w, cost })
        }
        const pt = opts.sort((a, b) => a.cost - b.cost)[n % 3]!
        targets.push({ t: add(pt.mid, direction, -pt.w), u: add(pt.mid, direction, pt.w), direction })
      }
    }
    if (targets.length) {
      first = []
      let before = x,
        axis = h.fromAxis
      for (const { t, u, direction } of targets) {
        const slice = seed(before, t, axis, mul(direction, -1), true)
        if (!slice) return
        first.push(...slice)
        before = u
        axis = direction
      }
      const remainder = seed(before, enter, axis, dz, true)
      if (!remainder) return
      first.push(...remainder)
    } else first = seed(x, enter, h.fromAxis, dz, pass < 0)
    if (!first) return
    const last = seed(leave, y, mul(dz, -1), h.toAxis, pass > 0)
    if (!last) return
    guide = [...first, v, ...last]
  } else {
    guide = seed(x, y, h.fromAxis, h.toAxis, false)
    if (!guide) return
  }
  const q = [a, left, ...guide, right, b].filter((p, i, u) => !i || norm(p, u[i - 1]!) > 0.02)
  const clean = q.filter(
    (p, j) => j < 3 || j + 3 >= q.length || (norm(q[2]!, p) > 1.8 && norm(q.at(-3)!, p) > 1.8),
  )
  let p = fillet(clean, clip(R * [0.87, 1.15, 0.65, 1.3][n % 4]!, 5.7, 27))
  const N = p.length - 1,
    L = polylen(clean),
    pitch = L / N
  const lA = d1 + Math.max(5, R * 0.4),
    lB = d2 + Math.max(5, R * 0.4)
  // Control points from the two real connector axes. No approximated board corners.
  for (let i = 0; i < p.length; i++) {
    let s = i * pitch,
      t = L - s
    if (s < lA + R * 1.14) p[i]! = mix(endpoint(h, true, s), p[i]!, smooth((s - d1) / (R * 1.35)))
    if (t < lB + R * 1.14) p[i]! = mix(endpoint(h, false, t), p[i]!, smooth((t - d2) / (R * 1.35)))
  }
  if (v) {
    let idx = 0
    for (let j = 1; j < p.length; j++) if (norm(v, p[j]!) < norm(v, p[idx]!)) idx = j
    const move = diff(v, p[idx]!)
    for (let j = 1; j < N; j++) {
      const dist = (j - idx) * pitch
      let w = Math.exp(-0.5 * (dist / (R * 1.7)) ** 2) * smooth((Math.min(j, N - j) * pitch) / (R * 1.8))
      p[j]! = add(p[j]!, move, w)
    }
  }
  // Elastic bow between the last saddle and plug, weighted by free span.
  const last = v ? p.reduce((z, u, i) => (norm(u, v) < norm(p[z]!, v) ? i : z), 0) : 0
  for (const [i, j] of (v
    ? [
        [0, last],
        [last, N],
      ]
    : [[0, N]]) as [number, number][]) {
    const len = (j - i) * pitch,
      dx = p[j]![0] - p[i]![0],
      dy = p[j]![1] - p[i]![1]
    if (len < 40) continue
    const front = p[(i + j) >> 1]![2] > plane
    const sag = clip(len * (front ? 0.076 : 0.039), 1, front ? 15 : 6) * (opts.sag ?? 1)
    for (let m = i + 1; m < j; m++) {
      const t = (m - i) / (j - i),
        z = 16 * t * t * (1 - t) * (1 - t) * smooth((Math.min(m, N - m) * pitch) / Math.max(26, 1.9 * R))
      const v = Math.abs(dy) > Math.abs(dx) * 1.2
      p[m]![1] -= (v ? 0.36 : 0.95) * sag * z
      if (v) p[m]![0] += Math.sign(dx || 1) * sag * z * 0.71
    }
  }
  p = resample(p, 1.52)
  p[0]! = [...h.from]
  p[p.length - 1]! = [...h.to]
  return { p, guide: clean, v }
}
// Millimetre guide samples are a starting condition, never a collision waiver.
export function shape(h: Wire, world: RoutingWorld, points: Triple[], variant = 0) {
  if (!points?.length || points.some((p) => p?.length !== 3 || !p.every(Number.isFinite))) return
  const p = propose(
    {
      h,
      world,
      R: routeRadius(h),
      r: scaleOf(h),
      plane: world.tray?.plane ?? world.bounds?.min[2] ?? -Infinity,
    },
    null,
    variant,
    { points, sag: 0.18 },
  )?.p
  if (!p?.length || p.length > 4500 || p.some((v) => !v.every(Number.isFinite))) return
  return p
}
export function curve(points: Triple[]): import('../types.ts').SampledPath {
  const arc = [0]
  for (let i = 1; i < points.length; i++) arc.push(arc[i - 1]! + norm(points[i]!, points[i - 1]!))
  const length = arc.at(-1)!,
    indices = (t: number): Triple => {
      let a = 0,
        b = points.length - 1,
        s = t * length
      while (a + 1 < b) {
        let m = (a + b) >> 1
        if (arc[m]! > s) b = m
        else a = m
      }
      return [a, b, clip((s - arc[a]!) / (arc[b]! - arc[a]! || 1))]
    }
  const sample = (t: number) => {
    const [a, b, u] = indices(clip(t))
    return new V(...mix(points[a]!, points[b]!, u))
  }
  return {
    length,
    pieces: [{ start: 0, end: length, radius: 1 }],
    getPoint: sample,
    getTangent(t: number) {
      return sample(t + 0.94 / length)
        .sub(sample(t - 0.94 / length))
        .normalize()
    },
    getSpacedPoints(n: number) {
      return Array.from({ length: n + 1 }, (_, k) => sample(k / n))
    },
  }
}
export function movingScan(rec: Installation, i: number, behindAccess = false) {
  // On a second pass allow a span behind the service opening, never through it.
  const boxes = obstacles(rec).concat(service(rec.world, behindAccess))
  let fixed = chains(rec.sol).filter((w) => w.line !== i)
  for (const w of fixed) w.stationary = true
  const stat = blocks(fixed)
  const frame = fixedContacts(boxes, stat)
  return { boxes, fixed, scan: (ws: Strand[], t: number) => scan(ws, boxes, t, frame) }
}
function updateArcs(w: Strand) {
  for (let i = 1; i < w.p.length; i++) w.arc[i]! = w.arc[i - 1]! + norm(w.p[i - 1]!, w.p[i]!)
  w.L = w.arc.at(-1)!
}
function flexPass(w: Strand, dir = 1, soft = 1) {
  // Follow the tangent from a socket outwards. Excess turn is distributed over
  // an elastic neighbourhood, so bending cannot consume a segment to a point.
  const { p, R, fixed } = w
  if (!fixed || R === undefined) throw Error('Uninitialized strand')
  const start = dir > 0 ? fixed.findIndex((x) => !x) - 1 : fixed.findLastIndex((x) => !x) + 1
  const end = dir > 0 ? fixed.findLastIndex((x) => !x) + 1 : fixed.findIndex((x) => !x) - 1
  const free = Math.abs(end - start)
  if (free < 4 || start < 0 || end < 0) return
  const step = clip(w.L / (p.length - 1), 0.6, 2)
  const span = Math.min(free, Math.ceil((R * 1.8) / step))
  for (let r = 0; r < free; r++) {
    const i = start + r * dir
    if (i === 0 || i === p.length - 1) continue
    const a = p[i - dir]!,
      b = p[i]!,
      c = p[i + dir]!
    let m = norm(a, b),
      n = norm(b, c)
    if (m < 0.000001 || n < 0.000001) continue
    const d = mul(diff(b, a), 1 / m),
      v = mul(diff(c, b), 1 / n)
    let cos = clip(d[0] * v[0] + d[1] * v[1] + d[2] * v[2], -1, 1)
    const si = clip((m + n) / (4 * R), 0, 0.91),
      goal = 1 - 2 * si * si
    if (cos >= goal - 0.000001) continue
    const u = mul(
      diff(v, mul(d, cos)),
      2 * si * Math.sqrt(Math.max(0, 1 - si * si) / Math.max(1e-14, 1 - cos * cos)),
    )
    const delta = mul(diff(add(mul(d, goal), u), v), n * soft)
    const rem = Math.min(span, free - r)
    for (let j = 1; j < rem; j++) {
      const q = i + j * dir
      const z = j / rem
      const w0 = (1 - z * z) ** 2
      const amp = Math.min(j, 1.6 + 0.21 * j) * w0
      p[q]![0] += delta[0] * amp
      p[q]![1] += delta[1] * amp
      p[q]![2] += delta[2] * amp
    }
  }
}
function even(w: Strand) {
  if (!w.fixed) throw Error('Uninitialized strand')
  const a = w.fixed.findIndex((x) => !x) - 1,
    b = w.fixed.findLastIndex((x) => !x) + 1
  if (a < 0 || b - a < 3) return
  const p = resample(w.p.slice(a, b + 1), 1, b - a)
  for (let i = a + 1; i < b; i++) if (!w.fixed[i]) w.p[i]! = p[i - a]!
}
export function settle(ctx: BundleContext, tracks: Conductor[], solor = false, limit = 62) {
  const { i, h, scan: check } = ctx
  const ws = chains([{ tracks, line: h }])
  for (const w of ws) {
    w.line = i
    w.id += 10000
    w.R = solor ? 1.036 * (ctx.R ?? routeRadius(h)) : 1.036 * bendFloor(w)
    w.dx = new Float64Array(w.p.length * 3)
    w.mass = new Float64Array(w.p.length)
    freeze(w)
    const d1 = Math.max(1.8, h.fromStraight || 2),
      d2 = Math.max(1.8, h.toStraight || 2)
    const f = w.p[0]!,
      b = w.p.at(-1)!
    if (solor || w.bundle === 1) {
      let fixed = w.fixed!
      fixed[1] = fixed[fixed.length - 2] = 1
      for (let j = 0; j < w.p.length; j++) {
        if (j === 1 || w.arc[j]! <= d1 + 0.05) w.p[j]! = add(f, h.fromAxis, w.arc[j]!)
        if (j === w.p.length - 2 || w.L - w.arc[j]! <= d2 + 0.05) w.p[j]! = add(b, h.toAxis, w.L - w.arc[j]!)
      }
    } else {
      for (const side of [0, 1]) {
        const k = side ? w.p.length - 1 : 0,
          j = side ? k - 1 : k + 1
        w.p[j]! = add(w.p[k]!, side ? h.toAxis : h.fromAxis, norm(w.p[k]!, w.p[j]!))
      }
    }
  }
  let gap = -Infinity,
    ev: number | undefined,
    ratio = 0
  let barrier: undefined | boolean | Strand | ContactBox,
    best = -Infinity,
    since = 0
  for (let k = 0; k <= limit; k++) {
    for (const w of ws) {
      if (k % 2 === 0) even(w)
      updateArcs(w)
      flexPass(w, k % 2 ? -1 : 1, 0.9)
      flexPass(w, k % 2 ? 1 : -1, 0.95)
      bending(w, k === 0 ? 12 : k % 3 === 0 ? 8 : 4)
    }
    const cs = check(ws, 0.06)
    gap = cs.reduce((v, e) => Math.min(v, e.gap), 0)
    if (gap > -0.00003 || k === limit) {
      for (const w of ws) updateArcs(w)
      ratio = Math.min(...ws.map((w) => curvature(w).r / w.R!))
      if (ratio > 0.968 && gap > -0.00003) return { good: true, ratio, gap, cs, k }
    }
    if (k > 8 && gap < -0.5 && k % 8 === 0 && ev && Math.abs(gap - ev) < 0.001) break
    if (k % 8 === 0) {
      ev = gap
      // If a rigid obstacle keeps blocking the same end despite three
      // rounds of relaxation, spend the remaining effort on a different
      // corridor. Never accept this candidate or abbreviate final checks.
      if (!solor && ws.length > 1 && gap < -0.15) {
        const hit = cs.find((c) => c.gap === gap)
        const atEnd = hit && Math.min(hit.a.arc[hit.i]!, hit.a.L - hit.a.arc[hit.i + 1]!) < 54
        const solid = atEnd && (hit.box || (hit.b?.stationary && hit.b))
        if (!solid || barrier !== solid || gap > best + 0.01) {
          since = k
          best = gap
          barrier = solid
        } else if (k - since >= 24) break
      } else barrier = undefined
    }
    if (k < limit) push(ws, cs, 0.06, k < 16 ? 1.62 : 0.9, k < 16 ? 1.22 : 1.34)
  }
  const cs = check(ws, 0.001)
  return { good: false, gap, ratio, reason: stats(cs, -0.0001).events }
}
export function solveOne(d: Installation, i: number, gid = '', options: SolveOptions = {}) {
  const sol = d.sol[i]
  if (!sol || !d.world.bounds) return { error: 'Missing wire or chassis bounds' }
  const h = options.searchLine || sol.line,
    world = d.world,
    plane = world.tray?.plane ?? world.bounds?.min[2] ?? -Infinity
  const gate = gid ? portals(world).find((g) => g.id === gid) : null
  const r = scaleOf(h),
    R = routeRadius(h)
  if (gid && !gate) return { error: '未识别的穿线孔' }
  if (
    gate &&
    gate.size.some(
      (n, k) => k !== gate.axis && n < 2 * ((h.cores ?? 0) > 4 ? (h.strandDiameter ?? 2 * r) / 2 : r) - 0.01,
    )
  )
    return { error: '孔口窄于线材净径' }
  const fixed = movingScan(d, i, options.behindAccess)
  const log: (string | [string, number, number, ReturnType<typeof stats>['events'] | undefined])[] = []
  const attempt = options.count || 6
  let ctx: (Corridor & BundleContext) | undefined
  const old = sol
  for (let n = 0; n < attempt; n++) {
    if (!ctx || n % 3 === 0) {
      const k = Math.floor(n / 3)
      // A full waypoint sequence does not run the voxel search. Collision
      // scans and bend verification still use every installed solid and wire.
      const f =
        options.points?.length && !gate && !options.scoreField
          ? null
          : new Field(
              fixed.boxes.filter((x) => x.own !== i),
              fixed.fixed,
              options.searchBounds || d.world.bounds,
              r * (options.fieldScale ?? 1),
              options.pitch ?? [3.5, 2.8, 2.1, 3.05][k % 4],
            )
      ctx = { f, h, r, R, world, plane, ...fixed, i }
      if (f) options.scoreField?.(f, h, world, n)
    }
    const gen = propose(ctx, gate, n + (options.seed ?? 0), options)
    if (!gen) {
      log.push('封闭区或无通道')
      continue
    }
    const p = gen.p
    const test = settle(ctx, [{ p, r }], true, options.limit ?? 68)
    if (options.debug) options.debug(gen, test, ctx)
    if (!test.good && !h.flatFan && !((h.cores ?? 0) > 4)) {
      log.push(['包络', test.gap, test.ratio, test.reason])
      continue
    }
    let tracks:
      | Conductor[]
      | {
          p: [number, number, number][]
          r: number
          lead: [number, number, number] | undefined
          tail: [number, number, number] | undefined
        }[]
      | { p: Triple[]; r: number }[]
    if (h.flatFan) tracks = fanWires(curve(p), h)
    else if ((h.cores ?? 0) > 4) tracks = wires(curve(p), h)
    else tracks = [{ p, r }]
    if (tracks.length > 1) {
      const actual = settle(ctx, tracks, false, options.limit ?? 72)
      if (!actual.good) {
        log.push(['逐芯', actual.gap, actual.ratio, actual.reason])
        continue
      }
    }
    if (!rearArrival(rearFeed(h, world.tray), tracks)) {
      log.push('未从电源仓沿背面到达主板穿线孔')
      continue
    }
    const through = hits(tracks, world.tray)
    if (gate && !through.some((t) => t.id === gid)) {
      log.push('未整束通过目标孔')
      continue
    }
    const span = polylen(p)
    const s: InstalledWire = {
      ...old,
      line: h,
      source: '自由布线',
      center: p,
      tracks,
      pieces: [
        {
          start: 0,
          end: span,
          at: { x: h.from[0], y: h.from[1], z: h.from[2] },
          dir: { x: h.fromAxis[0], y: h.fromAxis[1], z: h.fromAxis[2] },
          radius: 0,
        },
      ],
      report: { ok: true, through, longest: Math.max(...tracks.map((t) => polylen(t.p))), slack: null },
      matched: [],
      guide: gen.guide,
    }
    d.sol[i] = s
    return { success: true, solution: s, n, log }
  }
  return { error: '无法同时满足过孔、接头弯曲和间隙', log }
}
