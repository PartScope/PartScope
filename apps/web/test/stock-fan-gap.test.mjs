import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Matrix4 } from 'three'
import { stockFanClearances } from '../../workshop/tools/ps/cooler-survey.mjs'
import { checkLoop } from '@partscope/fit/liquid'
import { caseGauges, dimensionLines } from '@partscope/renderer/assembly/gauge'

// A rectangular mounting envelope reaches 10 mm beyond each end of the actual frame.
function solid(id, dims, center) {
  const g = new BoxGeometry(...dims)
  g.computeBoundingBox()
  const m = new Matrix4().makeTranslation(...center)
  const bounds = g.boundingBox.clone().applyMatrix4(m)
  return { id, bounds, meshes: [{ g, m, bounds, inv: m.clone().invert() }] }
}
function rig() {
  const holes = [-52.5, 52.5].flatMap((x) => [-52.5, 52.5].map((y) => [x, y]))
  const carrier = {
    version: 1,
    travel: [-100, 100],
    headroom: 6,
    sheet: 1.3,
    profile: [
      [-7, -2.5],
      [7, -2.5],
      [7, 2.5],
      [-7, 2.5],
    ],
    slots: holes.map((at) => ({ owner: 'rail', at })),
  }
  const rail = {
    id: 'top',
    label: '顶部',
    size: 120,
    at: [0, 0, 0],
    along: [1, 0, 0],
    into: [0, 0, 1],
    carrier,
    fanIds: ['top-fan'],
  }
  const fan = {
    id: 'stock',
    label: '原装扇',
    installedThickness: 30,
    installed: ['rear-frame'],
    at: [-65, 0, 116],
    size: 120,
    into: [1, 0, 0],
  }
  const chassis = { size: [400, 400, 200], center: [0, 0, 0], mounts: { radiators: [rail], fans: [fan] } }
  const loop = {
    at: [0, 0, 0],
    center: [0, 0, 13.5],
    along: [1, 0, 0],
    into: [0, 0, 1],
    size: [132, 118, 27],
    stackDepth: 52,
    span: 120,
    parts: ['plate', 'fan'],
    fans: [{ center: [0, 0, 39.5] }],
    mount: {
      version: 1,
      bore: 3.2,
      depth: 3.5,
      holes,
      fastener: { major: 3, shaft: 2.9, head: 6.8, height: 3, insert: 2.6 },
    },
    hoses: [-1, 1].map((s) => ({
      id: 'h' + s,
      from: [3, 4, 5],
      fromAxis: [0, 0, 1],
      to: [42, s * 13, 27],
      toAxis: [0, 0, 1],
      radius: 6,
      length: 400,
    })),
  }
  const frame = [solid('rear-frame', [30, 100, 100], [-50, 0, 116])]
  const cold = [solid('plate', [132, 118, 27], [0, 0, 13.5]), solid('fan', [106, 106, 25], [0, 0, 39.5])]
  const input = { shell: { chassis }, frame, cold, loop, model: 'model-v1' }
  const survey = { chassis: 'case@1', stockFans: stockFanClearances(input) }
  const rows = {
    chassis: { id: 'case', product: { _bundle: { version: '1' } } },
    cooler: { id: 'source', product: { assembly: { hash: input.model }, coolerSurvey: survey } },
  }
  const v = { cooler: { radiator: loop }, chassis }
  const fit = { case: { fans: [], metrics: [] } }
  const unplaced = new Set()
  const issues = []
  const config = {}
  const result = {
    v,
    rows,
    fit,
    config,
    unplaced,
    add: (level, label, message) => issues.push({ level, message }),
  }
  return { input, rows, fit, issues, config, loop, survey, result, fan }
}
test('closest surfaces follow the registered radiator and a complete installed fan', () => {
  const { input, rows, fit, issues, result, survey } = rig()
  const entries = survey.stockFans.samples
  assert.deepEqual(
    entries.map((e) => [e.rail, e.flip, e.slide, e.part, e.host, e.gap]),
    [
      ['top', false, 0, 'fan', 'rear-frame', 14],
      ['top', true, 0, 'fan', 'rear-frame', 14],
    ],
  )
  assert.equal(stockFanClearances({ ...input, cold: input.cold.slice(0, 1) }), undefined)
  assert.equal(stockFanClearances({ ...input, frame: [] }), undefined)
  checkLoop(result)
  assert.equal(fit.case.stockFanGaps[0].gap, 14)
  assert.ok(issues.some((i) => i.level === 'ok' && i.message.includes('实模净距')))
  assert.ok(!fit.case.metrics.some((o) => o.label === '冷排至原装扇'))
  const gauge = caseGauges(result).radiator
  assert.equal(gauge.dims.length, 4)
  assert.deepEqual(gauge.dims[3].span, entries[0].span)
  const drawing = dimensionLines(gauge, (x, y, z) => [480 + x * 1.5, 330 - y * 0.7 - z * 1.1], 960, 680)
  assert.ok(drawing.labels.some((q) => q?.text.includes('原装扇净距')))
  assert.equal(rows.cooler.product.coolerSurvey, survey)
})
test('a changed case, moved support, offset rail, replaced bank or corrupt witness gets only an envelope', () => {
  for (const change of [
    (q) => (q.rows.chassis.product._bundle.version = '2'),
    (q) => (q.rows.cooler.product.assembly.hash = 'changed'),
    (q) => (q.fit.case.rear = { id: 'raised' }),
    (q) => (q.fit.case.powerMount = { moves: [{ ids: ['rear-frame'] }] }),
    (q) => (q.config.railOffset = 1),
    (q) => (q.loop.changedFans = true),
    (q) => (q.survey.stockFans.samples[0].span[0][0] += 5),
    (q) => (q.survey.stockFans.samples[0].part = 'unrecognized'),
    (q) => (q.survey.stockFans.samples[0].gap = NaN),
    (q) => (q.survey.stockFans.samples[0].flip = true),
    (q) => delete q.survey.stockFans,
  ]) {
    const q = rig()
    change(q)
    checkLoop(q.result)
    assert.equal(q.fit.case.stockFanGaps, undefined)
    assert.equal(q.fit.case.metrics.find((m) => m.label === '冷排至原装扇')?.free, 4)
    assert.ok(q.issues.some((i) => i.level === 'check' && i.message.includes('外廓估算')))
  }
})
test('removed or replaced original fans never leave a gap label behind', () => {
  for (const customize of [
    (c) => (c.removedFans = ['stock']),
    (c) =>
      (c.fans = [{ id: 'stock', installed: ['rear-frame'], box: { min: [0, 0, 100], max: [1, 1, 110] } }]),
  ]) {
    const { fit, result } = rig()
    customize(fit.case)
    checkLoop(result)
    assert.equal(fit.case.stockFanGaps, undefined)
    assert.ok(!fit.case.metrics.some((m) => m.label === '冷排至原装扇'))
  }
})
test('a measured contact stays visible and cannot clear a blocked bank', () => {
  const q = rig()
  q.fan.at[2] -= 16
  q.input.frame = [solid('rear-frame', [30, 100, 100], [-50, 0, 100])]
  q.survey.stockFans = stockFanClearances(q.input)
  checkLoop(q.result)
  assert.equal(q.fit.case.stockFanGaps[0].gap, 0)
  assert.ok(q.issues.some((i) => i.level === 'bad' && i.message.includes('模型接触')))
  assert.ok(q.result.unplaced.has('cooler'))
})
test('case evidence can come from an independent board pairing and matches the actual flip', () => {
  const q = rig()
  q.rows.cooler.product.coolerSurvey = { chassis: 'other@1', variants: [q.survey] }
  q.config.flipRail = true
  q.survey.stockFans.samples[0].gap = 999
  checkLoop(q.result)
  assert.equal(q.fit.case.stockFanGaps[0].gap, 14)
})
