import assert from 'node:assert/strict'
import test from 'node:test'

// These JS workspaces ship ES modules without TypeScript declarations.
const load = (name: string) => import(name)
const { Vector3 } = await load('three')
const { plan } = await load('@partscope/fit/placement')
const { conductorPaths, fitting } = await load('@partscope/fit/conductors')
const { solveFlexible } = await load('@partscope/fit/flex')
const { powerLines, routingSpace } = await load('@partscope/fit/routing')

function close(actual: number[], expected: number[]) {
  assert.ok(new Vector3(...actual).distanceTo(new Vector3(...expected)) < 1e-6, actual + ' ≠ ' + expected)
}

test('gravity follows physical down while connectors and walls stay in fit millimetres', () => {
  const hose = {
    id: 'loop',
    kind: 'hose',
    radius: 4,
    from: [-60, 0, 0],
    to: [60, 0, 0],
    fromAxis: [1, 0, 0],
    toAxis: [-1, 0, 0],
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
    const activeProfile = angle && { id: 'trial', rotation: [angle, 0, 0] }
    const chassis = { size: [320, 260, 190], activeProfile }
    const result = { v: { chassis }, fit: { case: { fans: [] } }, unplaced: new Set() }
    const world = routingSpace(result, { plan: {} })
    assert.deepEqual(world.bounds.min, [-160, -130, -95])
    const [{ path, report }] = solveFlexible([hose], structuredClone(world))
    assert.ok(report.ok, report.reason)
    close(report.gravity.direction, [...direction])
    assert.equal(report.gravity.acceleration, 9.81)
    assert.ok(path.getPoint(0.5).dot(new Vector3(...direction)) > 10)
    close(path.getPoint(0).toArray(), hose.from)
    close(path.getPoint(1).toArray(), hose.to)
    assert.equal(report.length, hose.length)
  }
})

function rear() {
  const tip = [1, 2, 3]
  const board = {
    w: 170,
    h: 170,
    mount: { thickness: 1.6 },
    peg: 'PEG',
    pegMount: { kind: 'rear-direct', along: [1, 0, 0], up: [0, -1, 0] },
    rules: { frame: { seats: { PEG: { at: [85, 15, -20] } } } },
  }
  const gpu = {
    edge: { tip },
    powerSocket: { at: [21, 42, 9], out: [0, 1, 0], up: [0, 0, -1] as number[] | undefined },
    cableBounds: {
      version: 1,
      frame: { base: 'edge.tip', tip },
      boxes: [{ min: [-7, 0, -2], max: [40, 38, 16] }],
    },
  }
  const chassis = { layout: 'bkb', size: [320, 400, 180], sideInnerZ: { negative: -88, positive: 84 } }
  const result = {
    v: { chassis, board, gpu, psu: { gpu16Ports: 1, gpuLead: { overallLength: 350 } } },
    rows: { gpu: { product: {} } },
    unplaced: new Set<string>(),
    fit: {
      case: {
        fans: [],
        origin: [-85, 85, 0],
        psu: {
          center: [20, -134, -26],
          axes: [
            [0, 1, 0],
            [0, 0, -1],
            [-1, 0, 0],
          ],
          box: { min: [-42.5, -184, -57.75], max: [82.5, -84, 5.75] },
        },
        rearDirect: {
          face: 'pegTip',
          at: [0, 70, -20],
          axes: [
            [1, 0, 0],
            [0, -1, 0],
            [0, 0, -1],
          ],
        },
      },
      gpuCable: { demand: 1 },
    },
  }
  const assets = {
    gpu: {},
    board: {
      profile: { targets: { peg: 'PEG' } },
      data: {
        dimensions: { width: 170, height: 170 },
        components: [
          { id: 'PCB', center: [85, 85, -0.8], size: [170, 170, 1.6] },
          { id: 'PEG', side: 'back', center: [85, 15, -11], size: [80, 8, 18] },
          { id: 'socket', side: 'back', center: [105, 85, -26], size: [20, 10, 10] },
        ],
      },
    },
    psu: {
      anchors: { center: new Vector3() },
      data: {
        dimensions: { width: 100, height: 125 },
        components: [
          { id: 'power', kind: 'connector', label: '12V-2x6', center: [5, 62.5, 0], size: [10, 20, 10] },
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
  assert.equal(line.family, 'gpu')
  close(line.fromAxis, [0, 1, 0])
  close(line.from, [20, -65, -26])
  close(line.plugs[1].at, [20, 30, -26])
  close(line.toAxis, [0, -1, 0])
  close(line.to, [20, 5, -26])
  close(line.plugs[1].up, [0, 0, 1])
  const initial = space()
  const card = initial.obstacles.find((o: { label: string }) => o.label === '显卡')
  close(card.min, [-7, 32, -36])
  close(card.max, [40, 70, -18])
  assert.ok(initial.obstacles.some((o: { label: string }) => o.label === 'PEG'))
  assert.equal(
    initial.obstacles.some((o: { label: string }) => o.label === 'socket'),
    false,
  )
  assert.ok(solveFlexible([line], initial)[0].report.ok)
  layout.hidden.delete('socket')
  const blocked = solveFlexible(lines(), space())[0]
  assert.equal(blocked.report.ok, false)
  assert.match(blocked.report.reason, /socket/)
  layout.hidden.add('socket')
  assert.ok(solveFlexible(lines(), space())[0].report.ok)
  result.v.gpu.powerSocket.up = undefined
  close(lines()[0].plugs[1].up, [0, 0, 1])
  assert.equal(lines()[0].datumGrade, 'inferred')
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
  const activeProfile = { id: 'mount', rotation: [180, 0, 0], hide: [] as string[] }
  const ac = {
    at: [-100, -196, -26],
    axis: [1, 0, 0],
    plug: 'iec',
    plugAt: [1, 2, 3],
    plugAxis: [0, 1, 0],
    exit: [-19, -10, 3],
    exitAxis: [-1, 0, 0],
    radius: 2,
  }
  Object.assign(result.v.chassis, { activeProfile, mounts: { psu: { across: [-1, 0, 0], ac } } })
  const [extension] = lines()
  assert.equal(extension.family, 'ac')
  close(extension.from, ac.at)
  close(extension.to, [0, -196, -26])
  close(extension.toAxis, [-1, 0, 0])
  assert.ok(solveFlexible([extension], space())[0].report.ok)
  activeProfile.hide.push('iec')
  assert.deepEqual(
    lines().map((line: { family: string }) => line.family),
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
  assert.match(lines()[0].unavailable, /外廓约 230 mm/)
  result.v.gpu.powerSocket.out = [0, 0, 1]
  result.v.gpu.powerSocket.up = [0, 1, 0]
  const [missing] = lines()
  assert.equal(missing.unassessed, true)
  assert.match(missing.unavailable, /62 mm/)
  assert.equal(missing.from, undefined)
  result.v.psu.gpu16Ports = 1
  result.v.gpu.powerSocket.up = [0, 0, 1]
  assert.equal(lines()[0].unassessed, true)
  result.v.gpu.powerSocket.up = [0, 1, 0]
  Object.assign(result.v.gpu.powerSocket, { type: 'pcie8', pins: 8 })
  assert.equal(lines()[0].unassessed, true)
})

test('inactive owners drop out of the fit-space openings, stock fans and occupied slot covers', () => {
  const zone = (owner: string) => ({
    owner,
    id: owner,
    label: owner,
    role: 'channel',
    at: [2, 0, -20],
    size: [42, 80, 14],
  })
  const owners = ['tray', 'parked', 'slot', 'riser']
  const chassis = {
    activeProfile: {
      id: 'flipped',
      hide: ['parked'],
      rotation: [180, 0, 0],
      moves: [{ ids: ['tray'], translation: [0, 0, 100] }],
    },
    keepouts: owners.map((owner) => ({ owner, label: owner, min: [0, 0, -34], max: [4, 5, -30] })),
    mounts: {
      fans: [{ installed: ['parked'], installedThickness: 25, at: [0, 0, 0], into: [0, 0, -1], size: 120 }],
    },
    routing: { version: 1, zones: owners.map(zone) },
  }
  const fit = {
    case: {
      fans: [],
      powerMount: { move: ['tray'], offset: [8, 0, 0] },
      activeProfile: chassis.activeProfile,
    },
  }
  const result = { v: { chassis }, fit, unplaced: new Set() }
  const layout = { center: new Vector3(), plan: {}, riserParts: ['riser'], expansionParts: ['slot'] }
  const world = routingSpace(result, layout)
  assert.equal(world.obstacles.length, 1)
  close(world.obstacles[0].min, [8, 0, -34])
  assert.equal(world.tray.channels.length, 1)
  close(world.tray.channel.at, [10, 0, -20])
  const free = routingSpace(result, { ...layout, freeRoute: true })
  assert.equal(free.tray, undefined)
  assert.deepEqual(free.obstacles, world.obstacles)
})

test('a short 8-pin card needs a keyed outlet and a matching PSU lead before routing', () => {
  const { result, layout, assets, lines, space } = rear()
  Object.assign(result.v.gpu, { gpu8: 1 })
  Reflect.deleteProperty(result.fit, 'gpuCable')
  const seated = layout.plan.gpu.pop()
  Object.assign(layout, { dims: [{ id: 'gpu', size: [172, 123, 42] }] })
  const pending = lines()[0]
  assert.match(pending.id, /8 针/)
  assert.ok(pending.unassessed)
  assert.equal(pending.plugs, undefined)
  layout.plan.gpu.push(seated)
  layout.dims = []
  assert.ok(lines()[0].unassessed)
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
  assert.equal(eps.family, 'eps')
  assert.equal(eps.plugs[0].pitch, 3)
  assert.equal(fitting(8, eps.plugs[1]).pitch, 4.2)
  close(eps.plugs[0].at, [0, -84, -26])
  assert.equal(gpu.psuPort, 'cpu-pcie-2')
  assert.equal(gpu.family, 'gpu')
  assert.equal(gpu.cores, 8)
  assert.equal(fitting(8, gpu.plugs[0]).pitch, 3)
  assert.equal(fitting(8, gpu.plugs[1]).pitch, 4.2)
  assert.equal(gpu.overall, 400)
  close(gpu.plugs[1].at, [20, 30, -26])
  close(gpu.toAxis, [0, -1, 0])
  const [{ path, report }] = solveFlexible([gpu], space())
  assert.ok(report.ok, report.reason)
  const wires = conductorPaths(path, gpu)
  assert.equal(wires.length, 8)
  for (const [end, pitch] of [
    [0, 3],
    [-1, 4.2],
  ] as const) {
    const gaps = []
    for (const wire of wires.slice(1)) gaps.push(wire.points.at(end).distanceTo(wires[0].points.at(end)))
    assert.ok(Math.abs(Math.min(...gaps) - pitch) < 1e-6)
  }
  const tight = space()
  tight.obstacles.push({ min: [15, -80, -30], max: [25, -79, -22], label: 'bracket' })
  assert.match(solveFlexible([gpu], tight)[0].report.reason, /电源插头.*bracket/)
  // A fan across the first elbow sends the CPU lead to the other socket.
  // Removing the fan restores the original mapping without stale ports.
  Object.assign(result.fit.case, { fans: [{ box: { min: [-8, -42, -11], max: [1, -30, 4] } }] })
  const [rerouted, alternative] = lines()
  close(rerouted.plugs[0].at, [20, -84, -26])
  assert.equal(alternative.psuPort, 'cpu-pcie-1')
  result.unplaced.add('fan')
  assert.equal(lines()[1].psuPort, 'cpu-pcie-2')
  result.unplaced.delete('fan')
  const socket = result.v.gpu.powerSocket
  Reflect.deleteProperty(result.v.gpu, 'powerSocket')
  assert.ok(lines()[1].unassessed)
  assert.equal(lines()[1].plugs, undefined)
  result.v.gpu.powerSocket = socket
  result.v.gpu.powerSocket.up = undefined
  assert.ok(lines()[1].unassessed)
})

test('a rigid GPU power plug cannot pass through an installed rail before the flexible run starts', () => {
  const { result, lines, space } = rear()
  const rail = { min: [15, 24, -30], max: [25, 25, -22], label: 'rail' }
  const world = space()
  world.obstacles.push(rail)
  const [blocked] = solveFlexible(lines(), world)
  assert.equal(blocked.report.ok, false)
  assert.match(blocked.report.reason, /rail/)
  assert.equal(blocked.path, undefined)
  // An inferred latch direction is insufficient for a rigid rejection.
  result.v.gpu.powerSocket.up = undefined
  assert.ok(solveFlexible(lines(), world)[0].report.ok)
  result.v.gpu.powerSocket.up = [0, 0, -1]
  rail.min[1] = 30
  rail.max[1] = 31
  assert.ok(solveFlexible(lines(), world)[0].report.ok)
})

// A side-facing modular row opposite a fan needs room to return to the
// narrow passage between the fan and the cooler. Rotate the entire problem
// around the space diagonal to exercise a different pair of departure axes.
function exampleBank(rotated: boolean) {
  const rotate = (p: number[]) => (rotated ? [p[2]!, p[0]!, p[1]!] : p)
  const fixture = (min: number[], max: number[]) => ({ min: rotate(min), max: rotate(max) })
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
    size: [51, 11],
    up: rotate([1, 0, 0]),
  }
  function run(cores: number, radius: number, y: number, z: number, x2: number, y2: number, width: number) {
    const eps = cores === 8
    const plug = {
      at: rotate([0, y, z]),
      axis: rotate([1, 0, 0]),
      depth: 14.35,
      size: [width, 7.7],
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
              { ...commonPlug, at: rotate([x2, y2, -22]), size: [18, 11], up: rotate([0, 1, 0]) },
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
      const { report, path } = routes[i]
      assert.ok(report.ok, report.reason)
      assert.ok(report.length <= line.length)
      assert.ok(report.tightestRadius >= report.minBendRadius)
      assert.ok(report.clearance >= 0 && report.side >= 0)
      assert.equal(report.separation, null) // Only compliant sleeves remain in this fixture.
      close(path.getPoint(0).toArray(), line.from)
      close(path.getPoint(1).toArray(), line.to)
      assert.equal(fitting(line.cores, line.plugs[0]).pitch, 3)
      const tracks = conductorPaths(path, line)
      assert.equal(tracks.length, line.cores)
      const x = tracks[0].points[0]
      let pitch = Infinity
      for (const t of tracks.slice(1)) pitch = Math.min(pitch, x.distanceTo(t.points[0]))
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
    from: [0, i ? -23.2 : 0, 0] as const,
    to: [i ? -56.795 : -104.795, 84.39, -109.332],
    fromOwner: 'port-' + i,
    fromAxis: [0, 0, 1],
    toAxis: [0, 0, 1],
    length: 400,
    radius: 6.23,
    minBendRadius: 41.67,
  }))
  const obstacles = lines.map(({ from: [, y], fromOwner }) => ({
    port: fromOwner,
    min: [-10, y - 7.57, -29],
    max: [7.57, y + 7.57, 0.005],
  }))
  const bounds = { min: [-164, -415, -157], max: [239, 118, 50.23] as const }
  const result = solveFlexible(lines, { obstacles, bounds })
  for (const [i, line] of lines.entries()) {
    const { path, report } = result[i]
    assert.equal(report.ok, true, report.reason)
    assert.ok(Math.abs(path.getLength() - line.length) < 1e-4 && report.tightestRadius >= line.minBendRadius)
    close(path.getPoint(0).toArray(), [...line.from])
    close(path.getPoint(1).toArray(), line.to)
    for (let k = 0; k <= 256; k++) {
      const u = k / 256
      const p = path.getPoint(u),
        d = path.getTangent(u)
      const edge = line.radius * Math.sqrt(Math.max(0, 1 - d.z * d.z))
      assert.ok(p.z + edge <= bounds.max[2])
      if (Math.abs(p.x) < 7 && Math.abs(p.y - line.from[1]) < 7) assert.ok(p.z - edge >= -1e-6)
    }
  }
  // A real plate across the outlet and a too-close side panel both block the loop.
  for (const w of [
    { obstacles: [...obstacles, { min: [-40, -60, 1], max: [40, 60, 2] }], bounds },
    { obstacles, bounds: { ...bounds, max: [239, 118, 47] } },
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
      from: [dx * 155, -100, -66],
      fromAxis: [dx, 0, 0],
      fromStraight: 4,
      to: [-dx * 14, 210, 24],
      toAxis: [0, 0, 1],
      toStraight: 5,
    }
    const bounds = { min: [-178, -260, -100], max: [178, 260, 100] }
    const obstacles = [
      { min: [-154, -155, -100], max: [154, 222, -30] },
      { min: [-178, -260, -2], max: [178, 225, 0] },
      { min: [-178, 245, -100], max: [178, 260, 100] },
    ]
    const [{ path, report }] = solveFlexible([line], { bounds, obstacles })
    assert.ok(report.ok, report.reason)
    close(path.getPoint(0).toArray(), line.from)
    close(path.getPoint(1).toArray(), line.to)
    assert.ok(report.tightestRadius >= line.minBendRadius && path.getLength() <= line.length)
    const samples = Array.from({ length: 2049 }, (_, i) => path.getPoint(i / 2048)).filter(
      (p) => Math.abs(p.z + 1) < 1,
    )
    assert.ok(samples.length && samples.every((p) => p.y >= 225 + line.radius && p.y <= 245 - line.radius))
    obstacles.push({ min: [-178, 225, -2], max: [178, 245, 0] })
    assert.equal(solveFlexible([line], { bounds, obstacles })[0].report.ok, false)
  }
})

test('rotating pump fittings move with both hose starts and preserve pair clearance', () => {
  const lines = [0, 1].map((i) => ({
    id: 'inlet-' + i,
    kind: 'hose',
    family: 'hose',
    bundle: 'cooler-loop',
    from: [i ? -61.806 : -38.606, 88.76, 53.7965],
    to: [i ? -76.361 : -124.361, 233.2, -57.8575],
    fromAxis: [0, 0, 1],
    toAxis: [0, 0, 1],
    radius: 6.23,
    length: 400,
    minBendRadius: 41.67,
    fromOwner: 'collar-' + i,
    swivel: {
      pivot: [i ? -61.806 : -38.606, 88.76, 31.5665],
      axis: [0, -1, 0],
      min: i ? -20 : -75,
      max: i ? 75 : 20,
      radius: 7.57,
      parts: ['collar-' + i],
    },
  }))
  const room = {
    bounds: { min: [-183.811, -267, -105.2975], max: [219.639, 267, 101.7025] },
    obstacles: [{ min: [-170, -120, -4.3], max: [40, 226.5, -0.3] }],
  }
  const solved = solveFlexible(lines, room)
  for (const [i, { report, path }] of solved.entries()) {
    const h = lines[i]!,
      v = report.swivel
    assert.ok(report.ok && v && v.angle >= h.swivel.min && v.angle <= h.swivel.max)
    const pivot = new Vector3(...h.swivel.pivot),
      axis = new Vector3(...h.swivel.axis)
    const expected = new Vector3(...h.from)
      .sub(pivot)
      .applyAxisAngle(axis, (v.angle * Math.PI) / 180)
      .add(pivot)
    close(path.getPoint(0).toArray(), expected.toArray())
    close(path.getPoint(1).toArray(), h.to)
    assert.ok(report.separation >= 0.6 && Math.abs(path.length - h.length) < 0.001)
  }
  for (let j = 0; j <= 100; j++) {
    const p = solved[0].path.getPoint(j / 100)
    for (let k = 0; k <= 100; k++)
      assert.ok(p.distanceTo(solved[1].path.getPoint(k / 100)) >= 2 * lines[0]!.radius)
  }
  const blocked = solveFlexible(lines, {
    ...room,
    obstacles: [{ min: [-185, -267, -20], max: [220, 267, 0] }],
  })
  assert.ok(blocked.every((c: { path: unknown }) => !c.path))
})
test('two flexible signal leads can cross but a solid ribbon remains a keepout', () => {
  const a = {
    id: 'aux',
    family: 'pwm',
    kind: 'wire',
    length: 100,
    lengthMode: 'maximum',
    radius: 1,
    from: [0, 0, 0],
    to: [100, 0, 0],
    fromAxis: [1, 0, 0],
    toAxis: [-1, 0, 0],
  }
  const b = {
    ...a,
    id: 'control',
    from: [50, -50, 0],
    to: [50, 50, 0],
    fromAxis: [0, 1, 0],
    toAxis: [0, -1, 0],
  }
  const both = solveFlexible([a, b], {})
  assert.ok(both.every((r: { report: { ok: boolean } }) => r.report.ok))
  assert.equal(both[0].report.separation, null)
  const blocked = solveFlexible([a], {
    obstacles: [{ label: 'ribbon', min: [45, -20, -20], max: [55, 20, 20] }],
  })
  assert.equal(blocked[0].report.ok, false)
})

test('Missing modular tails or a missing seating direction cannot silently erase the main ATX lead', () => {
  const { assets, lines } = rear()
  const atx = () => lines().filter((h: { family: string }) => h.family === 'atx')
  assert.equal(atx().length, 0)
  const inlet = {
    id: 'ATX_PWR1',
    center: [35, 50, 10],
    size: [60, 10, 16],
    label: '24-pin ATX',
  }
  assets.board.data.components.push(inlet)
  assert.equal(atx().length, 1)
  assert.equal(atx()[0].unassessed, true)
  assert.match(atx()[0].unavailable, /24/)
})

test('a populated M.2 seat occupies space from its actual plug, including flipped and carrier seats', async () => {
  const { Quaternion } = await load('three')
  const at = new Vector3(10, 20, 30)
  const base = {
    face: 'plug',
    slot: 'system',
    center: at,
    rot: new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2),
  }
  const layout = {
    plan: {
      drive: [base],
      second: [{ ...base, slot: 'extra', assetKey: 'disk@extra', rot: new Quaternion(1, 0, 0, 0) }],
    },
  }
  const row = { info: { single: true }, product: { assembly: { width: 80, height: 22, depth: 2.2 } } }
  const units = [
    { role: 'drive', key: 'system', m2: {}, row },
    { role: 'second', key: 'extra', m2: {}, row },
    { role: 'second', key: 'absent', m2: {}, row },
  ]
  const result = {
    v: { chassis: { size: [300, 300, 300] } },
    fit: { case: { fans: [] }, storage: { units, adapters: [] } },
    unplaced: new Set<string>(),
  }
  const plug = new Vector3(30, 1, 0)
  const assets = {
    'disk@extra': { size: new Vector3(60, 22, 4), anchors: { center: new Vector3(0, 2, 1), plug } },
  }
  const read = () =>
    routingSpace(result, layout, assets).obstacles.filter((o: { label: string }) =>
      o.label?.startsWith('M.2'),
    )
  const [one, two] = read()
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
  const chassis = { size: [470, 513, 285], maxAir: 300, mounts: { board: { at: [-186.5, 205.5, 27.6] } } }
  const bounds = (mode: object) =>
    routingSpace({ v: { chassis: { ...chassis, ...mode } }, fit: {}, unplaced: new Set() }, {}).bounds
  assert.equal(bounds({}).max[2], 142.5)
  assert.equal(bounds({ openFrame: true }).max[2], 327.6)
  assert.equal(bounds({ openFrame: true }).min[2], -142.5)
  assert.equal(bounds({ openFrame: true, sideInnerZ: { positive: 139 } }).max[2], 139)
})
