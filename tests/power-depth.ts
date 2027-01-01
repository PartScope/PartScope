import type { PsuInfo, PsuMount, Pair, AssemblyAsset } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Vector3 } from 'three'
import { sampleProduct } from './fit-fixtures.ts'
import { powerScrewDepth } from '../packages/fit/src/placement.ts'

function fixture() {
  const digest = 'd'.repeat(64),
    thread = '#6-32 UNC'
  const f: NonNullable<PsuMount['fasteners']> & { axes?: Pair[]; maxAxisOffset: number } = {
    length: 6,
    sheet: 1,
    thread,
    diameter: 3.486,
    maxAxisOffset: 0.25,
    points: [[12, 25.6]],
    axes: [[12, 25.75]],
  }
  const p = sampleProduct({ type: 6, id: 'screw-fixture' })
  p._bundle.geometrySha256 = digest
  const asset = {
    p,
    anchors: { center: new Vector3() },
    data: {
      dimensions: { width: 100, height: 125 },
      components: [{ kind: 'pcb', id: 'substrate', size: [85, 120, 1.6], center: [55, 62.5, -25.75] }],
    },
  } satisfies AssemblyAsset
  const hole: NonNullable<PsuInfo['screwChecks']>['holes'][number] = {
    u: 12,
    v: 25.75,
    at: [50, 12, -25.75],
    axis: [-1, 0, 0],
    clearance: 8.63,
    part: 'substrate',
    contact: [41.368, 12.5, -25.75],
  }
  const psu = {
    factor: 'SFX',
    watts: 850,
    size: [100, 63.5, 125],
    screwChecks: {
      method: 'fixture',
      source: 'fixture',
      sha256: digest,
      datum: 'ac',
      thread,
      diameter: 3.486,
      radius: 1.743,
      maxAxisOffset: 0.001,
      testedReach: 5,
      holes: [hole],
    },
  } satisfies PsuInfo
  return { f, asset, hole, psu, query: () => required(powerScrewDepth(f, psu, asset)) }
}
test('Screw seating uses measured axes through slots, including a real corner cutout', () => {
  const { f, query } = fixture()
  const r = query()
  assert.ok(r?.measured != null)
  assert.equal(r.measured.length, 1)
  assert.deepEqual(r.checks, [])
  f.length = 6.01
  assert.equal(required(query().checks[0]).basis, 'length')
  f.length = 10
  const { basis, hole, available, overlap } = required(query().checks[0])
  assert.deepEqual(
    { basis, hole, available, overlap },
    { basis: 'contact', hole: 1, available: 8.63, overlap: 0.37 },
  )
})
test('An unverified screw or stale geometry reverts to the board envelope for that hole only', () => {
  const changes: ((input: ReturnType<typeof fixture>) => void)[] = [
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
  ]
  for (const change of changes) {
    const t = fixture()
    change(t)
    const r = t.query()
    assert.ok(r != null)
    assert.equal(r.measured, undefined)
    assert.deepEqual(r.checks, [{ hole: 1, part: 'substrate', available: 2.5, overlap: 2.5 }])
  }
  const { f, query } = fixture()
  f.points.push([-12, 25.75])
  assert.equal(required(query().checks[0]).hole, 2)
  assert.equal(required(query().measured).length, 1)
})
