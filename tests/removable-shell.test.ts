import type { BuildConfig, CardInfo } from '@partscope/fit/types'
import { caseGroups, caseMounts, sampleIndex, sampleProduct, xy, xyz } from './fit-fixtures.ts'
import { required, corruptFixture } from './assertions.ts'
import { map3 } from '../packages/fit/src/axes.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { cardInfo, cardList, cardSummary, cardConflict, reviseCard, exportCards, packCards } =
  await import('@partscope/fit/expansion')
const { evaluate, sanitize, encode, decode } = await import('@partscope/fit/selection')
const { addDrives, exportDrives, mismatch, tailSupportNote } = await import('@partscope/fit/storage')
const { plan } = await import('@partscope/fit/placement')
const { routingSpace, powerLines } = await import('@partscope/fit/routing')
const along: [number, number, number] = [1, 0, 0],
  up: [number, number, number] = [0, 1, 0]
const solid = (id: string) => ({ id, label: id, min: xyz(-20, -20, -2), max: xyz(20, 20, 1) })
const stock = { key: 'c1', id: 'aic', slot: 'AUX' }
const bare = { ...stock, bare: true }
const obstacle = { 'board@1': { AUX: { windows: [], obstacles: ['case-wall'] } } }

function fixture(rear = true) {
  const peg = { id: 'PEG', position: 1, primary: true, mechanical: 16, lanes: 16 }
  const aux = { id: 'AUX', position: rear ? 1 : 2, mechanical: 4, lanes: 4, gen: 4 }
  const board = {
    socket: 'AM5',
    w: 170,
    h: 170,
    shape: 'Mini-ITX',
    peg: 'PEG',
    gen: 5,
    ...(rear ? { pegMount: { kind: 'rear-direct', along, up: xyz(0, -1, 0) } } : {}),
    expansionSlots: [peg, aux],
    rules: {
      frame: {
        seats: {
          PEG: { axis: xyz(1, 0, 0), at: xyz(87, 10, -12) },
          AUX: {
            at: xyz(62.05, 162.4, 3.4),
            axis: along,
            engagement: {
              range: xy(3, 5),
              pcbZ: 0,
              floor: [],
              peak: [],
              finger: [],
              count: 0,
              springPrimitive: 0,
            },
          },
        },
      },
    },
  }
  const front = {
    at: xyz(97, 100, -6),
    along,
    up: xyz(0, -1, 0),
    frontSlots: 2,
    frontCovers: [['front1'], ['front2']],
    frontLowProfile: true,
    frontMaxLength: 205,
  }
  const chassis = {
    layout: rear ? ('bkb' as const) : ('direct' as const),
    size: xyz(300, 260, 220),
    center: xyz(120, 0, 0),
    formats: ['Mini-ITX'],
    maxGpu: 260,
    gpuH: 133,
    gpuD: 54,
    maxAir: 100,
    power: ['SFX'],
    maxPsu: 140,
    fanSizes: [60],
    topRad: 0,
    fanPos: 'Front',
    groups: caseGroups(),
    mounts: {
      board: { io: caseMounts().board.io, at: xyz(10, 110, 6), holes: [xyz(10, 110, 4.4)] },
      gpu: {
        at: xyz(8, 100, -3),
        slots: 2,
        covers: [['rear1'], ['rear2']],
        ...(rear ? { rearDirect: front } : {}),
      },
      fans: [],
      psu: { at: xyz(20, 50, -25), into: along, across: xyz(0, 0, 1) },
    },
  }
  const shaft = (id: string) => ({ ids: [id], axis: up, center: xyz(0, 0, 0) })
  const shellOff = {
    ids: ['housing', 'blower', 'impeller', 'carrier-1', 'carrier-2', 'carrier-3', 'carrier-4'],
    length: 175.93843,
    keepouts: [solid('pcb'), solid('ext-pwr')],
    note: 'Check passive cooling and USB power',
    disabledDrives: ['m2-1', 'm2-2', 'm2-3', 'm2-4'],
  }
  const aic = {
    mechanical: 4,
    lanes: 4,
    slots: 1,
    profile: 'low',
    length: 238.02,
    edge: {
      at: xyz(-24.743, -33.87438, -5.58582),
      atBySlot: { 4: xyz(-49.743, -33.87438, -5.58582) },
      along,
      up,
    },
    brackets: {
      full: { id: 'bracket-full', profile: 'full', label: 'Full-height', detail: 'Swap', hide: ['bracket'] },
    },
    keepouts: [solid('pcb'), solid('housing'), solid('blower')],
    fitHidden: ['shipping-clip'],
    rotors: [shaft('impeller'), shaft('other')],
    hostNote: 'stock housing',
    power: [
      {
        id: 'ext-pwr',
        type: 'pcie6',
        pins: 6,
        requiredFor: ['usb'],
        source: 'https://example.test/manual',
        at: xyz(-80.56116, 17.375, 0.18335),
        out: up,
        up: xyz(0, 0, 1),
      },
    ],
    drives: [1, 2, 3, 4].map((i) => ({
      id: 'm2-' + i,
      label: 'M.2 ' + i,
      formats: [2280],
      width: 4,
      gen: 4,
      at: xyz(40, 10 * i, -4),
      along,
      normal: xyz(0, 0, 1),
    })),
    shellOff,
  }
  const gpu = { size: xyz(172, 123, 42), slots: 2, gen: 4, lanes: 16, edge: { tip: xyz(-10, -60, -5) } }
  const specs = { board, chassis, aic, gpu, drive: { form: 'M.2', format: 2280, length: 80, gen: 4 } }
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
    chassis: {},
    'aic@c1': {
      data: {
        id: 'aic',
        hash: 'assembly',
        components: [{ id: 'ext-pwr', center: required(aic.power[0]).at, size: xyz(1, 1, 1) }],
      },
    },
    'aic@c2': {},
    drive: {},
    'disk@d1': {},
    'disk@d2': {},
    'disk@d3': {},
    'disk@d4': {},
  }
  const run = (extra: BuildConfig = {}) => {
    const assembly = { hash: 'assembly', width: 170, height: 170, depth: 40, areas: [] }
    const index = sampleIndex([
      {
        role: 'board',
        id: 'board',
        info: specs.board,
        product: sampleProduct({ id: 'board', type: 0, _bundle: { version: '1', source: 'test' }, assembly }),
      },
      {
        role: 'chassis',
        id: 'chassis',
        info: specs.chassis,
        product: sampleProduct({
          id: 'chassis',
          type: 7,
          _bundle: { version: '1', source: 'test' },
          assembly,
        }),
      },
      {
        role: 'aic',
        id: 'aic',
        info: specs.aic,
        product: sampleProduct({ id: 'aic', type: 10, _bundle: { version: '1', source: 'test' }, assembly }),
      },
      {
        role: 'gpu',
        id: 'gpu',
        info: specs.gpu,
        product: sampleProduct({ id: 'gpu', type: 2, _bundle: { version: '1', source: 'test' }, assembly }),
      },
      {
        role: 'drive',
        id: 'drive',
        info: specs.drive,
        product: sampleProduct({ id: 'drive', type: 4, _bundle: { version: '1', source: 'test' }, assembly }),
      },
    ])
    const config = {
      board: 'board',
      chassis: 'chassis',
      ...(rear ? { gpu: 'gpu' } : {}),
      cards: [bare],
      ...extra,
    }
    const result = evaluate(index, config)
    const layout = plan(result, assets, config)
    return {
      ...result,
      ...layout,
      card: result.fit.expansion.cards[0],
      place: layout.plan.aic?.[0],
      exported: exportCards(result.fit),
      disks: exportDrives(result),
      space: routingSpace(result, layout, assets),
      leads: powerLines(result, layout, assets, config).filter((line) => line.owner === 'aic'),
    }
  }
  return { aic, front, run }
}

test('card shell options survive object, packed, pending and share forms independently', () => {
  const choices = [
    stock,
    { key: 'c2', id: 'aic', bare: true },
    { key: 'c3', id: 'aic', slot: 'pending', bare: true },
  ]
  const data = sanitize({ cards: choices })
  assert.deepEqual(packCards({ ...data }).cards, [
    ['c1', 'aic', 'AUX'],
    ['c2', 'aic', null, 1],
    ['c3', 'aic', 'pending', 1],
  ])
  assert.deepEqual(decode(encode(data).split('#build/list/')[1]), data)
  assert.deepEqual(
    cardList({
      cards: [
        ['c1', 'aic', 'AUX'],
        ['c2', 'aic'],
      ],
    }),
    [stock, { id: 'aic', key: 'c2' }],
  )
  for (const value of [false, 0, 2, '1', 'true', {}, null]) {
    assert.deepEqual(cardList({ cards: [{ ...stock, bare: value }] }), [stock])
    assert.deepEqual(cardList({ cards: [['c1', 'aic', 'AUX', value]] }), [stock])
  }
  const shared = reviseCard(data, 'c1', bare)
  assert.ok(shared.cards != null)
  assert.deepEqual(shared.cards[0], bare)
  assert.deepEqual(reviseCard(shared, 'c1', stock), data)
})

test('a low-profile card uses its real x4 edge and only the selected housing solid set', () => {
  const t = fixture()
  const initial = structuredClone(t.aic)
  const failed = t.run({ cards: [stock] })
  assert.ok(failed.card?.reason != null)
  assert.match(failed.card.reason, /238.02.*205/)
  assert.equal(failed.place, undefined)
  assert.ok(!failed.unplaced.has('gpu'))
  assert.ok(
    !failed.issues.some(
      (i: { level: string; keys: string[] }) => i.level === 'bad' && i.keys.includes('gpu'),
    ),
  )
  const s = t.run()
  assert.ok(s.card != null)
  assert.ok(s.card.place)
  assert.ok(s.card.bare)
  assert.ok(s.place != null)
  assert.ok(s.place.bare)
  assert.ok(s.card.socket != null)
  assert.equal(s.card.socket.id, 'AUX')
  assert.equal(s.place.bracket, null)
  assert.ok(s.place.datum != null)
  assert.deepEqual(s.place.datum.toArray(), t.aic.edge.atBySlot[4])
  assert.ok(s.place.center != null)
  assert.deepEqual(
    s.place.center.toArray().map((n: number) => +n.toFixed(4)),
    [72.05, -52.4, 9.4],
  )
  assert.ok(s.plan.gpu?.length)
  assert.equal(s.fit.pegWidth, 16)
  assert.deepEqual(s.expansionParts, ['front1', 'rear1', 'rear2'])
  assert.deepEqual(s.place.hide, ['shipping-clip', ...t.aic.shellOff.ids, 'bracket-full'])
  assert.ok(!s.place.hide.includes('bracket'))
  assert.deepEqual(required(s.place.info).rotors, [t.aic.rotors[1]])
  assert.deepEqual(required(s.place.info).power, t.aic.power)
  assert.deepEqual(
    s.space.obstacles.filter((o: { owner?: string }) => o.owner?.startsWith('aic/')).map((o) => o.owner),
    ['aic/c1/pcb', 'aic/c1/ext-pwr'],
  )
  assert.ok(s.exported[0] != null)
  assert.equal(s.exported[0].bare, true)
  assert.equal(s.exported[0].note, t.aic.shellOff.note)
  assert.equal(required(s.card.row).sub, cardSummary(required(s.place.info)))
  assert.match(required(s.card.row?.sub), /175\.94 mm/)
  assert.equal(required(s.place.info).length, 175.93843)
  t.front.frontMaxLength = 175.93842
  assert.equal(t.run().place, undefined)
  t.front.frontMaxLength = 175.93843
  assert.ok(t.run().place)
  t.front.frontMaxLength = 175
  assert.match(required(t.run().card?.reason), /175\.94 mm.*175 mm/)
  t.front.frontMaxLength = 205
  assert.deepEqual(t.aic, initial)
  assert.equal(t.run({ cards: [stock] }).place, undefined)
})

test('USB still requires a six-pin lead and the card remains visible to power checks without its fan', () => {
  const t = fixture()
  assert.deepEqual(t.run({ cards: [stock] }).leads, [])
  const s = t.run()
  assert.equal(s.leads.length, 1)
  assert.equal(required(s.leads[0]).port, 'ext-pwr')
  assert.equal(required(s.leads[0]).slot, 'c1')
  assert.match(required(s.leads[0]?.unavailable), /电源/)
  assert.ok(required(s.leads[0]).unassessed)
  assert.ok(
    s.issues.some(
      (q: { level: string; text: string }) => q.level === 'check' && q.text.includes(t.aic.shellOff.note),
    ),
  )
})

test('removing a shroud preserves drives with independent mounting hardware', () => {
  const { aic } = fixture(false)
  const shell = (disabledDrives?: string[]) => ({ ...aic, shellOff: { ...aic.shellOff, disabledDrives } })
  assert.deepEqual(cardInfo(shell(), true).drives, aic.drives)
  const off = cardInfo(shell(['m2-2']), true)
  assert.ok(required(off.drives[1]).disabled)
  assert.deepEqual(off.drives[0], aic.drives[0])
  for (const ids of [['invalid'], ['m2-1', 'm2-1']]) {
    const invalid = shell(ids)
    assert.equal(cardInfo(invalid, true), invalid)
  }
})

function exposedSockets(legacy: boolean, rear = false) {
  const t = fixture(rear)
  const { drives, shellOff } = t.aic
  if (!legacy) shellOff.disabledDrives = []
  for (const [i, port] of drives.entries()) {
    const side = i % 2 ? -1 : 1
    port.at = [40, i < 2 ? -16 : 16, 4 * side]
    port.normal = [0, 0, side]
    Object.assign(port, { singleOnly: true, ...(legacy ? {} : { shellOffTailSupport: false }) })
    shellOff.ids.push('tail-' + (i + 1))
    shellOff.keepouts.push({
      ...solid(port.id),
      min: map3(port.at, (x) => x - 1),
      max: map3(port.at, (x) => x + 1),
    })
  }
  return t
}

test('retained sockets keep four drives, individually anchored, across shell changes and sharing', () => {
  for (const legacy of [true, false]) {
    const t = exposedSockets(legacy)
    const original = structuredClone(t.aic)
    const slots = t.aic.drives.map((_, i) => 'card/c1/' + (i + 1))
    const config = { cards: [stock], drive: 'drive', driveSlot: slots[0] }
    const initial = t.run(config)
    assert.ok(initial.fit.storage.units[0]?.row != null)
    const full = addDrives(config, initial.fit.storage, initial.fit.storage.units[0].row, slots.slice(1))
    const off = reviseCard(full, 'c1', bare)
    const result = t.run(required(decode(encode(off).split('#build/list/')[1])))
    assert.deepEqual(
      result.disks.map((d) => d.slot),
      slots,
    )
    assert.ok(result.disks.every((d) => d.installed && d.steps === tailSupportNote))
    assert.equal(result.issues.filter((q: { text: string }) => q.text === tailSupportNote).length, 1)
    assert.ok(result.place != null)
    assert.equal(required(result.place.info).length, t.aic.shellOff.length)
    const stockPlan = t.run(full).plan
    for (const [i, place] of [...required(result.plan.drive), ...required(result.plan.second)].entries()) {
      const installed = [...required(stockPlan.drive), ...required(stockPlan.second)][i]
      assert.ok(installed)
      assert.equal(place.face, 'plug')
      assert.equal(place.location, slots[i])
      assert.deepEqual(place.center, installed.center)
      assert.deepEqual(place.rot, installed.rot)
    }
    const back = t.run(reviseCard(off, 'c1', stock))
    assert.ok(back.disks.every((d: { installed: boolean; steps?: string }) => d.installed && !d.steps))
    assert.deepEqual(t.aic, original)
  }
})

test('a retained contact, its own removed carrier and its own removed tail are all needed to recover an old socket', () => {
  const { aic } = exposedSockets(true)
  const off = aic.shellOff
  off.ids = off.ids.filter((k) => !['carrier-1', 'tail-3'].includes(k))
  off.keepouts = off.keepouts.filter((k) => k.id !== 'm2-2')
  required(aic.drives[3]).at[0] = 50
  assert.ok(cardInfo(aic, true).drives.every((p: { disabled?: string }) => !!p.disabled))
})

test('the disk picker and fitting agree about depth, protocol, occupancy and unsupported formats', () => {
  const t = exposedSockets(false, true)
  required(t.aic.drives[0]).along = [-1, 0, 0]
  const r = t.run({ drive: 'drive', driveSlot: 'card/c1/1' })
  const [outward, inward] = r.fit.storage.positions
  assert.ok(r.disks[0]?.note != null)
  assert.match(r.disks[0].note, /限深/)
  assert.ok(r.fit.storage.units[0] != null)
  const drive = required(r.fit.storage.units[0]?.row).info
  assert.match(required(mismatch(outward, drive)), /限深/)
  assert.equal(mismatch(inward, drive), undefined)
  for (const patch of [{ dual: true }, { sata: true }, { format: 2230 }])
    assert.ok(mismatch(inward, { ...drive, ...patch }))
  const chosen = t.run({ drive: 'drive' })
  assert.ok(inward != null)
  assert.ok(chosen.disks[0] != null)
  assert.equal(chosen.disks[0].slot, inward.id)
  const duplicate = t.run({
    drive: 'drive',
    driveSlot: inward.id,
    disks: [{ key: 'd1', id: 'drive', slot: inward.id }],
  })
  assert.deepEqual(
    duplicate.disks.map((d: { installed: boolean }) => d.installed),
    [true, false],
  )
  assert.equal(duplicate.plan.second, undefined)
})

test('a genuinely disabled socket preserves pinned disks and restores them only after reassembly', () => {
  const t = fixture(false)
  const config = {
    cards: [stock],
    drive: 'drive',
    driveSlot: 'card/c1/1',
    disks: [{ key: 'd1', id: 'drive', slot: 'card/c1/4' }],
  }
  const withShell = t.run(config)
  assert.deepEqual(
    withShell.disks.map((d: { installed: boolean }) => d.installed),
    [true, true],
  )
  const off = reviseCard(config, 'c1', bare)
  assert.equal(off.driveSlot, config.driveSlot)
  assert.deepEqual(off.disks, config.disks)
  const s = t.run(off)
  assert.deepEqual(
    s.disks.map((d: { installed: boolean }) => d.installed),
    [false, false],
  )
  assert.equal(
    s.fit.storage.positions.filter((p: { card?: string; disabled?: string }) => p.card === 'c1' && p.disabled)
      .length,
    4,
  )
  assert.ok(s.unplaced.has('drive') && s.unplaced.has('second'))
  assert.equal(s.plan.drive, undefined)
  assert.equal(s.plan.second, undefined)
  assert.ok(s.place?.bracket != null)
  assert.equal(s.place.bracket.id, 'bracket-full')
  assert.ok(s.place.hide != null)
  assert.ok(s.place.hide.includes('bracket'))
  assert.ok(!s.place.hide.includes('bracket-full'))
  assert.deepEqual(
    t.run(reviseCard(off, 'c1', stock)).disks.map((d: { installed: boolean }) => d.installed),
    [true, true],
  )
})

test('removal is per card, and a front conflict implicates a GPU only on a shared bank', () => {
  const t = fixture(false)
  const cards = [bare, { key: 'c2', id: 'aic', slot: 'PEG' }]
  const both = t.run({ cards })
  assert.ok(both.plan.aic != null)
  assert.equal(both.plan.aic.length, 2)
  assert.ok(required(both.plan.aic[0]?.hide).includes('blower'))
  assert.ok(!required(both.plan.aic[1]?.hide).includes('blower'))
  assert.equal(required(both.plan.aic[1]).info, t.aic)
  assert.deepEqual(
    both.exported.map((c: { bare?: boolean }) => !!c.bare),
    [true, false],
  )
  const conflict = t.run({ cards: [bare], gpu: 'gpu' })
  assert.ok(conflict.card?.reason != null)
  assert.match(conflict.card.reason, /显卡/)
  assert.ok(conflict.issues.some((i: { keys: string[] }) => i.keys.includes('aic') && i.keys.includes('gpu')))
})

test('stock insertion evidence never transfers to the shell-free state, nor vice versa', () => {
  const t = fixture()
  t.front.frontMaxLength = 250
  Object.assign(t.aic, { boardChecks: obstacle })
  assert.match(required(t.run({ cards: [stock] }).card?.reason), /case-wall/)
  assert.ok(required(t.run().card).place)
  Object.assign(t.aic.shellOff, { boardChecks: obstacle })
  assert.match(required(t.run().card?.reason), /case-wall/)
  t.front.frontSlots = 0
  t.front.frontCovers = []
  assert.match(required(t.run().card?.reason), /没有正面/)
})

test('a return lip can block a low bracket independently of the full plate and housing', () => {
  const clear = { 'board@1': { AUX: { windows: [[3.6, 4.8]], obstacles: [] } } }
  for (const low of [true, false]) {
    const t = fixture(low)
    t.front.frontMaxLength = 250
    Object.assign(t.aic, { boardChecks: obstacle, lowProfileChecks: clear })
    Object.assign(t.aic.shellOff, { boardChecks: clear, lowProfileChecks: obstacle })
    const equipped = t.run({ cards: [stock] })
    const stripped = t.run()
    const pass = low ? equipped : stripped
    const fail = low ? stripped : equipped
    assert.ok(fail.card?.reason != null)
    assert.match(fail.card.reason, /case-wall/)
    assert.ok(pass.card != null)
    assert.equal(required(pass.card.insertion).depth, 3.65)
    assert.equal(pass.card.bracket?.id, low ? undefined : 'bracket-full')
    Object.assign(t.aic.shellOff, { lowProfileChecks: {} })
    if (low) assert.equal(required(t.run().card).insertion, undefined)
  }
})

test('missing or corrupt declarations cannot reduce card length or substitute a phantom low plate', () => {
  const t = fixture()
  assert.equal(cardInfo(t.aic, false), t.aic)
  for (const change of [
    { unavailable: true },
    { length: undefined },
    { edge: { owner: 'housing' } },
    { headers: [{ id: 'blower' }] },
    { storagePorts: [{ owner: 'carrier-1' }] },
    { rotors: [{ ids: ['impeller', 'kept'] }] },
  ]) {
    const source = corruptFixture<CardInfo>(t.aic, change)
    assert.equal(cardInfo(source, true), source)
  }
  for (const shellOff of [
    undefined,
    null,
    {},
    ...[
      { length: 0 },
      { length: 239 },
      { length: NaN },
      { ids: [] },
      { ids: ['pcb'] },
      { ids: ['bracket'] },
      { ids: ['ext-pwr'] },
      { ids: ['m2-2'] },
      { ids: ['fan-port'] },
      { ids: ['A', 'a'] },
      { keepouts: [] },
      { keepouts: [solid('pcb'), solid('PCB')] },
      { keepouts: [solid('housing')] },
      { keepouts: [{ ...solid('pcb'), min: xyz(0, NaN, 1) }] },
      { note: '' },
    ].map((change) => ({ ...t.aic.shellOff, ...change })),
  ]) {
    const source = corruptFixture<CardInfo>(t.aic, { shellOff })
    assert.equal(cardInfo(source, true), source)
  }
  const genuine = t.aic.shellOff
  Object.assign(t.aic, { shellOff: undefined })
  const invalid = t.run()
  assert.ok(invalid.card?.reason != null)
  assert.match(invalid.card.reason, /238.02.*205/)
  assert.ok(invalid.exported[0] != null)
  assert.equal(invalid.exported[0].bare, undefined)
  assert.equal(invalid.place, undefined)
  Object.assign(t.aic, { shellOff: genuine })
  const state = t.run().fit.expansion
  for (const low of [undefined, {}, { id: 'fake', profile: 'full', hide: ['bracket'] }]) {
    const info = corruptFixture<CardInfo>(
      { ...cardInfo(t.aic, true), profile: undefined },
      { brackets: { low } },
    )
    assert.match(required(cardConflict(state.slots[1], info, state, 'c1')), /半高/)
  }
})

test('same-height replacement keeps original trials and requires its own measured clear interval', () => {
  const t = fixture()
  const clear = { 'board@1': { AUX: { windows: [[3.6, 4.8]], obstacles: [] } } }
  t.aic.shellOff.keepouts.push(Object.assign(solid('bracket'), { kind: 'bracket' }))
  const alternate = {
    id: 'bracket-short-fold',
    profile: 'low',
    replaces: 'bracket',
    url: 'pkg:/low.glb',
    hide: ['bracket'],
    mountChecks: { stock: clear, bare: clear },
  }
  Object.assign(t.aic.brackets, { low: alternate })
  Object.assign(t.aic.shellOff, { lowProfileChecks: obstacle })
  const fitted = t.run()
  assert.ok(fitted.card != null)
  assert.equal(required(fitted.card.bracket).id, alternate.id)
  assert.equal(required(fitted.card.insertion).depth, 3.65)
  assert.ok(fitted.place?.hide != null)
  assert.ok(fitted.place.hide.includes('bracket'))
  assert.ok(!fitted.place.hide.includes(alternate.id))
  assert.ok(fitted.place.hide.includes('bracket-full'))
  Object.assign(t.aic.shellOff, { lowProfileChecks: clear })
  assert.equal(required(t.run().card).bracket, null)
  Object.assign(t.aic.shellOff, { lowProfileChecks: obstacle })
  for (const change of [
    { mountChecks: { stock: clear } },
    { mountChecks: { stock: clear, bare: obstacle } },
    { mountChecks: { stock: clear, bare: { 'board@2': clear['board@1'] } } },
    { hide: ['pcb'] },
    { hide: ['pcb'], replaces: 'pcb' },
    { url: '' },
    { id: 'bracket' },
  ]) {
    Object.assign(t.aic.brackets, { low: { ...alternate, ...change } })
    assert.match(required(t.run().card?.reason), /case-wall/)
  }
})
