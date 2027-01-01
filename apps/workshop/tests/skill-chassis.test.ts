import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Matrix4 } from 'three'
import { inspectChassis } from '../tools/ps/chassis.ts'
import { nearestSurface, scanMeshes, scanBoxes, contactRegion } from '../tools/ps/fixture.ts'
const p = { components: ['panel', 'tray', 'support'].map((id) => ({ id })) }
const seat = { at: [0, 0, 0], into: [0, 0, -1], owner: 'support' }
const body = {
  version: 1,
  layout: 'direct',
  revision: 'test',
  size: [315, 225, 145],
  center: [0, 0, 0],
  formats: ['Mini-ITX'],
  power: ['SFX'],
  maxAir: 110,
  maxGpu: 290,
  gpuH: 108,
  gpuD: 40,
  maxPsu: 105,
  topRad: 0,
  fanSizes: [120],
  fanPos: 'side',
  desc: '',
  manual: 'https://example.test/manual',
  mounts: {
    board: {
      at: [0, 0, 0],
      holes: [
        [0, 0, -2],
        [10, 0, -2],
        [0, -10, -2],
        [20, -10, -2],
      ],
      io: { min: [-15, -15, 0], max: [0, 0, 20] },
      owner: 'tray',
      trayZ: -8,
    },
    gpu: { at: [0, -30, 0], slots: 2 },
    psu: { ...seat, across: [1, 0, 0] },
    fans: [{ ...seat, id: 'fan1', size: 120, pitch: 105, label: '120 mm' }],
  },
  groups: { open: ['panel'], frame: ['panel', 'support'] },
}
test('Registered case metadata is distinct from visible dimensions and removable panels', () => {
  const { body: h, issues } = inspectChassis(body, p)
  assert.deepEqual(issues, [])
  assert.ok(h != null)
  assert.equal(h.psuLengthBasis, 'reference')
  assert.deepEqual(h.groups.power, [])
  assert.deepEqual(h.groups.open, ['panel'])
  assert.equal(required(h.mounts.fans[0]).pitch, 105)
})
test('Unusable anchors give actionable diagnostics without changing the preview or defaults', () => {
  for (const edit of [
    (h) => h.groups.frame.push('unknown'),
    (h) => h.groups.open.push('panel'),
    (h) => h.mounts.board.holes.push([0, 0, -2]),
    (h) => h.mounts.board.holes.push([-200, 0, 0]),
    (h) => h.mounts.fans.push(required(h.mounts.fans[0])),
    (h) => (required(h.mounts.fans[0]).owner = 'unknown'),
    (h) => (required(h.mounts.fans[0]).size = 140),
    (h) => (h.mounts.psu.across = [0, 0, 1]),
    (h) => (h.mounts.psu.into = [0, 0, 0]),
    (h) => (h.mounts.board.io.min[1] = 45),
    (h) => (h.size[0] = NaN),
    (h) => (h.manual = 'file:///tmp/f'),
    (h) => Object.assign(h.mounts.board, { at: null }),
  ] satisfies ((h: typeof body) => void)[]) {
    const changed = structuredClone(body)
    edit(changed)
    const { body: unsafe, issues } = inspectChassis(changed, p)
    assert.equal(unsafe, undefined)
    assert.ok(issues.length)
  }
})
const cube = (id: string, x: number, y = 0, size = 1) => {
  const g = new BoxGeometry(1, 1, 1),
    m = new Matrix4().makeScale(size, size, size).setPosition(x, y, 0)
  assert.ok(g.attributes.position != null)
  g.computeBoundingBox()
  const bounds = required(g.boundingBox).clone().applyMatrix4(m)
  return { id, bounds, meshes: [{ g, m, inv: m.clone().invert(), bounds }] }
}
test('Clearance is measured between transformed triangles with both witnesses in world millimetres', () => {
  const a = cube('tray', -15.5, 12.3, 2),
    b = cube('b', -13.82, 12.4)
  const gap = nearestSurface(a, b)
  assert.ok(gap != null)
  assert.equal(gap.gap, 0.18)
  assert.equal(gap.trayPoint[0], -14.5)
  assert.equal(gap.partPoint[0], -14.32)
  assert.equal(nearestSurface(a, b, 0.1), undefined)
  assert.deepEqual(scanMeshes([a], [b]), [])
  assert.equal(scanMeshes([a], [cube('collision', -14.18, 12.4)]).length, 1)
  assert.equal(
    required(scanBoxes([a], { fan: { min: [-15, 12, -1], max: [-14, 12.75, 0.4] } })[0]).name,
    'fan',
  )
  const slice = contactRegion(a, { min: [-15, 12, -1], max: [-14, 12.75, 0.4] })
  assert.ok(slice != null)
  assert.deepEqual(slice.min, [-15, 12, -1])
  assert.deepEqual(slice.max, [-14.5, 12.75, 0.4])
  assert.ok(slice.point.every((v, k) => v >= required(slice.min[k]) && v <= required(slice.max[k])))
})
test('A gap in a tray is not a solid slab across its whole bounding box', () => {
  const a = cube('tray', -1.16),
    b = cube('tray', 1.16),
    plug = cube('m2', 0)
  const tray = { id: 'tray', bounds: a.bounds.clone().union(b.bounds), meshes: [...a.meshes, ...b.meshes] }
  assert.ok(tray.bounds.intersectsBox(plug.bounds))
  assert.equal(required(nearestSurface(tray, plug)).gap, 0.16)
  assert.deepEqual(scanMeshes([tray], [plug]), [])
})
