import { checkLoop, replacedFans } from '../packages/fit/src/liquid.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Quaternion, Vector3 as V, MeshStandardMaterial, Box3 } from 'three'
import { fanLeadLines } from '../packages/fit/src/fan-leads.js'
import { solveFlexible } from '../packages/fit/src/flex.js'
import { fanTap } from '../packages/renderer/src/assembly/fan-tap.js'

const spec = {
  family: 'UF-RSLIN120-1B',
  pitch: 120,
  limit: 4,
  ledAmps: 0.6,
  adapter: {
    center: [63.3, 0, 0],
    size: [6.6, 27.9, 20.4],
    outlets: [
      { at: [65.3, -13.95, 0], axis: [0, -1, 0] },
      { at: [65.3, 13.95, 0], axis: [0, 1, 0] },
    ],
    source: 'https://drive.google.com/file/d/1vzfj3jvPqgxKCPvEM5KEERgsLmuz42SR/view?usp=sharing',
    grade: 'inferred',
    contacts: { count: 6, pitch: 2.54, y: 1.8, width: 9.5 },
    latches: [
      { y: 11.4, neck: 4.4, head: 6.5 },
      { y: -7.7, neck: 5.1, head: 7.2 },
    ],
  },
}
function fixture(n = 3) {
  const fans = Array.from({ length: n }, (_, i) => {
    const x = i % 2 ? 1.36 : 0
    return {
      owner: 'fan',
      slot: 'bottom-' + i,
      rot: new Quaternion(),
      center: new V(120 * i, 0, 0),
      info: {
        center: [x, 0, 0],
        pitch: 105,
        lead: { exit: [x + 60, 0, 0], exitAxis: [1, 0, 0], ratedAmps: 0.18, rail: structuredClone(spec) },
      },
    }
  })
  const header = {
    id: 'SYS_FAN',
    seat: new V((n - 1) * 120 + 65.3, 150, 0),
    pins: 4,
    volts: 12,
    amps: 1,
    axis: new V(0, -1, 0),
    up: new V(0, 0, 1),
    usage: 'chassis',
  }
  const wires = () =>
    fanLeadLines(
      { rows: {}, fit: {}, v: { board: {} } },
      { plan: { fan: fans }, b: { valid: true }, hidden: new Set() },
      {},
      {},
      [header],
    )
  return { fans, header, wires }
}

test('Contiguous rails share a header in physical order, not insertion order', () => {
  const { fans, wires, header } = fixture()
  fans.reverse()
  const result = wires()
  assert.equal(result.length, 1)
  const [line] = result
  assert.deepEqual(line.slots, ['bottom-2', 'bottom-1', 'bottom-0'])
  assert.equal(line.header, 'SYS_FAN')
  assert.equal(line.amps, 0.54)
  assert.equal(line.ledAmps, 1.8)
  assert.equal(line.budget, null)
  assert.equal(line.module.min[0], 300)
  assert.deepEqual(
    line.outlets.map((o) => o.from),
    [
      [305.3, -13.95, 0],
      [305.3, 13.95, 0],
    ],
  )
  header.amps = 0.5
  assert.match(wires()[0].unavailable, /0.54 A/)
  const four = fixture(4).wires()[0]
  assert.equal(four.amps, 0.72)
  assert.deepEqual(four.module.center, [423.3, 0, 0])
  assert.match(fixture(5).wires()[0].unavailable, /最多 4 扇/)
})
test('A gap, flipped rail, different mounting owner or different key breaks a chain', () => {
  for (const adjust of [
    (f) => (f.center.x += 2),
    (f) => f.rot.setFromAxisAngle(new V(1, 0, 0), Math.PI),
    (f) => (f.owner = 'cooler'),
    (f) => (f.info.lead.rail.family = 'other'),
    (f) => (f.info.lead.rail.pitch = 140),
  ]) {
    const { fans, wires } = fixture()
    adjust(fans[1])
    const l = wires()
    assert.equal(l.length, 3)
    assert.deepEqual(
      l.flatMap((a) => a.slots).sort(),
      fans.map((a) => a.slot),
    )
  }
  const { fans, wires } = fixture(4)
  fans.splice(1, 1)
  assert.deepEqual(
    wires()
      .map((l) => l.slots.length)
      .sort(),
    [1, 2],
  )
})
test('An angled installation transforms rail and outlet positions once', () => {
  const { fans, wires } = fixture(2)
  const rot = new Quaternion().setFromAxisAngle(new V(0, 1, 0), Math.PI / 2)
  for (const f of fans) {
    f.center.applyQuaternion(rot)
    f.rot.copy(rot)
  }
  const [line] = wires()
  assert.ok(new V(...line.module.center).distanceTo(new V(0, 0, -183.3)) < 1e-6)
  assert.ok(new V(...line.outlets[0].from).distanceTo(new V(0, -13.95, -185.3)) < 1e-6)
})
test('The adapter cannot occupy another part or grow outside the chassis', () => {
  const { wires } = fixture()
  const lines = wires()
  const obstruction = { min: [301, 0, -1], max: [311, 20, 12], label: '横梁' }
  for (const [world, msg] of [
    [{ obstacles: [obstruction] }, /滑轨供电模块遇到横梁/],
    [{ bounds: { min: [-350, -10, -100], max: [310, 300, 100] } }, /超出机箱内壁/],
  ]) {
    const [{ report: h, path }] = solveFlexible(lines, world)
    assert.equal(h.ok, false)
    assert.match(h.reason, msg)
    assert.ok(!path)
  }
  const duplicate = solveFlexible([...lines, ...lines], {})
  assert.ok(duplicate.every(({ report: h }) => !h.ok && /邻组重叠/.test(h.reason)))
})
test('Try both cable-cap positions and report the outlet that was actually routed', () => {
  const { wires, header } = fixture()
  const [{ report: h }] = solveFlexible(wires(), {})
  assert.ok(h.ok)
  assert.equal(h.exitIndex, 1)
  assert.deepEqual(h.exit, [305.3, 13.95, 0])
  assert.deepEqual(h.exitAxis, [0, 1, 0])
  header.seat.x += 100
  const lines = wires(),
    copy = structuredClone(lines)
  const [{ report: q }] = solveFlexible(lines, {
    obstacles: [{ min: [290, 17, -7], max: [310, 32, 7], label: '机架' }],
  })
  assert.ok(q.ok)
  assert.equal(q.exitIndex, 0)
  assert.deepEqual(q.exit, [305.3, -13.95, 0])
  assert.deepEqual(lines, copy)
})
test('Fail closed on malformed contacts and exits, with no invalid mesh passed to the renderer', () => {
  for (const change of [
    (a) => (a.contacts.count = 1e6),
    (a) => (a.contacts.pitch = -1),
    (a) => (a.latches = [null]),
    (a) => (a.outlets[1].axis = [0, 0, 0]),
    (a) => (a.outlets[0].at[1] = NaN),
  ]) {
    const { fans, wires } = fixture(1)
    change(fans[0].info.lead.rail.adapter)
    const [line] = wires()
    assert.match(line.unavailable, /模块/)
    assert.equal(line.module, undefined)
  }
})
test('Six separate contacts and two strain-relief orientations are finite and non-degenerate', () => {
  const [line] = fixture(1).wires()
  for (const side of [0, 1]) {
    const tap = fanTap(line.module, side, new MeshStandardMaterial())
    assert.equal(tap.children.length, 2)
    const b = new Box3().setFromObject(tap)
    assert.ok((side === 0 ? -b.min.y : b.max.y) > 16)
    assert.ok(Math.abs((side === 1 ? -b.min.y : b.max.y) - 13.95) < 0.01)
    const gold = tap.getObjectByName('contact-strips')
    const points = gold.geometry.attributes.position
    const groups = new Set()
    for (let i = 0; i < points.count; i++) groups.add(Math.round(points.getZ(i) / 2.54 + 2.5))
    assert.equal(groups.size, 6)
    for (const mesh of tap.children) {
      const v = mesh.geometry.attributes.position
      const x = new V(),
        y = new V(),
        z = new V()
      for (let i = 0; i < v.count; i += 3) {
        x.fromBufferAttribute(v, i)
        y.fromBufferAttribute(v, i + 1).sub(x)
        z.fromBufferAttribute(v, i + 2).sub(x)
        assert.ok(y.cross(z).lengthSq() > 1e-16)
      }
      mesh.geometry.dispose()
      mesh.material.dispose()
    }
  }
})

test('auxiliary rails follow installed fans and radiators, including rollback', () => {
  const h = {
    groups: { accessories: ['rail', 'support'] },
    mounts: { fans: [{ id: 'base', installed: ['fan', 'hub'] }] },
  }
  const replacement = { hide: ['fan', 'hub'], retain: ['rail'] }
  const fit = { case: { fans: [] } }
  const hidden = (...ids) => replacedFans(h, fit, new Set(ids)).sort()
  assert.deepEqual(hidden(), ['rail', 'support'])
  fit.case.fans = [replacement]
  assert.deepEqual(hidden(), ['fan', 'hub', 'support'])
  assert.deepEqual(hidden('fan'), ['rail', 'support'])
  fit.case.fans = []
  fit.case.gpuLoop = { ...replacement, fanIds: ['base'] }
  assert.deepEqual(hidden(), ['fan', 'hub', 'support'])
  assert.deepEqual(hidden('gpu'), ['rail', 'support'])
  fit.case.removedFans = ['base']
  assert.deepEqual(hidden('gpu'), ['fan', 'hub', 'rail', 'support'])
})

test('stepped rail checks the tank, mounted frame and complete stack separately', () => {
  const axis = [0, 0, 1],
    origin = [0, 0, 0],
    holes = [
      [-60, -50],
      [-60, 50],
      [60, 50],
      [60, -50],
    ]
  const seat = {
    id: 'rack',
    label: 'Rack',
    at: origin,
    into: axis,
    along: [1, 0, 0],
    size: 280,
    maxLength: 310,
    limit: 73,
    stepClearance: { above: 285, minFan: 21 },
    fanIds: [],
    retain: ['bar'],
    carrier: {
      version: 1,
      sheet: 1,
      headroom: 5,
      travel: [0, 0],
      profile: [
        [-5, -2],
        [5, -2],
        [5, 2],
        [-5, 2],
      ],
      slots: holes.map((at) => ({ at, owner: 'bar' })),
    },
  }
  const fitBank = (length, fan, front, core = 27) => {
    const r = {
      at: origin,
      into: axis,
      along: seat.along,
      center: [0, 0, (front ? fan : 0) + core / 2],
      span: 280,
      size: [length, 140, core],
      stackDepth: fan + core,
      parts: ['core'],
      fans: [-70, 70].map((x) => ({ center: [x, 0, (front ? 0 : core) + fan / 2], mountDepth: fan })),
      mount: {
        version: 1,
        depth: 6,
        bore: 3.5,
        holes,
        fastener: { shaft: 3, major: 3, head: 7, height: 2, insert: 3 },
      },
      hoses: ['a', 'b'].map((id) => ({
        id,
        from: origin,
        to: origin,
        fromAxis: axis,
        toAxis: axis,
        radius: 5,
        length: 400,
      })),
    }
    const issues = [],
      unplaced = new Set(),
      fit = { case: { fans: [], metrics: [] } }
    checkLoop({
      rows: { chassis: {}, cooler: {} },
      v: { chassis: { manual: 'guide', mounts: { fans: [], radiators: [seat] } }, cooler: { radiator: r } },
      config: {},
      fit,
      unplaced,
      add: (level, keys, msg) => issues.push([level, msg]),
    })
    return { installed: !unplaced.has('cooler'), loop: fit.case.loop, fixture: fit.case.loopFit, issues }
  }
  const short = fitBank(285, 15, false)
  assert.equal(short.installed, true, JSON.stringify(short.issues))
  assert.deepEqual(short.loop.retain, ['bar'])
  assert.equal(fitBank(286, 20, true).installed, false)
  for (const rejected of [fitBank(310, 25, false), fitBank(310, 15, true, 65)]) {
    assert.equal(rejected.installed, false)
    assert.equal(rejected.loop, undefined)
    assert.equal(rejected.fixture.ok, false)
    assert.deepEqual(rejected.fixture.ranges, [])
    assert.ok(rejected.issues.some(([, label]) => label === rejected.fixture.reason))
  }
  const flush = fitBank(310, 21, true, 52)
  assert.equal(flush.installed, true, JSON.stringify(flush.issues))
  assert.equal(flush.fixture, flush.loop.fixture)
  assert.equal(flush.loop.box.min[2], 0)
  assert.equal(flush.loop.solids[0].min[2], 21)
  assert.equal(flush.loop.solids[1].max[2], 21)
  assert.equal(fitBank(310, 25, true, 49).installed, false)
  assert.equal(fitBank(311, 25, true).installed, false)
})
