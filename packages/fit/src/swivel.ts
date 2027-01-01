import { map3 } from './axes.ts'
import type {
  RouteSpec,
  RouteScene,
  BuildCurve,
  BendSkeleton,
  Requests,
  RouteBank,
  SwivelTools,
  RouteCandidate,
  Wire,
  SwingArm,
} from './types.ts'
import type { Vector3 } from 'three'
import { fitLoop } from './loop-fit.ts'
import { fitGpuHoses } from './gpu-hose-fit.ts'
import { fitCpuHoses, twinBearing } from './cpu-hoses.ts'

// Alternate family of fixed-length paths for a swivelling elbow feeding a
// remote radiator. Solve the two ends together; do not stretch the hoses.
function swing(
  s: RouteSpec,
  scene: RouteScene,
  skeleton: BuildCurve,
  accept: (c: BendSkeleton) => void,
  tries = 300,
) {
  const { av, bv, ta, tb, minR: r, free } = s
  const n = tb.clone().cross(ta)
  if (n.length() < 0.01 || !scene.bounds) return
  const along = ta.clone().addScaledVector(tb, -ta.dot(tb)).normalize()
  const side = tb.clone().cross(along)
  if (side.dot(bv.clone().sub(av)) < 0) side.negate()
  const k = tb.toArray().findIndex((v) => Math.abs(v) > 0.999)
  if (k < 0) return
  const limit = (tb.getComponent(k) > 0 ? scene.bounds.max[k]! : -scene.bounds.min[k]!) - s.h.radius
  const p = av.clone(),
    q = bv.clone(),
    u = p.clone(),
    v = p.clone()
  const pts = [av, p, u, v, q, bv]
  const delta = bv.clone().sub(av)
  const sample = (j: number, x: number) => (j * x) % 1
  for (let j = 1; j <= tries; j++) {
    const z = limit - r * sample(j, 0.41421356) * 0.88
    const w = limit - r * sample(j, 0.75487766) * 1.18
    const t = ta.dot(tb)
    if (t <= 0.1) return
    p.copy(av).addScaledVector(ta, (z - av.dot(tb)) / t)
    q.copy(bv).addScaledVector(tb, w - bv.dot(tb))
    const h = delta.dot(side)
    const first = sample(j, 0.61803399) * 0.67 - 0.5,
      second = 0.55 + sample(j, 0.73205081) * 0.69
    const tilt = (sample(j, 0.31662479) - 0.5) * r * 1.45
    const step = (x: number) => {
      u.copy(p)
        .addScaledVector(along, x)
        .addScaledVector(side, first * h)
      v.copy(p)
        .addScaledVector(along, x + tilt)
        .addScaledVector(side, second * h)
        .addScaledVector(tb, w - z)
    }
    let lo = 0,
      hi = free * 0.55
    for (let a = 0; a < 13; a++) {
      const m = (lo + hi) * 0.5
      step(m)
      if ((skeleton(pts, s, false) ?? 0) > 0) hi = m
      else lo = m
    }
    step(hi)
    const curve = skeleton(
      pts.map((a) => a.clone()),
      s,
    )
    if (curve && accept(curve)) return
  }
}
// A crimp sleeve is wider than the pivot stem. A single circumscribed
// cylinder can bury the *stem* in its fixed socket for every angle. Use the
// same measured, tip-relative sections as the installed collar geometry.
// An incomplete profile may never shrink the conservative moving envelope.
export function steppedArm(arm: SwingArm, sections?: Wire['inletCollar']) {
  if (!Array.isArray(sections) || !sections.length || sections.length > 16) return [arm]
  const length = arm.u.length()
  let reach = 0,
    widest = 0
  const pieces: { a: Vector3; b: Vector3; u: Vector3; flat: Vector3; r: number }[] = []
  for (const s of sections) {
    if (
      !s ||
      ![s.offset, s.length, s.radius].every(Number.isFinite) ||
      Math.abs(s.offset - reach) > 1e-5 ||
      s.length <= 0 ||
      s.radius <= 0 ||
      s.radius > arm.r
    )
      return [arm]
    reach += s.length
    widest = Math.max(widest, s.radius)
    const b = arm.b.clone().addScaledVector(arm.flat, -s.offset)
    const a = arm.b.clone().addScaledVector(arm.flat, -reach)
    pieces.push({ a, b, u: b.clone().sub(a), flat: arm.flat, r: s.radius })
  }
  return Math.abs(reach - length) < 1e-5 && widest === arm.r ? pieces : [arm]
}
export function swivelPair(requests: Requests, banks: RouteBank[], scene: RouteScene, tools: SwivelTools) {
  fitGpuHoses(requests, banks, scene, tools)
  const { point, skeleton, inspect, clearanceTest, boxGap, valid, parse } = tools
  const bundles = new Map<string | undefined, number[]>()
  for (const [i, s] of requests.entries()) {
    const h = s?.h,
      v = h?.swivel
    if (
      !h?.bundle ||
      !['hose', 'gpu-hose'].includes(h.kind) ||
      !v ||
      !valid(v.axis) ||
      !valid(v.pivot) ||
      Math.abs(point(v.axis).length() - 1) > 0.001 ||
      ![v.min, v.max, v.radius].every(Number.isFinite) ||
      !(
        v.min >= -180 &&
        v.min <= 0 &&
        v.max >= 0 &&
        v.max <= 180 &&
        v.radius >= h.radius &&
        v.radius <= 50
      ) ||
      !h.fromOwner ||
      !Array.isArray(v.parts) ||
      v.parts.length > 8 ||
      v.parts.some((id) => typeof id !== 'string' || !id) ||
      !v.parts.includes(h.fromOwner)
    )
      continue
    const group = bundles.get(h.bundle) || []
    group.push(i)
    bundles.set(h.bundle, group)
  }
  for (const ids of bundles.values()) {
    if (ids.length !== 2) continue
    const [a, b] = ids.map((i) => banks[i])
    if (!a || !b) continue
    if (a.choices.some((x) => b.choices.some((y) => clearanceTest(x.segments, y.segments)))) continue
    const owners = ids.map((i) => requests[i]!.h.fromOwner)
    const room = { ...scene, obstacles: scene.obstacles.filter((o) => !owners.includes(o.port)) }
    const spigot = twinBearing(
      ids.map((i) => requests[i]!.h),
      room.obstacles,
    )
    const pose = (request: RouteSpec, angle: number) => {
      const { h } = request,
        { swivel: v } = h
      if (!v) return null
      const pivot = point(v.pivot),
        axis = point(v.axis).normalize()
      if (!Number.isFinite(angle) || angle < v.min || angle > v.max) return null
      const turn = (x: Vector3) => x.applyAxisAngle(axis, (angle * Math.PI) / 180)
      const tip = turn(point(h.from).sub(pivot)).add(pivot)
      const u = tip.clone().sub(pivot)
      if (u.length() < v.radius || u.length() > 150) return null
      const arm = { a: pivot, b: tip, u, r: v.radius, flat: u.clone().normalize() }
      // A circumscribed elbow can overlap the seat at the fixed
      // bearing. Never deepen that contact or allow a new one.
      const rest = { ...arm, b: point(h.from), u: point(h.from).sub(pivot), flat: point(h.fromAxis) }
      const sections = steppedArm(arm, h.inletCollar)
      const original = steppedArm(rest, h.inletCollar)
      if (
        room.obstacles.some((o) => {
          if (
            o.bearing === h.fromOwner &&
            v.pivot.every((x, i) => x >= o.min[i]! - 0.02 && x <= o.max[i]! + 0.02)
          )
            return false
          return sections.some((piece, i) => {
            // The common stop plate encloses the rotating stem. Only the
            // original seating sections can engage that one plate. Keep
            // the outer ferrule, hose and every neighbouring solid active.
            if (o === spigot && i > 0 && original[i]) {
              const { a, r } = original[i]
              const gap = map3(a.toArray(), (x, j) => Math.max(o.min[j] - x, x - o.max[j], 0))
              if (Math.hypot(...gap) < r) return false
            }
            const d = boxGap(piece, o)
            return d < -0.0001 && (d < -0.15 || d < boxGap(original[i] || rest, o) - 0.0001)
          })
        })
      )
        return null
      const spec = parse({
        ...h,
        from: tip.toArray(),
        fromAxis: turn(point(h.fromAxis)).toArray(),
        swivelAngle: angle,
      })
      if (!spec) return null
      spec.guides = request.guides
      spec.arm = arm
      return spec
    }
    const options = ids.map((i) => {
      const { swivel: v } = requests[i]!.h
      if (!v) return []
      const angles = new Set([0, v.min, v.max])
      for (const sign of [1, -1])
        for (const n of [
          4, 8, 12, 16, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 85, 90, 110, 130, 150, 170,
        ]) {
          if (n * sign >= v.min && n * sign <= v.max) angles.add(n * sign)
        }
      const options: RouteCandidate[] = []
      for (const angle of angles) {
        if (options.length >= 256) break
        const spec = pose(requests[i]!, angle)
        if (!spec) continue
        swing(spec, room, skeleton, (curve) => {
          const c = inspect(curve, spec, room, () => null)
          if (c) options.push(c)
          return options.length >= 256
        })
      }
      return options
    })
    const pairs: { x: RouteCandidate; y: RouteCandidate; score: number }[] = []
    for (const x of options[0]!)
      for (const y of options[1]!) {
        if (clearanceTest(x.segments, y.segments)) {
          const cost = (q: RouteCandidate) =>
            Math.abs(q.spec.h.swivelAngle ?? 0) + 10 * q.turn + 4 / Math.max(0.05, q.wall)
          pairs.push({ x, y, score: cost(x) + cost(y) })
        }
      }
    if (!pairs.length) {
      if (room.bounds && room.separateWires) fitLoop(ids, requests, banks, room, pose, tools)
      if (room.bounds && requests[ids[0]!]!.h.kind === 'hose')
        fitCpuHoses(ids, requests, banks, room, pose, tools)
      continue
    }
    pairs.sort((a, b) => a.score - b.score)
    for (const [bank, key] of [
      [a, 'x'],
      [b, 'y'],
    ] as const) {
      bank.choices = [...new Set(pairs.map((p) => p[key]))].slice(0, 32)
      bank.terminal = true
      bank.freeChoices = bank.choices
    }
  }
}
