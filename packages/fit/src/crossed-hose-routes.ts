import type { RouteScene, RouteSpec, TrayCheck } from './types.ts'
// Two perpendicular fittings can have much more tube than the direct
// chord can absorb. Spread the slack along the cross axis, then return
// over the tray. Waypoints are control vertices; the circular fillets
// stay inside the case even when a vertex itself lies outside the wall.
// The existing solver checks the exact cut length, both end tangents,
// bend limit, walls, all obstacles, self-intersection and other lines.
export function crossedHoseRoutes(spec: RouteSpec, scene: RouteScene, tryPath: TrayCheck) {
  const { av, bv, ta, tb, free, minR: r, h } = spec
  if (h.kind !== 'gpu-hose' || !scene.bounds || !h.bundle || Math.abs(ta.dot(tb)) > 1e-5) return
  const chord = bv.clone().sub(av)
  const rise = chord.dot(ta)
  if (free < 1.55 * chord.length() || rise < r || chord.dot(tb) > -r || r < 1) return
  const cross = ta.clone().cross(tb).normalize()
  if (chord.dot(cross) < 0) cross.negate()
  let wall = Infinity
  for (let k = 0; k < 3; k++) {
    const d = tb.getComponent(k)
    if (Math.abs(d) < 1e-5) continue
    const edge = (d > 0 ? scene.bounds.max : scene.bounds.min)[k]! - Math.sign(d) * h.radius
    wall = Math.min(wall, (edge - bv.getComponent(k)) / d)
  }
  if (!(wall > 2 * r && wall < Infinity)) return
  const pointA = av.clone(),
    pointB = bv.clone(),
    mid = av.clone()
  const seq = (i: number, step: number) => (i * step) % 1
  // Try opposite sides of the fittings so a hose coming from the
  // opposite bank can travel through the centre. On a short span
  // absorb excess length outboard using a broad, rising return.
  const shortSpan = Math.abs(chord.dot(cross)) < 3 * r
  let count = 0
  for (let i = 1; i <= 640 && count < 20; i++) {
    const u = seq(i, 0.618033989),
      v = seq(i, 0.414213562)
    const w = seq(i, 0.732050808),
      x = seq(i, 0.31662479),
      y = seq(i, 0.645751311)
    if (shortSpan) {
      pointA.copy(av).addScaledVector(ta, r * (0.58 + 0.88 * u * u))
      pointB.copy(bv).addScaledVector(tb, wall * (1.12 + 0.3 * v))
      mid
        .copy(av)
        .addScaledVector(cross, -r * (2.5 + 2.2 * w))
        .addScaledVector(ta, rise + r * (0.15 + 1.18 * x))
        .addScaledVector(tb, r * (0.18 - 2.7 * y))
    } else {
      pointA.copy(av).addScaledVector(ta, rise * (0.58 + 0.63 * u))
      pointB.copy(bv).addScaledVector(tb, wall * (0.69 + 0.36 * v))
      mid
        .copy(av)
        .addScaledVector(cross, free * (0.395 + 0.116 * w))
        .addScaledVector(ta, -r * (0.65 + 2.28 * x))
        .addScaledVector(tb, r * (0.6 + 2.4 * y))
    }
    if (tryPath([av, pointA.clone(), mid.clone(), pointB.clone(), bv])) count++
  }
}
