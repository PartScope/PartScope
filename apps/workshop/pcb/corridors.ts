// Reject a cap that bridges a connector, even when it doesn't intersect the connector body.
// Check every triangle intersecting the 3D insertion corridor, including non-volume decals.
import type { Vector } from '../engine/project-types.ts'
import type { BoardDimensions } from './solids.ts'
import { at, xyz, clip } from './coordinates.ts'
import { packedMeshes } from './packed.ts'

export interface AccessWindow {
  id: string
  min: number[]
  max: number[]
  connector?: string | null
  remove?: string[]
  x?: number
  y?: number
  r?: number
}
interface Inspection<T extends AccessWindow> {
  access: T[]
  dimensions: BoardDimensions
  minimumNodes: number
  configuration?: string
  removed: (window: T, id: string, triangle: Vector[]) => boolean | undefined
}
function blocked(tri: Vector[], { min, max, x, y, r }: AccessWindow) {
  for (const i of [0, 1, 2] as const) {
    tri = clip(clip(tri, i, at(min, i), 1), i, at(max, i), -1)
    if (!tri.length) return false
  }
  if (!r) return true
  if (x === undefined || y === undefined) throw Error('Missing circular window center')
  // Clip passed axes first. Test the closest point of the projected triangle against a circle.
  let neg = false,
    pos = false
  for (let j = 0; j < tri.length; j++) {
    const a = at(tri, j),
      b = at(tri, (j + 1) % tri.length)
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      u = x - a[0],
      v = y - a[1]
    const f = Math.min(1, Math.max(0, (u * dx + v * dy) / (dx * dx + dy * dy || 1)))
    if ((u - f * dx) ** 2 + (v - f * dy) ** 2 <= r * r) return true
    neg ||= dx * v - dy * u < -1e-8
    pos ||= dx * v - dy * u > 1e-8
  }
  return tri.length >= 3 && pos !== neg
}
export function checkCorridors<T extends AccessWindow>(
  bytes: Buffer,
  { access, dimensions, removed, minimumNodes, configuration }: Inspection<T>,
) {
  const { ww, hh, L, T, zShift } = dimensions
  const { nodes, meshes, read, accessor, translation } = packedMeshes(bytes)
  const counters = (): Record<string, number> => ({})
  const report = access.map((r) => ({ ...r, hits: counters(), removedForInstall: counters() }))
  let n = 0
  for (const node of nodes) {
    if (node.mesh === undefined) continue
    n++
    const id = node.extras?.partscopeId || node.name
    if (typeof id !== 'string' || !id) throw Error('Missing mesh identity')
    const [x, y, z] = translation(node)
    const point = ([x1, y1, z1]: Vector): Vector => [
      (x + x1) * 1e3 + ww / 2 - L,
      hh / 2 - T - (y + y1) * 1e3,
      (z + z1) * 1e3 - zShift,
    ]
    for (const prim of at(meshes, node.mesh).primitives) {
      const key = prim.attributes.POSITION,
        a = accessor(key)
      if (!a.min || !a.max) throw Error('Missing position bounds')
      const lo = point(xyz(a.min)),
        hi = point(xyz(a.max))
      const list = report.filter(
        ({ min, max, id: key }) =>
          key !== id &&
          ([0, 1, 2] as const).every(
            (i) => Math.min(lo[i], hi[i]) <= at(max, i) && Math.max(lo[i], hi[i]) >= at(min, i),
          ),
      )
      if (!list.length) continue
      const p = read(key),
        idx = read(prim.indices)
      const get = (i: number) => point(xyz(p, i * 3))
      for (let t = 0; t < idx.length; t += 3) {
        const tri = [get(at(idx, t)), get(at(idx, t + 1)), get(at(idx, t + 2))]
        for (const r of list)
          if (blocked(tri, r)) {
            const lid = removed(r, id, tri)
            const hit = lid ? r.removedForInstall : r.hits
            hit[id] = (hit[id] || 0) + 1
          }
      }
    }
  }
  if (
    n < minimumNodes ||
    !report.every(
      (row) => row.r || nodes.some((q) => (q.extras?.partscopeId || q.name) === (row.connector || row.id)),
    )
  )
    throw Error('Missing mesh or connector')
  return {
    pass: report.every((r) => Object.keys(r.hits).length === 0),
    parts: n,
    unit: 'mm',
    configuration,
    report,
  }
}
