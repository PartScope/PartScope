// SPDX-License-Identifier: AGPL-3.0-only
import type { FanLead, Barrier, ExitVariant, Wire, Triple } from '@partscope/fit/types'
import { boardInfo, sampleBoardFrame, sampleEvaluation, xy, xyz } from './fit-fixtures.ts'
import { required, corruptFixture } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Quaternion } from 'three'
import { solveInstallation } from '../packages/fit/src/loom/installed.ts'
import { fanLeadLines } from '../packages/fit/src/fan-leads.ts'
import { expandFanChains } from '../packages/fit/src/fan-orientation.ts'
import { pumpMemoryGuides } from '../packages/fit/src/fan-memory.ts'

const wire = {
  kind: 'wire',
  family: 'pwm',
  cores: 4,
  owner: 'fan',
  usage: 'chassis',
  slot: 'side-front-120',
  from: xyz(18.6, -31.75, -29.81),
  fromAxis: xyz(0, 1, 0),
  fromStraight: 31.87,
  to: xyz(-142.04, 5, -17.65),
  toAxis: xyz(0, 0, 1),
  toStraight: 7,
  radius: 1.9,
  minBendRadius: 10,
  length: 300,
  joint: { label: 'PWM', atRoot: true, size: xyz(12.312, 8.026, 17.87), before: 10, after: 290 },
}
const bounds = { min: xyz(-189, -207.9, -46.66), max: xyz(185, 187.5, 46.66) }

test('Ridge: free lead length does not move the captive NA-EC1 housing', () => {
  const world = { installed: true, obstacles: [], bounds }
  const result = solveInstallation([wire], world)[0]
  assert.ok(result != null)
  assert.equal(result.report.ok, true)
  assert.ok(result.report.joint != null)
  assert.equal(result.report.joint.start, 10)
  assert.deepEqual(result.report.joint.at, [18.6, -21.75, -29.81])
  assert.equal(wire.joint.after, 290)
  const obstacle = { min: xyz(14, -20, -31), max: xyz(21, -13, -28), label: 'tray' }
  const blocked = solveInstallation([wire], { ...world, obstacles: [obstacle] })[0]
  assert.ok(blocked != null)
  assert.equal(blocked.report.ok, false)
})

function topFan(at = 74.21, role = 'fan', diagonal = false) {
  const site = {
    id: 'top',
    label: 'TL-C12015',
    mount: 'wire',
    size: 120,
    pitch: 105,
    stockThickness: 15,
    clipParts: [],
    up: xyz(0, 1, 0),
    flow: xyz(0, 0, -1),
    at: xyz(14, 0, 52),
    into: xyz(0, 0, 1),
    fanParts: ['frame'],
    fanZones: ['top-fan'],
  }
  const lead: FanLead & { fromStraight?: number } = {
    id: 'top',
    registeredFanSite: 'top',
    label: 'TL-C12015',
    origin: xyz(at, 28.97, 53.19),
    axis: xyz(1, 0, 0),
    radius: 1.33,
    pins: 4,
    pitch: 2.54,
    volts: 12,
    amps: 0.18,
  }
  const cooler = {
    size: xyz(120, 120, 67),
    sockets: ['AM5'],
    fanSites: [site],
    fanLeads: [lead],
    zones: [{ id: 'top-fan', role, min: xyz(-45.981, -59.981, 51.99751), max: xyz(74.32851, 59.981, 67) }],
  }
  if (diagonal) {
    lead.axis = [0.8, 0.6, 0]
    lead.outletZones = ['top-fan']
    lead.fixed = [[73, 28, 53.19], lead.origin]
    lead.strainRadius = 1.33
    lead.fromStraight = 4
    assert.ok(cooler.zones[0] != null)
    cooler.zones[0].max[1] = 29.97
  }
  const result = sampleEvaluation({ board: boardInfo(), cooler })
  const layout = {
    plan: { cooler: [{ center: new Vector3(), rot: new Quaternion() }] },
    b: { ...sampleBoardFrame(), valid: true },
    hidden: new Set<string>(),
  }
  const header = {
    id: 'CPU_FAN',
    pins: 4,
    usage: 'cpu',
    amps: 1,
    seat: new Vector3(95, 70, 4),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, -1, 0),
  }
  return fanLeadLines(result, layout, {}, {}, [header])[0]
}
test('TL-C12015 uses the true shell face and keeps the short fixed wire', () => {
  const lead = required(topFan())
  assert.deepEqual(lead.exit, [74.21, 28.97, 53.19])
  assert.deepEqual(lead.from, [74.32851, 28.97, 53.19])
  assert.deepEqual(lead.fixed, [lead.exit, lead.from])
  assert.equal(required(topFan(70)?.from)[0], 70)
  assert.equal(required(topFan(74.21, 'sink')?.from)[0], 74.21)
})

test('Pump tail clears a DIMM while retaining both endpoints, the sleeve and user limits', () => {
  const pump = {
    kind: 'wire',
    family: 'pwm',
    cores: 4,
    owner: 'cooler',
    usage: 'pump',
    slot: 'cooler/pump',
    looseTail: true as const,
    fromOwner: 'cooler-lead/pump',
    from: xyz(0, 0, 0),
    fromAxis: xyz(1, 0, 0),
    fromStraight: 5,
    radius: 2.17,
    to: xyz(64, 64.4, -14.24),
    toAxis: xyz(0, 0, 1),
    toStraight: 5,
    datumGrade: 'inferred',
  }
  const sleeve = {
    zoneId: 'pump-boot',
    port: pump.fromOwner,
    min: xyz(-6, -3, -2),
    max: xyz(0, 3, 2),
    label: 'pump sleeve',
  }
  const bank = { min: xyz(10, -75, -28), max: xyz(12.4, 54, 4), label: 'DDR5_B' }
  const world = { installed: true, obstacles: [sleeve, bank], bounds }
  const guided = pumpMemoryGuides(pump, world)
  assert.equal(guided.bendGrade, 'inferred')
  assert.deepEqual(guided.from, pump.from)
  assert.deepEqual(guided.to, pump.to)
  assert.equal(guided.radius, pump.radius)
  assert.equal(required(solveInstallation([guided], world)[0]).report.ok, true)
  for (const locked of [
    { maxBendDegPer10: 64 },
    { minBendRadius: 20 },
    { boot: {} },
    { datumGrade: 'verified' },
    { from: xyz(-2, 0, 0) },
  ]) {
    const p = corruptFixture<Wire>(pump, locked)
    assert.equal(pumpMemoryGuides(p, world), p)
  }
})

test('A rear-facing stock fan can only return through an existing side opening', () => {
  const origin: Triple = [102.461, 90.054, -91.783]
  const fromAxis: [number, number, number] = [-0.8317547312757816, 0.29756131783290446, -0.4686590755868253]
  const h = {
    kind: 'wire',
    family: 'pwm',
    owner: 'chassis',
    usage: 'chassis',
    radius: 1.36,
    slot: 'front-180',
    from: origin,
    fromAxis,
    fromStraight: 4,
    to: xyz(-132.43, -72.6, -38.953),
    toAxis: xyz(0, 0, 1),
    toStraight: 5,
    fanTurns: [
      {
        slot: 'front-180',
        quarters: [0],
        quarter: 0,
        delta: 0,
        pivot: origin,
        source: origin,
        exit: origin,
        from: origin,
        fromAxis,
        dir: fromAxis,
        axis: fromAxis,
        parts: [],
        role: 'chassis',
      },
    ],
  }
  const w = { id: 'front-pass', axis: 2, at: xyz(1, -41, -78.1), size: xyz(20, 64, 21) }
  const tray = { channels: [], anchors: [], passages: [], plane: -69.546, windows: [w] }
  const result = required(expandFanChains([h], { obstacles: [], tray })[0])
  for (const route of required(result.hints)) {
    assert.deepEqual(route.via, [w.id])
    const [, back, front] = required(route.points)
    assert.ok(back && front)
    assert.equal(back[0], w.at[0])
    assert.ok(Math.abs(back[1] - required(w.at[1])) < required(w.size[1]) / 2 - h.radius)
    assert.deepEqual(back.slice(0, 2), front.slice(0, 2))
    assert.ok(back[2] < required(w.at[2]) && front[2] > required(w.at[2]))
  }
  assert.equal(expandFanChains([h], { obstacles: [], tray: { ...tray, windows: [] } })[0], h)
})
test('A pump boot retains its full depth and cannot be turned through a VRM', () => {
  const boot = { at: xyz(0, 0, 0), axis: xyz(-1, 0, 0), depth: 7.8, size: xy(6.25, 6.13), up: xyz(0, 0, 1) }
  const pump = {
    kind: 'wire',
    family: 'pwm',
    cores: 4,
    owner: 'cooler',
    usage: 'pump',
    slot: 'cooler/pump',
    boot,
    fromOwner: 'cooler-lead/pump',
    from: boot.at,
    fromAxis: boot.axis,
    fromStraight: 7.8,
    radius: 2.29,
    to: xyz(90, 70, -20),
    toAxis: xyz(0, 0, 1),
    toStraight: 5,
    datumGrade: 'inferred',
  }
  const vrm = { min: xyz(-30, -10, -5), max: xyz(-17, 10, 7), label: 'VRM' }
  const world = { installed: true, obstacles: [vrm], bounds }
  const guided = pumpMemoryGuides(pump, world)
  assert.equal(guided.bendGrade, 'inferred')
  assert.equal(guided.boot, boot)
  assert.equal(guided.fromStraight, boot.depth)
  const blocked = { ...world, obstacles: [{ ...vrm, max: xyz(-6, 10, 7) }] }
  assert.equal(pumpMemoryGuides(pump, blocked), pump)
  assert.equal(required(solveInstallation([pump], blocked)[0]).report.ok, false)
})

test('Hub control avoids a header blocked by the GPU unless explicitly pinned', () => {
  const lead = { at: xyz(0, 60, 0), axis: xyz(0, 0, 1), pins: 4, pitch: 2.54, volts: 12, amps: 0.25 }
  const fanHub = {
    id: 'unit',
    label: 'hub',
    ports: [
      {
        label: '1',
        at: xyz(-60, 50, 20),
        axis: xyz(0, 0, 1),
        up: xyz(0, 1, 0),
        pins: 4,
        amps: 1,
        tach: true,
      },
    ],
    control: { at: xyz(-60, 80, 0), axis: xyz(0, 0, 1) },
  }
  const seat = {
    id: 'rear',
    label: 'Rear',
    owner: 'body',
    installed: ['body'],
    at: xyz(0, 0, 0),
    into: xyz(1, 0, 0),
    size: 120,
    pitch: 105,
    lead,
  }
  const chassis = { fanHub, mounts: { fans: [seat] } }
  const result = { ...sampleEvaluation(), v: { board: boardInfo(), chassis } }
  const layout = { plan: {}, b: { ...sampleBoardFrame(), valid: true }, hidden: new Set<string>() }
  const headers = ['chassis', 'full-speed'].map((usage, i) => ({
    id: i ? 'FS_FAN1' : 'CHA_FAN',
    pins: 4,
    usage,
    amps: 1,
    seat: new Vector3(50 * i, 0, 0),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, -1, 0),
  }))
  const route = (obstacles: Barrier[], hub?: string) =>
    fanLeadLines(result, layout, {}, { routing: { headers: hub ? { hub } : {} } }, headers, {
      obstacles,
    }).find((h) => h.control)
  const blocks = [{ min: xyz(-12, -1.5, 14), max: xyz(12, 1.5, 20), label: 'GPU', host: 'gpu' }]
  assert.equal(required(route([])).header, 'CHA_FAN')
  assert.equal(required(route(blocks)).header, 'FS_FAN1')
  assert.equal(required(route(blocks, 'CHA_FAN')).header, 'CHA_FAN')
})

test('A diagonal fan seam preserves the original exit and total straight run', () => {
  const lead = required(topFan(74.21, 'fan', true))
  assert.deepEqual(lead.fixed, [lead.exit, lead.from])
  assert.ok(Math.abs(required(lead.fromStraight) - (4 - 0.8 * 0.11851 - 0.6)) < 1e-6)
  const tip = new Vector3(...required(lead.from)).addScaledVector(
    new Vector3(...required(lead.fromAxis)),
    required(lead.fromStraight),
  )
  assert.ok(tip.distanceTo(new Vector3(77.41, 31.37, 53.19)) < 1e-6)
})

test('Automatic fan roll leaves space for the first bend and respects a locked turn', () => {
  const t = {
    slot: 'roof-rear',
    standalone: true,
    pivot: xyz(-57.52, 107, 0.055),
    axis: xyz(0, -1, 0),
    source: xyz(-84.02, 117.55, -59.945),
    exit: xyz(-84.02, 117.55, -59.945),
    parts: [],
    role: 'fan',
    dir: xyz(0, 0, -1),
    quarter: 0,
    delta: 0,
    quarters: [0, 1, 2, 3],
    from: xyz(-84.02, 117.55, -59.945),
    fromAxis: xyz(0, 0, -1),
  }
  const h = {
    kind: 'wire',
    owner: 'fan',
    slot: t.slot,
    fanTurns: [t],
    family: 'pwm',
    radius: 1.9,
    fromStraight: 4,
    looseTail: true as const,
  }
  const space = { bounds: { min: xyz(-158, -118.5, -68.5), max: xyz(168, 125.5, 68.5) }, obstacles: [] }
  const auto = required(expandFanChains([h], space)[0])
  assert.ok([1, 3].includes(required(auto.fanTurns?.[0]).quarter))
  const locked = { ...h, fanTurns: [{ ...t, manual: true }] }
  assert.equal(expandFanChains([locked], space)[0], locked)
})

test('A case fan facing away from an aligned header can roll to the rear rim', () => {
  const t = {
    slot: 'floor',
    part: 'case',
    standalone: true,
    pivot: xyz(0, -90, 0),
    axis: xyz(0, -1, 0),
    source: xyz(26, -80, -60),
    exit: xyz(26, -80, -60),
    parts: [],
    role: 'fan',
    dir: xyz(0, 0, -1),
    quarter: 0,
    delta: 0,
    quarters: [0, 1, 2, 3],
    from: xyz(26, -80, -60),
    fromAxis: xyz(0, 0, -1),
  }
  const h = {
    kind: 'wire',
    owner: 'fan',
    slot: t.slot,
    fanTurns: [t],
    family: 'pwm',
    radius: 1.9,
    minBendRadius: 12,
    fromStraight: 4,
    looseTail: true as const,
    to: xyz(32, -72, -19),
    toAxis: xyz(0, 0, 1),
  }
  const run = (options: { to?: Triple; requiredWindow?: string; fanTurns?: ExitVariant[] }) =>
    required(
      expandFanChains([{ ...h, ...options }], {
        bounds: { min: [-110, -115, -95], max: [110, 110, 95] },
        obstacles: [],
        tray: { channels: [], anchors: [], passages: [], plane: -41, windows: [] },
      })[0]?.fanTurns,
    )[0]
  const auto = required(run({}))
  assert.equal(auto.fromAxis[2], 0)
  assert.ok(auto.from[2] < 0)
  assert.equal(required(run({ to: [56, -72, -19] })).quarter, 0)
  assert.equal(required(run({ requiredWindow: 'rear' })).quarter, 0)
  assert.equal(required(run({ fanTurns: [{ ...t, manual: true }] })).quarter, 0)
})
