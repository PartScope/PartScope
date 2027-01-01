import type {
  BayInfo,
  RadiatorMount,
  Triple,
  MountedChassis,
  GpuObstruction,
  CaseBay,
  Radiator,
  StoragePosition,
  ChassisInfo,
  Evaluation,
  BuildConfig,
} from '@partscope/fit/types'
import { sku, product, asset, row, chassis as baseChassis } from './fixtures/hardware.ts'
import { required } from './check.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Group, Vector3 } from 'three'
import { inventory } from '@partscope/fit/inventory'
import { evaluate, encode, decode } from '@partscope/fit/selection'
import {
  addDrives,
  availableDriveSlot,
  mismatch,
  rackReason,
  reviseRack,
  storageHidden,
} from '@partscope/fit/storage'
import { plan } from '@partscope/fit/placement'
import { routingSpace } from '@partscope/fit/routing'
import { trayMoves, trayTarget } from '../../../packages/renderer/src/assembly/trays.ts'
import { inspectChassis } from '../../workshop/tools/ps/chassis.ts'

const X: [number, number, number] = [1, 0, 0],
  Y: [number, number, number] = [0, 1, 0],
  Z: [number, number, number] = [0, 0, 1],
  front: [number, number, number] = [0, 0, -1]
const plate: [number, number][] = [
  [-60, -50],
  [-60, 50],
  [60, 50],
  [60, -50],
]
const carrier: NonNullable<RadiatorMount['carrier']> = {
  version: 1,
  sheet: 1,
  travel: [-5, 5],
  headroom: 6,
  profile: [
    [-7, -2],
    [7, -2],
    [7, 2],
    [-7, 2],
  ],
  slots: plate.map((at) => ({ owner: 'roof', at })),
  inspect: [],
  steps: [],
}
const loop: Radiator = {
  span: 360,
  along: X,
  into: Z,
  size: [380, 120, 25],
  center: [0, 0, 12.5],
  at: [0, 0, 0],
  stackDepth: 50,
  parts: ['core'],
  mount: {
    version: 1,
    bore: 3.2,
    depth: 5,
    holes: plate,
    fastener: { major: 3, shaft: 2.9, head: 6, height: 3, insert: 3 },
  },
  hoses: [1, -1].map((s) => ({
    id: s > 0 ? 'in' : 'out',
    from: [s, 0, 0],
    to: [0, s, 0],
    fromAxis: Y,
    toAxis: Z,
    radius: 6,
    length: 300,
  })),
}
const seat = (
  owner: string,
  at: Triple,
  along: Triple,
  normal: Triple,
  hide: string[] = [],
  show: string[] = [],
) => ({ owner, at, along, normal, hide, show })
type CaseFixture = MountedChassis & {
  storage: NonNullable<MountedChassis['storage']>
  mounts: { gpu: { obstructions: GpuObstruction[] }; radiators: RadiatorMount[] }
}
function chassis(): CaseFixture {
  const odd = [1, 2, 3].map<CaseBay>((n) => ({
    id: 'odd' + n,
    owner: 'front',
    label: '外露位 ' + n,
    formats: ['5.25'],
    external: true,
    stack: 'front',
    order: n,
    pitch: 41.3,
    aperture: 41.3,
    bridge: 'open',
    maxDepth: 190,
    maxWidth: 146.78,
    rails: n === 1 ? ['long'] : [],
    placements: {
      '5.25': seat(
        'front',
        [231, 187.9 - (n - 1) * 41.3, 0],
        front,
        Y,
        ['door' + n],
        n === 1 ? ['clip'] : [],
      ),
    },
  }))
  const trays = ['one', 'two'].map<CaseBay>((id, i) => ({
    id,
    owner: id,
    label: '组合盘位 ' + id,
    formats: ['3.5', '2.5'],
    maxHeight: 29,
    placements: {
      '2.5': seat(id, [100, -65 + i * 40, 0], X, Y),
      '3.5': seat(id, [100, -65 + i * 40, 0], X, Y),
    },
  }))
  return {
    ...baseChassis(),
    version: 1,
    layout: 'direct',
    size: [472, 494, 232],
    center: [0, 0, 0],
    manual: 'https://example.org/',
    revision: 'test',
    formats: ['ATX'],
    desc: 'fixture',
    maxAir: 182,
    power: ['ATX'],
    maxPsu: 250,
    maxGpu: 386,
    gpuH: 188,
    gpuD: 90,
    topRad: 360,
    fanSizes: [],
    fanPos: 'roof',
    groups: { ...baseChassis().groups, open: ['panel'], frame: ['panel'], sideBracket: [] },
    storage: { version: 1, bays: [...odd, ...trays] },
    keepouts: [{ owner: 'one', label: '托板', min: [80, -72, -30], max: [120, -70, 30] }],
    mounts: {
      fans: [],
      board: {
        at: [-216, 174, -76],
        holes: [
          [0, 0, -78],
          [10, 0, -78],
          [10, 10, -78],
        ],
        io: { min: [0, 0, 0], max: [1, 1, 1] },
      },
      gpu: {
        at: [-218.5, 13.9, -65.9],
        slots: 7,
        obstructions: [
          { id: 'rack', label: '前组合盘架', owners: ['one', 'two'], length: 279, bays: ['one', 'two'] },
          { id: 'support', label: '支撑柱', owners: ['pillar', 'rest'], width: 153 },
        ],
      },
      psu: { at: [-223, -192, 0], into: X, across: Z },
      radiators: [
        {
          id: 'long',
          label: '顶部 360',
          owner: 'roof',
          size: 360,
          at: [0, 228, 0],
          along: X,
          into: [0, -1, 0],
          fanIds: [],
          carrier,
          hide: ['upper'],
        },
        {
          id: 'free',
          label: '另一个位置',
          owner: 'roof',
          size: 360,
          at: [0, -190, 0],
          along: X,
          into: [0, 1, 0],
          fanIds: [],
          carrier,
        },
      ],
    },
  }
}
const gpu = (id: string, length: number, width: number, radiator?: Radiator) =>
  sku(2, id, { size: [length, width, 40], slots: 2, tgp: 250, radiator })
const face: BayInfo['face'] = { at: [0, 0, 84.35], along: X, normal: Y }
const tray = (id: string, bus: string[], bank: string): BayInfo['trays'][number] => ({
  id,
  bus,
  bank,
  maxHeight: 15,
  heights: [7, 9.5, 15],
  at: [0, 0, 0],
  along: Y,
  normal: [-1, 0, 0],
  travel: 136,
})
const rack = sku(9, 'rack', {
  span: 1,
  output: '2.5',
  width: 146,
  height: 41.2,
  depth: 168.7,
  face,
  trays: [tray('drawer1', ['SATA', 'U.2'], 'nvme'), tray('drawer2', ['SATA', 'SAS'], 'sas')],
  banks: [
    { id: 'nvme', label: '三模', lanes: 4 },
    { id: 'sas', label: 'SAS', lanes: 0 },
  ],
  power: [{ type: 'Molex', count: 1 }],
})
const deep = sku(9, 'deep', { ...rack.rig.info, span: 2, height: 84.1, depth: 250.7 })
const u2 = sku(4, 'u2', { form: 'U.2', height: 15, size: [69.85, 100.3, 15] })
const sata = sku(4, 'sata', { form: 'SATA', height: 7, size: [69.85, 100, 7] })
const cooler = sku(8, 'cooler', { sockets: ['AM5'], size: [90, 90, 42], radiator: loop })
const surface = chassis()
const make = (h: ChassisInfo) =>
  inventory([
    { ...product(7, 'case'), chassis: h },
    rack,
    deep,
    u2,
    sata,
    cooler,
    sku(5, 'tower-fan', { diameter: 120, thickness: 25, pitch: 105 }),
    sku(5, 'slim-fan', { diameter: 120, thickness: 15, pitch: 105 }),
    gpu('edge', 279, 153),
    gpu('long', 279.01, 153),
    gpu('wide', 279, 153.01),
    gpu('both', 386, 188),
    gpu('oversize', 386.01, 187),
    gpu('liquid', 304, 161, loop),
    sku(6, 'psu', { factor: 'ATX', size: [150, 86, 150], watts: 1000, molex: 2 }),
  ])
const index = make(surface)
const config = (c: BuildConfig) => ({ chassis: 'case', ...c })
const run = (c: BuildConfig, custom = index) => evaluate(custom, config(c))
const slot = (r: Evaluation, id: string) =>
  required(
    r.fit.storage.positions.find((p) => p.id === 'case/' + id),
    'Missing bay ' + id,
  )
const adapters = (n = 1, id = 'rack') => [{ id, key: 'a1', slot: 'case/odd' + n }]
const share = (c: BuildConfig) => decode(encode(c).slice('#build/list/'.length))
const hidden = (r: Evaluation) => [...storageHidden(r.fit)].sort()
const error = (r: Evaluation, k: string) => r.issues.find((q) => q.level === 'bad' && q.keys.includes(k))

test('可拆件、受限盘位与实际 owner 一一核对，保留宽度和冷排互斥', () => {
  const ids = 'roof upper front door1 door2 door3 clip panel one two pillar rest'.split(' ')
  const inspect = (h: CaseFixture) => inspectChassis(h, { components: ids.map((id) => ({ id })) })
  const valid = inspect(chassis())
  assert.deepEqual(valid.issues, [])
  assert.ok(valid.body?.storage != null)
  assert.equal(required(valid.body.storage.bays[0]).maxWidth, 146.78)
  assert.deepEqual(valid.body.mounts.gpu.obstructions, surface.mounts.gpu.obstructions)
  for (const patch of [
    { length: 0 },
    { length: 387 },
    { owners: ['not-present'] },
    { owners: ['one', 'one'] },
    { bays: ['one', 'none'] },
    { bays: ['one'] },
    { length: undefined },
    { id: 'support' },
  ]) {
    const h = chassis()
    Object.assign(required(h.mounts.gpu.obstructions[0]), patch)
    assert.ok(inspect(h).issues.length, JSON.stringify(patch))
  }
})

test('固定前壁只扣已装盘的实际厚度，移走盘后恢复卡长，不能拆机箱壁', () => {
  const h = chassis()
  h.maxGpu = 286
  h.mounts.gpu.obstructions = [
    { id: 'ssd-wall', label: '前壁盘位', owners: [], driveDepth: true, bays: ['one'], length: 276 },
  ]
  const db = make(h),
    selected = { gpu: 'edge', drive: 'sata', driveSlot: 'case/one' }
  const a = run(selected, db)
  assert.ok(a.fit.case?.gpuClearance != null)
  assert.equal(a.fit.case.gpuClearance.length, 279)
  assert.equal(a.unplaced.has('gpu'), false)
  const failed = run({ ...selected, gpu: 'long' }, db)
  assert.ok(failed.unplaced.has('gpu'))
  assert.ok(failed.fit.case?.gpuClearance != null)
  assert.equal(failed.fit.case.gpuClearance.removed.length, 0)
  assert.equal(
    required(required(run({ ...selected, gpu: 'long', driveSlot: 'case/two' }, db).fit.case).gpuClearance)
      .length,
    286,
  )
  assert.ok(h.mounts.gpu.obstructions[0] != null)
  assert.equal(h.mounts.gpu.obstructions[0].length, 276)
})

test('含线限高按在位风扇切换，超过限高时不再当作可安装', () => {
  const h = chassis()
  h.mounts.fans = [
    { id: 'top', owner: 'roof', size: 120, pitch: 105, at: [108, 225, 0], into: [0, -1, 0], label: '顶扇' },
  ]
  h.mounts.gpu.heightWithCable = {
    maximum: 165,
    source: h.manual,
    steps: [{ fanSlots: ['top'], limit: 148 }],
  }
  const db = make(h),
    a = run({ gpu: 'edge' }, db)
  assert.ok(a.fit.case?.gpuClearance != null)
  assert.equal(a.fit.case.gpuClearance.heightWithCable, 165)
  const b = run({ gpu: 'edge', fan: 'tower-fan', fanSlot: 'top' }, db)
  assert.ok(b.fit.case?.gpuClearance != null)
  assert.equal(b.fit.case.gpuClearance.heightWithCable, 148)
  assert.ok(b.unplaced.has('gpu'))
})

test('并排侧扇取在位最大厚度，拆一把、拆两把和换薄扇分别重新计算显卡限厚', () => {
  const h = chassis()
  h.gpuD = 60
  h.mounts.fans = ['left', 'right'].map((id, i) => ({
    id,
    owner: 'panel',
    size: 120,
    pitch: 105,
    at: [-80 + i * 120, 60, 109],
    into: front,
    label: '侧扇 ' + id,
    installed: [id + '-stock'],
    installedThickness: 25,
    reducesGpuThickness: true,
  }))
  const db = make(h)
  const check = (config: BuildConfig, expected: number, blocked: boolean) => {
    const r = run({ gpu: 'edge', ...config }, db)
    assert.ok(r.fit.case != null)
    assert.equal(
      required(r.fit.case.metrics.find((m) => m.key === 'gpu' && m.label === '卡厚')).limit,
      expected,
    )
    assert.equal(r.unplaced.has('gpu'), blocked)
  }
  check({}, 35, true)
  check({ removedFans: ['left'] }, 35, true)
  check({ removedFans: ['right'] }, 35, true)
  check({ removedFans: ['left', 'right'] }, 60, false)
  check({ fans: [{ id: 'slim-fan', slot: 'left' }] }, 35, true)
  check({ fans: ['left', 'right'].map((slot) => ({ id: 'slim-fan', slot })) }, 45, false)
})

test('自动冷排选位跳过超长显卡或独占显卡舱的挂位，手动指定则报告冲突', () => {
  const h = chassis()
  assert.ok(h.mounts.radiators[0] != null)
  h.mounts.radiators[0].maxGpuLength = 279
  const db = make(h)
  const loopFor = (c: BuildConfig) => run({ cooler: 'cooler', ...c }, db)
  assert.equal(required(required(loopFor({ gpu: 'edge' }).fit.case).loop).id, 'long')
  assert.equal(required(required(loopFor({ gpu: 'long' }).fit.case).loop).id, 'free')
  const pinned = loopFor({ gpu: 'long', rail: 'long' })
  assert.ok(pinned.unplaced.has('cooler'))
  assert.equal(required(error(pinned, 'cooler')).label, '显卡超出冷排挂位限长')
  assert.ok(h.mounts.radiators[1] != null)
  h.mounts.radiators[1].maxGpuLength = 0
  const emptyOnly = run({ gpu: 'edge', cooler: 'cooler', rail: 'free' }, make(h))
  assert.equal(required(error(emptyOnly, 'cooler')).label, '冷排占用显卡舱')
  assert.equal(required(required(run({ cooler: 'cooler', rail: 'free' }, make(h)).fit.case).loop).id, 'free')
})

test('底置电源与显卡有净空，真正侵入任一侧仍拒绝安装', () => {
  const c = { psu: 'psu', gpu: 'edge' },
    low = run(c)
  assert.ok(!low.unplaced.has('psu'))
  assert.ok(low.fit.case != null)
  assert.equal(low.fit.case.gpuPsuGap, 122.9)
  assert.equal(low.fit.case.cableGap, undefined)
  for (const y of [-69.1, -69.09, 56.89, 56.9]) {
    const h = chassis()
    h.mounts.psu.at[1] = y
    const r = run(c, make(h))
    assert.equal(r.unplaced.has('psu'), y > -69.1 && y < 56.9, String(y))
  }
})

test('冷排和风扇拆下的盘托不再可选，有硬盘时保留托架和硬盘', () => {
  const h = chassis()
  assert.ok(h.mounts.radiators[0] != null)
  h.mounts.radiators[0].hide = ['one']
  h.mounts.fans = [
    {
      id: 'top',
      owner: 'roof',
      size: 120,
      pitch: 105,
      hide: ['one'],
      at: [120, 225, 0],
      into: [0, -1, 0],
      label: '前扇',
    },
  ]
  const db = make(h)
  for (const [key, config] of [
    ['cooler', { cooler: 'cooler', rail: 'long' }],
    ['fan', { fan: 'tower-fan', fanSlot: 'top' }],
  ] as const) {
    const air = run(config, db)
    assert.ok(slot(air, 'one').disabled)
    assert.ok(!slot(air, 'two').disabled)
    const busy = run({ ...config, drive: 'sata', driveSlot: 'case/one' }, db)
    assert.ok(key != null)
    assert.ok(busy.unplaced.has(key))
    assert.equal(slot(busy, 'one').taken, 'system')
    assert.ok(!slot(busy, 'one').disabled)
    assert.ok(!run({ ...config, drive: 'sata', driveSlot: 'case/two' }, db).unplaced.has(key))
  }
  h.mounts.radiators[0].retain = ['one']
  assert.ok(!slot(run({ cooler: 'cooler', rail: 'long' }, make(h)), 'one').disabled)
})
test('整排共用扇孔与冷排实际长度分别判定，已装盘笼优先于冲突的单扇或扇组', () => {
  const h = chassis(),
    top = h.storage.bays[0]
  assert.ok(top != null)
  top.fanSlots = ['front-fan']
  h.mounts.fans = ['front-fan', 'rear-fan'].map((id, i) => ({
    id,
    owner: 'roof',
    size: 120,
    pitch: 105,
    at: [120 - 240 * i, 225, 0],
    into: [0, -1, 0],
    label: i ? '后扇' : '前扇',
  }))
  for (const rail of h.mounts.radiators) rail.fanIds = ['front-fan', 'rear-fan']
  const custom = make(h)
  const looped = (rail: string) => run({ adapters: adapters(), cooler: 'cooler', rail }, custom)
  assert.ok(looped('long').unplaced.has('cooler'))
  assert.ok(!looped('free').unplaced.has('cooler'))
  const c = { fan: 'tower-fan' },
    f = run(c, custom)
  assert.equal(slot(f, 'odd1').blocked, 'front-fan')
  assert.ok(!slot(f, 'odd2').disabled)
  assert.ok(!slot(run({ ...c, fanSlot: 'bad' }, custom), 'odd1').disabled)
  const keep = { ...c, adapters: adapters(), drive: 'u2', driveSlot: 'rack/a1/1' }
  const blocked = run(keep, custom)
  assert.ok(blocked.unplaced.has('fan'))
  assert.ok(blocked.fit.storage.units[0] != null)
  assert.equal(blocked.fit.storage.units[0].position, keep.driveSlot)
  assert.equal(error(blocked, 'fan')?.jump, 'bay')
  const pair = run({ ...keep, fans: h.mounts.fans.map((s) => ({ id: c.fan, slot: s.id })) }, custom)
  assert.ok(pair.fit.case != null)
  assert.deepEqual(
    pair.fit.case.fans.map((s) => s.id),
    ['rear-fan'],
  )
  assert.ok(!pair.unplaced.has('fan'))
  assert.equal(slot(pair, 'odd1').taken, 'a1')
  delete top.rails
  assert.ok(run({ adapters: adapters(), cooler: 'cooler', rail: 'free' }, make(h)).unplaced.has('cooler'))
})

test('长、宽独立处理，临界等值保留，超出最终限值不拆件，拆卡后盘位与走线障碍复原', () => {
  for (const [gpu, remove, max] of [
    ['edge', [], [279, 153]],
    ['long', ['one', 'two'], [386, 153]],
    ['wide', ['pillar', 'rest'], [279, 188]],
    ['both', ['one', 'two', 'pillar', 'rest'], [386, 188]],
    ['oversize', [], [279, 153]],
    [undefined, [], []],
  ] as const) {
    const c = config({ gpu }),
      r = run(c),
      layout = plan(r, { chassis: asset() }, c)
    assert.deepEqual(hidden(r), ['clip', ...remove].sort())
    assert.equal(r.unplaced.has('gpu'), gpu === 'oversize')
    assert.ok(r.fit.case != null)
    assert.deepEqual(
      r.fit.case.metrics
        .filter((v) => v.key === 'gpu')
        .slice(0, 2)
        .map((v) => v.limit),
      max,
    )
    assert.ok(remove != null)
    assert.equal(!!slot(r, 'one').disabled, new Set<string>(remove).has('one'))
    assert.equal(!!slot(r, 'two').disabled, new Set<string>(remove).has('two'))
    assert.equal(
      routingSpace(r, layout).obstacles.some((b) => b.label === '托板'),
      !new Set<string>(remove).has('one'),
    )
    if (new Set<string>(remove).has('one'))
      assert.equal(addDrives(c, r.fit.storage, row(index, 'drive', 'u2'), ['case/one']), c)
  }
})

test('保留系统盘、扩展盘和已有转接架，冲突显卡暂不装入，清单分享后仍可复核', () => {
  for (const [choice, key] of [
    [{ drive: 'u2', driveSlot: 'case/one' }, 'drive'],
    [{ disks: [{ key: 'd1', id: 'sata', slot: 'case/two' }] }, 'second'],
    [
      {
        adapters: [{ key: 'a1', id: 'single25', slot: 'case/two' }],
        disks: [{ key: 'd1', id: 'sata', slot: 'rack/a1/1' }],
      },
      'second',
    ],
  ] satisfies [BuildConfig, string][]) {
    const c = required(share(config({ gpu: 'both', ...choice }))),
      r = run(c)
    assert.ok(r.unplaced.has('gpu'))
    assert.ok(key != null)
    assert.match(required(error(r, key)).text, /279 mm/)
    assert.equal(r.fit.gpuMargin, -107)
    assert.deepEqual(hidden(r), ['clip'])
    assert.ok(c != null)
    assert.ok(r.fit.storage.units[0] != null)
    assert.equal(r.fit.storage.units[0].position, c.driveSlot || required(required(c.disks)[0]).slot)
    assert.ok(!run({ ...c, gpu: 'edge' }).unplaced.has('gpu'))
  }
})

test('先装长显卡后添加硬盘只使用剩余托架，没有空位时保留清单', () => {
  const occupied = run({ gpu: 'long' })
  assert.equal(availableDriveSlot(occupied.fit.storage, u2.rig.info), 'pending')
  assert.equal(availableDriveSlot(occupied.fit.storage, { form: 'M.2' }), undefined)
  const c = { gpu: 'long', adapters: adapters() }
  const r = run(c)
  assert.equal(availableDriveSlot(r.fit.storage, u2.rig.info), 'rack/a1/1')
  const docked = run({ ...c, drive: 'u2', driveSlot: 'rack/a1/1' })
  assert.equal(availableDriveSlot(docked.fit.storage, u2.rig.info), 'pending')
  assert.equal(availableDriveSlot(docked.fit.storage, u2.rig.info, 'system'), 'rack/a1/1')
  assert.equal(availableDriveSlot(docked.fit.storage, sata.rig.info), 'rack/a1/2')
  assert.ok(!run({ ...c, drive: 'u2', driveSlot: 'pending' }).unplaced.has('gpu'))
})

test('只有盘型缺少厚度、端部基准或者限深所需的尺寸时，托架不虚报已定位', () => {
  const bay = required(run({ adapters: adapters() }).fit.storage.positions.find((b) => b.id === 'rack/a1/1'))
  assert.match(required(mismatch(bay, { form: 'U.2' })), /盘厚/)
  assert.match(required(mismatch({ ...bay, maxDepth: 110 }, { form: 'U.2', height: 15 })), /盘深/)
  assert.ok(bay != null)
  const slot: StoragePosition = {
    ...bay,
    formats: ['E1.S'],
    bus: ['E1.S'],
    tray: { ...required(bay.tray), dock: [1, 2, 3] },
  }
  assert.match(required(mismatch(slot, { form: 'E1.S', height: 15 })), /盘端/)
})

test('两套冷排按实装位置锁定盘位，拆换、无效行程及双排争位不留下幽灵封锁', () => {
  const r = run({ cooler: 'cooler', rail: 'free', gpu: 'liquid' })
  assert.ok(r.fit.case != null)
  assert.equal(r.fit.case.gpuLoop?.id, 'long')
  assert.equal(slot(r, 'odd1').blockedBy, 'gpu')
  assert.ok(!slot(r, 'odd2').disabled)
  const cpu = run({ cooler: 'cooler', rail: 'long' })
  assert.equal(slot(cpu, 'odd1').blockedBy, 'cooler')
  assert.match(
    required(rackReason(slot(cpu, 'odd1'), cpu.fit.storage.catalog[0], cpu.fit.storage.positions)),
    /顶部 360/,
  )
  const contested = run({ cooler: 'cooler', rail: 'free', gpu: 'liquid', gpuRail: 'free' })
  assert.ok(contested.unplaced.has('gpu'))
  assert.deepEqual(hidden(contested), ['clip'])
  assert.ok(!slot(contested, 'odd1').disabled)
  for (const c of [
    { gpu: 'liquid', gpuRail: 'old' },
    { gpu: 'liquid', gpuRailOffset: 25 },
    { cooler: 'cooler', railOffset: -26 },
    {},
  ]) {
    const idle = run(c)
    assert.ok(!slot(idle, 'odd1').disabled)
    assert.deepEqual(hidden(idle), ['clip'])
  }
})

test('默认可共存的冷排前移碰到机尾时双向拒绝，保留滑轨供回退', () => {
  const h = chassis()
  assert.ok(h.storage.bays[0] != null)
  h.storage.bays[0].rails = []
  assert.ok(h.mounts.radiators[0] != null)
  h.mounts.radiators[0].at[0] = -129
  const custom = make(h)
  const kit = { cooler: 'cooler', rail: 'long', adapters: adapters() }
  // Tank edge 61 + slide. The carrier starts at 231 - 168.7 = 62.3.
  for (const slide of [0, 1.3, 1.31, 5, -1]) {
    const r = run({ ...kit, railOffset: slide }, custom)
    assert.equal(r.unplaced.has('cooler'), slide > 1.3)
    assert.ok(r.fit.case?.loop != null)
    assert.equal(r.fit.case.loop.fixture.slide, slide)
    assert.ok(r.fit.storage.adapters[0] != null)
    assert.equal(required(required(r.fit.storage.adapters[0]?.place).at)[0], 231)
    assert.deepEqual(hidden(r), ['door1'])
    const idle = run({ ...kit, railOffset: slide, adapters: [] }, custom)
    const state = idle.fit.storage,
      spec = state.catalog.find((a) => a.id === 'rack')
    const reason = rackReason(slot(idle, 'odd1'), spec, state.positions)
    assert.equal(!!reason, slide > 1.3)
    if (slide > 1.3) assert.match(required(reason), /包络相交/)
    assert.equal(rackReason(slot(idle, 'odd2'), spec, state.positions), undefined)
  }
})

test('装盘优先，冲突顶排不会吞盘；移动整架后重用原托盘，移除整架后不自动挂回新笼', () => {
  const c = config({
    cooler: 'cooler',
    rail: 'long',
    adapters: adapters(),
    drive: 'u2',
    driveSlot: 'rack/a1/1',
  })
  const r = run(c)
  assert.ok(r.unplaced.has('cooler'))
  assert.match(required(error(r, 'bay')).text, /外露位 1/)
  assert.ok(r.fit.storage.units[0] != null)
  assert.equal(r.fit.storage.units[0].position, c.driveSlot)
  assert.deepEqual(hidden(r), ['door1'])
  const moved = reviseRack(c, 'a1', { id: 'rack', slot: 'case/odd2' }),
    next = run(moved)
  assert.ok(!next.unplaced.has('cooler'))
  assert.deepEqual(hidden(next), ['clip', 'door2'])
  assert.ok(next.fit.storage.units[0] != null)
  assert.equal(next.fit.storage.units[0].position, c.driveSlot)
  const renewed = reviseRack(reviseRack(moved, 'a1', null), null, { id: 'rack', slot: 'case/odd2' })
  assert.equal(renewed.driveSlot, 'pending')
  assert.equal(required(run(renewed).fit.storage.units[0]).position, undefined)
})

test('连续双位核对所有开口尺寸、同轴、节距、末格冲突与下方预留的控制器', () => {
  const state = run({}).fit.storage,
    spec = state.catalog.find((r) => r.id === 'deep')
  const base = state.positions.filter((p) => p.external)
  assert.ok(base[0] != null)
  assert.match(required(rackReason(base[0], spec, base)), /190.*250\.7/)
  assert.ok(base[2] != null)
  assert.match(required(rackReason(base[2], spec, base)), /连续 2/)
  const pair = base.slice(0, 2).map((p) => ({ ...p, maxDepth: 260 }))
  assert.ok(pair[0] && pair[1] && spec)
  assert.match(required(rackReason(pair[0], spec, pair)), /82\.6.*84\.1/)
  const slim = { ...spec, height: 82.6 }
  assert.equal(rackReason(pair[0], slim, pair), undefined)
  for (const patch of [
    { bridge: 'fixed' },
    { maxWidth: 145.99 },
    { pitch: 42 },
    { disabled: '散热排' },
    { taken: 'a3', by: '架' },
    { placements: { '5.25': seat('front', [230, 146.6, 0], front, Y) } },
  ]) {
    assert.ok(rackReason(pair[0], slim, [pair[0], { ...pair[1], ...patch }]))
  }
  const h = chassis()
  for (const b of h.storage.bays.filter((b) => b.external)) {
    b.maxDepth = 260
    b.aperture = 42.8
  }
  assert.ok(h.storage.bays[1] != null)
  h.storage.bays[1].rails = ['long']
  const r = run({ cooler: 'cooler', adapters: adapters(1, 'deep') }, make(h))
  assert.ok(r.unplaced.has('cooler'))
  assert.ok(r.fit.storage.adapters[0] != null)
  assert.deepEqual(r.fit.storage.adapters[0].slots, ['case/odd1', 'case/odd2'])
  assert.deepEqual(hidden(r), ['door1', 'door2'])
})

test('相邻单格按两架实际高度计算，正常 0.10 mm 余量提示，过密时不占用第二格', () => {
  const c = { adapters: [...adapters(), { id: 'rack', key: 'a2', slot: 'case/odd2' }] }
  const s = run(c).fit.storage
  assert.ok(s.adapters[1] != null)
  assert.equal(s.adapters[1].frontGap, 0.1)
  assert.ok(s.adapters[1].install != null)
  assert.match(s.adapters[1].install, /装配公差/)
  const h = chassis()
  for (const b of h.storage.bays.filter((b) => b.external)) {
    b.pitch = 41
    const placement = required(b.placements?.['5.25'])
    placement.at[1] = 180 - 41 * (required(b.order) - 1)
  }
  const r = run(c, make(h))
  assert.ok(r.fit.storage.adapters[1]?.reason != null)
  assert.match(r.fit.storage.adapters[1].reason, /高度重叠 0\.2/)
  assert.equal(slot(r, 'odd2').taken, undefined)
  assert.deepEqual(hidden(r), ['door1'])
})

test('三模分区与 SAS 分区独立；真实背板与规格笼共享同一组电源端子', () => {
  const c = config({
    psu: 'psu',
    adapters: [...adapters(), { id: 'cage4', slot: 'case/odd2', key: 'a2' }],
    disks: [
      { id: 'u2', key: 'd1', slot: 'rack/a1/1' },
      { id: 'sata', key: 'd2', slot: 'rack/a1/2' },
    ],
  })
  const r = run(c),
    state = r.fit.storage
  assert.deepEqual(
    state.banks.map((b) => b.lanes),
    [4, 0],
  )
  assert.match(
    required(
      mismatch(
        state.positions.find((b) => b.id === 'rack/a1/2'),
        u2.rig.info,
      ),
    ),
    /不能直连/,
  )
  assert.deepEqual(state.budget, [{ label: '大 4 针供电', used: 3, max: 2, level: 'bad' }])
})

test('分解与合拢时有盘托架沿本架正面移动，空托盘、另一实例和背板不跟随', () => {
  const c = config({
    adapters: [...adapters(), { id: 'rack', slot: 'case/odd2', key: 'a2' }],
    drive: 'u2',
    driveSlot: 'rack/a1/1',
  })
  const r = run(c),
    layout = plan(r, { chassis: asset(), 'bay@a1': asset(), 'bay@a2': asset(), drive: asset() }, c)
  assert.ok(layout.plan.drive != null)
  const [one, two] = required(layout.plan.bay),
    disk = layout.plan.drive[0]
  assert.ok(one?.shift && one.rot && one.center && one.datum && two)
  assert.ok(!two.trays)
  assert.ok(one.shift.distanceTo(new Vector3(176.7, 0, 0)) < 1e-6)
  assert.ok(disk?.shift != null)
  assert.ok(disk.shift.distanceTo(new Vector3(312.7, 0, 0)) < 1e-6)
  const wrap = new Group(),
    glb = new Group(),
    loaded = new Group(),
    blank = new Group(),
    led = new Group()
  glb.scale.setScalar(1000)
  wrap.quaternion.copy(one.rot)
  wrap.position.copy(one.center)
  glb.position.copy(one.datum).negate()
  wrap.add(glb)
  loaded.userData.partscopeId = 'drawer1'
  blank.userData.partscopeId = 'drawer2'
  loaded.add(led)
  glb.add(loaded, blank)
  assert.equal(trayTarget(r.fit.storage, 'a1', led), 'drive')
  assert.deepEqual(trayTarget(r.fit.storage, 'a2', led), { role: 'second', rack: 'a2', seat: 'rack/a2/1' })
  assert.equal(trayTarget(r.fit.storage, 'a1', glb), undefined)
  const populated = run({ ...c, disks: [{ key: 'd1', slot: 'rack/a2/1', id: 'u2' }] })
  assert.deepEqual(trayTarget(populated.fit.storage, 'a2', led), { role: 'second', slot: 'd1' })
  const move = trayMoves(wrap, one.trays)
  assert.equal(move.length, 1)
  const world = (node: Group) => node.getWorldPosition(new Vector3())
  const fixed = world(blank),
    origin = world(led),
    m = required(move[0])
  for (const fraction of [0, 0.25, 0.5, 0.75, 1, 0]) {
    m.node.position.copy(m.origin).addScaledVector(m.delta, fraction)
    assert.ok(world(led).distanceTo(origin.clone().addScaledVector(new Vector3(136, 0, 0), fraction)) < 1e-6)
    assert.ok(world(blank).distanceTo(fixed) < 1e-6)
  }
  const bodies = routingSpace(r, layout).obstacles.filter((b) => required(b.label).startsWith('光驱扩展'))
  assert.equal(bodies.length, 2)
  assert.ok(Math.abs(required(bodies[0]).min[0] - 62.3) < 1e-6)
  assert.ok(Math.abs(required(bodies[0]).max[0] - 231) < 1e-6)
})
