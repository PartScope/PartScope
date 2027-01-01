import type { RigFields, Triple } from '@partscope/fit/types'
import {
  hardware,
  sampleCase,
  sampleEvaluation,
  sampleInventory,
  sampleProduct,
  xyz,
} from './fit-fixtures.ts'
import { required } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { evaluate, encode, decode } = await import('@partscope/fit/selection')
const { plan } = await import('@partscope/fit/placement')
const { checkCoolerMating } = await import('@partscope/fit/case-fit')
const { changeRotor, replacement, validateFanSites } = await import('@partscope/fit/cooling-fans')

function rig() {
  const kit = {
    size: 120,
    pitch: 105,
    stockThickness: 25,
    maxThickness: 25,
    clip: '25 mm',
    wireDiameter: 0.94,
    wires: [-1, 1].map((s): Triple[] => [
      [14, 60 * s, 45],
      [14, 61 * s, 74],
      [66.5, 52.5 * s, 74],
    ]),
  }
  const site = {
    id: 'top',
    label: 'Top',
    owner: 'fins',
    frame: 'frame',
    rotor: 'rotor',
    at: xyz(14, 0, 52),
    into: xyz(0, 0, 1),
    flow: xyz(0, 0, -1),
    up: xyz(0, 1, 0),
    size: 120,
    pitch: 105,
    stockThickness: 15,
    maxThickness: 15,
    mount: 'wire',
    mounts: [kit],
    fanParts: ['frame', 'rotor'],
    clipParts: ['clips'],
    holes: [-52.5, 52.5].flatMap((x) => [-52.5, 52.5].map((y): [number, number, number] => [14 + x, y, 52])),
  }
  const zones = [
    { id: 'top-fan', label: 'Fan', role: 'fan', min: xyz(-46, -60, 52), max: xyz(74, 60, 67) },
    { id: 'top-wire', label: 'Clips', role: 'clip', min: xyz(-31, -61, 44), max: xyz(65, -60, 66) },
    { id: 'stack', label: 'Fins', role: 'fins', min: xyz(-28, -60, 35), max: xyz(72, 60, 52) },
    { id: 'bend', label: 'Pipe', role: 'pipe', min: xyz(-46, -10, 14), max: xyz(-25, 10, 40) },
  ]
  const spec = { version: 1, unit: 'mm', sites: [site] }
  const parts = new Set(['fins', 'frame', 'rotor', 'clips'])
  const fanSites = validateFanSites(spec, parts, { zones })
  const cooler = {
    sockets: ['AM5', 'LGA1851'],
    contact: xyz(0, 0, -8),
    offset: xyz(14, 0, 33.5),
    size: xyz(120, 120, 67),
    mountTurns: [0, 2],
    mountKits: [
      { sockets: ['AM5'], ids: ['amd'] },
      { sockets: ['LGA1851'], ids: ['intel'] },
    ],
    zones,
    fanSites,
  }
  const board = {
    w: 170,
    h: 170,
    shape: 'Mini-ITX',
    socket: 'AM5',
    type: 'DDR5',
    one: ['DIMMA1'],
    positions: 2,
    coolerClips: ['bar-a', 'bar-b', 'bolt-a', 'bolt-b'],
    mount: {
      cpu: { id: 'AM5', min: xyz(52, -105, 0), max: xyz(108, -55, 5) },
      outliers: [{ id: 'VRM', min: xyz(15, -120, 0), max: xyz(40, -20, 40) }],
    },
    rules: { frame: { contactOffset: -1, seats: { DIMMA1: { at: xyz(135, 85, 5), axis: xyz(0, 1, 0) } } } },
  }
  const cpu = { socket: 'AM5', contactZ: -3, ihsZ: 3 }
  const memory = { type: 'DDR5', kit: 1, gb: 16, height: 52 }
  const fan = { diameter: 120, pitch: 105, thickness: 27, nominal: 25 }
  const host = 'axp120-x67',
    gpu = 'zephyr-rtx-4070-itx'
  const product = (id: string, type: number, info: RigFields) => ({
    id,
    name: id,
    type,
    rig: { info },
    _bundle: { source: 'test', version: '1.0.0' },
  })
  const products = [
    product(host, 8, cooler),
    product('fan', 5, fan),
    product('board', 0, board),
    product('cpu', 1, cpu),
    {
      ...product('dimm', 3, memory),
      assembly: { areas: [], hash: 'test', height: 52, width: 133, depth: 6 },
    },
    product(gpu, 2, { size: [172, 123, 42], slots: 2, gen: 4 }),
  ]
  const boardView = {
    data: {
      dimensions: { width: 170, height: 170 },
      components: [
        { id: 'PCB', center: xyz(85, 85, -0.8), size: xyz(170, 170, 1.6) },
        { id: 'AM5', center: xyz(80, 80, 2.5), size: xyz(56, 50, 5) },
        { id: 'DIMMA1', center: xyz(135, 85, 4), size: xyz(7, 133, 8) },
      ],
    },
  }
  const assets = {
    board: boardView,
    cpu: {},
    cooler: { parts: new Map(['clips', 'frame', 'rotor'].map((id) => [id, {}])) },
    memory: {},
    'rotor@cooler/top': {},
  }
  const config = { cooler: host, board: 'board', cpu: 'cpu', memory: 'dimm' }
  const index = sampleInventory(products)
  return { site: required(fanSites[0]), parts, spec, zones, config, index, assets, products, host, gpu }
}

test('an installed card and cooler replace each reference once, including in saved builds', () => {
  const { index, host, gpu } = rig()
  const raw = { cooler: host, gpu }
  const result = evaluate(index, required(decode(encode(raw).split('/').at(-1))))
  for (const role of ['gpu', 'cooler'] as const) {
    const id = raw[role]
    assert.equal(index.groups[role].filter((r: { id: string }) => r.id === id).length, 1)
    assert.equal(required(result.rows[role]?.product).id, id)
  }
})

test('same pitch and diameter use the matching wire kit, preserving the stock clips on rejection', () => {
  const { site, index, parts, spec, zones } = rig()
  const row = hardware(index, 'fan', 'fan')
  const testFan = (thickness: number, pitch = 105) =>
    replacement(site, {
      ...row,
      info: { ...row.info, thickness, pitch, nominal: thickness === 27 ? 25 : thickness },
    })
  assert.deepEqual(testFan(15).hide, ['frame', 'rotor'])
  assert.equal(testFan(15).mount, undefined)
  assert.equal(required(testFan(25).mount).clip, '25 mm')
  assert.equal(required(testFan(25).mount?.wires).length, 2)
  assert.match(required(testFan(25, 104).reason), /孔距/)
  assert.match(required(testFan(20).reason), /钢丝夹/)
  assert.equal(required(testFan(27).mount).clip, '25 mm')
  assert.match(required(testFan(30).reason), /厚度/)
  assert.ok(row != null)
  assert.equal(required(replacement(site, row, { bare: true }).mount).stockThickness, 25)
  required(spec.sites[0]?.mounts[0]?.wires[0]?.[0])[0] = NaN
  assert.throws(() => validateFanSites(spec, parts, { zones }), /钢丝夹/)
  assert.ok(testFan(25).reason)
})

test('cooler, replacement fan, clip sweeps and AM5 stock bars share the actual contact plane', () => {
  const { config, index, assets } = rig()
  const swapped = changeRotor({ ...config, coolerTurn: 2 }, 'cooler', 'top', {
    id: 'fan',
    bare: true,
    quarter: 1,
  })
  const snapshot = decode(encode(swapped).split('/').at(-1))
  assert.ok(snapshot != null)
  const result = evaluate(index, snapshot)
  const out = plan(result, assets, snapshot)
  assert.equal(result.fit.air, 77)
  assert.ok(result.v.cooler != null)
  assert.deepEqual(result.v.cooler.fitHidden, ['intel'])
  assert.deepEqual(result.v.cooler.removedForSwap, ['frame', 'rotor', 'clips'])
  assert.ok(result.v.cooler.zones != null)
  const ids = result.v.cooler.zones.map((q: { id: string }) => q.id)
  assert.ok(!ids.includes('top-wire') && !ids.includes('top-fan'))
  assert.equal(ids.filter((id: string) => id.startsWith('spring-top-')).length, 4)
  for (const id of ['bar-a', 'bar-b', 'bolt-a', 'bolt-b']) assert.ok(out.hidden.has(id))
  assert.ok(!out.hidden.has('CPU_BACK'))
  assert.ok(out.plan.cooler != null)
  assert.equal(required(out.plan.cooler[0]).face, 'contact')
  assert.ok(out.plan.fan != null)
  assert.ok(required(out.plan.cooler[0]).center != null)
  const center = required(out.plan.fan[0]?.center).clone().sub(required(out.plan.cooler[0]?.center))
  assert.ok(Math.hypot(center.x + 14, center.y, center.z - 64.5) < 1e-6)
  assert.ok(out.swaps != null)
  assert.equal(out.swaps.length, 1)
  assert.equal(required(out.plan.fan[0]).quarter, 1)
  const padded = changeRotor(config, 'cooler', 'top', { id: 'fan' })
  const installed = evaluate(index, padded)
  assert.equal(installed.fit.air, 77)
  assert.ok(installed.fit.rotors != null)
  assert.equal(required(installed.fit.rotors[0]).reason, undefined)
  // A rigid 27 mm frame still exceeds the measured wire kit.
  hardware(index, 'fan', 'fan').info.nominal = 27
  const rejected = evaluate(index, padded)
  assert.ok(rejected.fit.rotors != null)
  assert.ok(required(rejected.fit.rotors[0]).reason)
  assert.equal(rejected.fit.air, 67)
  assert.ok(rejected.v.cooler != null)
  assert.equal(rejected.v.cooler.removedForSwap, undefined)
  const off = evaluate(index, changeRotor(config, 'cooler', 'top', { id: 'off' }))
  assert.equal(off.fit.air, 52)
  assert.equal(evaluate(index, config).fit.air, 67)
})

test('only measured alternative poses avoid the board automatically, never overriding a user choice', () => {
  const { config, index } = rig()
  const row = hardware(index, config.cooler, 'cooler')
  const baseline = evaluate(index, config)
  assert.equal(baseline.fit.coolerTurn, 0)
  const labels = (r: typeof baseline) => r.issues.map((q: { label: string }) => q.label)
  assert.ok(labels(baseline).includes('散热器与主板包络重叠'))
  assert.ok(labels(baseline).includes('散热器与内存包络重叠'))
  assert.equal(baseline.unplaced.has('cooler'), false)
  const turned = evaluate(index, { ...config, coolerTurn: 2 })
  assert.ok(!labels(turned).includes('散热器与内存包络重叠'))
  const hit = { part: 'bend', host: 'VRM', name: 'VRM', min: xyz(34, -85, 24), max: xyz(38, -80, 30) }
  const witness = {
    host: 'DIMMA1',
    part: 'bend',
    gap: 2,
    span: [
      [0, 0, 0],
      [0, 0, 2],
    ] satisfies [Triple, Triple],
  }
  const run = {
    bracketRemoved: false,
    offset: xyz(80, -80, 10),
    extension: [],
    chassis: [],
    dimms: { model: 'dimm@1.0.0', slots: { DIMMA1: witness } },
  }
  const study = {
    chassis: '',
    board: 'board@1.0.0',
    runs: { 0: { ...run, board: [hit] }, 2: { ...run, board: [] } },
  }
  assert.ok(row?.product != null)
  row.product.coolerSurvey = study
  const auto = evaluate(index, config)
  assert.equal(auto.fit.coolerTurn, 2)
  assert.ok(auto.fit.coolerAutoClearance)
  assert.ok(auto.fit.coolerMemory != null)
  assert.equal(required(auto.fit.coolerMemory[0]).gap, 2)
  const explicit = evaluate(index, { ...config, coolerTurn: 0 })
  assert.equal(explicit.fit.coolerTurn, 0)
  assert.ok(explicit.fit.intersections != null)
  assert.equal(required(explicit.fit.intersections[0]).host, 'VRM')
  Object.assign(witness, { gap: 0, intersections: [hit] })
  const blocked = evaluate(index, config)
  assert.equal(blocked.fit.coolerTurn, 0)
  assert.ok(blocked.fit.intersections != null)
  assert.ok(blocked.fit.intersections.some((q: { key: string }) => q.key === 'memory'))
  study.board = 'board@0.9.0'
  assert.equal(evaluate(index, config).fit.intersections, undefined)
})

test('a measured shell contact belongs to its selected layout, independent of board witnesses', () => {
  const { config, index } = rig()
  const { v, rows } = evaluate(index, config)
  const contact = (host: string) => ({
    host,
    name: host,
    part: 'bend',
    min: xyz(0, 0, 0),
    max: xyz(0.2, 0.2, 0.2),
  })
  const sample = (host: string, caseProfile?: string) => ({
    board: 'board@1.0.0',
    chassis: 'shell@1.0.0',
    caseProfile,
    runs: {
      0: {
        offset: xyz(80, -80, 10),
        bracketRemoved: false,
        board: [contact('VRM')],
        extension: [],
        chassis: [contact(host)],
      },
    },
  })
  rows.chassis = {
    role: 'chassis',
    name: 'Shell',
    brand: 'Test',
    info: sampleCase(),
    id: 'shell',
    product: sampleProduct({ id: 'shell', type: 7 }),
  }
  assert.ok(rows.cooler?.product != null)
  rows.cooler.product.coolerSurvey = {
    ...sample('obsolete'),
    variants: [sample('front-rail', 'front'), sample('rear-rail', 'rear')],
  }
  const contacts = (id: string) => {
    const fit = sampleEvaluation().fit
    fit.coolerTurn = 0
    fit.intersections = []
    checkCoolerMating({
      v: {
        ...v,
        chassis: { ...sampleCase(), activeProfile: { id, label: id, rotation: [0, 0, 0], hide: [] } },
      },
      rows,
      fit,
      config,
      unplaced: new Set(),
      add: () => {},
    })
    return fit.intersections.map((c) => c.host)
  }
  assert.deepEqual(contacts('front'), ['VRM', 'front-rail'])
  assert.deepEqual(contacts('rear'), ['VRM', 'rear-rail'])
  assert.deepEqual(contacts('unknown'), ['VRM'])
})
