import type { Motor } from './types.ts'
import { Group, Matrix4 } from 'three'

// The root is fixed in millimetres. The renderer otherwise propagates a
// forced transform through every hidden source mesh on every camera frame,
// including repeated shadow and sample passes. Fit, selection and labels
// still have the entire object tree and its world-space transforms.
export class InstalledWorld extends Group {
  locked = false
  parentPose = new Matrix4()

  // Call after installing new batches or changing a panel / explosion pose.
  capture() {
    super.updateMatrixWorld(true)
    if (this.parent) this.parentPose.copy(this.parent.matrixWorld)
    this.locked = true
  }

  updateMatrixWorld(force: boolean) {
    if (!this.locked) super.updateMatrixWorld(force)
    else if (this.parent && !this.parent.matrixWorld.equals(this.parentPose)) this.capture()
  }

  rotateMotor({ node, axis, rate }: Pick<Motor, 'node' | 'axis' | 'rate'>, dt: number) {
    node.rotateOnAxis(axis, rate * dt)
    if (this.locked) node.updateMatrixWorld(true)
  }
}
