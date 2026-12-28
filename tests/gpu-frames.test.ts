import test from 'node:test'
import assert from 'node:assert/strict'
const fit = (name: string) => import('@partscope/fit/' + name)
const { storageHidden } = await fit('storage')
const { evaluate, replace } = await fit('selection')
const { plan, caseMatrices } = await fit('placement')
const { checkStockGpu } = await fit('case-fit')
const { caseGauges } = await import('@partscope/renderer/assembly/' + 'gauge')

function rig(mode = 'direct', edit: Record<string, unknown> = {}) {
  const board = {
    w: 244,
    h: 244,
    shape: 'microATX',
    peg: 'P',
    gen: 5,
    expansionSlots: [
      { id: 'P', primary: true, mechanical: 16, lanes: 16, position: 1, coverParts: ['shield-P'] },
      { id: 'Q', mechanical: 8, open: true, maxEdge: 16, lanes: 4, position: 3, coverParts: ['shield-Q'] },
    ],
    rules: {
      frame: {
        seats: {
          P: { at: [87, 162, 4] },
          Q: { at: [70.5, 202.64, 4] },
        },
      },
    },
  }
  const low = {
    slots: 2,
    lanes: 8,
    gen: 4,
    size: [170, 68, 38],
    edge: { tip: [2, -44, -15] },
    bodyBounds: { min: [-85, -44, -18], max: [85, 24, 20] },
    rearPlates: { full: { profile: 'full' }, low: { profile: 'low' } },
    modules: {
      default: 'full',
      options: [
        { id: 'full', label: 'Full', ids: ['full'] },
        { id: 'low', label: 'Low', ids: ['low'] },
      ],
    },
  }
  const gpu = {
    slots: 2,
    gen: 5,
    size: [180, 110, 40],
    edge: { tip: [-20, -70, -5] },
    bodyBounds: { min: [-107, -70, -8], max: [73, 40, 32] },
  }
  const covers = [['one'], ['two'], ['three'], ['four']]
  const direct = { slots: 4, lowProfile: true, covers: [['lp1'], ['lp2'], ['lp3'], ['lp4']] }
  const remote = {
    owner: 'seat',
    at: [97, 100, -16],
    along: [1, 0, 0],
    up: [0, -1, 0],
    gen: 5,
    lanes: 16,
    host: { owner: 'ribbon', at: [97, -52, 10] },
    direct,
    positions: [{ id: 'home', label: 'Home', firstSlot: 0, offset: [0, 0, 0] }],
  }
  const back = {
    at: [97, 100, -6],
    along: [1, 0, 0],
    up: [0, -1, 0],
    frontSlots: 4,
    frontCovers: direct.covers,
    frontLowProfile: true,
    frontMaxLength: 200,
  }
  if (mode === 'bkb') {
    Object.assign(board, { pegMount: { kind: 'rear-direct', along: back.along, up: back.up } })
    board.rules.frame.seats.P.at = [87, 10, -12]
  }
  const chassis = {
    center: [120, 0, 0],
    size: [360, 300, 250],
    layout: mode,
    formats: ['microATX'],
    maxGpu: 247,
    gpuH: 132,
    gpuD: 81.28,
    maxAir: 120,
    power: ['SFX'],
    maxPsu: 140,
    fanSizes: [60],
    groups: { sideBracket: [] },
    sideInnerZ: { negative: -110, positive: 128 },
    mounts: {
      board: { at: [10, 110, 6], holes: [[10, 110, 4.4]] },
      gpu: {
        at: [10, -49, 10],
        slots: 4,
        covers,
        ...(mode === 'riser' ? { riser: remote } : mode === 'bkb' ? { rearDirect: back } : {}),
      },
      psu: { at: [20, 50, -25], into: [1, 0, 0], across: [0, 0, 1] },
      fans: [],
    },
  }
  const items = [
    { id: 'board', role: 'board', info: board },
    { id: 'chassis', role: 'chassis', info: chassis },
    { id: 'full', role: 'gpu', info: gpu },
    { id: 'half', role: 'gpu', info: low },
  ].map((q) => ({ ...q, name: q.id, product: { _bundle: { version: '1.0.0' } } }))
  const index = {
    lookup: new Map(items.map((q) => [q.id, q])),
    groups: Object.fromEntries(items.map((q) => [q.role, items.filter((r) => r.role === q.role)])),
  }
  const assets = {
    board: {
      data: {
        dimensions: { width: 244, height: 244 },
        components: [
          { id: 'PCB', center: [122, 122, -0.8], size: [244, 244, 1.6] },
          { id: 'P', center: [105, 160, 6], size: [93, 8, 12] },
        ],
      },
      profile: { targets: { peg: 'P' } },
    },
    gpu: {},
    'gpu@g1': {},
    chassis: {},
  }
  const config = {
    board: 'board',
    chassis: 'chassis',
    gpu: 'half',
    gpuSlot: 'Q',
    gpus: [{ key: 'g1', id: 'full', slot: 'P' }],
    ...edit,
  }
  function solve(choice = config) {
    const result = evaluate(index, choice)
    return { ...result, ...plan(result, assets, choice) }
  }
  return { solve, index, config, chassis, gpu, low, board }
}

test('GPU slots follow the selected edge reference and retain their pose on promotion', () => {
  const t = rig()
  const state = t.solve()
  const [main, extra] = state.plan.gpu
  assert.equal(main.assetKey, 'gpu')
  assert.equal(extra.assetKey, 'gpu@g1')
  assert.deepEqual(main.datum.toArray(), [-14.5, -44, -15])
  assert.deepEqual(extra.datum.toArray(), [-20, -70, -5])
  assert.ok(Math.abs(main.center.y + 92.64) < 1e-6)
  assert.ok(Math.abs(extra.center.y + 52) < 1e-6)
  assert.ok(
    state.fit.case.gpu.min.every((x: number, i: number) => Math.abs(x - [10, -127.64, 10][i]!) < 1e-6),
  )
  assert.equal(state.fit.expansion.gpu.lanes, 4)
  assert.deepEqual(new Set(state.expansionParts), new Set(['one', 'two', 'three', 'four']))
  const next = t.solve(replace(t.config, 'gpu', undefined, t.index))
  assert.deepEqual(next.plan.gpu[0].center, extra.center)
  assert.deepEqual(next.expansionParts, ['one', 'two'])
  assert.ok(!next.hidden.has('shield-Q'))
})

for (const mode of ['riser', 'bkb']) {
  test(mode + ' bank stays independent from the low-profile direct card', () => {
    const t = rig(mode)
    const x = t.solve()
    assert.equal(x.plan.gpu?.length, 2, JSON.stringify(x.issues))
    assert.equal(x.plan.gpu[0].bracket, 'low')
    assert.equal(x.plan.gpu[0].bank, 'direct')
    assert.equal(x.plan.gpu[1].bank, mode === 'bkb' ? 'rear' : 'riser')
    assert.deepEqual(x.plan.gpu[1].center.toArray(), [97, 100, mode === 'bkb' ? -6 : -16])
    assert.deepEqual(new Set(x.expansionParts), new Set(['lp3', 'lp4', 'one', 'two']))
    assert.ok(x.hidden.has('shield-Q') && x.hidden.has('shield-P'))
    assert.equal(caseGauges(x).gpu.dims[0]?.span, undefined)
    const reversed = t.solve({
      ...t.config,
      gpu: 'full',
      gpuSlot: 'P',
      gpus: [{ key: 'g1', id: 'half', slot: 'Q' }],
    })
    assert.deepEqual(x.plan.gpu[0].center, reversed.plan.gpu[1].center)
    assert.deepEqual(x.plan.gpu[1].center, reversed.plan.gpu[0].center)
    assert.equal(reversed.plan.gpu[1].bracket, 'low')
    assert.equal(caseGauges(reversed).gpu.dims[0].span.length, 2)
    const one = t.solve({ ...t.config, gpus: [] })
    assert.deepEqual(one.expansionParts, ['lp3', 'lp4'])
    assert.equal(one.hidden.has('shield-P'), mode === 'riser')
  })
}
test('a rejected secondary card leaves the other card and its own rear screws alone', () => {
  const t = rig()
  const x = t.solve()
  const c = x.fit.case
  c.loop = { solids: [c.gpus[1].gpu] }
  c.rearLocks = { g1: { locks: [{ seated: true, screws: ['s2'], move: [0, 0, 2] }] } }
  checkStockGpu({ ...x, add: () => {} }, () => [])
  assert.equal(x.unplaced.has('gpu@g1'), true)
  assert.equal(x.unplaced.has('gpu'), false)
  assert.equal(caseMatrices(c, x.unplaced).has('s2'), false)
})

test('a removable cage follows the card that needs it and returns after removal', () => {
  const t = rig()
  Object.assign(t.chassis.mounts.gpu, {
    obstructions: [{ id: 'cage', label: 'Cage', owners: ['cage', 'cage-screw'], length: 175 }],
  })
  const x = t.solve()
  assert.deepEqual([...storageHidden(x.fit)], ['cage', 'cage-screw'])
  assert.equal(x.fit.case.gpuClearance.removed.length, 0)
  assert.equal(x.fit.case.gpus[1].gpuClearance.removed.length, 1)
  assert.deepEqual([...storageHidden(t.solve({ ...t.config, gpus: [] }).fit)], [])
  t.gpu.size[1] = 175
  const rejected = t.solve()
  assert.equal(rejected.unplaced.has('gpu@g1'), true)
  assert.deepEqual([...storageHidden(rejected.fit)], [])
})
