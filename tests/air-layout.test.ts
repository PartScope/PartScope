import assert from 'node:assert/strict'
import test from 'node:test'
const load = (name: string) => import('../packages/fit/src/' + name + '.js')
const { towerLayout } = await load('air-layout')
const { coolerLightLines } = await load('front-io')
const { inventory, resolveConfig } = await load('inventory')
const { decode, encode, replace, evaluate } = await load('selection')
const three = 'three'
const { Vector3: V, Quaternion } = await import(three)
const id = 'noctua-nh-d15-g2'
const info = {
  size: [152, 150, 168],
  dual: true,
  sockets: ['AM5', 'LGA1700'],
  mountTurns: [0, 2],
  offset: [10, 0, 84],
  frontFan: {
    site: 'front',
    axis: [0, 0, 1],
    min: 0,
    max: 36,
    step: 1,
    ramBase: 32,
    ramLimit: 59,
    singleHeight: 168,
    singleDepth: 127,
  },
  mountPositions: [
    { id: 'normal', offset: [0, 0, 0] },
    { id: 'down', sockets: ['AM5'], offset: [0, -7, 0], fixed: ['post'], fixedZones: ['post'] },
  ],
  fanSites: [
    {
      id: 'front',
      at: [60, 1, 98],
      center: [73, 1, 98],
      fanParts: ['rim', 'hub'],
      clipParts: ['a'],
      fanZones: ['rim'],
      clipZones: ['a'],
      holes: [[60, 1, 98]],
    },
  ],
  zones: ['rim', 'a', 'core', 'post'].map((id) => ({ id, min: [0, 0, 0], max: [1, 1, 1] })),
  fanLeads: [
    { id: 'front', origin: [6, 1, 28], fixed: [[6, 1, 28]] },
    { id: 'middle', origin: [0, 0, 20] },
  ],
}
const config = { cooler: id, coolerPosition: 'down' }
test('one offset moves the sink, fan, springs and wires but leaves the mounting posts seated', () => {
  const copy = structuredClone(info)
  const out = towerLayout(info, 'AM5', 44.1, config)
  assert.deepEqual(out.size, [152, 150, 181])
  assert.deepEqual(
    out.zones.map((z: { min: number[] }) => z.min),
    [
      [0, -7, 13],
      [0, -7, 13],
      [0, -7, 0],
      [0, 0, 0],
    ],
  )
  assert.deepEqual(out.fanSites[0].holes[0], [60, -6, 111])
  assert.deepEqual(out.fanLeads[0].fixed[0], [6, -6, 41])
  assert.deepEqual(out.fanLeads[1].origin, [0, -7, 20])
  assert.deepEqual(towerLayout(info, 'LGA1700', 32, config).frontFit.offset, [0, 0, 0])
  const reversed = towerLayout({ ...info, turns: 2 }, 'AM5', 47, config)
  assert.deepEqual(reversed.frontFit.local, [0, 7, 0])
  assert.equal(reversed.frontFit.raise, 0)
  assert.deepEqual(info, copy)
})
test('single-fan plans remove the intake, its clips, cable and keep-outs together', () => {
  for (const plan of [
    { ...config, singleFan: true },
    { ...config, rotors: [['cooler', 'front', id, 'off', 0]] },
  ]) {
    const out = towerLayout(info, 'AM5', 52, plan)
    assert.deepEqual(out.fitHidden, ['rim', 'hub', 'a'])
    assert.deepEqual(out.size, [127, 150, 168])
    assert.deepEqual(
      out.fanLeads.map((l: { id: string }) => l.id),
      ['middle'],
    )
    assert.deepEqual(
      out.zones.map((z: { id: string }) => z.id),
      ['core', 'post'],
    )
    assert.equal(out.frontFit.raise, 0)
  }
})
test('legacy envelope plans resolve to one physical SKU and survive sharing', () => {
  const legacy = { cooler: 'd15', singleFan: true, coolerPosition: 'down' }
  assert.equal(resolveConfig(inventory([]), legacy).cooler, 'd15')
  const index = inventory([{ type: 8, id, brand: 'Noctua', name: 'NH-D15 G2', rig: { info } }])
  const plan = resolveConfig(index, legacy)
  assert.deepEqual(plan, { ...config, singleFan: true })
  assert.equal(index.groups.cooler.filter((r: { name: string }) => r.name === 'NH-D15 G2').length, 1)
  assert.deepEqual(decode(encode(plan).split('/').at(-1)), plan)
  assert.equal(evaluate(index, plan).fit.air, 168)
  const reset = replace(plan, 'cooler', undefined, index)
  assert.ok(!reset.singleFan && !reset.coolerPosition)
})
test('lighting exits in the mounted frame and shares the available 5 V header pool', () => {
  const lead = { origin: [0, 10, 5], axis: [0, -1, 0], length: 350, pins: 3, volts: 5 }
  const result = { v: { cooler: { lightLead: lead }, board: {} } }
  const frame = { center: new V(3, 4, 5), rot: new Quaternion(0, 0, 1, 0) }
  const layout = { plan: { cooler: [frame] }, b: { valid: true }, hidden: new Set() }
  const ports = {
    argb: [
      { id: 'high', at: new V(), pins: 3, volts: 12 },
      { id: 'reserved', at: new V(), pins: 3, volts: 5 },
      { id: 'free', at: new V(40, 0, 0), pins: 3, volts: 5 },
    ],
  }
  const used = new Set(['reserved'])
  const run = () =>
    coolerLightLines(
      result,
      layout,
      {},
      {},
      ports,
      used,
      (_t: string, _s: string, src: { at: typeof V }) => ({ p: src.at.toArray() }),
    )[0]
  const line = run()
  assert.equal(line.owner, 'cooler')
  assert.equal(line.header, 'free')
  assert.deepEqual(line.p, [3, -6, 10])
  assert.equal(run().unassessed, true)
  used.clear()
  lead.volts = 12
  assert.equal(run().unassessed, true)
})

test('malformed fan travel or mounting coordinates cannot move an assembly', () => {
  const bad = { ...info, frontFan: { ...info.frontFan, step: 0 } }
  assert.equal(towerLayout(bad, 'AM5', 44, config), bad)
  const p = { ...info, mountPositions: [{ id: 'down', offset: [0, 0, 1000] }] }
  assert.deepEqual(towerLayout(p, 'AM5', 44, config).frontFit.offset, [0, 0, 0])
})

test('renderer translates a nested fan pivot once, leaves posts at the board holes and restores the cached asset', async () => {
  const mod = '../packages/renderer/src/assembly/flow.js'
  const { positionTower } = await import(mod)
  const { Group } = await import(three)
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
  const changes: Array<{ node: typeof Group; base: typeof Group }> = []
  const tower = towerLayout({ ...info, fixedParts: ['post', 'bars'] }, 'AM5', 40, config)
  positionTower({ parts }, wrap, sink, tower, changes)
  const check = (n: typeof Group, p: number[]) =>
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
