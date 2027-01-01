import type { FixtureMesh } from './fixture.ts'
import type { HitPointInfo } from 'three-mesh-bvh'
import { MeshBVH } from 'three-mesh-bvh'
import { at } from '../../engine/coordinates.ts'
export const newHit = (): HitPointInfo => ({ point: new Vector3(), distance: Infinity, faceIndex: -1 })
// Recheck invalid witnesses without modifying shared geometry or the BVH library.
// pairDistance already built both direct position BVHs in the normal path.
import type { Matrix4 } from 'three'
import { Box3, Triangle, Vector3 } from 'three'
const V = () => new Vector3()
const eps = 1e-8 // world millimetres, far below the 0.0001 mm output step
const points = (t: Triangle) => [t.a, t.b, t.c]
function onFace({ g, m }: FixtureMesh, hit: HitPointInfo) {
  const i = hit.faceIndex * 3,
    position = g.getAttribute('position')
  if (!Number.isInteger(i) || i < 0 || i + 2 >= (g.index?.count ?? position.count) || !hit.point) return false
  const t = new Triangle()
  for (const [j, p] of points(t).entries())
    p.fromBufferAttribute(position, g.index ? g.index.getX(i + j) : i + j).applyMatrix4(m)
  const p = hit.point.clone().applyMatrix4(m)
  return t.closestPointToPoint(p, V()).distanceToSquared(p) <= eps * eps
}
const transformed = (to: Triangle, from: Triangle, m: Matrix4) => {
  to.a.copy(from.a).applyMatrix4(m)
  to.b.copy(from.b).applyMatrix4(m)
  to.c.copy(from.c).applyMatrix4(m)
}
const patch = (t: Triangle) => new Box3().setFromPoints(points(t))
const overlaps = (a: Box3, b: Box3, r: number) =>
  a.max.x + r >= b.min.x &&
  b.max.x + r >= a.min.x &&
  a.max.y + r >= b.min.y &&
  b.max.y + r >= a.min.y &&
  a.max.z + r >= b.min.z &&
  b.max.z + r >= a.min.z
// Closest features are a vertex and a face, two edges, or an edge through
// the opposite triangle. Coplanar containment and crossing are included.
export function featureGauge(limit = Infinity) {
  const near = V(),
    p = V(),
    q = V(),
    u = V(),
    v = V(),
    d = V(),
    cross = V(),
    tmp = V(),
    normal = V()
  const hit = { distance: limit, first: V(), second: V(), left: -1, right: -1 }
  let currentA: number, currentB: number
  function consider(a: Vector3, b: Vector3) {
    const dist = a.distanceTo(b)
    if (!(dist <= hit.distance) || (dist === hit.distance && hit.left >= 0)) return
    hit.first.copy(a)
    hit.second.copy(b)
    hit.distance = dist
    hit.left = currentA
    hit.right = currentB
  }
  function face(P: Vector3[], T: Triangle, flip: boolean) {
    T.getNormal(normal)
    for (let i = 0; i < 3; i++) {
      const a = at(P, i),
        b = at(P, (i + 1) % 3)
      T.closestPointToPoint(a, near)
      if (flip) consider(near, a)
      else consider(a, near)
      if (hit.left >= 0 && hit.distance === 0) return
      const sa = d.subVectors(a, T.a).dot(normal),
        sb = d.subVectors(b, T.a).dot(normal)
      if (sa * sb >= 0) continue
      p.lerpVectors(a, b, sa / (sa - sb))
      if (T.closestPointToPoint(p, near).distanceToSquared(p) <= eps * eps) {
        consider(p, p)
        return
      }
    }
  }
  function test(A: Triangle, B: Triangle, ia = 0, ib = 0) {
    currentA = ia
    currentB = ib
    const X = points(A),
      Y = points(B)
    face(X, B, false)
    if (hit.left >= 0 && hit.distance === 0) return true
    face(Y, A, true)
    if (hit.left >= 0 && hit.distance === 0) return true
    for (let i = 0; i < 3; i++) {
      u.subVectors(at(X, (i + 1) % 3), at(X, i))
      for (let j = 0; j < 3; j++) {
        v.subVectors(at(Y, (j + 1) % 3), at(Y, j))
        const det = cross.crossVectors(u, v).lengthSq()
        if (!det) continue // parallel minima include at least one endpoint
        d.subVectors(at(Y, j), at(X, i))
        const s = tmp.crossVectors(d, v).dot(cross) / det
        if (s < 0 || s > 1) continue
        const t = tmp.crossVectors(d, u).dot(cross) / det
        if (t < 0 || t > 1) continue
        p.copy(at(X, i)).addScaledVector(u, s)
        q.copy(at(Y, j)).addScaledVector(v, t)
        consider(p, q)
        if (hit.left >= 0 && hit.distance === 0) return true
      }
    }
    return false
  }
  return { hit, test }
}
export function verifiedMinimum(
  x: FixtureMesh,
  y: FixtureMesh,
  a: HitPointInfo,
  b: HitPointInfo,
  s: number,
  limit: number,
  contactOnly = false,
) {
  const { test, hit } = featureGauge(limit)
  const A = new Triangle(),
    B = new Triangle(),
    outer = new Box3(),
    inner = new Box3()
  const lhs = x.g.boundsTree,
    rhs = y.g.boundsTree
  if (!(lhs instanceof MeshBVH && rhs instanceof MeshBVH)) throw Error('Missing triangle BVH')
  lhs.shapecast({
    intersectsBounds: (box: Box3) =>
      overlaps(outer.copy(box).applyMatrix4(x.m), y.bounds, hit.distance + eps),
    intersectsTriangle: (tx, i: number) => {
      transformed(A, tx, x.m)
      const ba = patch(A)
      if (!overlaps(ba, y.bounds, hit.distance + eps)) return false
      return rhs.shapecast({
        intersectsBounds: (box: Box3) => overlaps(inner.copy(box).applyMatrix4(y.m), ba, hit.distance + eps),
        intersectsTriangle: (ty, j: number) => {
          transformed(B, ty, y.m)
          if (!overlaps(ba, inner.setFromPoints(points(B)), hit.distance + eps)) return false
          return test(A, B, i, j) || (contactOnly && hit.left >= 0)
        },
      })
    },
  })
  if (hit.left < 0) return null
  a.point = hit.first.clone().applyMatrix4(x.inv)
  b.point = hit.second.clone().applyMatrix4(y.inv)
  a.faceIndex = hit.left
  b.faceIndex = hit.right
  a.distance = hit.distance / s
  b.distance = hit.first.clone().applyMatrix4(y.inv).distanceTo(b.point)
  return a
}
export function guardedPairDistance(
  native: typeof verifiedMinimum,
  x: FixtureMesh,
  y: FixtureMesh,
  a: HitPointInfo,
  b: HitPointInfo,
  s: number,
  limit: number,
) {
  const hit = native(x, y, a, b, s, limit)
  if (!hit || (onFace(x, a) && onFace(y, b))) return hit
  // A false zero pruned other faces of this pair. Reprobe both trees,
  // including valid candidates from different BVH leaves.
  return verifiedMinimum(x, y, a, b, s, limit)
}
// Call after both trees were prepared, only to confirm a positive hit.
export function verifiedIntersection(x: FixtureMesh, y: FixtureMesh) {
  return !!verifiedMinimum(x, y, newHit(), newHit(), 1, eps, true)
}
