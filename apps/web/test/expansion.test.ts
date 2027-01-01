import type { AssemblyAssets, CaseBay, InventoryRow, BuildConfig } from '@partscope/fit/types'
import { sku as make, row, asset } from './fixtures/hardware.ts'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { readInstalled } from '@partscope/store'
import products from '../src/platform/data.ts'
import { inventory } from '@partscope/fit/inventory'
import { decode, encode, evaluate, sanitize } from '@partscope/fit/selection'
import { addDrives, exportDrives, rackReason, reviseRack, storageHidden } from '@partscope/fit/storage'
import { cardList, reviseCard, exportCards } from '@partscope/fit/expansion'
import { plan } from '@partscope/fit/placement'

const factory = inventory(products)
const board = 'mpg-z890i-edge-ti-wifi',
  chassis = 'masterframe-400-mesh-gold'
const d = 's990-2tb-bare',
  base = { board, chassis, drive: d }
const frame = structuredClone(row(factory, 'board', board).info)
const box = structuredClone(row(factory, 'chassis', chassis).info)
const boardProduct = row(factory, 'board', board).product
assert.ok(boardProduct?.viewerUrl != null)
const references: AssemblyAssets = {
  board: JSON.parse(readInstalled(boardProduct.viewerUrl).toString('utf8')),
  chassis: asset(),
  'bay@a1': asset(),
  'bay@a2': asset(),
  'aic@c1': asset(),
  'disk@d1': asset(),
}
const ports = [
  { id: 'PCI_E1', position: 1, mechanical: 16, lanes: 16, gen: 5, primary: true },
  { id: 'TWO', position: 2, mechanical: 16, lanes: 4, gen: 4 },
  { id: 'THREE', position: 3, mechanical: 1, lanes: 1, gen: 3 },
  { id: 'FOUR', position: 4, mechanical: 16, lanes: 2, gen: 3 },
]
assert.ok(frame.rules?.frame.seats)
for (const p of ports)
  frame.rules.frame.seats[p.id] = { at: [86.85, 164.12 + 20.32 * (p.position - 1), 4.12], axis: [1, 0, 0] }
frame.expansionSlots = ports
const bays = Array.from({ length: 3 }, (_, i): CaseBay => ({
  id: 'odd' + (i + 1),
  stack: 'column',
  order: i + 1,
  label: '光驱位 ' + (i + 1),
  formats: ['5.25'],
  external: true,
  maxDepth: 198,
  pitch: 41.3,
  bridgeParts: ['rib' + i],
  placements: {
    '5.25': {
      owner: 'front',
      at: [201, 92 - i * 41.3, 0],
      along: [0, 0, -1],
      normal: [0, 1, 0],
      hide: ['cover' + i],
      show: [],
    },
  },
}))
box.storage = { version: 1, bays }
const addCard = make(10, 'fixture-card', {
  mechanical: 4,
  lanes: 4,
  slots: 1,
  profile: 'low',
  length: 196,
  hostNote: '核对固件',
  edge: { at: [22, -30, -2] },
  drives: [1, 2, 3, 4].map((n, i) => ({
    id: 'p' + n,
    label: 'M2_' + n,
    formats: [2280],
    width: i % 2 ? 2 : 4,
    gen: 4,
    sharesWith: i % 2 ? [] : ['p2', 'p4'],
    sharedWidth: 2,
    at: [40, n * 5, i % 2 ? -4 : 4],
    normal: [0, 0, i % 2 ? -1 : 1],
    along: [1, 0, 0],
    hide: ['sample' + n],
  })),
})
const cage = make(9, 'fixture-odd', {
  span: 2,
  depth: 175,
  output: '2.5',
  face: { at: [0, -85, 0] },
  banks: [{ id: 'a', label: '三模端口', lanes: 4 }],
  power: [{ type: 'EPS8', count: 2 }],
  trays: Array.from({ length: 8 }, (_, i) => ({
    bank: 'a',
    bus: i < 4 ? ['SATA', 'SAS', 'U.2'] : ['SATA', 'SAS'],
    maxHeight: 15,
    at: [10 * i, -8, 5],
    along: [1, 0, 0],
    normal: [0, 0, 1],
  })),
})
const slim = make(9, 'fixture-e1', {
  span: 1,
  depth: 168.7,
  output: 'E1.S',
  face: { at: [0, -80, 0] },
  trays: [
    {
      maxHeight: 15,
      heights: [15, 9.5],
      bus: ['E1.S'],
      at: [-2, -35, 0],
      dock: [-10, 42, 0],
      along: [0, 0, -1],
      normal: [1, 0, 0],
    },
  ],
})
const local = make(4, 'fixture-e1-drive', {
  form: 'E1.S',
  size: [118.75, 33.75, 15],
  length: 118.75,
  thickness: 15,
  dock: { at: [-59.375, -4.46, 2.755], out: [-1, 0, 0], up: [0, 0, 1] },
})
const index = inventory([
  ...products.filter((p) => ![board, chassis].includes(p.id)),
  { ...boardProduct, rig: { name: boardProduct.name, info: frame } },
  { ...required(row(factory, 'chassis', chassis).product), chassis: box },
  addCard,
  cage,
  slim,
  local,
])
const run = (c: BuildConfig) => evaluate(index, c)
const link = (c: BuildConfig) => required(decode(encode(c).slice('#build/list/'.length)))
const odd = { ...base, adapters: [{ key: 'a1', slot: 'case/odd1', id: cage.id }] }
const one = { ...base, cards: [{ key: 'c1', id: addCard.id, slot: 'PCI_E1' }] }
const place = (c: BuildConfig) => plan(run(c), references, c).plan
test('连续两个母位一起锁定，只拆本段的面板和隔条，单架接续后两架独立', () => {
  const c = reviseRack(odd, null, { id: slim.id, slot: 'case/odd3' })
  assert.deepEqual(link(c), c)
  const fit = run(c).fit
  assert.deepEqual(
    fit.storage.positions.filter((p) => p.external).map((p) => p.taken),
    ['a1', 'a1', 'a2'],
  )
  assert.equal(fit.storage.positions.filter((p) => p.rack).length, 9)
  assert.deepEqual([...storageHidden(fit)].sort(), ['cover0', 'cover1', 'cover2', 'rib1'])
  const p = place(c)
  assert.ok(p.bay != null)
  assert.equal(p.bay.length, 2)
  assert.deepEqual(required(p.bay[0]?.center).toArray(), [201, 71.35, 0])
  assert.ok(p.bay[0]?.rot != null)
  assert.ok(new Vector3(0, 1, 0).applyQuaternion(p.bay[0].rot).distanceTo(new Vector3(-1, 0, 0)) < 1e-7)
  assert.equal(required(place(reviseRack(c, 'a1', null)).bay).length, 1)
})
test('未连续、跨列、固定横挡、深度不足以及重叠的最后一位都不占用空位', () => {
  const state = run(odd).fit.storage,
    spec = required(state.adapters[0]).spec
  const rows = state.positions.filter((p) => p.external)
  for (const patch of [
    { order: 4 },
    { stack: 'other' },
    { bridge: 'fixed' },
    { maxDepth: 164 },
    { external: false },
    { disabled: '支架冲突' },
  ]) {
    assert.ok(rows[0] && rows[1] && rows[2])
    const positions = [rows[0], { ...rows[1], ...patch }, rows[2]]
    assert.ok(rows[0] != null)
    assert.ok(rackReason(rows[0], spec, positions, 'a1'))
  }
  assert.ok(rows[2] != null)
  assert.ok(rackReason(rows[2], spec, rows))
  const blocked = reviseRack(odd, null, { id: cage.id, slot: 'case/odd2' })
  assert.match(required(run(blocked).fit.storage.adapters[1]?.reason), /占用/)
  assert.equal(
    required(run(blocked).fit.storage.positions.find((p) => p.id === 'case/odd3')).taken,
    undefined,
  )
  assert.equal(required(place(blocked).bay).length, 1)
})
test('托架按分区接受协议，供电、主机和机械安装不是同一判据', () => {
  const slot = (i: number) => 'rack/a1/' + i
  const c = addDrives(odd, run(odd).fit.storage, row(index, 'drive', 'p5800x'), [slot(1), slot(4)])
  assert.equal(addDrives(c, run(c).fit.storage, row(index, 'drive', 'p5800x'), [slot(7)]), c)
  const result = run(link(c)),
    state = result.fit.storage
  assert.ok(state.banks[0] != null)
  assert.equal(state.banks[0].lanes, 8)
  assert.equal(state.banks[0].shortage, true)
  assert.equal(required(state.budget.find((b) => b.label === 'EPS8 背板供电')).used, 2)
  assert.equal(exportDrives(result).filter((r) => r.role === '光驱扩展').length, 1)
  assert.equal(required(place(c).second).length, 2)
  assert.deepEqual(
    required(reviseRack(c, 'a1', null).disks).map((d) => d.slot),
    ['pending', 'pending'],
  )
})
test('非对称 E1.S 以连接舌对位，超厚盘和 E3.S 不进入 E1.S 托盘', () => {
  const c = reviseRack(base, null, { id: slim.id, slot: 'case/odd3' }),
    state = run(c).fit.storage
  const mount = (row: InventoryRow<'drive'>) => addDrives(c, state, row, ['rack/a1/1'])
  assert.equal(mount(row(index, 'drive', 'p5801x')), c)
  assert.equal(
    mount({ id: 'e3', name: 'E3.S', brand: 'Test', role: 'drive', info: { form: 'E3.S', height: 7.5 } }),
    c,
  )
  const p = place(mount(row(index, 'drive', local.id)))
  assert.ok(p.second != null)
  assert.ok(required(p.second[0]?.datum).distanceTo(new Vector3(...local.rig.info.dock.at)) < 1e-6)
  assert.ok(p.bay != null)
  const bay = required(p.bay[0])
  assert.ok(bay.datum && bay.rot && bay.center)
  const expected = new Vector3(-10, 42, 0).sub(bay.datum).applyQuaternion(bay.rot).add(bay.center)
  assert.ok(required(p.second[0]?.center).distanceTo(expected) < 1e-6)
  assert.ok(p.second[0]?.rot != null)
  assert.ok(new Vector3(-1, 0, 0).applyQuaternion(p.second[0].rot).distanceTo(new Vector3(-1, 0, 0)) < 1e-6)
})
test('显卡厚度保留相邻挡位，×1 不能装 ×4，剩余插槽可以降带宽', () => {
  const c = { ...one, gpu: 'pro6000' }
  for (const slot of ['PCI_E1', 'TWO', 'THREE'])
    assert.ok(required(run(reviseCard(c, 'c1', { id: addCard.id, slot })).fit.expansion.cards[0]).reason)
  const next = reviseCard(c, 'c1', { id: addCard.id }),
    fit = run(next).fit
  assert.ok(fit.expansion.cards[0] != null)
  assert.equal(required(fit.expansion.cards[0]?.socket).id, 'FOUR')
  assert.equal(required(required(place(next).aic)[0]).first, 3)
  assert.equal(required(exportCards(fit)[0]).slot, 'FOUR')
  assert.ok(required(fit.expansion.cards[0]?.link).includes('×2'))
})
test('同卡背部选盘后两个正面槽降为 ×2，移除恢复，不影响另一张卡或主板', () => {
  const c = reviseCard(one, null, { id: addCard.id, slot: 'TWO' })
  const d1 = addDrives(c, run(c).fit.storage, row(index, 'drive', d), ['card/c1/1', 'card/c1/3', 'card/c2/1'])
  const d2 = addDrives(d1, run(d1).fit.storage, row(index, 'drive', d), ['card/c1/2'])
  const linkOf = (c: BuildConfig) =>
    run(link(c))
      .fit.storage.units.slice(1)
      .map((u) => required(u.link).match(/×(\d+)/)?.[1])
  assert.deepEqual(linkOf(d2), ['2', '2', '4', '2'])
  assert.deepEqual(linkOf(d1), ['4', '4', '4'])
  assert.ok(d2.disks != null)
  assert.deepEqual(linkOf({ ...d2, disks: d2.disks.slice().reverse() }), ['2', '4', '2', '2'])
  assert.equal(required(place(d2).aic?.[0]?.hide)[0], 'sample1')
  const after = reviseCard(link(d2), 'c1', null)
  assert.ok(after.disks != null)
  assert.deepEqual(
    after.disks.map((d) => d.slot),
    ['pending', 'pending', 'card/c2/1', 'pending'],
  )
  assert.equal(after.driveSlot, required(frame.slots?.[0]).name)
  assert.equal(
    cardList(
      sanitize({
        cards: [
          ['c3', '../../disk'],
          ['c4', 'x'],
          ['c4', 'z'],
        ],
      }),
    ).length,
    1,
  )
})
