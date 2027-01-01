import type { Bounds } from '@partscope/fit/types'
import { required } from './assertions.ts'
// node --test tests/power-clearance.ts
// Locked inputs exercise the same board/PSU mounts even as newer optical
// packages are installed. No catalog pointer or installation is modified.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { installedModel } from './installed-model.ts'
import { powerClearance } from '@partscope/fit/case-fit'
import { inventory } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'

const pinned = [
  'chassis/silverstone-flp02/1.0.1',
  'chassis/masterframe-400-mesh-gold/1.0.2',
  'chassis/formd-t1-reference/1.0.6',
  'chassis/lian-li-a4-h2o-x5/1.0.0',
  'board/rog-crosshair-x670e-gene/1.0.1',
  'board/mpg-z890i-edge-ti-wifi/1.0.2',
  'psu/corsair-sf1000/1.0.1',
  'psu/fsp-hydro-ti-pro-1000w/1.0.2',
  'psu/greatwall-k10/1.0.1',
  'cpu/ryzen-9-9950x3d2-dual-edition/1.0.1',
  'cpu/core-ultra-5-225f/1.0.1',
  'cooler/v8-ace-3dhp/1.0.2',
  'cooler/nh-c14s/1.0.3',
  'ram/kvr56u46bs8-16/1.0.2',
]
const idx = inventory(pinned.map((folder) => installedModel(folder)))
const side = {
  board: 'mpg-z890i-edge-ti-wifi',
  psu: 'corsair-sf1000',
  cpu: 'core-ultra-5-225f',
  memory: 'kvr56u46bs8-16',
  count: 2,
}
const lower = {
  board: 'rog-crosshair-x670e-gene',
  cpu: 'ryzen-9-9950x3d2-dual-edition',
  memory: 'kvr56u46bs8-16',
  count: 1,
  cooler: 'v8-ace-3dhp',
  chassis: 'silverstone-flp02',
  psu: 'fsp-hydro-ti-pro-1000w',
  psuMount: 'lower',
}
const rounded = (a: number[]) => a.map((x) => +x.toFixed(5))

test('下仓 ATX 电源和主板沿 Y 轴分离，重复的横向投影不构成干涉', () => {
  const r = evaluate(idx, lower),
    c = r.fit.case
  assert.ok(c != null)
  assert.equal(c.psuGap, 79.5)
  assert.equal(c.boardPsuGap, 79.5)
  assert.equal(c.psuGapAxis, 'y')
  assert.equal(c.boardPsuAxis, 'y')
  assert.equal(c.nearestPart, 'PCB')
  assert.deepEqual(rounded(c.origin), [-215.495, 180.5, -75.7])
  assert.ok(c.psu != null)
  assert.deepEqual(rounded(c.psu.center), [-147.995, -186, -1.5])
  assert.ok(c.boardPsuSpan != null)
  assert.deepEqual(c.boardPsuSpan.map(rounded), [
    [-144.245, -63.5, -75.7],
    [-144.245, -143, -75.7],
  ])
  assert.equal(r.unplaced.has('psu'), false)
  assert.equal(
    r.issues.some((q) => q.label === '预留供电线折弯空间'),
    false,
  )
  assert.ok(r.issues.some((q) => q.text.includes('垂直包围盒距离约 79.5 mm')))
})

test('T1 仍按右侧电源和已装竖卡计算，A4 移除竖卡后忽略它的附件', () => {
  const c = evaluate(idx, { ...side, chassis: 'formd-t1-reference', cooler: 'nh-c14s', coolerTurn: 2 }).fit
    .case
  assert.ok(c != null)
  assert.equal(c.boardPsuGap, 15)
  assert.equal(c.psuGap, 12.01)
  assert.equal(c.nearestPart, 'XP_TRIM')
  assert.equal(c.psuGapAxis, 'x')
  assert.ok(c.psu != null)
  assert.deepEqual(rounded(c.psu.center), [95.43, 40.13877, -33.4175])
  const a = evaluate(idx, { ...side, chassis: 'lian-li-a4-h2o-x5', omitCard: true }).fit.case
  assert.ok(a != null)
  assert.equal(a.boardPsuGap, 6.04)
  assert.equal(a.psuGap, 5.37)
  assert.equal(a.nearestPart, 'ATX_PWR1')
})

test('同一挂位按欧氏距离选择斜向最接近的附件，保留 PCB 单轴量规', () => {
  for (const psuMount of ['3b', '3b-outer'])
    for (const psu of ['fsp-hydro-ti-pro-1000w', 'greatwall-k10']) {
      const r = evaluate(idx, { ...side, chassis: 'masterframe-400-mesh-gold', psu, psuMount })
      const c = r.fit.case
      assert.ok(c != null)
      assert.equal(c.boardPsuGap, 78.1)
      assert.equal(c.boardPsuAxis, 'x')
      assert.equal(c.psuGapAxis, 'diagonal')
      assert.equal(c.psuGap, +Math.hypot(73, 3.195).toFixed(2))
      assert.equal(c.nearestPart, 'SATA1')
      assert.ok(r.issues.some((q) => q.text.includes('斜向包围盒距离约 73.07 mm')))
    }
})

test('只在三轴都有正重叠时给出重叠量，切面、左右、上下和斜向分离保持对称', () => {
  const a: Bounds = { min: [0, 0, 0], max: [10, 10, 10] }
  for (const [min, max, axis, distance, overlap] of [
    [[11, 1, 1], [21, 9, 9], 'x', 1, 0],
    [[-3, 3, 4], [-1, 5, 8], 'x', 1, 0],
    [[3, -5, 1], [5, -2, 6], 'y', 2, 0],
    [[2, 12, 1], [8, 17, 9], 'y', 2, 0],
    [[1, 1, 13], [9, 9, 17], 'z', 3, 0],
    [[13, 14, 1], [15, 17, 9], 'diagonal', 5, 0],
    [[13, 14, 22], [15, 17, 25], 'diagonal', 13, 0],
    [[10, 3, 2], [14, 8, 9], 'x', 0, 0],
    [[2, 9, 2], [7, 12, 8], 'y', 0, 1],
  ] as const) {
    const b: Bounds = { min: [...min], max: [...max] }
    const q = powerClearance(a, b),
      reverse = powerClearance(b, a)
    assert.equal(q.axis, axis)
    assert.equal(q.distance, distance)
    assert.equal(q.overlap, overlap)
    assert.deepEqual(q.span, reverse.span.slice().reverse())
    assert.equal(q.distance, reverse.distance)
    assert.equal(q.overlap, reverse.overlap)
    assert.ok(q.span[0] != null)
    assert.equal(Math.hypot(...q.span[0].map((x, i) => x - required(q.span[1][i]))), distance)
  }
})
