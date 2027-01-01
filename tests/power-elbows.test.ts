import { xy, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { solveFlexible, fittedLine } = await import('@partscope/fit/flex')
const { conductorPaths } = await import('@partscope/fit/conductors')
const scene = (height: number) => ({ bounds: { min: xyz(-160, -160, -50), max: xyz(160, 160, height) } })
function feed(x: number, y: number, family = 'pcie') {
  const cores = family === 'pcie' ? 6 : 8
  const termination = family === 'gpu' ? 'pcie8' : family + cores
  const device = {
    at: xyz(0, 0, 0),
    axis: xyz(0, 0, 1),
    up: xyz(0, 1, 0),
    size: xy(cores * 2.1 + 0.6, 9.6),
    depth: 16,
    pitch: 4.2,
    pins: cores,
    keyed: true,
  }
  const supply = { ...device, at: xyz(130 * x, 130 * y, 12), axis: xyz(-x, -y, 0), up: xyz(0, 0, 1), pins: 8 }
  return {
    id: 'aux',
    kind: 'wire',
    family,
    termination,
    cores,
    length: 368,
    overall: 400,
    budget: 368,
    lengthMode: 'maximum',
    radius: 3.1,
    from: xyz(114 * x, 114 * y, 12),
    to: xyz(0, 0, 16),
    fromAxis: supply.axis,
    toAxis: device.axis,
    fromStraight: 12,
    toStraight: 10,
    plugs: [supply, device] satisfies [typeof supply, typeof device],
  }
}
for (const family of ['pcie', 'gpu', 'eps'])
  test(family + ' keeps the keyed straight plug until it needs a side exit', () => {
    for (const [x, y, side] of [
      [1, 0, '+x'],
      [-1, 0, '-x'],
      [0, 1, '+y'],
      [0, -1, '-y'],
    ] as const) {
      const line = feed(x, y, family)
      const before = structuredClone(line)
      const [straight] = solveFlexible([line], scene(150))
      assert.ok(straight != null)
      assert.equal(straight.report.ok, true)
      assert.equal(straight.report.elbow, undefined)
      const { report: r, path } = required(solveFlexible([line], scene(32))[0])
      assert.ok(r.ok, r.reason)
      assert.ok(path && r.elbow)
      assert.equal(r.elbow.side, side)
      assert.ok(r.straightIssue)
      assert.equal(r.available, 400 - 16 - r.elbow.rise - r.elbow.reach)
      assert.ok(required(r.slack) > 0 && required(r.longest) >= required(r.length))
      assert.ok(required(r.bendDegPer10) <= required(r.maxBendDegPer10))
      const pose = fittedLine(line, structuredClone(r))
      assert.equal(required(conductorPaths(path, pose)).length, line.cores)
      assert.deepEqual(required(pose.plugs?.[1]).axis, [0, 0, 1])
      assert.deepEqual(required(pose.plugs?.[1]).up, [0, 1, 0])
      assert.ok(path.getPoint(1).distanceTo({ x: pose.to[0], y: pose.to[1], z: pose.to[2] }) < 0.0001)
      assert.ok(path.getTangent(1).dot({ x: -x, y: -y, z: 0 }) > 0.999)
      assert.deepEqual(line, before)
    }
  })
test('a blocked housing, a short cable or a different connector cannot use the side-exit shortcut', () => {
  const line = feed(1, 0)
  const impossible = [
    solveFlexible([line], scene(15)),
    solveFlexible([{ ...line, length: 85, budget: 85, overall: 117 }], scene(32)),
    solveFlexible([{ ...line, termination: undefined }], scene(32)),
    solveFlexible([{ ...line, termination: 'pcie8', cores: 16, family: 'gpu' }], scene(32)),
    solveFlexible([line], { ...scene(32), obstacles: [{ min: [-2, -2, 5], max: [2, 2, 6] }] }),
    solveFlexible([line], { ...scene(32), obstacles: [{ min: [119, -2, 10], max: [120, 2, 11] }] }),
  ]
  for (const rows of impossible) {
    const { report, path } = required(rows[0])
    assert.ok(!report.ok && report.reason)
    assert.equal(report.elbow, undefined)
    assert.equal(path, undefined)
  }
})
test('a rigid side outlet cannot steal space from a second wire', () => {
  const line = feed(1, 0)
  const other = {
    id: 'bridge',
    kind: 'wire',
    family: 'pwm',
    from: xyz(1, -80, 10),
    to: xyz(1, 80, 10),
    fromAxis: xyz(0, 1, 0),
    toAxis: xyz(0, -1, 0),
    fromStraight: 10,
    toStraight: 10,
    lengthMode: 'maximum',
    length: 160,
    radius: 0.8,
  }
  const [aux, bridge] = solveFlexible([line, other], scene(32))
  assert.ok(bridge != null)
  assert.ok(aux != null)
  assert.ok(bridge.report.ok)
  assert.equal(aux.report.ok, false)
  assert.equal(aux.path, undefined)
})

test('two leads may exchange documented modular outlets without exchanging cables or their loads', () => {
  function branch(family: string, y: number) {
    const line = feed(1, 0, family)
    line.from[1] = line.plugs[0].at[1] = -y
    line.to[1] = line.plugs[1].at[1] = y
    return {
      ...line,
      id: family,
      psuPort: 'bank-' + family,
      outletBank: 'tested',
      length: 140,
      budget: 140,
      overall: 172,
    }
  }
  const lines = [branch('eps', 66), branch('gpu', -66)] satisfies [
    ReturnType<typeof branch>,
    ReturnType<typeof branch>,
  ]
  const before = structuredClone(lines)
  const rows = solveFlexible(lines, scene(32))
  for (const i of [0, 1] as const) {
    const other = lines[i === 0 ? 1 : 0]
    const { report, path } = required(rows[i])
    assert.ok(report.ok, report.reason)
    assert.ok(path)
    const pose = fittedLine(lines[i], structuredClone(report))
    assert.deepEqual(pose.from, other.from)
    assert.deepEqual(required(pose.plugs?.[0]).at, other.plugs[0].at)
    assert.deepEqual(required(pose.plugs?.[1]).at, lines[i].plugs[1].at)
    assert.deepEqual(report.psuPort, other.psuPort)
    assert.equal(pose.family, lines[i].family)
    assert.ok(path.getPoint(0).distanceTo({ x: pose.from[0], y: pose.from[1], z: pose.from[2] }) < 0.0001)
  }
  assert.deepEqual(lines, before)
  for (const mode of ['bank', 'pitch', 'roll', 'unregistered']) {
    const pair = structuredClone(lines)
    if (mode === 'bank') pair[0].outletBank = 'other'
    if (mode === 'pitch') pair[0].plugs[0].pitch = 3
    if (mode === 'roll') pair[0].plugs[0].up = [0, 0, -1]
    if (mode === 'unregistered') pair[0].termination = ''
    for (const { report } of solveFlexible(pair, scene(32))) {
      assert.equal(report.ok, false)
      assert.equal(report.outlet, undefined)
    }
  }
})
