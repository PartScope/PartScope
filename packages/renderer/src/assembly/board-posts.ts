import type { RenderAsset } from './types.ts'
import type { CaseFit } from '@partscope/fit/types'
import { isInstancedMesh } from '../objects.ts'
import type { Object3D } from 'three'
import { Matrix4, Vector3 } from 'three'

// Use the original part transform before any movable hardware is shifted.
// These instances borrow the source geometry/material, never the GLB cache.
export function installSparePosts(
  enclosure: Pick<RenderAsset, 'parts'>,
  posts?: CaseFit['posts'],
  physical = new Matrix4(),
) {
  const added: Object3D[] = []
  for (const { id, translation, to } of posts && 'copies' in posts ? posts.copies : []) {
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

export function removeSparePosts(nodes: Object3D[]) {
  for (const node of nodes) {
    node.removeFromParent()
    node.traverse((o) => {
      if (isInstancedMesh(o)) o.dispose()
    })
  }
  nodes.length = 0
}
