import type {
  RouteCandidate,
  SelectedRoutes,
  RouteScene,
  RouteSpec,
  RouteBank,
  RouteTools,
  BuildCurve,
} from './types.ts'
// Static liquid-filled hose approximation, in installed case axes (mm).
// Score only after preserving length, connector tangents, minimum bend
// radius and the swept clearances. Camera transforms never enter here.
import type { Vector3 } from 'three'
import { Vector3 as V } from 'three'
export const normalGravity = 9.80665
const field = (g?: number[]) =>
  Array.isArray(g) && g.length === 3 && g.every((v) => Number.isFinite(v) && Math.abs(v) < 100)
    ? new V(...g)
    : new V(0, -normalGravity, 0)
const measured = (n?: number): n is number => n != null && Number.isFinite(n) && n > 0
const round = (x: number) => Math.round(x * 100) / 100
type Mechanics = NonNullable<ReturnType<typeof mechanics>>
function mechanics(spec: RouteSpec, gravity?: number[]) {
  const { h, a, b } = spec
  const down = field(gravity),
    strength = down.length() / normalGravity
  down.normalize()
  // B/(wet mass per metre * g0), scaled to mm^3. If no bending test is
  // available use a length scale of five outside diameters, explicitly
  // reported as an estimate. A bend *limit* is not a stiffness measurement.
  const measuredHose = measured(h.flexuralRigidityNm2) && measured(h.wetMassKgPerM)
  const factor = measuredHose
    ? Math.min(1e12, (h.flexuralRigidityNm2! * 1e9) / (h.wetMassKgPerM! * normalGravity))
    : (10 * h.radius) ** 3
  const A = down.dot(a),
    B = down.dot(b)
  return { down, strength, factor, A, B, estimated: !measuredHose }
}
// Integral of (EI/2)*curvature^2 - massPerLength*g·position, divided by
// total Earth weight. Each arc is integrated exactly, including its extrema.
// Subtract the linear chord datum. No dependence on render tessellation.
function measure(path: RouteCandidate['path'], m: Mechanics) {
  const { down, strength, factor, A, B } = m
  let integral = 0,
    bend = 0,
    lowest = Math.max(A, B)
  for (const q of path.pieces) {
    const l = q.end - q.start,
      R = q.radius,
      p = down.dot(q.at),
      t = down.dot(q.dir)
    let end: number
    if (R) {
      const v = down.dot(q.side!),
        angle = l / R,
        sin = Math.sin(angle),
        cos = Math.cos(angle)
      integral += l * p + R * R * (t * (1 - cos) + v * (angle - sin))
      bend += l / (R * R)
      end = p + R * (t * sin + v * (1 - cos))
      if (t > 0 && t * cos + v * sin < 0) lowest = Math.max(lowest, p + R * (v + Math.hypot(t, v)))
    } else {
      integral += l * (p + 0.5 * l * t)
      end = p + l * t
    }
    lowest = Math.max(lowest, end)
  }
  const drop = integral / path.length - (A + B) / 2
  const energy = (0.5 * factor * bend) / path.length - strength * drop
  return { energy, drop, below: lowest - Math.max(A, B) }
}
function knots(c: RouteCandidate) {
  const { av, bv } = c.spec
  return [
    av,
    ...c.path.pieces
      .filter((p) => p.radius)
      .map((p) =>
        p.at.clone().addScaledVector(p.dir, p.radius! * Math.tan((p.end - p.start) / (2 * p.radius!))),
      ),
    bv,
  ]
}
const clamp = (x: number) => Math.max(-1, Math.min(x, 1))
function trace(c: RouteCandidate) {
  const pts: Vector3[] = []
  for (let j = 0; j <= 12; j++) pts.push(c.path.getPoint(j / 12))
  return pts
}
// Keep supply and return next to one another in the free span. This is
// an assembly preference, not a claim that there is a physical pipe clip.
type Graded = RouteCandidate & { trace: Vector3[]; drape: ReturnType<typeof measure>; quality: number }
function pairing(a: Graded, b: Graded) {
  const width = a.spec.h.radius + b.spec.h.radius
  const A = a.trace,
    B = b.trace
  let d = 0,
    dist = 0
  for (let j = 1; j < 12; j++) {
    const u = j / 12,
      w = 4 * u * (1 - u)
    const sep = A[j]!.distanceTo(B[j]!)
    const lane = Math.max(0, sep - width * 1.34)
    const x = A[j + 1]!.clone()
      .sub(A[j - 1]!)
      .normalize()
    const y = B[j + 1]!.clone()
      .sub(B[j - 1]!)
      .normalize()
    d += w * (0.82 * lane + 3.6 * width * (1 - clamp(x.dot(y))))
    dist += w
  }
  return d / dist
}
function centerCost(c: RouteCandidate, physics: Mechanics) {
  const result = measure(c.path, physics)
  const points = trace(c)
  // The tiny regularizer avoids needlessly grazing a lid, without
  // relaxing the geometric contact threshold. Preserve verified waypoints
  // as a preference, never as a substitute for a mechanical check.
  const quality = result.energy + 1.4 / (0.25 + Math.min(c.wall, c.clearance)) - (c.guide ? 2.5 : 0)
  return Object.assign(c, { quality, trace: points, drape: result })
}
// Add a suspended free span to the unbiased seeds. With one tangent
// reach and fillet radius fixed, bisect on the opposite reach to recover
// the exact length. Try both directions so the scan has no preferred end.
function suspended(
  s: RouteSpec,
  m: Mechanics,
  solve: BuildCurve,
  evaluate: (pts: Vector3[]) => Graded | undefined,
  options: Graded[],
) {
  const { av, bv, ta, tb, minR, free } = s
  const sweep = Math.sqrt(Math.max(0, free ** 2 - av.distanceToSquared(bv)))
  if (sweep < minR * 0.2 || m.strength === 0) return
  const chord = bv.clone().sub(av).normalize()
  if (Math.abs(ta.dot(chord)) > 0.99999 && Math.abs(tb.dot(chord)) > 0.99999) return
  for (let reverse = 0; reverse < 2; reverse++) {
    const [a, b, u, v]: [Vector3, Vector3, Vector3, Vector3] = reverse ? [bv, av, tb, ta] : [av, bv, ta, tb]
    for (let k = 1; k <= 136; k++) {
      const h = minR * (0.42 + ((k * 0.61803398875) % 1) * 2.8)
      const handle = a.clone().addScaledVector(u, h)
      const right = new V(),
        mid = new V()
      const p = [a, handle, mid, right, b]
      const depth = sweep * (0.045 + ((k * 0.356923) % 1) * 0.33)
      const t = 0.27 + ((k * 0.4073) % 1) * 0.46
      const target = { ...s, minR: minR * (1.001 + 1.43 * ((k * 0.76339) % 1)) }
      const build = (x: number) => {
        right.copy(b).addScaledVector(v, x)
        mid.copy(handle).lerp(right, t).addScaledVector(m.down, depth)
      }
      let lo = 0,
        hi = free * 0.72
      for (let j = 0; j < 12; j++) {
        const x = (lo + hi) * 0.5
        build(x)
        if ((solve(p, target, false) ?? 0) > 0) hi = x
        else lo = x
      }
      build(hi)
      const c = evaluate(reverse ? p.reverse() : p)
      if (c) options.push(c)
    }
  }
}
// Minimize over collision-free families of exact-length circular fillets.
// Recover tangent intersections from the actual selected arcs. Candidate
// generators can reuse scratch controls after returning an inspected path.
export function settleHoses(
  selected: SelectedRoutes,
  choices: RouteBank[],
  scene: RouteScene,
  { skeleton, inspect, clearanceTest, passesThrough }: RouteTools,
) {
  const groups = new Map<string | number, number[]>()
  for (const [index, c] of selected) {
    if (c.spec.arm) continue
    const { h, allowSlack } = c.spec
    if (allowSlack || (h.kind && !['hose', 'gpu-hose'].includes(h.kind))) continue
    const key = h.bundle ?? index
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(index)
  }
  for (const indices of groups.values()) {
    indices.sort((a, b) => a - b)
    const held = [...selected].filter(([i]) => !indices.includes(i)).map(([, c]) => c)
    const valid = (c: RouteCandidate) => held.every((o) => clearanceTest(c.segments, o.segments))
    const runs = indices.map((i) => {
      const seed = selected.get(i)!,
        s = seed.spec,
        m = mechanics(s, scene.gravity)
      const evaluate = (pts: Vector3[]) => {
        const curve = skeleton(pts, s)
        if (!curve) return
        const c = inspect(curve, s, scene, () => null)
        if (!c || !valid(c)) return
        c.guide = s.guides.find((g) => !g.inactive && passesThrough(c.segments, g.via))
        return centerCost(c, m)
      }
      const initial = centerCost(seed, m)
      const options = [initial]
      for (const c of choices[i]!.choices.slice(0, 48))
        if (c !== seed && valid(c)) options.push(centerCost(c, m))
      suspended(s, m, skeleton, evaluate, options)
      const chord = s.bv.clone().sub(s.av),
        axis = chord.clone().normalize()
      const low = m.down.clone().addScaledVector(axis, -axis.dot(m.down))
      if (low.lengthSq() > 1e-9 && axis.dot(s.ta) > 1 - 1e-12 && axis.dot(s.tb) < -1 + 1e-12) {
        const input = knots(seed)
        if (input.length > 4) {
          const offset = seed.path.getPoint(0.5).sub(s.av)
          offset.addScaledVector(axis, -offset.dot(axis)).normalize()
          low.normalize()
          const theta = Math.atan2(axis.dot(offset.clone().cross(low)), offset.dot(low))
          for (const delta of [0, 0.2, -0.2, 0.45, -0.45]) {
            const c = evaluate(
              input.map((p) =>
                p
                  .clone()
                  .sub(s.av)
                  .applyAxisAngle(axis, theta + delta)
                  .add(s.av),
              ),
            )
            if (c) options.push(c)
          }
        }
      }
      return { i, s, m, evaluate, options, chosen: initial, points: [] as Vector3[] }
    })
    const feasible = (a: Graded, b?: Graded | null) => !b || clearanceTest(a.segments, b.segments)
    const cost = (a: Graded, b?: Graded | null) => a.quality + (b ? b.quality + pairing(a, b) : 0)
    const [x, y] = runs
    if (!x) continue
    let best = cost(x.chosen, y?.chosen)
    for (const a of x.options)
      for (const b of y?.options || [null]) {
        const loss = cost(a, b)
        if (loss < best - 1e-6 && feasible(a, b)) {
          best = loss
          x.chosen = a
          if (y && b) y.chosen = b
        }
      }
    for (const run of runs) run.points = knots(run.chosen)
    const axes = [new V(0, 1, 0), new V(1, 0, 0), new V(0, 0, 1)]
    for (const scale of [0.63, 0.36, 0.19, 0.1, 0.051, 0.026, 0.013, 0.006]) {
      for (const a of runs) {
        const mate = runs.find((b) => b !== a)?.chosen
        const { s } = a
        if (a.points.length < 4) continue
        const offer = (pts: Vector3[]) => {
          if (pts[1]!.clone().sub(s.av).dot(s.ta) < 0 || pts.at(-2)!.clone().sub(s.bv).dot(s.tb) < 0) return
          const c = a.evaluate(pts)
          if (!c) return
          const value = cost(c, mate)
          if (value < best - 0.0001 && feasible(c, mate)) {
            best = value
            a.chosen = c
            a.points = pts
          }
        }
        const step = s.minR * scale
        // Also permit one distributed turn on a previously straight span.
        // It must survive the same exact length and bend-radius test.
        if (a.points.length === 4 && scale > 0.04) {
          const A = a.points[0]!,
            l = a.points[1]!,
            r = a.points[2]!,
            B = a.points[3]!
          for (const axis of axes)
            for (const sign of [1, -1]) {
              const mid = l
                .clone()
                .lerp(r, 0.5)
                .addScaledVector(axis, sign * step)
              offer([A, l, mid, r, B])
            }
        }
        const n = a.points.length
        for (let i = 1; i < n - 1; i++) {
          for (const axis of i === 1 ? [s.ta] : i === n - 2 ? [s.tb] : axes) {
            const origin = a.points
            for (const sign of [1, -1]) {
              const p = origin.slice()
              p[i]! = p[i]!.clone().addScaledVector(axis, sign * step)
              offer(p)
            }
          }
        }
        // Transfer length from the free end to the other without moving
        // either exit. This is needed near a tightly constrained radius.
        const origin = a.points
        for (const sign of [1, -1]) {
          const p = origin.slice()
          p[1]! = p[1]!.clone().addScaledVector(s.ta, sign * step)
          p[n - 2]! = p[n - 2]!.clone().addScaledVector(s.tb, -sign * step)
          offer(p)
        }
      }
    }
    for (const r of runs) {
      const { chosen: c, m } = r
      const state = c.drape
      c.gravity = {
        direction: m.down.toArray(),
        acceleration: round(m.strength * normalGravity),
        estimated: m.estimated,
        below: round(state.below),
        meanDrop: round(state.drop),
      }
      selected.set(r.i, c)
    }
  }
}
