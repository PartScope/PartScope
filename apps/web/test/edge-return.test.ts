import type { CableTray, Triple, Wire, Barrier, RoutingSpace } from '@partscope/fit/types'
import { required } from './check.ts'
// Compact geometry fixture only. No package IDs, port-name lookup or film data.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4 } from 'three'
import { solveFlexible } from '@partscope/fit/flex'
const tray: CableTray = {
  channels: [],
  anchors: [],
  passages: [],
  plane: -74,
  channel: { at: [-62, 127, -100.5], depth: 27, size: [150, 34, 27] },
  windows: [{ at: [-103, 149, -78], size: [86, 18, 66] }],
}
function area(at: Triple, half: Triple) {
  const m = new Matrix4().makeTranslation(...at)
  return { half, frame: m.toArray(), inverse: m.invert().toArray() }
}
const patterns = [
  {
    id: 'top',
    family: 'eps',
    via: [
      area([21, 41, -102], [23, 74, 13]),
      area([-62, 127, -100.5], [75, 17, 13.5]),
      area([-103, 149, -78], [43, 9, 33]),
    ],
  },
]
const obstacles = (
  [
    [
      [-180, 112.8, -32.5],
      [180, 148, 87.5],
    ],
    [
      [-119, 84, -65],
      [-62, 117, -44],
    ],
    [
      [-115, -21, -62],
      [-32, 66, -26],
    ],
    [
      [-200, -130, -76],
      [43, 114, -74],
    ],
    [
      [-200, 118, -83],
      [43, 134, -82],
    ],
    [
      [47.5, -42.8, -116],
      [197.5, 107.2, -30],
    ],
    [
      [-208, -86.2, -64.4],
      [34.4, -46.2, 47.6],
    ],
    [
      [55, -121, -83],
      [67, -48, -74],
    ],
  ] satisfies [Triple, Triple][]
).map(([min, max]) => ({ min, max, label: 'fixture' }))
const space: RoutingSpace = {
  tray,
  patterns,
  obstacles,
  bounds: { min: [-236, -174, -128], max: [236, 187, 127] },
}
const pair = [0, 1].map((i): Wire => ({
  id: String(i),
  kind: 'wire',
  family: 'eps',
  lengthMode: 'maximum',
  radius: 3.7,
  length: 665,
  from: [91 + i * 20, -61.6, -74],
  fromAxis: [0, -1, 0],
  fromStraight: 12,
  to: [-150 + i * 21, 109.24, -45.43],
  toAxis: [0, 0, 1],
  toStraight: 4,
}))
test('两条 EPS 可分层绕到托盘上窗，共用窗口且保持顶排净距', () => {
  const runs = solveFlexible(pair, space)
  for (const { report: r, path } of runs) {
    assert.ok(r.ok && r.advice?.used)
    assert.ok(r.backRun != null)
    assert.ok(r.backRun > 290 && Number.isFinite(r.clearance) && required(r.clearance) >= 0)
    assert.equal(r.separation, null)
    assert.ok(r.minBendRadius != null)
    assert.ok(r.tightestRadius != null)
    assert.ok(r.tightestRadius >= r.minBendRadius && required(r.length) <= required(r.lengthLimit))
    assert.ok(path != null)
    assert.ok(required(path.pieces.at(-1)).end - required(path.pieces.at(-1)).start >= 4 - 1e-6)
  }
})
test('上窗受堵或线材过短时不命中背线建议', () => {
  const obstruction: Barrier = { min: [-146, 140, -111], max: [-60, 158, -45], label: 'closed' }
  const blocked = solveFlexible(pair, { ...space, obstacles: [...obstacles, obstruction] })
  assert.ok(blocked.every((r) => !r.report.advice?.used))
  const short = solveFlexible(
    pair.map((h) => ({ ...h, length: 220 })),
    space,
  )
  assert.ok(short.every((r) => !r.report.ok && !r.path))
})
