import assert from 'node:assert/strict'
import test from 'node:test'

const fit = (name: string) => import('../packages/fit/src/' + name + '.js')
const { measurePowerBay, powerBayReport } = await fit('power-bay')
const { psuSeat } = await fit('case-fit')

function fixture(sign = 1) {
  const tail = [sign, 0, 0]
  const bay = { axis: tail, wall: 110 * sign, tolerance: 2, divider: 'partition' }
  const limits = [67.5 * sign, 68.3 * sign]
  const h = {
    mounts: { psu: { gpuBay: bay } },
    keepouts: [
      { owner: 'partition', min: [Math.min(...limits), -80, -41], max: [Math.max(...limits), 80, 41] },
    ],
  }
  const p = {
    size: [165, 40.5, 81.5],
    envelopeBoxes: [
      { id: 'body', min: [-61.5, -40.75, -20.25], max: [82.5, 40.75, 20.25] },
      { id: 'socket', min: [-82, -40, -12], max: [-62, 40, 16], outletAxis: [0, 0, 1] },
    ],
  }
  const seat = psuSeat({ at: [89 * sign, -82.5, 0], into: [0, 1, 0], across: [0, 0, -sign] }, p)
  const pose = { at: [-24 * sign, 65, -18 * sign], axes: [tail, [0, -1, 0], [0, 0, -sign]] }
  const gpu = {
    edge: { tip: [3, -54, -16] },
    cableBounds: {
      version: 1,
      frame: { base: 'edge.tip', tip: [3, -54, -16], unit: 'mm', axes: ['tail', 'awayFromBoard', 'fanSide'] },
      boxes: [
        { id: 'tail', min: [89, 10, 0.6], max: [93.8, 122, 35] },
        { id: 'remote', min: [89, 3, 33], max: [102, 28, 36] },
      ],
    },
  }
  return { h, seat, p, gpu, pose, measure: () => measurePowerBay(h, seat, p, gpu, pose) }
}

test('The card tip, local supply axes and divider share the signed bay coordinate', () => {
  for (const sign of [-1, 1]) {
    const { measure } = fixture(sign)
    const bay = measure()
    assert.equal(bay.nominalGap, -1.05)
    assert.equal(bay.toWall, 40.2)
    assert.equal(bay.bayLeft, 39.45)
    assert.equal(bay.shell.other, 'body')
    assert.equal(bay.shell.gpu, 'tail')
    assert.equal(bay.shell.gap, -1.05)
    assert.equal(bay.divider.gap, -2.3)
    assert.equal(bay.port.other, 'socket')
    // The port starts at X=73, Y=62 and the card ends at X=69.8, Y=55.
    assert.equal(bay.port.gap, Math.round(Math.hypot(3.2, 7) * 100) / 100)
    assert.match(powerBayReport(bay, true).text, /显卡未装入/)
  }
})

test('Moving a short tail to the recessed socket end changes the local clearance', () => {
  const { gpu, measure } = fixture()
  gpu.cableBounds.boxes = [{ id: 'short', min: [89, -15, 0], max: [92, 1, 5] }]
  const bay = measure()
  assert.equal(bay.nominalGap, 0.75)
  assert.equal(bay.bayLeft, 40.5)
  assert.equal(bay.port.gap, 5)
  assert.equal(bay.shell.other, 'socket')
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
