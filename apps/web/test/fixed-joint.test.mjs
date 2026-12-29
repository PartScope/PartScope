import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 } from 'three'
import { fanLeadLines } from '../../../packages/fit/src/fan-leads.js'
import { solveFlexible } from '@partscope/fit/flex'
import { portMeasurements } from '@partscope/fit/installed-ports'

const extension = { size: [12.312, 8.026, 17.87], tolerance: 10 }
function request(extensionJoint, alterations = {}) {
  const lead = {
    at: [0, 0, 0],
    axis: [0, 0, 1],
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
    seat: new Vector3(114, 0.36, 0),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, 1, 0),
  }
  const result = {
    v: {
      chassis: { mounts: { fans: [{ id: 'f', label: 'F', installed: ['blade'], lead }] } },
      board: { headers: [header] },
    },
    rows: {},
    fit: { case: {} },
    unplaced: new Set(),
  }
  const layout = {
    b: { valid: true, q: new Quaternion(), fixtureAt: (v) => new Vector3(...v) },
    center: new Vector3(),
    hidden: new Set(),
    plan: {},
  }
  return fanLeadLines(result, layout, {}, {}, [header])[0]
}

test('短尾线的接头停在出线口下游，外壳计入延长线的保守预算', () => {
  const lead = request(extension)
  assert.equal(lead.budget, 300)
  assert.equal(lead.nativeLength, 10)
  assert.ok(Math.abs(lead.fromStraight - 31.87) < 1e-6)
  const [{ report, path }] = solveFlexible([lead])
  assert.ok(report.ok)
  const { joint } = report
  assert.equal(joint.start, 10)
  assert.equal(joint.before, 10)
  assert.equal(joint.after, 290)
  assert.ok(Math.abs(joint.start + joint.end - report.length) < 1e-5)
  assert.ok(new Vector3(...joint.at).distanceTo(new Vector3(0, 0, 10)) < 1e-5)
  assert.deepEqual(joint.axis, [0, 0, 1])
  assert.ok(path.pieces[0].end >= joint.start + joint.depth + 4 - 1e-5)
  assert.equal(path.pieces[0].radius, 0)
})

test('壳体和线径分开检查，遇到肋板时不能沿延长线移动插头', () => {
  const scene = { obstacles: [{ min: [5, -1, 17], max: [6, 1, 19], label: 'rib' }] }
  const cable = request(undefined)
  assert.equal(cable.budget, 310)
  assert.equal(cable.joint, undefined)
  assert.ok(solveFlexible([cable], scene)[0].report.ok)
  const blocked = solveFlexible([request(extension)], scene)[0].report
  assert.equal(blocked.ok, false)
  assert.match(blocked.reason, /延长线接头/)
  const other = {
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
  const solve = (h) => solveFlexible([other, h]).filter((x) => x.report.ok).length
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
    assert.ok(request(data).unavailable)
  }
  assert.ok(request(extension, { wireLength: 0 }).unavailable)
  assert.equal(request({ size: extension.size }).joint.after, 300)
})

test('风扇口导向修正只匹配指定版本的几何和原始针座，重复读取保持一致', () => {
  const base = {
    id: 'asrock-b850i-lightning-wifi',
    type: 0,
    _bundle: {
      version: '1.0.0',
      geometrySha256: 'b046f4f54c80c2683e422c741e755b70f5756c684402827e7e0ff201af347122',
    },
  }
  const raw = ['CPU_FAN', 'PUMP', 'SYS_FAN1', 'SYS_FAN2'].map((id, i) => ({
    id,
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
