import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Group, Vector3 } from 'three'
import { boardFrame } from '@partscope/fit/placement'
import { packageTurn, packageXY, retentionParts } from '@partscope/fit/cpu-seat'
import { selectMountKit } from '@partscope/fit/cooling'
import { towerLayout } from '../../../packages/fit/src/air-layout.js'
import { decode, encode, replace, sanitize } from '@partscope/fit/selection'
import { matchingSurvey } from '@partscope/fit/case-fit'
import { translateParts } from '../../../packages/renderer/src/assembly/flow.js'

test('载架偏离触点中心时仍以触面和规定转角定位，旧版 90° 兼容', () => {
  assert.equal(packageTurn({ rules: { rotatePackage: true } }), Math.PI / 2)
  assert.equal(packageTurn({ rules: { rotatePackage: true, packageTurnDeg: 0 } }), 0)
  assert.equal(packageTurn({ rules: { packageTurnDeg: 270 } }), 1.5 * Math.PI)
  const bounds = { min: { x: -35, y: -44 }, max: { x: 35, y: 44 } }
  assert.deepEqual(packageXY({ contactXY: [8.09, 0] }, bounds), [8.09, 0])
  assert.deepEqual(packageXY({}, bounds), [0, 0])
  assert.throws(() => packageXY({ contactXY: [35.01, 0] }, bounds), /触点中心/)
})

test('独立移动的 M.2 锁扣按标称档位切换，原点、散热片和套筒不平移', () => {
  const slot = {
    name: 'M2_A',
    origin: [89, 88, 2],
    axis: [0, -1],
    postLength: 80,
    cover: 'lid',
    coverParts: ['pad'],
    hideByLength: { 110: ['q80'] },
    moveByLength: { 42: ['q80', 'tab'], 60: ['q80'] },
  }
  const data = {
    dimensions: { width: 245, height: 305 },
    components: [{ id: 'PCB', center: [122, 152, 0], size: [244, 304, 1.6] }],
  }
  const frame = boardFrame({ profile: { drives: [slot] }, data }, { rules: { frame: { turns: 1 } } })
  const normal = frame.drive('M2_A', 2280),
    short = frame.drive('M2_A', '22x42 mm')
  assert.equal(normal.move, undefined)
  assert.deepEqual(normal.coverParts, ['pad'])
  assert.deepEqual(frame.drive('M2_A', 22110).coverParts, ['pad', 'q80'])
  assert.equal(frame.drive('M2_A', 'M.2 2260').move.delta[1], -20)
  assert.ok(short.center.equals(normal.center))
  assert.equal(short.move.delta[1], -38)
  const wrap = new Group(),
    scaled = new Group(),
    q = new Group(),
    tab = new Group()
  wrap.add(scaled)
  scaled.scale.setScalar(1000)
  scaled.add(q)
  q.add(tab)
  const undo = []
  translateParts(
    {
      parts: new Map([
        ['q80', q],
        ['tab', tab],
      ]),
    },
    wrap,
    undo,
    short.move.ids,
    short.move.delta,
  )
  assert.equal(undo.length, 1)
  assert.ok(tab.getWorldPosition(new Vector3()).distanceTo(new Vector3(0, -38, 0)) < 1e-6)
  undo[0].base.decompose(q.position, q.quaternion, q.scale)
  assert.equal(tab.getWorldPosition(new Vector3()).length(), 0)
})

test('双塔外侧风扇只给实际装入的内存让位，固定柱不跟随散热器偏移', () => {
  const board = {
    mount: { cpu: { min: [40, -60, 1], max: [60, -40, 9] } },
    one: ['A1'],
    two: ['A1', 'E1'],
    rules: {
      frame: {
        seats: { A1: { at: [10, 50, 5], axis: [0, -1, 0] }, E1: { at: [90, 50, 5], axis: [0, -1, 0] } },
      },
    },
  }
  const context = { board, memory: { width: 133, thickness: 4 } }
  const zone = (id, x) => ({ id, min: [x - 8, -65, 28], max: [x + 8, 65, 165] })
  const sites = ['west', 'east'].map((id, i) => ({
    id,
    fanParts: [id],
    clipParts: [id + '-wire'],
    fanZones: [id],
    center: [i ? 40 : -40, 0, 90],
    heightAdjust: { min: 0, max: 10, step: 1, ramBase: 28.5 },
  }))
  const tower = {
    size: [150, 150, 165],
    mountPositions: [
      { id: 'normal', offset: [0, 0, 0] },
      { id: 'plus3', offset: [3, 0, 0], fixed: ['post'], fixedZones: ['post'] },
    ],
    fanSites: sites,
    fanLeads: [{ id: 'west', origin: [-40, 12, 30], fixed: [[-40, 12, 33]] }],
    zones: [zone('west', -40), zone('east', 40), zone('post', 0)],
  }
  const build = (config, t = tower) =>
    towerLayout(t, 'sTR5', 31.25, { cooler: 'tower', coolerPosition: 'plus3', ...config }, context)
  const single = build({ count: 1 })
  assert.deepEqual(
    single.airFit.slides.map((q) => q.raise),
    [3, 0],
  )
  assert.deepEqual(
    single.fanSites.map((q) => q.center),
    [
      [-37, 0, 93],
      [43, 0, 90],
    ],
  )
  assert.deepEqual(single.fanLeads[0].fixed, [[-37, 12, 36]])
  assert.deepEqual(single.zones[2], tower.zones[2])
  assert.equal(single.size[2], 168)
  const raised = build({ count: 2, towerLifts: { west: 7.5, east: 1 } })
  assert.deepEqual(
    raised.airFit.slides.map((s) => s.raise),
    [8, 3],
  )
  assert.deepEqual(
    raised.airFit.slides.map((s) => s.auto),
    [3, 3],
  )
  assert.deepEqual(raised.fanLeads[0].origin, [-37, 12, 38])
  assert.deepEqual(raised.fanLeads[0].fixed, [[-37, 12, 41]])
  assert.equal(raised.size[2], 173)
  assert.deepEqual(raised.zones[2], tower.zones[2])
  assert.equal(build({ count: 1, towerLifts: { west: 11 } }).size[2], 168)
  assert.deepEqual(
    build({ count: 2 }).airFit.slides.map((q) => q.raise),
    [3, 3],
  )
  assert.deepEqual(
    build({ count: 1, dimmSlot: 'E1' }).airFit.slides.map((q) => q.raise),
    [0, 3],
  )
  const reversed = build({ count: 1 }, { ...tower, turns: 2 })
  assert.deepEqual(reversed.airFit.local, [-3, 0, 0])
  assert.deepEqual(
    reversed.airFit.slides.map((q) => q.raise),
    [0, 3],
  )
  const off = build({ count: 1, rotors: [{ owner: 'cooler', host: 'tower', slot: 'west', id: 'off' }] })
  assert.deepEqual(
    off.airFit.slides.map((q) => q.id),
    ['east'],
  )
  assert.equal(off.size[2], 165)
  assert.deepEqual(tower.fanSites[0].center, [-40, 0, 90])
})

test('风扇高度随分享链接往返，换塔后释放，异常数值不进入配置', () => {
  const config = { cooler: 'tower', towerLifts: { west: 8, east: 6 } }
  assert.deepEqual(decode(encode(config).slice(12)), config)
  assert.equal(replace(config, 'cooler', 'tower-2').towerLifts, undefined)
  assert.deepEqual(sanitize({ towerLifts: { east: 3 } }), {})
  assert.equal(
    sanitize({ cooler: 'tower', towerLifts: { a: '3', b: 201, c: -1, d: NaN, constructor: 4 } }).towerLifts,
    undefined,
  )
})

test('仅在相同主板、机箱布局、扣夹抬升量下复用对应的装配测量', () => {
  const product = { _bundle: { version: '1.2' } }
  const pose = (caseProfile, mm) => ({
    board: 'main@1.2',
    chassis: 'shell@1.2',
    caseProfile,
    runs: { 0: { fanLifts: { a: mm, b: mm } } },
  })
  const low = pose('wide', 3),
    other = pose('open', 8),
    high = pose('wide', 8)
  const rows = {
    board: { id: 'main', product },
    chassis: { id: 'shell', product },
    cooler: { product: { coolerSurvey: { ...low, variants: [other, high] } } },
  }
  const tower = { turns: 0, airFit: { slides: ['b', 'a'].map((id) => ({ id, raise: 8 })) } }
  assert.equal(matchingSurvey(rows, 'cooler', 'wide', tower), high)
  assert.equal(matchingSurvey(rows, 'cooler', 'open', tower), other)
  tower.airFit.slides.forEach((s) => {
    s.raise = 3
  })
  assert.equal(matchingSurvey(rows, 'cooler', 'wide', tower).runs, low.runs)
  rows.board.id = 'other'
  assert.equal(matchingSurvey(rows, 'cooler', 'wide', tower), undefined)
})

test('偏置扣具同时平移泵体包络和引线基准，远端冷排及背板不动', () => {
  const zone = { id: 'body', min: [-20, -10, 0], max: [20, 10, 30] }
  const info = {
    contact: [0, 0, 0],
    offset: [0, 0, 15],
    zones: [zone],
    loopLeads: { fixed: [{ at: [0, 20, 2], bootCenter: [0, 22, 2] }] },
    cableVolumes: { fixed: [zone], modules: { cap: [zone] } },
    radiator: { at: [100, 200, 300] },
    mountKits: [
      { sockets: ['AM5'], ids: ['amd'], contact: [0, 5, 0] },
      { sockets: ['LGA1851'], ids: ['intel'], removeILM: true, contact: [0, 0, 0] },
    ],
  }
  const amd = selectMountKit(info, 'AM5').info
  assert.deepEqual(amd.fitHidden, ['intel'])
  assert.deepEqual(amd.offset, [0, -5, 15])
  assert.deepEqual(amd.loopLeads.fixed[0].bootCenter, [0, 17, 2])
  assert.deepEqual(amd.cableVolumes.modules.cap[0].max, [20, 5, 30])
  assert.equal(amd.radiator, info.radiator)
  assert.deepEqual(amd.zones[0].min, [-20, -15, 0])
  assert.deepEqual(selectMountKit(info, 'LGA1851').info.zones[0].min, [-20, -10, 0])
  const ids = ['ILM_BASE', 'ILM', 'ILM_LEVER', 'CPU_BACK', 'socket', 'capacitor'].map((id) => ({ id }))
  assert.deepEqual(retentionParts({}, ids), ['ILM_BASE', 'ILM', 'ILM_LEVER'])
  assert.deepEqual(retentionParts({}, ids.slice(1)), [])
})
