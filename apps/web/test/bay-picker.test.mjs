import test from 'node:test'
import assert from 'node:assert/strict'
import { category } from '@partscope/fit/inventory'
import { localKey } from '@partscope/fit/selection'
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
} from '../src/features/atlas/bay-picker.js'

const product = (kind, id, info) => ({
  type: category.indexOf(kind),
  id,
  name: id,
  brand: 'Mock',
  rig: { info },
})
const drive = (id, form = 'U.2', height = 15, depth = 100) =>
  product('drive', id, { form, height, size: [69.85, depth, height] })
const choices = [
  drive('a'),
  drive('b'),
  drive('c', 'SATA', 7),
  drive('too-high', 'SATA', 17),
  drive('too-deep', 'SATA', 7, 106),
]
function cage(id = 'rack') {
  const seats = [1, 2, 3, 4].map((n) => ({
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
const catalog = bayCatalog(cage(), choices)
const change = (units, type, tray, drive) =>
  installedBay(catalog, editBay(catalog, units, { type, tray, drive }))
const keys = (units) => units.map((u) => [u.tray.id, u.row.id])
test('图鉴选盘只接受有效盘笼，按托盘或把手分件定位，沿用盘深、厚度和协议约束', () => {
  assert.equal(bayCatalog(choices[0], choices), null)
  const duplicate = cage()
  duplicate.rig.info.trays[1].id = 't1'
  assert.equal(bayCatalog(duplicate, choices), null)
  assert.equal(locateTray(catalog, 'HANDLE-2').key, 't2')
  assert.equal(locateTray(catalog, 'T2').index, 1)
  assert.equal(locateTray(catalog, 'unknown'), undefined)
  const reject = (seat, id) => seat.excluded.find((v) => v.row.id === id)?.reason
  assert.match(reject(catalog.seats[0], 'too-high'), /限高/)
  assert.match(reject(catalog.seats[0], 'too-deep'), /限深/)
  assert.match(reject(catalog.seats[2], 'a'), /SATA.*U\.2/)
  assert.ok(catalog.seats[2].compatible.some((r) => !r.product && r.info.form === 'SATA'))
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
  assert.equal(bank.shortage, true)
  assert.equal(bank.lanes, 8)
  assert.equal(bank.max, 4)
  assert.equal(units[0].link, undefined)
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
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => map.set(k, v),
    removeItem: (k) => map.delete(k),
  }
  const entries = bayItems(change([], 'insert', 't1', 'a'))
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
