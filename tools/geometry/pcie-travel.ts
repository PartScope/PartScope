// Insertion analysis runs offline on full-resolution, millimetre meshes.
// Sweep the card as one rigid part along board +Z. Padding or sampling a
// few Z planes could miss a thin wall between two valid end positions.
import type { Matrix4 } from 'three'
import { Box3, Triangle, Vector3 } from 'three'

import type { MeshBVH } from 'three-mesh-bvh'
type Edges = [Vector3, Vector3, Vector3]
type Interval = [number, number]
type Body = { box: Box3; tree: MeshBVH }
const axes = [0, 1, 2] as const
const v = () => new Vector3()
const edges = (p: Edges, t: Triangle) => {
  p[0].subVectors(t.b, t.a)
  p[1].subVectors(t.c, t.b)
  p[2].subVectors(t.a, t.c)
}
// For overlapping triangles the projections on both face normals and on
// the nine cross products of their edges must overlap. Their endpoints
// depend linearly on insertion depth. Clip the interval on every axis,
// including in-plane separation for the coplanar case.
export function sweepKernel() {
  const ea: Edges = [v(), v(), v()],
    eb: Edges = [v(), v(), v()],
    n = v(),
    na = v(),
    nb = v(),
    axis = new Vector3(0, 0, 1)
  let near: number, far: number
  function clip(a: Triangle, b: Triangle) {
    const p = n.dot(a.a),
      q = n.dot(a.b),
      r = n.dot(a.c),
      s = n.dot(b.a),
      t = n.dot(b.b),
      u = n.dot(b.c)
    const lo = Math.min(s, t, u) - Math.max(p, q, r),
      hi = Math.max(s, t, u) - Math.min(p, q, r)
    const band = 1e-10 * (Math.abs(n.x) + Math.abs(n.y) + Math.abs(n.z))
    if (Math.abs(n.z) < 1e-13) return lo <= band && hi >= -band
    const start = n.z < 0 ? hi / n.z : lo / n.z,
      end = n.z < 0 ? lo / n.z : hi / n.z
    if (start > near) near = start
    if (end < far) far = end
    return far >= near - 1e-10
  }
  return (a: Triangle, b: Triangle, min: number, max: number, out: number[]) => {
    near = min
    far = max
    edges(ea, a)
    edges(eb, b)
    n.copy(axis)
    if (!clip(a, b)) return false
    na.crossVectors(ea[0], ea[1])
    nb.crossVectors(eb[0], eb[1])
    n.copy(na)
    if (!clip(a, b)) return false
    n.copy(nb)
    if (!clip(a, b)) return false
    for (const i of axes) {
      n.crossVectors(ea[i], axis)
      if (!clip(a, b)) return false
      n.crossVectors(eb[i], axis)
      if (!clip(a, b)) return false
      // A pair of vertical triangles may stay in one plane for the
      // entire stroke. Bound their intersection within that plane too.
      n.crossVectors(na, ea[i])
      if (!clip(a, b)) return false
      n.crossVectors(nb, eb[i])
      if (!clip(a, b)) return false
    }
    for (const i of axes)
      for (const j of axes) {
        n.crossVectors(ea[i], eb[j])
        if (!clip(a, b)) return false
      }
    out[0] = near
    out[1] = far
    return true
  }
}
const box = (t: Triangle, b: Box3) => {
  b.makeEmpty()
  b.expandByPoint(t.a)
  b.expandByPoint(t.b)
  b.expandByPoint(t.c)
  return b
}
const span = (b: Box3, lo: number, hi: number) => {
  b.min.z += lo
  b.max.z += hi
  return b
}
const join = (intervals: Interval[], a: number, b: number) => {
  for (let i = intervals.length - 1; i >= 0; i--) {
    const pair = intervals[i]!
    if (a > pair[1] + 0.0001 || b < pair[0] - 0.0001) continue
    a = Math.min(a, pair[0])
    b = Math.max(b, pair[1])
    intervals.splice(i, 1)
  }
  intervals.push([a, b])
}
// moving and fixed have a geometry-local Box3 and a MeshBVH. The transform
// maps moving into fixed at the nominal seat. Only springs of the selected
// connector are excluded by the caller, never its body, key or latch.
export function travel(moving: Body, fixed: Body, transform: Matrix4, min: number, max: number) {
  const test = sweepKernel(),
    a = new Box3(),
    b = new Box3(),
    tri = new Triangle(),
    out: Interval = [0, 0]
  const intervals: Interval[] = []
  const hit = (passive: Triangle) => {
    if (a.intersectsBox(box(passive, b)) && test(tri, passive, min, max, out)) join(intervals, out[0], out[1])
    return false
  }
  const passiveQuery = {
    intersectsBounds: (bounds: Box3) => bounds.intersectsBox(a),
    intersectsTriangle: hit,
  }
  const testBox = (bounds: Box3) =>
    span(a.copy(bounds).applyMatrix4(transform), min, max).intersectsBox(fixed.box)
  if (!testBox(moving.box)) return intervals
  moving.tree.shapecast({
    intersectsBounds: testBox,
    intersectsTriangle(active) {
      tri.a.copy(active.a).applyMatrix4(transform)
      tri.b.copy(active.b).applyMatrix4(transform)
      tri.c.copy(active.c).applyMatrix4(transform)
      span(box(tri, a), min, max)
      if (a.intersectsBox(fixed.box)) fixed.tree.shapecast(passiveQuery)
      return false
    },
  })
  return intervals.sort((a, b) => a[0] - b[0])
}
// Measurement noise is bounded below a micron for the source GLBs.
// An isolated tangency does not remove the usable travel on either side.
export function clearWindows([min, max]: Interval, interference: readonly { ranges: readonly Interval[] }[]) {
  const spans: Interval[] = [],
    eps = 0.0001
  for (const i of interference) {
    for (const [a, b] of i.ranges) if (b - a > eps) join(spans, a, b)
  }
  const windows: Interval[] = []
  let x = min
  for (const [a, b] of spans.sort((a, b) => a[0] - b[0])) {
    if (a > x + eps) windows.push([x, a])
    x = Math.max(x, b)
  }
  if (x < max - eps) windows.push([x, max])
  return windows
}
