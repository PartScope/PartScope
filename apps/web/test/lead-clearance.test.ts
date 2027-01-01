import type { Wire, Barrier } from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { solveFlexible } from '@partscope/fit/flex'
const wire: Wire = {
  id: 'lead',
  kind: 'wire',
  owner: 'cooler',
  slot: 'cooler/front',
  family: 'pwm',
  from: [0, 0, 0],
  fromAxis: [1, 0, 0],
  to: [80, 0, 0],
  toAxis: [-1, 0, 0],
  fromStraight: 8,
  toStraight: 5,
  length: 80,
  lengthMode: 'maximum',
  radius: 1.8,
  minBendRadius: 8,
}
const corner = (d: number): Barrier => ({ label: '圆线过角', min: [2, d, d], max: [3, 3.2, 3.2] })
const seam: Barrier = { label: '线芯末端', min: [-1, -1, -1], max: [0.5, 1, 1], fanSeam: wire.slot }
const run = (b: Barrier, l = wire) => required(solveFlexible([l], { obstacles: [b] })[0]).report

test('圆线可贴斜角通过，但仍检测真实截面的不足及掠角切触', () => {
  assert.equal(run(corner(1.29)).ok, true)
  assert.equal(run(corner(wire.radius / Math.sqrt(2))).ok, true)
  assert.equal(run(corner(1.26)).ok, false)
  // Interior closest point on a non-axis-aligned segment.
  const diagonal: Wire = {
    ...wire,
    from: [0, 0, 0],
    to: [48, 64, 0],
    fromAxis: [0.6, 0.8, 0],
    toAxis: [-0.6, -0.8, 0],
  }
  const at = (d: number): Barrier => ({
    min: [2.4 + 0.8 * d, 2.2 - 0.6 * d, -1],
    max: [3.4 + 0.8 * d, 3.2 - 0.6 * d, 1],
  })
  for (const [d, ok] of [
    [1.7, false],
    [1.82, true],
  ] as const) {
    assert.equal(run(at(d), diagonal).ok, ok)
    assert.equal(
      run(at(d), {
        ...diagonal,
        from: diagonal.to,
        to: diagonal.from,
        fromAxis: diagonal.toAxis,
        toAxis: diagonal.fromAxis,
      }).ok,
      ok,
    )
  }
})

test('斜出线允许线芯末端相接，其他线、框件、错误插位及远端均阻挡', () => {
  assert.equal(run(seam).ok, true)
  assert.equal(run(seam, { ...wire, slot: 'cooler/rear' }).ok, false)
  assert.equal(run(seam, { ...wire, owner: 'chassis' }).ok, false)
  assert.equal(run(seam, { ...wire, family: 'atx' }).ok, false)
  assert.equal(run({ ...seam, fanSeam: undefined }).ok, false)
  assert.equal(run({ ...seam, max: [14, 1, 1] }).ok, false)
  assert.equal(run({ ...seam, min: [6, -1, -1], max: [7, 1, 1] }).ok, false)
  const q: Wire = { ...wire, fromAxis: [0.6, 0.8, 0], toAxis: [-0.6, -0.8, 0], to: [48, 64, 0] }
  assert.equal(run(seam, q).ok, true)
  assert.equal(run(seam, { ...q, slot: 'cooler/other' }).ok, false)
})
