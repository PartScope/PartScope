import assert from 'node:assert/strict'
import test from 'node:test'
const load = (name: string) => import('../packages/fit/src/' + name + '.js')
const { powerChannel } = await load('routing')
const { solveFlexible } = await load('flex')
const three = 'three'
const { Vector3: V, Quaternion } = await import(three)

test('a covered receptacle follows the insertion datum and riser, not the chassis axes', () => {
  const guide = { base: 'edge.tip', corner: [40, 12, 1], exit: [40, 0, 1] }
  const seat = {
    center: new V(1, 3, 5),
    rot: new Quaternion().setFromAxisAngle(new V(0, 0, 1), Math.PI / 2),
    datum: [10, 1, 0],
  }
  const tip = [13, 5, 0]
  const q = powerChannel(guide, tip, seat)
  assert.deepEqual(q.corner.map(Math.round), [-15, 46, 6])
  assert.deepEqual(q.exit.map(Math.round), [-3, 46, 6])
  assert.equal(powerChannel(guide, undefined, seat), undefined)
  assert.equal(powerChannel(guide, tip, undefined), undefined)
  assert.equal(powerChannel({ ...guide, base: 'origin' }, tip, seat), undefined)
})

const lead = {
  family: 'gpu',
  id: 'sample',
  kind: 'wire',
  length: 600,
  radius: 5.4,
  lengthMode: 'maximum',
  from: [210, -180, 0],
  to: [159.4, 100.6, 0],
  toAxis: [1, 0, 0],
  fromAxis: [0, 1, 0],
  fromStraight: 21,
  toStraight: 17,
  deviceGuide: { corner: [190, 100.6, 0], exit: [190, 0, 0] },
}
test('a guided lead is one continuous curve from PSU to the real plug with the full straight and bend allowance', () => {
  const { report, path } = solveFlexible([lead])[0]
  assert.equal(report.ok, true)
  assert.ok(report.deviceGuide)
  assert.ok(report.tightestRadius >= 32.4)
  assert.ok(report.deviceGuide.corner[0] >= lead.to[0]! + lead.toStraight + 32.4 - 1e-6)
  assert.ok(path.getPoint(0).distanceTo(new V(...lead.from)) < 1e-6)
  assert.ok(path.getPoint(1).distanceTo(new V(...lead.to)) < 1e-6)
  assert.ok(report.length > report.distance)
})
test('a channel does not waive the PSU budget, plug clearance or bend limits', () => {
  const obstacle = { min: [165, 98, -6], max: [170, 102, 6], label: 'retainer' }
  const failed = solveFlexible([lead], { obstacles: [obstacle] })[0].report
  assert.equal(failed.ok, false)
  assert.match(failed.reason, /retainer/)
  assert.equal(solveFlexible([{ ...lead, length: 286 }])[0].report.ok, false)
  assert.equal(solveFlexible([{ ...lead, minBendRadius: 390 }])[0].report.ok, false)
})
