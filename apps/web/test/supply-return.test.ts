import { required } from './check.ts'
import type {
  Triple,
  Plug,
  MeasuredWire,
  Wire,
  TrayChannel,
  RoutingSpace,
  Barrier,
} from '@partscope/fit/types'
import test from 'node:test'
import assert from 'node:assert/strict'
import { solveFlexible } from '@partscope/fit/flex'

const lead: MeasuredWire = {
  owner: 'chassis',
  kind: 'wire',
  family: 'panel',
  id: 'switch',
  usage: 'chassis',
  chassisCircuit: 'PWR SW',
  termination: 'panel',
  from: [164, -2, 58],
  to: [10, -69, 0],
  fromStraight: 4,
  toStraight: 5,
  fromAxis: [0, 0, -1],
  toAxis: [0, 0, 1],
  radius: 1.35,
  length: 415,
  lengthMode: 'maximum',
  looseTail: true,
}

function run({ shift = 0, length = lead.length, mirror = 1, wall = false } = {}) {
  const min = mirror > 0 ? 30 : -155
  const max = min + 125
  const span: Barrier = {
    min: [min, -89, -23 + shift],
    max: [max, 11, 40 + shift],
    host: 'psu',
    label: 'PSU',
  }
  const channel: TrayChannel = { at: [92 * mirror, -28, -40 + shift], size: [60, 90, 27], depth: 27 }
  const room: RoutingSpace = {
    bounds: { min: [-170, -108, -66], max: [170, 112, 66] },
    obstacles: [span],
    tray: {
      anchors: [],
      passages: [],
      plane: -16 + shift,
      channel,
      channels: [channel],
      windows: [{ at: [10 * mirror, 45, -49 + shift], size: [20, 12, 19] }],
    },
  }
  if (wall) room.obstacles.push({ min: [min, -108, -66], max: [max, 112, -23 + shift], label: 'plate' })
  const move = ([x, y, z]: Triple, dz: number): Triple => [mirror * x, y, z + dz]
  const wire = { ...lead, length, from: move(lead.from, 0), to: move(lead.to, shift) }
  const { report, path } = required(solveFlexible([wire], room)[0])
  assert.ok(path?.getLength)
  assert.ok(report.ok)
  assert.ok(path.getLength() <= length)
  assert.ok(required(report.tightestRadius) >= lead.radius * 6 - 0.001)
  assert.deepEqual(path.getPoint(0).toArray(), wire.from)
  assert.ok(
    path
      .getPoint(1)
      .toArray()
      .every((x, i) => Math.abs(x - required(wire.to[i])) < 1e-5),
  )
  return path.getPoint(0.5).z
}

test('开关和主板夹着电源时，随电源安装面改变绕线深度，优先避开风口', () => {
  for (const shift of [-10, 0, 15]) {
    for (const mirror of [-1, 1]) assert.ok(run({ shift, mirror }) < -23 + shift - lead.radius)
  }
})

test('没有背部净空或线长不足时保留可接通的前侧路径', () => {
  assert.ok(run({ length: 230 }) > 40 + lead.radius)
  assert.ok(run({ wall: true }) > 40 + lead.radius)
})

function tails(cross: number): Wire[] {
  const commonPlug: Plug = {
    id: 'ATX',
    at: [0, 0, 0],
    axis: [0, 0, 1],
    size: [51, 10],
    up: [0, 1, 0],
    depth: 16,
  }
  const tails = [-12, 12].map((x): Wire => ({
    kind: 'wire',
    id: 'ATX ' + x,
    family: 'atx',
    bundle: 'pair',
    from: [x, 0, 91],
    to: [x, 0, 16],
    fromAxis: [0, 0, -1],
    toAxis: [0, 0, 1],
    commonPlug,
    radius: 4,
    length: 75,
  }))
  return [
    ...tails,
    {
      kind: 'wire',
      id: 'EPS',
      family: 'eps',
      from: [cross, -35, 8],
      to: [cross, 35, 8],
      fromAxis: [0, 1, 0],
      toAxis: [0, -1, 0],
      radius: 1,
      length: 70,
    },
  ]
}

test('分离包络保留共用插头的两支线，拒绝从 24 针插头末端穿过的横线', () => {
  const status = (x: number) => solveFlexible(tails(x), { separateWires: true }).map((row) => row.report.ok)
  for (const sign of [-1, 1]) {
    assert.deepEqual(status(sign * 21), [true, true, false])
    assert.deepEqual(status(sign * 29), [true, true, true])
  }
})
