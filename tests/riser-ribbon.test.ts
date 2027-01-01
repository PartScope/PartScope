import { boardInfo, caseFit, caseMounts, riserFit, sampleCase, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'

const { chooseRiserRibbon, riserIssue, riserHidden, riserOwners } = await import('@partscope/fit/riser')

function sample() {
  const gpu = {
    at: xyz(0, 0, 0),
    slots: 1,
    covers: [[]],
    riser: {
      face: 'pegTip' as const,
      owner: 'socket',
      at: xyz(0, 0, 0),
      gen: 4,
      lanes: 16,
      along: xyz(1, 0, 0),
      up: xyz(0, 0, 1),
      direct: { firstPosition: 1, slots: 3, covers: [['one'], ['two'], ['three']], lowProfile: true },
      host: {
        owner: 'plug',
        at: xyz(0, 0, 0),
        follow: { ids: ['plug', 'stem'], axis: xyz(0, 1, 0), min: -21, max: 0 },
        covers: [
          { offset: 0, ids: ['one'] },
          { offset: -20.32, ids: ['two'] },
        ],
      },
      positions: ['near', 'far'].map((id) => ({ id, label: id, firstSlot: 0, offset: xyz(0, 0, 0) })),
      ribbon: {
        length: 300,
        stock: ['stem', 'belt'],
        paths: [{ owner: 'bend', mount: 'far', offset: -20.32, window: 3, bend: 9, front: 140, rear: 160 }],
      },
    },
  }
  const chassis = {
    ...sampleCase(),
    layout: 'riser' as const,
    mounts: { ...caseMounts(), gpu },
    keepouts: [
      { owner: 'stem', label: 'stem', min: xyz(0, -25, 9), max: xyz(3, -16, 11) },
      { owner: 'belt', label: 'belt', min: xyz(0, -54, 9), max: xyz(4, -46, 11) },
      { owner: 'bend', label: 'bend', min: xyz(0, -60, 30), max: xyz(4, -31, 31) },
    ],
  }
  const board = {
    ...boardInfo(),
    peg: 'P',
    rules: { frame: { seats: { P: { axis: xyz(1, 0, 0), at: xyz(0, 20.32, 0) } } } },
  }
  const card = {
    info: {
      drives: [],
      edge: {},
      keepouts: [{ id: 'pcb', kind: 'pcb', label: 'Board', min: xyz(0, 0, -1), max: xyz(3, 28, 1) }],
    },
    seat: { axis: xyz(1, 0, 0), at: xyz(0, 40, 0) },
    lift: 0,
    tip: xyz(0, 0, 0),
    window: 3,
  }
  const decide = (mount = 'far', cards = [card]) =>
    chooseRiserRibbon(
      chassis,
      board,
      [0, 0, 0],
      { id: mount, label: mount, offset: [0, 0, 0], firstSlot: 0 },
      cards,
    )
  return { gpu, chassis, card, decide, board }
}

test('a moving host segment and a card use the same datum, and changing the mount preserves the selected opening', () => {
  const { gpu, chassis, card, decide, board } = sample()
  assert.equal(riserIssue(gpu), undefined)
  assert.match(required(decide('near')?.reason), /far/)
  assert.equal(required(decide()?.route).owner, 'bend')
  assert.equal(required(decide()?.route).tight, false)
  card.lift = 1.5
  assert.equal(required(decide()?.route).tight, true)
  card.lift = 3
  assert.ok(required(decide()).reason)
  card.lift = 0
  assert.ok(required(decide('far', [card, { ...card, lift: 4 }])).reason)
  board.rules.frame.seats.P.at = [0, 0, 0]
  assert.equal(decide(), undefined)
  assert.ok(riserOwners(chassis).includes('bend'))
  const seat = riserFit({ owner: 'plug', at: [0, -20.32, 0] })
  assert.deepEqual(new Set(riserHidden(chassis, caseFit({ riser: seat }))), new Set(['two', 'bend']))
  assert.deepEqual(
    new Set(riserHidden(chassis, caseFit({ riser: { ...seat, ribbon: 'bend' } }))),
    new Set(['two', 'stem', 'belt']),
  )
})

test('an overlong bend or an unknown opening cannot authorize an alternate ribbon', () => {
  const { gpu } = sample()
  const path = required(gpu.riser.ribbon.paths[0])
  path.front++
  assert.ok(riserIssue(gpu))
  path.front--
  path.window = 4
  assert.ok(riserIssue(gpu))
  path.window = 3
  path.owner = 'plug'
  assert.ok(riserIssue(gpu))
})
