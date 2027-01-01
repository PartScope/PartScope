import { map3, axes } from '../axes.ts'
import type {
  InstalledWire,
  Strand,
  Bounds,
  Barrier,
  Triple,
  RouteReport,
  Plug,
  Junction,
  RoutingWorld,
  Wire,
} from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { nearby } from '../bounds-tree.ts'
import { Vector3 } from 'three'
// All dimensions in mm. Endpoints are the cable exits, not the mating faces.
export type ContactBox = Bounds & {
  port?: string
  label?: string
  id?: number
  bundle?: string
  shared?: string | boolean
  inline?: boolean
  own?: number
  exit?: boolean
  obb?: Bounds & { center: Triple; v: Triple[] }
}
type Block = Bounds & { w: Strand; s: number; e: number; seg: Bounds[] }
type Collision = { a: Strand; i: number; gap: number; t: number; d: number; n: Triple }
export type Contact = Collision &
  ({ box: ContactBox; b?: never; j?: never; q?: never } | { box?: never; b: Strand; j: number; q: number })
interface ScanOptions {
  nearbyBoxes?: (a: Bounds, pad: number) => ContactBox[]
  nearbyWires?: (a: Bounds, pad: number) => Block[]
  stationary?: Block[]
  cross?: boolean
  disjoint?: boolean
}
const clip = (x: number) => Math.max(0, Math.min(1, x))
// Coordinates are millimetres within the bounded assembly.
export function norm(a: Triple, b: Triple) {
  const x = a[0] - b[0],
    y = a[1] - b[1],
    z = a[2] - b[2]
  return Math.sqrt(x * x + y * y + z * z)
}
export function meet(a: Triple, b: Triple, c: Triple, d: Triple, lim = Infinity) {
  const ux = b[0] - a[0],
    uy = b[1] - a[1],
    uz = b[2] - a[2],
    vx = d[0] - c[0],
    vy = d[1] - c[1],
    vz = d[2] - c[2],
    wx = a[0] - c[0],
    wy = a[1] - c[1],
    wz = a[2] - c[2]
  const uu = ux * ux + uy * uy + uz * uz,
    vv = vx * vx + vy * vy + vz * vz,
    uv = ux * vx + uy * vy + uz * vz,
    uw = ux * wx + uy * wy + uz * wz,
    vw = vx * wx + vy * wy + vz * wz
  const det = uu * vv - uv * uv
  let t = det > 1e-12 * uu * vv ? clip((uv * vw - vv * uw) / det) : 0
  let q = vv > 0 ? (uv * t + vw) / vv : 0
  if (q < 0 || !vv) {
    q = 0
    t = uu ? clip(-uw / uu) : 0
  } else if (q > 1) {
    q = 1
    t = uu ? clip((uv - uw) / uu) : 0
  }
  let x = wx + ux * t - vx * q,
    y = wy + uy * t - vy * q,
    z = wz + uz * t - vz * q,
    l = x * x + y * y + z * z
  if (l >= lim * lim) return
  l = Math.sqrt(l)
  if (l < 1e-8) {
    x = uy * vz - uz * vy
    y = uz * vx - ux * vz
    z = ux * vy - uy * vx
    if (Math.hypot(x, y, z) < 1e-9) {
      x = -uy
      y = ux
      z = 0
      if (Math.hypot(x, y) < 1e-8) x = 1
    }
  }
  const den = l < 1e-8 ? Math.hypot(x, y, z) : l
  return { t, q, d: l, n: [x / den, y / den, z / den] satisfies Triple }
}
export function wall(a: Triple, b: Triple, box: Bounds): { t: number; d: number; n: Triple } {
  const l = box.min,
    h = box.max
  const u: Triple = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
  const cuts = [0, 1]
  for (const k of axes)
    if (u[k]) {
      let t = (l[k] - a[k]) / u[k]
      if (t > 0 && t < 1) cuts.push(t)
      t = (h[k] - a[k]) / u[k]
      if (t > 0 && t < 1) cuts.push(t)
    }
  cuts.sort((x, y) => x - y)
  let d = 1e15,
    t = 0,
    x = 0,
    y = 0,
    z = 0
  for (let i = 1; i < cuts.length; i++) {
    let st = cuts[i - 1]!,
      en = cuts[i]!,
      c = (st + en) / 2,
      g = 0,
      kp = 0
    for (const k of axes) {
      const s = a[k] + c * u[k]
      if (s >= l[k] && s <= h[k]) continue
      g += u[k] * (a[k] - (s < l[k] ? l[k] : h[k]))
      kp += u[k] * u[k]
    }
    let tz = kp ? Math.max(st, Math.min(en, -g / kp)) : c
    let dx = a[0] + tz * u[0],
      dy = a[1] + tz * u[1],
      dz = a[2] + tz * u[2]
    dx -= Math.max(l[0], Math.min(h[0], dx))
    dy -= Math.max(l[1], Math.min(h[1], dy))
    dz -= Math.max(l[2], Math.min(h[2], dz))
    const ds = dx * dx + dy * dy + dz * dz
    if (ds < d) {
      d = ds
      t = tz
      x = dx
      y = dy
      z = dz
    }
  }
  d = Math.sqrt(d)
  if (d > 1e-9) return { t, d, n: [x / d, y / d, z / d] }
  let near = Infinity,
    n: Triple = [0, 0, 0]
  for (const k of axes)
    for (const side of [-1, 1]) {
      let dp = side === -1 ? Math.max(a[k], b[k]) - l[k] : h[k] - Math.min(a[k], b[k])
      if (dp < near) {
        near = dp
        n = [0, 0, 0]
        n[k] = side
      }
    }
  return { t, d: -near, n }
}
export const polylen = (p: Triple[]) => p.reduce((s, v, j) => (j ? s + norm(v, p[j - 1]!) : 0), 0)
export function chains(sol: Pick<InstalledWire, 'tracks' | 'line'>[]): Strand[] {
  let id = 0
  return sol.flatMap((s, i) =>
    (s.tracks || []).map(({ p, r }, j) => {
      const arc = new Float64Array(p.length)
      for (let k = 1; k < p.length; k++) arc[k]! = arc[k - 1]! + norm(p[k]!, p[k - 1]!)
      return { id: id++, line: i, j, p, r, h: s.line, arc, L: arc.at(-1) ?? 0, bundle: s.tracks.length }
    }),
  )
}
const near = (x: Bounds, y: Bounds, p: number) =>
  x.min[0] <= y.max[0] + p &&
  x.max[0] >= y.min[0] - p &&
  x.min[1] <= y.max[1] + p &&
  x.max[1] >= y.min[1] - p &&
  x.min[2] <= y.max[2] + p &&
  x.max[2] >= y.min[2] - p
const boxOf = (a: Triple, b: Triple): Bounds => ({
  min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])],
  max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])],
})
export function blocks(W: Strand[]) {
  let blocks: Block[] = []
  for (const w of W) {
    const seg: Bounds[] = []
    for (let i = 0; i + 1 < w.p.length; i++) seg.push(boxOf(w.p[i]!, w.p[i + 1]!))
    for (let s = 0; s < seg.length; s += 7) {
      let e = Math.min(seg.length, s + 7),
        q: Block = {
          min: [Infinity, Infinity, Infinity],
          max: [-Infinity, -Infinity, -Infinity],
          w,
          s,
          e,
          seg,
        }
      for (let j = s; j < e; j++)
        for (const k of axes) {
          q.min[k] = Math.min(q.min[k], seg[j]!.min[k]!)
          q.max[k] = Math.max(q.max[k], seg[j]!.max[k]!)
        }
      blocks.push(q)
    }
  }
  return blocks.sort((a, b) => a.min[1] - a.w.r - b.min[1] + b.w.r)
}
// Match the same installation-space rotation used by installSwivels.
// Only the moving port is rotated. The bearing and its support stay put.
function swivelBox(box: Barrier, turn: NonNullable<RouteReport['swivel']>): ContactBox {
  const pivot = new Vector3(...turn.pivot),
    axis = new Vector3(...turn.axis).normalize()
  const rotate = (v: Vector3) => v.applyAxisAngle(axis, (turn.angle * Math.PI) / 180)
  const half = map3(box.min, (l, i) => (box.max[i] - l) / 2)
  const at = new Vector3(...map3(box.min, (l, i) => l + half[i]))
  const center = rotate(at.sub(pivot)).add(pivot).toArray()
  const v = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ].map((u) => rotate(new Vector3(...u)).toArray())
  const span = map3(center, (_, i) => half.reduce((a, x, k) => a + x * Math.abs(v[k]![i]!), 0))
  return {
    ...box,
    min: map3(center, (x, i) => x - span[i]),
    max: map3(center, (x, i) => x + span[i]),
    obb: { center, v, min: map3(half, (x) => -x), max: half },
  }
}
function endPlaneDistance(box: ContactBox, axis: Triple, origin: Triple) {
  const b = box.obb
  if (!b) return axis.reduce((v, d, k) => v + d * ((d >= 0 ? box.max : box.min)[k]! - origin[k]!), 0)
  let distance = axis.reduce((v, d, k) => v + d * (b.center[k]! - origin[k]!), 0)
  for (const [k, u] of b.v.entries()) {
    const dot = u.reduce((v, d, i) => v + d * axis[i]!, 0)
    distance += dot * (dot >= 0 ? b.max[k]! : b.min[k]!)
  }
  return distance
}

export function obstacles(
  rec: { world: RoutingWorld; sol: { line: Wire; report?: RouteReport }[] },
  inline = true,
) {
  const { bounds: b } = rec.world
  const rotated = new Map<
    string,
    {
      pivot: Triple
      axis: Triple
      parts: string[]
      min: number
      max: number
      radius: number
      angle: number
      from: Triple
      fromAxis: Triple
    }
  >()
  for (const { line, report } of rec.sol) {
    const turn = report?.swivel
    if (report?.ok && line?.fromOwner && turn?.angle && turn.parts?.includes(line.fromOwner))
      rotated.set(line.fromOwner, turn)
  }
  if (!b || !rec.world.obstacles) throw Error('A contact scan requires installed bounds and obstacles')
  const o: ContactBox[] = rec.world.obstacles.map((b, id) => {
    const turn = b.port && !b.bearing && rotated.get(b.port)
    if (turn) return { ...swivelBox(b, turn), id }
    const { obb, ...base } = b
    if (!obb) return { ...base, id }
    const half = obb.halfSize.toArray()
    const v = axes.map((k) => new Vector3().setFromMatrix3Column(obb.rotation, k).toArray())
    return { ...base, id, obb: { center: obb.center.toArray(), v, min: map3(half, (x) => -x), max: half } }
  })
  for (const i of axes)
    for (const s of [-1, 1]) {
      const min: Triple = [-2000, -2000, -2000],
        max: Triple = [2000, 2000, 2000]
      if (s === 1) min[i] = b.max[i]
      else max[i] = b.min[i]
      o.push({ min, max, id: o.length, label: '机箱内壁' })
    }
  const seen = new Set<string>()
  for (const [i, { line: h, report }] of rec.sol.entries()) {
    const joint = inline && report?.joint
    for (let p of [...(h.plugs || []), h.commonPlug, joint].filter((x): x is Plug | Junction => !!x)) {
      if (!p.at || !p.up || !p.axis || !p.size || ('elbow' in p && p.elbow) || !p.depth) continue
      const key = JSON.stringify([p.at, p.axis, p.size])
      if (seen.has(key)) continue
      seen.add(key)
      const [x, y, z] = p.up,
        [a, b, c] = p.axis,
        H: Triple = [y * c - z * b, z * a - x * c, x * b - y * a]
      const center = map3(p.at, (n, k) => n + (p.axis[k] * p.depth) / 2)
      const half = map3(
        H,
        (n, k) =>
          (Math.abs(n) * p.size[0] + Math.abs(p.up[k]) * p.size[1] + Math.abs(p.axis[k]) * p.depth) / 2,
      )
      const tilted = [...H, ...p.axis, ...p.up].some((n) => Math.abs(n) > 1e-3 && Math.abs(n) < 0.999)
      const oBox: ContactBox = {
        inline: p === joint,
        label: (p === joint ? '延长' : '') + '接头 · ' + h.id,
        id: o.length,
        min: map3(center, (n, k) => n - half[k]),
        max: map3(center, (n, k) => n + half[k]),
        own: i,
        bundle: h.bundle,
        shared: p === h.commonPlug,
        // A blocked outlet can leave just the motherboard end registered.
        // Its plug is still an obstacle even when no wire can be solved.
        exit: p === h.plugs?.[0] && !!h.from && (!h.to || norm(h.from, p.at) < norm(h.to, p.at)),
      }
      if (tilted)
        oBox.obb = {
          center,
          v: [H, p.up, p.axis],
          min: [-p.size[0] / 2, -p.size[1] / 2, -p.depth / 2],
          max: [p.size[0] / 2, p.size[1] / 2, p.depth / 2],
        }
      o.push(oBox)
    }
  }
  return o
}
function wallTest(u: Triple, v: Triple, box: ContactBox) {
  if (!box.obb) return wall(u, v, box)
  const b = box.obb
  const to = (p: Triple) =>
    map3(b.center, (_, k) => b.v[k]!.reduce((s, x, j) => s + x * (p[j]! - b.center[j]!), 0))
  const a = wall(to(u), to(v), b)
  a.n = map3(b.center, (_, j) => a.n.reduce((s, x, k) => s + x * b.v[k]![j]!, 0))
  return a
}
export function fixedContacts(boxes: ContactBox[], stationary: Block[]) {
  return { nearbyBoxes: nearby(boxes), nearbyWires: nearby(stationary, (block) => block.w.r) }
}
export function scan(W: Strand[], boxes?: ContactBox[], dist = 0, opts: ScanOptions = {}) {
  const M = blocks(W)
  const localBoxes =
    opts.nearbyBoxes || (boxes && boxes.length > 128 && M.length > 128 ? nearby(boxes) : null)
  const out: Contact[] = []
  for (let ii = 0; ii < M.length; ii++) {
    const A = M[ii]!,
      a = A.w,
      pa = a.p,
      th = a.r + dist
    if (boxes)
      for (const box of localBoxes ? localBoxes(A, th) : boxes) {
        if (!near(A, box, th) || (box.inline && box.own === a.line)) continue
        for (let i = A.s; i < A.e; i++) {
          if (!near(A.seg[i]!, box, th)) continue
          const lead = a.arc[i]! < a.r + 0.01,
            tail = a.L - a.arc[i + 1]! < a.r + 0.01
          if (
            (box.own === a.line && (box.exit ? lead : tail)) ||
            (box.shared && a.h.bundle === box.bundle && tail)
          )
            continue
          // Flat-cut straight jacket at a mating face. Truncate only the end cap along
          // the socket axis; do NOT discard another piece further along this same line.
          // A fixed, multi-wire SATA pigtail terminates on the panel too.
          const fixedTail = tail && a.h.family === 'sata' && a.h.tail?.tether && a.h.joint
          if ((lead || tail) && (a.bundle === 1 || a.h.flatFan || fixedTail)) {
            const axis = lead ? a.h.fromAxis : a.h.toAxis,
              origin = lead ? a.h.from : a.h.to
            const endPlane = endPlaneDistance(box, axis, origin)
            const depth = (p: number[]) => axis.reduce((v, d, k) => v + d * (p[k]! - origin[k]!), 0)
            // The collar's dimension is rounded to 0.01 mm in the source drawing.
            // Resolve half a division only at a registered mate on its own end.
            const tolerance = box.port && box.port === (lead ? a.h.fromOwner : a.h.toOwner) ? 0.00501 : 0.0002
            if (endPlane <= tolerance && Math.min(depth(pa[i]!), depth(pa[i + 1]!)) >= -0.0002) continue
          }
          const c = wallTest(pa[i]!, pa[i + 1]!, box)
          if (c.d >= th) continue
          out.push({ a, i, box, ...c, gap: c.d - a.r })
        }
      }
    const fixed = opts.nearbyWires ? opts.nearbyWires(A, th) : opts.stationary
    const end = M.length + (fixed?.length || 0)
    for (let jj = ii; jj < end; jj++) {
      const D = jj < M.length ? M[jj]! : fixed![jj - M.length]!,
        b = D.w
      const r = a.r + b.r,
        lim = dist + r
      if (D.min[1] - A.max[1] > lim) {
        if (jj < M.length && fixed?.length) {
          jj = M.length - 1
          continue
        }
        break
      }
      if ((opts.cross && a.line === b.line) || (opts.disjoint && a.tag === b.tag) || !near(A, D, lim))
        continue
      const pb = b.p
      for (let i = A.s; i < A.e; i++) {
        if (!near(A.seg[i]!, D, lim)) continue
        for (let j = ii === jj ? i + 2 : D.s; j < D.e; j++) {
          if (a === b && Math.max(a.arc[i]!, a.arc[j]!) - Math.min(a.arc[i + 1]!, a.arc[j + 1]!) < r * 1.7)
            continue
          if (!near(A.seg[i]!, D.seg[j]!, lim)) continue
          const c = meet(pa[i]!, pa[i + 1]!, pb[j]!, pb[j + 1]!, lim)
          if (!c) continue
          out.push({ a, b, i, j, ...c, gap: c.d - r })
        }
      }
    }
  }
  return out
}
export function stats(c: Contact[], tol = -0.0005) {
  const keys = new Map<string, Contact>(),
    events: Record<
      string,
      { n: number; worst: number; s: number; spot: number[]; u: [number, number | undefined] | null }
    > = {}
  for (const a of c) {
    if (a.gap >= tol) continue
    const key = a.box ? a.a.id + 'b' + a.box.id : [a.a.id, a.b.id].sort((x, y) => x - y).join('/')
    if (!keys.has(key) || keys.get(key)!.gap > a.gap) keys.set(key, a)
  }
  let intr = 0,
    inter = 0,
    hard = 0
  for (let q of keys.values()) {
    let key = q.box ? q.a.line + '|' + q.box.label : [q.a.line, q.b.line].sort((a, b) => a - b).join('-')
    const bucket = (events[key] ??= { n: 0, worst: 0, s: 0, spot: [], u: null })
    if (q.box) hard++
    else if (q.a.line === q.b.line) intr++
    else inter++
    bucket.n++
    if (bucket.worst > q.gap) {
      bucket.worst = +q.gap.toFixed(4)
      bucket.s = +q.a.arc[q.i]!.toFixed(1)
      bucket.spot = q.a.p[q.i]!.map(Math.round)
      bucket.u = [q.a.j, q.b?.j]
    }
  }
  return { intr, inter, hard, events }
}
