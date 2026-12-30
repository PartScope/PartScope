// Optical focal length in millimetres. The orbit pivot is the plane of
// constant magnification. Changing focal length is independent of zoom.
export const lensDefaults = Object.freeze({ atlas: 68, studio: 67, assembly: 65 })
export const minFocal = 24
export const maxFocal = 135
export function focalLength(value, fallback) {
  return Number.isFinite(value) ? Math.min(maxFocal, Math.max(minFocal, Math.round(value))) : fallback
}
export function shiftLens(camera, controls, previous, next) {
  if (!camera.isPerspectiveCamera || previous === next) return
  const axis = camera.position.clone().sub(controls.target)
  const distance = Math.max(controls.minDistance, (axis.length() * next) / previous)
  // A telephoto change must not push an already zoomed-out view beyond the
  // orbit limit or the clip plane. Keep a proportional amount of dolly travel.
  controls.maxDistance = Math.max(distance, (controls.maxDistance * next) / previous)
  camera.position.copy(controls.target).add(axis.setLength(distance))
  camera.setFocalLength(next)
  camera.updateMatrixWorld(true)
}
