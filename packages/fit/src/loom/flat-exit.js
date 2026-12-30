// SPDX-License-Identifier: AGPL-3.0-only
// A plug fixes a grid, not a circular cable. Work in the mating frame and
// carry that grid around the first turn before drawing the wires together.
import { gpuWireRadius, modelCoreDiameter, gpuShell, localBasis, grid } from '../conductors.js'
import { gpuPlugPins } from '../gpu-plug.js'
import { bendLimits } from '../flex.js'
import { V, hits } from './native.js'
import { norm } from './contact.js'
import { solveOne } from './corridor.js'

const vec = (a) => new V(...a)
const pins = (h, p) => (h.cores === 16 ? gpuPlugPins : grid([4, 4], p.pitch || 4.2))
const radius = (h, j) => (h.cores === 16 ? gpuWireRadius(j) : modelCoreDiameter(8) / 2)
const explicit = (h) => h.minBendRadius > 0 || h.maxBendDegPer10 > 0
const coreTurn = (h, r) => Math.max(10 * r, explicit(h) ? bendLimits(h).radius : 0)
const near = (a, b) => Math.abs(a - b) < 1e-4
const point = (a) => a?.length === 3 && a.every(Number.isFinite)

export function plainGpuLead(h) {
  return (
    h?.installed &&
    h.kind === 'wire' &&
    h.family === 'gpu' &&
    h.plugs?.length === 2 &&
    ((h.cores === 16 &&
      (h.termination === 'gpu16' || (!h.termination && h.datumGrade === 'inferred')) &&
      h.plugs[0]?.keyed === true) ||
      (h.cores === 8 && h.termination === 'pcie8' && h.plugs.every((p) => p?.pins === 8))) &&
    !h.boot &&
    !h.commonPlug &&
    !h.terminal &&
    !h.deviceGuide &&
    !h.bundle &&
    !h.joint &&
    !h.fixed?.length &&
    !h.unavailable &&
    !h.factoryHarness &&
    !h.factoryRoute &&
    !h.pseudoTerm &&
    h.plugs.every((p, i) => {
      const key = i ? 'to' : 'from'
      return (
        p &&
        !p.elbow &&
        point(p.at) &&
        point(p.axis) &&
        point(p.up) &&
        point(h[key]) &&
        point(h[key + 'Axis']) &&
        norm(h[key + 'Axis'], p.axis) < 1e-5 &&
        near(vec(p.axis).length(), 1) &&
        near(vec(p.up).length(), 1) &&
        near(vec(p.axis).dot(vec(p.up)), 0) &&
        Number.isFinite(p.depth) &&
        p.depth > 0 &&
        Number.isFinite(h[key + 'Straight']) &&
        h[key + 'Straight'] > 0 &&
        norm(vec(p.at).addScaledVector(vec(p.axis), p.depth).toArray(), h[key]) < 0.001
      )
    })
  )
}

// A twin cable still has one common 12+4 destination. Only report its
// clearance here. It is never eligible for an independent return per half.
function twinExit(h) {
  const p = h?.commonPlug
  if (
    !h?.installed ||
    h.kind !== 'wire' ||
    h.family !== 'gpu' ||
    h.termination !== 'gpu-twin' ||
    !h.bundle ||
    h.unavailable ||
    h.cores !== 8 ||
    !p?.keyed ||
    p.pins !== 16 ||
    p.elbow ||
    h.boot ||
    !point(p.at) ||
    !point(p.axis) ||
    !point(p.up) ||
    !point(h.to) ||
    !point(h.toAxis) ||
    !(p.depth > 0 && h.toStraight > 0 && h.fromStraight > 0) ||
    !point(h.from) ||
    !point(h.fromAxis) ||
    norm(p.axis, h.toAxis) > 1e-5
  )
    return
  const { x, y, z } = localBasis(p)
  const shift = vec(h.to).sub(vec(p.at)).addScaledVector(z, -p.depth)
  if (!near(Math.abs(shift.dot(x)), 4.5) || !near(shift.dot(y), 0) || !near(shift.dot(z), 0)) return
  return { plug: p, shift: shift.dot(x) }
}

// A full panel can be inside the nominal enclosure. Only use its inner
// face when it spans the socket and turn, never a bar or a local keepout.
function panelPlane(bounds, boxes, k, sign, start) {
  const edge = (sign > 0 ? bounds.max : bounds.min)[k]
  let plane = edge
  for (const b of boxes || []) {
    if (!point(b.min) || !point(b.max) || b.max[k] - b.min[k] > 10) continue
    const face = (sign > 0 ? b.min : b.max)[k]
    if ((edge - face) * sign > 10 || (plane - face) * sign <= 0) continue
    if (
      start
        .toArray()
        .every(
          (p, j) =>
            j === k ||
            (b.max[j] - b.min[j] >= (bounds.max[j] - bounds.min[j]) * 0.6 &&
              p > b.min[j] + 12 &&
              p < b.max[j] - 12),
        )
    )
      plane = face
  }
  return plane
}

export function exitMessage(space) {
  const face = space.axis === 2 ? '侧板' : '机箱内壁'
  const prefix = (space.end === 'from' ? '电源端' : '显卡端') + '朝向' + face
  if (space.short <= 0) return prefix + '，直出段后的整束回弯尚未通过逐芯校验。'
  return (
    prefix +
    '，保留直出段后，单芯弯折净空估算还差约 ' +
    Math.max(0.1, Math.round(space.short * 10) / 10) +
    ' mm'
  )
}

// The first tangent must turn parallel to a plane before heading back
// inside. Project each insulated core independently, including any tilt.
export function gpuClearances(h, bounds, boxes) {
  const twin = twinExit(h)
  if ((!twin && !plainGpuLead(h)) || !point(bounds?.max) || !point(bounds?.min)) return []
  const out = []
  const R = bendLimits(h).radius
  for (const [i, p] of twin ? [[1, twin.plug]] : h.plugs.entries()) {
    const key = i ? 'to' : 'from',
      opp = i ? 'from' : 'to'
    const basis = localBasis(p),
      s = h[key + 'Straight']
    const start = vec(h[key]).addScaledVector(basis.z, s)
    const target = vec(h[opp]).addScaledVector(vec(h[opp + 'Axis']), h[opp + 'Straight'])
    for (let k = 0; k < 3; k++) {
      const d = p.axis[k],
        sign = Math.sign(d)
      if (Math.abs(d) < 1e-7 || (target.getComponent(k) - start.getComponent(k)) * sign > 0) continue
      const wall = panelPlane(bounds, boxes, k, sign, start),
        travel = sign * (wall - p.at[k]),
        available = sign * (wall - start.getComponent(k))
      const gain = 1 - Math.sqrt(Math.max(0, 1 - d * d))
      const round = R * gain + h.radius - available
      if (round < 1e-4) continue
      let need = -Infinity
      const pinGrid = twin
        ? gpuPlugPins.filter(([x]) => x * twin.shift > 0).map(([x, y]) => [x - twin.shift, y])
        : pins(h, p)
      for (const [j, [x, y]] of pinGrid.entries()) {
        const r = radius(h, j),
          offset = sign * (x * basis.x.getComponent(k) + y * basis.y.getComponent(k))
        need = Math.max(need, offset + coreTurn(h, r) * gain + r)
      }
      const projection = Math.abs(d)
      out.push({
        end: key,
        axis: k,
        sign,
        travel,
        straight: p.depth + s,
        available,
        round,
        need,
        short: need - available,
        housing: h.cores === 16 || twin ? gpuShell(p.depth) : p.depth,
        projection,
        shared: !!twin,
      })
    }
  }
  return out.sort((a, b) => b.short - a.short)
}

// Make two tangent quarter circles joined by a panel-parallel run. At
// the return the pin frame is rotated 180 degrees about its broad axis.
// Offset rows follow concentric curves. They never exchange positions.
function turn(h, space, direction, span, roll) {
  const end = space.end,
    back = end === 'to',
    i = back ? 1 : 0
  const plug = h.plugs[i],
    { x, y, z } = localBasis(plug),
    u = y.clone().multiplyScalar(direction)
  if (!near(Math.abs(plug.axis[space.axis]), 1)) return
  const grid = pins(h, plug)
  let lo = 0,
    hi = Infinity
  let packed = 1
  for (const [j, [, v]] of grid.entries()) {
    const r = radius(h, j)
    lo = Math.max(lo, v * direction + coreTurn(h, r) + 0.09)
    hi = Math.min(hi, space.available + v * direction - r - 0.045)
  }
  if (hi < lo) {
    // The rows can draw closer together at the apex. Keep the physical
    // pin spacing at both ends and at least two insulation radii mid-turn.
    packed = h.cores === 16 ? 0.69 : 0.72
    lo = 0
    hi = Infinity
    for (const [j, [, v]] of grid.entries()) {
      const r = radius(h, j),
        offset = v * direction * packed
      lo = Math.max(lo, offset + coreTurn(h, r) + 0.09)
      hi = Math.min(hi, space.available + offset - r - 0.045)
    }
    if (hi < lo) return
  }
  const r1 = lo + Math.min(3, (hi - lo) * 0.56),
    r2 = Math.max(r1, lo + roll)
  const base = vec(h[end]),
    straight = h[end + 'Straight']
  const mid = base
    .clone()
    .addScaledVector(z, straight + r1 - r2)
    .addScaledVector(u, span + r1 + r2)
  const line = { ...h, plugs: h.plugs.slice(), strandDiameter: 2 * radius(h, 0) }
  line[end] = mid.toArray()
  line[end + 'Straight'] = 4
  line[end + 'Axis'] = z.clone().negate().toArray()
  line.plugs[i] = { ...plug, axis: line[end + 'Axis'], up: y.clone().negate().toArray() }
  // The untouched socket must keep its own straight length too. Start
  // the search outside it, restoring that run on every actual pin below.
  const other = back ? 'from' : 'to',
    op = h.plugs[1 - i],
    axis = vec(op.axis)
  const restoreOther = straightRun(h, line, other)
  function connect(t) {
    const at = vec(back ? t.p.at(-1) : t.p[0]).sub(mid)
    const a = at.dot(x),
      b = -at.dot(y)
    const pin = grid.findIndex(([px, py]) => near(a, px) && near(b, py))
    if (pin < 0 || !near(t.r, radius(h, pin))) return
    const far = vec(back ? t.p[0] : t.p.at(-1))
    const delta = far.clone().sub(vec(line[other])),
      basis = localBasis(op)
    const farPin = pins(h, op).findIndex(
      ([px, py]) => near(delta.dot(basis.x), px) && near(delta.dot(basis.y), py),
    )
    if (farPin < 0 || !near(t.r, radius(h, farPin)) || !near(delta.dot(axis), 0)) return
    restoreOther(t)
    const points = []
    const lane = base.clone().addScaledVector(x, a)
    const append = (along, cross) =>
      points.push(lane.clone().addScaledVector(z, along).addScaledVector(u, cross).toArray())
    const offset = b * direction,
      R = r1 - offset * packed,
      S = r2 - offset * packed
    const shift = offset * (1 - packed),
      bridge = span - 2 * shift
    const L = Math.ceil(straight / 1.5)
    for (let j = 0; j <= L; j++) append((straight * j) / L, offset)
    const N = 24
    for (let j = 1; j <= N; j++) {
      const angle = (j * Math.PI) / (2 * N)
      append(straight + R * Math.sin(angle), r1 + shift - R * Math.cos(angle))
    }
    const M = Math.ceil(span / 1.5)
    for (let j = 1; j <= M; j++) append(straight + R, r1 + shift + (bridge * j) / M)
    for (let j = 1; j < N; j++) {
      const angle = (j * Math.PI) / (2 * N)
      append(straight + r1 - r2 + S * Math.cos(angle), r1 + span - shift + S * Math.sin(angle))
    }
    if (h.cores === 16)
      t[back ? 'tail' : 'lead'] = vec(points[0])
        .addScaledVector(z, gpuShell(plug.depth) - plug.depth - 0.16)
        .toArray()
    t.p = back ? t.p.concat(points.reverse()) : points.concat(t.p)
    return true
  }
  return { line, connect }
}

export function flatReturn(d, i, spaces, accept) {
  const sol = d.sol[i],
    h = sol.line,
    w = d.world,
    space = spaces[0]
  if (!space || space.short > 0 || spaces.length !== 1 || !plainGpuLead(h)) return
  const gate = h.requiredWindow || h.routes?.find((q) => q.via?.length)?.via.at(-1)
  const target = w.tray?.windows?.find((g) => g.id === gate)?.at || h[space.end === 'from' ? 'to' : 'from']
  const { y } = localBasis(h.plugs[space.end === 'to' ? 1 : 0])
  const first = Math.sign(vec(target).sub(vec(h[space.end])).dot(y)) || 1
  for (const [n, span] of [22, 41, 11, 59, 32, 75].entries()) {
    for (const direction of [first, -first]) {
      const elbow = turn(h, space, direction, span, 3 + (n % 3))
      if (!elbow) continue
      const copy = { ...d, sol: d.sol.slice() }
      const query = h.requiredWindow || (n <= 1 ? gate : '') || ''
      const reply = solveOne(copy, i, query, {
        searchLine: elbow.line,
        count: 1,
        seed: n,
        pitch: 3.65,
        steps: 130000,
        fieldScale: 0.7,
        limit: 68,
        sag: 0.28,
      })
      if (!reply.success) continue
      const next = reply.solution,
        tracks = next.tracks
      if (tracks.length !== h.cores || !tracks.every(elbow.connect)) continue
      restore(next, h)
      if (h.requiredWindow && !hits(tracks, w.tray).some((v) => v.id === h.requiredWindow)) continue
      if (accept(copy)) return next
    }
  }
}
// The moulded end is indivisible, but its two sets of eight wires have
// separate modular sockets. Search on a copy, keeping both straight runs,
// and accept only after checking both halves against the same scene.
export function pairedReturn(d, i, accept) {
  const row = d.sol[i],
    h = row.line,
    slot = twinExit(h)
  if (!slot || row.report.ok || row.report.blockedConnector || !h.psuPort) return
  const group = d.sol.flatMap((s, k) => (s.line.bundle === h.bundle ? [k] : []))
  if (group.length !== 2 || group[0] !== i) return
  const j = group[1],
    other = d.sol[j],
    line = other.line,
    second = twinExit(line)
  if (
    !second ||
    other.report.ok ||
    other.report.blockedConnector ||
    !line.psuPort ||
    line.psuPort === h.psuPort ||
    slot.shift * second.shift >= 0 ||
    ['at', 'up', 'axis'].some((key) => norm(slot.plug[key], second.plug[key]) > 0.001)
  )
    return
  for (const k of group) {
    const t = d.sol[k].line
    if (
      t.plugs?.length !== 1 ||
      t.plugs[0]?.elbow ||
      t.deviceGuide ||
      t.terminal ||
      t.fixed?.length ||
      t.joint ||
      t.factoryHarness ||
      t.factoryRoute
    )
      return
  }
  for (const order of [group, [j, i]]) {
    const copy = { ...d, sol: d.sol.slice() }
    const ready = []
    for (const k of order) {
      const lead = d.sol[k].line
      const line = { ...lead, strandDiameter: modelCoreDiameter(8) }
      const runs = ['from', 'to'].map((key) => straightRun(lead, line, key))
      const reply = solveOne(copy, k, lead.requiredWindow || '', {
        searchLine: line,
        count: 3,
        pitch: 3.4,
        limit: 76,
        fieldScale: 0.72,
        steps: 150000,
      })
      if (!reply.success) break
      const s = reply.solution
      if (s.tracks.length !== 8) break
      for (const track of s.tracks) for (const run of runs) run(track)
      if (lead.requiredWindow && !hits(s.tracks, d.world.tray).some((v) => v.id === lead.requiredWindow))
        break
      restore(s, lead)
      ready.push([k, s])
    }
    if (ready.length === 2 && accept(copy, group)) return ready
  }
}
function straightRun(lead, line, key) {
  const back = key === 'to',
    axis = vec(lead[key + 'Axis']),
    length = lead[key + 'Straight']
  const n = Math.ceil(length / 1.5)
  line[key] = vec(lead[key]).addScaledVector(axis, length).toArray()
  line[key + 'Straight'] = 3
  return (t) => {
    const end = vec(back ? t.p.at(-1) : t.p[0])
    const run = Array.from({ length: n }, (_, j) =>
      end
        .clone()
        .addScaledVector(axis, -length * (1 - j / n))
        .toArray(),
    )
    const label = back ? 'tail' : 'lead'
    if (t[label]) t[label] = vec(t[label]).addScaledVector(axis, -length).toArray()
    t.p = back ? t.p.concat(run.reverse()) : run.concat(t.p)
  }
}
function restore(s, h) {
  s.line = h
  const tracks = s.tracks
  s.center = tracks[0].p.map((p, j) =>
    p.map((_, k) => tracks.reduce((a, t) => a + t.p[j][k], 0) / tracks.length),
  )
}
