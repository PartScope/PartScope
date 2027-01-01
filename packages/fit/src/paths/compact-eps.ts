import type { Installation } from '../routes.ts'
import type { RoutingWorld, Wire, Conductor, ValidateWires, CommitWire, Triple } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { withFlexibleCores } from '../conductors.ts'
import { polylen } from '../loom/contact.ts'
import { solveOne } from '../loom/corridor.ts'

// In a sandwich layout, the space at the PSU end of the motherboard may
// open into both chambers. The lead can cross there before running along
// the board edge. No gate or tie point is inferred from a video of a loom.
export function compactEdge(world: RoutingWorld, h: Wire) {
  if (
    h.family !== 'eps' ||
    h.cores !== 8 ||
    h.kind !== 'wire' ||
    !h.from ||
    !h.to ||
    h.toAxis?.[2] !== 1 ||
    !h.fromAxis ||
    h.requiredWindow ||
    h.fixed?.length ||
    h.factoryHarness ||
    h.factoryRoute ||
    h.joint ||
    h.boot ||
    h.elbow ||
    h.sourceElbow ||
    h.unavailable ||
    world.freeRoute ||
    !world.tray ||
    !Number.isFinite(world.tray.plane) ||
    !world.obstacles ||
    !h.fromStraight ||
    !h.toStraight ||
    !(h.radius > 0 && h.fromStraight > 0 && h.toStraight > 0)
  )
    return
  const plane = world.tray.plane
  if (h.from[2] >= plane || h.to[2] <= plane) return
  // u faces out of the PSU sockets. v points from the board to the PSU.
  const u = h.fromAxis.findIndex((x) => Math.abs(x) > 0.9999)
  if (u !== 0 && u !== 1) return
  const v = u === 0 ? 1 : 0,
    su = Math.sign(h.fromAxis[u]),
    sv = Math.sign(h.from[v] - h.to[v])
  if (!sv) return
  const r = h.radius
  const a = su * h.from[u],
    b = sv * h.from[v],
    z = h.to[2]
  const x = su * h.to[u],
    y = sv * h.to[v]
  const psu = world.obstacles.find(
    (o) =>
      o.host === 'psu' &&
      o.min[v] <= h.from[v] &&
      o.max[v] >= h.from[v] &&
      o.min[2] <= h.from[2] &&
      o.max[2] >= z &&
      o.min[u] < h.to[u] &&
      o.max[u] > h.to[u],
  )
  if (!psu) return
  const face = su > 0 ? psu.max[u] : -psu.min[u]
  const wall = sv > 0 ? psu.min[v] : -psu.max[v]
  if (face >= a || face - x < 6 * r || b - wall < 4 * r || wall <= y) return
  const board = world.obstacles
    .filter(
      (o) =>
        !o.host &&
        Math.abs(o.max[2] - plane) < 0.1 &&
        o.max[2] - o.min[2] >= 0.5 &&
        o.max[2] - o.min[2] <= 3 &&
        o.min[v] < h.to[v] &&
        o.max[v] > h.to[v] &&
        o.min[u] < h.to[u] &&
        o.max[u] > h.to[u] &&
        o.max[u] - o.min[u] >= face - x,
    )
    .sort((p, q) => q.max[u] - q.min[u] - (p.max[u] - p.min[u]))[0]
  if (!board) return
  const edge = sv > 0 ? board.max[v] : -board.min[v]
  if (edge > wall || wall - edge > 5 * r || edge - y > 9 * r) return
  const point = (s: number, t: number, w: number): Triple =>
    u === 0 ? [su * s, sv * t, w] : [sv * t, su * s, w]
  const f = h.from[2],
    bend = a + h.fromStraight + 4 * r,
    turn = wall + 2.5 * r
  const points = [
    point(bend, b, f),
    point(bend, turn, f + r),
    point(a + h.fromStraight, turn, f + 0.45 * (z - f)),
    point(a - 2 * r, turn, z - 2 * r),
    point(a - 3 * r, wall - r, z + h.toStraight),
  ]
  return {
    points: (lift: number) => [...points, point(face - 3.5 * r, edge, z + h.toStraight! + lift)],
    // Every pin must return from the supply side without crossing in
    // front of the expansion area or the cooler to reach the EPS plug.
    crosses: (tracks: Conductor[], checkEdge = false) =>
      tracks.some((t) =>
        t.p.some(
          (p) =>
            p[2] > plane &&
            (sv * p[v] < y - 2 * r || (checkEdge && su * p[u] > x + 5 * r && sv * p[v] < edge - 3 * r)),
        ),
      ),
  }
}

export function dressCompactEps(d: Installation, validate: ValidateWires, commit: CommitWire) {
  for (const [i, old] of d.sol.entries()) {
    if (
      !old.report?.ok ||
      old.report.blockedConnector ||
      old.report.elbow ||
      old.report.sourceElbow ||
      old.report.factoryRoute ||
      old.tracks?.length !== 8
    )
      continue
    const edge = compactEdge(d.world, old.line)
    if (!edge || !edge.crosses(old.tracks, true)) continue
    const line = withFlexibleCores(old.line)
    const longest = Math.max(...old.tracks.map((t) => polylen(t.p)))
    const before = validate(d)
    if (before.has(i)) continue
    if (!line.fromStraight || !line.toStraight) continue
    for (const [seed, lift] of [
      [3, line.fromStraight],
      [5, 0],
      [2, -line.toStraight],
    ] as const) {
      const trial = { world: d.world, sol: d.sol.slice() }
      trial.sol[i] = { ...old, line }
      const result = solveOne(trial, i, '', {
        points: edge.points(lift),
        count: 1,
        seed,
        sag: 0.1,
        limit: 72,
      })
      if (!result.success) continue
      const alt = result.solution
      if (
        alt.line !== line ||
        alt.tracks?.length !== 8 ||
        edge.crosses(alt.tracks) ||
        alt.tracks.some((t) => polylen(t.p) >= longest * 0.85)
      )
        continue
      trial.sol[i] = alt
      const after = validate(trial)
      if (after.has(i) || [...after.keys()].some((j) => !before.has(j))) continue
      commit(i, alt)
      const report = d.sol[i]!.report
      report.routeLabel = 'EPS 绕电源端沿主板边缘回接（间隙推算）'
      report.routeEvidence = []
      break
    }
  }
}
