// SPDX-License-Identifier: AGPL-3.0-only

import { chains, stats, scan, norm, obstacles } from './contact.js'
import { hits, metrics, F } from './native.js'

const clip = (x) => Math.max(0, Math.min(1, x))
const smooth = (x) => clip(x) ** 2 * (3 - 2 * clip(x))
const interpolate = (x, y, t) => x.map((a, k) => a + t * (y[k] - a))
function resample(p, gap, num) {
  const arc = [0]
  for (let i = 1; i < p.length; i++) arc.push(arc[i - 1] + norm(p[i - 1], p[i]))
  const n = num || Math.max(2, Math.ceil(arc.at(-1) / gap))
  let prev = 0
  const points = Array.from({ length: n + 1 }, (_, k) => {
    const d = (k / n) * arc.at(-1)
    if (k === 0 || k === n) return p[k === 0 ? 0 : p.length - 1].slice()
    while (prev < p.length - 2 && arc[prev + 1] < d) prev++
    return interpolate(p[prev], p[prev + 1], (d - arc[prev]) / (arc[prev + 1] - arc[prev]))
  })
  return points
}
function angle(a, b, c) {
  const d = norm(a, b),
    e = norm(b, c)
  if (d < 1e-7 || e < 1e-7) return Infinity
  const x = (a[0] - b[0]) / d + (c[0] - b[0]) / e
  const y = (a[1] - b[1]) / d + (c[1] - b[1]) / e
  const z = (a[2] - b[2]) / d + (c[2] - b[2]) / e
  const h = Math.hypot(x, y, z)
  return h > 1e-8 ? (d + e) / 2 / h : Infinity
}
export function curvature(w, exclude = 0) {
  let min = Infinity,
    at
  for (let k = 1; k < w.p.length - 1; k++) {
    if (w.arc[k] < exclude || w.L - w.arc[k] < exclude) continue
    const r = angle(w.p[k - 1], w.p[k], w.p[k + 1])
    if (r < min) {
      min = r
      at = k
    }
  }
  return { r: min, at }
}
export function bendFloor(w) {
  // Cable/plug lead constraints apply to the parent centreline. A loose core gets an
  // additional five-insulation-diameter test. This is an estimate, not a cable rating.
  if (w.bundle <= 1) return F.bendLimits(w.h).radius
  // Older Cable Lab scenes stored the plug limit on the whole loom.
  // Installed builds also enforce explicit bend limits on each conductor.
  if (!w.h.installed) return 10 * w.r
  const explicit = w.h.maxBendDegPer10 > 0 || w.h.minBendRadius > 0 || w.h.boot
  return Math.max(10 * w.r, explicit ? F.bendLimits(w.h).radius : 0)
}
const dirsafe = (w, i) => i > 0 && i < w.p.length - 1 && (!w.fixed || !w.fixed[i])
function freeze(w, joint) {
  const { h, p, L, arc } = w,
    fix = (w.fixed = new Uint8Array(p.length))
  if (h.kind !== 'wire') {
    fix.fill(1)
    return
  }
  for (let i = 0; i < p.length; i++) {
    if (joint && Math.abs(arc[i] - joint.start) < joint.depth / 2 + 5) fix[i] = 1
    if (w.bundle > 1) {
      if (i <= 1 || i + 2 >= p.length) fix[i] = 1
    } else {
      if (arc[i] < (h.fromStraight || 0) + 0.01 || L - arc[i] < (h.toStraight || 0) + 0.01) fix[i] = 1
    }
  }
}
// Project changes in tangent along a movable length of cable. At a fixed crimp the
// downstream part absorbs the turn. A narrow last pass removes residual kinks.
function diffuse(w, i, which, span) {
  const p = w.p
  const a = p[i - 1],
    b = p[i],
    c = p[i + 1]
  let d = norm(a, b),
    e = norm(b, c)
  if (d < 1e-6 || e < 1e-6) return 0
  const r = w.R,
    as = d + e
  const x = (a[0] - b[0]) / d + (c[0] - b[0]) / e,
    y = (a[1] - b[1]) / d + (c[1] - b[1]) / e,
    z = (a[2] - b[2]) / d + (c[2] - b[2]) / e
  const g = Math.sqrt(x * x + y * y + z * z),
    excess = g - (0.5 * as) / r
  if (excess <= 1e-6) return 0
  const lc = dirsafe(w, i - 1),
    rc = dirsafe(w, i + 1),
    ic = dirsafe(w, i)
  if (!ic && !rc && !lc) return 0
  const forward = which > 0
  if (span > 0 && ((forward && rc) || (!forward && lc))) {
    // Rotate towards the previous direction without shortening the segment.
    const q = forward ? a : c,
      sv = forward ? d : e,
      len = forward ? e : d
    const ux = (b[0] - q[0]) / sv,
      uy = (b[1] - q[1]) / sv,
      uz = (b[2] - q[2]) / sv
    const s = x * ux + y * uy + z * uz
    const xn = x - ux * s,
      yn = y - uy * s,
      zn = z - uz * s
    const h = Math.sqrt(xn * xn + yn * yn + zn * zn)
    if (h < 1e-8) return 0
    const v = Math.min(0.95, (as * 0.25) / r),
      cs = 1 - 2 * v * v,
      ss = 2 * v * Math.sqrt(1 - v * v)
    const sign = span > 3 ? 0.9 : 0.65
    const X = (ux * (cs - 1 - s) + xn * (ss / h - 1)) * len * sign
    const Y = (uy * (cs - 1 - s) + yn * (ss / h - 1)) * len * sign
    const Z = (uz * (cs - 1 - s) + zn * (ss / h - 1)) * len * sign
    for (let k = 1; k <= span; k++) {
      const j = i + k * which
      if (!dirsafe(w, j)) break
      const coef = k * ((span + 1 - k) / span) ** 2
      p[j][0] += X * coef
      p[j][1] += Y * coef
      p[j][2] += Z * coef
    }
  } else if (ic) {
    const factor = (1 - (0.5 * as) / (r * g)) * ((d * e) / as) * 0.77
    b[0] += x * factor
    b[1] += y * factor
    b[2] += z * factor
  }
  return excess
}
function bending(w, loops = 4) {
  if (w.h.kind !== 'wire') return
  const p = w.p
  for (let l = 0; l < loops; l++) {
    let max = 0
    const forward = l % 2 === 0
    for (let j = 1; j < p.length - 1; j++) {
      let k = forward ? j : p.length - 1 - j
      if (loops >= 20 && loops - l > 8 && w.bundle > 1 && w.arc[k] > 54 && w.L - w.arc[k] > 54) continue
      const arc = forward ? w.arc[k] : w.L - w.arc[k]
      const span = w.bundle > 1 ? Math.ceil(11 * clip((39 - arc) / 21)) : w.fixed?.[k] ? 6 : 0
      max = Math.max(max, diffuse(w, k, forward ? 1 : -1, span))
    }
    if (max < 0.00001 && l % 2) break
  }
}
function sliding(w, i, t) {
  if (w.stationary) return [0, 0]
  const arc = w.arc
  const s = arc[i] + t * (arc[i + 1] - arc[i])
  const dr = Math.min(
    s - (w.bundle > 1 ? arc[1] : w.h.fromStraight || 0),
    w.L - s - (w.bundle > 1 ? w.L - arc[arc.length - 2] : w.h.toStraight || 0),
  )
  return [s, w.h.kind !== 'wire' ? 0 : smooth(dr / (w.bundle > 1 ? 7 : 12))]
}
function offset(w, s, amt, dir, scale) {
  if (!amt) return
  const sigma = scale * (w.bundle > 1 ? 8.6 : Math.max(9, w.R * 0.88))
  let lo = 0,
    hi = w.arc.length - 1
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1
    if (w.arc[mid] < s - 3.8 * sigma) lo = mid
    else hi = mid
  }
  const taper = w.bundle > 1 ? 8 : 11
  const a = w.bundle > 1 ? w.arc[1] : w.h.fromStraight || 0
  const b = w.bundle > 1 ? w.arc.at(-2) : w.L - (w.h.toStraight || 0)
  for (let i = lo; i < w.p.length && w.arc[i] < s + 3.8 * sigma; i++) {
    if (w.fixed[i]) continue
    const x = (w.arc[i] - s) / sigma
    const wgt = Math.exp(-0.5 * x * x) * smooth(Math.min(w.arc[i] - a, b - w.arc[i]) / taper)
    if (wgt < 1e-6) continue
    const k = 3 * i
    w.dx[k] += dir[0] * wgt * amt
    w.dx[k + 1] += dir[1] * wgt * amt
    w.dx[k + 2] += dir[2] * wgt * amt
    w.mass[i] += wgt * wgt
  }
}
function push(ws, contacts, gap, size, move) {
  const affected = new Set(),
    pairs = new Map()
  for (const c of contacts) {
    if (c.gap >= gap) continue
    // One deepest witness per contacting run, not a force proportional to sampling density.
    const [id, k] = c.b && c.b.id < c.a.id ? [c.b.id, c.a.id] : [c.a.id, c.box ? 'w' + c.box.id : c.b.id]
    const arc = c.b && c.b.id < c.a.id ? c.b.arc[c.j] : c.a.arc[c.i]
    const key = id + '/' + k + '/' + Math.round(arc / 16)
    if (!pairs.has(key) || c.gap < pairs.get(key).gap) pairs.set(key, c)
  }
  for (const w of ws) {
    w.dx.fill(0)
    w.mass.fill(0)
  }
  for (const c of pairs.values()) {
    const { a, b, i, j, t, q, n } = c
    const [s1, w1] = sliding(a, i, t),
      [s2, w2] = b ? sliding(b, j, q) : [0, 0]
    const da = w1 / (w1 + w2 || 1),
      db = w2 / (w1 + w2 || 1)
    const d = Math.min(1.36, gap - c.gap)
    if (da) {
      offset(a, s1, d * da, n, size)
      affected.add(a)
    }
    if (db) {
      offset(b, s2, -d * db, n, size)
      affected.add(b)
    }
  }
  for (const w of affected)
    for (let k = 1; k < w.p.length - 1; k++) {
      if (w.mass[k] <= 0) continue
      const scale = move / Math.max(1, w.mass[k])
      for (let j = 0; j < 3; j++) w.p[k][j] += w.dx[k * 3 + j] * scale
    }
  return affected
}
export function audit(d, original) {
  const ws = chains(d.sol),
    ob = obstacles(d),
    out = stats(scan(ws, ob), -0.0001),
    per = []
  let exits = true,
    safe = true,
    bends = true
  for (const [i, s] of d.sol.entries()) {
    const group = ws.filter((w) => w.line === i)
    const h = s.line
    if (!group.length) {
      per.push({ i, family: h.family, failed: true })
      continue
    }
    const start = original?.sol[i].tracks
    const locked =
      !start ||
      group.every(
        (w, j) => norm(w.p[0], start[j].p[0]) < 0.0001 && norm(w.p.at(-1), start[j].p.at(-1)) < 0.0001,
      )
    exits &&= locked
    const lineL = s.pieces.at(-1).end,
      measured = Math.max(...group.map((u) => u.L))
    const need = h.kind === 'wire' ? measured : lineL
    const spare = h.budget != null ? h.budget - need : h.kind !== 'wire' ? h.length - lineL : null
    const clearance = Math.min(
      ...group.map((w) => Math.min(...w.p.map((p) => p[2] - w.r - d.world.bounds.min[2]))),
    )
    const bend = Math.min(...group.map((w) => curvature(w).r))
    const ratio = Math.min(...group.map((w) => curvature(w).r / bendFloor(w)))
    const flex = Math.min(...group.map((w) => curvature(w, 30).r / bendFloor(w)))
    if (ratio < 0.997) bends = false
    if (spare != null && spare < -0.01) safe = false
    const through = hits(s.tracks, d.world.tray)
    const maxMove = original
      ? Math.max(
          ...group.map((w, j) => {
            const b = start[j].p
            const prev = w.p.length === b.length ? b : resample(b, 1.65, w.p.length)
            return Math.max(...w.p.map((p, k) => norm(p, prev[k])))
          }),
        )
      : 0
    const sampleLine = group.length > 1 ? group.slice(0, 1) : group
    const met = sampleLine.map((w) => metrics([{ p: w.p }], d.world.tray))[0]
    per.push({
      i,
      family: h.family,
      count: group.length,
      bend,
      ratio,
      flex,
      need,
      spare,
      clearance,
      locked,
      maxMove,
      through,
      ...met,
    })
  }
  return { ...out, per, exits, safe, bends }
}

export { push, bending, freeze, resample }
