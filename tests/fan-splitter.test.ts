import { xyz } from './fit-fixtures.ts'
import type { Triple } from '@partscope/fit/types'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { splitterSeat, splitterReservations } = await import('../packages/fit/src/fan-splitter.ts')
const group = {
  id: 'NA-SC1',
  label: 'Splitter',
  amps: null,
  outputs: 3,
  header: 'CPU_FAN',
  tach: 'cooler/rad-1',
}
const outlets: Triple[] = [
  [-240, 237, -43],
  [-120, 237, -43],
  [0, 237, -43],
]
const board: Triple = [-73.58, 178.58, -74.936]
const space = () => ({
  bounds: { min: xyz(-275, -255, -110.5), max: xyz(275, 265, 116) },
  tray: {
    channels: [],
    windows: [],
    passages: [],
    channel: { depth: 20, size: xyz(30, 30, 20), at: xyz(-260, 25, -97.61) },
    plane: -77.2,
    anchors: [],
  },
  obstacles: [],
})

test('a loose splitter clears the installed front I/O loom and leaves the cable its own exit', () => {
  const original = required(splitterSeat(space(), group, outlets, board, []))
  // Reduced fixture from a rear cable run. The candidate must move even
  // before the corresponding audio and USB leads have board headers.
  const leads = [
    { type: 'audio', radius: 1.42, at: original.core, axis: xyz(0, -1, 0) },
    {
      type: 'usb3',
      radius: 2.23,
      at: xyz(-55, 187, -99.68),
      axis: xyz(0, -1, 0),
      fixed: [xyz(-55, 245, -99.68), xyz(-55, 187, -99.68)],
    },
  ]
  const saved = structuredClone(leads)
  const reserved = splitterReservations(leads)
  const world = space()
  const moved = splitterSeat(world, group, outlets, board, reserved)
  assert.ok(moved)
  assert.notDeepEqual(moved.core, original.core)
  assert.deepEqual(leads, saved)
  assert.deepEqual(world.obstacles, [moved.volume])
  for (const box of splitterReservations(leads)) {
    assert.ok(
      box.min.some(
        (n: number, i: number) =>
          n >= required(moved.volume.max[i]) || required(box.max[i]) <= required(moved.volume.min[i]),
      ),
    )
  }
})

test('turning a three-fan radiator around keeps each outer lead on its side and preserves tach', () => {
  const a = required(splitterSeat(space(), group, outlets, board, []))
  const b = required(splitterSeat(space(), group, [...outlets].reverse(), board, []))
  assert.deepEqual(b.core, a.core)
  assert.deepEqual(b.ends, [...a.ends].reverse())
  assert.deepEqual(b.from, a.from)
  assert.deepEqual(b.fromAxis, a.fromAxis)
  assert.equal(a.up[2], -required(b.up[2]))
  assert.equal(b.tach, group.tach)
  assert.equal(b.header, group.header)
})

test('an invalid or absent front I/O datum never creates a fictitious cable exclusion', () => {
  assert.deepEqual(splitterReservations(undefined), [])
  assert.deepEqual(
    splitterReservations([null, { at: [0, 0, 0], axis: [0, 0, 0] }, { at: [1, 2, 3], axis: [0, NaN, 0] }]),
    [],
  )
})
