import { chassis, product as fixtureProduct } from './fixtures/hardware.ts'
import type {
  BoardInfo,
  ModelProfile,
  ModelData,
  Bounds,
  FanSite,
  CoolerInfo,
  CoolerSurvey,
  SelectedRows,
  BuildConfig,
} from '@partscope/fit/types'
import { required } from './check.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Box3, Group, Vector3 } from 'three'
import { boardFrame } from '@partscope/fit/placement'
import { packageTurn, packageXY, retentionParts } from '@partscope/fit/cpu-seat'
import { selectMountKit } from '@partscope/fit/cooling'
import { towerLayout } from '../../../packages/fit/src/air-layout.ts'
import { decode, encode, replace, sanitize } from '@partscope/fit/selection'
import { matchingSurvey } from '@partscope/fit/case-fit'
import { translateParts } from '../../../packages/renderer/src/assembly/flow.ts'

test('载架偏离触点中心时仍以触面和规定转角定位，旧版 90° 兼容', () => {
  assert.equal(
    packageTurn({ socket: 'sTR5', w: 305, h: 330, rules: { frame: {}, rotatePackage: true } }),
    Math.PI / 2,
  )
  assert.equal(
    packageTurn({
      socket: 'sTR5',
      w: 305,
      h: 330,
      rules: { frame: {}, rotatePackage: true, packageTurnDeg: 0 },
    }),
    0,
  )
  assert.equal(
    packageTurn({ socket: 'sTR5', w: 305, h: 330, rules: { frame: {}, packageTurnDeg: 270 } }),
    1.5 * Math.PI,
  )
  const bounds = new Box3(new Vector3(-35, -44, 0), new Vector3(35, 44, 4))
  assert.deepEqual(packageXY({ contactXY: [8.09, 0] }, bounds), [8.09, 0])
  assert.deepEqual(packageXY({}, bounds), [0, 0])
  assert.throws(() => packageXY({ contactXY: [35.01, 0] }, bounds), /触点中心/)
})

test('独立移动的 M.2 锁扣按标称档位切换，原点、散热片和套筒不平移', () => {
  const slot: NonNullable<ModelProfile['drives']>[number] = {
    name: 'M2_A',
    origin: [89, 88, 2],
    axis: [0, -1],
    postLength: 80,
    cover: 'lid',
    coverParts: ['pad'],
    hideByLength: { 110: ['q80'] },
    moveByLength: { 42: ['q80', 'tab'], 60: ['q80'] },
  }
  const data: ModelData = {
    dimensions: { width: 245, height: 305 },
    components: [{ id: 'PCB', center: [122, 152, 0], size: [244, 304, 1.6] }],
  }
  const frame = boardFrame(
    { profile: { drives: [slot] }, data },
    { socket: 'sTR5', w: 244, h: 304, rules: { frame: { turns: 1 } } },
  )
  const normal = frame.drive('M2_A', 2280),
    short = frame.drive('M2_A', '22x42 mm')
  assert.ok(normal != null)
  assert.equal(normal.move, undefined)
  assert.deepEqual(normal.coverParts, ['pad'])
  assert.deepEqual(required(frame.drive('M2_A', 22110)).coverParts, ['pad', 'q80'])
  assert.equal(required(frame.drive('M2_A', 'M.2 2260')?.move).delta[1], -20)
  assert.ok(short?.center != null)
  assert.ok(normal.center != null)
  assert.ok(short.center.equals(normal.center))
  assert.ok(short.move != null)
  assert.equal(short.move.delta[1], -38)
  const wrap = new Group(),
    scaled = new Group(),
    q = new Group(),
    tab = new Group()
  wrap.add(scaled)
  scaled.scale.setScalar(1000)
  scaled.add(q)
  q.add(tab)
  const undo: Parameters<typeof translateParts>[2] = []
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
  required(undo[0]).base.decompose(q.position, q.quaternion, q.scale)
  assert.equal(tab.getWorldPosition(new Vector3()).length(), 0)
})

test('双塔外侧风扇只给实际装入的内存让位，固定柱不跟随散热器偏移', () => {
  const board: BoardInfo = {
    socket: 'sTR5',
    w: 305,
    h: 330,
    mount: { outliers: [], cpu: { min: [40, -60, 1], max: [60, -40, 9] } },
    one: ['A1'],
    two: ['A1', 'E1'],
    rules: {
      frame: {
        seats: { A1: { at: [10, 50, 5], axis: [0, -1, 0] }, E1: { at: [90, 50, 5], axis: [0, -1, 0] } },
      },
    },
  }
  const context = { board, memory: { type: 'DDR5', height: 31.25, gb: 32, width: 133, thickness: 4 } }
  const zone = (id: string, x: number): Bounds & { id: string } => ({
    id,
    min: [x - 8, -65, 28],
    max: [x + 8, 65, 165],
  })
  const sites = ['west', 'east'].map((id, i): FanSite => ({
    id,
    label: id,
    size: 140,
    pitch: 124.5,
    mount: 'wire',
    stockThickness: 16,
    at: [i ? 32 : -48, 0, 90],
    into: [1, 0, 0],
    up: [0, 0, 1],
    flow: [1, 0, 0],
    fanParts: [id],
    clipParts: [id + '-wire'],
    fanZones: [id],
    center: [i ? 40 : -40, 0, 90],
    heightAdjust: { source: 'https://example.org/lift', min: 0, max: 10, step: 1, ramBase: 28.5 },
  }))
  const tower: CoolerInfo & Required<Pick<CoolerInfo, 'fanSites' | 'zones'>> = {
    sockets: ['sTR5'],
    size: [150, 150, 165],
    mountPositions: [
      { id: 'normal', offset: [0, 0, 0] },
      { id: 'plus3', offset: [3, 0, 0], fixed: ['post'], fixedZones: ['post'] },
    ],
    fanSites: sites,
    fanLeads: [{ id: 'west', axis: [0, 0, 1], radius: 1.5, origin: [-40, 12, 30], fixed: [[-40, 12, 33]] }],
    zones: [zone('west', -40), zone('east', 40), zone('post', 0)],
  }
  const build = (config: BuildConfig, t: CoolerInfo = tower) =>
    towerLayout(t, 'sTR5', 31.25, { cooler: 'tower', coolerPosition: 'plus3', ...config }, context)
  const single = build({ count: 1 })
  assert.ok(single.airFit != null)
  assert.deepEqual(
    single.airFit.slides.map((q) => q.raise),
    [3, 0],
  )
  assert.ok(single.fanSites != null)
  assert.deepEqual(
    single.fanSites.map((q) => q.center),
    [
      [-37, 0, 93],
      [43, 0, 90],
    ],
  )
  assert.ok(single.fanLeads != null)
  assert.deepEqual(required(single.fanLeads[0]).fixed, [[-37, 12, 36]])
  assert.ok(single.zones != null)
  assert.deepEqual(single.zones[2], tower.zones[2])
  assert.equal(single.size[2], 168)
  const raised = build({ count: 2, towerLifts: { west: 7.5, east: 1 } })
  assert.ok(raised.airFit != null)
  assert.deepEqual(
    raised.airFit.slides.map((s) => s.raise),
    [8, 3],
  )
  assert.deepEqual(
    raised.airFit.slides.map((s) => s.auto),
    [3, 3],
  )
  assert.ok(raised.fanLeads != null)
  assert.deepEqual(required(raised.fanLeads[0]).origin, [-37, 12, 38])
  assert.deepEqual(required(raised.fanLeads[0]).fixed, [[-37, 12, 41]])
  assert.equal(raised.size[2], 173)
  assert.ok(raised.zones != null)
  assert.deepEqual(raised.zones[2], tower.zones[2])
  assert.equal(build({ count: 1, towerLifts: { west: 11 } }).size[2], 168)
  assert.deepEqual(
    required(build({ count: 2 }).airFit).slides.map((q) => q.raise),
    [3, 3],
  )
  assert.deepEqual(
    required(build({ count: 1, dimmSlot: 'E1' }).airFit).slides.map((q) => q.raise),
    [0, 3],
  )
  const reversed = build({ count: 1 }, { ...tower, turns: 2 })
  assert.ok(reversed.airFit != null)
  assert.deepEqual(reversed.airFit.local, [-3, 0, 0])
  assert.deepEqual(
    reversed.airFit.slides.map((q) => q.raise),
    [0, 3],
  )
  const off = build({ count: 1, rotors: [{ owner: 'cooler', host: 'tower', slot: 'west', id: 'off' }] })
  assert.ok(off.airFit != null)
  assert.deepEqual(
    off.airFit.slides.map((q) => q.id),
    ['east'],
  )
  assert.equal(off.size[2], 165)
  assert.ok(tower.fanSites[0] != null)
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
  const product = (id: string, type: number) => ({
    ...fixtureProduct(type, id),
    _bundle: { version: '1.2', source: 'fixture' },
  })
  const pose = (caseProfile: string, mm: number): CoolerSurvey => ({
    board: 'main@1.2',
    chassis: 'shell@1.2',
    caseProfile,
    runs: {
      0: {
        offset: [0, 0, 0],
        bracketRemoved: false,
        board: [],
        extension: [],
        chassis: [],
        fanLifts: { a: mm, b: mm },
      },
    },
  })
  const low = pose('wide', 3),
    other = pose('open', 8),
    high = pose('wide', 8)
  const tower: CoolerInfo & Required<Pick<CoolerInfo, 'airFit'>> = {
    size: [155, 145, 165],
    sockets: ['sTR5'],
    turns: 0,
    airFit: {
      local: [0, 0, 0],
      fixed: [],
      positions: [],
      offset: [0, 0, 0],
      slides: ['b', 'a'].map((id) => ({
        id,
        label: id,
        raise: 8,
        lift: [0, 0, 1],
        parts: [id],
        auto: 8,
        step: 1,
        max: 12,
        base: 28,
        need: 8,
        shift: [0, 0, 8],
      })),
    },
  }
  const rows = {
    board: {
      role: 'board',
      id: 'main',
      name: 'Main',
      brand: 'Test',
      info: { socket: 'sTR5', w: 305, h: 330 },
      product: product('main', 0),
    },
    chassis: {
      role: 'chassis',
      id: 'shell',
      name: 'Shell',
      brand: 'Test',
      info: chassis(),
      product: product('shell', 7),
    },
    cooler: {
      role: 'cooler',
      id: 'tower',
      name: 'Tower',
      brand: 'Test',
      info: tower,
      product: { ...product('tower', 8), coolerSurvey: { ...low, variants: [other, high] } },
    },
  } satisfies SelectedRows
  assert.equal(matchingSurvey(rows, 'cooler', 'wide', tower), high)
  assert.equal(matchingSurvey(rows, 'cooler', 'open', tower), other)
  tower.airFit.slides.forEach((s) => {
    s.raise = 3
  })
  assert.equal(required(matchingSurvey(rows, 'cooler', 'wide', tower)).runs, low.runs)
  rows.board.id = 'other'
  assert.equal(matchingSurvey(rows, 'cooler', 'wide', tower), undefined)
})

test('偏置扣具同时平移泵体包络和引线基准，远端冷排及背板不动', () => {
  const zone: Bounds & { id: string } = { id: 'body', min: [-20, -10, 0], max: [20, 10, 30] }
  const info: CoolerInfo = {
    size: [40, 20, 30],
    sockets: ['AM5', 'LGA1851'],
    contact: [0, 0, 0],
    offset: [0, 0, 15],
    zones: [zone],
    loopLeads: {
      version: 1,
      fixed: [
        {
          id: 'pump',
          axis: [0, 1, 0],
          usage: 'pump',
          location: 'Pump',
          radius: 1.8,
          at: [0, 20, 2],
          bootCenter: [0, 22, 2],
        },
      ],
    },
    cableVolumes: { version: 1, zone: 'body', fixed: [zone], modules: { cap: [zone] } },
    radiator: { at: [100, 200, 300] },
    mountKits: [
      { sockets: ['AM5'], ids: ['amd'], contact: [0, 5, 0] },
      { sockets: ['LGA1851'], ids: ['intel'], replaceILM: true, contact: [0, 0, 0] },
    ],
  }
  const amd = selectMountKit(info, 'AM5').info
  assert.deepEqual(amd.fitHidden, ['intel'])
  assert.deepEqual(amd.offset, [0, -5, 15])
  assert.ok(amd.loopLeads != null)
  assert.deepEqual(required(amd.loopLeads.fixed[0]).bootCenter, [0, 17, 2])
  assert.ok(amd.cableVolumes != null)
  assert.deepEqual(required(required(amd.cableVolumes.modules.cap)[0]).max, [20, 5, 30])
  assert.equal(amd.radiator, info.radiator)
  assert.ok(amd.zones != null)
  assert.deepEqual(required(amd.zones[0]).min, [-20, -15, 0])
  assert.deepEqual(required(required(selectMountKit(info, 'LGA1851').info.zones)[0]).min, [-20, -10, 0])
  const ids = ['ILM_BASE', 'ILM', 'ILM_LEVER', 'CPU_BACK', 'socket', 'capacitor'].map((id) => ({ id }))
  assert.deepEqual(retentionParts({}, ids), ['ILM_BASE', 'ILM', 'ILM_LEVER'])
  assert.deepEqual(retentionParts({}, ids.slice(1)), [])
})
