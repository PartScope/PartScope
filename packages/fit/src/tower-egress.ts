import type { RouteSpec, TowerSpace, Bounds } from './types.ts'
import { Vector3 } from 'three'

// Geometric candidate generator. All dimensions are millimetres.
// spec is the same as flex.parse(h). emit receives av ... bv (without a/b)
// for the normal skeleton, inspect, length, clearance and packing pipeline.
// No model IDs, header names, case coordinates or recorded routes enter here.
// The vertical is the header normal, the horizontal is opposite the root
// projection, the cross axis is lateral to the captive fan arm.
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
function passageFrame(spec: RouteSpec) {
  const { a, b, ta, tb } = spec,
    z = tb.clone().normalize()
  const x = ta.clone().addScaledVector(z, -z.dot(ta)).negate().normalize()
  const y = z.clone().cross(x)
  const vec = (u: number, v: number, w: number) =>
    x.clone().multiplyScalar(u).addScaledVector(y, v).addScaledVector(z, w)
  const uvw = (p: Vector3) => new Vector3(x.dot(p), y.dot(p), z.dot(p))
  const global = (p: Vector3) => vec(p.x, p.y, p.z).add(a)
  const local = (p: Vector3) => uvw(p.clone().sub(a))
  const valid = x.lengthSq() > 0.99 && z.dot(ta) < 0 && local(b).x > spec.minR * 5
  return { x, y, z, vec, uvw, local, global, valid }
}
// Clip a circular fillet leaving p along unit t to intersect a fixed point.
// In the bend plane the point is (lateral distance v, forward distance u).
// D is the length of the tangent remaining after the circle. Half-angle
// tangent is v/(D+u), hence no angular iteration or spline approximation.
function filletToward(p: Vector3, t: Vector3, goal: Vector3, R: number) {
  const d = goal.clone().sub(p),
    u = t.dot(d)
  const v = d.clone().addScaledVector(t, -u).length(),
    D2 = d.lengthSq() - 2 * R * v
  if (D2 <= 0 || v < 1e-7) return null
  const den = Math.sqrt(D2) + u
  if (den < 1e-6) return null
  return p.clone().addScaledVector(t, (R * v) / den)
}
function arc(p: Vector3, t: Vector3, d: Vector3, R: number) {
  const m = clamp(t.dot(d), -1, 1)
  if (m < -0.999999 || m > 0.99999999999) return
  const h = R * Math.sqrt((1 - m) / (1 + m))
  const q = p.clone().addScaledVector(t, h)
  return { q, p: q.clone().addScaledVector(d, h), t: d }
}
// Input boxes are projected to the departure frame, so permutations and
// reflections of a board assembly do not change the search.
function projectBox(box: Bounds & { id?: string }, F: ReturnType<typeof passageFrame>) {
  const lo = new Vector3(...box.min),
    hi = new Vector3(...box.max)
  const c = F.local(lo.clone().lerp(hi, 0.5)),
    s = hi.clone().sub(lo).multiplyScalar(0.5)
  const e = (k: Vector3) => Math.abs(k.x) * s.x + Math.abs(k.y) * s.y + Math.abs(k.z) * s.z
  const h = new Vector3(e(F.x), e(F.y), e(F.z))
  return { lo: c.clone().sub(h), hi: c.clone().add(h), id: box.id || box.label }
}
function corridor(plates: ReturnType<typeof projectBox>[], r: number, R: number) {
  const rows = plates
    .filter((k) => k.lo.x < 0 && k.hi.x > R && k.hi.z < r && k.hi.z > -3 * R)
    .sort((a, b) => a.lo.y - b.lo.y)
  const slots: { y: number; room: number; far: number; plates: (string | undefined)[] }[] = []
  for (let i = 1; i < rows.length; i++) {
    const left = rows[i - 1]!,
      right = rows[i]!,
      w = right.lo.y - left.hi.y
    const y = (right.lo.y + left.hi.y) * 0.5
    if (w < 2 * r || w > 2 * R || Math.abs(y) > R) continue
    slots.push({ y, room: w * 0.5 - r, far: Math.min(left.hi.x, right.hi.x), plates: [left.id, right.id] })
  }
  return slots.sort((a, b) => Math.abs(a.y) - Math.abs(b.y))
}
// Find the raised barrier between the fan and the header from board solids.
// Leave the same radial allowance at both ends. Include adjacent members
// of the high group when measuring its span.
function ridge(boxes: ReturnType<typeof projectBox>[], b: Vector3, r: number, R: number) {
  const lo = Math.min(b.y, 0) - R,
    hi = Math.max(b.y, 0) + R
  const rows = boxes.filter(
    (x) => x.lo.x > 2 * R && x.hi.x < b.x - R && x.hi.y >= lo && x.lo.y <= hi && x.hi.z > b.z + r,
  )
  if (!rows.length) return
  const z = Math.max(...rows.map((x) => x.hi.z))
  const group = rows.filter((x) => x.hi.z >= z - R)
  const near = Math.min(...group.map((x) => x.lo.x)) - r,
    far = Math.max(...group.map((x) => x.hi.x)) + r
  if (!(near > R && far > near && far < b.x - R)) return
  return { near, far, top: z + r * 1.25 }
}
// Two opposing vertical stems define a diagonal gap. Select a horizontal
// heading whose projection onto the gap normal contains both the wire
// diameter and a fraction of the free width. Centre the crossing between
// the facing tangent planes of the two stems, accounting for both radii.
function necks(
  stems: { lo: number; hi: number; id: string; x: number; y: number; radius: number }[],
  b: Vector3,
  r: number,
  R: number,
  zLo: number,
  zHi: number,
) {
  const out: { x: number; y: number; slope: number; room: number; stems: string[] }[] = []
  for (const a of stems)
    for (const q of stems) {
      if (a === q || a.hi < zLo || q.hi < zLo || a.lo > zHi || q.lo > zHi) continue
      const dx = q.x - a.x,
        dy = q.y - a.y,
        D = Math.hypot(dx, dy),
        sum = a.radius + q.radius,
        free = D - sum - 2 * r
      if (
        dx <= 0 ||
        a.x < 0 ||
        q.x > b.x - R ||
        free < 0 ||
        free > R ||
        Math.abs(a.y) > 4 * R ||
        Math.abs(q.y) > 4 * R
      )
        continue
      const tx = dx / D,
        ty = dy / D
      for (const side of [1, -1])
        for (const reserve of [0.4, 0.55, 0.25, 0.7, 0.1]) {
          const s = (side * (sum + 2 * r + reserve * free)) / D,
            c = Math.sqrt(Math.max(0, 1 - s * s))
          const ux = tx * c - ty * s,
            uy = ty * c + tx * s
          if (ux < 0.25 || ux * b.x + uy * b.y < 0.4 * Math.hypot(b.x, b.y)) continue
          const x = q.x,
            y = (q.y + a.y + (uy / ux) * dx + (side * (q.radius - a.radius)) / ux) * 0.5
          if (Math.abs(y) > 4 * R) continue
          out.push({ x, y, slope: uy / ux, room: free * reserve * 0.5, stems: [a.id, q.id] })
        }
    }
  return out
}
type TowerDetail =
  | { mode: 'slot'; lane: ReturnType<typeof corridor>[number]; mid: number; phi: number }
  | { mode: 'stems'; g: ReturnType<typeof necks>[number]; drop: number; dz: number; tilt: number }
export function towerLeadPaths(
  spec: RouteSpec,
  geometry: TowerSpace | undefined,
  emit: (ctrl: Vector3[], detail: TowerDetail & { bridge: NonNullable<ReturnType<typeof ridge>> }) => void,
) {
  if (!geometry?.stems?.length || spec.h.owner !== 'cooler' || !(spec.minR > 0)) return 0
  const F = passageFrame(spec)
  if (!F.valid) return 0
  const { av, b, bv } = spec,
    R = spec.minR,
    r = spec.h.radius
  const A = F.local(av),
    B = F.local(b),
    E = F.local(bv),
    T = F.uvw(spec.ta)
  const vec = (x = 0, y = 0, z = 0) => new Vector3(x, y, z)
  const Y = vec(0, -1, 0),
    Z = vec(0, 0, 1)
  const barriers = geometry.barriers.map((x) => projectBox(x, F))
  const bridge = ridge(barriers, B, r, R)
  if (!bridge) return 0
  const { near, far, top } = bridge
  const lanes = corridor(
    geometry.plates.map((x) => projectBox(x, F)),
    r,
    R,
  )
  const stems = geometry.stems.map((c) => {
    const p = F.local(vec(...c.low)),
      q = F.local(vec(...c.high))
    return { id: c.id, x: p.x, y: p.y, lo: Math.min(p.z, q.z), hi: Math.max(p.z, q.z), radius: c.radius }
  })
  let count = 0
  function send(prefix: Vector3[], P: Vector3, Q: Vector3, details: TowerDetail) {
    const close = filletToward(E, Z, Q, R)
    if (!close) return
    const ctrl = [av, ...[...prefix, P, Q, close].map(F.global), bv]
    if (!ctrl.every((p) => Number.isFinite(p.lengthSq()))) return
    emit(ctrl, { ...details, bridge: bridge! })
    count++
  }
  // A pair of tangent arcs offsets the descending root into a parallel slot.
  // phi rotates the second tangent toward the header. Solve the first
  // deflection by bisection so lateral speed reaches zero at the midplane.
  for (const lane of lanes.slice(0, 8)) {
    for (const offset of [0, 0.5, -0.5, 0.75, -0.75]) {
      const mid = lane.y + lane.room * offset
      const P = vec(Math.max(near, lane.far + r), mid, top),
        Q = vec(far, mid, top)
      if (Math.abs(mid) < 1e-5 || P.x >= Q.x) continue
      const L = vec(0, Math.sign(mid), 0)
      for (const phi of [0.3, 0.6, 0.9, 1.2, 1.5, 0.15, 0.45, 0.75, 1.05, 1.35, 1.65, 0]) {
        const t = T.clone().applyAxisAngle(Y, phi)
        let low = 0,
          high = Math.PI / 2,
          c1: ReturnType<typeof arc> | undefined,
          c2: ReturnType<typeof arc> | undefined
        for (let iter = 0; iter < 29; iter++) {
          const a = (low + high) / 2
          const d = T.clone().multiplyScalar(Math.cos(a)).addScaledVector(L, Math.sin(a))
          c1 = arc(A, T, d, R)
          c2 = c1 && arc(c1.p, d, t, R)
          if (!c2) break
          if (Math.abs(c2.p.y) < Math.abs(mid)) low = a
          else high = a
        }
        if (!c1 || !c2 || Math.abs(c2.p.y - mid) > 0.0001) continue
        const q = filletToward(c2.p, c2.t, P, R)
        if (q) send([c1.q, c2.q, q], P, Q, { mode: 'slot', lane, mid, phi })
      }
    }
  }
  // A round-stem passage. Select the vertical level by interpolating from
  // the exact lower tangent of the canonical return arc to the next ridge.
  const low = A.z - R * (1 - T.x),
    run = A.x - T.z * R,
    angle = Math.acos(T.x)
  for (const g of necks(stems, B, r, R, low, top).slice(0, 48)) {
    if (g.x < run + r || g.x >= near - r) continue
    const z = low + ((top - low) * (g.x - run)) / (near - run)
    for (const dz of [0, 0.25 * R, -0.25 * R, 0.5 * R])
      for (const drop of [0, 0.125, 0.25, 0.5, 0.75, 1]) {
        const aim = vec(g.x, g.y, z + dz)
        const level = (x: number) => vec(x, aim.y + ((B.y - aim.y) * (x - aim.x)) / (B.x - aim.x), top)
        const P = level(near),
          Q = level(far)
        const t = T.clone().applyAxisAngle(Y, angle - drop)
        let left = -0.85,
          right = 0.85,
          first: ReturnType<typeof arc> | undefined,
          q: undefined | null | Vector3,
          tilt: number | undefined,
          residual: number | undefined
        for (let j = 0; j < 26; j++) {
          tilt = (left + right) * 0.5
          const d = t
            .clone()
            .addScaledVector(vec(0, 1, 0), tilt)
            .normalize()
          first = arc(A, T, d, R)
          q = first && filletToward(first.p, d, aim, R)
          if (!q) break
          residual = aim.y - q.y - g.slope * (aim.x - q.x)
          if (residual > 0) left = tilt
          else right = tilt
        }
        if (!first || !q || tilt == null || residual == null || Math.abs(residual) > 0.002) continue
        send([first.q, q, aim], P, Q, { mode: 'stems', g, drop, dz, tilt })
      }
  }
  return count
}
