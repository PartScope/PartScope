import { required } from './assertions.ts'
import { hardware } from './fit-fixtures.ts'
import { rotorList } from '../packages/fit/src/cooling-fans.ts'
import { installedModel, viewer } from './installed-model.ts'
import type { AssemblyAsset, AssemblyAssets, BuildConfig, Triple, RotorChoice } from '@partscope/fit/types'
// Run with node --test tests/fan-leads.ts. Reads published packages only.
// The same fit inventory, placement frames, powerLines and full collision
// space are used as in the builder. No service, browser or private files.
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'
import assert from 'node:assert/strict'
import { routingPanel, type PanelResult } from './routing-panel.ts'
import { Vector3 } from 'three'
import { inventory } from '../packages/fit/src/inventory.ts'
import { evaluate } from '../packages/fit/src/selection.ts'
import { plan, powerDatum, boardFrame } from '../packages/fit/src/placement.ts'
import { boardHeaders, powerLines, routingSpace, waterLines } from '../packages/fit/src/routing.ts'
import { fanLeadLines, coolerCableZones } from '../packages/fit/src/fan-leads.ts'
import { solveFlexible } from '../packages/fit/src/flex.ts'

const views = new Map<string, AssemblyAsset>()
const models = [
  'board/rog-crosshair-x670e-gene/1.0.1',
  'board/mpg-z890i-edge-ti-wifi/1.0.2',
  'cpu/cpu/2.0.0',
  'cpu/core-ultra-5-225f/1.0.0',
  'ram/kvr56u46bs8-16/1.0.1',
  'ssd/s990-2tb-bare/1.0.1',
  'gpu/geforce-rtx-5070-fe/1.0.0',
  'gpu/waterforce/1.0.0',
  'psu/fsp-hydro-ti-pro-1000w/1.0.0',
  'chassis/masterframe-400-mesh-gold/1.0.2',
  'cooler/v8-ace-3dhp/1.0.2',
  'cooler/g360-atmos-ii-pro-gold/1.0.2',
  'fan/masterfan-a120-gold/1.0.1',
  'fan/sl-inf/1.0.0',
  'fan/nf-a12x25-g2-pwm/1.0.0',
]
const idx = inventory(models.map((name) => installedModel(name, views)))
const hosts = {
  board: 'rog-crosshair-x670e-gene',
  cpu: 'cpu',
  memory: 'kvr56u46bs8-16',
  drive: 's990-2tb-bare',
  gpu: 'waterforce',
  cooler: 'v8-ace-3dhp',
  psu: 'fsp-hydro-ti-pro-1000w',
  chassis: 'masterframe-400-mesh-gold',
  omitCard: false,
  psuMount: '3a',
  hideWires: true,
  coolerTurn: 0,
}
const packedRotors: [RotorChoice['owner'], string, string, string, number][] = [
  ['cooler', 'front', 'v8-ace-3dhp', 'masterfan-a120-gold', 1],
  ['cooler', 'rear', 'v8-ace-3dhp', 'masterfan-a120-gold', 1],
]
const original = { ...hosts, rotors: rotorList(packedRotors, hosts) }
const stock = { ...hosts, rotors: [] }
const g360 = required(hardware(idx, 'g360-atmos-ii-pro-gold', 'cooler').product?.rig?.example)
const swap = (slot: string, reverse = false, quarter = 0, id = 'masterfan-a120-gold'): RotorChoice => ({
  id,
  host: stock.cooler,
  owner: 'cooler',
  slot,
  bare: true,
  reverse,
  quarter,
})
const sl3 = ['a', 'b', 'c'].map((c) => ({ id: 'sl-inf', slot: 'bottom-120-' + c }))
const triple = { ...g360, fans: sl3 }
// These tests model a bench without the stock exhaust so that changes in
// bundled motors do not change the independent header-allocation cases.
// Keep the fully populated reference in its own integration test below.
function withoutExhaust(config: BuildConfig) {
  const result = evaluate(idx, config)
  const h = result.v.chassis
  if (h?.mounts?.fans)
    result.v.chassis = {
      ...h,
      mounts: {
        ...h.mounts,
        fans: h.mounts.fans.map((seat) => (seat.id === 'rear-140-a' ? { ...seat, installed: [] } : seat)),
      },
    }
  return result
}
function scene(config: BuildConfig, factory = false) {
  const result = factory ? evaluate(idx, config) : withoutExhaust(config),
    assets: AssemblyAssets = {}
  for (const [key, row] of Object.entries(result.rows)) if (row.product) assets[key] = views.get(row.id) || {}
  assets.psu = {
    ...assets.psu,
    anchors: { center: new Vector3(...required(powerDatum(result.v.psu, required(assets.psu).data))) },
  }
  for (const u of result.fit.rotors || []) if (u.row) assets[u.assetKey] = views.get(u.row.id) || {}
  const layout = plan(result, assets, config)
  const headers = boardHeaders(layout, result.v.board, 'pwm')
  const pwm = (ports = headers) => fanLeadLines(result, layout, assets, config, ports)
  function report() {
    const lines = [
      ...waterLines(result, layout, config),
      ...waterLines(result, layout, config, 'gpu'),
      ...powerLines(result, layout, assets, config),
    ]
    return solveFlexible(lines, routingSpace(result, layout, assets))
      .map((x) => x.report)
      .filter((x) => x.family === 'pwm')
  }
  return { result, layout, assets, headers, pwm, report }
}
function near(a: Triple | undefined, b: Triple | undefined) {
  assert.ok(a && b)
  assert.ok(
    new Vector3(...a).distanceTo(new Vector3(...b)) < 1e-4,
    JSON.stringify({ actual: a, expected: b }),
  )
}
test('stock exhaust competes for a real PWM header, including with a full bank', () => {
  const assembled = scene(original, true).pwm()
  assert.deepEqual(
    assembled.map((q) => [q.slot, q.header]),
    [
      ['cooler/front', 'CPU_FAN'],
      ['cooler/rear', 'CPU_OPT'],
      ['rear-140-a', 'CHA_FANP'],
    ],
  )
  const crowded = scene(triple, true).pwm()
  const stock = crowded.filter((q) => q.slot === 'rear-140-a')
  assert.equal(stock.length, 1)
  assert.ok(stock[0])
  assert.equal(stock[0].header, undefined)
  assert.ok(stock[0].unassessed || stock[0].unavailable)
})
test('GENE and WATERFORCE · bare A120 pair, actual poses and four-position mating planes', () => {
  const { result, layout, pwm, report } = scene(original)
  assert.ok(result.fit.case?.gpuLoop != null)
  assert.equal(result.fit.case.gpuLoop.id, 'top-360')
  assert.deepEqual(result.fit.dimm, ['DIMM_A'])
  assert.ok(layout.swaps != null)
  assert.equal(layout.swaps.length, 2)
  const lines = pwm()
  assert.deepEqual(
    lines.map((h) => [h.slot, h.header, h.amps, h.headerAmps, h.sharedControl]),
    [
      ['cooler/front', 'CPU_FAN', 0.17, 1, 'A'],
      ['cooler/rear', 'CPU_OPT', 0.17, 1, 'A'],
    ],
  )
  assert.ok(lines[0] && lines[1])
  near(lines[0].from, [-33.01, 45.88, -30.976])
  near(lines[1].from, [-133.91, 45.88, -30.976])
  near(lines[0].to, [-48.07, 109.57, -59.1])
  near(lines[1].to, [4.425, 110.22, -59.1])
  for (const h of lines) {
    near(h.fromAxis, [0, 0, -1])
    near(h.toAxis, [0, 0, 1])
    assert.ok(h.plugs?.[0])
    near(h.plugs[0].up, [0, 1, 0])
    assert.deepEqual(h.plugs[0].size, [10.8, 5.822])
    assert.equal(h.plugs[0].depth, 12.7)
    assert.equal(h.budget, null)
    assert.equal(h.startingCurrent, null)
  }
  const [front, rear] = report()
  assert.ok(front != null)
  assert.ok(front.ok)
  assert.equal(front.lengthLimit, null)
  assert.equal(front.slack, null)
  assert.ok(rear != null)
  assert.equal(rear.header, 'CPU_OPT')
  assert.equal(rear.amps, 0.17)
  if (!rear.ok) {
    assert.ok(rear?.reason != null)
    assert.match(rear.reason, /VRM|间距/)
    assert.equal(rear.trialTurn, 90)
  }
  assert.equal(front.trialTurn, undefined)
  assert.ok(packedRotors[1] != null)
  assert.equal(packedRotors[1][4], 1)
  assert.equal(original.rotors[1]?.bare, true)
})

test('90° rotation of only the rear fan clears screws removed during the swap', () => {
  const { result, layout, pwm, report } = scene({ ...stock, rotors: [swap('front'), swap('rear', false, 1)] })
  const rear = required(pwm()[1])
  near(rear.from, [-133.91, 82.88, 52.024])
  near(rear.fromAxis, [0, 1, 0])
  const z = coolerCableZones(result, layout).find((z) => z.id === 'rear-carrier')
  assert.ok(z)
  near(z.min, [-107.012, -38.066, -30.659])
  assert.ok(result.fit.case?.coolerZones != null)
  assert.equal(required(result.fit.case.coolerZones.find((b) => b.id === z.id)).min[0], -133)
  const rows = report()
  assert.equal(rows.length, 2)
  assert.ok(
    rows.every(
      (r) =>
        r.ok &&
        r.available === null &&
        r.bendDegPer10 != null &&
        r.maxBendDegPer10 != null &&
        r.bendDegPer10 <= r.maxBendDegPer10 + 0.001,
    ),
  )
  assert.ok(rows[1] != null)
  assert.ok(required(rows[1].length) > 170)
})

test('stock V8 · both tower rotations preserve current identity, length and physical exits', () => {
  for (const coolerTurn of [0, 2]) {
    const { layout, pwm, report } = scene({ ...stock, coolerTurn })
    assert.ok(!layout.plan.fan?.length)
    const lines = pwm()
    assert.deepEqual(
      lines.map((h) => [h.amps, h.ratedAmps, h.budget, h.ampBasis]),
      [
        [0.4, 0.2, 305, 'label'],
        [0.2, 0.13, 305, 'label'],
      ],
    )
    const left = required(lines[coolerTurn ? 1 : 0]),
      right = required(lines[coolerTurn ? 0 : 1])
    near(left.exit, [-35.24, 52.31, -32.986])
    near(right.exit, [-107.88, -6.55, -32.986])
    near(left.from, [-35.24, 52.31, -33.80251])
    const rows = report()
    assert.equal(rows.length, 2)
    for (const row of rows) {
      assert.ok(row.ok, row.reason)
      assert.ok(row.length != null)
      assert.ok(row.length <= 305 && row.slack != null && row.slack >= 0)
      assert.ok(row.separation != null)
      assert.ok(row.separation >= 0.59)
      assert.equal(row.available, 305)
    }
  }
})

test('independent swaps, off, rejected guard, original lead fallback and extension', () => {
  const pair = (rotors: RotorChoice[]) => scene({ ...stock, rotors }).pwm()
  assert.deepEqual(
    pair([swap('front')]).map((h) => h.amps),
    [0.17, 0.2],
  )
  assert.deepEqual(
    pair([swap('rear', true)]).map((h) => h.amps),
    [0.4, 0.17],
  )
  const rev = pair([swap('front', true), swap('rear', true)])
  assert.ok(rev.every((r) => r.trialTurn === undefined))
  assert.ok(rev[0] && rev[1])
  near(rev[0].from, [-9.21, -0.12, -30.976])
  near(rev[1].from, [-110.11, -0.12, -30.976])
  const off = (slot: string) => swap(slot, false, 0, 'off')
  assert.deepEqual(
    pair([off('front')]).map((h) => [h.slot, h.header]),
    [['cooler/rear', 'CPU_FAN']],
  )
  assert.deepEqual(pair([off('front'), off('rear')]), [])
  assert.deepEqual(
    pair([{ ...swap('rear'), bare: false }]).map((h) => h.amps),
    [0.4, 0.2],
  )
  const [nf] = pair([swap('front', false, 0, 'nf-a12x25-g2-pwm')])
  assert.ok(nf)
  assert.deepEqual([nf.nativeLength, nf.budget, nf.amps], [200, 500, 0.15])
})

test('Z890I · independent pump and shared G360 and SL-INF banks, single 5 V budget', () => {
  const { pwm, report } = scene(triple)
  const lines = pwm()
  assert.deepEqual(
    lines.map((h) => [h.header, h.amps, h.headerAmps, h.budget]),
    [
      ['CPU_FAN1', 0.51, 2, null],
      ['PUMP_SYS1', 0.32, 3, null],
      ['SYS_FAN1', 0.54, 1, null],
    ],
  )
  assert.ok(lines[0] && lines[2])
  assert.deepEqual(
    lines[2].slots,
    sl3.map((f) => f.slot),
  )
  assert.equal(lines[2].ledAmps, 1.8)
  const bank = required(lines[0].fanTurns)
  assert.equal(bank.length, 3)
  near(required(bank[0]).source, [-144.8, 144.77, 87.5])
  assert.ok(bank.every((fan) => fan.quarter === 2))
  near(lines[0].from, [-95.2, 144.77, -32.5])
  // Public 1.0.0 recipe. Its contact pads are centred on the rail.
  near(lines[2].from, [-180, -149.57, 27.5])
  near(lines[2].to, [-146.09, -36.6, -43.353])
  const rows = report()
  assert.equal(rows.length, 3)
  assert.ok(rows[0] != null)
  assert.ok(rows[0].ok && rows[2]?.ok)
  assert.ok(rows[1] != null)
  assert.equal(rows[1].datumGrade, 'inferred')
  const rotated = scene({ ...triple, pumpTurn: 3 })
  near(required(rotated.pwm()[0]).from, lines[0].from)
  near(required(rotated.pwm()[1]).from, [-117.73, 89.54, -41.31461])
  assert.ok(rotated.report().every((r) => r.ok))
})

test('only adjoining rails share a cable, incompatible sockets stay unused', () => {
  const split = scene({ ...triple, fans: [required(sl3[2]), required(sl3[0])] }).pwm()
  assert.equal(split.length, 4)
  assert.equal(split.filter((h) => h.header === 'SYS_FAN1').length, 1)
  assert.ok(required(split.at(-1)).unassessed)
  const { pwm, headers, layout } = scene(stock)
  const low = headers.filter((h) => h.usage === 'cpu').map((h) => ({ ...h, amps: 0.1 }))
  const rejected = pwm(low)
  assert.ok(rejected.every((h) => !h.header && /额定电流/.test(required(h.unavailable))))
  assert.ok(pwm(headers.filter((h) => h.usage === 'pump')).every((h) => h.unassessed))
  layout.hidden.add('CPU_OPT')
  assert.deepEqual(
    pwm().map((h) => h.header),
    ['CPU_FAN', 'CHA_FANP'],
  )
})

test('unknown lead faces, full-speed fallback and dedicated pump rules', () => {
  const { pwm, headers, layout } = scene({
    ...stock,
    fan: 'masterfan-a120-gold',
    fanSlot: 'bottom-120-b',
    bareFan: true,
  })
  assert.ok(layout.plan.fan != null)
  const c = layout.plan.fan[0]
  const withoutCha = headers.filter((h) => h.usage !== 'chassis')
  assert.equal(required(pwm().at(-1)).header, 'CHA_FANP')
  const fallback = required(pwm(withoutCha).at(-1))
  assert.match(required(fallback.header), /^FS_FAN/)
  assert.match(required(fallback.note), /默认全速/)
  assert.ok(c?.info)
  c.info = { ...c.info, exitAxis: [0, 0, 0] }
  assert.ok(required(pwm().at(-1)).unassessed)
})

test('rigid world transforms and switching to an unmounted replacement never invent a second rotor', () => {
  const { result, layout, assets, headers } = scene(stock)
  const config = { ...stock, rotors: [swap('front')] }
  const pending = withoutExhaust(config)
  const ready = plan(pending, assets, config)
  assert.ok(ready.swaps != null)
  assert.equal(ready.swaps.length, 0)
  const unresolved = fanLeadLines(pending, ready, assets, config, headers)
  assert.deepEqual(
    unresolved.map((l) => l.budget),
    [305, 305],
  )
  const back = headers
    .filter((p) => p.usage === 'cpu')
    .map((p) => ({
      ...p,
      axis: new Vector3(0, 0, -1),
      up: new Vector3(1, 0, 0),
      seat: new Vector3(4, 5, -3),
    }))
  const [head] = fanLeadLines(result, layout, assets, config, back)
  assert.ok(head)
  near(head.to, [3.64, 5, -15.7])
  near(head.toAxis, [0, 0, -1])
})

test('routing panel keeps the electrical report on pending and failed rows and clears stale devices', async (t) => {
  const { default: Routing, routesFor } = await routingPanel(t)
  const current = scene(original)
  const report = { config: original, wires: current.report() }
  const render = (config: BuildConfig, report: PanelResult) =>
    renderToStaticMarkup(React.createElement(Routing, { result: current.result, config, report }))
  const html = render(original, report)
  assert.equal((html.match(/data-fan-lead=/g) || []).length, 2)
  for (const text of ['MasterFan A120 GOLD', 'CPU_FAN', 'CPU_OPT', '共用 A 组', '0.17 A / 1 A', '线长待核'])
    assert.ok(html.includes(text), text)
  assert.ok(report.wires[1] != null)
  if (report.wires[1].trialTurn === 90) {
    assert.ok(html.includes('后置风扇的线位调到 90°'))
    assert.ok(html.includes('查看散热器和换扇选项'))
  }
  assert.deepEqual(routesFor(report, stock), [])
  assert.ok(!render(stock, report).includes('A120 GOLD'))
  assert.ok(!render(stock, report).includes('换扇选项'))
  assert.ok(!render(original, { ...report, waiting: ['cooler'] }).includes('data-fan-lead'))
  const different = scene(triple)
  const next = renderToStaticMarkup(
    React.createElement(Routing, {
      result: different.result,
      config: triple,
      report: { config: triple, wires: different.report() },
    }),
  )
  for (const text of ['0.54 A / 1 A', '0.51 A / 2 A', '1.8 A', '5 V 灯效另计', 'SYS_FAN1'])
    assert.ok(next.includes(text), text)
  assert.ok(!next.includes('共用 A 组'))
})

test('current-aware matching leaves the only high-current socket for the larger motor', () => {
  const { result, layout, pwm, headers } = scene(stock)
  const [fan, opt] = headers.filter((h) => h.usage === 'cpu' || h.usage === 'cpu-opt')
  // The second motor fits CPU_FAN only. The first can move to CPU_OPT.
  const lead = hardware(idx, 'v8-ace-3dhp', 'cooler').info.fanLeads
  assert.ok(fan && opt && result.v.cooler && lead?.[0] && lead[1])
  const modified = { ...result, v: { ...result.v } }
  modified.v.cooler = { ...result.v.cooler, fanLeads: [lead[0], { ...lead[1], startingCurrent: 0.8 }] }
  const matched = fanLeadLines(modified, layout, {}, stock, [fan, { ...opt, amps: 0.5 }])
  assert.deepEqual(
    matched.map((l) => [l.header, l.amps]),
    [
      ['CPU_OPT', 0.4],
      ['CPU_FAN', 0.8],
    ],
  )
  assert.deepEqual(
    pwm([fan, opt]).map((l) => l.header),
    ['CPU_FAN', 'CPU_OPT'],
  )
})
test('a missing fan splits a radiator chain and the optional VRM fan has its own length', () => {
  assert.ok(g360 != null)
  const off: RotorChoice = { owner: 'cooler', slot: 'rad-2', host: required(g360.cooler), id: 'off' }
  const { pwm, layout } = scene({ ...triple, rotors: [off] })
  assert.ok(layout.swaps != null)
  assert.ok(layout.swaps.some((r) => r.off && r.site?.id === 'rad-2'))
  assert.deepEqual(
    pwm()
      .filter((l) => l.usage === 'cpu')
      .map((l) => [l.slot, l.amps]),
    [
      ['cooler/rad-1', 0.17],
      ['cooler/rad-3', 0.17],
    ],
  )
  const vrm = scene({ ...triple, insert: 'vrm' })
    .pwm()
    .find((l) => l.slot === 'cooler/vrm')
  assert.ok(vrm)
  assert.equal(vrm.budget, 1000)
  assert.equal(vrm.amps, null)
  assert.ok(vrm.unassessed)
})
test('legacy vertical header guides follow the older board frame and exclude supply-only jacks', () => {
  const cfg = { ...stock, fan: 'masterfan-a120-gold', fanSlot: 'bottom-120-b', bareFan: true }
  const { result, layout } = scene(cfg)
  assert.ok(layout.plan.fan != null)
  const row = required(layout.plan.fan[0])
  const q = { ...layout, plan: { fan: [row] }, swaps: [] }
  const unregistered = { ...result, v: { ...result.v, board: {} } }
  for (const [file, hash, count] of [
    ['romed4id-2t/1.0.0', 'v-cae3243b3ecd4b', 3],
    ['x14sra-t-e5b73e31f72c41/1.0.1', 'v-40fb58e48fc84c', 5],
  ] as const) {
    const board = viewer('board/' + file)
    assert.ok(board.data?.dimensions)
    assert.equal(board.data.hash, hash)
    q.b = boardFrame(board, {
      w: required(board.data.dimensions.width),
      h: required(board.data.dimensions.height),
    })
    q.hidden = new Set()
    for (let i = 0; i < count; i++) {
      const [wire] = fanLeadLines(unregistered, q, { board }, cfg, [])
      assert.ok(wire?.header && wire.note)
      assert.match(wire.header, /^(fan[1-4]b?|bottom-4p)$/)
      assert.equal(wire.headerAmps, null)
      assert.match(wire.note, /电流待核/)
      q.hidden.add(wire.header)
    }
    assert.ok(required(fanLeadLines(unregistered, q, { board }, cfg, [])[0]).unassessed)
  }
})
