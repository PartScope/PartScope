import { chassis as baseChassis } from './fixtures/hardware.ts'
import type { PsuMount, PsuPosition, MountedChassis } from '@partscope/fit/types'
import { required } from './check.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
import { bracketOwners, traySightline } from '@partscope/renderer/assembly/bracket-view'

const seat: PsuMount = {
  across: [1, 0, 0],
  owner: 'PSU-tray',
  inspect: ['pin', 'left', 'right', 'lift'],
  at: [92, -89, 33],
  into: [0, 1, 0],
}
const base = baseChassis()
const chassis: MountedChassis = {
  ...base,
  mounts: { ...base.mounts, psu: seat },
  groups: { ...base.groups, open: ['Left'], back: ['right'] },
}
const position: PsuPosition = { id: 'base', label: 'Base', offset: [0, 0, 0] }

test('view floor and roof hardware from the supply side without removable covers', () => {
  const [x, y, z] = required(traySightline(seat))
  assert.ok(x < 0 && y > 0 && z > 0)
  assert.ok(required(traySightline(seat, { ...position, into: [0, -1, 0] }))[1] < 0)
  assert.deepEqual([...bracketOwners(chassis)], ['pin', 'lift', 'psu-tray'])
  assert.deepEqual(seat.inspect, ['pin', 'left', 'right', 'lift'])
})

test('preserve explicit inspection sets and view axes, including a rotated position', () => {
  for (const pos of [
    { ...position, viewAxis: [0, 0, -1] },
    { ...position, into: [1, 0, 0] },
  ] satisfies PsuPosition[]) {
    assert.equal(traySightline(seat, pos), null)
    assert.deepEqual([...bracketOwners(chassis, pos)], seat.inspect)
  }
  assert.equal(traySightline(), null)
})
