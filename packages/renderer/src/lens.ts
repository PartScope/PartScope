// Optical focal length in millimetres. The orbit pivot is the plane of
// constant magnification. Changing focal length is independent of zoom.
import type { PerspectiveCamera, OrthographicCamera, Vector3 } from 'three'
export const lensDefaults = Object.freeze({ atlas: 68, studio: 67, assembly: 65 })
export const minFocal = 24
export const maxFocal = 135
export function focalLength(value: number, fallback: number) {
  return Number.isFinite(value) ? Math.min(maxFocal, Math.max(minFocal, Math.round(value))) : fallback
}
type LensControls = { target: Vector3; minDistance: number; maxDistance: number }
export function shiftLens(
  camera: PerspectiveCamera,
  controls: LensControls,
  previous: number,
  next: number,
): void
export function shiftLens(
  camera: OrthographicCamera,
  controls: Partial<LensControls>,
  previous: number,
  next: number,
): void
export function shiftLens(
  camera: PerspectiveCamera | OrthographicCamera,
  controls: Partial<LensControls>,
  previous: number,
  next: number,
) {
  if (!('isPerspectiveCamera' in camera) || !camera.isPerspectiveCamera || previous === next) return
  if (!controls.target || controls.minDistance == null || controls.maxDistance == null)
    throw Error('Missing camera controls')
  const axis = camera.position.clone().sub(controls.target)
  const distance = Math.max(controls.minDistance, (axis.length() * next) / previous)
  // A telephoto change must not push an already zoomed-out view beyond the
  // orbit limit or the clip plane. Keep a proportional amount of dolly travel.
  controls.maxDistance = Math.max(distance, (controls.maxDistance * next) / previous)
  camera.position.copy(controls.target).add(axis.setLength(distance))
  camera.setFocalLength(next)
  camera.updateMatrixWorld(true)
}
