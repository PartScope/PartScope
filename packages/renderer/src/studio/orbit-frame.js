import { Quaternion, Vector3 } from 'three'

const y = new Vector3(0, 1, 0)

// Three r188 computes this basis once in the OrbitControls constructor.
// A product shot can change the up vector without replacing the camera.
// Refresh both transforms before controls read the new camera pose.
export function syncOrbitUp(controls) {
  const up = controls.object.up.normalize()
  controls._quat.setFromUnitVectors(up, y)
  controls._quatInverse.copy(controls._quat).invert()
}

// Transport the screen vertical along the eye's arc and interpolate roll
// around the ray. Opposite up vectors must never pass through zero.
export function orbitVertical(start, end, from, to, arc) {
  const a = Math.asin(Math.max(-1, Math.min(1, from.dot(start))))
  const b = Math.asin(Math.max(-1, Math.min(1, to.dot(end))))
  const up = from.clone().projectOnPlane(start).normalize()
  const target = to.clone().projectOnPlane(end).normalize()
  const carried = up.clone().applyQuaternion(arc)
  const roll = Math.atan2(end.dot(new Vector3().crossVectors(carried, target)), carried.dot(target))
  const turn = new Quaternion()
  return (out, ray, t) => {
    if (t === 0) return out.copy(from)
    if (t === 1) return out.copy(to)
    const tilt = a + (b - a) * t
    return out
      .copy(up)
      .applyQuaternion(turn.identity().slerp(arc, t))
      .applyAxisAngle(ray, roll * t)
      .multiplyScalar(Math.cos(tilt))
      .addScaledVector(ray, Math.sin(tilt))
      .normalize()
  }
}
