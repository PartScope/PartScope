// SPDX-License-Identifier: AGPL-3.0-only
import { xyz } from './fit-fixtures.ts'
import type { Triple } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const { solveFlexible } = await import('../packages/fit/src/flex.ts')

// Side rail behind the board. The pump and the radiator both face the
// glass. Each fixed-length tube must swing away from the other before
// crossing the tray edge. No change to the pump mounting is permitted.
const pair = [-12, 12].map((x, i) => {
  const fromOwner = 'elbow-' + i
  return {
    id: 'hose-' + i,
    kind: 'hose',
    bundle: 'pump-loop',
    fromOwner,
    toOwner: 'tank-' + i,
    from: xyz(x, 0, 31.28),
    fromAxis: xyz(0, 0, 1),
    to: xyz(i ? -60 : -35, 149, -92),
    toAxis: xyz(0, 0, 1),
    length: 450,
    radius: 6.2,
    minBendRadius: 34,
    fromStraight: 7,
    toStraight: 7,
    swivel: {
      pivot: xyz(x, 0, 0),
      axis: xyz(0, -1, 0),
      parts: [fromOwner],
      min: i ? -55 : -5,
      max: i ? 5 : 55,
      radius: 9.16,
    },
    inletCollar: [
      { offset: 0, length: 8.6, radius: 9.16 },
      { offset: 8.6, length: 6.8, radius: 8.76 },
      { offset: 15.4, length: 4.4, radius: 6.52 },
      { offset: 19.8, length: 11.48, radius: 4.72 },
    ],
  }
})
const world = {
  installed: true,
  separateWires: true,
  bounds: { min: xyz(-131, -351, -156), max: xyz(273, 182, 51.25) },
  obstacles: [
    { zoneId: 'spigot', label: 'joint', min: xyz(-31, -8, -23), max: xyz(21, 15, 8.15) },
    { label: 'backing plate', min: xyz(-31, 13.3, -23), max: xyz(21, 15, 15.15) },
    { label: 'pump shroud', min: xyz(-53, 10, 7), max: xyz(39, 101, 33) },
    { label: 'tray', min: xyz(-131, -210, -52), max: xyz(121, 135, -49) },
  ],
}
test('parallel fittings use the hinges and fit both tubes behind closed glass, independent of order', () => {
  for (const input of [pair, [...pair].reverse()]) {
    const original = structuredClone(input)
    const lines = solveFlexible(input, world)
    for (const [index, { report }] of lines.entries()) {
      const h = required(input[index])
      assert.ok(report.ok, report.reason)
      assert.equal(report.length, h.length)
      assert.ok(report.tightestRadius != null)
      assert.ok(report.tightestRadius >= h.minBendRadius)
      assert.ok(report.side != null)
      assert.ok(report.side >= 0 && required(report.clearance) >= 0 && required(report.separation) > 0)
      assert.ok(report.swivel != null)
      assert.ok(report.swivel.angle >= h.swivel.min && report.swivel.angle <= h.swivel.max)
      assert.ok(Math.abs(report.swivel.angle) > 35)
      assert.deepEqual(report.swivel.pivot, h.swivel.pivot)
    }
    assert.deepEqual(input, original)
  }
})
test('a half turn of the installation reverses the hinge and rail directions together', () => {
  const turn = (v: Triple): Triple => [-v[0], -v[1], v[2]]
  const rect = <T extends { min: Triple; max: Triple }>(b: T) => ({
    ...b,
    min: xyz(-b.max[0], -b.max[1], b.min[2]),
    max: xyz(-b.min[0], -b.min[1], b.max[2]),
  })
  const moved = pair.map((h) => ({
    ...h,
    from: turn(h.from),
    to: turn(h.to),
    swivel: { ...h.swivel, pivot: turn(h.swivel.pivot), axis: turn(h.swivel.axis) },
  }))
  const room = { ...world, bounds: rect(world.bounds), obstacles: world.obstacles.map(rect) }
  for (const { report } of solveFlexible(moved, room)) {
    assert.ok(report.ok, report.reason)
    assert.equal(report.length, 450)
    assert.ok(report.tightestRadius != null)
    assert.ok(report.tightestRadius >= 34)
  }
})
test('the side loop respects a hard stop, the ferrule envelope and the radiator exit', () => {
  const limited = pair.map((h) => ({ ...h, swivel: { ...h.swivel, max: Math.min(30, h.swivel.max) } }))
  assert.equal(required(solveFlexible(limited, world)[0]).report.ok, false)
  for (const obstacle of [
    { label: 'stop', min: xyz(-47, -8, 13), max: xyz(-22, 8, 28) },
    { label: 'closed tray', min: xyz(-131, 135, -52), max: xyz(121, 175, -49) },
  ]) {
    const blocked = solveFlexible(pair, { ...world, obstacles: [...world.obstacles, obstacle] })
    assert.ok(blocked[0] != null)
    assert.equal(blocked[0].report.ok, false, obstacle.label)
  }
})
