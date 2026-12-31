import assert from 'node:assert/strict'
import test from 'node:test'
const load = (name: string) => import(name)
const { Vector3 } = await load('three')
const { solveFlexible, fittedLine } = await load('@partscope/fit/flex')
const { conductorPaths, nativeStraight } = await load('@partscope/fit/conductors')
const { powerHousing, signalHousing } = await load('../packages/renderer/src/assembly/harness.js')
const { twinOutlets } = await load('../packages/fit/src/card-leads.js')
const { elbowOptions } = await load('../packages/fit/src/power-elbows.js')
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

test('a low panel cannot turn an inclined 12+4 into an invented two-sleeve elbow', () => {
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
  for (const [i, { report: r, path }] of solved.entries()) {
    assert.equal(r.ok, false)
    assert.equal(path, undefined)
    assert.equal(r.socketTilt, 45)
    assert.deepEqual(r.matingAxis, socket.axis)
    assert.equal(r.axisToWall, 19.304)
    assert.equal(r.straightDepth, 25)
    assert.equal(r.noVerifiedElbow, true)
    assert.equal(r.elbow, undefined)
    assert.equal(r.sourceElbow, undefined)
    const e = { shared: true, top: 12.1, side: '+x', roll: 1, axis: [0, 1, 0], at: [0, 5, 1] }
    assert.equal(fittedLine(lines[i], { elbow: e, sourceElbow: e }), lines[i])
    const mesh = powerHousing({ ...socket, elbow: e }, 16)
    assert.equal(mesh.userData.elbow, undefined)
    mesh.geometry.dispose()
  }
  assert.deepEqual(lines, before)
  // In a roomier case the stock cable still seats at 45 degrees. The two
  // halves of the pin grid must stay distinct and use one shared case.
  const clear = lines.map((line, i) => {
    const y = i ? 4.5 : -4.5
    const supply = { ...plug, at: [146 * c, y, 146 * c], up: socket.up, axis: [-c, 0, -c] }
    return { ...line, from: [130 * c, y, 130 * c], fromAxis: supply.axis, plugs: [supply] }
  })
  const open = solveFlexible(clear, scene(160))
  for (const [i, { report: r, path }] of open.entries()) {
    assert.ok(r.ok, r.reason)
    assert.equal(r.noVerifiedElbow, undefined)
    assert.equal(r.elbow, undefined)
    assert.equal(r.sourceElbow, undefined)
    const pose = fittedLine(clear[i], structuredClone(r))
    assert.deepEqual(pose.toAxis, socket.axis)
    assert.ok(path.getPoint(1).distanceTo(new Vector3(...pose.to)) < 0.001)
    assert.equal(conductorPaths(path, pose).length, 8)
  }
  const mesh = powerHousing(socket, 16)
  const normal = new Vector3(0, 0, 1).applyQuaternion(mesh.quaternion)
  assert.ok(normal.distanceTo(new Vector3(...socket.axis)) < 1e-6)
  mesh.geometry.dispose()
  const short = solveFlexible([clear[0], { ...clear[1], length: 16, budget: 16 }], scene(160))
  assert.ok(short.every(({ report: r }: { report: { ok: boolean } }) => !r.ok))
})

test('documented Type 5 options are distinct references, never arbitrary geometry or extra cable length', () => {
  const data = { id: 'corsair-sf1000', hash: 'v-3a90238a668346' }
  const dc = [1, 2].map((i) => ({
    id: 'cpu-pcie-' + i,
    kind: 'connector',
    label: 'CPU / PCIe',
    center: [i * 20, 0, 0],
    size: [13.09, 15.65, 8.797],
  }))
  const outlet = () => ({
    at: new Vector3(),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, 1, 0),
    depth: 16,
  })
  assert.equal(twinOutlets({ ...data, hash: 'other' }, dc, outlet), undefined)
  const pair = twinOutlets(data, dc, outlet)
  assert.equal(pair.length, 400)
  assert.deepEqual(
    pair.angledReferences.map(
      (r: { sku: string; style: string; exit: string; length: number; source: string }) => [
        r.sku,
        r.style,
        r.exit,
        r.length,
        r.source.endsWith(r.sku.toLowerCase()),
      ],
    ),
    [
      ['CP-8920349', 'A', 'opposite-latch', 650, true],
      ['CP-8920350', 'B', 'latch', 650, true],
    ],
  )
  const dest = { ...plug, pins: 16, keyed: true, depth: 25, size: [20.85, 11.63] }
  const twin = {
    ...base,
    family: 'gpu',
    cores: 8,
    termination: 'gpu-twin',
    commonPlug: dest,
    plugs: [plug],
    angledReferences: pair.angledReferences,
  }
  const native = { ...base, family: 'gpu', cores: 16, termination: 'gpu16', plugs: [plug, dest] }
  for (const line of [twin, native]) {
    assert.deepEqual(elbowOptions(line, { ...scene(120), obstacles: [] }), [])
  }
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

test('native straight allowance starts at the shell and respects the installed cable', () => {
  const p = { id: 'prime-tx-1600-noctua-edition', hash: 'v-3e1b062e22b94b' }
  const stock = installedStock({}, p)
  const v = { fromStraight: 21, toStraight: 17, ...stock.gpuLead }
  assert.equal(v.exitGuide.mm, 35)
  assert.ok(v.exitGuide.source.endsWith('.pdf#page=2'))
  assert.equal(stock.cpuLead.exitGuide, undefined)
  assert.equal(installedStock({ gpu16Ports: 2 }, p).gpuLead.exitGuide, undefined)
  assert.equal(installedStock({ gpuLead: { overallLength: 650 } }, p).gpuLead.exitGuide, undefined)
  const g = nativeStraight(v, 19, 25)
  assert.equal(19 + g.fromStraight - 8.9, 35)
  assert.equal(25 + g.toStraight - 8.9, 35)
  assert.equal(nativeStraight({ ...v, toStraight: 30 }, 19, 25).toStraight, 30)
  assert.equal(nativeStraight({ ...v, boot: {} }, 19, 25).exitGuide, undefined)
  assert.equal(nativeStraight({ ...v, exitGuide: undefined }, 19, 25).toStraight, 17)
  assert.equal(
    nativeStraight({ ...v, exitGuide: { mm: 45, source: 'https://example.org/guide' } }, 19, 25).toStraight,
    45 + 8.9 - 25,
  )
})
