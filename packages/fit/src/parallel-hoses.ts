import type { RouteSpec, RouteScene } from './routes.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// When both fittings face the glass the cross product of their normals
// vanishes. Use the actual pump hinge instead. Fan the elbows apart and
// put the return bend beside the block, at a different depth on each run.
// These are control points only. adjust() fits the full hose, checks each
// elbow pose, and sends the rounded path through the normal exact tests.
export function* parallelSeeds(
  s: RouteSpec | null | undefined,
  other: RouteSpec | null | undefined,
  room: RouteScene,
) {
  if (!s || !other || !room.bounds) return
  const { h, minR: r, ta, av, bv, free } = s
  if (!h.swivel) return
  const hinge = ta.clone().fromArray(h.swivel.axis).normalize()
  if (Math.abs(ta.dot(hinge)) > 0.001) return
  const side = hinge.clone().cross(ta).normalize()
  const gap = av.clone().sub(other.av).dot(side)
  if (Math.abs(gap) < h.radius) return
  const angle = gap > 0 ? h.swivel.max : h.swivel.min
  if (!angle) return
  if (gap < 0) side.negate()
  const delta = bv.clone().sub(av)
  if (delta.dot(hinge) < 0) hinge.negate()
  const rise = delta.dot(hinge)
  const width = Math.sqrt(Math.max(0, free * free - delta.lengthSq()))
  const glass = room.bounds.max[2] - h.radius
  const lateral = delta.dot(side)
  const point = (x: number, y: number, z: number) =>
    av.clone().addScaledVector(side, x).addScaledVector(hinge, y).setZ(z).toArray()
  const turn = (angle * Math.PI * r) / 180
  for (const scale of [0.26, 0.21, 0.33]) {
    const reach = Math.max(r, width * scale)
    for (const depth of [0.12, 1.24, 0.65]) {
      const z = glass - depth * r
      const tail = z - bv.z
      if (tail <= 0) continue
      yield [
        turn,
        0.75 * r,
        tail,
        ...point(reach, -0.3 * r, glass - 0.33 * r),
        ...point(reach + 0.15 * r, 0.58 * rise, z),
        ...point(0.5 * (reach + lateral), rise - 0.45 * r, z),
      ]
    }
  }
  // A tank behind the tray can sit just below its folded edge. Begin the
  // return turn near the fitting and climb over the lip before crossing
  // towards the glass. The minimum straight at the port is already in bv.
  if (av.z - bv.z < 2 * r || rise < r) return
  const reach = Math.max(r, width * 0.26)
  for (const depth of [1.2, 0.15]) {
    const z = glass - depth * r
    for (const lift of [0.55, 0.8]) {
      yield [
        turn,
        0.75 * r,
        0.74 * r,
        ...point(reach, -0.3 * r, glass - 0.33 * r),
        ...point(reach + 0.1 * r, 0.58 * rise, z),
        ...point(0.5 * (reach + lateral), rise - 0.22 * r, z),
        ...point(lateral, rise + lift * r, bv.z + 1.55 * r),
      ]
    }
  }
}
