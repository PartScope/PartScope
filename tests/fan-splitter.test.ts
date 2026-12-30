import assert from 'node:assert/strict'
import test from 'node:test'

const modulePath = '../packages/fit/src/fan-splitter.js'
const { splitterSeat, splitterReservations } = await import(modulePath)
const group = { id: 'NA-SC1', outputs: 3, header: 'CPU_FAN', tach: 'cooler/rad-1' }
const outlets = [
  [-240, 237, -43],
  [-120, 237, -43],
  [0, 237, -43],
]
const board = [-73.58, 178.58, -74.936]
const space = () => ({
  bounds: { min: [-275, -255, -110.5], max: [275, 265, 116] },
  tray: { channel: { at: [-260, 25, -97.61] }, plane: -77.2, anchors: [] },
  obstacles: [],
})

test('a loose splitter clears the installed front I/O loom and leaves the cable its own exit', () => {
  const original = splitterSeat(space(), group, outlets, board, [])
  // Reduced fixture from a rear cable run. The candidate must move even
  // before the corresponding audio and USB leads have board headers.
  const leads = [
    { type: 'audio', radius: 1.42, at: original.core, axis: [0, -1, 0] },
    {
      type: 'usb3',
      radius: 2.23,
      at: [-55, 187, -99.68],
      axis: [0, -1, 0],
      fixed: [
        [-55, 245, -99.68],
        [-55, 187, -99.68],
      ],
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
      box.min.some((n: number, i: number) => n >= moved.volume.max[i] || box.max[i] <= moved.volume.min[i]),
    )
  }
})

test('turning a three-fan radiator around keeps each outer lead on its side and preserves tach', () => {
  const a = splitterSeat(space(), group, outlets, board, [])
  const b = splitterSeat(space(), group, [...outlets].reverse(), board, [])
  assert.deepEqual(b.core, a.core)
  assert.deepEqual(b.ends, [...a.ends].reverse())
  assert.deepEqual(b.from, a.from)
  assert.deepEqual(b.fromAxis, a.fromAxis)
  assert.equal(a.up[2], -b.up[2])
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
