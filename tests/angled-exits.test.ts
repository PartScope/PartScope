import { supply, xy, xyz } from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { Vector3, MeshStandardMaterial } = await import('three')
const { solveFlexible, fittedLine } = await import('@partscope/fit/flex')
const { conductorPaths, nativeStraight } = await import('@partscope/fit/conductors')
const { powerHousing, signalHousing } = await import('../packages/renderer/src/assembly/harness.ts')
const { twinOutlets } = await import('../packages/fit/src/card-leads.ts')
const { elbowOptions } = await import('../packages/fit/src/power-elbows.ts')
const { installedStock } = await import('../packages/fit/src/installed-ports.ts')
const scene = (z: number) => ({
  separateWires: false,
  bounds: { min: xyz(-150, -160, -40), max: xyz(150, 160, z) },
})
const base = {
  kind: 'wire',
  lengthMode: 'maximum',
  fromStraight: 10,
  toStraight: 10,
  length: 300,
  budget: 300,
  radius: 3.55,
}
const plug = { at: xyz(0, 0, 0), up: xyz(0, 1, 0), axis: xyz(0, 0, 1), depth: 16, size: xy(13, 8), pitch: 3 }
test('a source-side obstruction can change a registered modular exit without moving the device key', () => {
  const device = { ...plug, at: xyz(130, 0, 10), axis: xyz(-1, 0, 0), up: xyz(0, 0, 1), pitch: 4.2 }
  const line = {
    ...base,
    id: 'cpu',
    family: 'eps',
    termination: 'eps8',
    cores: 8,
    from: xyz(0, 0, 16),
    fromAxis: plug.axis,
    toAxis: device.axis,
    to: xyz(114, 0, 10),
    plugs: [plug, device],
  }
  const { path, report: r } = required(solveFlexible([line], scene(15))[0])
  assert.ok(r.ok, r.reason)
  assert.ok(path && r.sourceElbow)
  assert.equal(r.elbow, undefined)
  assert.equal(r.sourceElbow.side, '+x')
  const pose = fittedLine(line, structuredClone(r))
  assert.equal(required(pose.plugs)[1], device)
  assert.ok(path.getPoint(0).distanceTo(new Vector3(...pose.from)) < 1e-6)
  assert.ok(required(r.longest) <= required(r.available))
  assert.equal(required(conductorPaths(path, pose)).length, 8)
  assert.equal(
    required(solveFlexible([{ ...line, plugs: [{ ...plug, pitch: 4.2 }, device] }], scene(15))[0]).report.ok,
    false,
  )
})

test('a low panel cannot turn an inclined 12+4 into an invented two-sleeve elbow', () => {
  const c = Math.SQRT1_2
  const socket = {
    id: 'shared',
    at: xyz(0, 0, 0),
    up: xyz(-c, 0, c),
    axis: xyz(c, 0, c),
    depth: 25,
    size: xy(20.85, 11.63),
    pins: 16,
    keyed: true,
  }
  const lines = [-1, 1].map((sign) => {
    const x = 2.95 + sign * 4.95
    const supply = {
      ...plug,
      at: xyz(x, 130, 9.95),
      axis: xyz(0, -1, 0),
      up: xyz(0, 0, 1),
      pitch: 4.2,
      size: xy(9, 7),
    }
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
      from: xyz(x, 114, 9.95),
      fromAxis: supply.axis,
      to: xyz(25 * c, sign * 4.5, 25 * c),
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
    const e = {
      up: socket.up,
      size: socket.size,
      reach: 12,
      rise: 12.1,
      shared: true,
      top: 12.1,
      side: '+x',
      roll: 1,
      axis: xyz(0, 1, 0),
      at: xyz(0, 5, 1),
    }
    assert.equal(fittedLine(required(lines[i]), { elbow: e, sourceElbow: e }), lines[i])
    const mesh = powerHousing({ ...socket, elbow: e }, 16, new MeshStandardMaterial())
    assert.equal(mesh.userData.elbow, undefined)
    mesh.geometry.dispose()
  }
  assert.deepEqual(lines, before)
  // In a roomier case the stock cable still seats at 45 degrees. The two
  // halves of the pin grid must stay distinct and use one shared case.
  const clear = lines.map((line, i) => {
    const y = i ? 4.5 : -4.5
    const supply = { ...plug, at: xyz(146 * c, y, 146 * c), up: socket.up, axis: xyz(-c, 0, -c) }
    return { ...line, from: xyz(130 * c, y, 130 * c), fromAxis: supply.axis, plugs: [supply] }
  })
  const open = solveFlexible(clear, scene(160))
  for (const [i, { report: r, path }] of open.entries()) {
    assert.ok(r.ok, r.reason)
    assert.equal(r.noVerifiedElbow, undefined)
    assert.equal(r.elbow, undefined)
    assert.equal(r.sourceElbow, undefined)
    const pose = fittedLine(required(clear[i]), structuredClone(r))
    assert.deepEqual(pose.toAxis, socket.axis)
    assert.ok(
      required(path)
        .getPoint(1)
        .distanceTo(new Vector3(...pose.to)) < 0.001,
    )
    assert.equal(required(conductorPaths(required(path), pose)).length, 8)
  }
  const mesh = powerHousing(socket, 16, new MeshStandardMaterial())
  const normal = new Vector3(0, 0, 1).applyQuaternion(mesh.quaternion)
  assert.ok(normal.distanceTo(new Vector3(...socket.axis)) < 1e-6)
  mesh.geometry.dispose()
  const short = solveFlexible(
    [required(clear[0]), { ...required(clear[1]), length: 16, budget: 16 }],
    scene(160),
  )
  assert.ok(short.every(({ report: r }: { report: { ok: boolean } }) => !r.ok))
})

test('documented Type 5 options are distinct references, never arbitrary geometry or extra cable length', () => {
  const data = { components: [], id: 'corsair-sf1000', hash: 'v-3a90238a668346' }
  const dc = [1, 2].map((i) => ({
    id: 'cpu-pcie-' + i,
    kind: 'connector',
    label: 'CPU / PCIe',
    center: xyz(i * 20, 0, 0),
    size: xyz(13.09, 15.65, 8.797),
  }))
  const outlet = () => ({
    at: new Vector3(),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, 1, 0),
    plug: xy(13, 8),
    depth: 16,
  })
  assert.equal(twinOutlets({ ...data, hash: 'other' }, dc, outlet, supply()), undefined)
  const pair = required(twinOutlets(data, dc, outlet, supply()))
  assert.equal(pair.length, 400)
  assert.deepEqual(
    required(pair.angledReferences).map(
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
  const dest = { ...plug, pins: 16, keyed: true, depth: 25, size: xy(20.85, 11.63) }
  const coordinates = { from: plug.at, fromAxis: plug.axis, to: dest.at, toAxis: dest.axis }
  const twin = {
    ...base,
    ...coordinates,
    family: 'gpu',
    cores: 8,
    termination: 'gpu-twin',
    commonPlug: dest,
    plugs: [plug],
    angledReferences: pair.angledReferences,
  }
  const native = {
    ...base,
    ...coordinates,
    family: 'gpu',
    cores: 16,
    termination: 'gpu16',
    plugs: [plug, dest],
  }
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
    from: xyz(110, 0, 9.92),
    fromAxis: xyz(-1, 0, 0),
    to: xyz(0, 0, 16),
    toAxis: plug.axis,
    radius: 2,
    plugs: [plug],
  }
  const { report: r } = required(solveFlexible([usb], scene(14))[0])
  assert.ok(r.ok, r.reason)
  assert.equal(required(r.elbow).side, '+x')
  const fitted = fittedLine(usb, r)
  assert.equal(
    signalHousing(required(fitted.plugs?.[0]), 'type-e', 2, new MeshStandardMaterial()).userData.elbow,
    '+x',
  )
  assert.equal(required(solveFlexible([usb], scene(4))[0]).report.ok, false)
  const pwm = {
    ...usb,
    family: 'pwm',
    termination: 'pwm',
    cores: 4,
    rim: xyz(1, 0, 0),
    from: xyz(0, 0, 0),
    fromAxis: xyz(0, 0, 1),
    to: xyz(110, 0, 2.6),
    toAxis: xyz(-1, 0, 0),
    plugs: [{ ...plug, axis: xyz(-1, 0, 0), at: xyz(126, 0, 2.6) }],
  }
  const { report: fan } = required(solveFlexible([pwm], scene(8))[0])
  assert.ok(fan.ok, fan.reason)
  assert.ok(required(fan.sourceElbow).rim)
  assert.equal(required(fittedLine(pwm, fan).plugs).length, 2)
  assert.equal(required(solveFlexible([{ ...pwm, rim: undefined }], scene(8))[0]).report.ok, false)
})

test('workshop stock requires the correct viewer fingerprint and respects per-pack measurements', () => {
  const p = { id: 'corsair-sf1000', hash: 'v-3a90238a668346' }
  const info = { cpuLead: { overallLength: 405 } }
  const stock = required(installedStock(info, p))
  assert.equal(required(stock.cpuLead).overallLength, 405)
  assert.equal(required(stock.boardLead).overallLength, 300)
  assert.equal(installedStock(info, { ...p, hash: 'unknown' }), info)
  assert.equal(installedStock(info, { ...p, id: 'other' }), info)
  assert.equal('boardLead' in info, false)
})

test('native straight allowance starts at the shell and respects the installed cable', () => {
  const p = { id: 'prime-tx-1600-noctua-edition', hash: 'v-3e1b062e22b94b' }
  const stock = required(installedStock({}, p))
  const v = { fromStraight: 21, toStraight: 17, ...stock.gpuLead }
  assert.equal(required(v.exitGuide).mm, 35)
  assert.ok(required(v.exitGuide).source.endsWith('.pdf#page=2'))
  assert.equal(required(stock.cpuLead).exitGuide, undefined)
  assert.equal(required(installedStock({ gpu16Ports: 2 }, p)?.gpuLead).exitGuide, undefined)
  assert.equal(required(installedStock({ gpuLead: { overallLength: 650 } }, p)?.gpuLead).exitGuide, undefined)
  const g = nativeStraight(v, 19, 25)
  assert.equal(19 + g.fromStraight - 8.9, 35)
  assert.equal(25 + g.toStraight - 8.9, 35)
  assert.equal(nativeStraight({ ...v, toStraight: 30 }, 19, 25).toStraight, 30)
  assert.equal(nativeStraight({ ...v, boot: plug }, 19, 25).exitGuide, undefined)
  assert.equal(nativeStraight({ ...v, exitGuide: undefined }, 19, 25).toStraight, 17)
  assert.equal(
    nativeStraight({ ...v, exitGuide: { mm: 45, source: 'https://example.org/guide' } }, 19, 25).toStraight,
    45 + 8.9 - 25,
  )
})
