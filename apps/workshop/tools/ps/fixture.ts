import type { Primitive, Node } from '@gltf-transform/core'
import type { HitPointInfo } from 'three-mesh-bvh'
import type { Triple, ChassisInfo } from '@partscope/fit/types'
import { vector as xyz } from '../../engine/coordinates.ts'
export interface FixtureMesh {
  g: BufferGeometry
  m: Matrix4
  inv: Matrix4
  bounds: Box3
  maskedSheet?: boolean
}
export interface FixturePart {
  id: string
  bounds: Box3
  meshes: FixtureMesh[]
}
export interface Volume {
  min: number[]
  max: number[]
}
// Independent rig inspection against full-resolution GLB triangles. Physical
// millimetres are used even when source accessors are normalized or indexed.
// Report intersections for human classification. Contact is often intentional.
import { Box3, BufferAttribute, BufferGeometry, Matrix4, Vector3 } from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { guardedPairDistance, verifiedIntersection, newHit } from './witness-distance.ts'
import { componentIO } from './precision.ts'
const V = (p: number[] = []) => new Vector3(...p)
const trim = (n: number) => +n.toFixed(4)
const vector = (a: Vector3): Triple => [trim(a.x), trim(a.y), trim(a.z)]
const nameOf = (node: Node) => {
  for (let p: Node | null = node; p; p = p.getParentNode()) {
    const id = p.getExtras().partscopeId
    if (typeof id === 'string' && id) return id
  }
  return node.getName()
}
export async function fixture(bytes: Uint8Array, shift: number[] | Matrix4 = [0, 0, 0], hide: string[] = []) {
  const doc = await componentIO().readBinary(bytes)
  const scene = doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0]
  if (!scene) throw Error('GLB has no active scene')
  const groups = new Map<string, FixturePart>(),
    geos = new Map<Primitive, BufferGeometry>(),
    omit = new Set(hide.map((s) => s.toLowerCase()))
  const offset = shift instanceof Matrix4 ? shift : new Matrix4().makeTranslation(...xyz(shift))
  scene.traverse((node) => {
    const mesh = node.getMesh()
    if (!mesh) return
    const id = nameOf(node)
    if (!id || omit.has(id.toLowerCase())) return
    const m = new Matrix4().fromArray(node.getWorldMatrix())
    for (const i of [12, 13, 14] as const) m.elements[i] *= 1000
    m.premultiply(offset)
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4 || prim.getMaterial()?.getExtras().partscopeMark === 'sample') continue
      let g = geos.get(prim)
      if (!g) {
        const p = prim.getAttribute('POSITION'),
          pt: Triple = [0, 0, 0]
        if (!p) throw Error('Missing positions for ' + id)
        g = new BufferGeometry()
        const v = new Float32Array(3 * p.getCount())
        for (let i = 0; i < p.getCount(); i++) {
          p.getElement(i, pt)
          v[i * 3] = pt[0] * 1000
          v[i * 3 + 1] = pt[1] * 1000
          v[i * 3 + 2] = pt[2] * 1000
        }
        g.setAttribute('position', new BufferAttribute(v, 3))
        const indices = prim.getIndices()?.getArray()
        // A GLB can share one index accessor across independent instances. Each
        // BVH partitions it in place, even if their world-space triangles differ.
        if (indices) {
          if (!(
            indices instanceof Uint8Array ||
            indices instanceof Uint16Array ||
            indices instanceof Uint32Array
          ))
            throw Error('Invalid geometry index type')
          g.setIndex(new BufferAttribute(indices.slice(), 1))
        }
        g.computeBoundingBox()
        geos.set(prim, g)
      }
      if (!g.boundingBox) throw Error('Missing bounds for ' + id)
      const bounds = g.boundingBox.clone().applyMatrix4(m)
      let part = groups.get(id)
      if (!part) {
        part = { id, bounds: new Box3(), meshes: [] }
        groups.set(id, part)
      }
      part.bounds.union(bounds)
      const material = prim.getMaterial()
      // Preserve transparent label sheets for rendering and general inspection.
      // Cable contours distinguish a coplanar decal from a solid metal flange.
      const maskedSheet =
        material?.getAlphaMode() === 'MASK' &&
        !!material.getBaseColorTexture() &&
        (g.getIndex()?.count ?? g.getAttribute('position').count) === 6 &&
        bounds.max.z - bounds.min.z < 0.001
      part.meshes.push({
        g,
        bounds,
        m,
        inv: m.clone().invert(),
        ...(maskedSheet ? { maskedSheet: true } : {}),
      })
    }
  })
  return [...groups.values()]
}
export function meshTree(g: BufferGeometry, targetLeafSize = 12) {
  if (g.boundsTree instanceof MeshBVH) return g.boundsTree
  return (g.boundsTree = new MeshBVH(g, { targetLeafSize }))
}
// With a single leaf, three-mesh-bvh's distance cast enters its range
// callback without first initializing the pruning box for the other tree.
// Traverse the larger mesh first in this case. A shallow no-tree view is
// used for nonuniform scales, so the metric stays in the first mesh.
const leaves = new WeakMap<MeshBVH, boolean>()
function single(bvh: MeshBVH) {
  if (!leaves.has(bvh)) {
    bvh.traverse((depth, isLeaf) => {
      leaves.set(bvh, !!isLeaf)
      return true
    })
  }
  return leaves.get(bvh)
}
function pairDistance(
  x: FixtureMesh,
  y: FixtureMesh,
  a: HitPointInfo,
  b: HitPointInfo,
  s: number,
  limit: number,
) {
  const lhs = meshTree(x.g),
    rhs = meshTree(y.g)
  let other = y.g
  if (single(lhs) && !single(rhs)) {
    const scale = V().setFromMatrixScale(y.m)
    if (scale.x > 0 && Math.max(Math.abs(scale.x - scale.y), Math.abs(scale.x - scale.z)) <= 1e-7) {
      return rhs.closestPointToGeometry(x.g, y.inv.clone().multiply(x.m), b, a, 0, limit / scale.x)
    }
    other = Object.create(y.g, { boundsTree: { value: null } })
  }
  return lhs.closestPointToGeometry(other, x.inv.clone().multiply(y.m), a, b, 0, limit / s)
}
// Restrict this clearance to a named pair of exposed surfaces. A bounding
// box can extend through the tray plane while the contact fits in a vent.
// BVH distance is expressed in the first mesh's local coordinates. Convert
// the witnesses back to mm, never treat an anisotropic scale as rigid.
export function nearestSurface(
  frame: FixturePart | undefined,
  part: FixturePart | undefined,
  maxDistance = 2,
) {
  let best: { frame: string; part: string; gap: number; trayPoint: Triple; partPoint: Triple } | undefined
  const margin = new Box3()
  if (!frame || !part) return
  for (const x of frame.meshes) {
    margin.copy(x.bounds).expandByScalar(maxDistance)
    if (!margin.intersectsBox(part.bounds)) continue
    const { x: s, y: sy, z: sz } = V().setFromMatrixScale(x.m)
    if (!s || Math.max(Math.abs(s - sy), Math.abs(s - sz)) > 1e-7) return
    for (const y of part.meshes) {
      if (!margin.intersectsBox(y.bounds)) continue
      const a = newHit(),
        b = newHit()
      const closest = guardedPairDistance(pairDistance, x, y, a, b, s, maxDistance)
      if (!closest) continue
      const first = a.point.applyMatrix4(x.m),
        second = b.point.applyMatrix4(y.m)
      const distance = first.distanceTo(second)
      if (distance > maxDistance || !Number.isFinite(distance)) continue
      best = {
        frame: frame.id,
        part: part.id,
        gap: trim(distance),
        trayPoint: vector(first),
        partPoint: vector(second),
      }
      if (!distance) return best
      maxDistance = distance
    }
  }
  return best
}
export function trayReview(h: ChassisInfo, body: FixturePart[], board: FixturePart[]) {
  const base = h.mounts?.board,
    tray = body.find((p) => p.id === base?.owner),
    z = base?.trayZ
  if (!tray || z === undefined || !Number.isFinite(z)) return []
  return board
    .filter((p) => p.bounds.min.z < z + 2)
    .map((p) => nearestSurface(tray, p))
    .filter((p) => p !== undefined)
    .sort((a, b) => a.gap - b.gap)
}
export function scanBoxes(
  parts: FixturePart[],
  boxes: Record<string, Volume | null | undefined | false>,
  epsilon = 0.02,
) {
  const hits: { name: string; hits: string[] }[] = []
  for (const [name, b] of Object.entries(boxes)) {
    if (!b) continue
    const bounds = new Box3(V(b.min), V(b.max)).expandByScalar(-epsilon)
    const mixed = parts.filter(
      (p) =>
        bounds.intersectsBox(p.bounds) &&
        p.meshes.some(
          (piece) => bounds.intersectsBox(piece.bounds) && meshTree(piece.g).intersectsBox(bounds, piece.inv),
        ),
    )
    if (mixed.length) hits.push({ name, hits: mixed.map((p) => p.id) })
  }
  return hits
}
// Clip only the triangles touching the tested volume. A long bent lead
// otherwise paints a large empty area from the switch to the header.
export function contactRegion(part: FixturePart | undefined, b: Volume) {
  if (!part) throw Error('Missing fixture part')
  const volume = new Box3(V(b.min), V(b.max)),
    result = new Box3(),
    samples: Vector3[] = []
  const clip = (poly: Vector3[], key: 'x' | 'y' | 'z', edge: number, sign: number) => {
    const out: Vector3[] = []
    let prev = poly.at(-1)
    if (!prev) return out
    for (const point of poly) {
      const a = (prev[key] - edge) * sign >= 0,
        c = (point[key] - edge) * sign >= 0
      if (a !== c) out.push(prev.clone().lerp(point, (edge - prev[key]) / (point[key] - prev[key])))
      if (c) out.push(point)
      prev = point
    }
    return out
  }
  for (const { g, bounds, m, inv } of part.meshes) {
    if (!bounds.intersectsBox(volume)) continue
    const local = volume.clone().applyMatrix4(inv)
    meshTree(g).shapecast({
      intersectsBounds: (bounds) => bounds.intersectsBox(local),
      intersectsTriangle: (tri) => {
        let poly = [tri.a, tri.b, tri.c].map((p) => p.clone().applyMatrix4(m))
        for (const k of ['x', 'y', 'z'] as const) {
          poly = clip(clip(poly, k, volume.min[k], 1), k, volume.max[k], -1)
          if (!poly.length) return false
        }
        for (const pt of poly) {
          result.expandByPoint(pt)
          samples.push(pt)
        }
        return false
      },
    })
  }
  if (!result.isEmpty()) {
    const center = result.getCenter(V())
    const point = samples.reduce((a, p) =>
      p.distanceToSquared(center) < a.distanceToSquared(center) ? p : a,
    )
    return { min: vector(result.min), max: vector(result.max), point: vector(point) }
  }
}
export function scanMeshes(housing: FixturePart[], parts: FixturePart[]) {
  const hits: { frame: string; part: string; region: { min: Triple; max: Triple } }[] = []
  for (const a of housing)
    for (const b of parts) {
      if (!a.bounds.intersectsBox(b.bounds)) continue
      for (const x of a.meshes) {
        if (!x.bounds.intersectsBox(b.bounds)) continue
        const hit = b.meshes.find((y) => {
          if (!x.bounds.intersectsBox(y.bounds)) return false
          meshTree(y.g)
          return (
            meshTree(x.g).intersectsGeometry(y.g, x.inv.clone().multiply(y.m)) && verifiedIntersection(x, y)
          )
        })
        if (!hit) continue
        const overlap = x.bounds.clone().intersect(hit.bounds)
        hits.push({ frame: a.id, part: b.id, region: { min: vector(overlap.min), max: vector(overlap.max) } })
        break
      }
    }
  return hits
}
