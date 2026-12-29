import assert from 'node:assert/strict'
import test from 'node:test'
import { riserHidden, riserIssue, riserOwners } from '@partscope/fit/riser'
import { emptyCaseHidden, finishCaseHardware } from '@partscope/fit/case-fit'

const at = [10, 20, 30]
const tip = [2, 4, 6]
const axes = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
]
const frame = { base: 'edge.tip', unit: 'mm', tip, axes: ['tail', 'awayFromBoard', 'fanSide'] }
const makeRow = (id) => ({ id, product: { _bundle: { version: '1.0.0' } } })

function fixture() {
  const riser = {
    owner: 'socket',
    at,
    along: axes[0],
    up: axes[1],
    gen: 4,
    lanes: 16,
    host: { owner: 'plug', at: [10, -30, 41] },
    folds: ['stock', 'raised'],
    positions: [{ id: 'base', label: 'Fitted', offset: [0, 0, 0], firstSlot: 0 }],
  }
  const chassis = {
    layout: 'riser',
    mounts: { gpu: { at, slots: 2, riser } },
    keepouts: [
      { owner: 'stock', min: [0, -15, 32], max: [20, 0, 33] },
      { owner: 'raised', min: [0, -15, 34], max: [20, 0, 35] },
    ],
  }
  const gpu = {
    edge: { tip },
    cableBounds: { version: 1, frame: { ...frame }, boxes: [{ min: [-5, 22, -3.5], max: [9, 31, 0] }] },
  }
  const c = { riser: { id: 'base', at, axes }, origin: [0, 0, 40] }
  const messages = []
  return {
    v: { chassis, gpu, board: { mount: {} } },
    rows: { board: makeRow('itx'), chassis: makeRow('shell'), gpu: makeRow('dual'), cooler: makeRow('low') },
    fit: { case: c },
    unplaced: new Set(),
    add: (...args) => messages.push(args),
    messages,
  }
}

test('one fixed-end riser, mutually exclusive stock and alternate meshes', () => {
  const {
    v: { chassis: h },
  } = fixture()
  const m = h.mounts.gpu
  assert.equal(riserIssue(m), undefined)
  assert.ok(riserOwners(h).includes('raised'))
  assert.deepEqual([...emptyCaseHidden(h)], ['raised'])
  assert.deepEqual(riserHidden(h, null), ['raised'])
  assert.deepEqual(riserHidden(h, { riser: { fold: 'unknown' } }), ['raised'])
  for (const folds of [['a'], ['a', 'a'], ['socket', 'a'], ['plug', 'a'], ['a', '*'], null, 'a']) {
    assert.ok(riserIssue({ ...m, riser: { ...m.riser, folds } }))
  }
  m.riser.positions[0].moves = [{ ids: ['stock'], translation: [1, 0, 0] }]
  assert.ok(riserIssue(m))
})

test('a rotated card moves one ribbon bend, and removing or rejecting it restores the stock path', () => {
  const ctx = fixture(),
    h = ctx.v.chassis,
    c = ctx.fit.case
  const stock = structuredClone(h)
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'raised')
  assert.deepEqual(riserHidden(h, c), ['stock'])
  ctx.unplaced.add('gpu')
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'stock')
  assert.deepEqual(riserHidden(h, c), ['raised'])
  ctx.unplaced.clear()
  c.rearLocks = { gpu: { at: [40, 20, 30] } }
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'stock')
  delete c.rearLocks
  ctx.v.gpu.cableBounds.frame.tip = [2, 4, 7]
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'stock')
  delete ctx.v.gpu
  ctx.v.board.mount.outliers = [{ min: [2, -9, -9], max: [9, -1, -6] }]
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'raised')
  assert.deepEqual(h, stock)
})

test('a measured contact follows the exact installed combination and leaves other releases alone', () => {
  const ctx = fixture(),
    h = ctx.v.chassis
  const sample = {
    key: 'gpu',
    id: 'dual',
    refVersion: '1.0.0',
    label: 'Observed',
    text: 'Check clearance',
    riserMount: 'base',
  }
  h.observedContacts = [{ ...sample, when: { board: 'itx@1.0.0', cooler: 'low@1.0.0' } }]
  finishCaseHardware(ctx)
  assert.deepEqual(ctx.messages[0][1], ['chassis', 'gpu', 'board', 'cooler'])
  assert.equal(ctx.messages[0][6], 'observedContact')
  ctx.unplaced.add('cooler')
  finishCaseHardware(ctx)
  ctx.unplaced.clear()
  ctx.rows.cooler.product._bundle.version = '1.0.1'
  finishCaseHardware(ctx)
  assert.equal(ctx.messages.length, 1)
  h.observedContacts = [sample]
  finishCaseHardware(ctx)
  assert.equal(ctx.messages.length, 2)
  ctx.fit.case.riser.id = 'other'
  finishCaseHardware(ctx)
  assert.equal(ctx.messages.length, 2)
})
