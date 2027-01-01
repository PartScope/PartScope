import type { ChassisInfo, BuildConfig, MountChoice, Triple } from '@partscope/fit/types'
import { caseGroups, caseMounts, sampleIndex, sampleProduct, xyz } from './fit-fixtures.ts'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

// Exercise the same public JS entry points as the builder, with no local
// model library or network. The slot mesh is deliberately off centre.
const { evaluate } = await import('@partscope/fit/selection')
const { plan } = await import('@partscope/fit/placement')
const { registeredCase, riserOwners, gpuOutletLimit, cardOverlaps } = await import('@partscope/fit/riser')
const { parkedHardware } = await import('@partscope/fit/case-fit')
const { standardPlate } = await import('@partscope/fit/pcie')

const vector = (actual: number[], expected: number[]) => {
  assert.equal(actual.length, expected.length)
  actual.forEach((n, i) => assert.ok(Math.abs(n - required(expected[i])) < 1e-6, actual + ' vs ' + expected))
}

function trial() {
  const board = {
    socket: 'AM5',
    w: 170,
    h: 170,
    shape: 'Mini-ITX',
    peg: 'PEG',
    gen: 5,
    pegMount: { kind: 'rear-direct', along: xyz(1, 0, 0), up: xyz(0, -1, 0) },
    expansionSlots: [
      { id: 'PEG', primary: true, mechanical: 16, lanes: 16, position: 1, coverParts: ['rear-shield'] },
      { id: 'AUX', mechanical: 4, lanes: 4, position: 1, coverParts: ['front-shield'] },
    ],
    rules: {
      frame: {
        seats: {
          PEG: { axis: xyz(1, 0, 0), at: xyz(87, 10, -12) },
          AUX: { axis: xyz(1, 0, 0), at: xyz(62, 162, 4) },
        },
      },
    },
  }
  const fanSeat = (id: string, y: number) => ({
    id,
    label: id,
    owner: id,
    at: xyz(212, y, -20),
    into: xyz(-1, 0, 0),
    size: 60,
    maxThickness: 32,
    installed: [] as string[],
    installedThickness: 28,
    reducesGpuLength: true,
  })
  const rear = {
    at: xyz(97, 100, -6),
    along: xyz(1, 0, 0),
    up: xyz(0, -1, 0),
    frontSlots: 2,
    frontCovers: [['front-1'], ['front-2']],
    frontLowProfile: true,
    frontMaxLength: 140,
  }
  const mount = {
    at: xyz(8, 100, -3),
    slots: 3,
    covers: [['rear-1', 's1'], ['rear-2', 's2'], ['rear-3']],
    rearDirect: rear,
  }
  const chassis = {
    layout: 'bkb' as NonNullable<ChassisInfo['layout']>,
    center: xyz(120, 0, 0),
    size: xyz(300, 260, 220),
    sideInnerZ: { negative: -75, positive: 100 },
    formats: ['Mini-ITX'],
    maxGpu: 204,
    gpuH: 133,
    gpuD: 65,
    maxAir: 100,
    power: ['SFX'],
    maxPsu: 140,
    fanSizes: [60],
    topRad: 0,
    fanPos: 'Front',
    groups: caseGroups(),
    mounts: {
      board: { io: caseMounts().board.io, at: xyz(10, 110, 6), holes: [xyz(10, 110, 4.4)] },
      gpu: mount,
      fans: [fanSeat('f1', 40), fanSeat('f2', 100)],
      psu: { positions: undefined, at: xyz(20, 50, -25), into: xyz(1, 0, 0), across: xyz(0, 0, 1) },
    },
  }
  const gpu = {
    size: xyz(180, 112, 40),
    slots: 2,
    gen: 5,
    lanes: 8,
    edge: { tip: xyz(-20, -70, -5) },
    powerSocket: { at: xyz(20, 26, 0), out: xyz(0, 1, 0), up: xyz(0, 0, -1) },
  }
  const aic = {
    drives: [],
    mechanical: 4,
    lanes: 4,
    length: 120,
    slots: 1,
    profile: 'low',
    edge: { atBySlot: { 4: xyz(1, 2, 3) } },
  }
  const info = {
    board,
    chassis,
    gpu,
    aic,
    psu: { watts: 750, factor: 'SFX', size: xyz(100, 50, 80) },
    fan: { diameter: 60, thickness: 25 },
  }
  const assets = {
    board: {
      data: {
        dimensions: { width: 170, height: 170 },
        components: [
          { id: 'PCB', center: xyz(85, 85, -0.8), size: xyz(170, 170, 1.6) },
          { id: 'PEG', center: xyz(100, 28, 6), size: xyz(105, 8, 12) },
        ],
      },
      profile: { targets: { peg: 'PEG' } },
    },
    gpu: {},
    psu: {},
    chassis: {},
    'aic@c1': {},
  }
  function build(edit: BuildConfig = {}, proxy = false) {
    const index = sampleIndex([
      { id: 'board', role: 'board', info: info.board, product: sampleProduct({ id: 'board', type: 0 }) },
      {
        id: 'chassis',
        role: 'chassis',
        info: info.chassis,
        product: sampleProduct({ id: 'chassis', type: 7 }),
      },
      {
        id: 'gpu',
        role: 'gpu',
        info: info.gpu,
        product: proxy ? undefined : sampleProduct({ id: 'gpu', type: 2 }),
      },
      { id: 'aic', role: 'aic', info: info.aic, product: sampleProduct({ id: 'aic', type: 10 }) },
      { id: 'psu', role: 'psu', info: info.psu, product: sampleProduct({ id: 'psu', type: 6 }) },
      { id: 'fan', role: 'fan', info: info.fan, product: sampleProduct({ id: 'fan', type: 5 }) },
    ])
    const config = { board: 'board', chassis: 'chassis', gpu: 'gpu', ...edit }
    const result = evaluate(index, config)
    return { ...result, ...plan(result, assets, config) }
  }
  return { board, chassis, gpu, aic, rear, mount, assets, build }
}
const cards = [{ key: 'c1', id: 'aic', slot: 'AUX' }]

// Early build records omitted the card key. Exercise placement before normalization.
function legacyCard(): MountChoice {
  const card = { id: 'aic', key: 'c1' }
  assert.ok(Reflect.deleteProperty(card, 'key'))
  return card
}
const rearCovers = ['rear-1', 's1', 'rear-2', 's2']

test('rear GPU and front x4 can occupy independent window ones, including removable board shields', () => {
  const t = trial()
  const s = t.build({ cards })
  assert.deepEqual([...s.unplaced], [])
  assert.ok(s.fit.case != null)
  assert.equal(s.fit.case.riser, undefined)
  assert.deepEqual(s.riserParts, [])
  assert.equal(s.fit.pegWidth, 8)
  assert.ok(s.fit.case.rearDirect != null)
  vector(s.fit.case.rearDirect.at, [97, 100, -6])
  assert.ok(s.fit.case.gpu != null)
  vector(s.fit.case.gpu.min, [8, -12, -43])
  vector(s.fit.case.gpu.max, [188, 100, -3])
  assert.ok(s.plan.gpu != null)
  const p = s.plan.gpu[0]
  assert.ok(p != null)
  assert.equal(p.face, 'pegTip')
  assert.ok(p.center != null)
  vector(p.center.toArray(), s.fit.case.rearDirect.at)
  assert.ok(p.datum != null)
  vector(p.datum.toArray(), t.gpu.edge.tip)
  const direction = (...xyz: Triple) =>
    required(p.center)
      .clone()
      .set(...xyz)
      .applyQuaternion(required(p.rot))
      .toArray()
  vector(direction(1, 0, 0), [1, 0, 0])
  vector(direction(0, 1, 0), [0, -1, 0])
  vector(direction(0, 0, 1), [0, 0, -1])
  assert.ok(p.shift != null)
  vector(p.shift.clone().normalize().toArray(), [0, -1, 0])
  assert.ok(s.plan.aic != null)
  vector(required(s.plan.aic[0]?.center).toArray(), [72, -52, 10])
  assert.ok(required(s.plan.aic[0]).rot != null)
  vector(
    required(s.plan.aic[0]?.center)
      .clone()
      .set(0, 1, 0)
      .applyQuaternion(required(s.plan.aic[0]?.rot))
      .toArray(),
    [0, 0, 1],
  )
  assert.equal(required(s.plan.aic[0]).first, 0)
  assert.deepEqual(s.expansionParts, ['front-1', ...rearCovers])
  assert.deepEqual([...s.hidden].sort(), ['front-shield', 'rear-shield'])
  assert.deepEqual(t.build({ gpu: undefined, cards }).expansionParts, ['front-1'])
  assert.deepEqual(t.build().expansionParts, rearCovers)
  assert.deepEqual(t.build({ gpu: undefined }).expansionParts, [])
  assert.equal(required(t.build({ cards: [legacyCard()] }).plan.aic?.[0]).location, 'AUX')
  const noModel = t.build({ cards }, true)
  assert.equal(noModel.plan.gpu, undefined)
  assert.deepEqual(noModel.expansionParts, ['front-1', ...rearCovers])
  assert.ok(noModel.dims != null)
  vector(required(noModel.dims[0]?.center).toArray(), [98, 44, -23])
  assert.ok(required(noModel.dims[0]).size != null)
  vector(required(noModel.dims[0]?.size), t.gpu.size)
})

test('a measured shroud follows the inserted edge, including its backplate and fan-side overhang', () => {
  const t = trial()
  Object.assign(t.gpu, {
    size: [172, 123, 42],
    edge: { tip: [88.285, -60, -16.6] },
    bodyBounds: { min: [0, -60, -21], max: [172, 63, 21] },
  })
  const r = t.build()
  assert.ok(r.plan.gpu != null)
  vector(required(r.plan.gpu[0]?.center).toArray(), [97, 100, -6])
  assert.ok(r.fit.case?.gpu != null)
  vector(r.fit.case.gpu.min, [8.715, -23, -43.6])
  vector(r.fit.case.gpu.max, [180.715, 100, -1.6])
  t.chassis.sideInnerZ.negative = -43.5
  assert.ok(t.build().unplaced.has('gpu'))
  Reflect.deleteProperty(t.mount, 'rearDirect')
  Reflect.deleteProperty(t.board, 'pegMount')
  t.chassis.layout = 'direct'
  t.board.rules.frame.seats.PEG.at = [87, 162, 4]
  const normal = t.build()
  assert.ok(normal.plan.gpu != null)
  vector(required(normal.plan.gpu[0]?.center).toArray(), [97, -52, 10])
  assert.ok(normal.fit.case?.gpu != null)
  vector(normal.fit.case.gpu.min, [8.715, -89.6, 10])
  vector(normal.fit.case.gpu.max, [180.715, -47.6, 133])
})

test('bare board uses the actual negative-Z edge tip and extraction axis, including a rotated native board', () => {
  const t = trial()
  const config = { chassis: undefined, cards }
  const s = t.build(config)
  assert.equal(s.fit.case, undefined)
  assert.ok(s.center != null)
  assert.ok(s.plan.gpu != null)
  vector(required(s.plan.gpu[0]?.center).clone().sub(s.center).toArray(), [2, 75, -12])
  vector(required(s.plan.gpu[0]?.shift).clone().normalize().toArray(), [0, -1, 0])
  assert.ok(s.plan.aic != null)
  assert.equal(required(s.plan.aic[0]).location, 'AUX')
  assert.equal(required(t.build(config, true).dims?.[0]).id, 'gpu')
  Object.assign(t.board.rules.frame, { turns: 1 })
  const turn = t.build(config)
  assert.ok(turn.center != null)
  assert.ok(turn.plan.gpu != null)
  vector(required(turn.plan.gpu[0]?.center).clone().sub(turn.center).toArray(), [-75, 2, -12])
  vector(required(turn.plan.gpu[0]?.shift).clone().normalize().toArray(), [1, 0, 0])
  Object.assign(t.board.rules.frame, { pciSpace: 'installed' })
  const fixed = t.build(config)
  assert.ok(fixed.center != null)
  assert.ok(fixed.plan.gpu != null)
  vector(required(fixed.plan.gpu[0]?.center).clone().sub(fixed.center).toArray(), [2, 75, -12])
  vector(required(fixed.plan.gpu[0]?.shift).clone().normalize().toArray(), [0, -1, 0])
})

test('the chassis reference verifies a seat but never pulls a card off its board', () => {
  const t = trial()
  t.rear.at[0] = 97.25
  const s = t.build()
  assert.ok(s.fit.case?.rearDirect != null)
  assert.equal(s.fit.case.rearDirect.hostError, 0.25)
  assert.ok(s.plan.gpu != null)
  vector(required(s.plan.gpu[0]?.center).toArray(), [97, 100, -6])
  assert.ok(s.fit.case.gpu != null)
  vector(s.fit.case.gpu.min, [7.75, -12, -43])
  for (const mutate of [
    (f: ReturnType<typeof trial>) => (f.rear.at[0] = 97.6),
    (f: ReturnType<typeof trial>) => (f.rear.up = [0, 1, 0]),
    (f: ReturnType<typeof trial>) => (f.board.pegMount.along = [0, -1, 0]),
    (f: ReturnType<typeof trial>) => (f.board.rules.frame.seats.PEG.at[2] = 4),
    (f: ReturnType<typeof trial>) => (f.gpu.edge = corruptFixture(f.gpu.edge, { tip: [] })),
    (f: ReturnType<typeof trial>) => (f.gpu.slots = 4),
    (f: ReturnType<typeof trial>) => (f.chassis.sideInnerZ.negative = -42),
    (f: ReturnType<typeof trial>) => Object.assign(f.gpu, { removeSlots: 4 }),
  ]) {
    const f = trial()
    mutate(f)
    const blocked = f.build({ cards })
    assert.ok(blocked.unplaced.has('gpu'))
    assert.equal(blocked.plan.gpu, undefined)
    assert.deepEqual(blocked.expansionParts, ['front-1'])
  }
  assert.ok(t.build({ board: undefined }).unplaced.has('gpu'))
})

test('a rear-only host never acquires a conventional slot from the legacy opening pitch', () => {
  const t = trial()
  Reflect.deleteProperty(t.board, 'expansionSlots')
  t.board.rules.frame.seats.PEG.at = [87, 162.26, -12]
  const s = t.build({ chassis: undefined, gpu: undefined, cards: [legacyCard()] })
  assert.deepEqual(s.fit.expansion.slots, [])
  assert.ok(s.fit.expansion.cards[0] != null)
  assert.equal(s.fit.expansion.cards[0].socket, undefined)
  assert.equal(s.plan.aic, undefined)
})

test('the enclosing box of an angled installation does not turn empty corners into collisions', () => {
  const t = trial()
  const d = Math.SQRT1_2
  t.board.pegMount.along = t.rear.along = [d, d, 0]
  t.board.pegMount.up = t.rear.up = [d, -d, 0]
  const s = t.build()
  assert.ok(s.fit.case != null)
  const box = s.fit.case.gpu
  assert.ok(box != null)
  const corner = { min: xyz(9, box.max[1] - 4, -15), max: xyz(11, box.max[1] - 2, -10) }
  assert.ok(
    corner.min.every((q, i) => q > required(box.min[i])) &&
      corner.max.every((q, i) => q < required(box.max[i])),
  )
  assert.equal(cardOverlaps(s.fit.case, corner), false)
  assert.ok(cardOverlaps(s.fit.case, { min: [12, 99, -10], max: [14, 101, -5] }))
})

test('front limits and bracket swaps apply only to auxiliary cards', () => {
  const t = trial()
  const refused = (selected = cards) => {
    const s = t.build({ cards: selected })
    assert.equal(s.plan.aic, undefined)
    assert.ok(s.fit.expansion.cards[0] != null)
    assert.ok(s.fit.expansion.cards[0].reason)
    assert.deepEqual(s.expansionParts, rearCovers)
  }
  refused([{ ...required(cards[0]), slot: 'PEG' }])
  t.aic.slots = 3
  refused()
  t.aic.slots = 2
  assert.deepEqual(t.build({ cards }).expansionParts, ['front-1', 'front-2', ...rearCovers])
  t.aic.length = 141
  refused()
  assert.match(required(t.build({ cards: [legacyCard()] }).fit.expansion.cards[0]?.reason), /141 mm.*140 mm/)
  t.aic.length = 140
  t.aic.profile = 'full'
  refused()
  Object.assign(t.aic, { brackets: { low: { id: 'low', hide: ['high'], label: 'low', detail: '' } } })
  assert.deepEqual(required(t.build({ cards }).plan.aic?.[0]).hide, ['high'])
  t.rear.frontSlots = 0
  t.rear.frontCovers = []
  assert.ok(registeredCase(t.chassis))
  refused()
})

test('only physically seated rear screws survive, with no inferred front receiver', () => {
  const t = trial()
  Object.assign(t.gpu, { rearPlate: standardPlate(t.gpu.edge.tip) })
  const lock = (i: number) => ({
    at: xyz(2.87, -5.035, -6.315 - 20.32 * i),
    axis: xyz(0, -1, 0),
    shankRadius: 1.74,
    bearingAt: xyz(2.87, -5.87, -6.315 - 20.32 * i),
    screws: ['s' + (i + 1)],
  })
  const windows = [0, 1].map((i) => ({ position: i + 1, lock: lock(i) }))
  Object.assign(t.mount, {
    receiver: { version: 1, profile: 'full', out: [-1, 0, 0], across: [0, 0, -1], up: [0, -1, 0], windows },
  })
  const s = t.build({ cards })
  assert.ok(s.fit.case?.rearLocks?.gpu != null)
  assert.ok(s.fit.case.rearLocks.gpu.seated)
  assert.equal(s.fit.case.rearLocks.c1, undefined)
  assert.deepEqual(s.expansionParts, ['front-1', 'rear-1', 'rear-2'])
  required(windows[1]).lock.at[0] = 4
  const miss = t.build()
  assert.ok(miss.fit.case?.rearLocks?.gpu != null)
  assert.equal(miss.fit.case.rearLocks.gpu.seated, false)
  assert.ok(miss.plan.gpu != null)
  vector(required(miss.plan.gpu[0]?.center).toArray(), [97, 100, -6])
  assert.deepEqual(miss.expansionParts, ['s2', 'rear-1', 'rear-2'])
})

test('outlet rays distinguish case outer extents from either physical side panel', () => {
  const t = trial()
  const q = required(t.build().fit.case).gpuFeed
  assert.ok(q != null)
  assert.equal(q.boundary, 'extent')
  assert.ok(q.at != null)
  vector(q.at, [137, 4, -11])
  vector(required(q.up), [0, 0, 1])
  assert.ok(q.end != null)
  vector(q.end, [137, -130, -11])
  assert.equal(q.distance, 134)
  t.gpu.powerSocket.out = [0, 0, 1]
  const back = required(t.build().fit.case).gpuFeed
  assert.ok(back != null)
  assert.equal(back.boundary, 'panel')
  assert.equal(back.distance, 64)
  assert.ok(back.end != null)
  vector(back.end, [137, 4, -75])
  assert.equal(required(gpuOutletLimit(t.chassis, required(back.at), [0, 0, 1])).distance, 111)
  const ray = gpuOutletLimit(t.chassis, [265, 20, 0], [Math.SQRT1_2, 0, -Math.SQRT1_2])
  assert.ok(ray != null)
  assert.equal(ray.boundary, 'extent')
  assert.ok(Math.abs(ray.distance - 5 * Math.SQRT2) < 1e-6)
})

test('effective front depth counts the thickest installed fan once and restores removed hardware', () => {
  const t = trial()
  const [a, b] = t.chassis.mounts.fans
  assert.ok(a && b)
  a.installed = ['stock1']
  b.installed = ['stock2']
  b.installedThickness = 21
  const blocked = t.build()
  assert.ok(blocked.unplaced.has('gpu'))
  assert.equal(blocked.fit.gpuMargin, -4)
  assert.ok(blocked.fit.case?.gpuClearance != null)
  assert.equal(blocked.fit.case.gpuClearance.length, 176)
  assert.deepEqual(blocked.expansionParts, [])
  const freed = t.build({ removedFans: ['f1'] })
  assert.equal(freed.fit.gpuMargin, 3)
  assert.ok(freed.plan.gpu)
  assert.equal(t.build({ removedFans: ['f1', 'f2'] }).fit.gpuMargin, 24)
  const swap = t.build({ fan: 'fan', fanSlot: 'f1' })
  assert.ok(swap.unplaced.has('gpu'))
  assert.equal(swap.fit.gpuMargin, -1)
  assert.ok(!swap.unplaced.has('fan'))
  t.gpu.size[0] = 179
  const pair = t.build({
    fans: [
      { id: 'fan', slot: 'f1' },
      { id: 'fan', slot: 'f2' },
    ],
  })
  assert.ok(pair.fit.case != null)
  assert.equal(pair.fit.case.fans.length, 2)
  assert.equal(pair.fit.gpuMargin, 0)
  assert.ok(pair.plan.gpu)
  a.maxThickness = 19
  const rejected = t.build({ fan: 'fan', fanSlot: 'f1' })
  assert.ok(rejected.unplaced.has('fan'))
  assert.equal(rejected.fit.gpuMargin, -3)
})

test('a conflicting PSU, fixed fan and optional fan follow their respective removal rules', () => {
  const t = trial()
  const psu = t.build({ psu: 'psu' })
  assert.ok(psu.unplaced.has('gpu'))
  assert.ok(psu.plan.psu)
  const seat = required(t.chassis.mounts.fans[0])
  seat.reducesGpuLength = false
  assert.ok(t.build({ fan: 'fan', fanSlot: 'f1' }).unplaced.has('fan'))
  seat.installed = ['stock']
  assert.ok(t.build().unplaced.has('gpu'))
  assert.ok(t.build({ removedFans: ['f1'] }).plan.gpu)
})

function classic(t: ReturnType<typeof trial>, riser = false) {
  t.chassis.layout = riser ? 'riser' : 'direct'
  Reflect.deleteProperty(t.mount, 'rearDirect')
  if (riser)
    Object.assign(t.mount, {
      riser: {
        owner: 'socket',
        host: { owner: 'plug', at: [97, -52, 10] },
        gen: 4,
        lanes: 4,
        along: [1, 0, 0],
        up: [0, -1, 0],
        at: [97, 100, -6],
        positions: [{ id: 'one', label: 'One', firstSlot: 0, offset: [0, 0, 0] }],
      },
    })
}

test('legacy direct and genuine riser paths retain their own axes, link caps and board requirements', () => {
  for (const riser of [true, false]) {
    const t = trial()
    classic(t, riser)
    assert.ok(registeredCase(t.chassis))
    const mismatch = t.build()
    assert.ok(mismatch.unplaced.has('board') && mismatch.unplaced.has('gpu'))
    assert.equal(mismatch.plan.gpu, undefined)
    Reflect.deleteProperty(t.board, 'pegMount')
    t.board.rules.frame.seats.PEG.at = [87, 162, 4]
    const s = t.build()
    assert.ok(s.plan.gpu)
    assert.ok(s.fit.case != null)
    assert.equal(s.fit.case.rearDirect, undefined)
    assert.equal(s.fit.pegWidth, riser ? 4 : 8)
    assert.ok(s.plan.gpu[0] != null)
    vector(required(s.plan.gpu[0]?.center).toArray(), riser ? [97, 100, -6] : [97, -52, 10])
    if (riser) {
      assert.ok(s.fit.case?.riser != null)
      assert.equal(s.fit.case.riser.hostError, 0)
      assert.ok(s.riserParts != null)
      assert.ok(s.riserParts.includes('rear-1'))
      assert.equal(s.plan.aic, undefined)
      assert.equal(t.build({ cards }).plan.aic, undefined)
      Reflect.deleteProperty(t.mount, 'riser')
      assert.ok(t.build().unplaced.has('gpu'))
    } else {
      assert.ok(s.fit.case != null)
      assert.equal(s.fit.case.riser, undefined)
      assert.equal(t.build({ cards }).plan.aic, undefined)
      Reflect.deleteProperty(t.board, 'expansionSlots')
      t.board.rules.frame.seats.PEG.at = [87, 182.58, 4]
      assert.equal(required(t.build().fit.case).firstSlot, 1)
    }
  }
  const conventional = trial()
  Reflect.deleteProperty(conventional.board, 'pegMount')
  const fail = conventional.build({ cards })
  assert.ok(fail.unplaced.has('board') && fail.unplaced.has('gpu'))
  assert.equal(fail.plan.aic, undefined)
})

test('a deep chamber admits a two-window bracket without relaxing card thickness or explicit cover requirements', () => {
  for (const mode of ['bkb', 'riser', 'direct']) {
    const t = trial()
    if (mode !== 'bkb') {
      classic(t, mode === 'riser')
      Reflect.deleteProperty(t.board, 'pegMount')
      t.board.rules.frame.seats.PEG.at = [87, 162, 4]
    }
    t.mount.slots = 2
    t.mount.covers.pop()
    t.chassis.gpuD = 54
    t.gpu.slots = 2.7
    t.gpu.size[2] = 54
    assert.ok(t.build().unplaced.has('gpu'))
    Object.assign(t.gpu, { bracketSlots: 2 })
    const s = t.build()
    assert.ok(s.plan.gpu, mode)
    assert.deepEqual(s.expansionParts, rearCovers)
    t.gpu.size[2] = 54.1
    assert.ok(t.build().unplaced.has('gpu'))
    t.gpu.size[2] = 54
    Object.assign(t.gpu, { removeSlots: 3 })
    assert.ok(t.build().unplaced.has('gpu'))
  }
})

test('inconsistent rear registrations fail closed and profile-only parts stay hidden', () => {
  const t = trial()
  assert.ok(registeredCase(t.chassis))
  assert.deepEqual(riserOwners(t.chassis), [])
  Object.assign(t.chassis, { activeProfile: { id: 'native', hide: ['alternate'], rotation: [0, 0, 0] } })
  assert.ok(parkedHardware(t.chassis).has('alternate'))
  assert.equal(required(t.build().fit.case?.activeProfile).id, 'native')
  t.rear.up = [1, 0, 0]
  assert.equal(registeredCase(t.chassis), false)
  t.rear.up = [0, -1, 0]
  t.rear.frontCovers = [['rear-1'], ['front-2']]
  assert.equal(registeredCase(t.chassis), false)
  t.rear.frontCovers = [['front-1']]
  assert.equal(registeredCase(t.chassis), false)
  t.rear.frontCovers = [['front-1'], ['front-2']]
  t.rear.frontCovers[1] = ['front-1']
  assert.equal(registeredCase(t.chassis), false)
  t.rear.frontCovers[1] = ['front-2']
  Object.assign(t.mount, { riser: {} })
  assert.equal(registeredCase(t.chassis), false)
})

test('a dual-height GPU uses its own opening and keeps the PCIe tip fixed', () => {
  const t = trial()
  const full = standardPlate(t.gpu.edge.tip)
  const low = { ...full, profile: 'low' }
  const options = [
    { id: 'full', label: 'Full height', ids: ['rear-bracket'] },
    { id: 'low', label: 'Half height', ids: ['rear-short'] },
  ]
  Object.assign(t.gpu, {
    rearPlate: full,
    rearPlates: { full, low },
    modules: { default: 'full', options },
  })
  const a = t.build({ cards })
  assert.equal(t.rear.frontLowProfile, true)
  assert.ok(a.fit.case != null)
  assert.equal(a.fit.case.gpuBracket, 'full')
  Object.assign(t.mount, { lowProfile: true })
  const b = t.build({ cards })
  assert.ok(b.fit.case != null)
  assert.equal(b.fit.case.gpuBracket, 'low')
  assert.ok(a.plan.gpu != null)
  assert.ok(b.plan.gpu != null)
  assert.deepEqual(required(a.plan.gpu[0]).center, required(b.plan.gpu[0]).center)
  assert.deepEqual(a.expansionParts, b.expansionParts)
  options.pop()
  const missing = t.build()
  assert.ok(missing.unplaced.has('gpu'))
  assert.equal(missing.plan.gpu, undefined)
})
