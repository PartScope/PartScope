import assert from 'node:assert/strict'
import test from 'node:test'

const load = (file: string) => import('@partscope/fit/' + file)
const {
  gpuList,
  reviseGpu,
  packGpus,
  exportGpus,
  slotCovers,
  expansionHidden,
  expansionLayout,
  reconcileExpansion,
  gpuConflict,
  cardConflict,
  slotWarning,
  cardEdgeAt,
  cardTipAt,
} = await load('expansion')
const { encode, decode } = await load('selection')

test('extra graphics cards retain stable keys, duplicates by model and pinned slots across a compact link', () => {
  const base = { board: 'b', gpu: 'g', gpuSlot: 'B' }
  const one = reviseGpu(base, null, { id: 'g', slot: 'A' })
  const two = reviseGpu(one, null, { id: 'g', slot: 'C' })
  assert.deepEqual(gpuList(two), [
    { key: 'g1', id: 'g', slot: 'A' },
    { key: 'g2', id: 'g', slot: 'C' },
  ])
  assert.deepEqual(gpuList(packGpus({ ...two })), gpuList(two))
  assert.deepEqual(decode(encode(two).slice('#build/list/'.length)), two)
  assert.deepEqual(reviseGpu(two, 'g1', null).gpus, [{ key: 'g2', id: 'g', slot: 'C' }])
  assert.equal(reviseGpu(one, 'g1', null).gpus, undefined)
  assert.deepEqual(
    gpuList({
      gpus: [
        ['g1', 'g', 'B'],
        ['g1', 'g', 'C'],
        ['c1', 'x'],
        ['g2', 'x', '../bad'],
      ],
    }),
    [
      { key: 'g1', id: 'g', slot: 'B' },
      { key: 'g2', id: 'x' },
    ],
  )
  assert.equal(gpuList({ gpus: Array(19).fill({ id: 'g' }) }).length, 15)
})

test('the connector width controls insertion even for cards with fewer wired lanes', () => {
  const state = { firstPosition: 1, capacity: 7, occupied: [], boardKey: 'b@1' }
  const closed = { id: 'B', mechanical: 8, lanes: 4, position: 3, uses: ['gpu'] }
  const open = { ...closed, open: true, maxEdge: 16, maxLength: 84.3, fixedBlockers: ['solid'] }
  const gpu = { mechanical: 16, lanes: 4, edge: { tip: [30, -42, -7] }, size: [240, 110, 34] }
  assert.match(gpuConflict(closed, gpu, state), /×8/)
  assert.match(cardConflict(closed, gpu, state), /×8/)
  assert.equal(gpuConflict(open, gpu, state), undefined)
  assert.equal(cardConflict(open, gpu, state), undefined)
  assert.equal(slotWarning(open, gpu, state), '')
  assert.match(slotWarning({ ...closed, open: true }, gpu, state), /净空/)
  assert.match(slotWarning({ ...closed, open: true, maxEdge: 16 }, gpu, state), /净空/)
  for (const limit of [{ maxLength: 84.29 }, { maxEdge: 8 }]) {
    assert.match(gpuConflict({ ...open, ...limit }, gpu, state), /solid/)
    assert.match(cardConflict({ ...open, ...limit }, gpu, state), /solid/)
  }
  assert.equal(
    gpuConflict({ ...open, maxLength: 42, maxEdge: 8 }, { ...gpu, mechanical: 8 }, state),
    undefined,
  )
  assert.deepEqual(cardTipAt(gpu, 8), [13.5, -42, -7])
  const carrier = {
    edge: {
      at: [87.11, 0, 0],
      referenceWidth: 16,
      slotDatum: { offsetFromFirstPin: { 4: 16.5, 8: 25, 16: 41.5 } },
    },
  }
  assert.deepEqual(cardEdgeAt(carrier, 1), [55.11, 0, 0])
  assert.deepEqual(cardEdgeAt({ edge: { at: gpu.edge.tip } }, 4), [5, -42, -7])
  assert.equal(cardTipAt({ edge: { at: gpu.edge.tip } }, 4), undefined)
  assert.deepEqual(cardEdgeAt({ edge: { at: gpu.edge.tip, atBySlot: { 8: [0, 1, 2] } } }, 8), [0, 1, 2])
})

test('only removable parts of mounted sockets leave the collision test', () => {
  const b = {
    id: 'B',
    position: 3,
    mechanical: 16,
    removableParts: ['cap', 'solid'],
    fixedBlockers: ['solid'],
    seat: { at: [80, 203, 4], engagement: { range: [3, 5] } },
  }
  const a = { id: 'A', primary: true, coverParts: ['cover'] }
  const plan = { gpu: [{ slot: 'gpu', location: 'B' }] }
  assert.deepEqual(slotCovers([a, b], plan), ['cap'])
  assert.deepEqual(slotCovers([a, b], { ...plan, hostSocket: a }), ['cover', 'cap'])
  const state = { capacity: 7, occupied: [], boardKey: 'b@1' }
  const trial = { windows: [], obstacles: ['cap'] }
  const card = { mechanical: 16, boardChecks: { 'b@1': { B: trial } } }
  assert.equal(cardConflict(b, card, state), undefined)
  trial.obstacles.push('solid')
  assert.match(cardConflict(b, card, state), /solid/)
  assert.doesNotMatch(cardConflict(b, card, state), /cap/)
  assert.deepEqual(trial.obstacles, ['cap', 'solid'])
})

function build(main: string, second: string, used: string[] = []) {
  const gpu = { mechanical: 16, gen: 5, lanes: 16, size: [180, 90, 34], slots: 2, edge: { tip: [0, -30, 2] } }
  const row = { role: 'gpu', id: 'g', name: 'Graphics', info: gpu }
  const board = {
    peg: 'A',
    gen: 5,
    expansionSlots: [
      { id: 'A', position: 1, mechanical: 16, lanes: 16, primary: true, gen: 5 },
      {
        id: 'B',
        position: 4,
        mechanical: 16,
        lanes: 8,
        gen: 4,
        sharesPrimary: 8,
        limitedByM2: 'M2.1',
        sharedLanes: 4,
        disabledByM2: 'M2.2',
      },
      { id: 'C', position: 5, mechanical: 16, lanes: 4, gen: 3 },
    ],
    rules: {
      frame: { seats: { A: { at: [87, 162, 4] }, B: { at: [87, 223, 4] }, C: { at: [87, 243, 4] } } },
    },
  }
  const config = { gpu: 'g', gpuSlot: main, gpus: [{ key: 'g1', id: 'g', slot: second }] }
  const index = { lookup: new Map([['g', row]]) }
  const unplaced = new Set<string>()
  const issues: unknown[][] = []
  const add = (...items: unknown[]) => issues.push(items)
  const expansion = expansionLayout({ index, config, v: { gpu, board }, rows: { gpu: row }, unplaced, add })
  const fit = { expansion, pegWidth: 16 }
  reconcileExpansion(fit, new Set(used), add)
  return { fit, expansion, unplaced }
}

test('GPU bandwidth follows the selected socket and independent M.2 conflicts in either card order', () => {
  const a = build('A', 'B', ['M2.1'])
  assert.equal(a.fit.pegWidth, 8)
  assert.equal(a.expansion.gpus[0].lanes, 4)
  assert.match(a.expansion.gpus[0].link, /Gen 4 ×4.*M2.1/)
  assert.equal(a.expansion.gpus[0].assetKey, 'gpu@g1')
  assert.equal(exportGpus(a.fit)[0].slot, 'B')
  const b = build('B', 'A', ['M2.1'])
  assert.equal(b.fit.pegWidth, 4)
  assert.equal(b.expansion.gpus[0].lanes, 8)
  assert.equal(b.expansion.gpus[0].gen, 5)
  const disabled = build('B', 'A', ['M2.2'])
  assert.equal(disabled.fit.pegWidth, null)
  assert.match(disabled.expansion.gpu.link, /未接通/)
  assert.equal(disabled.expansion.gpus[0].lanes, 16)
  const second = build('A', 'B', ['M2.2'])
  assert.equal(second.fit.pegWidth, 16)
  assert.match(second.expansion.gpus[0].link, /未接通/)
})

test('a pinned card is never silently redirected across a duplicate slot, thickness conflict or missing socket', () => {
  for (const target of ['B', 'C', 'missing', 'pending']) {
    const { expansion, unplaced } = build('B', target)
    assert.ok(unplaced.has('gpu@g1'))
    assert.equal(expansion.gpus[0].place, false)
    assert.ok(expansion.gpus[0].reason)
    assert.equal(expansion.gpus[0].socket, undefined)
    assert.equal(expansion.gpu.socket.id, 'B')
    assert.equal(expansion.occupied.length, 2)
  }
})

test('front riser, rear direct card and absent assets use independent covers and seated screws', () => {
  const chassis = {
    mounts: {
      gpu: {
        covers: [['remote-1'], ['remote-2']],
        riser: { direct: { covers: [['one'], ['two', 'screw'], ['three']] } },
      },
    },
  }
  const plan = {
    gpu: [
      { slot: 'gpu', assetKey: 'gpu', bank: 'direct', first: 1, span: 1 },
      { slot: 'g1', assetKey: 'gpu@g1', bank: 'riser', first: 0, span: 2 },
    ],
  }
  const c = { rearLocks: { gpu: { locks: [{ seated: true, screws: ['screw'] }] } } }
  assert.deepEqual(expansionHidden(chassis, c, plan, { gpu: {} }), ['two'])
  assert.deepEqual(expansionHidden(chassis, c, plan, { 'gpu@g1': {} }), ['remote-1', 'remote-2'])
  assert.deepEqual(expansionHidden(chassis, c, plan, { gpu: {}, 'gpu@g1': {} }), [
    'two',
    'remote-1',
    'remote-2',
  ])
})

test('only an overhanging edge displaces the M.2 shield, and a populated SSD blocks that overhang', () => {
  const expansionSlot = {
    id: 'B',
    position: 7,
    mechanical: 4,
    lanes: 4,
    open: true,
    maxEdge: 8,
    maxLength: 52.455,
    removableParts: ['COVER5', 'M2_PAD5'],
    fixedBlockers: ['M2_CLIP5'],
    removeAboveEdge: 4,
    clearanceRequiresEmpty: ['M2_5'],
    limitedByM2: 'M2_4',
    sharedLanes: 2,
  }
  const board = {
    expansionSlots: [expansionSlot],
    rules: { frame: { seats: { B: { at: [63, 284, 4], engagement: { range: [3, 5] } } } } },
  }
  const simulate = (mechanical: number, used: string[]) => {
    const info = { mechanical, lanes: mechanical, slots: 1, edge: { atBySlot: { 4: [0, 0, 0] } } }
    const row = { role: 'aic', info, id: 'card', name: 'Card' }
    const index = { lookup: new Map([[row.id, row]]) }
    const config = { cards: [{ key: 'c1', id: 'card', slot: 'B' }] }
    const notices: unknown[][] = []
    const add = (...args: unknown[]) => notices.push(args)
    const expansion = expansionLayout({ index, config, v: { board }, rows: {}, add })
    reconcileExpansion({ expansion }, new Set(used), add)
    const c = expansion.cards[0]
    const covers = slotCovers(expansion.slots, { aic: c.place ? [{ location: c.socket.id, info }] : [] })
    return { c, covers, notices }
  }
  const native = simulate(4, ['M2_5'])
  assert.ok(native.c.place)
  assert.deepEqual(native.covers, [])
  const over = simulate(8, ['M2_4'])
  assert.ok(over.c.place)
  assert.match(over.c.link, /×2/)
  assert.deepEqual(over.covers, ['COVER5', 'M2_PAD5'])
  const clash = simulate(8, ['M2_5'])
  assert.equal(clash.c.place, false)
  assert.match(clash.c.reason, /M2_5/)
  assert.deepEqual(clash.covers, [])
  assert.ok(!clash.notices.some((issue) => issue[2] === '拆下 PCIe 插槽饰板'))
  assert.match(simulate(16, []).c.reason, /M2_CLIP5/)
  const state = { occupied: [], boardKey: 'board@1' }
  const trial = { windows: [], obstacles: ['COVER5'] }
  const spec = { mechanical: 4, boardChecks: { 'board@1': { B: trial } } }
  const seat = { ...expansionSlot, seat: board.rules.frame.seats.B }
  assert.match(cardConflict(seat, spec, state), /COVER5/)
  assert.equal(cardConflict(seat, { ...spec, mechanical: 8 }, state), undefined)
})
