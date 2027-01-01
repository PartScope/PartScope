import {
  assertConnected,
  boardInfo,
  caseMounts,
  fanMount,
  sampleCase,
  sampleEvaluation,
  sampleProduct,
  supply,
  xy,
  xyz,
} from './fit-fixtures.ts'
import type { ChassisInfo, MountedDrive, Plug, Triple } from '@partscope/fit/types'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { Vector3 } = await import('three')
const { plan } = await import('@partscope/fit/placement')
const { conductorPaths, fitting } = await import('@partscope/fit/conductors')
const { solveFlexible } = await import('@partscope/fit/flex')
const { powerLines, routingSpace } = await import('@partscope/fit/routing')

function close(actual: number[], expected: number[]) {
  assert.ok(new Vector3(...actual).distanceTo(new Vector3(...expected)) < 1e-6, actual + ' ≠ ' + expected)
}

test('gravity follows physical down while connectors and walls stay in fit millimetres', () => {
  const hose = {
    id: 'loop',
    kind: 'hose',
    radius: 4,
    from: xyz(-60, 0, 0),
    to: xyz(60, 0, 0),
    fromAxis: xyz(1, 0, 0),
    toAxis: xyz(-1, 0, 0),
    fromStraight: 8,
    toStraight: 8,
    length: 143,
  }
  for (const [angle, direction] of [
    [undefined, [0, -1, 0]],
    [180, [0, 1, 0]],
    [90, [0, 0, -1]],
    [-90, [0, 0, 1]],
  ] as const) {
    const activeProfile = angle && { id: 'trial', label: 'Trial', hide: [], rotation: xyz(angle, 0, 0) }
    const chassis = { ...sampleCase(), size: xyz(320, 260, 190), activeProfile }
    const result = sampleEvaluation({ chassis })
    const world = routingSpace(result, { plan: {}, hidden: new Set() })
    assert.deepEqual(required(world.bounds).min, [-160, -130, -95])
    const { path, report } = required(solveFlexible([hose], structuredClone(world))[0])
    assert.ok(report.ok, report.reason)
    assert.ok(path && report.gravity)
    close(report.gravity.direction, [...direction])
    assert.equal(report.gravity.acceleration, 9.81)
    assert.ok(path.getPoint(0.5).dot(new Vector3(...direction)) > 10)
    close(path.getPoint(0).toArray(), hose.from)
    close(path.getPoint(1).toArray(), hose.to)
    assert.equal(report.length, hose.length)
  }
})

function rear() {
  const tip: Triple = [1, 2, 3]
  const board = {
    ...boardInfo(),
    mount: { thickness: 1.6, outliers: [] },
    peg: 'PEG',
    pegMount: { kind: 'rear-direct', along: xyz(1, 0, 0), up: xyz(0, -1, 0) },
    rules: { frame: { seats: { PEG: { axis: xyz(1, 0, 0), at: xyz(85, 15, -20) } } } },
  }
  const gpu = {
    size: xyz(172, 123, 42),
    edge: { tip },
    powerSocket: { at: xyz(21, 42, 9), out: xyz(0, 1, 0), up: xyz(0, 0, -1) },
    cableBounds: {
      version: 1,
      frame: { base: 'edge.tip', tip, unit: 'mm', axes: ['x', 'y', 'z'] },
      boxes: [{ id: 'board', owner: 'gpu', min: xyz(-7, 0, -2), max: xyz(40, 38, 16) }],
    },
  }
  const chassis = {
    ...sampleCase(),
    layout: 'bkb' as const,
    size: xyz(320, 400, 180),
    sideInnerZ: { negative: -88, positive: 84 },
  }
  const psu = {
    ...supply(),
    size: xyz(100, 63.5, 125),
    factor: 'SFX',
    gpu16Ports: 1,
    gpuLead: { overallLength: 350, source: 'test' },
  }
  const v = { chassis, board, gpu, psu }
  const result = {
    ...sampleEvaluation(v, {
      origin: xyz(-85, 85, 0),
      psu: {
        size: psu.size,
        center: xyz(20, -134, -26),
        axes: [
          [0, 1, 0],
          [0, 0, -1],
          [-1, 0, 0],
        ],
        box: { min: xyz(-42.5, -184, -57.75), max: xyz(82.5, -84, 5.75) },
      },
      rearDirect: {
        face: 'pegTip',
        capacity: 1,
        corner: [0, 70, -20],
        at: xyz(0, 70, -20),
        axes: [
          [1, 0, 0],
          [0, -1, 0],
          [0, 0, -1],
        ],
      },
    }),
    v,
  }
  result.rows.gpu = {
    role: 'gpu',
    name: 'Card',
    brand: 'Test',
    id: 'gpu',
    info: gpu,
    product: sampleProduct({ id: 'gpu', type: 2 }),
  }
  result.fit.gpuCable = { demand: 1, supplied: 1, shared: false, need8: 0 }
  const assets = {
    gpu: {},
    board: {
      profile: { targets: { peg: 'PEG' } },
      data: {
        dimensions: { width: 170, height: 170 },
        components: [
          { id: 'PCB', center: xyz(85, 85, -0.8), size: xyz(170, 170, 1.6) },
          { id: 'PEG', side: 'back', center: xyz(85, 15, -11), size: xyz(80, 8, 18) },
          { id: 'socket', side: 'back', center: xyz(105, 85, -26), size: xyz(20, 10, 10) },
        ],
      },
    },
    psu: {
      anchors: { center: new Vector3() },
      data: {
        dimensions: { width: 100, height: 125 },
        components: [
          {
            id: 'power',
            kind: 'connector',
            label: '12V-2x6',
            center: xyz(5, 62.5, 0),
            size: xyz(10, 20, 10),
          },
        ],
      },
    },
  }
  const layout = plan(result, assets, {})
  layout.hidden.add('socket')
  const space = () => routingSpace(result, layout, assets)
  const lines = () => powerLines(result, layout, assets, {})
  return { result, layout, assets, space, lines }
}

test('rear PEG and rotated modular outlet use the same card datum for solids and the 12+4 lead', () => {
  const { result, layout, lines, space } = rear()
  const [line] = lines()
  assert.ok(line != null)
  assert.equal(line.family, 'gpu')
  close(required(line.fromAxis), [0, 1, 0])
  close(required(line.from), [20, -65, -26])
  close(required(line.plugs?.[1]).at, [20, 30, -26])
  close(required(line.toAxis), [0, -1, 0])
  close(required(line.to), [20, 5, -26])
  close(required(line.plugs?.[1]).up, [0, 0, 1])
  const initial = space()
  const card = required(initial.obstacles.find((o) => o.label === '显卡'))
  close(card.min, [-7, 32, -36])
  close(card.max, [40, 70, -18])
  assert.ok(initial.obstacles.some((o) => o.label === 'PEG'))
  assert.equal(
    initial.obstacles.some((o) => o.label === 'socket'),
    false,
  )
  assert.ok(required(solveFlexible([line], initial)[0]).report.ok)
  layout.hidden.delete('socket')
  const blocked = required(solveFlexible(lines(), space())[0])
  assert.equal(blocked.report.ok, false)
  assert.match(required(blocked.report.reason), /socket/)
  layout.hidden.add('socket')
  assert.ok(required(solveFlexible(lines(), space())[0]).report.ok)
  result.v.gpu.powerSocket = corruptFixture(result.v.gpu.powerSocket, { up: undefined })
  close(required(lines()[0]?.plugs?.[1]).up, [0, 0, 1])
  assert.equal(required(lines()[0]).datumGrade, 'inferred')
})

test('the AC extension follows the rotated inlet once and disappears with a parked plug', () => {
  const { result, assets, lines, space } = rear()
  assets.psu.data.components.push({
    id: 'in',
    kind: 'connector',
    label: 'C14',
    center: [95, 62.5, 0],
    size: [10, 24, 16],
  })
  const activeProfile = { id: 'mount', rotation: xyz(180, 0, 0), hide: [] as string[] }
  const ac = {
    at: xyz(-100, -196, -26),
    axis: xyz(1, 0, 0),
    plug: 'iec',
    plugAt: xyz(1, 2, 3),
    plugAxis: xyz(0, 1, 0),
    exit: xyz(-19, -10, 3),
    exitAxis: xyz(-1, 0, 0),
    radius: 2,
  }
  Object.assign(result.v.chassis, { activeProfile, mounts: { psu: { across: [-1, 0, 0], ac } } })
  const [extension] = lines()
  assert.ok(extension != null)
  assert.equal(extension.family, 'ac')
  close(required(extension.from), ac.at)
  close(required(extension.to), [0, -196, -26])
  close(required(extension.toAxis), [-1, 0, 0])
  assert.ok(required(solveFlexible([extension], space())[0]).report.ok)
  activeProfile.hide.push('iec')
  assert.deepEqual(
    lines().map((line) => line.family),
    ['gpu'],
  )
})

test('rejected and unregistered hardware cannot leave a live lead in the previous pose', () => {
  const { result, lines, space } = rear()
  for (const key of ['gpu', 'board', 'psu', 'chassis']) {
    result.unplaced.add(key)
    assert.deepEqual(lines(), [])
    const host = key === 'psu' ? 'psu' : 'gpu'
    assert.equal(
      space().obstacles.some((o: { host?: string }) => o.host === host),
      false,
    )
    result.unplaced.delete(key)
  }
  result.v.psu.gpu16Ports = 2
  assert.match(required(lines()[0]?.unavailable), /外廓约 230 mm/)
  result.v.gpu.powerSocket.out = [0, 0, 1]
  result.v.gpu.powerSocket.up = [0, 1, 0]
  const [missing] = lines()
  assert.ok(missing != null)
  assert.equal(missing.unassessed, true)
  assert.match(required(missing.unavailable), /62 mm/)
  assert.equal(missing.from, undefined)
  result.v.psu.gpu16Ports = 1
  result.v.gpu.powerSocket.up = [0, 0, 1]
  assert.equal(required(lines()[0]).unassessed, true)
  result.v.gpu.powerSocket.up = [0, 1, 0]
  Object.assign(result.v.gpu.powerSocket, { type: 'pcie8', pins: 8 })
  assert.equal(required(lines()[0]).unassessed, true)
})

test('inactive owners drop out of the fit-space openings, stock fans and occupied slot covers', () => {
  const zone = (owner: string) => ({
    owner,
    id: owner,
    label: owner,
    role: 'channel' as const,
    at: xyz(2, 0, -20),
    size: xyz(42, 80, 14),
  })
  const owners = ['tray', 'parked', 'slot', 'riser']
  const chassis = {
    ...sampleCase(),
    activeProfile: {
      id: 'flipped',
      label: 'Flipped',
      hide: ['parked'],
      rotation: xyz(180, 0, 0),
      moves: [{ ids: ['tray'], translation: xyz(0, 0, 100) }],
    },
    keepouts: owners.map((owner) => ({ owner, label: owner, min: xyz(0, 0, -34), max: xyz(4, 5, -30) })),
    mounts: {
      ...caseMounts(),
      fans: [
        {
          ...fanMount('parked'),
          installed: ['parked'],
          installedThickness: 25,
          at: xyz(0, 0, 0),
          into: xyz(0, 0, -1),
          size: 120,
        },
      ],
    },
    routing: { version: 1 as const, zones: owners.map(zone), patterns: [], sources: [] },
  }
  const result = sampleEvaluation(
    { chassis },
    {
      powerMount: { id: 'tray', label: 'Tray', move: ['tray'], offset: [8, 0, 0] },
      activeProfile: chassis.activeProfile,
    },
  )
  const layout = {
    hidden: new Set<string>(),
    center: new Vector3(),
    plan: {},
    riserParts: ['riser'],
    expansionParts: ['slot'],
  }
  const world = routingSpace(result, layout)
  assert.equal(world.obstacles.length, 1)
  close(required(world.obstacles[0]).min, [8, 0, -34])
  assert.equal(required(world.tray).channels.length, 1)
  close(required(world.tray?.channel).at, [10, 0, -20])
  const free = routingSpace(result, { ...layout, freeRoute: true })
  assert.equal(free.tray, undefined)
  assert.deepEqual(free.obstacles, world.obstacles)
})

test('a short 8-pin card needs a keyed outlet and a matching PSU lead before routing', () => {
  const { result, layout, assets, lines, space } = rear()
  Object.assign(result.v.gpu, { gpu8: 1 })
  Reflect.deleteProperty(result.fit, 'gpuCable')
  const seated = required(layout.plan.gpu).pop()
  Object.assign(layout, { dims: [{ id: 'gpu', size: [172, 123, 42] }] })
  const pending = required(lines()[0])
  assert.match(required(pending.id), /8 针/)
  assert.ok(pending.unassessed)
  assert.equal(pending.plugs, undefined)
  required(layout.plan.gpu).push(required(seated))
  layout.dims = []
  assert.ok(required(lines()[0]).unassessed)
  // Existing measured Type 5 connector revision. CPU and GPU must
  // take different physical sockets even when the nearest one is busy.
  const id = 'corsair-sf1000',
    hash = 'v-3a90238a668346'
  Object.assign(result.rows, { psu: { id, product: { assembly: { hash } } } })
  Object.assign(result.v.psu, { eps: 1 })
  Object.assign(result.v.board, {
    eps: 1,
    headers: [{ id: 'eps', type: 'eps', pins: 8, at: [80, 85, 12], out: [0, 0, 1], up: [0, -1, 0] }],
  })
  Object.assign(assets.psu.data, {
    id,
    hash,
    components: [1, 2].map((i) => ({
      id: 'cpu-pcie-' + i,
      kind: 'connector',
      label: 'PCIe / CPU · Type 5 八针 ' + i,
      size: [13.09, 15.65, 8.797],
      center: [6.545, i === 1 ? 82.5 : 62.5, 0.7135],
    })),
  })
  const [eps, gpu] = lines()
  assert.ok(eps != null)
  assert.ok(gpu != null)
  assert.equal(eps.family, 'eps')
  assert.equal(required(eps.plugs?.[0]).pitch, 3)
  assert.equal(fitting(8, required(eps.plugs?.[1])).pitch, 4.2)
  close(required(eps.plugs?.[0]).at, [0, -84, -26])
  assert.equal(gpu.psuPort, 'cpu-pcie-2')
  assert.equal(gpu.family, 'gpu')
  assert.equal(gpu.cores, 8)
  assert.equal(fitting(8, required(gpu.plugs?.[0])).pitch, 3)
  assert.equal(fitting(8, required(gpu.plugs?.[1])).pitch, 4.2)
  assert.equal(gpu.overall, 400)
  close(required(gpu.plugs?.[1]).at, [20, 30, -26])
  close(required(gpu.toAxis), [0, -1, 0])
  const { path, report } = required(solveFlexible([gpu], space())[0])
  assert.ok(report.ok, report.reason)
  assertConnected(gpu)
  const wires = required(conductorPaths(required(path), gpu))
  assert.equal(wires.length, 8)
  for (const [end, pitch] of [
    [0, 3],
    [-1, 4.2],
  ] as const) {
    const gaps: number[] = []
    for (const wire of wires.slice(1))
      gaps.push(required(wire.points.at(end)).distanceTo(required(wires[0]?.points.at(end))))
    assert.ok(Math.abs(Math.min(...gaps) - pitch) < 1e-6)
  }
  const tight = space()
  tight.obstacles.push({ min: [15, -80, -30], max: [25, -79, -22], label: 'bracket' })
  assert.match(required(solveFlexible([gpu], tight)[0]?.report.reason), /电源插头.*bracket/)
  // A fan across the first elbow sends the CPU lead to the other socket.
  // Removing the fan restores the original mapping without stale ports.
  Object.assign(required(result.fit.case), { fans: [{ box: { min: [-8, -42, -11], max: [1, -30, 4] } }] })
  const [rerouted, alternative] = lines()
  assert.ok(rerouted != null)
  assert.ok(alternative != null)
  close(required(rerouted.plugs?.[0]).at, [20, -84, -26])
  assert.equal(alternative.psuPort, 'cpu-pcie-1')
  result.unplaced.add('fan')
  assert.equal(required(lines()[1]).psuPort, 'cpu-pcie-2')
  result.unplaced.delete('fan')
  const socket = result.v.gpu.powerSocket
  Reflect.deleteProperty(result.v.gpu, 'powerSocket')
  assert.ok(required(lines()[1]).unassessed)
  assert.equal(required(lines()[1]).plugs, undefined)
  result.v.gpu.powerSocket = socket
  result.v.gpu.powerSocket = corruptFixture(result.v.gpu.powerSocket, { up: undefined })
  assert.ok(required(lines()[1]).unassessed)
})

test('a rigid GPU power plug cannot pass through an installed rail before the flexible run starts', () => {
  const { result, lines, space } = rear()
  const rail = { min: xyz(15, 24, -30), max: xyz(25, 25, -22), label: 'rail' }
  const world = space()
  world.obstacles.push(rail)
  const [blocked] = solveFlexible(lines(), world)
  assert.ok(blocked != null)
  assert.equal(blocked.report.ok, false)
  assert.match(required(blocked.report.reason), /rail/)
  assert.equal(blocked.path, undefined)
  // An inferred latch direction is insufficient for a rigid rejection.
  result.v.gpu.powerSocket = corruptFixture(result.v.gpu.powerSocket, { up: undefined })
  assert.ok(required(solveFlexible(lines(), world)[0]).report.ok)
  result.v.gpu.powerSocket.up = [0, 0, -1]
  rail.min[1] = 30
  rail.max[1] = 31
  assert.ok(required(solveFlexible(lines(), world)[0]).report.ok)
})

// A side-facing modular row opposite a fan needs room to return to the
// narrow passage between the fan and the cooler. Rotate the entire problem
// around the space diagonal to exercise a different pair of departure axes.
function exampleBank(rotated: boolean) {
  const rotate = (p: Triple): Triple => (rotated ? [p[2], p[0], p[1]] : p)
  const fixture = (min: Triple, max: Triple) => ({ min: rotate(min), max: rotate(max) })
  const space = {
    bounds: fixture([-136, -38, -98], [79, 266, 54]),
    obstacles: [
      fixture([-100, -34, -12], [-0.5, 91, 52]),
      fixture([-106, 120, -27], [18, 240, 40]),
      fixture([46, 66, -92], [73, 206, 47]),
      fixture([-130, 82, -36], [40, 252, -33]),
    ],
  }
  const commonPlug = {
    id: 'head',
    at: rotate([33, 214, -22]),
    axis: rotate([0, 0, 1]),
    depth: 16,
    size: xy(51, 11),
    up: rotate([1, 0, 0]),
  }
  function run(cores: number, radius: number, y: number, z: number, x2: number, y2: number, width: number) {
    const eps = cores === 8
    const plug = {
      at: rotate([0, y, z]),
      axis: rotate([1, 0, 0]),
      depth: 14.35,
      size: xy(width, 7.7),
      up: rotate([0, 0, 1]),
      pitch: 3,
    }
    return {
      id: 'lead-' + cores,
      kind: 'wire',
      family: eps ? 'eps' : 'atx',
      cores,
      radius,
      length: 490,
      lengthMode: 'maximum',
      from: rotate([14.35, y, z]),
      to: rotate([x2, y2, -6]),
      fromStraight: eps ? 12 : 14,
      toStraight: eps ? 4 : 12,
      fromAxis: plug.axis,
      toAxis: commonPlug.axis,
      ...(eps
        ? {
            plugs: [
              plug,
              { ...commonPlug, at: rotate([x2, y2, -22]), size: xy(18, 11), up: rotate([0, 1, 0]) },
            ],
          }
        : { plugs: [plug], bundle: 'board-power', commonPlug }),
    }
  }
  return {
    space,
    lines: [
      run(8, 3.7, 0, 0, -12.5, 247, 14.7),
      run(18, 5.2, 29, 28, 33, 224.5, 28.8),
      run(10, 4, 1.6, 28, 33, 199.3, 17.5),
    ],
  }
}

test('a blocked modular row can feed both ATX branches and EPS simultaneously after rotation', () => {
  for (const rotated of [false, true]) {
    const { lines, space } = exampleBank(rotated)
    const original = structuredClone(space)
    const routes = solveFlexible(lines, space)
    assert.equal(routes.length, 3)
    for (const [i, line] of lines.entries()) {
      const { report, path } = required(routes[i])
      assert.ok(report.ok, report.reason)
      assert.ok(path)
      assert.ok(required(report.length) <= line.length)
      assert.ok(required(report.tightestRadius) >= required(report.minBendRadius))
      assert.ok(required(report.clearance) >= 0 && required(report.side) >= 0)
      assert.equal(report.separation, null) // Only compliant sleeves remain in this fixture.
      close(path.getPoint(0).toArray(), line.from)
      close(path.getPoint(1).toArray(), line.to)
      const outlet: Plug = required(line.plugs[0])
      assert.equal(fitting(line.cores, outlet).pitch, 3)
      const tracks = required(conductorPaths(path, line))
      assert.equal(tracks.length, line.cores)
      const x = required(tracks[0]?.points[0])
      let pitch = Infinity
      for (const t of tracks.slice(1)) pitch = Math.min(pitch, x.distanceTo(required(t.points[0])))
      assert.ok(Math.abs(pitch - 3) < 1e-6)
    }
    assert.deepEqual(space, original)
  }
})

test('paired fixed-length hoses turn past their ferrules in a shallow bay, but stop at a solid obstruction', () => {
  const lines = [0, 1].map((i) => ({
    id: 'hose-' + i,
    kind: 'hose',
    family: 'hose',
    bundle: 'loop',
    from: xyz(0, i ? -23.2 : 0, 0),
    to: xyz(i ? -56.795 : -104.795, 84.39, -109.332),
    fromOwner: 'port-' + i,
    fromAxis: xyz(0, 0, 1),
    toAxis: xyz(0, 0, 1),
    length: 400,
    radius: 6.23,
    minBendRadius: 41.67,
  }))
  const obstacles = lines.map(({ from: [, y], fromOwner }) => ({
    port: fromOwner,
    min: xyz(-10, y - 7.57, -29),
    max: xyz(7.57, y + 7.57, 0.005),
  }))
  const bounds = { min: xyz(-164, -415, -157), max: xyz(239, 118, 50.23) }
  const result = solveFlexible(lines, { obstacles, bounds })
  for (const [i, line] of lines.entries()) {
    const { path, report } = required(result[i])
    assert.equal(report.ok, true, report.reason)
    assert.ok(path?.getLength)
    assert.ok(
      Math.abs(path.getLength() - line.length) < 1e-4 &&
        required(report.tightestRadius) >= line.minBendRadius,
    )
    close(path.getPoint(0).toArray(), [...line.from])
    close(path.getPoint(1).toArray(), line.to)
    for (let k = 0; k <= 256; k++) {
      const u = k / 256
      const p: InstanceType<typeof Vector3> = path.getPoint(u),
        d: InstanceType<typeof Vector3> = path.getTangent(u)
      const edge: number = line.radius * Math.sqrt(Math.max(0, 1 - d.z * d.z))
      assert.ok(p.z + edge <= bounds.max[2])
      if (Math.abs(p.x) < 7 && Math.abs(p.y - line.from[1]) < 7) assert.ok(p.z - edge >= -1e-6)
    }
  }
  // A real plate across the outlet and a too-close side panel both block the loop.
  for (const w of [
    { obstacles: [...obstacles, { min: xyz(-40, -60, 1), max: xyz(40, 60, 2) }], bounds },
    { obstacles, bounds: { ...bounds, max: xyz(239, 118, 47) } },
  ])
    for (const q of solveFlexible(lines, w)) assert.equal(q.report.ok, false)
})

test('an outward-facing fan lead follows an open rim in either direction and respects a sealed top', () => {
  for (const dx of [-1, 1]) {
    const line = {
      id: 'bank',
      kind: 'wire',
      family: 'pwm',
      termination: 'pwm',
      cores: 4,
      radius: 1.9,
      lengthMode: 'maximum',
      length: 820,
      minBendRadius: 11.4,
      from: xyz(dx * 155, -100, -66),
      fromAxis: xyz(dx, 0, 0),
      fromStraight: 4,
      to: xyz(-dx * 14, 210, 24),
      toAxis: xyz(0, 0, 1),
      toStraight: 5,
    }
    const bounds = { min: xyz(-178, -260, -100), max: xyz(178, 260, 100) }
    const obstacles = [
      { min: xyz(-154, -155, -100), max: xyz(154, 222, -30) },
      { min: xyz(-178, -260, -2), max: xyz(178, 225, 0) },
      { min: xyz(-178, 245, -100), max: xyz(178, 260, 100) },
    ]
    const { path, report } = required(solveFlexible([line], { bounds, obstacles })[0])
    assert.ok(report.ok, report.reason)
    assert.ok(path?.getLength)
    close(path.getPoint(0).toArray(), line.from)
    close(path.getPoint(1).toArray(), line.to)
    assert.ok(required(report.tightestRadius) >= line.minBendRadius && path.getLength() <= line.length)
    const samples = Array.from({ length: 2049 }, (_, i) => path.getPoint(i / 2048)).filter(
      (p) => Math.abs(p.z + 1) < 1,
    )
    assert.ok(samples.length && samples.every((p) => p.y >= 225 + line.radius && p.y <= 245 - line.radius))
    obstacles.push({ min: [-178, 225, -2], max: [178, 245, 0] })
    assert.equal(required(solveFlexible([line], { bounds, obstacles })[0]).report.ok, false)
  }
})

test('rotating pump fittings move with both hose starts and preserve pair clearance', () => {
  const lines = [0, 1].map((i) => ({
    id: 'inlet-' + i,
    kind: 'hose',
    family: 'hose',
    bundle: 'cooler-loop',
    from: xyz(i ? -61.806 : -38.606, 88.76, 53.7965),
    to: xyz(i ? -76.361 : -124.361, 233.2, -57.8575),
    fromAxis: xyz(0, 0, 1),
    toAxis: xyz(0, 0, 1),
    radius: 6.23,
    length: 400,
    minBendRadius: 41.67,
    fromOwner: 'collar-' + i,
    swivel: {
      pivot: xyz(i ? -61.806 : -38.606, 88.76, 31.5665),
      axis: xyz(0, -1, 0),
      min: i ? -20 : -75,
      max: i ? 75 : 20,
      radius: 7.57,
      parts: ['collar-' + i],
    },
  }))
  const room = {
    bounds: { min: xyz(-183.811, -267, -105.2975), max: xyz(219.639, 267, 101.7025) },
    obstacles: [{ min: xyz(-170, -120, -4.3), max: xyz(40, 226.5, -0.3) }],
  }
  const solved = solveFlexible(lines, room)
  for (const [i, { report, path }] of solved.entries()) {
    const h = required(lines[i]),
      v = report.swivel
    assert.ok(report.ok && v && v.angle >= h.swivel.min && v.angle <= h.swivel.max)
    const pivot = new Vector3(...h.swivel.pivot),
      axis = new Vector3(...h.swivel.axis)
    const expected = new Vector3(...h.from)
      .sub(pivot)
      .applyAxisAngle(axis, (v.angle * Math.PI) / 180)
      .add(pivot)
    close(required(path).getPoint(0).toArray(), expected.toArray())
    close(required(path).getPoint(1).toArray(), h.to)
    assert.ok(required(report.separation) >= 0.6 && Math.abs(required(path).length - h.length) < 0.001)
  }
  for (let j = 0; j <= 100; j++) {
    const p = required(solved[0]?.path).getPoint(j / 100)
    for (let k = 0; k <= 100; k++)
      assert.ok(p.distanceTo(required(solved[1]?.path).getPoint(k / 100)) >= 2 * required(lines[0]).radius)
  }
  const blocked = solveFlexible(lines, {
    ...room,
    obstacles: [{ min: [-185, -267, -20], max: [220, 267, 0] }],
  })
  assert.ok(blocked.every((c) => !c.path))
})
test('two flexible signal leads can cross but a solid ribbon remains a keepout', () => {
  const a = {
    id: 'aux',
    family: 'pwm',
    kind: 'wire',
    length: 100,
    lengthMode: 'maximum',
    radius: 1,
    from: xyz(0, 0, 0),
    to: xyz(100, 0, 0),
    fromAxis: xyz(1, 0, 0),
    toAxis: xyz(-1, 0, 0),
  }
  const b = {
    ...a,
    id: 'control',
    from: xyz(50, -50, 0),
    to: xyz(50, 50, 0),
    fromAxis: xyz(0, 1, 0),
    toAxis: xyz(0, -1, 0),
  }
  const both = solveFlexible([a, b], {})
  assert.ok(both.every((r: { report: { ok: boolean } }) => r.report.ok))
  assert.equal(required(both[0]).report.separation, null)
  const blocked = solveFlexible([a], {
    obstacles: [{ label: 'ribbon', min: [45, -20, -20], max: [55, 20, 20] }],
  })
  assert.equal(required(blocked[0]).report.ok, false)
})

test('Missing modular tails or a missing seating direction cannot silently erase the main ATX lead', () => {
  const { assets, lines } = rear()
  const atx = () => lines().filter((h) => h.family === 'atx')
  assert.equal(atx().length, 0)
  const inlet = {
    id: 'ATX_PWR1',
    center: xyz(35, 50, 10),
    size: xyz(60, 10, 16),
    label: '24-pin ATX',
  }
  assets.board.data.components.push(inlet)
  assert.equal(atx().length, 1)
  assert.equal(required(atx()[0]).unassessed, true)
  assert.match(required(atx()[0]?.unavailable), /24/)
})

test('a populated M.2 seat occupies space from its actual plug, including flipped and carrier seats', async () => {
  const { Quaternion } = await import('three')
  const at = new Vector3(10, 20, 30)
  const base = {
    face: 'plug',
    slot: 'system',
    center: at,
    rot: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2),
  }
  const layout = {
    hidden: new Set<string>(),
    plan: {
      drive: [base],
      second: [{ ...base, slot: 'extra', assetKey: 'disk@extra', rot: new Quaternion(1, 0, 0, 0) }],
    },
  }
  const row = {
    role: 'drive' as const,
    name: 'M.2',
    brand: 'Test',
    id: 'disk',
    info: { form: 'M.2', single: true },
    product: sampleProduct({
      id: 'disk',
      type: 4,
      assembly: { hash: 'test', width: 80, height: 22, depth: 2.2, areas: [] },
    }),
  }
  const unit = (role: MountedDrive['role'], key: string): MountedDrive => ({
    role,
    key,
    choice: { id: row.id, key },
    row,
    m2: {
      manual: true,
      link: 'PCIe',
      slot: { name: key, origin: 'board', gen: 4, width: 4, formats: [2280] },
    },
  })
  const result = sampleEvaluation({ chassis: { ...sampleCase(), size: [300, 300, 300] } })
  result.fit.storage.units = [unit('drive', 'system'), unit('second', 'extra'), unit('second', 'absent')]
  const plug = new Vector3(30, 1, 0)
  const assets = {
    'disk@extra': { size: new Vector3(60, 22, 4), anchors: { center: new Vector3(0, 2, 1), plug } },
  }
  const read = () => routingSpace(result, layout, assets).obstacles.filter((o) => o.label?.startsWith('M.2'))
  const [one, two] = read()
  assert.ok(one != null)
  assert.ok(two != null)
  assert.equal(read().length, 2)
  close(one.min, [-1, 20, 29.6])
  close(one.max, [21, 100, 31.8])
  close(two.min, [-50, 8, 27])
  close(two.max, [10, 30, 31])
  close(plug.toArray(), [30, 1, 0])
  result.unplaced.add('disk@extra')
  assert.equal(read().length, 1)
  result.unplaced.add('board')
  assert.equal(read().length, 0)
})

test('an open rack leaves the component side free without erasing real side panels or rails', () => {
  const chassis = {
    ...sampleCase(),
    size: xyz(470, 513, 285),
    maxAir: 300,
    mounts: { ...caseMounts(), board: { ...caseMounts().board, at: xyz(-186.5, 205.5, 27.6) } },
  }
  const bounds = (mode: Pick<ChassisInfo, 'openFrame' | 'sideInnerZ'>) =>
    routingSpace(sampleEvaluation({ chassis: { ...chassis, ...mode } }), { plan: {}, hidden: new Set() })
      .bounds
  assert.equal(required(bounds({})).max[2], 142.5)
  assert.equal(required(bounds({ openFrame: true })).max[2], 327.6)
  assert.equal(required(bounds({ openFrame: true })).min[2], -142.5)
  // Legacy open racks may describe only the remaining panel.
  const singlePanel = corruptFixture<ChassisInfo>(
    { ...chassis, openFrame: true },
    { sideInnerZ: { positive: 139 } },
  )
  assert.equal(required(bounds(singlePanel)).max[2], 139)
})
