import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import {
  auditRoutingGuide,
  checkRoutingGuide,
  guideFamilies,
  installedChassis,
  routingGate,
} from '../tools/ps/routing-guide.mjs'
import { compileWiring } from '../tools/ps/wiring.mjs'

const p = {
  id: 'test-case',
  category: 'chassis',
  components: ['panel', 'tray', 'support'].map((id) => ({ id })),
}
const seat = { at: [0, 0, 0], into: [0, 0, -1], owner: 'support' }
const body = {
  version: 1,
  layout: 'direct',
  revision: 'test',
  size: [315, 225, 145],
  center: [0, 0, 0],
  formats: ['Mini-ITX'],
  power: ['SFX'],
  maxAir: 110,
  maxGpu: 290,
  gpuH: 108,
  gpuD: 40,
  maxPsu: 105,
  topRad: 0,
  fanSizes: [120],
  fanPos: 'side',
  desc: '',
  manual: 'https://example.test/manual',
  mounts: {
    board: {
      at: [0, 0, 0],
      holes: [
        [0, 0, -2],
        [10, 0, -2],
        [0, -10, -2],
        [20, -10, -2],
      ],
      io: { min: [-15, -15, 0], max: [0, 0, 20] },
      owner: 'tray',
      trayZ: -8,
    },
    gpu: { at: [0, -30, 0], slots: 2 },
    psu: { ...seat, across: [1, 0, 0] },
    fans: [{ ...seat, id: 'fan1', size: 120, pitch: 105, label: '120 mm' }],
  },
  groups: { open: ['panel'], frame: ['panel', 'support'] },
}
const film = {
  url: 'https://www.youtube.com/watch?v=workshop',
  kind: 'build',
  observed: '01:34 从托盘背面穿出主板供电线。',
}
const guide = () => ({
  id: p.id,
  videos: [
    film,
    {
      ...film,
      kind: 'teardown',
      url: 'https://youtu.be/workshop?t=22',
      observed: '02:10 先取下压线盖再抽线。',
    },
  ],
  modes: [{ name: '直插', tradeoff: '长显卡会压缩前部余线空间', check: '先接显卡，再复测侧板间隙' }],
  routes: {
    ...Object.fromEntries(guideFamilies.map((key) => [key, { na: '该试验夹具未装配此类接头' }])),
    atx: { via: ['#tray', '支架侧面的开口'], basis: 'observed', route: '沿盘后走线，从板右侧接入。' },
    eps: { via: ['上梁背面'], basis: 'inferred', route: '先在上梁背面留出余量，再装顶扇。' },
  },
})
const save = (path, data) => writeFileSync(path, JSON.stringify(data))
function workstation(t) {
  const root = mkdtempSync(join(tmpdir(), 'ps-guide-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dir = join(root, 'products', 'case'),
    guides = join(root, 'guides')
  mkdirSync(dir, { recursive: true })
  mkdirSync(guides)
  save(join(dir, 'product.json'), p)
  save(join(dir, 'chassis.json'), body)
  return { root, dir, guides, sidecar: join(dir, 'routing-guide.json') }
}
test('19 类指南区分可见、推定与不适用，视频跨链接去重，文字借道留待复核', () => {
  assert.deepEqual(
    [...guideFamilies],
    [
      'atx',
      'eps',
      'gpu',
      'pcie',
      'sata',
      'sataData',
      'ac',
      'pwm',
      'pump',
      'argb',
      'usb2',
      'usb3',
      'typeE',
      'audio',
      'frontPanel',
      'display',
      'riser',
      'hose',
      'gpu-hose',
    ],
  )
  const r = checkRoutingGuide(guide(), p, body)
  assert.deepEqual(r.issues, [])
  assert.equal(r.films, 1)
  assert.deepEqual(r.counts, { observed: 1, inferred: 1, na: 17 })
  assert.deepEqual(r.rows[0].refs, ['tray'])
  assert.match(r.warnings.join(), /eps/)
  for (const key of guideFamilies) {
    const g = guide()
    delete g.routes[key]
    const result = checkRoutingGuide(g, p, body)
    assert.equal(result.ok, false)
    assert.deepEqual(result.missing, [key])
  }
})
test('空白、未实看、无代价或验收步骤、占位和无依据标识均不能作为证据', () => {
  for (const edit of [
    (g) => (g.id = 'other'),
    (g) => (g.videos = []),
    (g) => (g.videos[0].kind = 'photo'),
    (g) => (g.videos[0].observed = '待补'),
    (g) => (g.videos[0].url = 'file:///movie.mp4'),
    (g) => (g.videos[0].url = 'http://x:password@example.test/vid'),
    (g) => (g.modes = []),
    (g) => (g.modes[0].check = ''),
    (g) => (g.modes[0].tradeoff = 'TBD'),
    (g) => g.modes.push(g.modes[0]),
    (g) => (g.routes.gpu = { na: '不适用' }),
    (g) => (g.routes.SATA = { na: '未配置此接头' }),
    (g) => (g.routes.atx.via = []),
    (g) => (g.routes.atx.via = ['#removed']),
    (g) => (g.routes.atx.basis = 'maybe'),
    (g) => (g.routes.atx.na = '与借道矛盾'),
    (g) => (g.routes.atx.route = '  '),
    (g) => (g.routes.eps.via = ['']),
    (g) => {
      g.routes.eps = g.routes.atx = { na: '无任何接头' }
    },
  ]) {
    const g = structuredClone(guide())
    edit(g)
    assert.equal(checkRoutingGuide(g, p, body).ok, false, String(edit))
  }
})
test('侧录的走线标识与每个公开布局核对，不能用不适用掩盖已登记路径', () => {
  const spec = {
    routing: { zones: [{ id: 'side' }], passages: [{ id: 'gate' }], patterns: [{ family: 'gpu-hose' }] },
    mounts: { gpu: { riser: {} }, psu: { ac: {} } },
  }
  const plan = { ...body, profiles: { options: [{ id: 'main' }, { id: 'alt', spec }] } }
  const g = guide()
  g.routes.atx.via = ['#side', '#gate']
  const r = checkRoutingGuide(g, p, plan)
  assert.deepEqual(r.rows[0].refs, ['side', 'gate'])
  for (const key of ['gpu-hose', 'ac', 'riser'])
    assert.ok(r.issues.some((s) => s.startsWith('routes.' + key)))
})
test('新机箱强制检查，已有机箱可不补录，提供了文件就复核，其他品类不受影响', (t) => {
  const { dir, sidecar } = workstation(t)
  assert.equal(routingGate(dir, p, { existing: false }).ok, false)
  assert.equal(routingGate(dir, p, { existing: true }), undefined)
  assert.equal(routingGate(dir, { ...p, category: 'gpu' }), undefined)
  save(sidecar, guide())
  const report = routingGate(dir, p, { existing: false })
  assert.equal(report.ok, true)
  assert.equal(report.modes, 1)
  assert.doesNotMatch(JSON.stringify(report), /youtube|01:34|长显卡/)
  for (const blank of [null, false, '', 0, {}, []]) {
    save(sidecar, blank)
    assert.equal(routingGate(dir, p, { existing: true }).ok, false)
  }
  writeFileSync(sidecar, '{')
  assert.match(routingGate(dir, p, { existing: false }).issues.join(), /routing-guide/)
})
test('旧包识别只读查询在库机箱，非机箱、仅有工位或未安装不算旧包', (t) => {
  const { root } = workstation(t)
  assert.equal(installedChassis(p.id, root), false)
  assert(!existsSync(join(root, 'index.sqlite')))
  const db = new DatabaseSync(join(root, 'index.sqlite'))
  try {
    db.exec(
      "CREATE TABLE packages(id,version,category);CREATE TABLE active(id,version);INSERT INTO packages VALUES ('old',1,'chassis'),('gpu',1,'gpu'),('inactive',1,'chassis');INSERT INTO active VALUES ('old',1),('gpu',1)",
    )
  } finally {
    db.close()
  }
  assert.equal(installedChassis('old', root), true)
  for (const other of ['gpu', 'inactive', 'unknown']) assert.equal(installedChassis(other, root), false)
})
test('多布局建议逐套回放账本，隐藏来源或陈旧摘要不能进入公开走线', (t) => {
  const { dir, sidecar } = workstation(t)
  save(sidecar, guide())
  const ledger = {
    videos: [
      {
        id: 'vid',
        build: 'build',
        url: film.url,
        author: '作者',
        scope: 'exact',
        shots: [
          {
            id: 'shot',
            family: 'atx',
            visible: 'direct',
            start: 94,
            end: 99,
            layout: '直插',
            note: film.observed,
          },
        ],
      },
    ],
  }
  const routing = compileWiring(
    ledger,
    [{ id: 'slot', owner: 'tray', role: 'channel', label: '背线通道', at: [0, 0, 0], size: [20, 10, 50] }],
    [
      {
        id: 'wire',
        family: 'atx',
        label: '主板供电',
        via: ['slot'],
        steps: ['先穿后接'],
        evidence: ['shot'],
      },
    ],
  )
  const plan = {
    ...body,
    profiles: { options: [{ id: 'main' }, { id: 'second', spec: { ...body, routing } }] },
  }
  assert.match(auditRoutingGuide(dir, p, { body: plan }).issues.join(), /second.*wiring.json/)
  mkdirSync(join(dir, 'evidence'))
  save(join(dir, 'evidence/wiring.json'), ledger)
  assert.equal(auditRoutingGuide(dir, p, { body: plan }).ok, true)
  routing.sources[0].note = '换了说明'
  assert.match(auditRoutingGuide(dir, p, { body: plan }).issues.join(), /second.*账本/)
})
test('批量和单项复核可读取补录目录，检查失败返回非零，不回写工位', (t) => {
  const { root, dir, guides, sidecar } = workstation(t)
  const cli = fileURLToPath(new URL('../tools/ps-wiring.mjs', import.meta.url))
  const run = (...args) => spawnSync(process.execPath, [cli, ...args, '--json'], { encoding: 'utf8' })
  const args = [join(root, 'products'), '--all', '--guides', guides]
  assert.equal(run(...args).status, 1)
  save(join(guides, p.id + '.json'), guide())
  const r = run(...args)
  assert.equal(r.status, 0, r.stderr + r.stdout)
  assert.equal(JSON.parse(r.stdout).passed, 1)
  assert.equal(run(dir, '--guide', '--guides', guides).status, 0)
  assert.equal(run(dir, '--guide').status, 1)
  assert(!existsSync(sidecar))
})
