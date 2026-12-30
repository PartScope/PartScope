// SPDX-License-Identifier: AGPL-3.0-only
import { norm } from './contact.js'
import { solveOne } from './corridor.js'

const span = (b, k) => b.max[k] - b.min[k]
const middle = (b, k) => (b.max[k] + b.min[k]) * 0.5
const inside = (p, b) => p.every((x, k) => x >= b.min[k] && x <= b.max[k])

// These volumes influence candidate order only. Component solids, fan clips,
// other wires and the two mating axes stay in the physical scene throughout.
export function displayFaces(d) {
  const boxes = d.world.obstacles || []
  const faces = []
  for (const b of boxes) {
    if (!/^aic\/[^/]+\/pcb$/.test(b.owner || '')) continue
    const n = [0, 1, 2].find((k) => span(b, k) < 4 && span(b, (k + 1) % 3) > 30 && span(b, (k + 2) % 3) > 30)
    if (n == null) continue
    const u = (n + 1) % 3,
      v = (n + 2) % 3
    const min = b.min.slice(),
      max = b.max.slice()
    // Price both broad faces of the card. Leave a strip along each edge
    // available for the run back to a header, including inverted cases.
    const depth = Math.min(44, Math.min(span(b, u), span(b, v)) * 0.7)
    min[n] -= depth
    max[n] += depth
    for (const k of [u, v]) {
      const edge = Math.min(15, span(b, k) * 0.24)
      min[k] += edge
      max[k] -= edge
    }
    if (n !== 2) {
      // A header-height run in the recess behind the card's outer edge
      // is preferable to an arc above the board and its attached drives.
      min[2] = middle(b, 2)
      max[2] = d.world.bounds.max[2]
    }
    faces.push({ min, max, n, card: b })
  }
  const used = new Set()
  for (const { line } of d.sol)
    for (const t of line.fanTurns || []) {
      const n = t.axis?.findIndex((a) => Math.abs(a) > 0.9999)
      if (!(n >= 0) || !t.pivot || used.has(t.slot)) continue
      const u = (n + 1) % 3,
        v = (n + 2) % 3
      const b = boxes.find(
        (b) =>
          (t.zones?.includes(b.zoneId) || (t.standalone && inside(t.pivot, b))) &&
          Math.abs(middle(b, u) - t.pivot[u]) < 2 &&
          Math.abs(middle(b, v) - t.pivot[v]) < 2 &&
          Math.min(span(b, u), span(b, v)) > 40 &&
          span(b, n) < Math.min(span(b, u), span(b, v)) * 0.5,
      )
      if (!b) continue
      used.add(t.slot)
      const min = b.min.slice(),
        max = b.max.slice()
      const radius = Math.min(span(b, u), span(b, v)) * 0.45
      if (n === 2) {
        min[n] = b.max[n]
        max[n] = d.world.bounds.max[n]
      } else {
        min[n] -= radius * 0.4
        max[n] += radius * 0.4
      }
      for (const k of [u, v]) {
        min[k] = t.pivot[k] - radius
        max[k] = t.pivot[k] + radius
      }
      faces.push({ min, max, n, u, v, radius, pivot: t.pivot })
    }
  return faces
}

// Integrate over arc length rather than the number of resampled points.
export function exposure(path, faces) {
  let amount = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i],
      p = a.map((x, k) => (x + b[k]) / 2)
    for (const f of faces) {
      if (!inside(p, f)) continue
      if (f.pivot && (p[f.u] - f.pivot[f.u]) ** 2 + (p[f.v] - f.pivot[f.v]) ** 2 > f.radius ** 2) continue
      amount += norm(a, b)
      break
    }
  }
  return amount
}

// A thin expansion board can sit between a rim outlet and its header. Turn
// around the free end, then run at connector height on the header side.
// All coordinates come from the installed card and the chosen header.
function* edgeGuides(h, { card: b, n }) {
  if (!b || n === 2 || h.toAxis[2] < 0.99) return
  const u = 1 - n,
    dir = Math.sign(h.from[u] - middle(b, u))
  const end = dir > 0 ? b.max[u] : b.min[u]
  const r = Math.max(h.minBendRadius || 0, 4 * h.radius, 5)
  if (
    dir * (h.from[u] - end) < h.radius ||
    dir * (end - h.to[u]) < 3 * r ||
    Math.abs(h.to[n] - middle(b, n)) > Math.min(44, span(b, 2)) ||
    h.to[u] < b.min[u] - r ||
    h.to[u] > b.max[u] + r
  )
    return
  for (const rise of [0.25, 0.8, 1.5]) {
    const point = (x, y) => {
      const a = h.to.slice()
      a[u] = x
      a[n] = y
      a[2] = h.to[2] + (h.toStraight || 3) + r * rise
      return a
    }
    yield [
      point(end + dir * r * 0.5, h.to[n] * 0.25 + middle(b, n) * 0.75),
      point(end - dir * r * 0.75, h.to[n]),
      point(h.to[u] + dir * 1.35 * r, h.to[n]),
    ]
  }
}

// Run even without a curated gate sequence. Do not displace a user's
// opening, a factory loom or a connection already proved through the tray.
export function dressFaces(d, commit, refinable, presentationCost, validate) {
  const plane = d.world.tray?.plane
  if (!Number.isFinite(plane) || d.world.freeRoute) return
  const faces = displayFaces(d)
  if (!faces.length) return
  let budget = 4
  for (const [i, s] of d.sol.entries()) {
    const h = s.line
    if (
      !s.report.ok ||
      s.tracks.length !== 1 ||
      !refinable(s) ||
      h.requiredWindow ||
      s.report.through?.length ||
      h.routes?.some((r) => r.rear) ||
      h.module ||
      h.commonPlug ||
      h.bundle
    )
      continue
    const before = exposure(s.tracks[0].p, faces)
    if (before < 15) continue
    const old = presentationCost(s, plane).cost + before * 4
    const attempt = (options) => {
      const trial = { world: d.world, sol: d.sol.slice() }
      const result = solveOne(trial, i, '', { count: 1, sag: 0.13, limit: 64, ...options })
      if (!result.success) return false
      const alt = result.solution
      if (alt.tracks.length !== 1) return false
      const after = exposure(alt.tracks[0].p, faces)
      if (after > 0.45 * before || presentationCost(alt, plane).cost + after * 4 >= old) return false
      trial.sol[i] = alt
      if (validate(trial).has(i)) return false
      commit(i, alt)
      return true
    }
    const around = faces.some(
      (f) =>
        f.card &&
        exposure(s.tracks[0].p, [f]) > 10 &&
        [...edgeGuides(h, f)].some((points) => attempt({ points })),
    )
    if (!around && budget > 0) {
      budget--
      attempt({
        front: 1.1,
        steps: 110000,
        pitch: 3.2,
        count: 2,
        scoreField(field) {
          for (const face of faces) field.discourage(face, 190)
        },
      })
    }
  }
}
