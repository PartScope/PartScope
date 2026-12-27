import { Group } from 'three'

// Each placement owns only its nodes. Keep the original ancestor transforms,
// including metre conversion and any per-part shaft pivot from bindShafts.
// Geometry, materials and light controls stay shared with the cached model.
export function memorySection(asset, ids, clones, mirrors) {
  const part = (id) => asset.parts.get(id.toLowerCase())
  const owners = new Set(asset.data.components.map((p) => part(p.id)))
  const selected = new Set(ids.map(part))
  const ancestors = new Set()
  for (const node of selected) node.traverseAncestors((parent) => ancestors.add(parent))
  function visit(node, keep) {
    if (owners.has(node)) keep = selected.has(node)
    if (!keep && !ancestors.has(node)) return
    const copy = keep ? node.clone(false) : new Group().copy(node, false)
    if (copy.isInstancedMesh) clones.push(copy)
    if (copy.isPointLight) mirrors.push([node, copy])
    for (const child of node.children) {
      const branch = visit(child, keep)
      if (branch) copy.add(branch)
    }
    return copy
  }
  return visit(asset.group, false)
}
