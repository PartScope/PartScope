import { row } from './fixtures/hardware.ts'
import { required } from './check.ts'
import type { BuildConfig } from '@partscope/fit/types'
import test from 'node:test'
import assert from 'node:assert/strict'
import products from '../src/platform/data.ts'
import { inventory } from '@partscope/fit/inventory'
import { decode, encode, evaluate, replace, sanitize } from '@partscope/fit/selection'
import {
  addDrives,
  reassignDrives,
  carriers,
  diskLimit,
  driveList,
  exportDrives,
  mismatch,
  pinStorage,
  rackReason,
  reviseDisk,
  reviseRack,
  storageHidden,
} from '@partscope/fit/storage'

const index = inventory(products)
const board = 'mpg-z890i-edge-ti-wifi',
  drive = 's990-2tb-bare',
  ssd = 'sata-870-evo-1t',
  hdd = 'sata-st2000dm008'
const base = { board, drive, chassis: 'define7', psu: 'corsair-sf1000' }
const run = (c: BuildConfig) => evaluate(index, c)
const state = (c: BuildConfig) => run(c).fit.storage
const seat = (c: BuildConfig, id: string) => state(c).positions.find((q) => q.id === id)
const add = (c: BuildConfig, id: string, ...slots: string[]) =>
  addDrives(c, state(c), row(index, 'drive', id), slots)
const share = (c: BuildConfig) => required(decode(encode(c).slice('#build/list/'.length)))
const metrics = (c: BuildConfig) =>
  Object.fromEntries(state(c).budget.map((m) => [m.label, [m.used, m.max, m.level]]))

test('旧 second 链接保留，系统盘和相同型号扩展盘各有独立安装位与导出行', () => {
  const old = { ...base, second: drive, secondSlot: 'M2_3' }
  assert.deepEqual(share(old), old)
  assert.equal(required(seat(old, 'M2_3')).taken, 'd1')
  const c = add(old, drive, 'M2_2', 'M2_4')
  assert.deepEqual(
    state(c).units.map((u) => u.position),
    ['M2_1', 'M2_3', 'M2_2', 'M2_4'],
  )
  assert.deepEqual(share(c), sanitize(c))
  assert.equal(required(seat(c, 'M2_4')).group, 'rack')
  assert.equal(required(seat(c, 'M2_3')).group, 'board')
  assert.deepEqual(required(run(c).fit.extension).uses, ['second'])
  const exported = exportDrives(run(c))
  assert.deepEqual(
    exported.map((u) => u.instance),
    ['system', 'd1', 'd2', 'd3'],
  )
  assert.deepEqual(
    exported.map((u) => u.installed),
    [true, true, true, true],
  )
  assert.equal(new Set(exported.map((u) => u.slot)).size, 4)
  const off = run({ ...c, omitCard: true })
  assert.ok(off.fit.storage.units[3]?.reason)
  assert.ok(
    off.fit.storage.units[3].reason.includes('竖卡') || off.fit.storage.units[3].reason.includes('XPANDER'),
  )
  assert.equal(off.fit.storage.units.filter((u) => u.position).length, 3)
  assert.ok(!off.unplaced.has('second'))
  assert.deepEqual(
    exportDrives(off).map((u) => u.installed),
    [true, true, true, false],
  )
  assert.deepEqual(
    driveList(reviseDisk(c, 'd2', null)).map((u) => u.key),
    ['d1', 'd3'],
  )
})

test('批量添加要么全部装入空位，要么不改清单，最后一块也参与 USB4 和通道共享', () => {
  const b = { ...base, board: 'edition-20', driveSlot: 'M.2_1' }
  for (const slots of [['M.2_1', 'M.2_2'], ['M.2_2', 'M.2_2'], ['M.2_2', 'unregistered'], ['case/tray1']])
    assert.equal(add(b, drive, ...slots), b)
  const c = add(b, drive, 'M.2_3', 'M.2_4', 'M.2_5', 'M.2_2')
  assert.equal(state(c).units.length, 5)
  assert.equal(required(state(c).units.at(-1)).link, 'Gen4 ×2')
  assert.equal(required(state({ ...c, fullM2: true }).units.at(-1)).link, 'Gen4 ×4')
  assert.ok(run(c).issues.some((i) => i.text.includes('ASM58012')))
  const p = structuredClone(required(index.lookup.get('edition-20')).product)
  assert.ok(p?.rig?.info != null)
  p.rig.info.gpuShare = ['M.2_2']
  assert.equal(evaluate(inventory([p, required(row(index, 'drive', drive).product)]), c).fit.pegWidth, 8)
  assert.equal(run(c).fit.pegWidth, 16)
})

test('单独使用共享组中未标注带宽的盘位时，提示关联实际占用的盘', () => {
  const board = 'edition-20'
  const copy = structuredClone(index)
  const row = copy.lookup.get(board)
  assert.ok(row?.role === 'board')
  row.info.gpuShare = ['M.2_2']
  row.info.rules = { frame: {}, ...row.info.rules, uncertainWidthIfAlone: 'M.2_3' }
  const primary = { board, drive, driveSlot: 'M.2_1' }
  for (const [role, config] of [
    ['drive', { ...primary, driveSlot: 'M.2_3' }],
    ['second', add(primary, drive, 'M.2_3')],
  ] as const) {
    const { fit, issues } = evaluate(copy, config)
    assert.equal(fit.pegWidth, null)
    assert.deepEqual(issues.find((i) => i.label === '核对主槽协商宽度')?.keys, ['board', 'gpu', role])
  }
  assert.equal(evaluate(copy, primary).fit.pegWidth, 16)
  assert.equal(evaluate(copy, add(primary, drive, 'M.2_2', 'M.2_3')).fit.pegWidth, 8)
})

test('3.5 兼容托架只能直装一盘或一个转接架，上下层限高分别检查', () => {
  let c = add(base, hdd, 'case/tray1')
  assert.equal(add(c, ssd, 'case/tray1'), c)
  const again = reviseRack(c, null, { id: 'dual25', slot: 'case/tray1' })
  assert.ok(required(state(again).units[1]).reason)
  assert.equal(required(seat(again, 'case/tray1')).taken, 'a1')
  c = reviseRack(base, null, { id: 'dual25', slot: 'case/tray1' })
  const upper = seat(c, 'rack/a1/1'),
    lower = seat(c, 'rack/a1/2')
  assert.ok(upper != null)
  assert.ok(lower != null)
  assert.deepEqual([upper.maxHeight, lower.maxHeight], [9.5, 12.7])
  assert.ok(mismatch(upper, { form: 'SATA', height: 10 }))
  assert.equal(mismatch(lower, { form: 'SATA', height: 10 }), undefined)
  assert.ok(mismatch(lower, { form: 'U.2', height: 9 }))
  assert.ok(
    rackReason(
      { id: 'case/tray1', label: 'Tray', group: 'case', formats: ['3.5'], side: false },
      carriers.find((a) => a.id === 'dual25'),
    ),
  )
  c = add(c, ssd, upper.id, lower.id)
  assert.equal(exportDrives(run(c)).length, 4)
  assert.deepEqual(metrics(c)['SATA 供电'], [2, 8, 'note'])
  const moved = reviseRack(c, 'a1', { id: 'dual25', slot: 'case/tray4' })
  assert.equal(required(seat(moved, upper.id)).taken, 'd1')
  assert.equal(required(seat(moved, 'case/tray1')).taken, undefined)
  const detached = reviseRack(moved, 'a1', null)
  assert.ok(driveList(detached).every((d) => d.slot === 'pending'))
  const readd = reviseRack(detached, null, { id: 'single25', slot: 'case/tray1' })
  assert.equal(required(seat(readd, upper.id)).taken, undefined)
  assert.equal(seat(readd, lower.id), undefined)
  assert.ok(required(state(readd).units[1]).reason)
  assert.equal(required(seat(reviseDisk(readd, 'd1', { id: ssd, slot: upper.id }), upper.id)).taken, 'd1')
})
test('5.25 光驱位盘笼消费一个母位和两路大 4 针，四块盘分别需要主机数据口', () => {
  const c = reviseRack(base, null, { id: 'cage4', slot: 'case/odd1' })
  assert.ok(
    rackReason(
      { ...required(seat(c, 'case/odd1')), maxDepth: 168 },
      carriers.find((a) => a.id === 'cage4'),
    ),
  )
  const keys = Array.from({ length: 4 }, (_, n) => 'rack/a1/' + (n + 1))
  const all = add(c, ssd, ...keys)
  assert.deepEqual(metrics(all), { 'SATA 数据': [4, 2, 'bad'], '大 4 针供电': [2, 3, 'note'] })
  assert.equal(required(metrics({ ...all, omitCard: true })['SATA 数据'])[1], 0)
  assert.deepEqual(
    state(share(all))
      .units.slice(1)
      .map((i) => i.position),
    keys,
  )
  assert.equal(required(exportDrives(run(all)).at(-1)).role, '盘位转接件')
  assert.equal(add(c, 'p5800x', required(keys[0])), c)
  const other = replace(all, 'chassis', 'northxl')
  assert.ok(required(state(other).adapters[0]).reason)
  assert.equal(state(other).units.filter((u) => u.position).length, 1)
  assert.equal(state(replace(other, 'chassis', 'define7')).units.filter((u) => u.position).length, 5)
})
test('自动分配从独立托架开始，U.2 只借机械位置，缺失包也可以单独移除', () => {
  const c = sanitize({
    ...base,
    disks: [{ id: 'p5800x' }, { id: ssd }, { id: hdd }, { id: 'no-such-drive' }],
  })
  const m = state(c)
  assert.deepEqual(
    m.units
      .slice(1, 4)
      .map((d) => d.position)
      .sort(),
    ['case/ssd1', 'case/ssd2', 'case/tray1'],
  )
  assert.equal(required(metrics(c)['SATA 数据'])[0], 2)
  assert.ok(m.units[1]?.link != null)
  assert.match(m.units[1].link, /U\.2/)
  assert.ok(m.units[4]?.reason != null)
  assert.match(m.units[4].reason, /no-such-drive/)
  assert.equal(driveList(reviseDisk(c, 'd4', null)).length, 3)
  const fixed = pinStorage(c, m)
  assert.ok(m.units[0] != null)
  assert.equal(fixed.driveSlot, m.units[0].position)
  assert.ok(m.units[2] != null)
  assert.equal(required(driveList(fixed)[1]).slot, m.units[2].position)
  assert.equal(required(state(sanitize({ ...base, disks: [{ id: 'p5801x' }] })).units[1]).position, undefined)
})
test('风扇或冷排占用的盘位不可复用，移除盘后支架复原', () => {
  const machine = structuredClone(row(index, 'chassis', 'define7'))
  assert.ok(machine != null)
  const bay = required(machine.info.storage?.bays[0])
  bay.fanSlots = ['test-fan']
  bay.placements = {
    '2.5': {
      owner: 'disk-rail',
      at: [10, 20, 30],
      normal: [0, 1, 0],
      along: [1, 0, 0],
      show: ['disk-rail'],
      hide: ['fan-rail'],
    },
  }
  const custom = { ...index, lookup: new Map(index.lookup), groups: { ...index.groups, chassis: [machine] } }
  custom.lookup.set(machine.id, machine)
  const c = sanitize({ ...base, disks: [{ id: ssd, slot: 'case/tray1' }] })
  const storage = (v: BuildConfig) => evaluate(custom, v).fit
  assert.deepEqual([...storageHidden(storage(c))], ['fan-rail'])
  assert.deepEqual([...storageHidden(storage(base))], ['disk-rail'])
  const mixed = evaluate(custom, { ...c, fan: 'test', fanSlot: 'test-fan' })
  assert.ok(
    mixed.issues.some((i) => i.keys.includes('fan') && i.keys.includes('second') && i.level === 'bad'),
  )
  assert.ok(mixed.fit.storage.units[1] != null)
  assert.ok(!mixed.fit.storage.units[1].place)
})
test('共享配置限定实例数和槽位语法，重复键、重复后缀与未知字段不生效', () => {
  const invalid = sanitize({
    ...base,
    disks: [
      { key: 'd1', id: drive, slot: '../M2_2' },
      { key: 'd1', id: hdd },
      { key: 'a1', id: ssd },
      { key: 'd2', id: '<disk>' },
    ],
    adapters: [{ id: 'dual25', slot: 'rack/a1/1' }],
  })
  assert.deepEqual(invalid.disks, [{ id: drive, key: 'd1' }])
  assert.deepEqual(invalid.adapters, [{ id: 'dual25', key: 'a1' }])
  const c = {
    ...base,
    disks: Array.from({ length: 100 }, (_, i) => ({
      key: 'd' + (i + 1),
      id: 'x'.repeat(96),
      slot: 'case/' + 'y'.repeat(48),
    })),
  }
  assert.equal(required(required(share(c)).disks).length, diskLimit)
  assert.deepEqual(share(c), sanitize(c))
})
test('拆盘笼后先保留再显式重排，既有系统盘和端口不挪动', () => {
  const c = reviseRack({ ...base, second: drive, secondSlot: 'M2_3' }, null, {
    id: 'cage4',
    slot: 'case/odd1',
  })
  const full = add(c, ssd, ...[1, 2, 3, 4].map((i) => 'rack/a1/' + i))
  const saved = reviseRack(full, 'a1', null)
  assert.equal(state(saved).units.filter((t) => t.position).length, 2)
  const fixed = reassignDrives(saved, state(saved))
  assert.equal(fixed.count, 4)
  const layout = state(share(fixed.config))
  assert.deepEqual(
    layout.units.map((t) => t.position),
    ['M2_1', 'M2_3', 'case/ssd1', 'case/ssd2', 'case/tray1', 'case/tray2'],
  )
  assert.equal(reassignDrives(fixed.config, layout).config, fixed.config)
  assert.equal(required(state(saved).units[2]).choice.slot, 'pending')
  const partial = replace(saved, 'chassis', 'nr200')
  const chosen = reassignDrives(partial, state(partial))
  assert.equal(chosen.count, 3)
  assert.equal(state(chosen.config).units.filter((q) => q.reason).length, 1)
})
test('旧槽位字段不会占用已卸下的冷排或风扇，无安全紧固件时自动分配解释原因', () => {
  const custom = { ...index, lookup: new Map(index.lookup) }
  const machine = structuredClone(row(index, 'chassis', 'define7'))
  assert.ok(machine != null)
  required(machine.info.storage).bays.length = 1
  const tray = required(machine.info.storage?.bays[0])
  Object.assign(tray, {
    fanSlots: ['spare'],
    rails: ['unused'],
    placements: { '3.5': { fastener: { thread: '6-32 UNC', code: 'H', length: 6.48, stack: 2 } } },
  })
  custom.groups = { ...index.groups, chassis: [machine] }
  custom.lookup.set(machine.id, machine)
  const c = { ...base, fanSlot: 'spare', rail: 'unused', second: hdd }
  const st = evaluate(custom, c)
  assert.ok(!required(st.fit.storage.positions.at(-1)).disabled)
  assert.ok(st.fit.storage.units[1]?.reason != null)
  assert.match(st.fit.storage.units[1].reason, /4\.48.*3\.81/)
  assert.ok(st.issues.some((i) => i.level === 'bad' && i.url?.includes('100817550b')))
  assert.equal(
    required(
      mismatch(
        { id: 'case/tray1', label: 'Tray', group: 'case', formats: ['3.5'], maxDepth: 130 },
        row(index, 'drive', hdd).info,
      ),
    ).includes('限深'),
    true,
  )
})
