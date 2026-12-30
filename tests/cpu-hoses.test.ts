// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import test from 'node:test'
const library: string = 'three'
const { Group, Vector3 } = await import(library)
const load = (name: string) => import('../packages/' + name + '.js')
const { radiatorPose, checkLoop } = await load('fit/src/liquid')
const { radiatorFrame } = await load('fit/src/loop-leads')
const { installLoop } = await load('renderer/src/assembly/flow')
const { twinBearing } = await load('fit/src/cpu-hoses')
const { solveFlexible } = await load('fit/src/flex')

function frontCarrier() {
  const holes = [
    [-52.5, -52.5],
    [-52.5, 52.5],
    [52.5, -52.5],
    [52.5, 52.5],
  ]
  const loop = {
    at: [0, 0, 0],
    along: [1, 0, 0],
    into: [0, 0, 1],
    size: [150, 120, 38],
    center: [0, 0, 19],
    stackDepth: 63,
    span: 120,
    mount: {
      version: 1,
      bore: 3.1,
      depth: 6,
      fastener: { major: 3, shaft: 2.7, height: 1.5, insert: 3, head: 7 },
      holes,
    },
    hoses: [-12, 12].map((y) => ({ to: [67, y, 52], toAxis: [0, 0, 1], radius: 6 })),
    parts: ['tank', 'badge', 'frame', 'rotor', 'lead', 'screws'],
    fans: [
      {
        frame: 'frame',
        rotor: 'rotor',
        extra: ['lead'],
        screws: 'screws',
        center: [0, 0, 50.5],
        axis: [0, 0, 1],
      },
    ],
  }
  const rail = {
    id: 'front',
    at: [200, 0, 0],
    along: [0, 1, 0],
    into: [1, 0, 0],
    sandwich: { sheet: 1, maxFan: 29, maxRadiator: 65 },
    carrier: {
      version: 1,
      sheet: 1,
      headroom: 5,
      travel: [-1, 1],
      profile: [
        [-3, -2],
        [3, -2],
        [3, 2],
        [-3, 2],
      ],
      slots: holes.map((at) => ({ at, owner: 'carrier' })),
    },
  }
  return { loop, rail }
}
test('straddled front carrier keeps clearance, fan airflow, bolt alignment and explicit hose end', () => {
  for (const flip of [false, true]) {
    const { rail, loop } = frontCarrier()
    const p = radiatorPose(loop, rail, flip, 0)
    assert.equal(p.fixture.ok, true)
    assert.equal(p.flip, flip)
    assert.equal(p.fixture.slide, 0)
    assert.equal(p.fixture.screws.length, 4)
    assert.equal(p.solids[0].min[0], 161)
    assert.equal(p.solids[0].max[0], 199)
    assert.equal(p.solids[1].min[0], 200)
    assert.equal(p.solids[1].max[0], 225)
    const frame = radiatorFrame(p, true),
      core = radiatorFrame(p)
    const v = new Vector3(0, 0, 1)
    assert.ok(v.clone().applyQuaternion(frame.rot).x > 0.999)
    assert.ok(v.clone().applyQuaternion(core.rot).x < -0.999)
    for (const [i, h] of loop.hoses.entries()) {
      assert.ok(
        new Vector3(...h.to)
          .applyQuaternion(core.rot)
          .add(core.center)
          .distanceTo(new Vector3(...p.ports[i].to)) < 1e-6,
      )
      assert.equal(p.ports[i].to[0], 147)
      assert.equal(p.ports[i].to[1], flip ? -67 : 67)
      assert.equal(p.ports[i].toAxis[0], -1)
    }
    const wrap = new Group()
    const parts = new Map(loop.parts.map((k) => [k, new Group()]))
    for (const object of parts.values()) wrap.add(object)
    installLoop({ parts }, wrap, loop, p, [], [0, 0, 0])
    wrap.updateMatrixWorld(true)
    for (const [id, node] of parts) {
      const expected = ['tank', 'badge'].includes(id) ? core : frame
      assert.ok(node.position.distanceTo(expected.center) < 1e-6, id)
      assert.ok(node.quaternion.angleTo(expected.rot) < 1e-6, id)
    }
  }
})
test('no reversed core for a non-mirrored screw grid, a rear rail, or a roof sandwich', () => {
  const { rail, loop } = frontCarrier()
  assert.equal(radiatorPose(loop, { ...rail, into: [0, -1, 0] }, false, 0).fanAxes, undefined)
  assert.equal(radiatorPose(loop, { ...rail, at: [-200, 0, 0] }, false, 0).fanAxes, undefined)
  loop.mount.holes[0]![1] = -52.4
  const p = radiatorPose(loop, rail, false, 0)
  assert.equal(p.fixture.ok, true)
  assert.equal(p.fanAxes, undefined)
})

test('automatic dual-loop slide frees the top fittings, explicit zero and retained guide stay fixed', () => {
  const { rail, loop } = frontCarrier()
  const model = {
    ...loop,
    hoses: loop.hoses.map((h, i) => ({
      ...h,
      id: 'line-' + i,
      from: [-130, 40, 12],
      fromAxis: [0, 0, 1],
      length: 400,
    })),
  }
  function install(offset?: number, retain = false) {
    const front = {
      ...rail,
      label: 'front',
      size: 120,
      fanIds: ['front-fan'],
      retain: retain ? ['scoop'] : [],
      carrier: {
        ...rail.carrier,
        inspect: ['scoop'],
        travel: [-120, 0],
        slots: [
          ...rail.carrier.slots,
          ...rail.carrier.slots.map((s) => ({ ...s, at: [s.at[0]! - 120, s.at[1]!] })),
        ],
      },
    }
    const top = {
      ...rail,
      id: 'top',
      at: [110, 120, 0],
      into: [0, -1, 0],
      along: [1, 0, 0],
      label: 'top',
      size: 120,
      fanIds: ['top-fan'],
      sandwich: undefined,
    }
    const chassis = {
      manual: 'test',
      mounts: { radiators: [front, top], fans: [] },
      keepouts: [{ owner: 'scoop', min: [132, -80, -42], max: [149, -48, 42] }],
    }
    const fit = { case: { fans: [], metrics: [] } }
    checkLoop({
      rows: { cooler: {}, gpu: {} },
      v: { chassis, cooler: { radiator: model }, gpu: { radiator: model } },
      fit,
      config: { rail: 'front', gpuRail: 'top', railOffset: offset },
      unplaced: new Set(),
      add: () => {},
    })
    return Reflect.get(fit.case, 'loop')
  }
  const auto = install()
  assert.ok(auto.fixture.slide < -115)
  assert.deepEqual(auto.hide, ['scoop'])
  assert.equal(install(0).fixture.slide, 0)
  assert.equal(install(-120, true).hide, undefined)
})

// A dual-pivot block and the top lip of a full-height storage stack.
const pair = [0, 1].map((i) => {
  const fromOwner = 'port-' + (i + 1),
    x = -155.13 + 24 * i
  return {
    id: 'hose-' + i,
    kind: 'hose',
    bundle: 'cooler-loop',
    fromOwner,
    toOwner: 'radiator-' + i,
    from: [x, 49.98, -3.48761],
    fromAxis: [0, 0, 1],
    to: [203.51, 250.62, i ? -12.45 : 12.45],
    toAxis: [-1, 0, 0],
    length: 450,
    radius: 6.2,
    minBendRadius: 34,
    fromStraight: 7,
    toStraight: 7,
    swivel: {
      pivot: [x, 49.98, -34.76761],
      axis: [0, -1, 0],
      parts: [fromOwner],
      min: i ? -55 : -5,
      max: i ? 5 : 55,
      radius: 9.16,
    },
    inletCollar: [
      { offset: 0, length: 8.6, radius: 9.16 },
      { offset: 8.6, length: 6.8, radius: 8.76 },
      { offset: 15.4, length: 4.4, radius: 6.52 },
      { offset: 19.8, length: 11.48, radius: 4.72 },
    ],
  }
})
const spigot = {
  zoneId: 'spigot',
  label: 'pump bearing',
  min: [-174.125, 42.01, -58.15761],
  max: [-122.432, 65.02, -19.61761],
}
const world = {
  installed: true,
  separateWires: true,
  bounds: { min: [-302, -283, -115], max: [302, 283, 115] },
  obstacles: [spigot, { label: 'tray bank', min: [74.76, -128, -75.43], max: [183.36, 230.31, 88.03] }],
}

test('the shared bearing only accepts its own two stems while both hoses clear the upper tray', () => {
  assert.equal(twinBearing(pair, world.obstacles), spigot)
  const lines = solveFlexible(pair, world)
  for (const [index, { report }] of lines.entries()) {
    assert.equal(report.ok, true, report.reason)
    assert.equal(report.length, 450)
    assert.ok(report.tightestRadius >= 34)
    const angle = report.swivel?.angle || 0,
      arm = pair[index]!.swivel
    assert.ok(angle >= arm.min && angle <= arm.max)
  }
})
test('neighbouring solid and hose beyond the mounting seat remain collision checked', () => {
  const foreign = { ...spigot, zoneId: 'other' }
  assert.equal(twinBearing(pair, [foreign]), undefined)
  assert.equal(twinBearing(pair, [{ ...spigot, max: [-145, 65.02, -19.61761] }]), undefined)
  assert.equal(twinBearing([pair[0], { ...pair[1], bundle: 'other' }], [spigot]), undefined)
  const blocked = solveFlexible(pair, { ...world, obstacles: [foreign, world.obstacles[1]] })
  assert.equal(blocked[0].report.ok, false)
  const plate = { label: 'plate', min: [-215, 18, 3], max: [-60, 90, 11] }
  const result = solveFlexible(pair, { ...world, obstacles: [...world.obstacles, plate] })
  assert.equal(result[0].report.ok, false)
  assert.match(result[0].report.reason, /plate/)
})
