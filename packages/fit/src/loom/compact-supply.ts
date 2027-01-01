import { map3 } from '../axes.ts'
import type { Barrier } from '../routes.ts'
import type {
  Wire,
  RoutingWorld,
  Conductor,
  Installation,
  InstalledWire,
  CommitWire,
  ValidateWires,
  Triple,
  Plug,
} from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { gpuShell, gpuWireRadius, localBasis, modelCoreDiameter } from '../conductors.ts'
import { V, wires } from './native.ts'
import { curve, movingScan, settle } from './corridor.ts'
import { norm, chains } from './contact.ts'
import { resample } from './relax.ts'
import { gpuClearances, plainGpuLead } from './flat-exit.ts'
import { reroute, shiftNeighbor } from './repack.ts'

type Stop = [Triple, Triple, number, number?]
type Lead = Wire & { plugs: [Plug, Plug]; fromStraight: number; toStraight: number }
const along = (p: Triple, a: Triple, t: number) => map3(p, (n, i) => n + t * a[i])
const near = (p: Triple | undefined, q: Triple | undefined) =>
  p?.length === 3 && q?.length === 3 && norm(p, q) < 0.0001
const down: Triple = [0, -1, 0],
  front: Triple = [1, 0, 0],
  out: Triple = [0, 0, 1]
const fixed = (h: Wire) =>
  h.boot ||
  h.factoryRoute ||
  h.factoryHarness ||
  h.joint ||
  h.fixed?.length ||
  h.terminal ||
  h.unavailable ||
  h.requiredWindow ||
  h.deviceGuide ||
  h.lightChain ||
  h.elbow ||
  h.sourceElbow

// This orientation has the PSU above the board, sockets facing the front
// fan. The card faces the opposite chamber, or an accessory faces the lid.
// Identify an actual fan-size slab, never an assumed hole at a fixed point.
function corridor(world: RoutingWorld, h: Wire) {
  const gpu = h.family === 'gpu'
  if (
    !h.installed ||
    !world.bounds?.min ||
    !world.bounds?.max ||
    !Array.isArray(world.obstacles) ||
    fixed(h) ||
    h.kind !== 'wire' ||
    !h.psuPort ||
    h.commonPlug ||
    h.bundle ||
    !near(h.fromAxis, front) ||
    !near(h.plugs?.[0]?.up, down) ||
    world.freeRoute ||
    !world.tray ||
    !Number.isFinite(world.tray.plane)
  )
    return
  if (gpu) {
    if (
      h.cores !== 16 ||
      !plainGpuLead(h) ||
      !near(h.toAxis, down) ||
      !near(h.plugs[1].up, out) ||
      !(h.to[2] < world.tray.plane && h.from[2] > world.tray.plane)
    )
      return
  } else {
    if (
      h.family !== 'pcie' ||
      h.cores !== 6 ||
      h.termination !== 'pcie6' ||
      h.plugs?.length !== 2 ||
      h.plugs[0]?.pins !== 8 ||
      h.plugs[1]?.pins !== 6 ||
      !near(h.toAxis, out) ||
      !near(h.plugs[1].up, down) ||
      !h.housingSource?.startsWith?.('https://') ||
      (h.strandDiameter ?? 0) > modelCoreDiameter(h.cores) ||
      !h.from ||
      !h.to ||
      !((h.fromStraight ?? 0) > 0 && (h.toStraight ?? 0) > 0)
    )
      return
    for (const [i, p] of h.plugs.entries()) {
      const end = i ? 'to' : 'from'
      if (
        p.elbow ||
        p.pitch !== 4.2 ||
        !(p.depth > 0) ||
        !near(end === 'to' ? h.toAxis : h.fromAxis, p.axis) ||
        !p.at ||
        !near(h[end], along(p.at, p.axis, p.depth))
      )
        return
    }
  }
  if (
    !world.obstacles.some(
      (o) =>
        o.host === 'psu' &&
        Math.abs(o.max[0] - h.plugs![0]!.at[0]) < 2 &&
        o.min[1] < h.from[1] &&
        o.max[1] > h.from[1],
    )
  )
    return
  return world.obstacles.find(({ min: a, max: b }) => {
    const diameter = b[1] - a[1]
    return (
      diameter >= 90 &&
      diameter <= 200 &&
      Math.abs(diameter - b[2] + a[2]) < 1 &&
      b[0] - a[0] >= 10 &&
      b[0] - a[0] <= 40 &&
      a[0] > h.from[0] &&
      b[1] < h.from[1] &&
      a[1] > h.to[1] - 2 &&
      Math.abs(a[1] - h.to[1]) < diameter / 4
    )
  })
}

// A virtual cross section after the turn starts the free span. Rotate
// both rows around the broad pin axis; concentric cores keep their pitch.
// Restore the entire straight run, each arc and the rendered housing tail
// before testing the result against the original sockets and neighbours.
function turn(h: Lead, line: Lead, j: 0 | 1, degrees: number, R: number, rim = false) {
  const key = j ? 'to' : 'from',
    angle = (degrees * Math.PI) / 180,
    p = h.plugs[j],
    base = new V(...h[key]),
    s = j ? h.toStraight : h.fromStraight
  const { x, y, z } = localBasis(p)
  const point = (a: number, b: number) => base.clone().addScaledVector(z, a).addScaledVector(y, b)
  // At a side-facing 2x3 plug the rows narrow during the bend. For
  // a gap beside a fan, gather the columns too, keeping 2.1 mm centres
  // through the gap. Otherwise ease the rows back to full pitch.
  // No crimp, first tangent or specified straight length is moved.
  const pack = rim ? 0.5 : j && h.cores === 6 ? 0.6 : 1
  const at = (t: number, b = 0) =>
    point(s + (R - b * pack) * Math.sin(t), R + b * (1 - pack) - (R - b * pack) * Math.cos(t))
  const up = y.clone().multiplyScalar(Math.cos(angle)).addScaledVector(z, -Math.sin(angle)),
    axis = z.clone().multiplyScalar(Math.cos(angle)).addScaledVector(y, Math.sin(angle))
  const tuck = rim ? 0 : 1,
    bridge = rim ? 12 : 12.5
  const end = pack === 1 ? at(angle) : point(s + R - tuck, R + bridge)
  line[key] = end.toArray()
  if (j) line.toStraight = 5
  else line.fromStraight = 5
  if (j) line.toAxis = axis.toArray()
  else line.fromAxis = axis.toArray()
  line.plugs[j] = { ...p, axis: axis.toArray(), up: up.toArray() }
  // Only the virtual section uses this pitch. Recover each pin offset
  // before restoring the straight run and the arc at the real housing.
  const scale = rim ? pack : 1
  if (rim) line.plugs[j].pitch = (p.pitch ?? 4.2) * scale
  return (t: Conductor) => {
    const delta = new V(...(j ? t.p.at(-1)! : t.p[0]!)).sub(end),
      a = delta.dot(x) / scale,
      b = delta.dot(up) / scale
    const q: Triple[] = [],
      n = Math.ceil(s / 1.5),
      m = Math.ceil((R * angle) / 1.1)
    for (let l = 0; l <= n; l++)
      q.push(
        point((l * s) / n, b)
          .addScaledVector(x, a)
          .toArray(),
      )
    for (let l = 1; l < m; l++)
      q.push(
        at((l * angle) / m, b)
          .addScaledVector(x, a)
          .toArray(),
      )
    if (pack < 1) {
      const remaining = (1 - pack) * b
      for (let l = 0; l < 12; l++) {
        const u = l / 12,
          ease = u * u * (3 - 2 * u)
        q.push(
          point(
            s + R - b * pack - (rim ? 0 : remaining + tuck) * ease,
            R + remaining + (bridge - remaining) * u,
          )
            .addScaledVector(x, a * (1 - (1 - scale) * ease))
            .toArray(),
        )
      }
    }
    if (h.cores === 16) t[j ? 'tail' : 'lead'] = along(q[0]!, p.axis, gpuShell(p.depth) - p.depth - 0.16)
    t.p = j ? t.p.concat(q.reverse()) : q.concat(t.p)
  }
}

// Tangents and handle lengths are guides, in mm. Only the rigid frame,
// installed hardware, individual wires and bend checks determine a fit.
function span(stops: Stop[]) {
  const points: Triple[] = []
  for (let j = 1; j < stops.length; j++) {
    const [a, da, sa, t] = stops[j - 1]!,
      [b, db, sb] = stops[j]!
    const c = along(a, da, t ?? sa),
      d = along(b, db, -sb)
    for (let i = 0; i < 32; i++) {
      const u = i / 32,
        v = 1 - u
      points.push(map3(a, (x, k) => x * v ** 3 + 3 * c[k] * u * v * v + 3 * d[k] * u * u * v + b[k] * u ** 3))
    }
  }
  points.push(stops.at(-1)![0]!)
  const p = resample(points, 1.5)
  p[1]! = along(p[0]!, stops[0]![1], norm(p[0]!, p[1]!))
  p[p.length - 2] = along(p.at(-1)!, stops.at(-1)![1]!, -norm(p.at(-1)!, p.at(-2)!))
  return curve(p)
}

// A fan in the transverse plane must actually cover the connector's
// return. This admits small blowers as well as a single large axial fan.
function transverseFan(world: RoutingWorld, h: Wire) {
  const bounds = world.bounds
  if (!bounds) return
  return world.obstacles?.find(({ min, max }) => {
    const size = max[0] - min[0]
    return (
      min[1] < bounds.min[1] + 10 &&
      max[1] < h.to[1] &&
      min[0] < h.to[0] + h.radius &&
      max[0] > h.to[0] - h.radius &&
      min[2] < h.to[2] &&
      max[2] > h.to[2] &&
      Math.abs(size - (max[2] - min[2])) < 1 &&
      size >= 40 &&
      size <= 200 &&
      max[1] - min[1] >= 10 &&
      max[1] - min[1] <= 40
    )
  })
}

// When there is no room for a concentric return, stagger the two 3 mm
// power rows by half a pitch relative to one another. This lets the
// jackets nest without changing a crimp, the straight exit or any OD.
// The sense wires are thinner and take the innermost arc.
const reverseOuter = 11.2
const reverseCenter = 10.5
function reverseTurn(h: Lead, g: Lead) {
  const start = h.to[1] - h.toStraight
  g.to = [h.to[0], start - reverseCenter, h.to[2] - 13]
  g.toAxis = [0, 0, -1]
  g.toStraight = 5
  g.plugs[1] = { ...h.plugs[1], axis: g.toAxis, up: down }
  const arcs = new Map<Conductor, Triple[]>()
  return {
    prepare(t: Conductor) {
      const end = t.p.at(-1)!,
        x = end[0],
        row = g.to[1] - end[1],
        z = h.to[2] + row
      const radius = row > 0 ? reverseOuter : row < -2 ? 7.2 : 9.85
      const shift = row < -2 ? 0 : Math.sign(row) * 0.75
      const q: Triple[] = [],
        n = Math.ceil(h.toStraight / 1.5)
      for (let j = 0; j <= n; j++) q.push([x, h.to[1] - (h.toStraight * j) / n, z])
      for (let j = 1; j <= 18; j++) {
        const a = (j * Math.PI) / 36
        q.push([x + shift * Math.sin(a) ** 2, start - radius * Math.sin(a), z - radius * (1 - Math.cos(a))])
      }
      // Keep the same sample count for every row so the mean path ends
      // at the connector plane even though the arcs have different radii.
      const bridge = q.at(-1)![2]! - g.to[2]
      for (let j: 0 | 1 | 2 = 1; j < 3; j++)
        q.push([x + shift, start - radius, z - radius - (bridge * j) / 3])
      arcs.set(t, q)
      // Give the free span its actual end section before relaxing it.
      for (let j = 0; j < Math.min(10, t.p.length); j++) {
        const v = t.p.at(-1 - j)!,
          u = 1 - j / 10,
          ease = u * u * (3 - 2 * u)
        v[0] += shift * ease
        v[1] += (reverseCenter + row - radius) * ease
      }
    },
    restore(t: Conductor) {
      const q = arcs.get(t)!
      const depth = h.plugs[1].depth
      t.tail = along(q[0]!, h.toAxis, gpuShell(depth) - depth - 0.16)
      t.p = t.p.concat(q.reverse())
    },
  }
}

function seed(h: Lead, fan: Barrier, world: RoutingWorld, reverse?: Barrier, roof?: Barrier) {
  const gpu = h.cores === 16
  // A transverse fan can occupy the span across the card. Keep the
  // crossing on its inner face and make the return beside its outer rim.
  const rim = !gpu && roof
  const floor = rim ? rim.max[1] + Math.min(8, (h.to[1] - rim.max[1]) / 2) : world.bounds!.min[1] + 6
  const g: Lead = { ...h, plugs: [h.plugs[0], h.plugs[1]] }
  const head = turn(h, g, 0, gpu ? 150 : 146, gpu ? 14 : 11)
  const stagger = reverse && reverseTurn(h, g)
  const tail = stagger ? stagger.restore : turn(h, g, 1, 90, gpu ? 16 : rim ? 10.5 : 10.3, !!rim)
  const x = fan.min[0] - h.radius - 2
  const bottom = fan.min[1],
    top = fan.max[1],
    side = fan.max[2]
  const approach: Stop[] = gpu
    ? [
        [[x, top - 16, side - 12], down, 17, 47],
        [[x, bottom + 8, side - 8], down, 39, 26],
      ]
    : [
        [[x, top - 18, h.from[2] + 2.5], down, 17, 47],
        [[x, bottom + 4, h.from[2] + 8.5], down, 39, 20],
        [[x - 28, h.to[1] - 8.5, h.from[2] - 16.5], [-0.9, -0.44, 0], 18, 14],
        [[x - 44, floor, h.from[2] - 13], [-1, 0, 0], 14, rim ? 25 : 28],
      ]
  if (reverse) {
    // Pass ahead of the fan, then return on the card side of the tray.
    const ahead = Math.max(x + 17, reverse.max[0] + h.radius + 2)
    approach.push(
      [[ahead, bottom - 31, side - 36], [0.1, 0, -1], 26, 28],
      [[ahead, bottom - 28, world.tray!.plane - 8], [0, 0.1, -1], 20, 17],
      [[ahead - 4, g.to[1] + 8, g.to[2]], [-0.45, 0, -0.9], 7, 12],
      [[(g.to[0] + ahead - 4) / 2, g.to[1] + 5, g.to[2] - 14], [-1, 0, 0], 9, 10],
    )
  } else if (gpu) {
    approach.push([[x - 7, g.to[1] + 4, side - 31], [-0.35, 0, -0.94], 23, 20])
  } else if (rim) {
    approach.push(
      [[h.to[0] + 57, floor, h.to[2] - 10], [-0.6, 0, 0.8], 22, 14],
      [[h.to[0] + 37, floor - 2, g.to[2]], [-0.8, -0.6, 0], 13, 12],
      [[h.to[0] + 15, g.to[1] - 14, g.to[2]], [-1, 0, 0], 11, 8.5],
    )
  } else {
    approach.push([[h.to[0] + 28, floor, h.to[2] - 28], [-0.98, 0, 0.2], 26, 20])
  }
  const handle = reverse ? 10 : gpu ? 18 : rim ? 8.5 : 13
  const path = span([[g.from, g.fromAxis, 10], ...approach, [g.to, map3(g.toAxis, (a) => -a), handle]])
  const tracks = wires(path, g)
  if (stagger) for (const t of tracks) stagger.prepare(t)
  return { g, head, tail, tracks }
}

function mean(tracks: Conductor[]) {
  return tracks[0]!.p.map((p, j) =>
    map3(p, (_, k) => tracks.reduce((a, t) => a + t.p[j]![k]!, 0) / tracks.length),
  )
}
function fitSpan(trial: Installation, i: number, fan: Barrier, reverse?: Barrier) {
  const old = trial.sol[i]!,
    world = trial.world,
    roof = reverse || transverseFan(world, old.line)
  const { plugs, fromStraight, toStraight } = old.line
  if (!plugs?.[0] || !plugs[1] || !fromStraight || !toStraight) return
  const lead: Lead = { ...old.line, fromStraight, toStraight, plugs: [plugs[0], plugs[1]] }
  const { g, head, tail, tracks } = seed(lead, fan, world, reverse, roof)
  if (tracks.length !== old.line.cores) return
  // Allow another tenth of a millimetre at the fan face while shaping
  // the free span. The final checks use the unmodified assembly.
  let search = trial
  if (roof) {
    const obstacles = world.obstacles!.map((o) => (o === roof ? { ...o, max: along(o.max, down, -0.1) } : o))
    search = { ...trial, world: { ...world, obstacles } }
  }
  const result = settle({ h: g, i, ...movingScan(search, i) }, tracks, false, 120)
  for (const t of tracks) {
    head(t)
    tail(t)
  }
  trial.sol[i]! = { ...old, tracks, center: mean(tracks) }
  return result
}
function place(
  d: Installation,
  i: number,
  fan: Barrier,
  validate: ValidateWires,
  commit: CommitWire,
  reverse?: Barrier,
) {
  const h = d.sol[i]!.line
  const trial = { ...d, sol: d.sol.slice() }
  if (reverse && h.to[1] - h.toStraight! - reverse.max[1] < reverseOuter + gpuWireRadius(0)) {
    // A custom lead can start its bend closer to the shell. Keep the
    // plug and both exit datums. cableFit reports the actual axial run.
    if (d.world.gpuCable !== 'custom' || h.exitGuide) return
    const toStraight = h.to[1] - reverse.max[1] - reverseCenter - h.radius
    if (!(toStraight > 0)) return
    trial.sol[i]! = { ...d.sol[i]!, line: { ...h, toStraight } }
  }
  const result = fitSpan(trial, i, fan, reverse)
  if (!result) return
  const moved = new Set<number>()
  validate(trial, i, moved)
  if ((!result.good && !moved.size) || moved.size > 2) return
  for (const k of moved) {
    const o = d.sol[k]!
    if (
      !o.report.ok ||
      o.line.family !== 'atx' ||
      fixed(o.line) ||
      o.report.joint ||
      o.report.elbow ||
      o.report.sourceElbow ||
      o.report.factoryRoute ||
      o.line.kind !== 'wire' ||
      o.tracks.length !== o.line.cores
    )
      return
    if (!shiftNeighbor(trial, k, o) && !reroute(trial, k, o)) return
    if (trial.sol[k]!.tracks.length !== o.tracks.length) return
  }
  // No obstruction was removed from the search. A failed initial pass
  // can only be rescued by moving the exact obstructing lead and
  // rechecking the full, restored wire against the updated scene.
  if (!result.good && !fitSpan(trial, i, fan, reverse)?.good) return
  const issues = validate(trial)
  if (issues.has(i) || [...moved].some((k) => issues.has(k))) return
  const ws = chains([trial.sol[i]!])
  for (const w of ws) {
    w.line = i
    w.id += 10000
  }
  if (
    movingScan(trial, i)
      .scan(ws, 0.001)
      .some((c) => c.gap < -0.0001)
  )
    return
  for (const k of moved) commit(k, { ...trial.sol[k]!, center: mean(trial.sol[k]!.tracks) })
  commit(i, trial.sol[i]!)
  const report = d.sol[i]!.report
  delete report.blockedConnector
  delete report.exitWall
  if (h.housingSource) report.housingSource = h.housingSource
  report.routeLabel = reverse
    ? '从顶扇前端绕至显卡侧回接（空间推算）'
    : h.cores === 16
      ? '沿前扇内框下行，经卡底换面（空间推算）'
      : '沿前扇内框与扩展卡底边回接（空间推算）'
  return true
}

// A local fan face is a hard limit only when a central power wire cannot
// reach any edge before turning parallel. Use the same shell, straight
// run and core limit as the wall check, solely to explain a failed fit.
function describeBlock(world: RoutingWorld, { line: h, report }: InstalledWire, roof: Barrier) {
  if (!roof.label || !world.bounds) return
  const min: Triple = [...world.bounds.min]
  min[1] = roof.max[1]
  const space = gpuClearances(h, { ...world.bounds, min }, []).find(
    (s) => s.end === 'to' && s.axis === 1 && s.short > 0,
  )
  if (!space) return
  // Central power pins sit 1.5 mm either side of each axis.
  const reach = space.need + 1.5
  if (([0, 2] as const).some((k) => h.to[k] - roof.min[k] < reach || roof.max[k] - h.to[k] < reach)) return
  report.exitSpace = { ...space, obstacle: roof.label }
  report.reason =
    '显卡端朝向' +
    roof.label +
    '，保留直出段后，单芯弯折净空估算还差约 ' +
    Math.max(0.1, Math.round(space.short * 10) / 10) +
    ' mm'
}

export function compactSupply(d: Installation, validate: ValidateWires, commit: CommitWire) {
  for (const [i, entry] of d.sol.entries()) {
    if (
      entry.report.ok ||
      !entry.report.exitWall ||
      !entry.report.blockedConnector ||
      entry.report.unassessed
    )
      continue
    const fan = corridor(d.world, entry.line)
    if (!fan || place(d, i, fan, validate, commit)) continue
    if (entry.line.cores === 16) {
      const roof = transverseFan(d.world, entry.line)
      if (roof && !place(d, i, fan, validate, commit, roof)) describeBlock(d.world, entry, roof)
    }
  }
}
