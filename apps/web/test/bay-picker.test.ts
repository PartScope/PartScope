import type { RigFields, BayInfo, CardDrive } from '@partscope/fit/types'
import type { BayUnits, BayCatalog } from '../src/features/atlas/bay-picker.ts'
import { sku } from './fixtures/hardware.ts'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { category } from '@partscope/fit/inventory'
import { localKey } from '@partscope/fit/selection'
import { trayPose } from '@partscope/fit/expansion-pose'
import { cardDriveSeat, mountedCardTray, mismatch } from '@partscope/fit/storage'
import {
  bayCatalog,
  installedBay,
  bayItems,
  editBay,
  bayStorageKey,
  loadBay,
  saveBay,
  bayBanks,
  locateTray,
} from '../src/features/atlas/bay-picker.ts'

const product = <I extends RigFields>(kind: (typeof category)[number], id: string, info: I) =>
  sku(category.indexOf(kind), id, info)
const drive = (id: string, form = 'U.2', height = 15, depth = 100) =>
  product('drive', id, { form, height, size: [69.85, depth, height] })
const choices = [
  drive('a'),
  drive('b'),
  drive('c', 'SATA', 7),
  drive('too-high', 'SATA', 17),
  drive('too-deep', 'SATA', 7, 106),
]
function cage(id = 'rack') {
  const seats = [1, 2, 3, 4].map<BayInfo['trays'][number]>((n) => ({
    id: 't' + n,
    label: '位 ' + n,
    members: ['handle-' + n],
    at: [n * 25, 0, 0],
    along: [1, 0, 0],
    normal: [0, 0, 1],
    bank: 'shared',
    maxHeight: 15,
    maxDepth: 101,
    bus: n < 3 ? ['SATA', 'U.2'] : ['SATA'],
  }))
  return product('bay', id, {
    span: 2,
    output: '2.5',
    trays: seats,
    banks: [{ id: 'shared', label: '总线 A', lanes: 4 }],
  })
}
function cardSeat(id = 'cn1'): CardDrive {
  return {
    id,
    formats: ['E1.S', 'E3.S'],
    dock: [13, 24, 35],
    at: [13, 24, 35],
    normal: [0, 0, 1],
    along: [0, 1, 0],
    normalByForm: { 'E1.S': [0, 0, -1] },
    alongByForm: { 'E1.S': [0, -1, 0] },
    hide: ['blank'],
    hideByForm: { 'E1.S': ['lid', 'short'], 'E3.S': ['long'] },
    noteByForm: { 'E1.S': 'Remove cover' },
    note: 'Check length',
    heightsByForm: { 'E1.S': [15], 'E3.S': [7.5] },
    bus: ['E1.S', 'E3.S'],
    maxDepth: 119,
    maxHeight: 15,
  }
}
const edsff = (id: string, form: string, height: number, length: number) =>
  product('drive', id, {
    form,
    height,
    length,
    size: [length, 37, height],
    dock: { at: [-58, 4, 3], out: [-1, 0, 0], up: [0, 0, 1] },
  })
const drives = [
  edsff('thin', 'E1.S', 9.5, 118),
  edsff('long', 'E1.S', 15, 120),
  edsff('a', 'E1.S', 15, 119),
  edsff('b', 'E3.S', 7.5, 112.75),
  drive('nodock', 'E1.S', 15, 119),
  drive('wrong', 'U.2', 15),
]
const card = (...drives: CardDrive[]) => product('aic', 'host', { drives })

test('图鉴将共用 EDSFF 接口视为单盘位，沿用装机台的盘厚、盘深、协议与定位要求', () => {
  const t = cardSeat()
  const m2: CardDrive = { id: 'm2', formats: ['2280'], at: [0, 0, 0] }
  assert.equal(bayCatalog(card(m2), drives), null)
  const invalid = card({ ...t })
  Object.assign(required(invalid.rig.info.drives[0]), { dock: [5] })
  assert.equal(bayCatalog(invalid, drives), null)
  assert.equal(bayCatalog(card(t, cardSeat('CN1')), drives), null)
  const c = bayCatalog(card(m2, t), drives)
  assert.ok(c != null)
  assert.equal(c.seats.length, 1)
  assert.deepEqual(bayBanks(c, []), [])
  const [first] = c.seats
  const builder = { id: 'slot1', ...cardDriveSeat(t, 'slot1') }
  for (const product of drives) {
    const reason = mismatch(builder, product.rig.info)
    assert.equal(
      required(first).compatible.some((r) => r.id === product.id),
      !reason,
      product.id,
    )
    assert.equal(required(first).excluded.find((x) => x.row.id === product.id)?.reason, reason)
  }
  assert.deepEqual(
    required(first).compatible.map((r) => r.id),
    ['a', 'b'],
  )
  assert.equal(
    required(required(bayCatalog(card({ ...t, disabled: 'blocked' }), drives)).seats[0]).compatible.length,
    0,
  )
  assert.equal(required(locateTray(c, 'CN1')).key, 'cn1')
})

test('同一扩展卡换盘同步切换轴向、盖板和提示，卸盘与重载不串位', () => {
  const t = cardSeat(),
    c = bayCatalog(card(t, cardSeat('cn2')), drives)
  const update = (units: BayUnits, drive?: string, tray = 'cn1') =>
    installedBay(c, editBay(c, units, { type: drive ? 'insert' : 'remove', tray, drive }))
  const first = update([], 'a')
  const pose = trayPose(required(first[0]).tray, required(first[0]).row.info)
  assert.ok(pose != null)
  assert.deepEqual(pose.center.toArray(), t.dock)
  assert.ok(pose.datum != null)
  assert.deepEqual(pose.datum.toArray(), required(required(first[0]).row.info.dock).at)
  assert.deepEqual(required(first[0]).tray, mountedCardTray(t, 'E1.S'))
  assert.deepEqual(required(first[0]).tray.hide, ['blank', 'lid', 'short'])
  assert.deepEqual(required(first[0]).tray.normal, [0, 0, -1])
  assert.deepEqual(required(first[0]).tray.along, [0, -1, 0])
  assert.equal(required(first[0]).tray.note, 'Remove cover')
  const both = update(first, 'a', 'cn2')
  const next = update(both, 'b')
  assert.deepEqual(bayItems(next), [
    { tray: 'cn1', drive: 'b' },
    { tray: 'cn2', drive: 'a' },
  ])
  assert.deepEqual(required(next[0]).tray.hide, ['blank', 'long'])
  assert.equal(required(next[0]).tray.note, 'Check length')
  assert.deepEqual(required(next[0]).tray.normal, t.normal)
  assert.deepEqual(required(next[0]).tray.along, t.along)
  assert.deepEqual(required(next[1]).tray, required(both[1]).tray)
  assert.deepEqual(bayItems(update(next, 'thin')), bayItems(next))
  assert.deepEqual(bayItems(update(next)), [{ tray: 'cn2', drive: 'a' }])
  const restored = installedBay(c, [...bayItems(next), ...bayItems(first)])
  assert.deepEqual(bayItems(restored), bayItems(next))
  assert.ok(c != null)
  assert.deepEqual(required(c.seats[0]).tray, t)
})

const catalog = bayCatalog(cage(), choices)
const change = (
  units: BayUnits,
  type: Parameters<typeof editBay>[2]['type'],
  tray?: string,
  drive?: string,
) => installedBay(catalog, editBay(catalog, units, { type, tray, drive }))
const keys = (units: BayUnits) => units.map((u) => [u.tray.id, u.row.id])
test('图鉴选盘只接受有效盘笼，按托盘或把手分件定位，沿用盘深、厚度和协议约束', () => {
  assert.ok(choices[0] != null)
  assert.equal(bayCatalog(choices[0], choices), null)
  const duplicate = cage()
  required(duplicate.rig.info.trays[1]).id = 't1'
  assert.equal(bayCatalog(duplicate, choices), null)
  assert.equal(required(locateTray(catalog, 'HANDLE-2')).key, 't2')
  assert.equal(required(locateTray(catalog, 'T2')).index, 1)
  assert.equal(locateTray(catalog, 'unknown'), undefined)
  const reject = (seat: BayCatalog['seats'][number] | undefined, id: string) =>
    required(required(seat).excluded.find((v) => v.row.id === id)).reason
  assert.ok(catalog != null)
  assert.match(reject(catalog.seats[0], 'too-high'), /限高/)
  assert.match(reject(catalog.seats[0], 'too-deep'), /限深/)
  assert.match(reject(catalog.seats[2], 'a'), /SATA.*U\.2/)
  assert.ok(required(catalog.seats[2]).compatible.some((r) => !r.product && r.info.form === 'SATA'))
})
test('每个托盘只保留一块盘，替换不影响邻位，不兼容操作不覆盖原选择', () => {
  let units = change([], 'insert', 't1', 'a')
  units = change(units, 'insert', 't3', 'c')
  units = change(units, 'insert', 't1', 'b')
  assert.deepEqual(keys(units), [
    ['t1', 'b'],
    ['t3', 'c'],
  ])
  assert.deepEqual(keys(change(units, 'insert', 't3', 'a')), keys(units))
  assert.deepEqual(keys(change(units, 'remove', 't1')), [['t3', 'c']])
  assert.deepEqual(keys(change(units, 'clear')), [])
})
test('同款填充跳过不兼容位和已有盘，保留多型号与各自分件，背板通道单列核对', () => {
  let units = change([], 'insert', 't1', 'a')
  units = change(units, 'fill', 't1')
  assert.deepEqual(keys(units), [
    ['t1', 'a'],
    ['t2', 'a'],
  ])
  const [bank] = bayBanks(catalog, units)
  assert.ok(bank != null)
  assert.equal(bank.shortage, true)
  assert.equal(bank.lanes, 8)
  assert.equal(bank.max, 4)
  const first = required(units[0])
  assert.equal('link' in first ? first.link : undefined, undefined)
  units = change(units, 'insert', 't4', 'c')
  units = change(units, 'fill', 't4')
  assert.deepEqual(keys(units), [
    ['t1', 'a'],
    ['t2', 'a'],
    ['t3', 'c'],
    ['t4', 'c'],
  ])
  assert.deepEqual(keys(change(units, 'fill', 't1')), keys(units))
  assert.deepEqual(keys(change([], 'fill', 't1')), [])
})
test('图鉴按笼单独持久化，恢复时剔除重复、缺失及不适配盘，装机台键保持原值', () => {
  const map = new Map([[localKey, 'draft']])
  const area = {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => map.set(k, v),
    removeItem: (k: string) => map.delete(k),
  }
  const entries = bayItems(change([], 'insert', 't1', 'a'))
  assert.ok(catalog != null)
  assert.ok(saveBay(catalog.id, entries, area))
  assert.equal(map.size, 2)
  assert.deepEqual(loadBay('other', area), [])
  assert.deepEqual(loadBay(catalog.id, area), entries)
  assert.deepEqual(
    installedBay(catalog, [
      ...entries,
      ...entries,
      { tray: 't3', drive: 'a' },
      null,
      { tray: 't4', drive: 'missing' },
    ]).length,
    1,
  )
  const without = bayCatalog(cage(), choices.slice(1))
  assert.equal(installedBay(without, entries).length, 0)
  map.set(bayStorageKey(catalog.id), 'invalid json')
  assert.deepEqual(loadBay(catalog.id, area), [])
  assert.ok(saveBay(catalog.id, [], area))
  assert.equal(map.size, 1)
  assert.equal(map.get(localKey), 'draft')
  assert.equal(
    saveBay(catalog.id, entries, {
      setItem() {
        throw Error('blocked')
      },
    }),
    false,
  )
})
