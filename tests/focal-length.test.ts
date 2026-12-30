import test from 'node:test'
import assert from 'node:assert/strict'

const load = (file: string) => import(file)
const { minFocal, maxFocal, focalLength, shiftLens, lensDefaults } = await load(
  '../packages/renderer/src/lens.js',
)
const { PerspectiveCamera, OrthographicCamera, Vector3 } = await load('three')
test('lens changes preserve an off-axis pivot and the scale in its focal plane', () => {
  for (const run of Object.values(lensDefaults) as number[]) {
    for (const aspect of [0.48, 1.6]) {
      const cam = new PerspectiveCamera(30, aspect, 0.001, 200)
      const target = new Vector3(-1, 2, 3)
      cam.zoom = 1.35
      cam.setFocalLength(run)
      cam.position.set(2, 2, 7)
      cam.lookAt(target)
      cam.updateMatrixWorld()
      const controls = { target, minDistance: 0.014, maxDistance: 6 }
      const point = target.clone().add(new Vector3(0, 0.17, 0))
      const front = point
        .clone()
        .lerp(cam.position, 0.2)
        .add(new Vector3(0, 0.05, 0))
      const start = cam.position.clone()
      const y = point.clone().project(cam).y
      const near = front.clone().project(cam).y
      let old = run
      for (const next of [maxFocal, 35, minFocal, 50, run]) {
        shiftLens(cam, controls, old, next)
        assert.ok(Math.abs(cam.getFocalLength() - next) < 1e-9)
        assert.ok(Math.abs(point.clone().project(cam).y - y) < 1e-9)
        assert.ok(cam.position.distanceTo(target) <= controls.maxDistance)
        if (next === minFocal) assert.ok(front.clone().project(cam).y > near)
        if (next === maxFocal) assert.ok(front.clone().project(cam).y < near)
        old = next
      }
      assert.ok(cam.position.distanceTo(start) < 1e-9)
    }
  }
})
test('technical views and invalid values cannot corrupt the lens', () => {
  const cam = new OrthographicCamera(-1, 1, 1, -1, 0.01, 20)
  const before = cam.projectionMatrix.clone()
  shiftLens(cam, {}, 65, 24)
  assert.ok(cam.projectionMatrix.equals(before))
  assert.equal(focalLength(0, 65), minFocal)
  assert.equal(focalLength(236, 65), maxFocal)
  assert.equal(focalLength(NaN, 65), 65)
  assert.equal(focalLength(63.7, 65), 64)
})
