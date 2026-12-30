// SPDX-License-Identifier: AGPL-3.0-only
import { gpuShell, localBasis, modelCoreDiameter } from '../conductors.js'
import { V, wires } from './native.js'
import { curve, movingScan, settle } from './corridor.js'
import { norm, chains } from './contact.js'
import { resample } from './relax.js'
import { plainGpuLead } from './flat-exit.js'
import { reroute, shiftNeighbor } from './repack.js'

const along = (p, a, t) => p.map((n, i) => n + t * a[i])
const near = (p, q) => p?.length === 3 && q?.length === 3 && norm(p, q) < 0.0001
const down = [0, -1, 0],
  front = [1, 0, 0],
  out = [0, 0, 1]
const fixed = (h) =>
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
function corridor(world, h) {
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
    !Number.isFinite(world.tray?.plane)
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
      h.plugs[0].pins !== 8 ||
      h.plugs[1]?.pins !== 6 ||
      !near(h.toAxis, out) ||
      !near(h.plugs[1].up, down) ||
      !h.housingSource?.startsWith?.('https://') ||
      h.strandDiameter > modelCoreDiameter(h.cores) ||
      !h.from ||
      !h.to ||
      !(h.fromStraight > 0 && h.toStraight > 0)
    )
      return
    for (const [i, p] of h.plugs.entries()) {
      const end = i ? 'to' : 'from'
      if (
        p.elbow ||
        p.pitch !== 4.2 ||
        !(p.depth > 0) ||
        !near(h[end + 'Axis'], p.axis) ||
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
        Math.abs(o.max[0] - h.plugs[0].at[0]) < 2 &&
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
function turn(h, line, j, degrees, R) {
  const key = j ? 'to' : 'from',
    angle = (degrees * Math.PI) / 180,
    p = h.plugs[j],
    base = new V(...h[key]),
    s = h[key + 'Straight']
  const { x, y, z } = localBasis(p)
  const point = (a, b) => base.clone().addScaledVector(z, a).addScaledVector(y, b)
  // On a side-facing 2x3 plug the two rows can narrow from 4.2 to
  // 2.52 mm centres during the turn. Both still exceed the wire OD.
  // Ease the rows back to full pitch while moving away from the lid.
  // No crimp, first tangent or specified straight length is moved.
  const pack = j && h.cores === 6 ? 0.6 : 1
  const at = (t, b = 0) =>
    point(s + (R - b * pack) * Math.sin(t), R + b * (1 - pack) - (R - b * pack) * Math.cos(t))
  const up = y.clone().multiplyScalar(Math.cos(angle)).addScaledVector(z, -Math.sin(angle)),
    axis = z.clone().multiplyScalar(Math.cos(angle)).addScaledVector(y, Math.sin(angle))
  const tuck = 1,
    bridge = 12.5
  const end = pack === 1 ? at(angle) : point(s + R - tuck, R + bridge)
  line[key] = end.toArray()
  line[key + 'Straight'] = 5
  line[key + 'Axis'] = axis.toArray()
  line.plugs[j] = { ...p, axis: axis.toArray(), up: up.toArray() }
  return (t) => {
    const delta = new V(...(j ? t.p.at(-1) : t.p[0])).sub(end),
      a = delta.dot(x),
      b = delta.dot(up)
    const q = [],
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
          point(s + R - b * pack - (remaining + tuck) * ease, R + remaining + (bridge - remaining) * u)
            .addScaledVector(x, a)
            .toArray(),
        )
      }
    }
    if (h.cores === 16) t[j ? 'tail' : 'lead'] = along(q[0], p.axis, gpuShell(p.depth) - p.depth - 0.16)
    t.p = j ? t.p.concat(q.reverse()) : q.concat(t.p)
  }
}

// Tangents and handle lengths are guides, in mm. Only the rigid frame,
// installed hardware, individual wires and bend checks determine a fit.
function span(stops) {
  const points = []
  for (let j = 1; j < stops.length; j++) {
    const [a, da, sa, t] = stops[j - 1],
      [b, db, sb] = stops[j]
    const c = along(a, da, t ?? sa),
      d = along(b, db, -sb)
    for (let i = 0; i < 32; i++) {
      const u = i / 32,
        v = 1 - u
      points.push(a.map((x, k) => x * v ** 3 + 3 * c[k] * u * v * v + 3 * d[k] * u * u * v + b[k] * u ** 3))
    }
  }
  points.push(stops.at(-1)[0])
  const p = resample(points, 1.5)
  p[1] = along(p[0], stops[0][1], norm(p[0], p[1]))
  p[p.length - 2] = along(p.at(-1), stops.at(-1)[1], -norm(p.at(-1), p.at(-2)))
  return curve(p)
}

function seed(h, fan, floor) {
  const gpu = h.cores === 16
  const g = { ...h, plugs: h.plugs.slice() }
  const head = turn(h, g, 0, gpu ? 150 : 146, gpu ? 14 : 11)
  const tail = turn(h, g, 1, 90, gpu ? 16 : 10.3)
  const x = fan.min[0] - h.radius - 2
  const bottom = fan.min[1],
    top = fan.max[1],
    side = fan.max[2]
  const approach = gpu
    ? [
        [[x, top - 16, side - 12], down, 17, 47],
        [[x, bottom + 8, side - 8], down, 39, 26],
        [[x - 7, g.to[1] + 4, side - 31], [-0.35, 0, -0.94], 23, 20],
      ]
    : [
        [[x, top - 18, h.from[2] + 2.5], down, 17, 47],
        [[x, bottom + 4, h.from[2] + 8.5], down, 39, 20],
        [[x - 28, h.to[1] - 8.5, h.from[2] - 16.5], [-0.9, -0.44, 0], 18, 14],
        [[x - 44, floor, h.from[2] - 13], [-1, 0, 0], 14, 28],
        [[h.to[0] + 28, floor, h.to[2] - 28], [-0.98, 0, 0.2], 26, 20],
      ]
  const path = span([[g.from, g.fromAxis, 10], ...approach, [g.to, g.toAxis.map((a) => -a), gpu ? 18 : 13]])
  return { g, head, tail, tracks: wires(path, g) }
}

function mean(tracks) {
  return tracks[0].p.map((p, j) => p.map((_, k) => tracks.reduce((a, t) => a + t.p[j][k], 0) / tracks.length))
}
function place(d, i, fan, validate, commit) {
  const old = d.sol[i],
    h = old.line
  const { g, head, tail, tracks } = seed(h, fan, d.world.bounds.min[1] + 6)
  if (tracks.length !== h.cores) return
  const trial = { ...d, sol: d.sol.slice() }
  const result = settle({ h: g, i, ...movingScan(trial, i) }, tracks, false, 120)
  for (const t of tracks) {
    head(t)
    tail(t)
  }
  trial.sol[i] = { ...old, tracks, center: mean(tracks) }
  const moved = new Set()
  validate(trial, i, moved)
  if ((!result.good && !moved.size) || moved.size > 2) return
  for (const k of moved) {
    const o = d.sol[k]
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
    if (trial.sol[k].tracks.length !== o.tracks.length) return
  }
  // No obstruction was removed from the search. A failed initial pass
  // can only be rescued by moving the exact obstructing lead and
  // rechecking the full, restored wire against the updated scene.
  const issues = validate(trial)
  if (issues.has(i) || [...moved].some((k) => issues.has(k))) return
  const ws = chains([trial.sol[i]])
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
  for (const k of moved) commit(k, { ...trial.sol[k], center: mean(trial.sol[k].tracks) })
  commit(i, trial.sol[i])
  const report = d.sol[i].report
  delete report.blockedConnector
  delete report.exitWall
  if (h.housingSource) report.housingSource = h.housingSource
  report.routeLabel =
    h.cores === 16 ? '沿前扇内框下行，经卡底换面（空间推算）' : '沿前扇内框与扩展卡底边回接（空间推算）'
}

export function compactSupply(d, validate, commit) {
  for (const [i, entry] of d.sol.entries()) {
    if (
      entry.report.ok ||
      !entry.report.exitWall ||
      !entry.report.blockedConnector ||
      entry.report.unassessed
    )
      continue
    const fan = corridor(d.world, entry.line)
    if (fan) place(d, i, fan, validate, commit)
  }
}
