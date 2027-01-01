import { required } from './assertions.ts'
import { caseMounts, sampleCase, sampleEvaluation } from './fit-fixtures.ts'
import type { ExitVariant, FanInput, FanMount, FanSite, Wire } from '@partscope/fit/types'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Quaternion, Vector3 } from 'three'
import { validateFanSites } from '../packages/fit/src/cooling-fans.ts'
import {
  expandFanChains,
  fanSpin,
  mountingTurns,
  orientFanInputs,
} from '../packages/fit/src/fan-orientation.ts'
import { applyFanTurns } from '../packages/renderer/src/assembly/fan-orientation.ts'

const z: [number, number, number] = [0, 0, 1]
const v = (a?: number[]) => new Vector3(...required(a))
const square: [number, number, number][] = [
  [-1, -1, 0],
  [-1, 1, 0],
  [1, 1, 0],
  [1, -1, 0],
]
const zero: [number, number, number] = [0, 0, 0]

test('Only a matching hole pattern permits a roll', () => {
  assert.deepEqual(mountingTurns(square, zero, z), [0, 1, 2, 3])
  assert.deepEqual(
    mountingTurns(
      square.map(([x, y]) => [2 * x, y, 0]),
      zero,
      z,
    ),
    [0, 2],
  )
  assert.deepEqual(mountingTurns(square.slice(1), zero, z), [0])
  assert.deepEqual(mountingTurns([zero, zero, zero], zero, z), [0])
})

test('Screw-mounted coolers intersect verified frame rolls with the physical bore pattern', () => {
  const site = {
    id: 'top',
    label: 'Top',
    owner: 'sink',
    mount: 'screw',
    frame: 'frame',
    rotor: 'rotor',
    fanParts: ['frame', 'rotor'],
    clipParts: ['screws'],
    screws: ['screws'],
    at: [0, 0, 24],
    center: [0, 0, 31.5],
    into: z,
    up: [0, 1, 0],
    flow: [0, 0, -1],
    size: 92,
    pitch: 82.5,
    stockThickness: 15,
    holes: square.map(([x, y]): [number, number, number] => [41.25 * x, 41.25 * y, 24]),
    rollTurns: [0, 1, 2, 3],
  } satisfies FanSite
  const read = (s: FanSite) =>
    required(
      validateFanSites(
        { version: 1, unit: 'mm', sites: [s] },
        new Set(['frame', 'rotor', 'screws', 'sink']),
        {
          zones: [{ id: 'top-fan', min: [-46, -46, 24], max: [46, 46, 39] }],
        },
      )[0],
    )
  const run = (s: FanSite) => {
    const input: FanInput = {
      usage: 'fan',
      lead: {},
      owner: 'cooler',
      slot: 'cooler/top',
      at: v([0, -46, 26]),
      axis: v([0, -1, 0]),
    }
    orientFanInputs(
      sampleEvaluation({ cooler: { size: [92, 92, 39], sockets: [], fanSites: [s] } }),
      { hidden: new Set(), plan: { cooler: [{ center: v(zero), rot: new Quaternion() }] } },
      { routing: { turns: { 'cooler/top': 1 } } },
      [input],
    )
    return required(input.fanTurns?.[0])
  }
  const turn = run(read(site))
  assert.equal(turn.quarter, 1)
  assert.deepEqual(turn.parts, ['frame', 'rotor'])
  assert.deepEqual(turn.zones, ['top-fan'])
  assert.ok(v(turn.from).distanceTo(v([46, 0, 26])) < 1e-6)
  assert.deepEqual(run(read({ ...site, rollTurns: [0, 2] })).quarters, [0, 2])
  assert.deepEqual(run(read({ ...site, rollTurns: undefined })).quarters, [0])
  assert.deepEqual(run({ ...site, holes: site.holes.slice(1) }).quarters, [0])
  assert.deepEqual(run({ ...site, locked: true }).quarters, [0])
  assert.throws(() => read({ ...site, rollTurns: [1, 4] }), /原装螺钉扇/)
})

test('Case frame, shaft and outlet roll together in world millimetres; the guard stays fixed', () => {
  const seat: FanMount = {
    id: 'r',
    label: 'Rear',
    owner: 'frame',
    at: [10, 20, 30],
    into: [1, 0, 0],
    size: 120,
    pitch: 105,
    installed: ['frame', 'rotor', 'guard', 'screws'],
  }
  const result = sampleEvaluation({ chassis: { ...sampleCase(), mounts: { ...caseMounts(), fans: [seat] } } })
  const fixed: [number, number, number][] = [
    [10, 20, 30],
    [10, 20, 90],
  ]
  const root: FanInput = {
    owner: 'chassis',
    usage: 'fan',
    slot: 'r',
    factory: true,
    lead: { fixed },
    at: v(fixed[1]),
    axis: v(z),
  }
  orientFanInputs(result, { hidden: new Set(), plan: {} }, { routing: { turns: { r: 2 } } }, [root])
  const t = required(root.fanTurns?.[0])
  assert.deepEqual(t.parts, ['frame', 'rotor'])
  assert.ok(v(t.from).distanceTo(v([10, 20, -30])) < 1e-7)
  assert.deepEqual(required(root.lead.fixed)[1], t.exit)
  assert.deepEqual(fixed[1], [10, 20, 90])
  const world = new Group(),
    parent = new Group(),
    guard = new Group(),
    frame = new Group(),
    pivot = new Group(),
    blade = new Group()
  world.scale.setScalar(0.001)
  world.rotation.y = 0.31
  world.add(parent)
  parent.position.set(1, 2, 3)
  parent.add(guard, frame, pivot)
  frame.name = 'frame'
  guard.name = 'guard'
  pivot.userData.mountedRotor = { owner: 'rotor' }
  pivot.add(blade)
  blade.name = 'rotor'
  const undo: Parameters<typeof applyFanTurns>[2] = []
  applyFanTurns(world, [{ id: 'chassis', node: parent }], undo, [t])
  assert.equal(undo.length, 2)
  assert.ok(frame.quaternion.angleTo(pivot.quaternion) < 1e-6)
  assert.ok(frame.quaternion.angleTo(guard.quaternion) > 3)
  assert.equal(blade.quaternion.w, 1)
  assert.equal(guard.quaternion.w, 1)
  assert.deepEqual(fanSpin(t.pivot, t.axis, 2).direction(t.axis), t.axis)
})

test('The G360 bank uses two physical junctions, three drops and one tach feed', () => {
  const turns = [-120, 0, 120].map((x, i): ExitVariant => ({
    role: 'cooler',
    delta: 2,
    slot: 'cooler/rad-' + (i + 1),
    label: 'Fan ' + (i + 1),
    axis: [0, -1, 0],
    pivot: [x, 132.87, 27.5],
    source: [x - 24.8, 144.77, 87.5],
    dir: z,
    bank: true,
    parts: ['fan-' + (i + 1) + '-frame', 'fan-' + (i + 1) + '-rotor'],
    quarter: 2,
    quarters: [0, 1, 2, 3],
    from: [x + 24.8, 144.77, -32.5],
    exit: [x + 24.8, 144.77, -32.5],
    fromAxis: [0, 0, -1],
  }))
  assert.ok(turns[0] != null)
  const h = {
    slot: turns[0].slot,
    fanTurns: turns,
    family: 'pwm',
    owner: 'cooler',
    amps: 0.51,
    to: [-142.71, 110.58, -58.97],
    toAxis: z,
    toStraight: 5,
  } satisfies Partial<Wire>
  const space = { obstacles: [] }
  const lines = expandFanChains([h], space)
  assert.equal(lines.length, 5)
  assert.equal(space.obstacles.length, 2)
  assert.equal(lines.filter((h) => h.feedback).length, 1)
  assert.equal(lines.filter((h) => h.usage === 'link').length, 4)
  const first = required(lines[0])
  assert.ok(v(first.from).distanceTo(v([-104.45, 138.77, -56.1])) < 1e-6)
  assert.ok(lines.every((h) => required(h.hints?.[0]?.points).every((p) => p.every(Number.isFinite))))
  const wires = new Group()
  wires.name = 'installed-wires'
  applyFanTurns(new Group(), [], [], first.fanTurns, wires)
  assert.equal(wires.children.length, 2)
})
