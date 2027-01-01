import {
  boardInfo,
  sampleBoardFrame,
  sampleEvaluation,
  sampleInventory,
  terminalWire,
  xyz,
} from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'
const { towerLayout } = await import('../packages/fit/src/air-layout.ts')
const { coolerLightLines } = await import('../packages/fit/src/front-io.ts')
const { resolveConfig } = await import('../packages/fit/src/inventory.ts')
const { decode, encode, replace, evaluate, sanitize } = await import('../packages/fit/src/selection.ts')
const { Vector3: V, Quaternion } = await import('three')
const id = 'noctua-nh-d15-g2'
const info = {
  size: xyz(152, 150, 168),
  dual: true,
  sockets: ['AM5', 'LGA1700'],
  mountTurns: [0, 2],
  offset: xyz(10, 0, 84),
  frontFan: {
    site: 'front',
    source: 'https://example.org/fan',
    axis: xyz(0, 0, 1),
    min: 0,
    max: 36,
    step: 1,
    ramBase: 32,
    ramLimit: 59,
    singleHeight: 168,
    singleDepth: 127,
  },
  mountPositions: [
    { id: 'normal', offset: xyz(0, 0, 0) },
    { id: 'down', sockets: ['AM5'], offset: xyz(0, -7, 0), fixed: ['post'], fixedZones: ['post'] },
  ],
  fanSites: [
    {
      id: 'front',
      mount: 'wire',
      size: 140,
      pitch: 124.5,
      stockThickness: 25,
      maxThickness: 25,
      into: xyz(1, 0, 0),
      flow: xyz(-1, 0, 0),
      up: xyz(0, 1, 0),
      at: xyz(60, 1, 98),
      center: xyz(73, 1, 98),
      fanParts: ['rim', 'hub'],
      clipParts: ['a'],
      fanZones: ['rim'],
      clipZones: ['a'],
      holes: [xyz(60, 1, 98)],
    },
  ],
  zones: ['rim', 'a', 'core', 'post'].map((id) => ({ id, min: xyz(0, 0, 0), max: xyz(1, 1, 1) })),
  fanLeads: [
    { id: 'front', axis: xyz(1, 0, 0), radius: 1.5, origin: xyz(6, 1, 28), fixed: [xyz(6, 1, 28)] },
    { id: 'middle', axis: xyz(1, 0, 0), radius: 1.5, origin: xyz(0, 0, 20) },
  ],
}
const config = { cooler: id, coolerPosition: 'down' }
test('one offset moves the sink, fan, springs and wires but leaves the mounting posts seated', () => {
  const copy = structuredClone(info)
  const out = towerLayout(info, 'AM5', 44.1, config)
  assert.deepEqual(out.size, [152, 150, 181])
  assert.ok(out.zones != null)
  assert.deepEqual(
    out.zones.map((z: { min: number[] }) => z.min),
    [
      [0, -7, 13],
      [0, -7, 13],
      [0, -7, 0],
      [0, 0, 0],
    ],
  )
  assert.ok(out.fanSites != null)
  assert.deepEqual(required(out.fanSites[0]?.holes)[0], [60, -6, 111])
  assert.ok(out.fanLeads != null)
  assert.deepEqual(required(out.fanLeads[0]?.fixed)[0], [6, -6, 41])
  assert.deepEqual(required(out.fanLeads[1]).origin, [0, -7, 20])
  assert.deepEqual(required(towerLayout(info, 'LGA1700', 32, config).frontFit).offset, [0, 0, 0])
  const reversed = towerLayout({ ...info, turns: 2 }, 'AM5', 47, config)
  assert.ok(reversed.frontFit != null)
  assert.deepEqual(reversed.frontFit.local, [0, 7, 0])
  assert.equal(reversed.frontFit.raise, 0)
  assert.deepEqual(info, copy)
})
test('single-fan plans remove the intake, its clips, cable and keep-outs together', () => {
  for (const plan of [
    { ...config, singleFan: true },
    { ...config, rotors: [['cooler', 'front', id, 'off', 0]] },
  ]) {
    const out = towerLayout(info, 'AM5', 52, sanitize(plan))
    assert.deepEqual(out.fitHidden, ['rim', 'hub', 'a'])
    assert.deepEqual(out.size, [127, 150, 168])
    assert.ok(out.fanLeads != null)
    assert.deepEqual(
      out.fanLeads.map((l: { id: string }) => l.id),
      ['middle'],
    )
    assert.ok(out.zones != null)
    assert.deepEqual(
      out.zones.map((z: { id: string }) => z.id),
      ['core', 'post'],
    )
    assert.ok(out.frontFit != null)
    assert.equal(out.frontFit.raise, 0)
  }
})
test('legacy envelope plans resolve to one physical SKU and survive sharing', () => {
  const legacy = { cooler: 'd15', singleFan: true, coolerPosition: 'down' }
  assert.equal(resolveConfig(sampleInventory([]), legacy).cooler, 'd15')
  const index = sampleInventory([{ type: 8, id, brand: 'Noctua', name: 'NH-D15 G2', rig: { info } }])
  const plan = resolveConfig(index, legacy)
  assert.deepEqual(plan, { ...config, singleFan: true })
  assert.equal(index.groups.cooler.filter((r: { name: string }) => r.name === 'NH-D15 G2').length, 1)
  assert.deepEqual(decode(encode(plan).split('/').at(-1)), plan)
  assert.equal(evaluate(index, plan).fit.air, 168)
  const reset = replace(plan, 'cooler', undefined, index)
  assert.ok(!reset.singleFan && !reset.coolerPosition)
})
test('lighting exits in the mounted frame and shares the available 5 V header pool', () => {
  const lead = {
    id: 'light',
    radius: 1.5,
    hideWhenRouted: [],
    source: 'https://example.org/led',
    datumGrade: 'inferred',
    amps: 0.1,
    ampBasis: 'rated',
    ledCount: 8,
    origin: xyz(0, 10, 5),
    axis: xyz(0, -1, 0),
    length: 350,
    pins: 3,
    volts: 5,
  }
  const result = sampleEvaluation({ cooler: { ...info, lightLead: lead }, board: boardInfo() })
  const frame = { center: new V(3, 4, 5), rot: new Quaternion(0, 0, 1, 0) }
  const layout = {
    plan: { cooler: [frame] },
    b: { ...sampleBoardFrame(), valid: true },
    hidden: new Set<string>(),
  }
  const ports = {
    argb: [
      { id: 'high', at: new V(), axis: new V(0, 0, 1), up: new V(0, 1, 0), pins: 3, volts: 12 },
      { id: 'reserved', at: new V(), axis: new V(0, 0, 1), up: new V(0, 1, 0), pins: 3, volts: 5 },
      { id: 'free', at: new V(40, 0, 0), axis: new V(0, 0, 1), up: new V(0, 1, 0), pins: 3, volts: 5 },
    ],
  }
  const used = new Set(['reserved'])
  const run = () => coolerLightLines(result, layout, {}, {}, ports, used, terminalWire)[0]
  const line = required(run())
  assert.equal(line.owner, 'cooler')
  assert.equal(line.header, 'free')
  assert.deepEqual(line.from, [3, -6, 10])
  assert.equal(required(run()).unassessed, true)
  used.clear()
  lead.volts = 12
  assert.equal(required(run()).unassessed, true)
})

test('malformed fan travel or mounting coordinates cannot move an assembly', () => {
  const bad = { ...info, frontFan: { ...info.frontFan, step: 0 } }
  assert.equal(towerLayout(bad, 'AM5', 44, config), bad)
  const p = { ...info, mountPositions: [{ id: 'down', offset: xyz(0, 0, 1000) }] }
  assert.deepEqual(required(towerLayout(p, 'AM5', 44, config).frontFit).offset, [0, 0, 0])
})

test('renderer translates a nested fan pivot once, leaves posts at the board holes and restores the cached asset', async () => {
  const { positionTower } = await import('../packages/renderer/src/assembly/flow.ts')
  const { Group } = await import('three')
  const wrap = new Group(),
    sink = new Group(),
    root = new Group(),
    hub = new Group(),
    rim = new Group(),
    post = new Group(),
    bars = new Group()
  wrap.add(sink)
  sink.add(root)
  root.rotation.x = Math.PI / 2
  root.add(rim, post, bars)
  rim.add(hub)
  const parts = new Map(Object.entries({ hub, rim, post, bars }))
  const changes: Parameters<typeof positionTower>[4] = []
  const tower = towerLayout({ ...info, fixedParts: ['post', 'bars'] }, 'AM5', 40, config)
  positionTower({ parts }, wrap, sink, tower, changes)
  const check = (n: InstanceType<typeof Group>, p: number[]) =>
    assert.ok(n.getWorldPosition(new V()).distanceTo(new V(...p)) < 1e-6)
  check(hub, [0, -7, 8])
  check(post, [0, 0, 0])
  check(bars, [0, -7, 0])
  for (const { base, node } of changes) base.decompose(node.position, node.quaternion, node.scale)
  sink.position.set(0, 0, 0)
  check(hub, [0, 0, 0])
  check(post, [0, 0, 0])
  positionTower(
    { parts },
    wrap,
    sink,
    towerLayout({ ...info, fixedParts: ['post', 'bars'], turns: 2 }, 'AM5', 40, config),
    [],
  )
  check(post, [0, 0, 0])
  check(bars, [0, -7, 0])
  check(hub, [0, 7, 0])
})
