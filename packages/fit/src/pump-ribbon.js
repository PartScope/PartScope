// SPDX-License-Identifier: AGPL-3.0-only
import { Vector3 } from 'three'
import { obstacles, polylen } from './loom/contact.js'
import { bendLimits } from './flex.js'

const point = (p) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
const basis = (u) =>
  point(u)
    ? u.findIndex(
        (v, i) => Math.abs(Math.abs(v) - 1) < 1e-6 && u.every((a, j) => i === j || Math.abs(a) < 1e-6),
      )
    : -1
const overlaps = (a, b) => a.min.every((v, i) => v < b.max[i] - 1e-6 && a.max[i] > b.min[i] + 1e-6)
const sign = (x) => (x > 0 ? 1 : -1)

// A flat, unbound lead can turn about its row of wires. For this bend every
// core follows the same circular arc. Keep the boot and the full round cable
// envelope beyond the transition. Do not change a rated radius or a user limit.
function fold(h, boxes) {
  const { ribbon, from, fromAxis, fromStraight: straight, cores } = h
  if (
    !ribbon ||
    h.fixed ||
    h.joint ||
    h.boot ||
    !point(from) ||
    !point(h.to) ||
    !Number.isFinite(straight) ||
    !(straight > 0) ||
    !Number.isFinite(h.radius) ||
    !Number.isFinite(h.length) ||
    cores !== 4 ||
    !(h.radius > 0) ||
    h.family !== 'pwm'
  )
    return
  const { radius, pitch, across } = ribbon
  const i = basis(fromAxis),
    j = basis(across)
  if (
    !(i >= 0 && j >= 0) ||
    i === j ||
    !Number.isFinite(radius) ||
    !Number.isFinite(pitch) ||
    !(radius > 0 && pitch >= 2 * radius)
  )
    return
  const half = (pitch * (cores - 1)) / 2 + radius
  if (half > h.radius) return
  const k = 3 - i - j
  const u = new Vector3(...fromAxis),
    v = new Vector3(...across),
    n = new Vector3().crossVectors(u, v)
  const base = new Vector3(...from)
  const R = Math.max(10 * radius, h.minBendRadius || 0, h.maxBendDegPer10 ? bendLimits(h).radius : 0)
  const bulk = bendLimits(h).radius
  if (R >= bulk) return
  if (!Number.isFinite(R)) return
  const A = sign(fromAxis[i]),
    N = sign(n.getComponent(k))
  const coord = (l, w) => (w > 0 ? l.min[i] : l.max[i])
  const obstacle = boxes
    .filter((b) => [j, k].every((d) => b.min[d] < from[d] + h.radius && b.max[d] > from[d] - h.radius))
    .map((b) => ({ b, d: (coord(b, A) - from[i]) * A }))
    .filter((w) => w.d > 0)
    .sort((x, y) => x.d - y.d)[0]
  if (!obstacle || obstacle.d >= straight + bulk + h.radius || obstacle.d < straight + R + h.radius) return
  const P = (a, b) => base.clone().addScaledVector(u, a).addScaledVector(n, b)
  const run = h.radius * 1.5
  const end = P(straight + R, R + run).toArray()
  const volume = (low, high) => {
    const a = P(...low).toArray(),
      b = P(...high).toArray()
    return {
      min: a.map((x, m) => Math.min(x, b[m]) - (m === j ? half : 0)),
      max: a.map((x, m) => Math.max(x, b[m]) + (m === j ? half : 0)),
      label: h.location || h.id,
    }
  }
  const keep = [
    volume([0, -radius], [straight, radius]),
    volume([straight - radius, -radius], [straight + R + radius, R + run]),
  ]
  if (keep.some((box) => boxes.some((b) => overlaps(b, box)))) return
  const centers = [base]
  for (let m = 0; m <= 16; m++) {
    const a = (m * Math.PI) / 32
    centers.push(P(straight + R * Math.sin(a), R * (1 - Math.cos(a))))
  }
  centers.push(new Vector3(...end))
  const fixed = centers.map((c) => c.toArray())
  const fixedCores = Array.from({ length: cores }, (_, t) => ({
    r: radius,
    p: centers.map((c) =>
      c
        .clone()
        .addScaledVector(v, (t - (cores - 1) / 2) * pitch)
        .toArray(),
    ),
  }))
  const line = {
    ...h,
    from: end,
    fromAxis: n.toArray(),
    fromStraight: h.radius,
    fixed,
    fixedCores,
    length: h.length - polylen(fixed),
  }
  return { line, keep, i, j, k, A, N, block: obstacle.b }
}

// Prefer a lead beside the memory bank followed by the outer edge of any
// adjacent display. The entire curve is still resampled, relaxed and scanned.
function edgeRoute(t, boxes) {
  const { line: h, i, j, k, A, N, block } = t
  const f = h.from,
    p = h.to
  if (!point(h.toAxis) || h.toAxis[i] * A < 0.999 || (p[i] - f[i]) * A < 4 * h.radius) return
  const side = sign(p[j] - f[j]),
    edge = (q, d, s) => (s > 0 ? q.max[d] : q.min[d])
  const R = bendLimits(h).radius
  const isAcross = (b) => (edge(b, i, A) - f[i]) * A > 0 && (p[i] - edge(b, i, -A)) * A > 0
  const level = edge(block, k, N) + N * h.radius * 3
  const faces = boxes.filter(
    (b) =>
      isAcross(b) &&
      b.min[j] <= f[j] &&
      b.max[j] >= f[j] &&
      (edge(b, k, N) - f[k]) * N > -R &&
      (edge(b, k, -N) - level) * N < 0,
  )
  if (!faces.length) return
  const top = side * (Math.max(...faces.map((b) => edge(b, j, side) * side)) + 2 * h.radius)
  if ((top - p[j]) * side < 2 * R || (top - f[j]) * side < 3 * R) return
  const lane = f[i] - A * h.radius
  const at = (x, y, z) => {
    const q = []
    q[i] = x
    q[j] = y
    q[k] = z
    return q
  }
  const x = p[i] + A * R * 1.5
  return {
    label: '沿内存外缘绕至主板插座（空间推算）',
    via: [],
    edgeReturn: true,
    points: [
      at(lane, f[j] + side * R, level),
      at(lane, top - side * R * 3, level),
      at(lane, top, level),
      at(x, top, level),
      at(x, p[j] + side * R * 1.5, p[k] + N * R),
      at(x, p[j], p[k]),
    ],
  }
}

export function prepareRibbons(lines, world) {
  if (!world?.bounds || !Array.isArray(world.obstacles) || !lines.some((h) => h.ribbon)) return lines
  const boxes = obstacles({ world, sol: lines.map((line) => ({ line })) })
  return lines.map((h) => {
    const t = fold(h, boxes)
    if (!t) return h
    const route = !h.requiredWindow && !world.freeRoute && edgeRoute(t, boxes)
    if (route) t.line.routes = [route, ...(h.routes || [])]
    boxes.push(...t.keep)
    world.obstacles.push(...t.keep)
    return t.line
  })
}
