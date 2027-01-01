// Preserve the registration, seams and authored normal field of small hard
// surface features. Never reverse a damaged reduced face or average it out.
// A retained triangle may inherit original oblique normals. A NEW triangle
// must agree with its vertex normals, with tighter tolerances on prominent surfaces.
import type { Accessor, Document, Mesh, Node, Primitive } from '@gltf-transform/core'
import { at } from '../coordinates.ts'
import { need } from '../util.ts'
import { MeshoptSimplifier } from 'meshoptimizer'
import { simplifyPrimitive } from '@gltf-transform/functions'

interface SurfaceStats {
  retry: number
  preserved: number
}
function vectorArray(attribute: Accessor) {
  const data = attribute.getArray()
  if (data instanceof Float32Array) return data
  const result = new Float32Array(attribute.getCount() * 3),
    p: number[] = []
  for (let i = 0; i < attribute.getCount(); i++) {
    attribute.getElement(i, p)
    result.set(p, 3 * i)
  }
  return result
}

// This is the cosine of the largest deviation at a face corner. Zero area
// triangles are especially dangerous on an embossed letter or a thin fin.
function facing(p: Float32Array, n: Float32Array, a: number, b: number, c: number) {
  const dx = at(p, b) - at(p, a),
    dy = at(p, b + 1) - at(p, a + 1),
    dz = at(p, b + 2) - at(p, a + 2)
  const ex = at(p, c) - at(p, a),
    ey = at(p, c + 1) - at(p, a + 1),
    ez = at(p, c + 2) - at(p, a + 2)
  const x = dy * ez - dz * ey,
    y = dz * ex - dx * ez,
    z = dx * ey - dy * ex
  const len = Math.sqrt(x * x + y * y + z * z)
  if (!(len > 0)) return -2
  const na = at(n, a) * x + at(n, a + 1) * y + at(n, a + 2) * z,
    nb = at(n, b) * x + at(n, b + 1) * y + at(n, b + 2) * z,
    nc = at(n, c) * x + at(n, c + 1) * y + at(n, c + 2) * z
  const min = Math.min(na, nb, nc) / len
  if (min > 0.93) return min
  const mm2 = len * 5e5
  if (min < 0.015 || (na + nb + nc) / (3 * len) < 0.29) return -1
  // A bevel on an individual solder bead can be represented by a broader
  // arc. Keep lighting on the large, usually planar surfaces more precise.
  return min >= Math.min(0.93, 0.015 + mm2 * 1.2) ? 1 : min
}

// A material may cover thousands of independent mechanical pieces. Try two
// constrained reductions. Restore any shell that would vanish or that fails
// the normal check, including the vertices on split UV and hard-normal seams.
function shells(indices: Uint32Array, p: Float32Array) {
  const parent = MeshoptSimplifier.generatePositionRemap(p, 3)
  const find = (i: number) => {
    while (i !== at(parent, i)) {
      parent[i] = at(parent, at(parent, i))
      i = at(parent, i)
    }
    return i
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = find(at(indices, i))
    parent[find(at(indices, i + 1))] = a
    parent[find(at(indices, i + 2))] = a
  }
  for (let i = 0; i < parent.length; i++) parent[i] = find(i)
  return parent
}
export function simplifySurface(
  indices: Uint32Array,
  p: Float32Array,
  n: Float32Array,
  count: number,
  error: number,
  stats: SurfaceStats,
) {
  if (indices.length < 30 || count >= indices.length) return indices
  const parent = shells(indices, p)
  const sizes = new Uint32Array(parent.length),
    selected = new Uint8Array(parent.length)
  for (let i = 0; i < indices.length; i += 3) {
    const part = at(parent, at(indices, i))
    sizes[part] = at(sizes, part) + 1
  }
  const candidates = [indices]
  const target = Math.max(12, count)
  for (let pass = 1; pass <= 2; pass++) {
    const weight = pass === 1 ? 0.005 : 0.001
    // Each material is reduced independently. A primitive's open perimeter
    // may actually meet another material on the same continuous surface.
    // Keep its original samples on both passes to avoid cracks at that seam.
    const [reduced] = MeshoptSimplifier.simplifyWithAttributes(
      indices,
      p,
      3,
      n,
      3,
      [weight, weight, weight],
      null,
      pass === 1 ? target : Math.max(target, Math.floor(indices.length * 0.066) * 3),
      error,
      pass === 1 ? ['LockBorder'] : ['LockBorder', 'Regularize'],
    )
    if (!reduced.length || reduced.length >= indices.length) break
    candidates.push(reduced)
    // Negative counts mark rejected components. Never mix triangles from
    // different passes on a shell, even if just one corner needs a repair.
    const counts = new Int32Array(parent.length)
    let bad = 0
    for (let i = 0; i < reduced.length; i += 3) {
      const a = at(reduced, i),
        b = at(reduced, i + 1),
        c = at(reduced, i + 2),
        part = at(parent, a)
      if (at(parent, b) !== part || at(parent, c) !== part) return indices
      if (at(counts, part) < 0) continue
      if (facing(p, n, 3 * a, 3 * b, 3 * c) < 0.93) {
        counts[part] = -1
        bad++
        continue
      }
      counts[part] = at(counts, part) + 1
    }
    for (let i = 0; i < counts.length; i++) {
      if (at(counts, i) > 0 && at(counts, i) < at(sizes, i)) {
        selected[i] = pass
        sizes[i] = at(counts, i)
      }
    }
    if (!bad) break
    if (pass === 1) stats.retry++
  }
  if (candidates.length === 1) {
    stats.preserved++
    return indices
  }
  const mixed = new Uint32Array(indices.length)
  let used = 0
  for (const [pass, source] of candidates.entries()) {
    for (let i = 0; i < source.length; i += 3) {
      if (at(selected, at(parent, at(source, i))) !== pass) continue
      mixed[used++] = at(source, i)
      mixed[used++] = at(source, i + 1)
      mixed[used++] = at(source, i + 2)
    }
  }
  return mixed.slice(0, used)
}

export function reduceFitPrimitive(prim: Primitive, ratio: number, stats: SurfaceStats) {
  const n = prim.getAttribute('NORMAL')
  if (!n || prim.getMode() !== 4 || (prim.getIndices()?.getCount() ?? 0) < 30) return
  const normals = vectorArray(n)
  const simplifier = {
    ...MeshoptSimplifier,
    simplify(indices: Uint32Array, positions: Float32Array, stride: number, count: number, error: number) {
      if (stride !== 3 || positions.length !== normals.length) throw Error('Mismatched normal field')
      return [simplifySurface(indices, positions, normals, count, error, stats), 0]
    },
  }
  simplifyPrimitive(prim, { simplifier, ratio, error: 0.0016 })
}
// Joining instances can move a very thin triangulation sliver far from
// the local origin. Preserve its own coordinate frame when one Float32
// step on a 500 mm assembly could cross its opposite edge (glTF metres).
export function keepFrame(mesh: Mesh) {
  for (const prim of mesh.listPrimitives()) {
    if (prim.getMode() !== 4) continue
    const pos = prim.getAttribute('POSITION')
    if (!pos) continue
    const p = pos.getArray()
    if (!(p instanceof Float32Array)) return true
    const ids = prim.getIndices()?.getArray()
    const end = ids?.length ?? pos.getCount()
    for (let i = 0; i < end; i += 3) {
      const a = 3 * (ids ? at(ids, i) : i),
        b = 3 * (ids ? at(ids, i + 1) : i + 1),
        c = 3 * (ids ? at(ids, i + 2) : i + 2)
      const dx = at(p, b) - at(p, a),
        dy = at(p, b + 1) - at(p, a + 1),
        dz = at(p, b + 2) - at(p, a + 2)
      const ex = at(p, c) - at(p, a),
        ey = at(p, c + 1) - at(p, a + 1),
        ez = at(p, c + 2) - at(p, a + 2)
      const x = dy * ez - dz * ey,
        y = dz * ex - dx * ez,
        z = dx * ey - dy * ex
      if (x * x + y * y + z * z < 1e-14 * Math.max(dx * dx + dy * dy + dz * dz, ex * ex + ey * ey + ez * ez))
        return true
    }
  }
  return false
}

// Inspect the final decoded asset, after vertex reordering and encoding.
// 'low' includes intentional hard edges and is a review signal only.
export function surveyFit(doc: Document, onZeroArea?: (mesh: Mesh, prim: Primitive, face: number) => void) {
  let triangles = 0,
    degenerate = 0,
    back = 0,
    low = 0,
    area = 0,
    nonUnit = 0,
    invalid = 0
  for (const mesh of doc.getRoot().listMeshes())
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMode() !== 4) continue
      const pos = prim.getAttribute('POSITION'),
        normal = prim.getAttribute('NORMAL')
      need(pos, 'Missing mesh positions')
      const p = vectorArray(pos),
        n = normal ? vectorArray(normal) : null,
        ids = prim.getIndices()?.getArray()
      const count = ids?.length ?? pos.getCount()
      if (n)
        for (let i = 0; i < n.length; i += 3) {
          const l = at(n, i) * at(n, i) + at(n, i + 1) * at(n, i + 1) + at(n, i + 2) * at(n, i + 2)
          if (!(Math.abs(Math.sqrt(l) - 1) <= 0.002)) nonUnit++
        }
      for (let i = 0; i < count; i += 3) {
        triangles++
        const a = 3 * (ids ? at(ids, i) : i),
          b = 3 * (ids ? at(ids, i + 1) : i + 1),
          c = 3 * (ids ? at(ids, i + 2) : i + 2)
        const dx = at(p, b) - at(p, a),
          dy = at(p, b + 1) - at(p, a + 1),
          dz = at(p, b + 2) - at(p, a + 2)
        const ex = at(p, c) - at(p, a),
          ey = at(p, c + 1) - at(p, a + 1),
          ez = at(p, c + 2) - at(p, a + 2)
        const x = dy * ez - dz * ey,
          y = dz * ex - dx * ez,
          z = dx * ey - dy * ex
        const len = Math.sqrt(x * x + y * y + z * z)
        if (!Number.isFinite(len)) {
          invalid++
          continue
        }
        if (!len) {
          degenerate++
          onZeroArea?.(mesh, prim, i / 3)
          continue
        }
        if (!n) continue
        const na = at(n, a) * x + at(n, a + 1) * y + at(n, a + 2) * z,
          nb = at(n, b) * x + at(n, b + 1) * y + at(n, b + 2) * z,
          nc = at(n, c) * x + at(n, c + 1) * y + at(n, c + 2) * z
        if (Math.max(na, nb, nc) < -0.1 * len) {
          back++
          area += len / 2
        }
        if (Math.min(na, nb, nc) < 0.55 * len) low++
      }
    }
  return { triangles, degenerate, back, low, area, nonUnit, invalid }
}
export function assertFitSurface(doc: Document, stage?: string) {
  // Count a shared primitive once. Report its owners separately so an
  // author can repair the source without flattening every instance.
  const faults = new Map<Primitive, { mesh: Mesh; firstFace: number; count: number }>()
  const r = surveyFit(doc, (mesh, prim, face) => {
    const entry = faults.get(prim)
    if (entry) entry.count++
    else if (faults.size < 8) faults.set(prim, { mesh, firstFace: face, count: 1 })
  })
  if (r.invalid || r.nonUnit || r.degenerate || r.back) {
    const report: typeof r & {
      stage?: string
      zeroArea?: { mesh: number; primitive: number; firstFace: number; count: number; owners: string[] }[]
    } = { ...r, stage }
    if (faults.size) {
      const root = doc.getRoot(),
        meshes = root.listMeshes(),
        owners = new Map<Mesh, Set<string>>()
      for (const { mesh } of faults.values()) owners.set(mesh, new Set())
      for (const node of root.listNodes()) {
        const mesh = node.getMesh(),
          ids = mesh && owners.get(mesh)
        if (!ids || ids.size >= 8) continue
        let owner: Node | null = node
        while (owner && !owner.getExtras().partscopeId) owner = owner.getParentNode()
        const id = owner?.getExtras().partscopeId || node.getName()
        if (typeof id === 'string' && id) ids.add(id)
      }
      report.zeroArea = [...faults].map(([prim, { mesh, firstFace, count }]) => ({
        mesh: meshes.indexOf(mesh),
        primitive: mesh.listPrimitives().indexOf(prim),
        firstFace,
        count,
        owners: [...(owners.get(mesh) ?? [])],
      }))
    }
    throw Error('Invalid assembly surfaces: ' + JSON.stringify(report))
  }
  return r
}
