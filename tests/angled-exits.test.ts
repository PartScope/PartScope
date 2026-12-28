import assert from 'node:assert/strict'
import test from 'node:test'
const load = (name: string) => import(name)
const { Vector3 } = await load('three')
const { solveFlexible, fittedLine } = await load('@partscope/fit/flex')
const { conductorPaths } = await load('@partscope/fit/conductors')
const { powerHousing, signalHousing } = await load('../packages/renderer/src/assembly/harness.js')
const { installedStock } = await load('../packages/fit/src/installed-ports.js')
const scene = (z: number) => ({ bounds: { min: [-150, -160, -40], max: [150, 160, z] } })
const base = {
  kind: 'wire',
  lengthMode: 'maximum',
  fromStraight: 10,
  toStraight: 10,
  length: 300,
  budget: 300,
  radius: 3.55,
}
const plug = { at: [0, 0, 0], up: [0, 1, 0], axis: [0, 0, 1], depth: 16, size: [13, 8], pitch: 3 }
test('a source-side obstruction can change a registered modular exit without moving the device key', () => {
  const device = { ...plug, at: [130, 0, 10], axis: [-1, 0, 0], up: [0, 0, 1], pitch: 4.2 }
  const line = {
    ...base,
    id: 'cpu',
    family: 'eps',
    termination: 'eps8',
    cores: 8,
    from: [0, 0, 16],
    fromAxis: plug.axis,
    toAxis: device.axis,
    to: [114, 0, 10],
    plugs: [plug, device],
  }
  const [{ path, report: r }] = solveFlexible([line], scene(15))
  assert.ok(r.ok, r.reason)
  assert.equal(r.elbow, undefined)
  assert.equal(r.sourceElbow.side, '+x')
  const pose = fittedLine(line, structuredClone(r))
  assert.equal(pose.plugs[1], device)
  assert.ok(path.getPoint(0).distanceTo(new Vector3(...pose.from)) < 1e-6)
  assert.ok(r.longest <= r.available)
  assert.equal(conductorPaths(path, pose).length, 8)
  assert.equal(
    solveFlexible([{ ...line, plugs: [{ ...plug, pitch: 4.2 }, device] }], scene(15))[0].report.ok,
    false,
  )
})

test('an inclined shared connector keeps one seating plane and two distinct exits under a low panel', () => {
  const c = Math.SQRT1_2
  const socket = {
    id: 'shared',
    at: [0, 0, 0],
    up: [-c, 0, c],
    axis: [c, 0, c],
    depth: 25,
    size: [20.85, 11.63],
    pins: 16,
    keyed: true,
  }
  const lines = [-1, 1].map((sign) => {
    const x = 2.95 + sign * 4.95
    const supply = { ...plug, at: [x, 130, 9.95], axis: [0, -1, 0], up: [0, 0, 1], pitch: 4.2, size: [9, 7] }
    return {
      ...base,
      id: 'branch' + sign,
      family: 'gpu',
      termination: 'gpu-twin',
      socketTilt: 45,
      cores: 8,
      bundle: 'pair',
      commonPlug: socket,
      plugs: [supply],
      from: [x, 114, 9.95],
      fromAxis: supply.axis,
      to: [25 * c, sign * 4.5, 25 * c],
      toAxis: socket.axis,
    }
  })
  const before = structuredClone(lines)
  const solved = solveFlexible(lines, scene(13.65))
  const ends = solved.map(({ report: r, path }: any, i: number) => {
    assert.ok(r.ok, r.reason)
    assert.equal(r.socketTilt, 45)
    assert.deepEqual(r.matingAxis, socket.axis)
    const pose = fittedLine(lines[i], structuredClone(r))
    assert.deepEqual(pose.commonPlug.up, socket.up)
    assert.notDeepEqual(pose.toAxis, socket.axis)
    assert.ok(path.getPoint(1).distanceTo(new Vector3(...pose.to)) < 0.001)
    assert.equal(conductorPaths(path, pose).length, 8)
    return pose.commonPlug
  })
  assert.notDeepEqual(ends[0].elbow.at, ends[1].elbow.at)
  assert.equal(ends[0].elbow.side, ends[1].elbow.side)
  assert.equal(ends[0].elbow.roll, ends[1].elbow.roll)
  const mesh = powerHousing(
    ends[0],
    16,
    undefined,
    ends.map((p: any) => p.elbow),
  )
  mesh.updateMatrix()
  const normal = new Vector3(0, 0, 1).applyQuaternion(mesh.quaternion)
  assert.ok(normal.distanceTo(new Vector3(...socket.axis)) < 1e-6)
  const attr = mesh.geometry.attributes.position
  let min = Infinity
  for (let i = 0; i < attr.count; i++) {
    const p = new Vector3().fromBufferAttribute(attr, i).applyMatrix4(mesh.matrix)
    min = Math.min(min, p.dot(normal))
    assert.ok(p.z <= 13.651)
  }
  assert.ok(Math.abs(min) < 0.001)
  assert.deepEqual(lines, before)
  const short = solveFlexible([lines[0], { ...lines[1], length: 16, budget: 16 }], scene(13.65))
  assert.ok(short.every(({ report: r }: any) => !r.ok))
})

test('front I/O and fan clips turn only at registered ends', () => {
  const usb = {
    ...base,
    id: 'Type E',
    family: 'type-e',
    termination: 'type-e',
    from: [110, 0, 9.92],
    fromAxis: [-1, 0, 0],
    to: [0, 0, 16],
    toAxis: plug.axis,
    radius: 2,
    plugs: [plug],
  }
  const [{ report: r }] = solveFlexible([usb], scene(14))
  assert.ok(r.ok, r.reason)
  assert.equal(r.elbow.side, '+x')
  const fitted = fittedLine(usb, r)
  assert.equal(signalHousing(fitted.plugs[0], 'type-e', 2).userData.elbow, '+x')
  assert.equal(solveFlexible([usb], scene(4))[0].report.ok, false)
  const pwm = {
    ...usb,
    family: 'pwm',
    termination: 'pwm',
    cores: 4,
    rim: [1, 0, 0],
    from: [0, 0, 0],
    fromAxis: [0, 0, 1],
    to: [110, 0, 2.6],
    toAxis: [-1, 0, 0],
    plugs: [{ ...plug, axis: [-1, 0, 0], at: [126, 0, 2.6] }],
  }
  const [{ report: fan }] = solveFlexible([pwm], scene(8))
  assert.ok(fan.ok, fan.reason)
  assert.ok(fan.sourceElbow.rim)
  assert.equal(fittedLine(pwm, fan).plugs.length, 2)
  assert.equal(solveFlexible([{ ...pwm, rim: undefined }], scene(8))[0].report.ok, false)
})

test('workshop stock requires the correct viewer fingerprint and respects per-pack measurements', () => {
  const p = { id: 'corsair-sf1000', hash: 'v-3a90238a668346' }
  const info = { cpuLead: { overallLength: 405 } }
  const stock = installedStock(info, p)
  assert.equal(stock.cpuLead.overallLength, 405)
  assert.equal(stock.boardLead.overallLength, 300)
  assert.equal(installedStock(info, { ...p, hash: 'unknown' }), info)
  assert.equal(installedStock(info, { ...p, id: 'other' }), info)
  assert.equal('boardLead' in info, false)
})
