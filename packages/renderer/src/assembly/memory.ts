import type { RenderAsset } from './types.ts'
import { isPointLight, isInstancedMesh } from '../objects.ts'
import type { Object3D, InstancedMesh, PointLight } from 'three'
import { Group } from 'three'

// Each placement owns only its nodes. Keep the original ancestor transforms,
// including metre conversion and any per-part shaft pivot from bindShafts.
// Geometry, materials and light controls stay shared with the cached model.
export function memorySection(
  asset: Pick<RenderAsset, 'data' | 'group' | 'parts'>,
  ids: string[],
  clones: InstancedMesh[],
  mirrors: [PointLight, PointLight][],
) {
  const part = (id: string) => asset.parts.get(id.toLowerCase())
  const owners = new Set((asset.data?.components ?? []).map((p) => part(p.id)))
  const selected = new Set(ids.map(part).filter((n) => n != null))
  const ancestors = new Set<Object3D>()
  for (const node of selected) node.traverseAncestors((parent) => ancestors.add(parent))
  function visit(node: Object3D, keep: boolean): Object3D | undefined {
    if (owners.has(node)) keep = selected.has(node)
    if (!keep && !ancestors.has(node)) return
    const copy = keep ? node.clone(false) : new Group().copy(node, false)
    if (isInstancedMesh(copy)) clones.push(copy)
    if (isPointLight(copy) && isPointLight(node)) mirrors.push([node, copy])
    for (const child of node.children) {
      const branch = visit(child, keep)
      if (branch) copy.add(branch)
    }
    return copy
  }
  return visit(asset.group, false)
}
