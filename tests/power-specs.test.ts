import {
  boardInfo,
  caseMounts,
  sampleBoardFrame,
  sampleCase,
  sampleEvaluation,
  sampleProduct,
  supply,
  xy,
  xyz,
} from './fit-fixtures.ts'
import type { PsuPosition, RouteReport } from '@partscope/fit/types'
import { required, corruptFixture } from './assertions.ts'
import assert from 'node:assert/strict'
import test from 'node:test'

const { Quaternion, Vector3 } = await import('three')
const { PowerPlug, PsuForm } = await import('../packages/fit/src/specs-power.ts')
const { powerKnown, powerPosition, matchesPowerPosition } = await import('../packages/fit/src/case-fit.ts')
const { caseEquipment } = await import('../packages/fit/src/case-equipment.ts')
const { compatibleSeat } = await import('../packages/fit/src/cooling.ts')
const { boardHeaders, powerLines } = await import('../packages/fit/src/routing.ts')
const { elbowOptions, fittedLine, pairedOutlets } = await import('../packages/fit/src/power-elbows.ts')

test('PSU form aliases preserve depth, mount identity and the SFX-L distinction', () => {
  const p = { factor: ' SFX L ', watts: 800, size: xyz(125, 63.5, 125) }
  assert.ok(powerKnown(p))
  assert.equal(PsuForm.of('ATX PS/2'), PsuForm.ATX)
  assert.equal(PsuForm.of('sfx‑l'), PsuForm.SFX_L)
  assert.equal(PsuForm.of('FlexATX'), PsuForm.FLEX_ATX)
  assert.ok(!PsuForm.same('SFX', p.factor))
  assert.ok(!PsuForm.same('Flex-ATX', 'ATX'))
  assert.ok(!PsuForm.same('PS/3', 'PS/2'))
  for (const factor of ['SF1000', 'rear', 'ATX 3.1', '', '__proto__', null]) {
    assert.equal(PsuForm.of(factor), undefined)
    assert.ok(!PsuForm.same(factor, factor))
    assert.ok(!powerKnown({ ...p, factor }))
    assert.ok(!matchesPowerPosition({ factors: [factor] }, { ...p, factor }))
  }
  const positions: PsuPosition[] = [
    { offset: [0, 0, 0], id: 'SFX-L', label: 'Small bracket', factors: ['SFX'] },
    { offset: [0, 0, 0], id: 'short', label: 'Short bay', factors: ['sfx-l'], depth: [90, 120] },
    { offset: [0, 0, 0], id: 'long', label: 'Long bay', factors: ['SFX-L'], depth: [90, 130] },
  ]
  const h = { ...sampleCase(), mounts: { ...caseMounts(), psu: { ...caseMounts().psu, positions } } }
  assert.equal(required(powerPosition(h, {}, p)).id, 'long')
  const pinned = powerPosition(h, { psuMount: 'SFX-L' }, p)
  assert.ok(pinned != null)
  assert.equal(pinned.id, 'SFX-L')
  assert.ok(!matchesPowerPosition(pinned, p))
  assert.ok(compatibleSeat({ requirePsu: ['SFX-L'] }, { thickness: 25 }, p))
  assert.ok(!compatibleSeat({ requirePsu: ['SFX'] }, { thickness: 25 }, p))
})

test('a PSU adapter still requires a documented mount and a standard rear opening', () => {
  const h = {
    ...sampleCase(),
    power: ['ATX PS/2'],
    mounts: {
      ...caseMounts(),
      psu: {
        ...caseMounts().psu,
        into: xyz(1, 0, 0),
        positions: [{ offset: xyz(0, 0, 0), id: 'rear', label: 'Rear', factors: ['atx'] }],
      },
    },
  }
  const p = { factor: 'SFX L', watts: 800, size: xyz(125, 63.5, 125) }
  const hash = 'v-13bf6afcc2c247'
  assert.equal(caseEquipment(h, 'unknown', p), h)
  const fitted = powerPosition(caseEquipment(h, hash, p), {}, p)
  assert.ok(fitted != null)
  assert.equal(fitted.adapter, true)
  assert.deepEqual(fitted.factors, ['atx', PsuForm.SFX_L])
  assert.deepEqual(h.mounts.psu.positions[0]?.factors, ['atx'])
  assert.ok(!required(powerPosition(caseEquipment({ ...h, power: ['unknown'] }, hash, p), {}, p)).adapter)
})

test('connector aliases do not collapse end types or infer compatibility from pin counts', () => {
  assert.equal(PowerPlug.of('12v-2×6'), PowerPlug.V12_2X6)
  assert.equal(PowerPlug.of('PCI-E 8-pin'), PowerPlug.PCIE8)
  assert.equal(PowerPlug.of('EPS12V 8-pin'), PowerPlug.EPS8)
  for (const [a, b] of [
    ['pcie8', 'eps8'],
    ['PCIe 6+2', 'PCIe 8-pin'],
    ['EPS 4+4', 'EPS 8-pin'],
    ['12VHPWR', '12V-2x6'],
    ['gpu16', 'gpu-twin'],
    ['atx24', 'ATX12VO'],
    ['SATA', 'Molex 4-pin'],
    ['IEC C13', 'IEC C14'],
    ['8-pin', '8-pin'],
    ['cpu-pcie-1', 'cpu-pcie-1'],
  ] as const)
    assert.ok(!PowerPlug.same(a, b))
})

test('numbered board inputs require both the matching role and a matching pin count', () => {
  const layout = {
    plan: {},
    b: {
      ...sampleBoardFrame(),
      valid: true,
      q: new Quaternion(),
      fixtureAt: (a: number[]) => new Vector3(...a),
    },
    hidden: new Set<string>(),
    center: new Vector3(),
  }
  const header = (type: string, pins: number) => ({
    id: type,
    source: 'https://example.org/header',
    type,
    pins,
    at: xyz(0, 0, 0),
    up: xyz(0, 1, 0),
    out: xyz(0, 0, 1),
  })
  const board = {
    ...boardInfo(),
    headers: [
      header('EPS12V 8-pin', 8),
      header('EPS8', 4),
      header('PCIe 8-pin', 8),
      header('ATX 24-pin', 24),
    ],
  }
  assert.deepEqual(
    boardHeaders(layout, board, 'eps').map((h: { id: string }) => h.id),
    ['EPS12V 8-pin'],
  )
  assert.deepEqual(
    boardHeaders(layout, board, 'atx').map((h: { id: string }) => h.id),
    ['ATX 24-pin'],
  )
})

function route(type: string, pins: number, role: string, hash = 'published') {
  const port = 'cpu-pcie-1'
  const psu = {
    ...supply(),
    outlets: {
      [port]: {
        grade: 'observed',
        role,
        at: xyz(2, 1, 0),
        axis: xyz(0, 0, 1),
        up: xyz(1, 0, 0),
        plug: xy(18, 10),
        depth: 16,
      },
    },
    gpu16Ports: 1,
    gpuLead: { part: port, source: 'https://example.org/lead', overallLength: 650 },
    pcieLead: { singles: 1, overallLength: 550, ports: [port], source: 'https://example.org/manual' },
  }
  const gpu = {
    size: xyz(230, 110, 40),
    powerSocket: { type, pins, at: xyz(200, 10, 12), out: xyz(0, 1, 0), up: xyz(0, 0, 1), grade: 'observed' },
  }
  const result = sampleEvaluation({ chassis: sampleCase(), psu, gpu })
  const product = sampleProduct({
    id: 'sample',
    type: 6,
    assembly: { hash: 'published', width: 180, height: 150, depth: 100, areas: [] },
  })
  result.rows.psu = { id: 'sample', name: 'Sample', role: 'psu', brand: 'Test', info: psu, product }
  result.fit.gpuCable = {
    demand: pins === 8 ? 0 : 1,
    need8: pins === 8 ? 1 : 0,
    shared: false,
    supplied: null,
  }
  const pose = { rot: new Quaternion(), center: new Vector3(), datum: new Vector3() }
  const layout = { plan: { gpu: [pose], psu: [pose], board: [{}] }, hidden: new Set<string>() }
  const data = {
    id: 'sample',
    hash,
    dimensions: { width: 180, height: 150 },
    components: [
      { id: port, label: 'CPU / PCIe', kind: 'connector', center: xyz(3, 4, 5), size: xyz(18, 10, 16) },
    ],
  }
  const assets = { psu: { data, anchors: { center: new Vector3() } } }
  return powerLines(result, layout, assets, {}).find((l) => l.family === 'gpu')
}

test('A compact 20+4 cable needs an explicit matching outlet even if it has no 18+10 pair', () => {
  const port = 'socket-b'
  const psu = {
    ...supply(),
    outlets: {
      [port]: {
        grade: 'observed',
        role: 'atx',
        at: xyz(2, 1, 0),
        axis: xyz(0, 0, 1),
        up: xyz(1, 0, 0),
        plug: xy(31, 10),
        depth: 16,
      },
    },
    atxLead: { part: port, source: 'https://example.org/lead', overallLength: 300 },
  }
  const board = {
    ...boardInfo(),
    headers: [
      {
        id: 'P1',
        source: 'https://example.org/header',
        type: 'atx',
        pins: 24,
        at: xyz(90, 0, 0),
        up: xyz(0, 1, 0),
        out: xyz(0, 0, 1),
      },
    ],
  }
  const result = sampleEvaluation({ board, chassis: sampleCase(), psu })
  const pose = { rot: new Quaternion(), center: new Vector3(), datum: new Vector3() }
  const layout = {
    plan: { psu: [pose], board: [{}] },
    hidden: new Set<string>(),
    center: new Vector3(),
    b: {
      ...sampleBoardFrame(),
      valid: true,
      q: new Quaternion(),
      fixtureAt: (a: number[]) => new Vector3(...a),
    },
  }
  const data = {
    dimensions: { width: 165, height: 81 },
    components: [{ id: port, center: xyz(2, 1, 0), size: xyz(31, 10, 16) }],
  }
  const assets = { psu: { data, anchors: { center: new Vector3() } } }
  const atx = () => powerLines(result, layout, assets, {}).filter((l) => l.family === 'atx')
  assert.equal(atx().length, 1)
  assert.equal(required(atx()[0]).psuPort, port)
  assert.equal(required(atx()[0]).termination, PowerPlug.ATX24)
  assert.equal(required(atx()[0]?.plugs).length, 2)
  assert.equal(required(atx()[0]).bendGrade, 'inferred')
  assert.equal(required(atx()[0]).cores, undefined)
  Object.assign(psu.atxLead, { minBendRadius: 25, fromStraight: 20 })
  assert.equal(required(atx()[0]).minBendRadius, 25)
  assert.equal(required(atx()[0]).fromStraight, 20)
  assert.equal(required(atx()[0]).strandDiameter, undefined)
  psu.atxLead.part = 'missing'
  assert.equal(required(atx()[0]).from, undefined)
  psu.atxLead.part = port
  psu.outlets[port].role = 'cpu-pcie'
  assert.equal(required(atx()[0]).from, undefined)
})

test('outlet roles override misleading names and cable references without bypassing revision checks', () => {
  assert.equal(required(route('12v‑2×6', 16, 'GPU16')).termination, 'gpu16')
  assert.equal(required(route('PCI-E 8-pin', 8, 'CPU / PCIe')).termination, 'pcie8')
  for (const role of ['sata', 'atx', 'unknown', 'eps']) {
    assert.equal(route('12V-2x6', 16, role)?.from, undefined)
    assert.equal(route('pcie8', 8, role)?.from, undefined)
  }
  assert.equal(route('pcie8', 8, 'cpu-pcie', 'other')?.from, undefined)
  assert.equal(route('unverified', 16, 'gpu16')?.from, undefined)
  assert.equal(route('eps8', 16, 'gpu16')?.from, undefined)
  assert.equal(route('12V-2x6', 6, 'gpu16')?.from, undefined)
})

test('unknown ends cannot swap outlets and 12+4 leads cannot take a speculative side exit', () => {
  const p = {
    at: xyz(0, 0, 0),
    axis: xyz(1, 0, 0),
    up: xyz(0, 1, 0),
    size: xy(18, 10),
    pitch: 4.2,
    depth: 16,
  }
  const line = {
    radius: 3.7,
    length: 400,
    to: xyz(54, 12, 0),
    toAxis: xyz(-1, 0, 0),
    termination: 'unknown',
    kind: 'wire',
    lengthMode: 'maximum',
    family: 'gpu',
    cores: 8,
    outletBank: 'matched',
    psuPort: 'a',
    plugs: [p, p],
    from: xyz(16, 0, 0),
    fromAxis: p.axis,
  }
  assert.equal(pairedOutlets([line, { ...line, psuPort: 'b' }], 0, 1), undefined)
  for (const termination of ['gpu-twin', 'GPU16', '12VHPWR', '12V-2×6']) {
    const h = { ...line, termination }
    assert.deepEqual(elbowOptions(h, { bounds: null, separateWires: false, obstacles: [] }), [])
    assert.equal(fittedLine(h, corruptFixture<Partial<RouteReport>>({}, { elbow: {} })), h)
  }
})

const { SignalPlug, FanHeaderUse } = await import('../packages/fit/src/specs-signal.ts')
const { displayLeads } = await import('../packages/fit/src/case-equipment.ts')
const { chassisCircuits } = await import('../packages/fit/src/chassis-leads.ts')
const { fanLeadLines } = await import('../packages/fit/src/fan-leads.ts')
const local = {
  b: {
    ...sampleBoardFrame(),
    valid: true,
    q: new Quaternion(),
    fixtureAt: (a: number[]) => new Vector3(...a),
  },
  center: new Vector3(),
  hidden: new Set<string>(),
  plan: {},
}
const signal = (type: string, pins: number, volts?: number) => ({
  type,
  pins,
  volts,
  id: type,
  source: 'https://example.org/header',
  at: xyz(12, 45, 0),
  out: xyz(0, 0, 1),
  up: xyz(0, 1, 0),
})

test('internal header aliases retain their key, voltage class and usage', () => {
  assert.ok(SignalPlug.same('typeE', 'USB Type-E'))
  assert.ok(SignalPlug.same('usb3', 'usb19'))
  assert.ok(SignalPlug.same('USB 2.0', 'usb2'))
  assert.ok(SignalPlug.same('HD Audio', 'audio'))
  assert.ok(!SignalPlug.same('USB-C', 'Type-E'))
  assert.ok(!SignalPlug.same('USB 3.0 19-pin', 'typeE'))
  assert.ok(!SignalPlug.same('AC97', 'HD Audio'))
  assert.ok(!SignalPlug.same('5V ARGB', '12V RGB'))
  assert.ok(!SignalPlug.same('4-pin PWM', '12V RGB'))
  assert.ok(!FanHeaderUse.same('pump', 'case fan'))
  assert.ok(!FanHeaderUse.same('CPU_FAN1', 'CPU_FAN1'))
  assert.deepEqual(boardHeaders(local, { ...boardInfo(), headers: [signal('unlisted', 9)] }, 'unlisted'), [])
  const lead = (type: string) => ({ type, hide: [type] })
  const hidden = displayLeads({ frontIO: [lead('HD Audio'), lead('USB-C'), lead('AC97')] })
  assert.deepEqual([...hidden], ['HD Audio'])
})

test('front-panel wiring rejects wrong pins, wrong voltages and conflicting archived connectors', () => {
  const connect = (lead: string, type: string, pins: number, volts?: number) => {
    const frontIO = [
      { type: lead, source: 'https://example.org/header', at: xyz(1, 2, 3), axis: xyz(0, 0, 1) },
    ]
    const board = { ...boardInfo(), headers: [{ ...signal(type, pins, volts), id: 'JUSB1' }] }
    const result = sampleEvaluation({ chassis: { ...sampleCase(), frontIO }, board })
    const data = { components: [{ id: 'JUSB1', size: xyz(24, 10, 12), center: xyz(0, 0, 0) }] }
    const layout = { ...local, b: { ...local.b, point: local.b.fixtureAt } }
    const assets = { board: { data } }
    return powerLines(result, layout, assets, {})[0]
  }
  assert.equal(required(connect('usb3', 'USB 3.0 19-pin', 19)).termination, 'usb19')
  assert.equal(required(connect('Type E', 'typeE', 20)).termination, 'type-e')
  assert.equal(required(connect('A-RGB', 'ARGB 5 V', 3, 5)).termination, 'argb')
  assert.ok(required(connect('usb3', 'type-e', 20)).unassessed)
  assert.ok(required(connect('typeE', 'type-e', 19)).unassessed)
  assert.ok(required(connect('argb', 'rgb', 4, 12)).unassessed)
  assert.ok(required(connect('argb', 'argb', 4, 12)).unassessed)
  assert.ok(required(connect('audio', 'USB 2.0', 9)).unassessed)
})

test('a four-pin RGB header cannot stand in for a PWM fan header', () => {
  const assign = (type: string, usage: string, volts: number) => {
    const lead = { at: xyz(0, 0, 0), axis: xyz(0, 0, 1), pins: 4, wireLength: 500, amps: 0.35 }
    const fans = [{ id: 'a', label: 'A', installed: ['rotor'], lead }]
    const chassis = { mounts: { fans } }
    const board = { headers: [{ ...signal(type, 4, volts), usage }] }
    const header = {
      id: type,
      pins: 4,
      usage,
      volts,
      amps: 1,
      seat: new Vector3(70, 20, 0),
      axis: new Vector3(0, 0, 1),
      up: new Vector3(0, 1, 0),
    }
    const result = { ...sampleEvaluation(), v: { chassis, board } }
    return fanLeadLines(result, local, {}, {}, [header])[0]
  }
  assert.equal(required(assign('4-pin PWM', 'Case fan', 12)).header, '4-pin PWM')
  assert.equal(required(assign('12V RGB', 'chassis', 12)).header, undefined)
  assert.equal(required(assign('PWM', 'pump', 12)).header, undefined)
  assert.equal(required(assign('PWM', 'chassis', 5)).header, undefined)
})

test('a matrix controller must declare a matching interface even when cable coordinates exist', () => {
  const displayLines = (data: string, power: string) => {
    const end = { at: xyz(10, 10, 10), axis: xyz(0, 1, 0) }
    const pixelDisplay = { data, power, leads: { data: end, power: end } }
    return chassisCircuits({ v: { chassis: { pixelDisplay } } }, local, {}, {}, [], [], {})
  }
  const lines = displayLines('USB 2.0', 'S-ATA')
  assert.deepEqual(
    lines.map((line) => line.family),
    ['usb2', 'sata'],
  )
  assert.ok(lines.every((line) => line.unassessed))
  assert.deepEqual(displayLines('USB 20', 'eSATA'), [])
})
