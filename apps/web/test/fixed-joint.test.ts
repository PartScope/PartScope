import { chassis, caseFit, evaluation, product } from './fixtures/hardware.ts'
import { boardFrame } from '@partscope/fit/placement'
import type { Triple, ProposedWire, BoardInfo, BoardHeader, RoutingWorld, Wire } from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { fanLeadLines } from '../../../packages/fit/src/fan-leads.ts'
import { solveFlexible } from '@partscope/fit/flex'
import { portMeasurements } from '@partscope/fit/installed-ports'

const extension = { size: [12.312, 8.026, 17.87], tolerance: 10 }
function request(
  extensionJoint?: { size?: number[]; tolerance?: number },
  alterations: { wireLength?: number } = {},
) {
  const lead = {
    at: [0, 0, 0] as Triple,
    axis: [0, 0, 1] as Triple,
    source: 'https://example.org/fan',
    pins: 4,
    wireLength: 10,
    extensionLength: 300,
    fromStraight: 4,
    toStraight: 7,
    minBendRadius: 10,
    amps: 0.13,
    extensionJoint,
    ...alterations,
  }
  const header = {
    type: 'pwm',
    id: 'CASE_FAN',
    usage: 'chassis',
    pins: 4,
    volts: 12,
    amps: 1,
    at: new Vector3(114, 0.36, 7.44264),
    seat: new Vector3(114, 0.36, 0),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, 1, 0),
  }
  const shell = chassis()
  shell.mounts.fans = [
    {
      id: 'f',
      owner: 'blade',
      label: 'F',
      size: 120,
      at: [0, 0, 0],
      into: [0, 0, 1],
      installed: ['blade'],
      lead,
    },
  ]
  const board: BoardInfo = {
    socket: 'AM5',
    w: 244,
    h: 244,
    headers: [
      {
        id: header.id,
        type: header.type,
        pins: header.pins,
        usage: header.usage,
        amps: header.amps,
        volts: header.volts,
        at: header.at.toArray(),
        out: header.axis.toArray(),
        up: header.up.toArray(),
        source: 'https://example.org/board',
      },
    ],
  }
  const result = evaluation()
  result.v = { chassis: shell, board }
  result.fit.case = caseFit()
  const frame = boardFrame(
    { data: { components: [{ id: 'PCB', center: [122, 122, -0.8], size: [244, 244, 1.6] }] } },
    board,
  )
  const layout = { b: frame, center: new Vector3(), hidden: new Set<string>(), plan: {} }
  return required(fanLeadLines(result, layout, {}, {}, [header])[0])
}

test('短尾线的接头停在出线口下游，外壳计入延长线的保守预算', () => {
  const lead = request(extension)
  assert.ok(lead != null)
  assert.equal(lead.budget, 300)
  assert.equal(lead.nativeLength, 10)
  assert.ok(Math.abs(required(lead.fromStraight) - 31.87) < 1e-6)
  const { report, path } = required(solveFlexible([lead])[0])
  assert.ok(report.ok)
  const joint = required(report.joint)
  assert.ok(path && report.length != null && joint.start != null && joint.end != null)
  assert.equal(joint.start, 10)
  assert.equal(joint.before, 10)
  assert.equal(joint.after, 290)
  assert.ok(Math.abs(joint.start + joint.end - report.length) < 1e-5)
  assert.ok(new Vector3(...joint.at).distanceTo(new Vector3(0, 0, 10)) < 1e-5)
  assert.deepEqual(joint.axis, [0, 0, 1])
  assert.ok(required(path.pieces[0]).end >= joint.start + joint.depth + 4 - 1e-5)
  assert.equal(required(path.pieces[0]).radius, 0)
})

test('壳体和线径分开检查，遇到肋板时不能沿延长线移动插头', () => {
  const scene: RoutingWorld = { obstacles: [{ min: [5, -1, 17], max: [6, 1, 19], label: 'rib' }] }
  const cable = request(undefined)
  assert.ok(cable != null)
  assert.equal(cable.budget, 310)
  assert.equal(cable.joint, undefined)
  assert.ok(required(solveFlexible([cable], scene)[0]).report.ok)
  const blocked = required(solveFlexible([request(extension)], scene)[0]).report
  assert.equal(blocked.ok, false)
  assert.ok(blocked.reason != null)
  assert.match(blocked.reason, /延长线接头/)
  const other: Wire = {
    kind: 'wire',
    family: 'panel',
    length: 40,
    lengthMode: 'maximum',
    radius: 1,
    minBendRadius: 3,
    from: [5, -20, 18],
    to: [5, 20, 18],
    fromAxis: [0, 1, 0],
    toAxis: [0, -1, 0],
    fromStraight: 2,
    toStraight: 2,
  }
  const solve = (h: ProposedWire) => solveFlexible([other, h]).filter((x) => x.report.ok).length
  assert.equal(solve(cable), 2)
  assert.equal(solve(request(extension)), 1)
})

test('无效的插合尺寸和延长线公差不产生无壳的可用线路', () => {
  for (const data of [
    {},
    { size: [10, -1, 2] },
    { size: [1, 2] },
    { ...extension, tolerance: -9 },
    { ...extension, tolerance: 300 },
  ]) {
    assert.ok(required(request(data)).unavailable)
  }
  assert.ok(required(request(extension, { wireLength: 0 })).unavailable)
  assert.equal(required(request({ size: extension.size }).joint).after, 300)
})

test('风扇口导向修正只匹配指定版本的几何和原始针座，重复读取保持一致', () => {
  const base = {
    ...product(0, 'asrock-b850i-lightning-wifi'),
    _bundle: {
      source: 'fixture',
      version: '1.0.0',
      geometrySha256: 'b046f4f54c80c2683e422c741e755b70f5756c684402827e7e0ff201af347122',
    },
  }
  const raw = ['CPU_FAN', 'PUMP', 'SYS_FAN1', 'SYS_FAN2'].map((id, i): BoardHeader => ({
    id,
    source: 'https://example.org/board',
    at: [i * 10, 0, 0],
    out: [0, 0, 1],
    pins: 4,
    type: 'pwm',
    up: i === 2 ? [1, 0, 0] : [0, 1, 0],
  }))
  for (const patch of [
    { id: 'other' },
    { _bundle: { ...base._bundle, version: '1.0.1' } },
    { _bundle: { ...base._bundle, geometrySha256: 'other' } },
  ]) {
    const info = { headers: structuredClone(raw) }
    portMeasurements({ ...base, ...patch }, info)
    assert.deepEqual(info.headers, raw)
  }
  const info = { headers: structuredClone(raw) }
  for (let i = 0; i < 2; i++) {
    portMeasurements(base, info)
    assert.deepEqual(
      info.headers.map((h) => h.up),
      [
        [0, -1, 0],
        [0, -1, 0],
        [-1, 0, 0],
        [0, 1, 0],
      ],
    )
  }
})
