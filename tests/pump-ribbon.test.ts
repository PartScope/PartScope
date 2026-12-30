// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
const load = (file: string) => import('../packages/fit/src/' + file + '.js')
const { prepareRibbons } = await load('pump-ribbon')
const { chains, scan, polylen } = await load('loom/contact')
const { curvature } = await load('loom/relax')
const dimm = (gap = 12.49) => ({ min: [gap, -75, -4], max: [19, 70, 28], label: 'memory' })
function world(gap = 12.49) {
  return { bounds: { min: [-110, -120, -85], max: [140, 120, 100] }, obstacles: [dimm(gap)] }
}
const profile = { radius: 0.526, pitch: 1.075, across: [0, 1, 0] }
function lead() {
  return {
    id: 'pump',
    kind: 'wire',
    family: 'pwm',
    radius: 2.17,
    cores: 4,
    length: 500,
    from: [0, 0, 0],
    to: [84, 20, -5],
    fromAxis: [1, 0, 0],
    fromStraight: 5,
    toAxis: [1, 0, 0],
    toStraight: 8,
    ribbon: profile,
  }
}
test('The first pump turn follows four separate conductors and reserves the swept width', () => {
  const w = world(),
    h = lead()
  const [l] = prepareRibbons([h], w)
  assert.deepEqual(l.fixed[0], h.from)
  assert.deepEqual(l.fixed.at(-1), l.from)
  assert.deepEqual(l.fixed[1], [5, 0, 0])
  assert.deepEqual(l.fromAxis, [0, 0, 1])
  assert.equal(l.fixedCores.length, 4)
  assert.equal(l.routes[0].edgeReturn, true)
  assert.ok(Math.abs(l.length + polylen(l.fixed) - 500) < 1e-8)
  const cores = chains([{ line: l, tracks: l.fixedCores }])
  assert.deepEqual(scan(cores, [dimm()]), [])
  for (const c of cores) assert.ok(curvature(c).r >= 10 * profile.radius - 1e-5)
  assert.equal(w.obstacles.length, 3)
  assert.equal(prepareRibbons([l], w)[0], l)
  assert.equal(w.obstacles.length, 3)
  assert.deepEqual(h.from, [0, 0, 0])
})
test('Respect a blocked outside core, a straight boot, manual limits, and unregistered exits', () => {
  for (const extra of [
    { boot: true },
    { minBendRadius: 14 },
    { maxBendDegPer10: 40 },
    { ribbon: null },
    { ribbon: { ...profile, across: undefined } },
    { ribbon: { ...profile, across: [1, 0, 0] } },
    { ribbon: { ...profile, pitch: 0.5 } },
    { ribbon: { ...profile, radius: NaN } },
    { fromStraight: 0 },
    { family: 'eps' },
  ]) {
    const h = { ...lead(), ...extra },
      w = world()
    assert.equal(prepareRibbons([h], w)[0], h)
    assert.equal(w.obstacles.length, 1)
  }
  const w = world(),
    h = lead()
  w.obstacles.push({ min: [3, 1.97, -1], max: [4, 3, 2], label: 'clip' })
  for (const scene of [w, world(12.2), world(21)]) assert.equal(prepareRibbons([h], scene)[0], h)
})
test('Registered folds rotate with the plate and leave a selected window alone', () => {
  const w = world()
  w.obstacles[0] = { min: [-75, 12.49, -4], max: [70, 19, 28], label: 'rotated' }
  const h = {
    ...lead(),
    fromAxis: [0, 1, 0],
    toAxis: [0, 1, 0],
    to: [-20, 84, -5],
    ribbon: { ...profile, across: [-1, 0, 0] },
    requiredWindow: 'upper',
  }
  const [l] = prepareRibbons([h], w)
  assert.equal(l.fixedCores.length, 4)
  assert.equal(l.fromAxis[2], 1)
  assert.equal(l.requiredWindow, 'upper')
  assert.equal(l.routes, undefined)
})
