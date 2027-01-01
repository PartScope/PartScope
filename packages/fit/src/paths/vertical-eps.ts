import type { Installation } from '../routes.ts'
import type {
  RoutingWorld,
  Wire,
  Barrier,
  ValidateWires,
  CommitWire,
  Triple,
  Pair,
  Bounds,
} from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { withFlexibleCores, modelCoreDiameter } from '../conductors.ts'
import { solveOne } from '../loom/corridor.ts'
import { shiftNeighbor } from '../loom/repack.ts'
import { hits } from '../loom/native.ts'

// SUP-01 manual p.14 shows the separate rear EPS rise. The exact top
// crossing is a geometric option; it is not the stamped window below it.
// Derive it again after any change of the tray or the upper radiator beam.
export function trayEdge(world: RoutingWorld, line: Wire) {
  const [x, y, z] = line.to
  const top = world.tray?.windows?.find((w) => w.owner === 'tray' && w.axis === 2 && w.gate?.at)
  if (!top?.gate || !world.obstacles || Math.abs(top.gate.at[1] - y) > 35) return
  const plane = top.gate.at[2]
  if (z <= plane) return
  const strip = world.obstacles.filter(
    (o) => o.min[0] <= x && o.max[0] >= x && o.min[2] <= plane && o.max[2] >= plane,
  )
  let low = Math.max(...strip.filter((o) => o.owner === 'tray').map((o) => o.max[1]))
  if (!Number.isFinite(low)) return
  for (const o of world.obstacles) {
    if (
      o.owner === 'tray' &&
      o.min[0] <= x &&
      o.max[0] >= x &&
      o.min[1] <= low + 0.01 &&
      o.max[1] > low &&
      o.max[2] >= plane - 5 &&
      o.min[2] < plane
    )
      low = o.max[1]
  }
  const high = Math.min(...strip.filter((o) => o.owner === 'cross' && o.min[1] > low).map((o) => o.min[1]))
  if (!Number.isFinite(high) || high - low < 2 * line.radius + 2) return
  return { low, high, plane }
}

// Reserve a short, socket-sized launch for the EPS wires. A PWM tail
// occupying this volume can move in place, but cannot lose either endpoint
// or a verified opening. Keep every other wire and all solid geometry.
function shiftPwm(trial: Installation, line: Wire) {
  const plug = line.plugs?.[1]
  if (!plug?.size || line.toStraight === undefined || !trial.world.obstacles) return []
  const [x, y, z] = line.to
  const [w, h] = [plug.size[0] / 2, plug.size[1] / 2] as const
  const space: Bounds = { min: [x - w, y - h, z], max: [x + w, y + h, z + line.toStraight + h * 2] }
  const reserved = { ...trial, world: { ...trial.world, obstacles: [...trial.world.obstacles, space] } }
  const moved: number[] = []
  for (const [j, s] of trial.sol.entries()) {
    const a = s.line
    if (
      a.family !== 'pwm' ||
      !s.report.ok ||
      s.tracks.length !== 1 ||
      a.joint ||
      a.terminal ||
      a.factoryHarness ||
      a.boot ||
      a.lightChain ||
      a.fixed?.length ||
      a.slot?.endsWith('/link')
    )
      continue
    if (
      !s.tracks[0]!.p.some((p) =>
        p.every((v, k) => v > space.min[k]! - a.radius && v < space.max[k]! + a.radius),
      )
    )
      continue
    if (shiftNeighbor(reserved, j, s)) moved.push(j)
  }
  return moved
}

// An initially straight conductor with radius of curvature >= R needs
// at least R of normal travel to turn parallel to a wall. Check a complete
// face across the pin grid plus that turn on all sides. Separate adjacent
// solids are only combined when coplanar and continuous. This is diagnostic
// for already failed straight leads; it never rejects a successful layout.
export function epsFaceGap(line: Wire, obstacles: Barrier[]) {
  const p = line?.plugs?.[1]
  if (
    line?.family !== 'eps' ||
    line.cores !== 8 ||
    !line.to ||
    line.toAxis?.[2] !== 1 ||
    !p?.size ||
    Math.abs(p.up?.[1]) !== 1 ||
    p.elbow ||
    line.boot ||
    line.joint ||
    line.minBendRadius ||
    line.maxBendDegPer10 ||
    line.strandDiameter
  )
    return
  const radius = 5 * modelCoreDiameter(line.cores)
  const [x, y, z] = line.to,
    half = p.size[0] / 2 + radius,
    span = p.size[1] / 2 + radius
  const faces = new Map<number, Pair[]>()
  for (const { min, max } of obstacles) {
    const gap = min[2] - z
    if (!(gap > 0 && gap < radius - 0.01 && min[0] <= x - half && max[0] >= x + half)) continue
    if (!faces.has(gap)) faces.set(gap, [])
    faces.get(gap)!.push([min[1], max[1]])
  }
  for (const [gap, intervals] of faces) {
    let end = y - span
    for (const [start, last] of intervals.sort((a, b) => a[0] - b[0])) {
      if (start > end + 0.0001) break
      end = Math.max(end, last)
      if (end >= y + span) return { gap, radius }
    }
  }
}

export function repairVertical(
  d: Installation,
  validate: ValidateWires,
  commit: CommitWire,
  failed: Map<number, string>,
) {
  const { world } = d
  if (world.chassis === 'havn-hs-360-vgpu') {
    for (const { line, report } of d.sol) {
      if (report.ok || report.blockedConnector || report.elbow || line.requiredWindow || line.unavailable)
        continue
      const blocked = epsFaceGap(line, world.obstacles ?? [])
      if (blocked)
        report.reason =
          'EPS 直出净空 ' +
          blocked.gap.toFixed(2) +
          ' mm，小于单芯转弯估算所需的 ' +
          blocked.radius.toFixed(2) +
          ' mm'
    }
    return
  }
  if (world.chassis !== 'lian-li-sup-01' || world.freeRoute) return
  for (const [i, old] of d.sol.entries()) {
    const h = old.line
    if (
      h.family !== 'eps' ||
      h.cores !== 8 ||
      old.report.ok ||
      old.report.blockedConnector ||
      h.unavailable ||
      h.requiredWindow ||
      h.joint ||
      h.boot ||
      h.fixed?.length ||
      !h.to ||
      !h.from ||
      h.toAxis?.[2] !== 1 ||
      h.fromAxis?.[0] !== 1
    )
      continue
    const edge = trayEdge(world, h)
    if (!edge || !world.tray || !world.obstacles || !h.fromStraight) continue
    const [x, , z] = h.to,
      [a, b, e] = h.from
    const gutter = world.tray.channels?.find((g) => g.id === 'spine')?.at
    const deck = world.obstacles.find(
      (o) => o.owner === 'deck' && o.min[0] < a && o.max[0] > a && o.min[1] > b,
    )
    if (!deck || !gutter) continue
    const rail = gutter[2],
      lip = (edge.low + edge.high) / 2,
      slot = deck.min[1] - b
    const r = h.fromStraight
    if (!(slot > r && slot < r * 6)) continue
    const turn = a + 3.6 * r
    const points: Triple[] = [
      [turn, b, e],
      [turn, b + slot * 0.7, e],
      [a - h.radius, b + slot * 0.76, e],
      [a - 1.8 * r, b + slot * 1.55, rail],
      [x, b + slot * 2.8, rail],
      [x, lip, rail],
      [x, lip, edge.plane],
      [x, lip, z + 2 * r],
    ]
    const line = withFlexibleCores(h)
    const trial = { world, sol: d.sol.slice() }
    const moved = shiftPwm(trial, line)
    trial.sol[i]! = { ...old, line }
    const result = solveOne(trial, i, '', { points, count: 1, behindAccess: true, limit: 80 })
    if (!result.success) continue
    const alt = result.solution
    trial.sol[i]! = alt
    if (alt.line !== line || alt.tracks?.length !== line.cores) continue
    const above = alt.tracks.every((t) =>
      t.p.some((v, k) => {
        if (k === 0 || v[2] < edge.plane || t.p[k - 1]![2]! >= edge.plane) return false
        return v[1] > edge.low + t.r && v[1] < edge.high - t.r
      }),
    )
    if (!above) continue
    const check = validate(trial)
    if (check.has(i) || moved.some((j) => check.has(j)) || [...check.keys()].some((j) => !failed.has(j)))
      continue
    for (const j of moved) d.sol[j]!.tracks = trial.sol[j]!.tracks
    commit(i, alt)
    const report = d.sol[i]!.report
    report.through = hits(alt.tracks, world.tray)
    report.routeLabel = 'EPS 沿机尾上行，绕过托盘顶缘（间隙推算）'
    report.routeEvidence = [
      'https://drive.google.com/file/d/1piJiFPyGoaqsKZ9iosAd7vpeGuR_1fFQ/view?usp=sharing#page=14',
    ]
  }
}
