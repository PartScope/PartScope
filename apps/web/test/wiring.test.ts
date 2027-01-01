import { psu, caseFit, evaluation } from './fixtures/hardware.ts'
import type { MeasuredWire, ReferenceRoutes, RouteEvidence, Barrier, CaseFit } from '@partscope/fit/types'
import { required } from './check.ts'
import { powerLines } from '@partscope/fit/routing'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { casePatterns } from '../../../packages/fit/src/route-patterns.ts'
import { solveFlexible } from '@partscope/fit/flex'
import { Matrix4 } from 'three'
const line: MeasuredWire & { minBendRadius: number } = {
  id: 'line-a',
  family: 'eps',
  kind: 'wire',
  from: [-100, 0, 0],
  to: [100, 0, 0],
  fromAxis: [1, 0, 0],
  toAxis: [-1, 0, 0],
  radius: 3,
  length: 350,
  lengthMode: 'maximum',
  fromStraight: 8,
  toStraight: 8,
  minBendRadius: 18,
}
const source: RouteEvidence = {
  id: 'clip',
  scope: 'exact',
  author: '安装记录',
  build: 'demo',
  url: 'https://example.org/routing',
  family: 'eps',
  start: 10,
  end: 16,
  layout: '顶置',
  note: '上梁旁边的弯折',
  visible: 'direct',
}
const cfg: ReferenceRoutes = {
  version: 1,
  zones: [{ id: 'top', at: [0, 54, 0], size: [48, 25, 20], owner: 'bridge', role: 'window', label: '上梁' }],
  sources: [source],
  patterns: [
    {
      id: 'bypass',
      label: '上梁借道',
      via: ['top'],
      when: { psuMount: ['low'] },
      steps: ['先插 EPS'],
      family: 'eps',
      evidence: ['clip'],
    },
  ],
}
const guide = (data = cfg, move = new Map<string, Matrix4>(), hidden = new Set<string>(), mount = 'low') =>
  casePatterns(
    data,
    { ...caseFit(), powerMount: { id: mount, label: mount, offset: [0, 0, 0] } },
    move,
    hidden,
  )
const run = (patterns = guide(), obstacles: Barrier[] = [], l = line) =>
  required(solveFlexible([l], { patterns, obstacles })[0])
const block: Barrier = { min: [-33, 24, -35], max: [33, 88, 35], label: '盖板' }

test('机箱建议引导对直端点绕梁，仍符合弯折限制，关闭后走直线', () => {
  const { path, report } = run()
  assert.ok(path && report.advice && report.tightestRadius != null && report.length != null)
  assert.equal(report.advice.used, true)
  assert.ok(path.getPoint(0.5).y > 41)
  assert.ok(report.tightestRadius >= line.minBendRadius)
  assert.ok(report.length <= line.length)
  const basic = run([])
  assert.ok(basic != null)
  assert.equal(basic.report.length, 200)
  assert.equal(basic.report.advice, undefined)
})
test('翻转、拆除、换电源架都按实际布局重建借道区域', () => {
  const rotated = run(guide(cfg, new Map([['bridge', new Matrix4().makeRotationX(Math.PI)]])))
  assert.ok(rotated?.report.advice != null)
  assert.equal(rotated.report.advice.used, true)
  assert.ok(required(rotated.path).getPoint(0.5).y < -41)
  for (const plan of [guide(cfg, new Map(), new Set(['bridge'])), guide(cfg, new Map(), new Set(), 'high')]) {
    const r = run(plan)
    assert.ok(r?.report.advice != null)
    assert.equal(r.report.advice.used, false)
    assert.ok(r.report.advice.reason)
    assert.equal(r.report.length, 200)
  }
})
test('建议不能挖通实壁，不能放宽线长或把半径不足的孔认作已借道', () => {
  const r = run(guide(), [block])
  assert.ok(r?.report.advice != null)
  assert.equal(r.report.advice.used, false)
  assert.match(required(r.report.advice.reason), /盖板/)
  assert.equal(r.report.length, 200)
  const short = run(guide(), [], { ...line, length: 207 })
  assert.ok(short?.report.advice != null)
  assert.equal(short.report.advice.used, false)
  assert.ok(required(short.report.length) <= 207)
  const no = run(guide(), [], { ...line, length: 112 })
  assert.ok(no != null)
  assert.equal(no.report.ok, false)
  assert.equal(no.path, undefined)
  assert.match(required(no.report.reason), /长度/)
  const fat = run(guide(), [], { ...line, radius: 11 })
  assert.ok(fat?.report.advice != null)
  assert.equal(fat.report.advice.used, false)
  assert.match(required(fat.report.advice.reason), /外径/)
})
test('最终圆角轨迹须按顺序经过所有区域，缺失来源与异种线路不能套用', () => {
  const two = structuredClone(cfg)
  two.zones = [-65, 65].map((x, i) => ({
    ...required(cfg.zones[0]),
    id: 'z' + i,
    at: [x, 0, 0],
    size: [16, 14, 14],
  }))
  assert.ok(two.patterns[0] != null)
  two.patterns[0].via = ['z0', 'z1']
  assert.equal(required(run(guide(two)).report.advice).used, true)
  two.patterns[0].via.reverse()
  assert.equal(required(run(guide(two), [], { ...line, length: 207 }).report.advice).used, false)
  assert.equal(run(guide({ ...cfg, sources: [] })).report.advice, undefined)
  assert.equal(
    run(guide({ ...cfg, sources: [{ ...source, url: 'javascript:alert(1)' }] })).report.advice,
    undefined,
  )
  assert.equal(run(guide(), [], { ...line, family: 'gpu' }).report.advice, undefined)
})
test('多个镜头按实装去重，辅助线束只显示推定，插座不足不能静默丢掉风扇', () => {
  for (const [family, build, grade] of [
    ['eps', 'demo', '同版可见段'],
    ['eps', 'second', '同版多例'],
    ['harness', 'second', '线种推定'],
  ] as const) {
    const p = structuredClone(cfg)
    assert.ok(p.sources[0] != null)
    p.sources[0].family = family
    p.sources.push({ ...source, id: 'clip2', family, build })
    assert.ok(p.patterns[0] != null)
    p.patterns[0].evidence.push('clip2')
    assert.equal(required(run(guide(p)).report.advice).grade, grade)
  }
  const missing = { kind: 'wire', id: 'PWM 2', unavailable: '没有空闲风扇插座' }
  const [one, two] = solveFlexible([line, missing], { patterns: guide() })
  assert.ok(one != null)
  assert.ok(one.report.ok)
  assert.equal(required(two).report.ok, false)
  assert.equal(required(two).report.kind, 'wire')
  assert.ok(two != null)
  assert.equal(two.report.reason, missing.unavailable)
})
test('柔性电线能共用通道，遇到水管须改道并保留管壁间距', () => {
  const multi: [MeasuredWire, MeasuredWire] = [
    line,
    {
      ...line,
      id: 'ac',
      family: 'ac',
      minBendRadius: 22,
      length: 200,
      radius: 10,
      from: [-100, 54, 0],
      to: [100, 54, 0],
      lengthMode: 'fixed',
    },
  ]
  const together = solveFlexible(multi, { patterns: guide() })
  assert.ok(together[0] != null)
  assert.equal(required(together[0].report.advice).used, true)
  assert.ok(together.every((o) => o.report.ok && o.report.separation === null))
  const apart = solveFlexible(multi, { patterns: guide(), separateWires: true })
  assert.ok(apart.every((o) => o.report.ok && required(o.report.separation) >= 0.6))
  assert.ok(apart[0] != null)
  assert.equal(required(apart[0].report.advice).used, false)
  const out = solveFlexible([line, { ...multi[1], id: 'coolant', kind: 'hose', family: 'hose' }], {
    patterns: guide(),
  })
  assert.ok(out[0] != null)
  assert.equal(required(out[0].report.advice).used, false)
  assert.ok(out.every((o) => o.report.ok && required(o.report.separation) >= 0.6))
})
test('双 8 针转接、缺失的 EPS 和硬盘线束保留为待核，不画虚假的端到端路径', () => {
  const result = evaluation()
  result.v = { board: { eps: 1, socket: 'AM5', w: 244, h: 305 }, psu: { ...psu(), gpu16Ports: 2 } }
  result.fit.case = { ...caseFit(), gpuFeed: { distance: 20.3 } }
  result.fit.gpuCable = { demand: 1, ports: 2, supplied: null, shared: true, need8: 2 }
  result.fit.storage.units = [
    { key: 'd1', row: null, role: 'drive', choice: { id: 'sata', key: 'd1' }, position: 'case/drive1' },
    {
      key: 'd2',
      row: null,
      role: 'second',
      choice: { id: 'm2', key: 'd2' },
      position: 'M2_1',
      m2: {
        link: 'PCIe',
        manual: false,
        slot: { name: 'M2_1', origin: 'board', gen: 4, width: 4, formats: [2280] },
      },
    },
  ]
  const lines = powerLines(result, { plan: { gpu: [{}], psu: [{}], board: [{}] }, hidden: new Set() }, {}, {})
  assert.deepEqual(
    lines.map((l) => l.family),
    ['gpu', 'eps', 'storage'],
  )
  assert.ok(required(lines[0]?.unavailable).includes('20.3 mm'))
  assert.ok(required(lines[2]?.unavailable).includes('1 块'))
  for (const row of solveFlexible(lines)) {
    assert.equal(row.report.unassessed, true)
    assert.equal(row.report.ok, false)
    assert.equal(row.path, undefined)
  }
})
test('后架无名称时采用默认位置，镜像或退化变换不可伪装成新走线区域', () => {
  const local = structuredClone(cfg)
  assert.ok(local.patterns[0] != null)
  local.patterns[0].when = { rearMount: ['default'] }
  const active = (pose: Pick<CaseFit, 'rear'>, transforms = new Map<string, Matrix4>()) =>
    casePatterns(local, { ...caseFit(), ...pose }, transforms, new Set()).filter((p) => !p.inactive)
  assert.equal(active({}).length, 1)
  assert.equal(
    active({
      rear: { id: 'upper', label: 'Upper', moves: [{ ids: ['frame'], translation: [0, 1, 0] }], fans: [] },
    }).length,
    0,
  )
  assert.equal(active({}, new Map([['bridge', new Matrix4().makeScale(0, 1, 1)]])).length, 0)
  assert.equal(active({}, new Map([['bridge', new Matrix4().makeScale(-1, 1, 1)]])).length, 0)
})
