import { straightPlugShell } from './power-elbows.js'
import { adjust, occupied } from './loop-fit.js'

// A coarse cell map for the iterative hints only. The exact path inspector
// still checks the entire scene, including each outlet's own crimp.
export function nearby(room, h) {
  const cell = 22
  const radius = h.radius + 1
  const byCell = new Map(),
    large = []
  const key = (x, y, z) => x * 65536 + y * 256 + z
  for (const q of room.obstacles) {
    if (q.port && (q.port === h.toOwner || q.port === h.fromOwner)) continue
    const min = q.min.map((u) => Math.floor((u - radius) / cell))
    const max = q.max.map((u) => Math.floor((u + radius) / cell))
    if (
      min.some((v, i) => !Number.isSafeInteger(v) || !Number.isSafeInteger(max[i]) || max[i] - v > 80) ||
      max.reduce((n, v, i) => n * (v - min[i] + 1), 1) > 4096
    ) {
      large.push(q)
      continue
    }
    for (let x = min[0]; x <= max[0]; x++)
      for (let y = min[1]; y <= max[1]; y++)
        for (let z = min[2]; z <= max[2]; z++) {
          const id = key(x, y, z)
          if (!byCell.has(id)) byCell.set(id, [])
          byCell.get(id).push(q)
        }
  }
  if (large.length) for (const bins of byCell.values()) bins.push(...large)
  return (x, y, z) =>
    byCell.get(key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell))) || large
}
// Express the centreline controls in the departure fitting's frame. A
// position is a guess for a rounded vertex, not a mesh-space hose sample.
const reach = (v, bounds) => v.toArray().reduce((s, k, i) => s + k * bounds[k < 0 ? 'min' : 'max'][i], 0)
function* seeds(s, w) {
  const { av: a, bv: b, minR: r, ta: x, tb: out } = s
  const d = b.clone().sub(a),
    y = out.clone().negate()
  const opposed = x.dot(out) < -0.99
  if (opposed) y.copy(d).addScaledVector(x, -x.dot(d)).normalize()
  const z = x.clone().cross(y).normalize()
  if (!z.lengthSq()) return
  const height = d.dot(y),
    dx = d.dot(x),
    dz = d.dot(z)
  const left = reach(z.clone().negate(), w.bounds) + a.dot(z) - s.h.radius
  const right = reach(z, w.bounds) - a.dot(z) - s.h.radius
  const point = (u, v, depth) =>
    a.clone().addScaledVector(x, u).addScaledVector(y, v).addScaledVector(z, depth).toArray()
  const outer = z.z < 0 ? -left : right
  const other = z.z < 0 ? right : -left
  if (opposed) {
    // Across a vertical radiator the two fittings can face one another.
    // Leave staggered drops on the near edge of a tray, then round its end.
    yield [0, r, dx * 0.67, ...point(dx * 0.2, height * 0.72, outer * 0.225)]
    yield [0, r, dx * 0.67, ...point(dx * 0.2, height * 0.72, other * 0.225)]
    yield [0, r, r * 2.1, ...point(dx * 0.33, height * 0.9, outer * 0.9)]
    yield [0, r, r * 2.1, ...point(dx * 0.33, height * 0.9, other * 0.9)]
    yield [
      0,
      r * 2,
      2 * r,
      ...point(dx * 1.5, -height * 0.1, other * 0.5),
      ...point(dx * 1.5, height * 0.35, other * 0.5),
    ]
    for (const depth of [outer, other]) {
      yield [
        0,
        r,
        dx * 0.25,
        ...point(dx * 0.22, height * 0.32, depth * 0.7),
        ...point(dx * 0.68, height * 0.72, depth * 0.7),
      ]
      yield [
        0,
        dx * 0.52,
        r,
        ...point(dx * 1.23, height * 0.42, depth * 0.5),
        ...point(dx * 1.08, height * 0.58, depth * 0.5),
      ]
      for (const q of [0.9, 1.1]) {
        const z0 = depth * q
        yield [
          0,
          r * 1.5,
          r * 1.25,
          ...point(r * 1.5, height * 0.35, z0),
          ...point(dx + r * 0.8, height - r, z0),
        ]
        yield [0, r * 1.1, r * 1.5, ...point(r * 0.65, height * 0.55, z0)]
        yield [0, r * 2, r * 1.5, ...point(dx * 0.5, height * 0.67, z0)]
        yield [
          0,
          r,
          r * 1.2,
          ...point(r * 1.24, height * 0.17, z0),
          ...point(dx * 0.62, height * 0.87, z0),
          ...point(dx + r * 0.5, height * 0.84, dz),
        ]
        yield [
          0,
          r * 1.4,
          r * 1.4,
          ...point(r * 1.4, height * 0.04, z0 * 0.7),
          ...point(dx * 0.27, height * 0.74, z0),
          ...point(dx * 0.58, height - r, z0 * 0.5),
        ]
        yield [0, r * 0.75, r, ...point(r * 1.1, -r * 0.7, z0), ...point(dx * 0.65, height * 0.36, z0)]
        yield [
          0,
          r * 2,
          r * 2.7,
          ...point(dx * 0.22, height * 0.4, z0),
          ...point(dx * 0.21, height * 0.88, z0),
        ]
      }
    }
  } else if (dx > 0) {
    // A bank beyond the nose of the card. Take a wide sweep around the
    // near lip, or double back before rising to the bank.
    for (const lead of [0.52, 1]) {
      for (const q of [0.8, 0.2, 0.5]) {
        const front = outer * q
        yield [0, lead * dx, r, ...point(1.2 * dx, height * 0.4, 0), ...point(dx * 1.14, height * 0.8, dz)]
        yield [
          0,
          lead * dx,
          r,
          ...point(dx * 1.23, height * 0.42, front),
          ...point(dx * 1.08, height * 0.58, front),
        ]
        yield [0, lead * dx, r, ...point(dx * 1.5, height * 0.58, front)]
        yield [
          0,
          lead * dx,
          2 * r,
          ...point(dx * 1.5, -height * 0.1, front),
          ...point(dx * 1.5, height * 0.35, front),
        ]
        yield [
          0,
          lead * dx,
          2 * r,
          ...point(dx * 1.1, -height * 0.35, 0),
          ...point(dx * 1.24, height * 0.5, dz),
        ]
      }
    }
  } else {
    // A bank behind the card calls for a return in front of the tower.
    for (let h of [0.89, 0.57])
      for (let p of [0.8, 1]) {
        let front = outer * p
        let j = r * 1.1
        yield [
          0,
          j,
          j,
          ...point(j, height * 0.01, front),
          ...point(dx * 0.05, height * h, front),
          ...point(dx, height * h, front),
        ]
        yield [0, j, j, ...point(j, 0, front), ...point(dx, height * h, front)]
        yield [
          0,
          j,
          j,
          ...point(j, 0, front),
          ...point(dx * 0.68, height * h, front),
          ...point(dx, height - j, dz + Math.sign(front) * r * 1.4),
        ]
        yield [
          0,
          j,
          j,
          ...point(j, height * 0.2, front),
          ...point(dx * 0.78, height * h, front),
          ...point(dx, height - j, dz),
        ]
      }
  }
}

// A fixed outlet cannot use the elbow's angular travel. Try both orders:
// a hose that is harder to route should be allowed to occupy its lane first.
export function fitGpuHoses(requests, banks, room, tools) {
  if (!room.bounds) return
  const ids = []
  for (const [i, s] of requests.entries()) {
    if (s?.h.kind === 'gpu-hose' && s.h.bundle && !s.h.swivel && !s.allowSlack) ids.push(i)
  }
  if (ids.length !== 2) return
  const pair = ids.map((i) => requests[i]),
    rows = ids.map((i) => banks[i])
  if (
    pair[0].h.bundle !== pair[1].h.bundle ||
    rows.some((b) => b.terminal && !b.choices.length) ||
    pair.some((s) => s.minR < 1 || s.free < s.av.distanceTo(s.bv))
  )
    return
  const safe = (a, b) => tools.clearanceTest(a.segments, b.segments)
  // Either end of the GPU power lead can sit in front of a water port
  // (notably with a front PSU). Ignore elbows, whose final turn is unknown.
  const plugs = requests
    .filter((s) => s?.h.family === 'gpu')
    .flatMap((s) => s.h.plugs || [])
    .filter((p) => p && !p.elbow)
    .map(straightPlugShell)
    .filter(Boolean)
  const clearsPlugs = (c) =>
    c.segments.every((seg) => plugs.every((box) => tools.boxGap(seg, box) >= -0.0001))
  const open = rows.map((b) => (plugs.length ? b.choices.filter(clearsPlugs) : b.choices))
  if (open[0].some((a) => open[1].some((b) => safe(a, b)))) {
    for (const [i, b] of rows.entries())
      if (open[i].length !== b.choices.length) {
        b.freeChoices = b.choices = open[i]
        b.terminal = true
      }
    return
  }
  const installed = plugs.length ? { ...room, obstacles: [...room.obstacles, ...plugs] } : room
  const nearbyBoxes = pair.map((s) => nearby(installed, s.h))
  const fit = (i, seed, others = []) =>
    adjust(pair[i], installed, null, tools, seed, others, false, nearbyBoxes[i])
  const initial = pair.map((s) => [...seeds(s, room)])
  const candidates = initial.map((list, i) => {
    const bank = []
    for (const seed of list) {
      const candidate = fit(i, seed)
      if (candidate) bank.push(candidate)
      if (bank.length === 4) break
    }
    return bank
  })
  function install(i, first, second) {
    for (const index of [0, 1]) {
      const bank = rows[index]
      bank.choices = [(i === index ? first : second).result, ...open[index]]
      bank.freeChoices = bank.choices
      // Keep the fitted fixed-length pair in the second pass over all cables.
      bank.terminal = true
    }
  }
  for (const a of candidates[0])
    for (const b of candidates[1])
      if (safe(a.result, b.result)) {
        install(0, a, b)
        return
      }
  for (const j of [0, 1])
    for (const a of candidates[1 - j].slice(0, 2)) {
      const obstacle = occupied(a.result)
      const guesses = [...candidates[j].map((b) => b.x), ...initial[j].slice(0, 7)]
      for (const x of guesses) {
        const b = fit(j, x, [obstacle])
        if (b && safe(a.result, b.result)) {
          install(j, b, a)
          return
        }
      }
    }
}
