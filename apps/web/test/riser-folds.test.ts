import { chassis as baseChassis, product, caseFit, fitState } from './fixtures/hardware.ts'
import type {
  MountedChassis,
  RiserSpec,
  RiserFit,
  GpuInfo,
  BoardInfo,
  CoolerInfo,
  CaseFit,
  Triple,
  ReportIssue,
} from '@partscope/fit/types'
import assert from 'node:assert/strict'
import test from 'node:test'
import { riserHidden, riserIssue, riserOwners } from '@partscope/fit/riser'
import { emptyCaseHidden, finishCaseHardware } from '@partscope/fit/case-fit'

const at: [number, number, number] = [10, 20, 30]
const tip: [number, number, number] = [2, 4, 6]
const axes: [Triple, Triple, Triple] = [
  [1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
]
const frame = { base: 'edge.tip', unit: 'mm', tip, axes: ['tail', 'awayFromBoard', 'fanSide'] }
const makeRow = (id: string, type: number) => ({ id, name: id, brand: 'Test', product: product(type, id) })

function fixture() {
  const riser: RiserSpec = {
    face: 'pegTip',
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
  const base = baseChassis()
  const chassis: MountedChassis = {
    ...base,
    layout: 'riser',
    mounts: { ...base.mounts, gpu: { at, slots: 2, riser } },
    keepouts: [
      { owner: 'stock', label: 'stock', min: [0, -15, 32], max: [20, 0, 33] },
      { owner: 'raised', label: 'raised', min: [0, -15, 34], max: [20, 0, 35] },
    ],
  }
  const gpu = {
    size: [180, 120, 40],
    edge: { tip },
    cableBounds: {
      version: 1,
      frame: { ...frame },
      boxes: [{ id: 'body', owner: 'body', min: [-5, 22, -3.5], max: [9, 31, 0] }],
    },
  } satisfies GpuInfo
  const c: CaseFit & { riser: RiserFit } = {
    ...caseFit(),
    origin: [0, 0, 40],
    riser: {
      id: 'base',
      at,
      axes,
      corner: at,
      owner: riser.owner,
      face: riser.face,
      host: riser.host,
      gen: riser.gen,
      lanes: riser.lanes,
      capacity: 2,
      firstSlot: 0,
    },
  }
  const board: BoardInfo & Required<Pick<BoardInfo, 'mount'>> = {
    socket: 'AM5',
    w: 170,
    h: 170,
    mount: { cpu: { min: [60, -95, 1], max: [100, -55, 4] }, outliers: [] },
  }
  const cooler: CoolerInfo = { size: [80, 80, 45], sockets: ['AM5'] }
  const messages: Parameters<ReportIssue>[] = []
  return {
    v: { chassis, gpu, board },
    rows: {
      board: { ...makeRow('itx', 0), role: 'board' as const, info: board },
      chassis: { ...makeRow('shell', 7), role: 'chassis' as const, info: chassis },
      gpu: { ...makeRow('dual', 4), role: 'gpu' as const, info: gpu },
      cooler: { ...makeRow('low', 8), role: 'cooler' as const, info: cooler },
    },
    fit: { ...fitState(), case: c },
    unplaced: new Set<string>(),
    add: (...args: Parameters<ReportIssue>) => messages.push(args),
    messages,
  }
}

test('one fixed-end riser, mutually exclusive stock and alternate meshes', () => {
  const {
    v: { chassis: h },
    fit: { case: installed },
  } = fixture()
  const m = h.mounts.gpu
  assert.ok(m.riser)
  assert.equal(riserIssue(m), undefined)
  assert.ok(riserOwners(h).includes('raised'))
  assert.deepEqual([...emptyCaseHidden(h)], ['raised'])
  assert.deepEqual(riserHidden(h, undefined), ['raised'])
  assert.deepEqual(riserHidden(h, { ...installed, riser: { ...installed.riser, fold: 'unknown' } }), [
    'raised',
  ])
  for (const folds of [['a'], ['a', 'a'], ['socket', 'a'], ['plug', 'a'], ['a', '*'], null, 'a']) {
    assert.ok(riserIssue({ ...m, riser: Object.assign({ ...m.riser }, { folds }) }))
  }
  assert.ok(m.riser.positions[0] != null)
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
  c.rearLocks = {
    gpu: {
      at: [40, 20, 30],
      first: 0,
      locks: [],
      seated: true,
      lift: 0,
      depth: 0,
      target: 0,
      proven: true,
      limited: false,
      obstacles: [],
    },
  }
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'stock')
  delete c.rearLocks
  ctx.v.gpu.cableBounds.frame.tip = [2, 4, 7]
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'stock')
  Reflect.deleteProperty(ctx.v, 'gpu')
  ctx.v.board.mount.outliers = [{ id: 'connector', min: [2, -9, -9], max: [9, -1, -6] }]
  finishCaseHardware(ctx)
  assert.equal(c.riser.fold, 'raised')
  assert.deepEqual(h, stock)
})

test('a measured contact follows the exact installed combination and leaves other releases alone', () => {
  const ctx = fixture(),
    h = ctx.v.chassis
  const sample: NonNullable<MountedChassis['observedContacts']>[number] = {
    key: 'gpu',
    id: 'dual',
    refVersion: '1.0.0',
    label: 'Observed',
    text: 'Check clearance',
    riserMount: 'base',
  }
  h.observedContacts = [{ ...sample, when: { board: 'itx@1.0.0', cooler: 'low@1.0.0' } }]
  finishCaseHardware(ctx)
  assert.ok(ctx.messages[0])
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
