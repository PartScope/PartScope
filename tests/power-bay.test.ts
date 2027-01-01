import { caseMounts, sampleCase, supply, xyz } from './fit-fixtures.ts'
import type { Triple } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { measurePowerBay, powerBayReport } = await import('../packages/fit/src/power-bay.ts')
const { psuSeat } = await import('../packages/fit/src/case-fit.ts')

function fixture(sign = 1) {
  const tail: [number, number, number] = [sign, 0, 0]
  const bay = { axis: tail, wall: 110 * sign, tolerance: 2, divider: 'partition' }
  const limits: [number, number] = [67.5 * sign, 68.3 * sign]
  const h = {
    ...sampleCase(),
    mounts: { ...caseMounts(), psu: { ...caseMounts().psu, gpuBay: bay } },
    keepouts: [
      {
        owner: 'partition',
        label: 'Divider',
        min: xyz(Math.min(...limits), -80, -41),
        max: xyz(Math.max(...limits), 80, 41),
      },
    ],
  }
  const p = {
    ...supply(),
    size: xyz(165, 40.5, 81.5),
    envelopeBoxes: [
      { id: 'body', min: xyz(-61.5, -40.75, -20.25), max: xyz(82.5, 40.75, 20.25) },
      { id: 'socket', min: xyz(-82, -40, -12), max: xyz(-62, 40, 16), outletAxis: xyz(0, 0, 1) },
    ],
  }
  const seat = psuSeat({ at: [89 * sign, -82.5, 0], into: [0, 1, 0], across: [0, 0, -sign] }, p)
  const pose = {
    at: xyz(-24 * sign, 65, -18 * sign),
    axes: [tail, [0, -1, 0], [0, 0, -sign]] satisfies [Triple, Triple, Triple],
  }
  const gpu = {
    size: xyz(130, 125, 40),
    edge: { tip: xyz(3, -54, -16) },
    cableBounds: {
      version: 1,
      frame: {
        base: 'edge.tip',
        tip: xyz(3, -54, -16),
        unit: 'mm',
        axes: ['tail', 'awayFromBoard', 'fanSide'],
      },
      boxes: [
        { owner: 'gpu', id: 'tail', min: xyz(89, 10, 0.6), max: xyz(93.8, 122, 35) },
        { owner: 'gpu', id: 'remote', min: xyz(89, 3, 33), max: xyz(102, 28, 36) },
      ],
    },
  }
  return { h, seat, p, gpu, pose, measure: () => measurePowerBay(h, seat, p, gpu, pose) }
}

test('The card tip, local supply axes and divider share the signed bay coordinate', () => {
  for (const sign of [-1, 1]) {
    const { measure } = fixture(sign)
    const bay = measure()
    assert.ok(bay != null)
    assert.equal(bay.nominalGap, -1.05)
    assert.equal(bay.toWall, 40.2)
    assert.equal(bay.bayLeft, 39.45)
    assert.equal(required(bay.shell).other, 'body')
    assert.equal(required(bay.shell).gpu, 'tail')
    assert.equal(required(bay.shell).gap, -1.05)
    assert.equal(required(bay.divider).gap, -2.3)
    assert.equal(required(bay.port).other, 'socket')
    // The port starts at X=73, Y=62 and the card ends at X=69.8, Y=55.
    assert.equal(required(bay.port).gap, Math.round(Math.hypot(3.2, 7) * 100) / 100)
    assert.match(powerBayReport(bay, true).text, /显卡未装入/)
  }
})

test('Moving a short tail to the recessed socket end changes the local clearance', () => {
  const { gpu, measure } = fixture()
  gpu.cableBounds.boxes = [{ owner: 'gpu', id: 'short', min: xyz(89, -15, 0), max: xyz(92, 1, 5) }]
  const bay = measure()
  assert.ok(bay != null)
  assert.equal(bay.nominalGap, 0.75)
  assert.equal(bay.bayLeft, 40.5)
  assert.equal(required(bay.port).gap, 5)
  assert.equal(required(bay.shell).other, 'socket')
})

test('No invented measurements for stale card data, unsupported angles or disjoint spans', () => {
  const { gpu, measure, pose } = fixture()
  gpu.cableBounds.frame.tip[0] = 4
  assert.equal(measure(), undefined)
  gpu.cableBounds.frame.tip[0] = 3
  pose.at[2] = -118
  assert.equal(measure(), undefined)
  pose.at[2] = -18
  pose.axes[0] = [0.8, 0.6, 0]
  assert.equal(measure(), undefined)
})
