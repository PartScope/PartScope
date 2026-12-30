// SPDX-License-Identifier: AGPL-3.0-only
import { norm } from './contact.js'
import { portals } from './corridor.js'

// Score the usable edge of a hole, not the distance to its centre. Work in
// installation space, with both exits advanced along their rigid tangents.
function exit(h, side) {
  const tangent = h[side + 'Axis']
  return h[side].map((p, k) => p + (tangent?.[k] || 0) * (h[side + 'Straight'] || 0))
}
function project(g, target, r) {
  return g.at.map((c, k) => {
    if (k === g.axis) return c
    const d = Math.max(0, g.size[k] / 2 - r)
    return Math.max(c - d, Math.min(c + d, target[k]))
  })
}
function buried(p, solids, r) {
  return solids.some((b) => b.min && b.max && p.every((x, k) => x > b.min[k] - r && x < b.max[k] + r))
}
function nearSupport(p, supports) {
  let cost = 60
  for (const guide of supports) {
    if (!guide.at) continue
    const v = guide.at.map((x, k) => Math.max(0, Math.abs(x - p[k]) - (guide.size?.[k] || 0) / 2))
    cost = Math.min(cost, Math.hypot(...v))
  }
  return cost
}

// A manual choice is a requirement. A filmed/manual route is a preference.
// A projected obstruction is a cost only: the exact crossing and all swept
// cores are checked by solveOne and the joint installation validator.
export function rankOpenings(h, world, usage = new Map()) {
  const gates = portals(world)
  if (h.requiredWindow) return gates.filter((g) => g.id === h.requiredWindow).map((g) => ({ id: g.id }))
  if (!h.from || !h.to) return []
  const a = exit(h, 'from'),
    b = exit(h, 'to'),
    plane = world.tray?.plane
  const supports = [...(world.tray?.anchors || []), ...(world.tray?.channels || [])]
  const r = h.cores > 4 ? (h.strandDiameter || 0) / 2 : h.flatFan ? 0 : h.radius || 0
  const area = r > 0 ? Math.PI * r * r * (h.cores > 4 ? h.cores : 1) : 0
  const ranking = []
  for (const g of gates) {
    const cross = g.size.filter((_, k) => k !== g.axis)
    const capacity = cross[0] * cross[1]
    if (!capacity || Math.min(...cross) < 2 * r - 0.01 || capacity < area) continue
    const boardSide = g.axis === 2 && Number.isFinite(plane) && Math.abs(g.at[2] - plane) < 18
    const reverse = boardSide && b[2] < plane && a[2] > plane
    const start = reverse ? b : a,
      end = reverse ? a : b
    const p = project(g, end, r + 0.3)
    const route = h.routes?.find((t) => t.via?.includes(g.id))
    // For a rear feed we pay mostly for the short, visible return to the
    // socket. A front-mounted PSU may itself need a separate entry hole.
    let firstSide
    if (boardSide) {
      if (reverse) firstSide = 1
      else if (
        start[2] < plane ||
        (end[2] >= plane && (route?.rear || ['atx', 'eps', 'gpu'].includes(h.family)))
      )
        firstSide = -1
    }
    let cost = norm(end, p) + norm(start, p) * (firstSide ? 0.16 : 0.56)
    cost += 0.18 * nearSupport(p, supports)
    cost += Math.min(160, (95 * (usage.get(g.id) || 0)) / capacity)
    if (route) cost -= route.evidence?.length ? 32 : 15
    if (!boardSide && Number.isFinite(plane) && end[2] > plane && firstSide !== 1) cost += 12
    // Sample the throat and both sides. A blocked corner of a wide
    // grommet need not disqualify the entire aperture.
    const blocked = (p) =>
      [-1, 0, 1].some((sign) => {
        const q = p.slice()
        q[g.axis] += sign * (g.size[g.axis] / 2 + r + 1)
        return buried(q, world.obstacles || [], r)
      })
    if (blocked(p)) cost += blocked(g.at) ? 160 : 32
    ranking.push({ id: g.id, firstSide, cost })
  }
  return ranking.sort((x, y) => x.cost - y.cost)
}

// A signal lead with both endpoints on the component side needs two legs:
// the solver may enter the back anywhere clear, then come out near the socket.
// A registered edge with an actual gate is usable just like a punched window.
export function rearReturns(h, world) {
  const plane = world.tray?.plane
  if (!Number.isFinite(plane) || h.requiredWindow || !h.to || !h.from || h.to[2] < plane) return []
  const allowed = new Set(
    portals(world)
      .filter((g) => g.axis === 2 && Math.abs(g.at[2] - plane) < 18)
      .map((g) => g.id),
  )
  return rankOpenings(h, world)
    .filter((g) => allowed.has(g.id) && g.firstSide !== 1)
    .map((g) => g.id)
}

// A supply in the front chamber needs its own crossing. Ranking a single
// window from the load end can leave a long, unobstructed diagonal across
// the graphics card. Rank the reverse lead as well, in the actual tray frame.
export function pairedOpenings(h, world) {
  const plane = world.tray?.plane
  if (!Number.isFinite(plane) || !h.from || !h.to || h.from[2] <= plane || h.to[2] <= plane) return []
  const reverse = {
    ...h,
    from: h.to,
    fromAxis: h.toAxis,
    fromStraight: h.toStraight,
    to: h.from,
    toAxis: h.fromAxis,
    toStraight: h.fromStraight,
    requiredWindow: undefined,
  }
  const dest = rearReturns({ ...h, requiredWindow: undefined }, world)
  const source = rearReturns(reverse, world)
  if (!source.length || !dest.length) return []
  const result = []
  for (const out of dest.slice(0, 2))
    for (const into of source.slice(0, 2)) {
      if (out === into || (h.requiredWindow && ![into, out].includes(h.requiredWindow))) continue
      result.push({ into, out })
    }
  return result
}

// A front-chamber supply and a front-facing EPS inlet on a full tray can
// use two local apertures. Rank from both real plug axes. A short same-end
// connection, an open edge or a documented/manual run takes another path.
export function epsGuidePair(h, world) {
  const tray = world.tray
  if (
    h.family !== 'eps' ||
    h.requiredWindow ||
    h.routes?.length ||
    !h.from ||
    !h.to ||
    !Number.isFinite(tray?.plane) ||
    !tray.windows?.length ||
    !tray.channels?.length
  )
    return
  const span = Math.hypot(h.to[0] - h.from[0], h.to[1] - h.from[1])
  const depth = h.from[2] - tray.plane + h.to[2] - tray.plane
  if (span <= depth || span <= 2 * ((h.fromStraight || 0) + (h.toStraight || 0))) return
  const pair = pairedOpenings(h, world)[0]
  if (!pair) return
  const entry = tray.windows.find((w) => w.id === pair.into)
  const exit = tray.windows.find((w) => w.id === pair.out)
  function local(w, point) {
    if (!w?.gate || w.axis !== 2 || w.open) return false
    const { at, size } = w.gate
    const gaps = [0, 1].map((k) => Math.max(0, Math.abs(at[k] - point[k]) - size[k] / 2))
    return Math.hypot(...gaps) <= span / 3
  }
  if (!local(entry, h.from) || !local(exit, h.to)) return
  return { entry, exit }
}

// During the search, push each conductor away from the usable rim. Sheet
// obstacles alone describe only the metal cutout, often larger than its
// trimmed aperture. Reserve 0.25 mm for the final curvature relaxation.
export function guideRims({ gate: { at, size } }) {
  const walls = []
  for (const k of [0, 1])
    for (const sign of [-1, 1]) {
      const c = at.slice(),
        s = size.slice()
      const band = 3.2
      c[k] += sign * (s[k] / 2 + band / 2 - 0.25)
      s[k] = band
      walls.push({
        min: c.map((v, i) => v - s[i] / 2),
        max: c.map((v, i) => v + s[i] / 2),
        label: '穿线孔护边',
      })
    }
  return walls
}
