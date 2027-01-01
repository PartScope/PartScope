import type { Wire } from './routes.ts'
import type { Vector3 } from 'three'
import type { SelectedRoutes, RouteScene, RouteSpec, RouteCandidate, RouteTools, WireGate } from './types.ts'
import { Vector3 as V } from 'three'

// Optional post-pass on an already complete solve. Only two hub-connected
// fan leads are eligible. All other paths, joints and keepouts remain fixed.
// A narrow deck-level window feeds the low strap. A wider side aperture
// feeds the next strap. Both runs then share at least two physical loops.

function pairRetained(
  selected: SelectedRoutes,
  scene: RouteScene,
  { skeleton, inspect, clearanceTest, rearTravel, passesThrough }: RouteTools,
) {
  const tray = scene.tray
  if (!tray?.windows?.length || !tray.anchors?.length) return
  const anchors = tray.anchors
    .filter((a) => !a.tieSlot && (!a.style || a.style === 'strap') && a.size[0] > a.size[1] * 1.5)
    .sort((a, b) => a.at[1] - b.at[1])
  if (anchors.length < 3) return
  const wires = [...selected].filter(([, c]) => {
    const s = c.spec,
      h = s.h
    return (
      h.family === 'pwm' &&
      h.hub &&
      h.joint &&
      s.allowSlack &&
      s.ta.z < -0.9999 &&
      Math.abs(s.tb.x) > 0.9999 &&
      s.bv.y - s.av.y > 6 * s.minR
    )
  })
  for (const [i, a] of wires)
    for (const [j, b] of wires) {
      if (i === j || a.spec.h.hub !== b.spec.h.hub) continue
      const s = a.spec,
        t = b.spec,
        r = s.minR,
        sign = -Math.sign(s.tb.x),
        limit = Math.max(s.h.radius, t.h.radius)
      if (
        Math.abs(t.minR - r) > 0.1 * r ||
        Math.abs(s.bv.x - t.bv.x) > r ||
        t.tb.x * s.tb.x < 0.9999 ||
        s.bv.y <= t.bv.y ||
        sign * (t.av.x - s.av.x) < 4 * r
      )
        continue
      const [low, mid, top] = anchors
      if (!low || !mid || !top) continue
      if (
        Math.abs(low.at[0] - mid.at[0]) > r ||
        Math.abs(mid.at[0] - top.at[0]) > r ||
        low.at[1] < Math.max(s.av.y, t.av.y) + r ||
        t.bv.y < top.at[1] + top.size[1] / 2 + limit ||
        sign * (s.bv.x - low.at[0]) < 6 * r ||
        sign * (s.av.x - low.at[0]) > 0 ||
        sign * (t.av.x - low.at[0]) < 0
      )
        continue
      const near = tray.windows.filter(
        (w) => Math.abs(w.at[2] - tray.plane) < w.size[2] && w.size[1] > 2 * limit,
      )
      const narrow = near.find(
        (w) =>
          Math.abs(w.at[0] - s.av.x) < w.size[0] / 2 - limit &&
          w.at[1] < s.av.y &&
          s.av.y - w.at[1] < 3 * r &&
          w.size[1] < 1.5 * r &&
          w.size[0] > 3 * r,
      )
      const wide = near.find(
        (w) =>
          Math.abs(w.at[0] - t.av.x) < w.size[0] / 2 - limit &&
          w.at[1] > t.av.y &&
          w.at[1] < mid.at[1] &&
          w.size[1] > 3 * r,
      )
      if (!narrow || !wide) continue
      const locked = [...selected].filter(([k]) => i !== k && j !== k).map(([, v]) => v)
      const test = (spec: RouteSpec, points: Vector3[], min: number) => {
        const raw = skeleton(points, spec)
        if (!raw) return
        const c = inspect(raw, spec, scene, () => null)
        if (
          !c ||
          !c.joint ||
          !spec.h.joint ||
          c.joint.at[2] > tray.plane ||
          c.joint.start > (spec.h.joint.before ?? 0) - spec.h.joint.size[2] / 2 ||
          locked.some((q) => !clearanceTest(c.segments, q.segments))
        )
          return
        c.backRun = rearTravel(c.segments, tray.plane)
        if (c.backRun < min) return
        c.guide = spec.guides?.find((g) => !g.inactive && passesThrough(c.segments, g.via))
        return c
      }
      const along = (c: RouteCandidate, anchor: WireGate) => {
        for (const line of c.path.pieces) {
          if (line.radius || line.dir.y < 0.99999) continue
          const { at, size } = anchor,
            k = c.spec.h.radius
          if (Math.abs(line.at.x - at[0]) + k > size[0] / 2 || Math.abs(line.at.z - at[2]) + k > size[2] / 2)
            continue
          if (line.at.y <= at[1] - size[1] / 2 && line.at.y + line.end - line.start >= at[1] + size[1] / 2)
            return true
        }
        return false
      }
      if (along(a, mid) && along(a, top) && along(b, mid) && along(b, top)) continue
      const lane = low.at[0] - sign * 0.15 * low.size[0],
        z = low.at[2] - 0.11 * r
      const ns = s.av.clone(),
        x = s.av.x + sign * 0.96 * r,
        wy = narrow.at[1],
        end = s.bv
      ns.z -= 1.28 * r
      const lhs = test(
        s,
        [
          s.av,
          ns,
          new V(x, wy + 0.04 * r, narrow.at[2] + 0.7 * r),
          new V(x, wy, z),
          new V(lane, low.at[1] - 2.4 * r, z),
          new V(lane, end.y, z),
          new V(end.x - sign * 3.7 * r, end.y, z),
          new V(end.x - sign * 1.5 * r, end.y, end.z),
          end,
        ],
        rearTravel(a.segments, tray.plane),
      )
      if (!lhs || !along(lhs, low) || !along(lhs, mid)) continue
      const tail = t.bv
      for (const depth of [0.86, 0.94, 0.9, 0.97, 1])
        for (const offset of [0.5, 0.45, 0.55])
          for (const shoulder of [1.5, 1.36, 1.26])
            for (const lead of [2.35, 2.05, 2.65]) {
              const entry = t.av.clone(),
                x = lane + sign * offset * r,
                Z = low.at[2] + 0.02 * r
              entry.z -= 0.66 * r
              const d = z - depth * r
              const rhs = test(
                t,
                [
                  t.av,
                  entry,
                  new V(t.av.x - sign * 0.31 * r, wide.at[1] - 0.8 * r, d),
                  new V(low.at[0] + sign * shoulder * r, low.at[1] + 1.85 * r, d),
                  new V(x, mid.at[1] - lead * r, Z),
                  new V(x, tail.y, Z),
                  new V(low.at[0] + sign * 2.5 * r, tail.y, tail.z),
                  tail,
                ],
                rearTravel(b.segments, tray.plane),
              )
              if (!rhs || !along(rhs, mid) || !clearanceTest(lhs.segments, rhs.segments)) continue
              selected.set(i, lhs)
              selected.set(j, rhs)
              return [i, j]
            }
    }
}

// Follow the straighter long run, preserving the packed end turns. No part,
// pin coordinate, absolute dimension or product-specific placement assumed.
function followPower(
  selected: SelectedRoutes,
  scene: RouteScene,
  { skeleton, inspect, clearanceTest, rearTravel, passesThrough, longestConductor }: RouteTools,
) {
  const tray = scene.tray
  if (!tray) return
  const lines: {
    i: number
    c: RouteCandidate
    h: Wire
    s: RouteSpec
    span: { start: Vector3; end: Vector3; dir: Vector3; j: number; length: number }
    slack: number
  }[] = []
  for (const [i, c] of selected) {
    const s = c.spec,
      { h } = s
    if (!s.allowSlack || h.family !== 'eps' || !h.budget || !c.control?.length) continue
    let span: { start: Vector3; end: Vector3; dir: Vector3; j: number; length: number } | undefined
    for (let j = 2; j < c.control.length - 3; j++) {
      const start = c.control[j]!,
        end = c.control[j + 1]!
      if (Math.max(start.z, end.z) + h.radius >= tray.plane) continue
      const dir = end.clone().sub(start),
        length = dir.length()
      if (length < 5 * s.minR || (span && span.length >= length)) continue
      span = { start, end, j, dir: dir.normalize(), length }
    }
    if (!span) continue
    const actual = longestConductor(c.path, h)
    if (actual == null) continue
    const slack = h.length - actual
    lines.push({ i, c, h, s, span, slack })
  }
  lines.sort((a, b) => b.slack - a.slack || a.i - b.i)
  const moved = new Set<number>()
  for (const p of lines)
    for (const ref of lines) {
      if (
        p.slack <= ref.slack ||
        p.slack < 2 ||
        moved.has(p.i) ||
        moved.has(ref.i) ||
        p.span.dir.dot(ref.span.dir) < 0.985 ||
        Math.abs(p.span.dir.y) < 0.85
      )
        continue
      const w = p.h.radius + ref.h.radius
      const sign = Math.sign(p.span.end.x - ref.span.end.x)
      const side = sign * (p.span.start.x - ref.span.start.x)
      if (
        side < w ||
        side > 3.5 * w ||
        Math.abs(p.span.end.x - ref.span.end.x) < 2 * w ||
        Math.abs(p.span.end.y - ref.span.end.y) > 3 * w ||
        Math.abs(p.span.start.y - ref.span.start.y) > 3 * w
      )
        continue
      const candidates = [0.8, 0.75, 0.7, 0.65]
      for (const fraction of candidates) {
        const mid = ref.span.start.clone().lerp(ref.span.end, fraction)
        mid.x += sign * 1.5 * w
        if ((p.span.start.clone().lerp(p.span.end, fraction).x - mid.x) * sign < 0.35 * w) continue
        const pts = p.c.control.slice()
        pts.splice(p.span.j + 1, 0, mid)
        const raw = skeleton(pts, p.s)
        if (!raw) continue
        const c = inspect(raw, p.s, scene, () => null)
        if (
          !c ||
          c.clearance < p.c.clearance ||
          [...selected].some(([k, q]) => p.i !== k && !clearanceTest(c.segments, q.segments))
        )
          continue
        c.guide = p.s.guides?.find((g) => !g.inactive && passesThrough(c.segments, g.via))
        if (p.c.guide && !c.guide) continue
        c.backRun = rearTravel(c.segments, tray.plane)
        if (c.backRun < rearTravel(p.c.segments, tray.plane)) continue
        if (c.path.pieces[0] && p.c.path.pieces[0]?.roll) c.path.pieces[0].roll = p.c.path.pieces[0].roll
        c.longest = longestConductor(c.path, p.h)
        if (
          c.longest == null ||
          !Number.isFinite(c.longest) ||
          (p.h.length != null && c.longest > p.h.length - 2)
        )
          continue
        selected.set(p.i, c)
        moved.add(p.i)
        moved.add(ref.i)
        break
      }
    }
  return [...moved]
}

// Optional: bind a floor-exit SATA power line to a hub through two existing
// broad fabric loops. Every proposal is independently checked in the full assembly.

function strapSupply(
  selected: SelectedRoutes,
  scene: RouteScene,
  { skeleton, inspect, clearanceTest, rearTravel, passesThrough, longestConductor }: RouteTools,
) {
  const tray = scene.tray
  const anchors = tray?.anchors
    ?.filter((a) => !a.tieSlot && (!a.style || a.style === 'strap') && a.size[0] > a.size[1] * 1.5)
    .sort((a, b) => a.at[1] - b.at[1])
  if (!anchors || anchors.length < 2) return
  const [low, mid] = anchors
  if (!low || !mid || !tray) return
  const [x, y, z] = low.at,
    w = low.size[0]
  for (const [i, c] of selected) {
    const s = c.spec,
      { av, bv, h, minR: r, ta, tb } = s
    if (
      !s.allowSlack ||
      h.family !== 'sata' ||
      !h.budget ||
      Math.abs(ta.x) < 0.99999 ||
      tb.y > -0.99999 ||
      av.y >= y - 3 * r ||
      bv.y <= mid.at[1] + 2 * r ||
      bv.z > tray.plane ||
      av.z < tray.plane ||
      Math.abs(mid.at[0] - x) > 0.1 * r ||
      Math.abs(mid.at[2] - z) > 0.1 * r ||
      (bv.x - x) * ta.x < 4 * r ||
      (av.x - x) * ta.x > 0 ||
      w < r * 2 ||
      w > r * 4
    )
      continue
    const side = ta.x
    const locked = [...selected].filter(([k]) => k !== i).map(([, v]) => v)
    const back0 = rearTravel(c.segments, tray.plane)
    // The leftmost usable lane leaves two narrower adjacent lanes for PWM leads.
    for (const k of [0.337, 0.333, 0.342, 0.35])
      for (const depth of [0.27, 0.24, 0.22, 0.29])
        for (const cross of [0.63, 0.68, 0.7])
          for (const up of [2.3, 3.3, 3.6, 2.8]) {
            const lane = x - side * w * k,
              inner = z - r * depth,
              tail = bv.y - r * 1.02
            const p = [
              av,
              new V(av.x + side * 3.05 * r, av.y, av.z),
              new V(x + side * 0.67 * r, av.y, z - 0.56 * r),
              new V(lane + side * 0.28 * r, y - up * r, z - 0.56 * r),
              new V(lane, y - 1.33 * r, inner),
              new V(lane, tail, inner),
              new V(x + side * 1.15 * r, tail, z - r * cross),
              new V(bv.x - side * 2.3 * r, tail, z - r * cross),
              new V(bv.x, tail, bv.z),
              bv,
            ]
            const curve = skeleton(p, s)
            if (!curve || curve.path.length > h.length * 0.94) continue
            const q = inspect(curve, s, scene, () => null)
            if (
              !q ||
              q.clearance < 0.6 ||
              q.wall < 1 ||
              locked.some((o) => !clearanceTest(q.segments, o.segments, 0.71))
            )
              continue
            const span = q.path.pieces.find(
              (e) => !e.radius && e.dir.y > 0.99999 && Math.abs(e.at.x - lane) < 0.01,
            )
            if (
              !span ||
              span.at.y > low.at[1] - low.size[1] * 0.5 ||
              span.at.y + span.end - span.start < mid.at[1]
            )
              continue
            q.guide = s.guides?.find((g) => !g.inactive && passesThrough(q.segments, g.via))
            if (c.guide && !q.guide) continue
            q.backRun = rearTravel(q.segments, tray.plane)
            q.longest = longestConductor(q.path, h)
            if (
              q.backRun < back0 ||
              q.longest == null ||
              !Number.isFinite(q.longest) ||
              q.longest > h.length - 2
            )
              continue
            selected.set(i, q)
            return i
          }
  }
}

export function strapRoutes(selected: SelectedRoutes, scene: RouteScene, tools: RouteTools) {
  if (!scene.tray) return
  pairRetained(selected, scene, tools)
  followPower(selected, scene, tools)
  strapSupply(selected, scene, tools)
}
