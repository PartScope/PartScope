import { asset, row } from './fixtures/hardware.ts'
import type {
  BuildConfig,
  AssemblyAsset,
  HardwareProduct,
  AtlasScene,
  Evaluation,
} from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readInstalled } from '@partscope/store'
import { testDrives } from './fixtures/drives.ts'
import products from '../src/platform/data.ts'
import { inventory, names, exampleFor } from '@partscope/fit/inventory'
import { evaluate, sanitize, encode, decode, replace } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { caseGauges, dimensionLines } from '@partscope/renderer/assembly/gauge'
import { chassisMarkers, chassisMarkerVisible } from '@partscope/renderer/boards/chassis-markers'

const read = (p: string): AssemblyAsset & { scene: AtlasScene } =>
  JSON.parse(readInstalled(p).toString('utf8'))
const { t1, edge, rom, prime } = names
const source = process.env.PS_CASE_TRIAL
const seq: number | string | undefined =
  source && (await fetch(source + '/api/live/' + t1).then((r) => r.json())).seq
const p: HardwareProduct | undefined = source
  ? await fetch(source + '/api/crew/' + t1 + '/trial?seq=' + seq).then((r) => r.json())
  : products.find((x) => x.id === t1)
assert.ok(p?.chassis, 'Missing released chassis or trial')
const ix = inventory([...testDrives, ...products.filter((q) => q.id !== t1), p])
const cfg = required(exampleFor(ix, t1)),
  run = (patch: BuildConfig) => evaluate(ix, { ...cfg, ...patch })
const get = (id: string) => {
  const p = required(ix.lookup.get(id)?.product)
  return { p, ...read(required(p.viewerUrl)) }
}
const board = get(edge)
assert.ok(p.chassis.mounts && p.chassis.groups && p.chassis.center)
const h = { ...p.chassis, mounts: p.chassis.mounts, groups: p.chassis.groups, center: p.chassis.center }
const has = (r: Evaluation, text: string) => r.issues.some((x) => x.label.includes(text))
test('Reference has a native two-slot datum, correct limits and detachable groups', () => {
  assert.equal(h.layout, 'direct')
  assert.equal(h.revision, 'V2.1')
  assert.deepEqual(h.size, [335, 220, 135])
  assert.deepEqual([h.maxGpu, h.gpuH, h.gpuD, h.maxAir, h.mounts.gpu.slots], [325, 112, 40.5, 115, 2])
  assert.deepEqual(h.sideRad, [240, 280])
  assert.equal(h.mounts.board.holes.length, 4)
  assert.deepEqual(
    h.mounts.fans.map((f) => required(f.pitch)).sort((x, y) => x - y),
    [50, 50, 105, 105, 124.5, 124.5],
  )
  const { data, scene } = source ? p : get(t1)
  assert.ok(data && scene?.views.frame)
  const parts = new Map(data.components.map((c) => [c.id, c]))
  const splitLocks = !source || parts.has('gpu-retainer-lock-2')
  assert.equal(parts.size, splitLocks ? 42 : 41)
  if (splitLocks)
    for (const k of ['gpu-retainer', 'gpu-retainer-locks', 'gpu-retainer-lock-2']) assert.ok(parts.has(k), k)
  for (const ids of Object.values(h.groups)) if (ids) for (const key of ids) assert.ok(parts.has(key), key)
  assert.deepEqual(scene.views.frame.hidden, h.groups.frame)
  for (const m of h.groups.open) assert.ok(h.groups.frame.includes(m))
  const marks = chassisMarkers(parts, h)
  const visible = (mode: string, direction: { x: number; y: number; z: number }) =>
    marks
      .filter((m) => chassisMarkerVisible(m, direction, mode, scene.views[mode]?.hidden))
      .map((q) => q.part)
  assert.deepEqual(visible('back', { x: 0, y: -0.1, z: -1 }), [h.mounts.board.owner])
  const rear = visible('rear', { x: -1, y: 0.08, z: 0.09 })
  assert.ok(rear.includes(required(h.mounts.gpu.owner)) && rear.some((k) => h.groups.power.includes(k)))
  assert.ok(!h.groups.top.concat(h.groups.open).some((k) => rear.includes(k)))
  const frame = visible('frame', { x: -0.36, y: 0.33, z: 1 })
  assert.ok(!frame.some((k) => h.groups.frame.includes(k)))
})
test('Walkthrough uses registered board, open GPU limits and local uncertainty', () => {
  const r = run({}),
    c = r.fit.case
  assert.deepEqual([...r.unplaced], [])
  assert.equal(r.counts.bad, 0)
  assert.ok(c != null)
  assert.equal(c.error, 0)
  assert.equal(c.airLimit, 115)
  assert.equal(r.fit.airMargin, 78)
  assert.equal(r.fit.gpuMargin, 83)
  assert.equal(c.trayGap, -0.1)
  assert.equal(c.boardPsuGap, 15)
  assert.ok(c.boardPsuSpan != null)
  assert.equal(required(required(c.boardPsuSpan[1])[0]) - required(required(c.boardPsuSpan[0])[0]), 15)
  assert.ok(c.psuGap != null)
  assert.ok(c.psuGap > 9 && c.psuGap < 15)
  assert.ok(c.nearestPart != null)
  assert.ok(r.v.board?.extension?.members != null)
  assert.ok(r.v.board.extension.members.includes(c.nearestPart))
  assert.equal(c.cableGap, 52.75)
  assert.ok(has(r, '背面净空临界') && has(r, '原厂列为支持') && has(r, '主板与电源间距'))
  if (!source) {
    assert.ok(c?.traySurface != null)
    assert.equal(c.traySurface.part, 'M2_3')
    assert.ok(c.traySurface.gap > 0 && c.traySurface.gap < 0.2)
    const stale = structuredClone(p)
    required(stale.trayChecks?.[edge]).source += '-old'
    assert.ok(cfg != null)
    const changed = evaluate(inventory([...products.filter((q) => q.id !== t1), stale]), cfg)
    assert.ok(changed.fit.case != null)
    assert.equal(changed.fit.case.traySurface, undefined)
  }
  assert.ok(cfg != null)
  const { plan: m, hidden, dims } = plan(r, { board }, cfg)
  assert.ok(r.v.board.extension.members.every((k) => !hidden.has(k)))
  assert.ok(m.chassis != null)
  assert.equal(required(m.chassis?.[0]?.center).length(), 0)
  assert.ok(m.board != null)
  assert.deepEqual(required(m.board?.[0]?.scale).toArray(), [1, 1, 1])
  assert.ok(dims != null)
  assert.deepEqual(
    dims.map((a) => a.id).sort(),
    (['cooler', 'cpu', 'gpu', 'psu'] as const).filter((k) => !r.rows[k]?.product),
  )
  assert.ok(r.rows.psu != null)
  if (r.rows.psu.product) {
    const { plan: installed } = plan(r, { board, psu: asset() }, cfg)
    assert.ok(c?.psu != null)
    assert.ok(installed.psu != null)
    assert.deepEqual(required(installed.psu?.[0]?.center).toArray(), c.psu.center)
    assert.ok(dims != null)
    assert.ok(!dims.some((d) => d.id === 'psu'))
  }
  for (const item of dims.filter((a) => ['cooler', 'gpu'].includes(a.id))) {
    assert.ok(c != null)
    assert.ok(item.id === 'cooler' || item.id === 'gpu')
    const b = required(c[item.id])
    assert.ok(item.center != null)
    item.center
      .toArray()
      .forEach((v, i) => assert.ok(Math.abs(v - (required(b.min[i]) + required(b.max[i])) / 2) < 0.01))
  }
})
test('Changing daughtercard or disk updates the same installation plan', () => {
  const on = run({ omitCard: false })
  assert.ok(!has(on, '竖卡与电源') && !on.unplaced.has('psu'))
  assert.ok(on.fit.case != null)
  assert.equal(on.fit.case.boardPsuGap, 15)
  assert.equal(plan(on, { board }, { ...cfg, omitCard: false }).hidden.has('XPANDER'), false)
  assert.ok(run({ omitCard: true, driveSlot: 'M2_4' }).unplaced.has('drive'))
  assert.ok(has(run({ omitCard: true, drive: 'mock-sata' }), '竖卡已取下'))
  assert.equal(required(run({ omitCard: false, driveSlot: 'M2_4' }).fit.drive).slot.name, 'M2_4')
})
test('Cooler clearance follows rigid fan projection and pitch with or without soft pads', () => {
  const a = run({ fanCount: 2 }),
    b = run({ fanCount: 2, bareFan: true })
  assert.ok(a.fit.case != null)
  assert.equal(a.fit.case.fans.length, 2)
  assert.equal(a.fit.case.airLimit, 86.64)
  assert.ok(b.fit.case != null)
  assert.equal(b.fit.case.airLimit, a.fit.case.airLimit)
  const once = run({ cooler: 'd9lb' })
  assert.ok(!once.unplaced.has('cooler'))
  assert.equal(once.fit.airMargin, 5)
  assert.ok(run({ cooler: 'd9lb', fanCount: 2 }).unplaced.has('cooler'))
  assert.ok(run({ cooler: 'd9lb', fanSlot: 'side-120-a' }).unplaced.has('cooler'))
  assert.equal(
    required(required(run({ fan: 'sw4-pro', fanSlot: '', fanCount: 2 }).fit.case).fans[0]).size,
    140,
  )
  const rear = run({ fan: 'a6x25', fanSlot: '', fanCount: 2 })
  assert.ok(rear.fit.case != null)
  assert.deepEqual(
    rear.fit.case.fans.map((s) => +(s.center[0] - h.center[0]).toFixed(3)),
    [-155, -155],
  )
  assert.equal(rear.fit.case.airLimit, 115)
  const test = inventory([...products.filter((q) => q.id !== t1), p])
  row(test, 'fan', 'fan').info.pitch = 106
  assert.ok(cfg != null)
  assert.ok(evaluate(test, cfg).unplaced.has('fan'))
  assert.ok(run({ fanSlot: 'rear-60-b' }).unplaced.has('fan'))
})
test('Reject unsafe combinations without resizing or removing the housing', () => {
  const tooWide = run({ board: 'edition-20' })
  assert.ok(tooWide.unplaced.has('board') && !tooWide.unplaced.has('chassis'))
  for (const k of ['cooler', 'drive', 'gpu', 'memory', 'cpu']) assert.ok(tooWide.unplaced.has(k))
  const deep = run({ board: rom, cpu: '7302p', memory: 'rd4', cooler: 'u9sp3' })
  assert.ok(has(deep, '电源与主板重叠') && !deep.unplaced.has('board'))
  assert.ok(run({ psu: prime }).unplaced.has('psu'))
  assert.ok(has(run({ gpu: 'pro6000' }), '显卡高度超限'))
  assert.ok(has(run({ gpu: 'waterforce' }), '无法安装 360 冷排'))
  assert.ok(has(run({ gpu: 'noctua4080' }), '显卡厚度超限'))
})
test('Dimensions and mounting centres project into the live viewport', () => {
  const g = caseGauges(run({}))
  assert.deepEqual(Object.keys(g), ['chassis', 'board', 'gpu', 'psu', 'cooler', 'fan'])
  for (const q of Object.values(g)) {
    const projected = dimensionLines(
      q,
      (x: number, y: number, z: number) => [390 + 1.4 * x + 0.5 * z, 345 - y + 0.47 * z],
      780,
      640,
    )
    assert.ok(projected != null)
    assert.ok(projected.labels.some(Boolean))
    assert.ok(!JSON.stringify(projected).includes('NaN'))
    if (q === g.psu) {
      const label = required(projected.labels[0])
      assert.match(label.text, /板边距 15 mm/)
      assert.equal(required(label.d.match(/M/g)).length, 4)
    }
    if (q === g.board) assert.equal(required(projected.holes.match(/M/g)).length, 4)
  }
})
test('Build links are portable, installation choices do not leak into other presets', () => {
  const value = { ...cfg, fanCount: 2, bareFan: true }
  assert.deepEqual(decode(encode(value).slice('#build/list/'.length)), value)
  assert.equal(replace(value, 'board', rom).omitCard, undefined)
  assert.equal(replace(value, 'fan', 't30').bareFan, undefined)
  assert.equal(replace(value, 'chassis', 'nr200').fanCount, undefined)
  assert.equal(replace(value, 'chassis', 'nr200').fanSlot, undefined)
  assert.equal(sanitize({ ...value, fanSlot: 'javascript:1' }).fanSlot, undefined)
  assert.deepEqual(sanitize({ chassis: t1, trayChecks: {} }), { chassis: t1 })
})
test('External dimensions of a radiator include tanks. Socket and cable contacts remain separate', () => {
  const low = { sideTest: 'xr5-240', fanCount: 2 }
  const slim = required(run(low).fit.case).stack
  assert.ok(slim != null)
  assert.equal(slim.depth, 55)
  assert.equal(slim.limit, 56.64)
  assert.equal(slim.hits.length, 0)
  assert.equal(slim.box.max[0] - slim.box.min[0], 280)
  assert.ok(slim.surveyed)
  const high = { ...low, sideTest: 'xr5-280', fan: 'sw4-pro', fanSlot: '' }
  const r = run(high),
    wide = required(r.fit.case).stack
  assert.ok(wide != null)
  assert.equal(wide.depth, 55)
  assert.equal(wide.box.max[0] - wide.box.min[0], 310)
  assert.deepEqual(wide.hits.map((x) => x.id).sort(), ['ac-inlet', 'switch-lead'])
  assert.ok(required(wide.hits.find((q) => q.id === 'switch-lead')).flexible)
  for (const { clip } of wide.hits) {
    assert.ok(clip?.point != null)
    assert.ok(clip.point.every((n, i) => n >= required(clip.min[i]) && n <= required(clip.max[i])))
  }
  const rear = required(run({ ...high, fan: 'a6x25' }).fit.case).stack
  assert.ok(rear != null)
  assert.equal(rear.hits.length, 4)
  // The 25 mm fans are centred 155 mm aft of the origin. The tank starts at -146.5 mm.
  const rearFans = rear.hits.slice(2)
  for (const { clip } of rearFans) {
    assert.ok(clip)
    assert.equal(clip.min[0] - h.center[0], -146.5)
    assert.equal(clip.max[0] - h.center[0], -155 + 25 / 2)
    assert.equal(clip.max[0] - clip.min[0], 4)
  }
  assert.ok(caseGauges(r).radiator)
  assert.ok(required(required(run({ sideTest: 'xr5-280' }).fit.case).stack).mismatch)
  assert.ok(encode({ ...cfg, ...low }).includes('xr5-240'))
  assert.ok(!sanitize({ ...cfg, sideTest: 'https://outside/' }).sideTest)
  assert.equal(replace({ ...cfg, ...low }, 'chassis', 'northxl').sideTest, undefined)
  assert.deepEqual([...r.unplaced], [])
})
test('Mount overhang keeps both the SFX supply and daughtercard, including storage', () => {
  const noSelection = { ...cfg }
  delete noSelection.omitCard
  const r = evaluate(ix, noSelection)
  assert.ok(r.fit.extension != null)
  assert.equal(r.fit.extension.omitted, false)
  assert.deepEqual(r.fit.extension.hits, [])
  assert.ok(r.fit.drive != null)
  assert.equal(r.fit.drive.slot.name, 'M2_1')
  assert.ok(!r.unplaced.has('psu'))
  assert.equal(r.counts.bad, 0)
  assert.ok(!plan(r, { board }, noSelection).hidden.has('XPANDER'))
  assert.equal(noSelection.omitCard, undefined)
  const need = { ...noSelection, driveSlot: 'M2_4' }
  const reserved = evaluate(ix, need)
  assert.ok(!reserved.unplaced.has('psu'))
  assert.ok(reserved.fit.extension != null)
  assert.equal(reserved.fit.extension.omitted, false)
  assert.ok(reserved.fit.drive != null)
  assert.equal(reserved.fit.drive.slot.name, 'M2_4')
  assert.deepEqual(reserved.fit.extension.uses, ['drive'])
  // A misregistered support must still fail. No part may vanish to make this pass.
  const moved = structuredClone(p)
  required(moved.chassis?.mounts).psu.at[0] -= 14.25
  const misplaced = inventory([...products.filter((q) => q.id !== t1), moved])
  for (const input of [need, noSelection]) {
    const blocked = evaluate(misplaced, input)
    assert.ok(blocked.unplaced.has('psu'))
    assert.ok(blocked.fit.extension != null)
    assert.equal(blocked.fit.extension.omitted, false)
    assert.ok(blocked.fit.case != null)
    assert.equal(blocked.fit.case.boardPsuGap, 0.75)
    assert.ok(blocked.fit.extension.hits != null)
    assert.ok(blocked.fit.extension.hits.length)
    assert.ok(has(blocked, '竖卡与电源'))
  }
  const oldConfig = run({ cooler: 'd15', singleFan: true, fan: 'a6x25', fanSlot: '', psu: 'corsair-sf1000' })
  if (ix.lookup.has('corsair-sf1000')) {
    assert.ok(!oldConfig.unplaced.has('psu'))
    assert.ok(oldConfig.unplaced.has('cooler'))
    assert.equal(oldConfig.fit.airMargin, -53)
    assert.ok(oldConfig.fit.extension != null)
    assert.equal(oldConfig.fit.extension.omitted, false)
    assert.equal(oldConfig.counts.bad, 1)
  }
  for (const option of [true, false, undefined]) {
    const s = { ...noSelection, omitCard: option }
    assert.equal(required(decode(encode(s).split('/').at(-1))).omitCard, option)
  }
  const sata = ix.groups.drive.find((p) => p.info.form === 'SATA')
  if (sata)
    assert.deepEqual(required(evaluate(ix, { ...noSelection, second: sata.id }).fit.extension).uses, [
      'second',
    ])
})
const coolerId = 'nh-c14s'
const sample = ix.lookup.get(coolerId)?.product?.rig?.example
test(
  'Real underside fan reverses about its cold plate with the XPANDER and both DIMMs installed',
  { skip: !sample || !!source },
  () => {
    const cooler = required(ix.lookup.get(coolerId)).product
    assert.ok(cooler?.rig?.info != null)
    assert.deepEqual(cooler.rig.info.mountTurns, [0, 2])
    assert.deepEqual([...required(cooler.rig.info.fixedParts)].sort(), ['bars', 'thumbs'])
    assert.ok(sample != null)
    assert.equal(sample.coolerTurn, 2)
    assert.equal(sample.omitCard, false)
    const auto = evaluate(ix, { ...sample, coolerTurn: undefined })
    assert.equal(auto.fit.coolerAuto, true)
    assert.equal(auto.fit.coolerTurn, 2)
    assert.ok(auto.v.cooler != null)
    assert.equal(auto.v.cooler.turns, 2)
    assert.ok(auto.fit.extension != null)
    assert.equal(auto.fit.extension.omitted, false)
    const reverse = evaluate(ix, sample)
    assert.deepEqual([...reverse.unplaced], [])
    assert.ok(reverse.fit.extension != null)
    assert.equal(reverse.fit.extension.omitted, false)
    assert.equal(reverse.fit.backplateGap, 0.5)
    assert.deepEqual(reverse.fit.extension.coolerHits, [])
    assert.ok(reverse.fit.extension.coolerGap != null)
    assert.ok(reverse.fit.extension.coolerGap > 18 && reverse.fit.extension.coolerGap < 19)
    assert.equal(reverse.fit.dimmHeight, 33.25)
    assert.ok(reverse.fit.case != null)
    assert.equal(reverse.fit.case.removeSideBracket, true)
    assert.equal(reverse.fit.case.boardPsuGap, 15)
    assert.ok(reverse.fit.case.psuGap != null)
    assert.ok(reverse.fit.case.psuGap > 11.9 && reverse.fit.case.psuGap < 12.2)
    assert.ok(reverse.fit.case.coolerPsuGap != null)
    assert.ok(reverse.fit.case.coolerPsuGap > 30)
    // Socket height follows the measured x16 seat, including the actual
    // bracket lift. The angled 5070 FE outlet is 45° to the side panel.
    const feed = reverse.fit.case.gpuFeed
    assert.ok(feed?.at != null)
    assert.ok(Math.abs(feed.at[2] - 52.92105) < 0.001)
    assert.equal(feed.distance, 19.32)
    assert.ok(Math.abs(feed.distance - (required(h.sideInnerZ).positive - feed.at[2]) * Math.SQRT2) < 0.005)
    assert.ok(reverse.fit.case.gpuFeed?.end != null)
    assert.equal(reverse.fit.case.gpuFeed.end[2], required(h.sideInnerZ).positive)
    const forward = evaluate(ix, { ...sample, coolerTurn: 0 })
    assert.ok(forward.fit.extension != null)
    assert.deepEqual(forward.fit.extension.coolerHits, ['XPANDER'])
    assert.equal(forward.fit.extension.coolerGap, 0)
    assert.equal(forward.fit.inspectClash, true)
    assert.ok(has(forward, '竖卡挡住下置风扇'))
    const assets = { board, cooler: asset(), gpu: { ...asset(), anchors: { pegTip: true } } }
    const a = plan(forward, assets, { ...sample, coolerTurn: 0 }),
      b = plan(reverse, assets, sample)
    assert.ok(!a.hidden.has('XPANDER') && !b.hidden.has('XPANDER'))
    assert.ok(a.plan.cooler != null)
    assert.ok(b.plan.cooler != null)
    const posea = a.plan.cooler[0],
      poseb = b.plan.cooler[0]
    assert.ok(posea?.center != null)
    assert.ok(poseb?.center != null)
    assert.deepEqual(posea.center.toArray(), poseb.center.toArray())
    assert.ok(posea.rot != null)
    assert.ok(poseb.rot != null)
    assert.ok(Math.abs(posea.rot.angleTo(poseb.rot) - Math.PI) < 1e-8)
    assert.ok(a.plan.gpu != null)
    assert.ok(b.plan.gpu != null)
    assert.deepEqual(required(a.plan.gpu?.[0]?.center).toArray(), required(b.plan.gpu?.[0]?.center).toArray())
    assert.ok(a.plan.board != null)
    assert.ok(b.plan.board != null)
    assert.deepEqual(
      required(a.plan.board?.[0]?.center).toArray(),
      required(b.plan.board?.[0]?.center).toArray(),
    )
    assert.ok(!reverse.fit.intersections?.some((c) => c.key === 'extension'))
    assert.ok(forward.fit.intersections != null)
    assert.ok(forward.fit.intersections.some((c) => c.key === 'extension'))
    const noCard = evaluate(ix, { ...sample, omitCard: true, coolerTurn: 0 })
    assert.ok(!noCard.fit.intersections?.some((c) => c.key === 'extension'))
    assert.ok(noCard.fit.extension != null)
    assert.equal(noCard.fit.extension.coolerGap, undefined)
    assert.ok(!has(noCard, '竖卡挡住下置风扇'))
    const withDisk = evaluate(ix, { ...sample, second: sample.drive, secondSlot: 'M2_4' })
    assert.ok(withDisk.fit.extension?.uses != null)
    assert.ok(withDisk.fit.extension.uses.includes('second'))
    assert.equal(withDisk.fit.extension.omitted, false)
    assert.deepEqual(decode(encode(sample).split('/').at(-1)), sample)
    assert.equal(sanitize({ ...sample, coolerTurn: 1 }).coolerTurn, undefined)
    assert.equal(replace(sample, 'cooler', 'd15').coolerTurn, undefined)
  },
)
test(
  'A different board revision, fan or case must not inherit a measured clearance',
  { skip: !sample || !!source },
  () => {
    const changing = (id: string) => {
      const other = structuredClone(required(ix.lookup.get(id)).product)
      assert.ok(other != null)
      other._bundle.version = '99.0.0'
      assert.ok(sample != null)
      return evaluate(inventory([...products.filter((p) => p.id !== id), other]), sample)
    }
    assert.ok(sample?.board != null)
    const boardChange = changing(sample.board)
    assert.ok(boardChange.fit.extension != null)
    assert.equal(boardChange.fit.extension.coolerGap, undefined)
    assert.equal(boardChange.fit.intersections, undefined)
    assert.ok(sample.chassis != null)
    const caseChange = changing(sample.chassis)
    assert.ok(caseChange.fit.extension?.coolerGap != null)
    assert.ok(caseChange.fit.extension.coolerGap > 18)
    assert.equal(caseChange.fit.intersections, undefined)
    assert.ok(has(caseChange, '核对后板净空'))
    const newFan = evaluate(ix, { ...sample, fanSlot: 'cooler', fan: 'fan' })
    assert.ok(newFan.fit.extension != null)
    assert.equal(newFan.fit.extension.coolerGap, undefined)
    assert.equal(newFan.fit.intersections, undefined)
    assert.ok(sample.memory != null)
    assert.equal(changing(sample.memory).fit.coolerMemory, undefined)
  },
)
test(
  'Inlet poses, cooler contact witnesses and rear-fan positions all use the same case registration',
  { skip: !sample || !!source },
  () => {
    assert.ok(sample != null)
    const base = evaluate(ix, sample),
      opt = required(h.rearOptions?.[0])
    const cfg = { ...sample, rearMount: opt.id }
    const moved = evaluate(ix, cfg)
    assert.ok(moved.fit.case != null)
    assert.deepEqual(moved.fit.case.rear, opt)
    assert.ok(base.fit.case != null)
    assert.deepEqual(moved.fit.case.origin, base.fit.case.origin)
    assert.equal(moved.fit.case.psuGap, base.fit.case.psuGap)
    assert.deepEqual(moved.fit.extension, base.fit.extension)
    assert.deepEqual(decode(encode(cfg).split('/').at(-1)), cfg)
    assert.equal(replace(cfg, 'chassis', 'nr200').rearMount, undefined)
    const lowerFans = required(evaluate(ix, { ...sample, fan: 'a6x25', fanCount: 2 }).fit.case).fans
    const upperFans = required(evaluate(ix, { ...cfg, fan: 'a6x25', fanCount: 2 }).fit.case).fans
    assert.equal(upperFans.length, 2)
    assert.ok(evaluate(ix, { ...cfg, fan: 'a6x25', fanCount: 2 }).unplaced.has('fan'))
    assert.notDeepEqual(
      upperFans.map((q) => q.center[1]),
      lowerFans.map((q) => q.center[1]),
    )
    const different = new Set<boolean>()
    for (const r of [moved, base]) {
      const ext = r.fit.extension
      assert.ok(ext?.span != null)
      assert.equal(ext.span.length, 2)
      assert.ok(ext.coolerGap != null)
      assert.ok(
        Math.abs(
          Math.hypot(
            ...required(ext.span[0]).map((v, i) => v - required(required(required(ext.span)[1])[i])),
          ) - ext.coolerGap,
        ) < 0.01,
      )
      assert.ok(r.fit.coolerMemory != null)
      assert.equal(r.fit.coolerMemory.length, 2)
      assert.ok(required(r.fit.coolerMemory[0]).gap > 2.7 && required(r.fit.coolerMemory[0]).gap < 3)
      assert.ok(r.fit.intersections != null)
      const inlet = r.fit.intersections.find((c) => c.host === 'ac-inlet')
      assert.ok(inlet && inlet.key === 'chassis')
      different.add(inlet.min[1] > -80)
      const meter = caseGauges(r).cooler
      const svg = dimensionLines(
        meter,
        (x: number, y: number, z: number) => [480 + x * 1.5 - y / 3, 320 - y - z / 4],
        960,
        680,
      )
      assert.ok(svg != null)
      assert.ok(svg.contacts.startsWith('M'))
      assert.ok(svg.labels.some((d) => d?.text.includes('竖卡净距')))
      assert.doesNotMatch(JSON.stringify(svg), /NaN|Infinity/)
    }
    assert.equal(different.size, 2)
  },
)
test(
  'A dimensional CPU can avoid the retained card, without borrowing a mesh distance',
  { skip: !sample || !!source },
  () => {
    const list = { ...sample, cpu: '225t', coolerTurn: undefined, omitCard: undefined }
    const candidate = evaluate(ix, list)
    assert.equal(candidate.fit.coolerAuto, true)
    assert.equal(candidate.fit.coolerTurn, 2)
    assert.ok(candidate.fit.extension != null)
    assert.equal(candidate.fit.extension.coolerCheck, 'bounds')
    assert.equal(candidate.fit.extension.coolerClear, true)
    assert.equal(candidate.fit.extension.omitted, false)
    assert.equal(candidate.fit.extension.coolerGap, undefined)
    assert.equal(candidate.fit.intersections, undefined)
    assert.ok(has(candidate, '核对后板净空'))
    assert.ok(!candidate.unplaced.has('psu') && !candidate.unplaced.has('cooler'))
    const manual = evaluate(ix, { ...list, coolerTurn: 0 })
    assert.equal(manual.fit.coolerTurn, 0)
    assert.ok(has(manual, '竖卡与散热器外廓重叠'))
    assert.ok(manual.fit.extension?.coolerHits != null)
    assert.ok(manual.fit.extension.coolerHits.includes('XPANDER'))
    const tall = evaluate(ix, { ...list, memory: 'rog-ddr5-rgb-6000-48gb-24gbx2-20-a513a2c71bed46' })
    assert.ok(has(tall, '内存高出下置风扇净空'))
    assert.ok(tall.fit.extension?.coolerHits != null)
    assert.ok(!tall.fit.extension.coolerHits.length)
    assert.equal(tall.fit.coolerTurn, 2)
    const removed = evaluate(ix, { ...list, omitCard: true })
    assert.equal(removed.fit.coolerAuto, undefined)
    assert.equal(removed.fit.coolerTurn, 0)
    assert.ok(removed.fit.extension != null)
    assert.equal(removed.fit.extension.coolerCheck, undefined)
    assert.deepEqual(removed.fit.extension.coolerHits, [])
  },
)
