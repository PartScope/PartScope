import type { PathPiece } from './flex.ts'
import type { Vector3 } from 'three'
import type { Bounds, RouteSpec, RouteScene, BuildCurve, TrayCheck } from './types.ts'
import { hoseReturn } from './hose-detour.ts'

// For an axis-aligned arc the extrema on a wall's normal occur at an
// endpoint or a stationary point of the corresponding sinusoid. A full
// arc plus the tube radius is conservative, without chord sag inflation.
export function arcWallGap(arc: PathPiece, radius: number, bounds: Bounds) {
  if (!arc.radius || !arc.side) throw new Error('Incomplete circular arc')
  const stop = (arc.end - arc.start) / arc.radius
  let gap = Infinity
  // Project a fourth time for an inclined rack's desktop plane.
  const floor = bounds.floor
  for (let k = 0; k < (floor ? 4 : 3); k++) {
    const value = (v: Vector3) =>
      k < 3 ? v.getComponent(k) : v.x * floor!.normal[0] + v.y * floor!.normal[1] + v.z * floor!.normal[2]
    const d = value(arc.dir)
    const t = value(arc.side)
    const y = value(arc.at)
    const z = y + arc.radius * (d * Math.sin(stop) + t * (1 - Math.cos(stop)))
    let lo = Math.min(y, z),
      hi = Math.max(y, z)
    // All fillets are strictly shorter than half a turn.
    const phi = Math.atan2(d, -t)
    const a = phi < 0 ? phi + Math.PI : phi
    if (a > 0 && a < stop) {
      const x = y + arc.radius * (d * Math.sin(a) + t * (1 - Math.cos(a)))
      lo = Math.min(lo, x)
      hi = Math.max(hi, x)
    }
    gap =
      k === 3
        ? Math.min(gap, lo - radius - floor!.level)
        : Math.min(gap, lo - radius - bounds.min[k]!, bounds.max[k]! - hi - radius)
  }
  return gap
}

// Ports on the same side of a side-mounted loop may both point at a
// wall. Fit the first turn to that wall, then slope away. A dogleg at
// the far end can pass beside a tall heatsink or an overhanging rail.
// Inputs are local directions and measured lengths only.
export function tryUpperHoses(spec: RouteSpec, scene: RouteScene, skeleton: BuildCurve, tryPath: TrayCheck) {
  hoseReturn(spec, scene, tryPath)
  const { av, bv, ta, tb, minR: r, free, h } = spec
  if (
    !scene.bounds ||
    !h.bundle ||
    !['hose', 'gpu-hose'].includes(h.kind) ||
    spec.allowSlack ||
    r < 1 ||
    ta.dot(tb) < 1 - 1e-10
  )
    return
  const k = ta.toArray().findIndex((v) => Math.abs(v) > 1 - 1e-10)
  if (k < 0) return
  const reverse = av.dot(ta) < bv.dot(ta)
  const a = reverse ? bv : av,
    b = reverse ? av : bv
  const axis = reverse ? tb : ta,
    far = reverse ? ta : tb
  const sign = Math.sign(axis.getComponent(k))
  const top = sign * (sign > 0 ? scene.bounds.max : scene.bounds.min)[k]! - h.radius
  const room = top - a.dot(axis) - r
  const drop = a.clone().sub(b).dot(axis)
  if (room <= 0 || room > r * 0.3 || drop < r) return
  const lateral = b.clone().sub(a).addScaledVector(axis, drop)
  if (lateral.length() < r || lateral.length() + drop > free) return
  const tangent = lateral.normalize()
  const left = axis.clone().cross(tangent).normalize()
  const target = { ...spec, minR: r + Math.min(0.025 * room, 0.04) }
  const lead = Math.min(0.9 * room, 0.8)
  let count = 0
  for (const shift of [0, 0.52, -0.52, 0.82, -0.82]) {
    const base = b
      .clone()
      .addScaledVector(far, drop + r * 0.75)
      .addScaledVector(left, r * shift)
      .addScaledVector(tangent, -r * Math.abs(shift) * 0.28)
    const elbow = b.clone().addScaledVector(far, 0.4 * r)
    const direction = base.clone().sub(a)
    direction.addScaledVector(axis, -direction.dot(axis))
    const normal = axis.clone().cross(direction).normalize()
    for (const side of [-1, 1])
      for (const slope of [0.14, 0.08]) {
        const slopeLength = target.minR * (Math.hypot(1, slope) + slope)
        const start = a.clone().addScaledVector(axis, lead + slopeLength)
        const end = base
        const mid = a.clone(),
          points = [a, start, mid, end]
        if (shift) points.push(elbow)
        points.push(b)
        for (const t of [0.5, 0.25, 0.75, 0.12, 0.88, 0.38, 0.62]) {
          let lo = 0,
            hi = free * 0.48
          // Shoot for exact cut length. Only the normal evaluator can
          // accept a control polygon, even if the bracket has no root.
          for (let it = 0; it < 27; it++) {
            const span = (lo + hi) / 2
            mid
              .copy(start)
              .addScaledVector(direction, t)
              .addScaledVector(normal, side * span)
            mid.addScaledVector(axis, -slope * mid.distanceTo(start))
            if ((skeleton(points, target, false) ?? 0) > 0) hi = span
            else lo = span
          }
          const controls = points.slice()
          controls[2] = mid.clone()
          if (tryPath(reverse ? controls.reverse() : controls)) count++
          if (count >= 14) return
        }
      }
  }
}
