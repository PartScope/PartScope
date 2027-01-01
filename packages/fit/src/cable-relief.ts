import type { RouteSpec, RouteCandidate, RouteTools } from './types.ts'
import type { SelectedRoutes, RouteScene } from './routes.ts'
import type { Vector3 } from 'three'
import { Vector3 as V } from 'three'
// Optional local refinement for a floor exit with two turns into the
// backing run and three turns through a tray window. Use only after the
// current full scene has a feasible layout. accept(points) must perform
// the same skeleton/inspect and cross-bundle checks as the original route.
// It returns the evaluated curve, or undefined on any invalid adjustment.
function shortenEPS(
  s: RouteSpec,
  candidate: RouteCandidate,
  accept: (p: V[]) => RouteCandidate | undefined,
  longest: RouteTools['longestConductor'],
) {
  const { av, bv, ta, tb, minR: r, h } = s
  if (h.family !== 'eps' || !s.allowSlack || Math.abs(ta.x) < 0.9999 || tb.z < 0.9999) return
  const arcs = candidate.path.pieces.filter((t) => t.radius != null && t.radius > 0)
  if (arcs.length !== 5) return
  const [neck, back, turn, front, returnPoint] = arcs.map((t) =>
    t.at.clone().addScaledVector(t.dir, t.radius! * Math.tan((t.end - t.start) / (2 * t.radius!))),
  ) as [V, V, V, V, V]
  if (Math.max(back.z, turn.z) > Math.min(av.z, bv.z) || Math.abs(turn.y - back.y) < 3 * r) return
  const sign = Math.sign(bv.y - av.y),
    side = Math.sign(returnPoint.x - front.x)
  let best: RouteCandidate | undefined,
    limit = longest(candidate.path, h)
  // Shift the rear elbow toward the PSU. Delay the depth change by
  // rising diagonally. Shorten the final lead-side crown, optionally
  // tilting it toward the terminal to save the last horizontal run.
  for (const [dx, dy, dz] of [
    [0.4, 0.2, 0],
    [0.8, 0.52, 0],
    [0.9, 0.65, 0],
    [0.4, 0.16, 0.09],
    [0.1, 0.02, 0.08],
    [0.25, 0.1, 0],
    [0, 0, 0],
  ] as const) {
    const p = back.clone()
    p.x -= ta.x * dx * r
    p.y += sign * dy * r
    p.z += dz * r
    for (const fraction of [0, 0.5]) {
      const a = front.clone(),
        b = returnPoint.clone()
      a.z = b.z = bv.z + 1.02 * r
      a.x += side * fraction * r
      const route = accept([av, neck, p, turn, a, b, bv])
      if (!route || route.clearance < 0.25) continue
      const length = longest(route.path, h)
      if (length == null || limit == null || !(length < limit - 0.05) || length > h.length) continue
      best = route
      limit = length
    }
  }
  return best
}

// Optional final pass after trimming each conductor. Inputs are a complete set of seated cables.
// No product IDs or position constants. Rigid plug axes and every approved cable stay reserved.
function knee(end: V, axis: V, next: V, r: number) {
  const d = next.clone().sub(end),
    h = d.dot(axis),
    w = d.addScaledVector(axis, -h).length()
  const q = h * h + w * (w - 2 * r)
  if (q <= 0 || h + Math.sqrt(q) < 1e-6) return
  return end.clone().addScaledVector(axis, (r * w) / (h + Math.sqrt(q)))
}
const axes = [new V(1, 0, 0), new V(0, 1, 0), new V(0, 0, 1)]
function moves(n: number) {
  const list: [number, Vector3][][] = []
  for (let i = 2; i <= n - 3; i++)
    for (let d of axes) {
      list.push([[i, d]])
      if (i < n - 3)
        list.push([
          [i, d],
          [i + 1, d],
        ])
      if (i < n - 4)
        list.push([
          [i, d],
          [i + 1, d],
          [i + 2, d],
        ])
    }
  for (let i = 2; i <= n - 3; i++)
    for (let d of axes)
      for (let e of axes) {
        if (d === e) continue
        for (let k of [-1, 1]) {
          const a = e.clone().multiplyScalar(k)
          if (axes.indexOf(e) > axes.indexOf(d))
            list.push([
              [i, d],
              [i, a],
            ])
          if (i < n - 3)
            list.push([
              [i, d],
              [i + 1, a],
            ])
        }
      }
  return list
}
export function refineEnds(
  selected: SelectedRoutes,
  scene: RouteScene,
  { skeleton, inspect, clearanceTest, rearTravel, passesThrough, longestConductor }: RouteTools,
) {
  // Refine long stepped power exits in deterministic connector order.
  for (const [i, current] of [...selected].sort(([i], [j]) => i - j)) {
    if (!current.backRun || !current.spec.h.budget || !scene.tray) continue
    const s = current.spec
    const accept = (points: V[]) => {
      const test = skeleton(points, s)
      if (!test) return
      const q = inspect(test, s, scene, () => null)
      if (!q) return
      q.backRun = rearTravel(q.segments, scene.tray!.plane)
      if (q.backRun < current.backRun! * 0.86) return
      for (const [other, c] of selected) if (other !== i && !clearanceTest(c.segments, q.segments)) return
      q.guide = s.guides.find((g) => !g.inactive && passesThrough(q.segments, g.via))
      if (current.guide && !q.guide) return
      return q
    }
    const better = shortenEPS(s, current, accept, longestConductor)
    if (!better) continue
    better.longest = longestConductor(better.path, s.h)
    selected.set(i, better)
  }
  const plans = [...selected]
    .map(([i, c]) => {
      const h = c.spec.h
      const control = h.family === 'pwm' && h.control === true
      if (
        !c.control ||
        !c.spec.allowSlack ||
        !(h.budget != null && h.budget > 0) ||
        (!control && h.family !== 'eps') ||
        c.control.length < 5 ||
        c.control.length > 11
      )
        return
      const max = control ? c.path.length : longestConductor(c.path, h)
      if (max == null || !Number.isFinite(max) || h.length - max > (control ? 3 : 0.3)) return
      return { i, c, control, max, excess: max - h.length }
    })
    .filter((m) => m != null)
    .sort((a, b) => b.excess - a.excess)
  for (let { i, c, control, max } of plans) {
    const s = c.spec,
      { h, av, bv, ta, tb, minR: r } = s
    const locked = [...selected].filter(([k]) => k !== i).map(([, c]) => c)
    const keep = c.backRun ? c.backRun * 0.86 : 0,
      space = control ? 0.15 : 0
    const estimate = (q: RouteCandidate) => (control ? q.path.length : longestConductor(q.path, h))
    function pass(start: V[]) {
      const n = start.length,
        trial = moves(n)
      let pts = start
      for (let step of [0.35, 0.2, 0.11, 0.06, 0.033, 0.02, 0.01, 0.006, 0.003, 0.0015, 0.0007, 0.00033]) {
        for (let move of trial) {
          const original = pts
          for (let t of [-step * r, step * r]) {
            const p = original.map((q) => q.clone())
            for (const [j, d] of move) p[j]!.addScaledVector(d, t)
            if (move.some(([j]) => j === 2)) {
              const k = knee(av, ta, p[2]!, r * 1.00005)
              if (!k) continue
              p[1] = k
            }
            if (move.some(([j]) => j === n - 3)) {
              const k = knee(bv, tb, p[n - 3]!, r * 1.00005)
              if (!k) continue
              p[n - 2] = k
            }
            if (!p[1] || !p[n - 2]) continue
            const candidate = skeleton(p, s)
            if (!candidate || candidate.path.length > c.path.length + 0.6) continue
            const next = inspect(candidate, s, scene, () => null)
            if (
              !next ||
              next.clearance < space ||
              locked.some((q) => !clearanceTest(next.segments, q.segments))
            )
              continue
            if (scene.tray && keep) {
              next.backRun = rearTravel(next.segments, scene.tray.plane)
              if (next.backRun < keep) continue
            }
            const d = estimate(next)
            if (d == null || !(d < max - 0.00015)) continue
            next.guide = s.guides.find((g) => !g.inactive && passesThrough(next.segments, g.via))
            c = next
            pts = p
            max = d
          }
        }
      }
    }
    pass(c.control)
    if (control && c.control.length === 5 && h.length - max < 4) {
      const sub = c.control.slice()
      sub.splice(2, 0, sub[1]!.clone().lerp(sub[2]!, 0.55))
      pass(sub)
    }
    // Only on a free EPS span. The contact coordinates, cross-section and torsion at
    // both connectors are unchanged. The checked lay travels with the serialized path.
    if (!control && h.cores === 8 && h.length - max < 0.2 && c.path.length > 460) {
      const first = c.path.pieces[0]!,
        right = Math.PI / 2
      let best: number[] | undefined
      for (let pair of [
        [right, right],
        [-right, -right],
        [right, 0.75 * right],
        [-right, -0.75 * right],
      ]) {
        first.roll = pair
        const d = longestConductor(c.path, h)
        if (d != null && d < max - 0.001) {
          best = pair
          max = d
        }
      }
      if (best) first.roll = best
      else delete first.roll
    }
    if (!control) c.longest = max
    selected.set(i, c)
  }
}
