import assert from 'node:assert/strict'
import test from 'node:test'
import { bracketOwners, traySightline } from '@partscope/renderer/assembly/bracket-view'

const seat = {
  owner: 'PSU-tray',
  inspect: ['pin', 'left', 'right', 'lift'],
  at: [92, -89, 33],
  into: [0, 1, 0],
}
const chassis = { mounts: { psu: seat }, groups: { open: ['Left'], back: ['right'] } }

test('view floor and roof hardware from the supply side without removable covers', () => {
  const [x, y, z] = traySightline(seat)
  assert.ok(x < 0 && y > 0 && z > 0)
  assert.ok(traySightline(seat, { into: [0, -1, 0] })[1] < 0)
  assert.deepEqual([...bracketOwners(chassis)], ['pin', 'lift', 'psu-tray'])
  assert.deepEqual(seat.inspect, ['pin', 'left', 'right', 'lift'])
})

test('preserve explicit inspection sets and view axes, including a rotated position', () => {
  for (const pos of [{ viewAxis: [0, 0, -1] }, { into: [1, 0, 0] }]) {
    assert.equal(traySightline(seat, pos), null)
    assert.deepEqual([...bracketOwners(chassis, pos)], seat.inspect)
  }
  assert.equal(traySightline(), null)
})
