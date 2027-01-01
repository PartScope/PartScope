import type { RouteScene, RouteSpec, TrayCheck } from './types.ts'
// A swept return takes up excess hose in the plane perpendicular to
// two orthogonal fittings. The cross run advances, rises and comes back.
// Its four turns are exact quarter circles. Pick where to start the turn
// and where to finish it, then solve the two run lengths analytically.
export function hoseReturn(spec: RouteSpec, scene: RouteScene, tryPath: TrayCheck) {
  const { av, bv, ta, tb, h, minR, free, allowSlack } = spec
  if (
    !h.bundle ||
    !['hose', 'gpu-hose'].includes(h.kind) ||
    allowSlack ||
    !scene.bounds ||
    Math.abs(ta.dot(tb)) > 1e-9 ||
    minR < 1 ||
    free < av.distanceTo(bv) * 1.45
  )
    return
  const out = ta.clone().cross(tb)
  const delta = bv.clone().sub(av)
  const rise = -delta.dot(tb)
  if (rise < minR * 2) return
  let count = 0
  for (const height of [2.7, 2.1, 1.45, 1.1, 3.1]) {
    const first = minR * height
    const a = av.clone().addScaledVector(ta, first)
    for (const factor of [1.02, 1.5, 2.1, 2.75, 3.5]) {
      const last = minR * factor
      const b = bv.clone().addScaledVector(tb, last)
      const side = delta.dot(out)
      const middle = b.clone().sub(a).addScaledVector(out, -side).length()
      const radius = 1.01 * minR
      if (middle < 2 * radius || first < radius || last < radius) continue
      const cross = free - first - last - middle + 4 * radius * (2 - Math.PI / 2)
      if (cross < 4 * radius + Math.abs(side)) continue
      for (const sign of [1, -1]) {
        const u = (sign * cross + side) / 2
        const p = [av, a, a.clone().addScaledVector(out, u), b.clone().addScaledVector(out, u - side), b, bv]
        if (tryPath(p)) count++
      }
    }
    if (count >= 14) return
  }
}
