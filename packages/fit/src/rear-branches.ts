import type { Vector3 } from 'three'
import type {
  RouteSpec,
  RouteCandidate,
  SelectedRoutes,
  Separation,
  RouteScene,
  CheckRoute,
  Requests,
  RouteTools,
  WireGate,
  TrayChannel,
  Triple,
  Pair,
} from './types.ts'
import { rearTravel } from './tray-routes.ts'
// Local post-pack refinement. Coordinates are the live tray, connector
// and fitted strap measurements. Only existing complete routes are
// eligible; no path can be deleted or accepted without the native check.
const point = (s: RouteSpec, x: number, y: number, z: number) => s.av.clone().set(x, y, z)
const mid = (q: WireGate) => q.gate?.at || q.at
const dims = (q: WireGate) => q.gate?.size || q.size
const fits = (q: WireGate, k: 0 | 1 | 2, value: number, r = 0) =>
  Math.abs(mid(q)[k] - value) + r <= dims(q)[k] * 0.5
const corners = (c: RouteCandidate) =>
  c.control?.slice(1, -1) ||
  c.path.pieces
    .filter((p) => p.radius != null && p.radius > 0)
    .map((p) =>
      p.at.clone().addScaledVector(p.dir, p.radius! * Math.tan((p.end - p.start) / (2 * p.radius!))),
    )
const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

// Preserve connector tangents and the upper window of each EPS. Two
// parallel lanes occupy the same empty part of a longitudinal channel.
// Try shoulders in pairs. A failed joint fit leaves both leads alone.
function pairedReturns(
  selected: SelectedRoutes,
  branches: TrayChannel[],
  accept: (id: number, points: Vector3[], skip: number[]) => RouteCandidate | undefined,
  separation: Separation,
  gap: number,
  longest: RouteTools['longestConductor'],
) {
  if (typeof longest !== 'function') return
  const pair = [...selected]
    .filter(([, c]) => {
      const s = c.spec
      return (
        s?.h.family === 'eps' &&
        s.allowSlack &&
        s.h.budget &&
        Math.abs(s.ta.x) > 0.99999 &&
        s.tb.z > 0.99999 &&
        s.bv.y > s.av.y
      )
    })
    .sort((a, b) => a[1].spec.bv.x - b[1].spec.bv.x)
  if (pair.length !== 2) return
  const controls = pair.map(([, c]) => corners(c))
  if (controls.some((a) => a.length !== 5)) return
  const a = pair[0]![1].spec,
    b = pair[1]![1].spec
  const pitch = a.h.radius + b.h.radius + 2.5 * gap
  const r = Math.max(a.minR, b.minR),
    rho = Math.max(a.h.radius, b.h.radius)
  const ids = pair.map(([i]) => i)
  const x0 = Math.min(...controls.map((c) => c[2]!.x)),
    x1 = Math.max(...controls.map((c) => c[1]!.x))
  const start = Math.max(...controls.map((c) => c[1]!.y)),
    stop = Math.min(...controls.map((c) => c[2]!.y))
  const maxLength = pair.map(([, c]) =>
    Math.min(c.spec.h.budget! - 2, (longest(c.path, c.spec.h) ?? -Infinity) + 0.65 * c.spec.minR),
  )
  for (const {
    at: [x, y, z],
    size: [w, h, d],
  } of branches) {
    if (x < x0 || x > x1 || w < pitch + 2 * rho || d < 2 * rho + gap || stop - start < 6 * r) continue
    const low = Math.max(y - h / 2 + 1.5 * r, start + 2 * r)
    const high = Math.min(y + h / 2 - 1.5 * r, stop - 2.6 * r)
    if (high - low < 3 * r) continue
    const depth = clip(
      (controls[0]![2]!.z + controls[1]![2]!.z) / 2,
      z - d / 2 + rho + gap,
      z + d / 2 - rho - gap,
    )
    const candidates: [RouteCandidate[], RouteCandidate[]] = [[], []]
    for (const [k, [id, c]] of pair.entries()) {
      const s = c.spec,
        R = s.minR
      const [neck, shoulder, port, peak, end] = controls[k]! as [Vector3, Vector3, Vector3, Vector3, Vector3]
      const lane = x + (k - 0.5) * pitch
      const outer = Math.abs(lane - port.x) > R
      const offsets: Triple[] = outer
        ? [
            [0.65, 0.2, 0],
            [0.4, 0.2, 0],
            [0.52, 0.16, 0.04],
            [0.25, 0.1, 0],
            [0, 0, 0],
          ]
        : [
            [0.37, 0.02, 0.08],
            [0.1, 0.02, 0.08],
            [0.25, 0.1, 0],
            [0, 0, 0],
          ]
      for (const [dx, dy, dz] of offsets) {
        const back = shoulder.clone()
        back.x -= s.ta.x * R * dx
        back.y += R * dy
        back.z += R * dz
        const exit = peak.clone(),
          tip = end.clone()
        exit.z = tip.z = s.bv.z + R * 1.02
        const q = accept(
          id,
          [neck, back, point(s, lane, low, depth), point(s, lane, high, depth), port, exit, tip],
          ids,
        )
        if (!q || q.clearance < 0.16) continue
        q.longest = longest(q.path, s.h)
        if (q.longest != null && q.longest <= maxLength[k]!) candidates[k]!.push(q)
      }
    }
    let best = Infinity,
      winner: [RouteCandidate, RouteCandidate] | undefined
    for (const left of candidates[0])
      for (const right of candidates[1]) {
        const sep = separation(left, right)
        if (sep < gap) continue
        const cost =
          Math.max(left.longest!, right.longest!) + 0.12 * (left.longest! + right.longest!) + 1 / (sep + 0.2)
        if (cost < best) {
          best = cost
          winner = [left, right]
        }
      }
    if (winner) {
      for (const [k, id] of ids.entries()) selected.set(id, winner[k]!)
      return
    }
  }
}

// Clip a transverse run to every fitted obstacle, from the board
// backing toward the closed side door. Check the rounded sweep too.
function backGap(scene: RouteScene, x0: number, x1: number, y: number, r: number) {
  const lo = Math.min(x0, x1) - r,
    hi = Math.max(x0, x1) + r
  if (!scene.bounds || !scene.tray) return []
  const slots: Pair[] = [[scene.bounds.min[2], scene.tray.plane]]
  for (const { min, max } of scene.obstacles) {
    if (min[0] > hi || max[0] < lo || min[1] > y + r || max[1] < y - r) continue
    for (let i = slots.length - 1; i >= 0; i--) {
      const [a, b] = slots[i]!
      if (max[2] <= a || min[2] >= b) continue
      slots.splice(i, 1)
      if (min[2] - a > 2 * r) slots.push([a, min[2]])
      if (b - max[2] > 2 * r) slots.push([max[2], b])
    }
  }
  return slots.sort((a, b) => b[1] - a[1]).map(([a, b]) => (a + b) / 2)
}
function caseSignal(
  s: RouteSpec,
  scene: RouteScene,
  holes: WireGate[],
  anchors: WireGate[],
  offer: (points: Vector3[]) => boolean,
) {
  const { av, bv, minR: r, h } = s,
    R = h.radius
  const tray = scene.tray
  if (!tray || !scene.bounds || !scene.obstacles || s.ta.z > -0.999 || bv.y - av.y < 4 * r) return
  for (const belt of anchors.filter(
    (t) => t.axis === 1 && t.at[1] > av.y + 3 * r && t.at[1] < bv.y - 2 * r,
  )) {
    const [x, y, z] = belt.at
    const openings = holes.filter(
      (q) =>
        q.axis === 2 &&
        !q.open &&
        Math.abs(mid(q)[2] - tray.plane) < r &&
        Math.abs(mid(q)[0] - bv.x) < 4 * r &&
        Math.abs(mid(q)[0] - bv.x) > 1.8 * r &&
        fits(q, 1, bv.y, R),
    )
    for (const port of openings) {
      const [px, py] = mid(port),
        bottom = py - dims(port)[1] / 2
      for (const shelf of [bottom + R + 0.45 * r, bottom + R + 0.7 * r]) {
        if (shelf < y + 1.6 * r || shelf > bv.y - R) continue
        for (const depth of backGap(scene, x, px, shelf, R + 0.15)) {
          if (Math.abs(depth - z) > 2 * r) continue
          const top = bv.z + r * 1.25
          if (
            offer([
              point(s, av.x, av.y, tray.plane - 2 * R),
              point(s, x, av.y + 3 * r, z),
              point(s, x, y, z),
              point(s, x, shelf, depth),
              point(s, px, shelf, depth),
              point(s, px, shelf, top),
              point(s, bv.x, bv.y, top),
            ])
          )
            return
        }
      }
    }
  }
}

// Leave a top fan through a transverse hole in the web. Turn at the
// overhead beam and descend through an existing strap into a cross slot.
function topFan(
  s: RouteSpec,
  holes: WireGate[],
  anchors: WireGate[],
  branches: TrayChannel[],
  offer: (points: Vector3[]) => boolean,
) {
  const { av, bv, minR: r, h } = s,
    R = h.radius
  if (s.ta.z > -0.99999 || av.y - bv.y < 6 * r) return
  const web = holes.find(
    (q) =>
      q.axis === 2 &&
      fits(q, 0, av.x, R) &&
      mid(q)[1] < av.y &&
      av.y - mid(q)[1] < 3 * r &&
      mid(q)[2] < av.z - r &&
      mid(q)[2] > av.z - 4 * r,
  )
  if (!web) return
  const [, start, depth] = mid(web)
  const upper = anchors
    .filter((a) => a.axis === 1 && a.at[1] > bv.y + 3 * r && a.at[1] < start - 2 * r)
    .sort((a, b) => b.at[1] - a.at[1])
  for (const belt of upper) {
    const [x, y, z] = belt.at
    const port = holes.find(
      (q) => q.axis === 1 && mid(q)[1] < start - r && mid(q)[1] > y + r && fits(q, 0, x, R),
    )
    if (!port) continue
    const sign = Math.sign(bv.x - x)
    const strips = anchors.filter(
      (a) => a.axis === 0 && (a.at[0] - x) * sign > r && a.at[1] < y - r && a.at[1] > bv.y + r,
    )
    for (const strip of strips) {
      const cross = holes.find(
        (q) =>
          q.axis === 0 &&
          fits(strip, 1, mid(q)[1], R) &&
          fits(strip, 2, mid(q)[2], R) &&
          Math.abs(mid(q)[0] - strip.at[0]) < r,
      )
      if (!cross) continue
      const [, cy, cz] = mid(cross)
      const outside = holes.find(
        (q) => q.axis === 0 && (mid(q)[0] - bv.x) * sign > 0 && fits(q, 1, cy, R) && fits(q, 2, cz, R),
      )
      if (!outside) continue
      for (const lane of branches) {
        if (!fits(lane, 2, cz, R) || !fits(lane, 1, bv.y, R) || (lane.at[0] - bv.x) * sign < r) continue
        const bx = mid(port)[0],
          bz = mid(port)[2] - 0.26 * dims(port)[2]
        const top = bv.z + 1.28 * r
        for (const dx of [2.015, 2.055, 2.15, 2.4]) {
          const edge = bv.x + sign * dx * r
          if (!fits(lane, 0, edge, R)) continue
          for (const neck of [0.92, 0.75, 1.03]) {
            if (
              offer([
                point(s, av.x, av.y, av.z - r * neck),
                point(s, av.x, start, depth),
                point(s, av.x, start, bz),
                point(s, bx, start, bz),
                point(s, x, y + 2.3 * r, z),
                point(s, x, cy, cz),
                point(s, edge, cy, cz),
                point(s, edge, bv.y, cz),
                point(s, edge, bv.y, top),
                point(s, bv.x, bv.y, top),
              ])
            )
              return
          }
        }
      }
    }
  }
}
// Reach a deck opening by way of the upright return in the frame. Follow
// the outer edge of the same rear channel as the wider vertical bundle.
function floorFan(
  s: RouteSpec,
  holes: WireGate[],
  branches: TrayChannel[],
  offer: (points: Vector3[]) => boolean,
) {
  const { av, bv, minR: r, h } = s,
    R = h.radius,
    sign = Math.sign(s.ta.x)
  if (Math.abs(s.ta.x) < 0.99999 || bv.y - av.y < 4 * r) return
  const candidates = holes.filter(
    (q) =>
      q.axis === 2 &&
      !q.open &&
      (mid(q)[0] - av.x) * sign > 2 * r &&
      Math.abs(mid(q)[1] - av.y) < 2 * r &&
      mid(q)[2] < av.z - 2 * r,
  )
  for (const web of candidates) {
    const [x, y, z] = mid(web)
    const port = holes.find(
      (q) =>
        q.axis === 1 && fits(q, 0, x, R) && mid(q)[1] > y + r && mid(q)[1] < y + 3 * r && mid(q)[2] < z - r,
    )
    if (!port) continue
    const [px, py, pz] = mid(port)
    for (const lane of branches) {
      if (!fits(lane, 1, bv.y, R) || (lane.at[0] - bv.x) * sign < 2 * r || (px - lane.at[0]) * sign < 2 * r)
        continue
      const [, , lz] = lane.at
      const end = bv.z + 1.24 * r
      for (const dx of [0, -0.3, -0.5]) {
        const gate = px + sign * dx * r
        if (!fits(web, 0, gate, R) || !fits(port, 0, gate, R)) continue
        for (const pad of [1.7, 2.5, 1.4]) {
          const edge = lane.at[0] + sign * (lane.size[0] / 2 - pad * R)
          const shelf = py + 1.3 * r
          if (
            offer([
              point(s, av.x + 1.6 * r * sign, av.y, av.z),
              point(s, gate, y, av.z - 3.4 * r),
              point(s, gate, y, pz),
              point(s, gate, shelf, pz),
              point(s, gate, shelf, lz),
              point(s, edge, shelf, lz),
              point(s, edge, bv.y, lz),
              point(s, edge, bv.y, end),
              point(s, bv.x, bv.y, end),
            ])
          )
            return
        }
      }
    }
  }
}

export function dressRoutes(
  selected: SelectedRoutes,
  scene: RouteScene,
  check: CheckRoute,
  separation: Separation,
  gap: number,
  longest: RouteTools['longestConductor'],
) {
  const tray = scene?.tray
  if (!tray?.passages?.length || !tray.channels?.length || !tray.anchors?.length) return
  const holes = [...(tray.windows || []), ...tray.passages].filter((q) => q.axis != null)
  const branches = tray.channels.filter((q) => q.branch && q.axis === 1)
  if (!branches.length) return
  const accept = (id: number, points: Vector3[], skip = [id]) => {
    const old = selected.get(id)
    if (!old) return
    const s = old.spec
    if (
      points.length < 2 ||
      points[0]!.clone().sub(s.av).dot(s.ta) < 0.001 ||
      points.at(-1)!.clone().sub(s.bv).dot(s.tb) < 0.001
    )
      return
    const c = check(s, [s.av, ...points, s.bv])
    if (!c || (old.guide && !c.guide)) return
    for (const [key, other] of selected) if (!skip.includes(key) && separation(c, other) < gap) return
    const backRun = rearTravel(c.segments, tray.plane)
    if (old.backRun && backRun < 0.85 * old.backRun) return
    return Object.assign(c, { backRun })
  }
  pairedReturns(selected, branches, accept, separation, gap, longest)
  for (const [id, old] of selected) {
    const s = old.spec,
      h = s.h
    if (!s.allowSlack || s.tb.z < 0.99999 || h.control || h.hub || h.module || h.joint) continue
    const offer = (points: Vector3[]) => {
      const c = accept(id, points)
      if (!c || c.backRun < 2 * s.minR || c.backRun <= rearTravel(old.segments, tray.plane)) return false
      selected.set(id, c)
      return true
    }
    if (h.family === 'usb2' && h.chassisCircuit) caseSignal(s, scene, holes, tray.anchors, offer)
    if (h.family === 'pwm') {
      if (s.ta.z < -0.99999) topFan(s, holes, tray.anchors, branches, offer)
      else if (Math.abs(s.ta.x) > 0.99999) floorFan(s, holes, branches, offer)
    }
  }
}

// Low daisy chains often have a reversible outlet. A front exit may be
// shorter but cross the entire graphics card. Try the opposite outlet,
// the rear rail and a return in the gap between board and card first.
// Never alter the module pose or grant a pass through a solid tray.
export function returnAtEdge(
  selected: SelectedRoutes,
  requests: Requests,
  scene: RouteScene,
  check: CheckRoute,
  clearanceTest: RouteTools['clearanceTest'],
) {
  const tray = scene.tray
  if (!tray?.channel || !tray.channels?.length || !tray.windows?.length) return
  const plane = tray.plane
  for (const [id, old] of selected) {
    const request = requests[id]
    if (
      !request?.allowSlack ||
      !['pwm', 'usb2', 'pcie'].includes(request.h.family || '') ||
      request.h.hub ||
      request.h.joint ||
      (request.h.budget && request.h.budget < request.distance)
    )
      continue
    for (const s of [request, ...(request.exits || [])]) {
      if (s.ta.z > -0.99999 || s.tb.z < 0.99999) continue
      const { av, bv, minR: r, h } = s,
        R = h.radius
      const sign = Math.sign(av.x - bv.x),
        up = Math.sign(bv.y - av.y)
      if (
        Math.abs(av.x - bv.x) < 9 * r ||
        Math.abs(bv.y - av.y) < 5 * r ||
        av.z < plane + 2 * r ||
        bv.z < plane + r ||
        rearTravel(old.segments, plane) > 3 * r
      )
        continue
      const locked = [...selected].filter(([i]) => id !== i).map(([, c]) => c)
      const near = tray.windows
        .concat(tray.passages || [])
        .filter(
          (w) =>
            w.axis === 2 &&
            w.gate &&
            (w.gate.at[1] - av.y) * up > r &&
            (bv.y - w.gate.at[1]) * up > 2 * r &&
            Math.abs(w.gate.at[0] - bv.x) < 6 * r,
        )
      const returns = near.slice(0, 6).map((w): Pair => [w.gate!.at[0], w.gate!.at[1]])
      // Search the uncovered plate edges as well as named apertures.
      for (const dx of [-2.4, 2.4, -2.2, 2.2, -3, 3, -4, 4])
        for (const dy of [4.5, 3.7, 2.7]) returns.push([bv.x + sign * dx * r, bv.y - up * dy * r])
      const back = tray.channel.at[2]
      const v = (x: number, y: number, z: number) => point(s, x, y, z)
      let best: RouteCandidate | undefined,
        cost = Infinity,
        seen = 0
      for (const [x, y] of returns) {
        if (seen > 16) break
        for (const t of [0, 0.33, -0.33]) {
          const z = back + tray.channel.depth * t
          if (z + R >= plane) continue
          for (const depth of [1, 0.85, 1.25]) {
            const edge = plane + depth * r,
              lead = bv.z + 1.2 * r
            if (edge - z < 2 * r || lead - edge < 2 * r) continue
            const c = check(s, [
              av,
              v(av.x, av.y, z),
              v(x, av.y, z),
              v(x, y, z),
              v(x, y, edge),
              v(x, bv.y, edge),
              v(x, bv.y, lead),
              v(bv.x, bv.y, lead),
              bv,
            ])
            if (!c || (old.guide && !c.guide) || locked.some((o) => !clearanceTest(c.segments, o.segments)))
              continue
            c.backRun = rearTravel(c.segments, plane)
            if (c.backRun < 0.6 * Math.abs(av.x - bv.x)) continue
            const score = c.path.length - 0.42 * c.backRun + R / (0.2 + c.clearance) + (c.guide ? 0 : 2 * r)
            if (score < cost) {
              best = c
              cost = score
            }
            seen++
          }
        }
      }
      if (best) {
        selected.set(id, best)
        break
      }
    }
  }
}
