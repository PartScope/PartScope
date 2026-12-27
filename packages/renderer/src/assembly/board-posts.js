import { Matrix4, Vector3 } from 'three'

// Use the original part transform before any movable hardware is shifted.
// These instances borrow the source geometry/material, never the GLB cache.
export function installSparePosts(enclosure, posts, physical = new Matrix4()) {
  const added = []
  for (const { id, translation, to } of posts?.copies || []) {
    const source = enclosure.parts.get(id.toLowerCase())
    if (!source?.parent || !source.visible) continue
    const node = source.clone(true)
    node.name = source.name + ' · ' + to
    node.matrix
      .copy(source.parent.matrixWorld)
      .invert()
      .multiply(new Matrix4().makeTranslation(new Vector3(...translation).applyMatrix4(physical)))
      .multiply(source.matrixWorld)
    node.matrix.decompose(node.position, node.quaternion, node.scale)
    source.parent.add(node)
    node.updateMatrixWorld(true)
    added.push(node)
  }
  return added
}

export function removeSparePosts(nodes) {
  for (const node of nodes) {
    node.removeFromParent()
    node.traverse((o) => {
      if (o.isInstancedMesh) o.dispose()
    })
  }
  nodes.length = 0
}
