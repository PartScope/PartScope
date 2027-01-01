import type { StageItem } from './types.ts'
import type { CasePose } from '@partscope/fit/types'
import { Matrix4, Quaternion } from 'three'

// Capture the intact GLB once, before any explosion, close-up or articulation.
// Owners are collected in tree order. A child may be an independent owner, so
// convert each requested world pose back through its already-positioned parent.
export function bindCasePose(items: Map<string, StageItem>) {
  const rest = new Map<string, Matrix4>()
  for (const [id, { node }] of items) {
    node.updateWorldMatrix(true, false)
    rest.set(id, node.matrixWorld.clone())
  }
  let current: string | undefined
  return (pose: CasePose) => {
    if (pose.id === current) return
    const world = new Matrix4(),
      local = new Matrix4(),
      move = new Matrix4()
    for (const [id, item] of items) {
      const { node } = item
      const change = pose.moves.get(id)
      world.copy(rest.get(id)!)
      if (change) world.premultiply(move.fromArray(change.transform))
      item.caseBounds = change
      item.caseTurn = change ? new Quaternion().setFromRotationMatrix(move) : null
      item.base.setFromMatrixPosition(world)
      node.parent!.updateWorldMatrix(true, false)
      local.copy(node.parent!.matrixWorld).invert().multiply(world)
      local.decompose(node.position, node.quaternion, node.scale)
      node.updateMatrix()
      node.updateWorldMatrix(false, false)
    }
    current = pose.id
  }
}
