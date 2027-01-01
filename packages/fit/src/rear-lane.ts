import type { RouteSpec, RouteScene, RouteTools, RouteCandidate } from './types.ts'
// An extra turn toward the rear wall can carry an independent panel lead
// under its neighbours before the first wide sweep. Keep the connectors,
// existing tray return and all already selected runs. Units are millimetres.
export function rearLane(
  spec: RouteSpec,
  choices: RouteCandidate[],
  scene: RouteScene,
  locked: RouteCandidate[],
  tools: RouteTools,
) {
  const { skeleton, inspect, clearanceTest, rearTravel, passesThrough } = tools
  const { h, av, bv, ta, tb, minR: r } = spec
  const plane = scene.tray?.plane
  if (
    !scene.separateWires ||
    plane == null ||
    !Number.isFinite(plane) ||
    !scene.bounds ||
    !spec.allowSlack ||
    spec.fitting ||
    spec.exits ||
    h.kind !== 'wire' ||
    h.owner !== 'chassis' ||
    h.usage !== 'chassis' ||
    !h.chassisCircuit ||
    h.cores ||
    h.bundle ||
    h.joint ||
    h.module ||
    h.hub ||
    h.factoryHarness ||
    h.terminal ||
    h.deviceGuide ||
    h.swivel ||
    h.boot ||
    !(r > 0) ||
    Math.abs(ta.z) > 1e-6 ||
    av.z >= plane
  )
    return
  const depth = av.z - scene.bounds.min[2] - h.radius
  if (!(depth > 2 * r)) return
  const variants: RouteCandidate[] = []
  let examined = 0
  outer: for (const route of choices) {
    const p = route.control
    if (route.spec !== spec || !p || p.length < 6 || p[2]!.z >= plane) continue
    if (p[0]!.distanceTo(av) > 1e-6 || p.at(-1)!.distanceTo(bv) > 1e-6) continue
    if (
      p[1]!.clone().sub(av).normalize().dot(ta) < 1 - 1e-6 ||
      p.at(-2)!.clone().sub(bv).normalize().dot(tb) < 1 - 1e-6
    )
      continue
    for (const advance of [1.1, 1.4, 1, 1.8, 2.25, 3]) {
      const turn = av.clone().addScaledVector(ta, advance * r)
      for (const inset of [0.6, 0.3, 1, 0.1, 1.5]) {
        const span = depth - inset * r
        if (span < 2 * r) continue
        if (examined === 180) break outer
        examined++
        const low = turn.clone()
        low.z -= span
        const across = p[2]!.clone()
        across.addScaledVector(ta, ta.dot(low.clone().sub(across)))
        across.z = low.z
        const path = skeleton([av, turn, low, across, ...p.slice(3)], spec)
        if (!path) continue
        const c = inspect(path, spec, scene, () => null)
        if (!c) continue
        if (!locked.every((q) => clearanceTest(c.segments, q.segments))) continue
        c.backRun = rearTravel(c.segments, plane)
        c.guide = spec.guides.find((g) => !g.inactive && passesThrough(c.segments, g.via))
        variants.push(c)
      }
    }
    if (variants.length >= 8) break
  }
  // Prefer clearance up to the wire radius before using the usual score.
  const reserve = (c: RouteCandidate) => Math.min(h.radius, c.wall, c.clearance)
  variants.sort(
    (a, b) => Number(!!b.guide) - Number(!!a.guide) || reserve(b) - reserve(a) || a.score - b.score,
  )
  return variants[0]
}
