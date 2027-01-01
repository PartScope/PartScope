import type {
  Requests,
  Barrier,
  RouteSpec,
  RouteScene,
  RouteBank,
  Wire,
  HosePose,
  SwivelTools,
} from './types.ts'
import { adjust, occupied, nearby } from './loop-fit.ts'
import { straightPlugShell } from './power-elbows.ts'
import { parallelSeeds } from './parallel-hoses.ts'

// A dual elbow pedestal is a single physical part containing two parallel
// seats. Only the surveyed swivel pivots may engage that common solid.
export function twinBearing(hoses: Wire[], obstacles: Barrier[]) {
  const [a, b] = hoses
  if (
    hoses.length !== 2 ||
    !a?.bundle ||
    a.bundle !== b?.bundle ||
    !a.swivel ||
    !b.swivel ||
    a.fromOwner === b.fromOwner ||
    !hoses.every((h) => h.kind === 'hose' && h.fromOwner && h.swivel?.parts?.includes(h.fromOwner)) ||
    Math.hypot(...a.swivel.pivot.map((x, i) => x - b.swivel!.pivot[i]!)) <
      a.swivel.radius + b.swivel.radius ||
    Math.abs(a.swivel.axis.reduce((n, x, i) => n + x * b.swivel!.axis[i]!, 0)) < 0.999
  )
    return
  return obstacles.find((o) => {
    if (o.zoneId !== 'spigot') return false
    const inside = (p: number[]) => p.every((x, i) => x >= o.min[i]! && x <= o.max[i]!)
    return hoses.every((h) => inside(h.swivel!.pivot) && !inside(h.from))
  })
}

// Front radiator, hoses above the tray stack. The tray-side fitting gets
// a long, nearly level run. In the plane from the block to that run, find
// the departure length whose filleted path consumes the specified tubing.
// All dimensions are derived from the fittings. No case-specific waypoints.
function* overTray(s: RouteSpec, room: RouteScene, pose: HosePose, tools: SwivelTools) {
  const { av, bv, tb, minR: r, h } = s
  if (!h.swivel) return
  const reach = av.clone().sub(bv).dot(tb)
  if (reach < 3 * r || bv.y < av.y) return
  for (const angle of new Set([h.swivel.min, 0, h.swivel.max])) {
    const a = pose(s, angle)
    if (!a) continue
    for (let j = 1; j <= 56; j++) {
      const u = (j * 0.618033989) % 1,
        v = (j * 0.414213562) % 1
      const z = (j * 0.732050808) % 1,
        y = (j * 0.31662479) % 1
      const p = a.av.clone()
      const q = bv.clone().addScaledVector(tb, reach * (0.305 + v * 0.12))
      q.y -= r * (y * 0.46 - 0.035)
      q.z += r * (z * 0.69 - 0.14)
      const w = bv.clone().addScaledVector(tb, (0.5 + u) * r)
      const points = [a.av, p, q, w, bv]
      const aim = { ...a, minR: r * (1 + 0.03 * u) }
      let lo = 0.84 * r,
        hi = 1.7 * r
      for (let k = 0; k < 13; k++) {
        const m = (lo + hi) / 2
        p.copy(a.av).addScaledVector(a.ta, m)
        if ((tools.skeleton(points, aim, false) ?? 0) > 0) hi = m
        else lo = m
      }
      p.copy(a.av).addScaledVector(a.ta, hi)
      const path = tools.skeleton(points, a)
      if (!path) continue
      const result = tools.inspect(path, a, room, () => null)
      if (result) {
        yield result
        break
      }
    }
  }
}

// A top exit needs a separate lane over the drive trays, a bottom exit
// rounds the graphics card on the side-panel side. These are initial
// control vertices only. adjust() rechecks the exact fillets and lengths.
function* frontSeeds(s: RouteSpec, room: RouteScene, pose: HosePose) {
  const { av, bv, ta, tb, minR: r, h, free } = s
  if (!h.swivel || !room.bounds) return
  const chord = bv.clone().sub(av)
  const aim = Math.sign(ta.clone().applyAxisAngle(ta.clone().fromArray(h.swivel.axis), 1).dot(chord)) || 1
  const angles = [
    0,
    Math.max(h.swivel.min, Math.min(h.swivel.max, aim * 35)),
    h.swivel.min * 0.65,
    h.swivel.max * 0.65,
  ]
  const slack = Math.sqrt(Math.max(0, free ** 2 - chord.lengthSq()))
  const sideways = tb.clone().cross(ta)
  const outer = room.bounds.max[2] - h.radius
  for (let i = 0; i < 8; i++) {
    const u = (i * 0.414213562) % 1,
      v = (i * 0.618033989) % 1,
      w = (i * 0.732050807) % 1
    const angle = angles[i % 4]!
    const t = pose(s, angle)
    if (!t) continue
    const turn = ((angle * Math.PI) / 180) * r
    if (bv.y >= av.y) {
      const A = t.av.clone().addScaledVector(t.ta, r * (0.8 + 0.6 * w))
      const B = bv.clone().addScaledVector(tb, r * (2 + u * 1.2))
      const q = A.clone().lerp(B, 0.66 + 0.2 * v)
      q.y = B.y - r * 0.13
      q.z = A.z + (B.z - A.z) * u
      const p = A.clone().lerp(q, 0.42 + 0.23 * v)
      p.z = A.z + r * (w * 0.8 - 0.4)
      p.y += r * (0.55 + v * 0.5)
      yield [turn, r * (0.85 + 0.65 * w), r * (1.9 + 1.4 * u), ...p.toArray(), ...q.toArray()]
    } else {
      const lead = r * (0.85 + v * 0.9),
        tail = r * (0.65 + u * 1.35)
      const A = t.av.clone().addScaledVector(t.ta, lead)
      const B = bv.clone().addScaledVector(tb, tail)
      const top = Math.min(outer - r * 0.25, Math.max(av.z + 1.2 * r, bv.z, slack * 0.34))
      const side = (i % 2 === 0 ? 1 : -1) * (0.15 + u * 0.19) * slack
      const p = A.clone()
        .lerp(B, 0.24)
        .addScaledVector(sideways, side * 0.64)
      const q = A.clone().lerp(B, 0.58).addScaledVector(sideways, side)
      const wpt = A.clone()
        .lerp(B, 0.83)
        .addScaledVector(sideways, side * 0.48)
      p.z = top
      q.z = top - r * 0.28
      wpt.z = (top + B.z) * 0.56
      yield [turn, lead, tail, ...p.toArray(), ...q.toArray(), ...wpt.toArray()]
    }
  }
}

export function fitCpuHoses(
  ids: number[],
  requests: Requests,
  banks: RouteBank[],
  room: RouteScene,
  pose: HosePose,
  tools: SwivelTools,
) {
  const pair = ids.map((i) => requests[i])
  if (pair.length !== 2 || !pair.every((s) => s != null)) return
  const parallel = pair.every((s) => s.tb.z > 0.999)
  if (
    pair.some(
      (s) =>
        s.h.kind !== 'hose' ||
        !s.h.swivel ||
        s.allowSlack ||
        s.ta.z < 0.999 ||
        (!parallel && s.tb.x > -0.999) ||
        s.minR <= 0 ||
        s.distance > s.h.length + 2 * s.a.distanceTo(s.a.clone().fromArray(s.h.swivel.pivot)),
    )
  )
    return
  const [a, b] = ids.map((i) => banks[i]!)
  if (!a || !b) return
  if (a.choices.some((x) => b.choices.some((y) => tools.clearanceTest(x.segments, y.segments)))) return
  const plugs = requests.flatMap((s) =>
    Array.isArray(s?.h?.plugs) ? s.h.plugs.map(straightPlugShell).filter((x) => x != null) : [],
  )
  if (plugs.length) room = { ...room, obstacles: [...room.obstacles, ...plugs] }
  const near = pair.map((s) => nearby(room, s.h))
  const seeds = pair.map((s, i) =>
    parallel ? [...parallelSeeds(s, pair[1 - i]!, room)] : [...frontSeeds(s, room, pose)],
  )
  for (const i of [0, 1]) {
    const j = 1 - i
    const attempts =
      !parallel && pair[i]!.bv.y >= pair[i]!.av.y
        ? overTray(pair[i]!, room, pose, tools)
        : seeds[i]!.map((seed) => adjust(pair[i]!, room, pose, tools, seed, [], false, near[i])?.result)
            .filter((x) => x != null)
            .slice(0, 2)
    for (const first of attempts) {
      const fixed = [occupied(first)]
      for (const seed of seeds[j]!) {
        const next = adjust(pair[j]!, room, pose, tools, seed, fixed, false, near[j])
        if (!next || !tools.clearanceTest(first.segments, next.result.segments)) continue
        for (const [k, result] of [
          [i, first],
          [j, next.result],
        ] as const) {
          const bank = banks[ids[k]!]!
          bank.terminal = true
          bank.choices = [result, ...bank.choices]
          bank.freeChoices = [result, ...(bank.freeChoices || [])]
        }
        return
      }
    }
  }
}
