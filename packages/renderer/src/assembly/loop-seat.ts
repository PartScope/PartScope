import type { Radiator } from '@partscope/fit/types'
import { Matrix4, Vector3 } from 'three'
import { fanSeat } from '@partscope/fit/cooling'

// Work in the product coordinate system. Compress the feet along their
// own shaft only. Translate rigid parts without changing their shape.
export function loopSeatTransforms(loop: Radiator) {
  const transforms = new Map<string, Matrix4>()
  for (const f of loop.fans || []) {
    const { shift, scale } = fanSeat(loop, f)
    if (!shift) continue
    const move = new Matrix4().makeTranslation(...shift)
    const screws = new Matrix4().makeTranslation(new Vector3(...shift).multiplyScalar(2))
    const normal = new Vector3(...f.axis).normalize().toArray()
    // I + (scale - 1) nnᵀ preserves dimensions in the mounting plane.
    const squeeze = new Matrix4()
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3; j++) squeeze.elements[4 * i + j]! += (scale - 1) * normal[i]! * normal[j]!
    const pads = move
      .clone()
      .multiply(new Matrix4().makeTranslation(...f.center))
      .multiply(squeeze)
      .multiply(new Matrix4().makeTranslation(new Vector3(...f.center).negate()))
    for (const id of [f.frame, f.rotor, f.guard, ...(f.extra || [])].flat())
      if (typeof id === 'string') transforms.set(id.toLowerCase(), move)
    for (const id of [f.screws, ...(f.fastenerParts || [])].flat())
      if (typeof id === 'string') transforms.set(id.toLowerCase(), screws)
    for (const id of f.padParts ?? []) transforms.set(id.toLowerCase(), pads)
  }
  return transforms
}
