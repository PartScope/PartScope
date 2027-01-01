import type { ProfileDrive } from '@partscope/fit/types'
import test from 'node:test'
import assert from 'node:assert/strict'
import { drivePoint } from '@partscope/renderer/boards/board'
test('M.2 竖卡的 22 mm 宽度沿 Z 轴，正面垂直于主板', () => {
  const v: ProfileDrive = {
    name: 'M2_1',
    key: 'm2',
    n: 1,
    part: 'slot',
    lengths: [80],
    cover: 'cover',
    origin: [160.75, 69.87, 43.17],
    axis: [0, 1],
    across: [0, 0, -1],
    normal: [-1, 0, 0],
  }
  assert.deepEqual(drivePoint(v, 80), [160.75, 149.87, 43.17])
  assert.deepEqual(drivePoint(v, 80, 11, 2), [158.75, 149.87, 32.17])
  assert.deepEqual(drivePoint(v, 0, -11), [160.75, 69.87, 54.17])
})
test('默认坐标与原板平行的 2280 遮罩保持原方向', () => {
  for (const [a, b] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    assert.ok(a != null)
    assert.ok(b != null)
    assert.deepEqual(
      drivePoint(
        {
          name: 'M2_1',
          key: 'm2',
          n: 1,
          part: 'slot',
          lengths: [80],
          cover: 'cover',
          axis: [a, b],
          origin: [1, 2, 4],
        },
        80,
        11,
        2,
      ),
      [1 + a * 80 - b * 11, 2 + b * 80 + a * 11, 6],
    )
  }
})
