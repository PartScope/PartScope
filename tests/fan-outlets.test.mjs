// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Quaternion } from 'three'
import { solveInstallation } from '../packages/fit/src/loom/installed.js'
import { fanLeadLines } from '../packages/fit/src/fan-leads.js'
import { expandFanChains } from '../packages/fit/src/fan-orientation.js'
import { pumpMemoryGuides } from '../packages/fit/src/fan-memory.js'

const wire = {
  kind: 'wire',
  family: 'pwm',
  cores: 4,
  owner: 'fan',
  usage: 'chassis',
  slot: 'side-front-120',
  from: [18.6, -31.75, -29.81],
  fromAxis: [0, 1, 0],
  fromStraight: 31.87,
  to: [-142.04, 5, -17.65],
  toAxis: [0, 0, 1],
  toStraight: 7,
  radius: 1.9,
  minBendRadius: 10,
  length: 300,
  joint: { label: 'PWM', atRoot: true, size: [12.312, 8.026, 17.87], before: 10, after: 290 },
}
const bounds = { min: [-189, -207.9, -46.66], max: [185, 187.5, 46.66] }

test('Ridge: free lead length does not move the captive NA-EC1 housing', () => {
  const world = { installed: true, obstacles: [], bounds }
  const result = solveInstallation([wire], world)[0]
  assert.equal(result.report.ok, true)
  assert.equal(result.report.joint.start, 10)
  assert.deepEqual(result.report.joint.at, [18.6, -21.75, -29.81])
  assert.equal(wire.joint.after, 290)
  const obstacle = { min: [14, -20, -31], max: [21, -13, -28], label: 'tray' }
  const blocked = solveInstallation([wire], { ...world, obstacles: [obstacle] })[0]
  assert.equal(blocked.report.ok, false)
})

function topFan(at = 74.21, role = 'fan', diagonal = false) {
  const site = {
    id: 'top',
    label: 'TL-C12015',
    mount: 'wire',
    at: [14, 0, 52],
    into: [0, 0, 1],
    fanParts: ['frame'],
    fanZones: ['top-fan'],
  }
  const lead = {
    id: 'top',
    registeredFanSite: 'top',
    label: 'TL-C12015',
    origin: [at, 28.97, 53.19],
    axis: [1, 0, 0],
    radius: 1.33,
    pins: 4,
    pitch: 2.54,
    volts: 12,
    amps: 0.18,
  }
  const cooler = {
    fanSites: [site],
    fanLeads: [lead],
    zones: [{ id: 'top-fan', role, min: [-45.981, -59.981, 51.99751], max: [74.32851, 59.981, 67] }],
  }
  if (diagonal) {
    lead.axis = [0.8, 0.6, 0]
    lead.outletZones = ['top-fan']
    lead.fixed = [[73, 28, 53.19], lead.origin]
    lead.strainRadius = 1.33
    lead.fromStraight = 4
    cooler.zones[0].max[1] = 29.97
  }
  const result = { v: { board: {}, cooler }, rows: {}, fit: {} }
  const layout = {
    plan: { cooler: [{ center: new Vector3(), rot: new Quaternion() }] },
    b: { valid: true },
    hidden: new Set(),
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
  const lead = topFan()
  assert.deepEqual(lead.exit, [74.21, 28.97, 53.19])
  assert.deepEqual(lead.from, [74.32851, 28.97, 53.19])
  assert.deepEqual(lead.fixed, [lead.exit, lead.from])
  assert.equal(topFan(70).from[0], 70)
  assert.equal(topFan(74.21, 'sink').from[0], 74.21)
})

test('Pump tail clears a DIMM while retaining both endpoints, the sleeve and user limits', () => {
  const pump = {
    kind: 'wire',
    family: 'pwm',
    cores: 4,
    owner: 'cooler',
    usage: 'pump',
    slot: 'cooler/pump',
    looseTail: true,
    fromOwner: 'cooler-lead/pump',
    from: [0, 0, 0],
    fromAxis: [1, 0, 0],
    fromStraight: 5,
    radius: 2.17,
    to: [64, 64.4, -14.24],
    toAxis: [0, 0, 1],
    toStraight: 5,
    datumGrade: 'inferred',
  }
  const sleeve = {
    zoneId: 'pump-boot',
    port: pump.fromOwner,
    min: [-6, -3, -2],
    max: [0, 3, 2],
    label: 'pump sleeve',
  }
  const bank = { min: [10, -75, -28], max: [12.4, 54, 4], label: 'DDR5_B' }
  const world = { installed: true, obstacles: [sleeve, bank], bounds }
  const guided = pumpMemoryGuides(pump, world)
  assert.equal(guided.bendGrade, 'inferred')
  assert.deepEqual(guided.from, pump.from)
  assert.deepEqual(guided.to, pump.to)
  assert.equal(guided.radius, pump.radius)
  assert.equal(solveInstallation([guided], world)[0].report.ok, true)
  for (const locked of [
    { maxBendDegPer10: 64 },
    { minBendRadius: 20 },
    { boot: {} },
    { datumGrade: 'verified' },
    { from: [-2, 0, 0] },
  ]) {
    const p = { ...pump, ...locked }
    assert.equal(pumpMemoryGuides(p, world), p)
  }
})

test('A rear-facing stock fan can only return through an existing side opening', () => {
  const fromAxis = [-0.8317547312757816, 0.29756131783290446, -0.4686590755868253]
  const h = {
    kind: 'wire',
    family: 'pwm',
    owner: 'chassis',
    usage: 'chassis',
    radius: 1.36,
    slot: 'front-180',
    from: [102.461, 90.054, -91.783],
    fromAxis,
    fromStraight: 4,
    to: [-132.43, -72.6, -38.953],
    toAxis: [0, 0, 1],
    toStraight: 5,
    fanTurns: [{ slot: 'front-180', quarters: [0], quarter: 0 }],
  }
  const w = { id: 'front-pass', axis: 2, at: [1, -41, -78.1], size: [20, 64, 21] }
  const tray = { plane: -69.546, windows: [w] }
  const result = expandFanChains([h], { obstacles: [], tray })[0]
  for (const route of result.hints) {
    assert.deepEqual(route.via, [w.id])
    const [, back, front] = route.points
    assert.equal(back[0], w.at[0])
    assert.ok(Math.abs(back[1] - w.at[1]) < w.size[1] / 2 - h.radius)
    assert.deepEqual(back.slice(0, 2), front.slice(0, 2))
    assert.ok(back[2] < w.at[2] && front[2] > w.at[2])
  }
  assert.equal(expandFanChains([h], { obstacles: [], tray: { ...tray, windows: [] } })[0], h)
})
test('A pump boot retains its full depth and cannot be turned through a VRM', () => {
  const boot = { at: [0, 0, 0], axis: [-1, 0, 0], depth: 7.8, size: [6.25, 6.13], up: [0, 0, 1] }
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
    to: [90, 70, -20],
    toAxis: [0, 0, 1],
    toStraight: 5,
    datumGrade: 'inferred',
  }
  const vrm = { min: [-30, -10, -5], max: [-17, 10, 7], label: 'VRM' }
  const world = { installed: true, obstacles: [vrm], bounds }
  const guided = pumpMemoryGuides(pump, world)
  assert.equal(guided.bendGrade, 'inferred')
  assert.equal(guided.boot, boot)
  assert.equal(guided.fromStraight, boot.depth)
  const blocked = { ...world, obstacles: [{ ...vrm, max: [-6, 10, 7] }] }
  assert.equal(pumpMemoryGuides(pump, blocked), pump)
  assert.equal(solveInstallation([pump], blocked)[0].report.ok, false)
})

test('Hub control avoids a header blocked by the GPU unless explicitly pinned', () => {
  const lead = { at: [0, 60, 0], axis: [0, 0, 1], pins: 4, pitch: 2.54, volts: 12, amps: 0.25 }
  const fanHub = {
    id: 'unit',
    label: 'hub',
    ports: [{ label: '1', at: [-60, 50, 20], axis: [0, 0, 1], up: [0, 1, 0], pins: 4, amps: 1, tach: true }],
    control: { at: [-60, 80, 0], axis: [0, 0, 1] },
  }
  const seat = {
    id: 'rear',
    installed: ['body'],
    at: [0, 0, 0],
    into: [1, 0, 0],
    size: 120,
    pitch: 105,
    lead,
  }
  const chassis = { fanHub, mounts: { fans: [seat] } }
  const result = { v: { board: {}, chassis }, rows: {}, fit: { case: {} }, unplaced: new Set() }
  const layout = { plan: {}, b: { valid: true }, hidden: new Set() }
  const headers = ['chassis', 'full-speed'].map((usage, i) => ({
    id: i ? 'FS_FAN1' : 'CHA_FAN',
    pins: 4,
    usage,
    amps: 1,
    seat: new Vector3(50 * i, 0, 0),
    axis: new Vector3(0, 0, 1),
    up: new Vector3(0, -1, 0),
  }))
  const route = (obstacles, hub) =>
    fanLeadLines(result, layout, {}, { routing: { headers: { hub } } }, headers, { obstacles }).find(
      (h) => h.control,
    )
  const blocks = [{ min: [-12, -1.5, 14], max: [12, 1.5, 20], label: 'GPU', host: 'gpu' }]
  assert.equal(route([]).header, 'CHA_FAN')
  assert.equal(route(blocks).header, 'FS_FAN1')
  assert.equal(route(blocks, 'CHA_FAN').header, 'CHA_FAN')
})

test('A diagonal fan seam preserves the original exit and total straight run', () => {
  const lead = topFan(74.21, 'fan', true)
  assert.deepEqual(lead.fixed, [lead.exit, lead.from])
  assert.ok(Math.abs(lead.fromStraight - (4 - 0.8 * 0.11851 - 0.6)) < 1e-6)
  const tip = new Vector3(...lead.from).addScaledVector(new Vector3(...lead.fromAxis), lead.fromStraight)
  assert.ok(tip.distanceTo(new Vector3(77.41, 31.37, 53.19)) < 1e-6)
})

test('Automatic fan roll leaves space for the first bend and respects a locked turn', () => {
  const t = {
    slot: 'roof-rear',
    standalone: true,
    pivot: [-57.52, 107, 0.055],
    axis: [0, -1, 0],
    source: [-84.02, 117.55, -59.945],
    dir: [0, 0, -1],
    quarter: 0,
    delta: 0,
    quarters: [0, 1, 2, 3],
    from: [-84.02, 117.55, -59.945],
    fromAxis: [0, 0, -1],
  }
  const h = {
    kind: 'wire',
    owner: 'fan',
    slot: t.slot,
    fanTurns: [t],
    family: 'pwm',
    radius: 1.9,
    fromStraight: 4,
    looseTail: true,
  }
  const space = { bounds: { min: [-158, -118.5, -68.5], max: [168, 125.5, 68.5] }, obstacles: [] }
  const auto = expandFanChains([h], space)[0]
  assert.ok([1, 3].includes(auto.fanTurns[0].quarter))
  const locked = { ...h, fanTurns: [{ ...t, manual: true }] }
  assert.equal(expandFanChains([locked], space)[0], locked)
})

test('A case fan facing away from an aligned header can roll to the rear rim', () => {
  const t = {
    slot: 'floor',
    part: 'case',
    standalone: true,
    pivot: [0, -90, 0],
    axis: [0, -1, 0],
    source: [26, -80, -60],
    dir: [0, 0, -1],
    quarter: 0,
    delta: 0,
    quarters: [0, 1, 2, 3],
    from: [26, -80, -60],
    fromAxis: [0, 0, -1],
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
    looseTail: true,
    to: [32, -72, -19],
    toAxis: [0, 0, 1],
  }
  const run = (options) =>
    expandFanChains([{ ...h, ...options }], {
      bounds: { min: [-110, -115, -95], max: [110, 110, 95] },
      obstacles: [],
      tray: { plane: -41, windows: [] },
    })[0].fanTurns[0]
  const auto = run({})
  assert.equal(auto.fromAxis[2], 0)
  assert.ok(auto.from[2] < 0)
  assert.equal(run({ to: [56, -72, -19] }).quarter, 0)
  assert.equal(run({ requiredWindow: 'rear' }).quarter, 0)
  assert.equal(run({ fanTurns: [{ ...t, manual: true }] }).quarter, 0)
})
