import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { powerScrewDepth } from '../packages/fit/src/placement.js'

function fixture() {
  const digest = 'd'.repeat(64),
    thread = '#6-32 UNC'
  const f = {
    length: 6,
    sheet: 1,
    thread,
    diameter: 3.486,
    maxAxisOffset: 0.25,
    points: [[12, 25.6]],
    axes: [[12, 25.75]],
  }
  const asset = {
    p: { _bundle: { geometrySha256: digest } },
    anchors: { center: new Vector3() },
    data: {
      dimensions: { width: 100, height: 125 },
      components: [{ kind: 'pcb', id: 'substrate', size: [85, 120, 1.6], center: [55, 62.5, -25.75] }],
    },
  }
  const hole = {
    u: 12,
    v: 25.75,
    at: [50, 12, -25.75],
    axis: [-1, 0, 0],
    clearance: 8.63,
    part: 'substrate',
    contact: [41.368, 12.5, -25.75],
  }
  const psu = {
    size: [100, 63.5, 125],
    screwChecks: {
      sha256: digest,
      datum: 'ac',
      thread,
      diameter: 3.486,
      radius: 1.743,
      maxAxisOffset: 0.001,
      testedReach: 5,
      holes: [hole],
    },
  }
  return { f, asset, hole, psu, query: () => powerScrewDepth(f, psu, asset) }
}
test('Screw seating uses measured axes through slots, including a real corner cutout', () => {
  const { f, query } = fixture()
  const r = query()
  assert.equal(r.measured.length, 1)
  assert.deepEqual(r.checks, [])
  f.length = 6.01
  assert.equal(query().checks[0].basis, 'length')
  f.length = 10
  const [{ basis, hole, available, overlap }] = query().checks
  assert.deepEqual(
    { basis, hole, available, overlap },
    { basis: 'contact', hole: 1, available: 8.63, overlap: 0.37 },
  )
})
test('An unverified screw or stale geometry reverts to the board envelope for that hole only', () => {
  for (const change of [
    ({ f }) => delete f.axes,
    ({ f }) => (f.diameter = 3),
    ({ f }) => (f.thread = 'M3'),
    ({ f }) => (f.maxAxisOffset = 0.1),
    ({ asset }) => delete asset.p._bundle.geometrySha256,
    ({ asset }) => (asset.p._bundle.geometrySha256 = 'f'.repeat(64)),
    ({ hole }) => (hole.axis[0] = 1),
    ({ hole }) => (hole.contact[0] = 27),
    ({ hole }) => (hole.u += 0.01),
    ({ psu, hole }) => psu.screwChecks.holes.push(hole),
  ]) {
    const t = fixture()
    change(t)
    const r = t.query()
    assert.equal(r.measured, undefined)
    assert.deepEqual(r.checks, [{ hole: 1, part: 'substrate', available: 2.5, overlap: 2.5 }])
  }
  const { f, query } = fixture()
  f.points.push([-12, 25.75])
  assert.equal(query().checks[0].hole, 2)
  assert.equal(query().measured.length, 1)
})
