import { required } from './assertions.ts'
import type {
  Evaluation,
  AssemblyAssets,
  AssemblyAsset,
  BuildConfig,
  RigFields,
  HardwareProduct,
  GpuInfo,
  RiserSpec,
  ExpansionSlot,
  SlotSeat,
} from '@partscope/fit/types'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { removableOwners } from '../engine/stock/fit-asset.ts'
import { inspectChassis } from '../tools/ps/chassis.ts'
import { inventory } from '@partscope/fit/inventory'
import { evaluate, sanitize, encode, decode, replace } from '@partscope/fit/selection'
import { caseMatrices, plan } from '@partscope/fit/placement'
import { riserOverlaps, riserOwners } from '@partscope/fit/riser'
import { powerLines, routingSpace } from '@partscope/fit/routing'
import { caseGauges } from '@partscope/renderer/assembly/gauge'

// Synthetic millimetre fixture. Both cards and mounts are deliberately
// asymmetric. A direct +90° turn or a centred bounding box cannot pass.
const unit: [number, number, number] = [1, 0, 0],
  down: [number, number, number] = [0, -1, 0],
  zero: [number, number, number] = [0, 0, 0]
const hardware = [
  'tray',
  'side',
  'back',
  'seat',
  'host',
  'lock',
  'post',
  'short',
  'long',
  'one',
  'two',
  'three',
]
const owners = { components: hardware.map((id) => ({ id })) }
const rawShell = {
  version: 1,
  layout: 'riser',
  revision: 'fixture',
  center: zero,
  size: [360, 260, 150],
  formats: ['Mini-ITX'],
  maxAir: 55,
  maxGpu: 320,
  gpuH: 150,
  gpuD: 61,
  power: ['SFX'],
  maxPsu: 130,
  fanSizes: [],
  fanPos: '无',
  topRad: 0,
  desc: '转接测试',
  manual: 'https://example.org/fixture',
  sideInnerZ: { positive: 70, negative: -70 },
  groups: { open: ['side'], back: ['back'], frame: ['side', 'back'] },
  keepouts: [
    { owner: 'seat', label: '插座', min: [-110, 45, -20], max: [-40, 52, -16] },
    { owner: 'short', label: '内侧排线', min: [-90, 10, -4], max: [-70, 20, -3] },
    { owner: 'long', label: '外侧排线', min: [-90, 10, -6], max: [-70, 20, -5] },
  ],
  mounts: {
    board: {
      at: [-160, 60, 5],
      holes: [
        [-150, 50, 3],
        [-10, 50, 3],
        [-150, -100, 3],
        [-10, -100, 3],
      ],
      owner: 'tray',
      io: { min: [-164, -88, 5], max: [-161, 55, 50] },
    },
    gpu: {
      at: [-160, 45, -9],
      slots: 3,
      covers: [['one'], ['two'], ['three']],
      riser: {
        owner: 'seat',
        at: [-73, 45, -13],
        along: unit,
        up: down,
        gen: 5,
        lanes: 16,
        host: { owner: 'host', at: [-73, -104, 10] },
        positions: [
          { id: 'normal', label: '原位', firstSlot: 0, offset: zero, show: ['short'] },
          {
            id: 'outer',
            label: '外移',
            firstSlot: 1,
            offset: [0, 0, -20],
            show: ['long', 'post'],
            hide: ['short'],
            moves: [{ ids: ['seat', 'lock'], translation: [0, 0, -20] }],
          },
        ],
      },
    },
    psu: { at: [85, 40, 35], into: down, across: unit },
    fans: [],
  },
}
function makeShell() {
  const h = required(inspectChassis(rawShell, owners).body)
  const gpu = h.mounts.gpu
  assert.ok(gpu.riser && gpu.covers)
  const { riser, covers } = gpu
  return {
    ...h,
    sideInnerZ: required(h.sideInnerZ),
    keepouts: required(h.keepouts),
    mounts: { ...h.mounts, gpu: { ...gpu, covers, riser } },
  }
}
const shell = makeShell()
type Shell = typeof shell
type Cover = NonNullable<RiserSpec['host']['covers']>
type Direct = NonNullable<RiserSpec['direct']>
type Edit = (h: Shell, g: GpuInfo, b: Board, aic: RigFields) => void
const board = {
  shape: 'Mini-ITX',
  w: 170,
  h: 170,
  peg: 'PEG',
  gen: 5,
  mount: {
    cpu: { min: [40, 40, 0], max: [70, 70, 6] },
    thickness: 2,
    width: 170,
    height: 170,
    holes: [
      [10, -10],
      [150, -10],
      [10, -160],
      [150, -160],
    ],
    peg: { id: 'PEG', min: [41.5, 160, 0], max: [132.5, 168, 12] },
    outliers: [],
  },
  rules: { frame: { seats: { PEG: { at: [87, 164, 5], axis: unit } } } },
} satisfies RigFields
type Board = typeof board & {
  expansionSlots?: ExpansionSlot[]
  rules: { frame: { seats: Record<string, SlotSeat> } }
}
const gpu = {
  size: [240, 110, 40],
  slots: 2,
  gen: 5,
  gpu16: 1,
  edge: { tip: [-33, -50, -16] },
  powerSocket: { at: [30, 52, 2], out: [0, 1, 0], up: [0, 0, 1] },
} satisfies GpuInfo
const sample = { chassis: 'box', board: 'mb', gpu: 'card', psu: 'power' }
const assets = {
  board: {
    data: {
      dimensions: { width: 170, height: 170 },
      components: [
        { id: 'PCB', center: [85, 85, -1], size: [170, 170, 2] },
        { id: 'PEG', center: [87, 164, 6], size: [91, 8, 12] },
      ],
    },
    profile: { targets: { peg: 'PEG' } },
  },
  gpu: { data: { components: [] }, anchors: { pegTip: new Vector3(...gpu.edge.tip) } },
  psu: {
    anchors: { center: new Vector3() },
    data: {
      dimensions: { width: 100, height: 125 },
      components: [
        { id: 'socket', kind: 'connector', label: '12V-2x6', size: [10, 18, 10], center: [6, 55, -5] },
      ],
    },
  },
} satisfies AssemblyAssets
const product = (id: string, type: number, info: RigFields): HardwareProduct => ({
  id,
  name: id,
  type,
  brand: 'Test',
  tags: [],
  parts: [],
  specs: [],
  rig: { name: id, info },
  _bundle: { version: '1.2.3', source: 'fixture' },
})
function run(patch: BuildConfig = {}, mutate: Edit = () => {}) {
  const h = structuredClone(shell),
    g = structuredClone(gpu),
    b: Board = structuredClone(board)
  const psu: RigFields = { size: [100, 63.5, 125], factor: 'SFX', watts: 850, gpu16: 1, gpu16Ports: 1 }
  const aic: RigFields = { slots: 1, length: 80, mechanical: 4 }
  mutate(h, g, b, aic)
  const checked = inspectChassis(h, owners)
  assert.deepEqual(checked.issues, [])
  const index = inventory([
    { ...product('box', 7, {}), chassis: checked.body },
    product('card', 2, g),
    product('mb', 0, b),
    product('power', 6, psu),
    product('aic', 10, aic),
  ])
  const config = sanitize({ ...sample, ...patch })
  const result = evaluate(index, config)
  const layout = plan(
    result,
    aic.edge ? { ...assets, 'aic@c1': { data: { components: [] } } } : assets,
    config,
  )
  return { result, c: result.fit.case, layout, config }
}
const close = (a: number[], b: number[]) =>
  assert.ok(new Vector3(...a).distanceTo(new Vector3(...b)) < 0.00001, a + ' ≠ ' + b)
const issue = (r: Evaluation, s: string) => r.issues.some((i) => i.label.includes(s))

test('转接机箱须有有效的双端基准、正交方向和随动件', () => {
  assert.equal(required(inspectChassis(rawShell, owners).body?.mounts.gpu.riser).face, 'pegTip')
  assert.deepEqual(new Set(riserOwners(shell)), new Set(hardware.slice(3)))
  for (const [edit, reason] of [
    [(gpu) => Reflect.deleteProperty(gpu, 'riser'), /主板端/],
    [(gpu) => gpu.covers.pop(), /挡片/],
    [(_: unknown, r) => (r.up = unit), /正交/],
    [(_: unknown, r) => (required(r.positions[1]).id = 'normal'), /重复/],
    [(_: unknown, r) => (required(r.positions[0]).firstSlot = 3), /挡片/],
    [(_: unknown, r) => (required(r.positions[1]?.moves?.[0]).translation = [0, 0, 20]), /位移/],
    [(_: unknown, r) => required(r.positions[1]?.moves?.[0]).ids.push('host'), /主板端/],
    [(_: unknown, r) => required(r.positions[1]?.show).push('short'), /拆装/],
  ] satisfies [(gpu: Shell['mounts']['gpu'], r: RiserSpec) => void, RegExp][]) {
    const h = structuredClone(shell)
    edit(h.mounts.gpu, h.mounts.gpu.riser)
    assert.ok(reason != null)
    assert.match(inspectChassis(h, owners).issues.join(' '), reason)
    assert.equal(inventory([{ ...product('box', 7, {}), chassis: h }]).lookup.has('box'), false)
  }
  for (const [edit, reason] of [
    [(r) => (r.host.at = [0, -400, 5]), /机身之外/],
    [(r) => required(r.positions[1]?.moves?.[0]).ids.push('ghost'), /不存在/],
  ] satisfies [(r: RiserSpec) => void, RegExp][]) {
    const h = structuredClone(shell)
    edit(h.mounts.gpu.riser)
    assert.ok(reason != null)
    assert.match(inspectChassis(h, owners).issues.join(' '), reason)
  }
})

test('显卡按金手指末端落座，原位和外移的挡片、排线、线束、占位及测量同步', () => {
  const normal = run(),
    outer = run({ riserMount: 'outer' })
  for (const [i, { result, c, layout, config }] of [normal, outer].entries()) {
    assert.deepEqual([...result.unplaced], [])
    assert.ok(c?.riser != null)
    assert.equal(c.riser.hostError, 0)
    assert.equal(c.firstSlot, i)
    assert.equal(c.riser.capacity, 3 - i)
    assert.ok(c.gpu != null)
    close(c.gpu.min, [-160, -65, -49 - 20 * i])
    close(c.gpu.max, [80, 45, -9 - 20 * i])
    assert.equal(c.cableGap, undefined)
    // The front GPU follows its rail. Only the fixed ribbon plug occupies a motherboard opening.
    assert.deepEqual(
      result.fit.expansion.occupied.map((x) => x.position),
      [1],
    )
    assert.ok(result.fit.expansion.gpu != null)
    assert.equal(result.fit.expansion.gpu.first, i)
    assert.equal(result.fit.expansion.gpu.span, 2)
    assert.ok(layout.plan.gpu != null)
    const p = layout.plan.gpu[0]
    assert.ok(p != null)
    assert.equal(p.face, 'pegTip')
    assert.ok(p.center != null)
    close(p.center.toArray(), [-73, 45, -13 - 20 * i])
    assert.ok(p.datum != null)
    close(p.datum.toArray(), gpu.edge.tip)
    assert.ok(p.rot != null)
    close(new Vector3(0, 0, 1).applyQuaternion(p.rot).toArray(), [0, 0, -1])
    close(new Vector3(0, 1, 0).applyQuaternion(p.rot).toArray(), down)
    assert.ok(layout.center != null)
    assert.ok(layout.b?.pegSeat != null)
    close(layout.b.pegSeat.clone().add(layout.center).toArray(), c.riser.host.at)
    const moved = caseMatrices(c)
    assert.equal(moved.has('host'), false)
    if (i)
      close(
        new Vector3(...shell.mounts.gpu.riser.at).applyMatrix4(required(moved.get('seat'))).toArray(),
        p.center.toArray(),
      )
    else assert.equal(moved.size, 0)
    const parts = i ? ['short', 'two', 'three'] : ['post', 'long', 'one', 'two']
    assert.deepEqual(new Set(layout.riserParts), new Set(parts))
    const space = routingSpace(result, layout, assets)
    assert.equal(
      space.obstacles.some((q) => q.label === '外侧排线'),
      !!i,
    )
    assert.equal(
      space.obstacles.some((q) => q.label === '内侧排线'),
      !i,
    )
    assert.equal(required(space.obstacles.find((q) => q.label === '插座')).max[2], -16 - 20 * i)
    const wire = powerLines(result, layout, assets, config).find((w) => w.family === 'gpu')
    assert.ok(wire != null)
    close(required(wire.toAxis), down)
    close(required(required(wire.plugs)[1]).at, [-10, -57, -31 - 20 * i])
    const dims = required(caseGauges(result).gpu).dims
    for (const [k, d] of dims.entries()) {
      const [from, to] = required(d?.span)
      assert.equal(new Vector3(...required(from)).distanceTo(new Vector3(...required(to))), gpu.size[k])
    }
    assert.equal(required(c.metrics.find((x) => x.label === '卡厚')).free, i ? 1 : 21)
  }
  assert.ok(outer.layout.plan.board != null)
  assert.ok(normal.layout.plan.board != null)
  assert.deepEqual(normal.layout.plan.board[0], outer.layout.plan.board[0])
  assert.ok(outer.c != null)
  assert.ok(normal.c != null)
  assert.deepEqual(normal.c.psu, outer.c.psu)
  assert.deepEqual(run().layout.riserParts, normal.layout.riserParts)
})

test('分享、清单和切箱重新选择档位，空架保留转接件并装回全部挡片', () => {
  const { config, layout } = run({ gpu: '', riserMount: 'outer' })
  assert.deepEqual(layout.riserParts, ['short'])
  assert.deepEqual(decode(encode(config).slice('#build/list/'.length)), config)
  assert.equal(replace(config, 'chassis', 'other').riserMount, undefined)
  assert.equal(sanitize({ ...config, riserMount: 'bad/url' }).riserMount, undefined)
  const stale = run({ riserMount: 'old' })
  assert.ok(stale.c?.riser != null)
  assert.equal(stale.c.riser.id, 'normal')
  assert.ok(issue(stale.result, '档位已更新'))
})

test('转接档位、主板端错位、侧板限厚或显卡缺基准时给出明确原因，不回退直插', () => {
  for (const [patch, alter, reason] of [
    [{ riserMount: 'outer' }, (_: unknown, g) => (g.slots = 3), '槽数超限'],
    [{ riserMount: 'outer' }, (_: unknown, g) => (g.size[2] = 42), '侧板空间不足'],
    [{}, (_: unknown, g) => delete g.edge, '金手指末端待定位'],
    [{}, (_: unknown, g: unknown, b) => Reflect.deleteProperty(b, 'rules'), '主板端待定位'],
    [{}, (h) => (h.mounts.gpu.riser.host.at[2] += 3), '未对齐'],
    [{ board: '' }, undefined, '缺少可用主板'],
  ] satisfies [BuildConfig, Edit | undefined, string][]) {
    const { result, layout } = run(patch, alter)
    assert.ok(result.unplaced.has('gpu') && issue(result, reason), reason)
    assert.equal(layout.plan.gpu, undefined)
    assert.ok(layout.riserParts != null)
    assert.ok(!layout.riserParts.includes('two'))
  }
  const { result, layout } = run({ cards: [{ id: 'aic', key: 'c1' }] }, (h) =>
    Object.assign(h.mounts.gpu.riser, { gen: 4, lanes: 8 }),
  )
  assert.ok(result.fit.expansion.cards[0]?.reason != null)
  assert.match(result.fit.expansion.cards[0].reason, /未登记扩展卡直插/)
  assert.equal(layout.plan.aic, undefined)
  assert.equal(result.fit.pegWidth, 8)
  assert.ok(issue(result, '转接 Gen4 ×8'))
})

test('规格卡沿两个局部轴和叉乘厚度轴旋转，斜装用所有角点的外廓', () => {
  const { c, layout } = run({ gpu: '5070fe', psu: '' }, (h) => {
    h.mounts.gpu.riser.up = [0, -Math.SQRT1_2, Math.SQRT1_2]
    h.sideInnerZ.positive = 73
  })
  assert.ok(layout.dims != null)
  const outline = layout.dims.find((q) => q.id === 'gpu')
  assert.equal(layout.plan.gpu, undefined)
  assert.ok(outline != null)
  assert.deepEqual(outline.size, [242, 112, 40.5])
  const corners = Array.from({ length: 8 }, (_, k) =>
    new Vector3(...required(outline.size).map((n, i) => (k & (1 << i) ? n / 2 : -n / 2)))
      .applyQuaternion(required(outline.rot))
      .add(required(outline.center))
      .toArray(),
  )
  for (const bound of ['min', 'max'] as const)
    close(
      required(required(c).gpu)[bound],
      zero.map((_, i) => Math[bound](...corners.map((q) => required(q[i])))),
    )
  // Both probes sit inside the world bounds. Only the second touches the card.
  assert.equal(riserOverlaps(c, { min: [-100, 38, 50], max: [-70, 42, 55] }), false)
  assert.equal(riserOverlaps(c, { min: [-100, -10, 10], max: [-70, -5, 15] }), true)
})

test('转接显卡与电源按两个旋转实体的外廓比较，移至另一档即可让位', () => {
  const movePsu = (h: Shell) => {
    h.mounts.psu.at = [85, 40, 18]
  }
  const clash = run({}, movePsu)
  assert.ok(issue(clash.result, '转接显卡与电源空间重叠') && clash.result.unplaced.has('gpu'))
  assert.ok(clash.layout.plan.psu && !clash.layout.plan.gpu)
  const clear = run({ riserMount: 'outer' }, movePsu)
  assert.deepEqual([...clear.result.unplaced], [])
  assert.ok(clear.layout.plan.psu && clear.layout.plan.gpu)
})

test('直插布局沿用主板 PEG 坐标和原先的包络，不应用转接配件', () => {
  const { c, layout } = run({ riserMount: 'outer', psu: '' }, (h) => {
    h.layout = 'direct'
    Reflect.deleteProperty(h.mounts.gpu, 'riser')
  })
  assert.ok(c != null)
  assert.equal(c.riser, undefined)
  assert.deepEqual(layout.riserParts, [])
  assert.deepEqual(c.gpu, { min: [-160, 5, -9], max: [80, 45, 101] })
  assert.ok(layout.plan.gpu != null)
  assert.ok(layout.plan.gpu[0] != null)
  close(required(layout.plan.gpu[0].center).toArray(), [-73, -104, 10])
  assert.ok(layout.plan.gpu[0].rot != null)
  close(new Vector3(0, 1, 0).applyQuaternion(layout.plan.gpu[0].rot).toArray(), [0, 0, 1])
})

test('直插显卡兼容旧版布尔标记、实体向量和未加载模型的定位数据', () => {
  const direct = (h: Shell) => {
    h.layout = 'direct'
    Reflect.deleteProperty(h.mounts.gpu, 'riser')
  }
  const { result, config } = run({ psu: '' }, direct)
  const place = (anchors: AssemblyAsset['anchors']) =>
    required(
      plan(result, { board: assets.board, gpu: { data: { components: [] }, anchors } }, config).plan.gpu?.[0],
    )
  const measured: [number, number, number] = [-30, -51, -14]
  const unloaded = required(plan(result, { board: assets.board }, config).plan.gpu?.[0])
  assert.ok(unloaded != null)
  assert.deepEqual(unloaded.loopDatum, gpu.edge.tip)
  for (const [anchors, expected] of [
    [{ pegTip: new Vector3(...measured) }, measured],
    [{ pegTip: measured }, measured],
    [{ pegTip: true }, gpu.edge.tip],
    [{}, gpu.edge.tip],
  ] as const) {
    const p = place(anchors)
    assert.ok(p != null)
    assert.equal(p.face, 'pegTip')
    assert.ok(p.center != null)
    close(p.center.toArray(), [-73, -104, 10])
    assert.ok(p.datum != null)
    assert.ok(expected != null)
    close(p.datum.toArray(), expected)
    assert.deepEqual(p.loopDatum, expected)
  }
  assert.ok(result.v.gpu != null)
  delete result.v.gpu.edge
  assert.ok(result.fit.case != null)
  Object.assign(result.fit.case, { gpuLoop: {} }) // legacy flag without a radiator descriptor
  const flag = place({ pegTip: true })
  assert.ok(flag != null)
  assert.equal(flag.face, 'pegTip')
  assert.ok(flag.center != null)
  close(flag.center.toArray(), [-73, -104, 10])
  assert.equal(flag.datum, undefined)
  assert.equal(flag.loopDatum, undefined)
  const legacy = place({ pegTip: false, peg: new Vector3(...measured) })
  assert.ok(legacy != null)
  assert.equal(legacy.face, 'peg')
  assert.deepEqual(legacy.loopDatum, measured)
  assert.equal(place({ peg: true }).loopDatum, undefined)
  const spec = run({ gpu: '5070fe', psu: '' }, direct).layout
  assert.equal(spec.plan.gpu, undefined)
  assert.ok(spec.dims != null)
  assert.deepEqual(required(spec.dims.find((d) => d.id === 'gpu')).size, [242, 40.5, 112])
})

test('整模接触记录只提醒同一版本、同一实际档位，不改装配结论', () => {
  const observation = {
    key: 'gpu' as const,
    id: 'card',
    refVersion: '1.2.3',
    label: '核对原位后锁',
    text: '原位卡挡片与锁耳发生局部接触。',
    riserMount: 'normal',
  }
  const records: NonNullable<Shell['observedContacts']> = [
    observation,
    { ...observation, label: '核对外移档', riserMount: 'outer' },
    { ...observation, key: 'psu', id: 'power', label: '核对电源耳片', riserMount: undefined },
  ]
  const probe = (config: BuildConfig, observedContacts = records) =>
    run(config, (h) => {
      h.observedContacts = observedContacts
    }).result
  const base = run().result,
    standard = probe({})
  assert.deepEqual(standard.unplaced, base.unplaced)
  assert.ok(base.fit.case != null)
  assert.ok(standard.fit.case != null)
  assert.deepEqual(standard.fit.case.metrics, base.fit.case.metrics)
  const first = standard.issues.find((x) => x.label === observation.label)
  assert.ok(first != null)
  assert.deepEqual(first.keys, ['chassis', 'gpu'])
  assert.equal(first.level, 'check')
  assert.equal(first.jump, 'gpu')
  assert.equal(first.source, 'observedContact')
  assert.equal(issue(standard, '核对外移档'), false)
  assert.equal(issue(standard, '核对电源耳片'), true)
  const alt = probe({ riserMount: 'outer' })
  assert.equal(issue(alt, observation.label), false)
  assert.equal(issue(alt, '核对外移档'), true)
  assert.equal(issue(alt, '核对电源耳片'), true)
  for (const set of [{ refVersion: '2.0.0' }, { id: 'elsewhere' }])
    assert.equal(issue(probe({}, [{ ...observation, ...set }]), observation.label), false)
  assert.equal(issue(probe({ gpu: undefined }), observation.label), false)
  for (const bad of [
    [observation, observation],
    [{ ...observation, riserMount: 'invalid' }],
    [{ ...observation, key: 'bogus' }],
    [{ ...observation, refVersion: '' }],
  ]) {
    assert.ok(inspectChassis({ ...shell, observedContacts: bad }, owners).issues.length)
  }
})

// The reference width is deliberately unrelated to a named motherboard class.
test('board width drives only registered hardware, keeping routing and rendering in sync', () => {
  const setup = (h: Shell) => {
    h.keepouts.push({ owner: 'side', label: 'rail', min: [13, 5, 10], max: [20, 20, 16] })
    h.boardSlides = [
      {
        id: 'cover',
        label: 'slide',
        owners: ['side', 'back'],
        baseWidth: 137,
        travel: 66,
        axis: unit,
        source: required(h.manual),
      },
    ]
  }
  const { result, c, layout } = run({}, setup)
  assert.ok(c?.boardSlides != null)
  assert.equal(required(c.boardSlides[0]).offset, 33)
  assert.ok(removableOwners({ ...result.v.chassis, groups: undefined }).includes('side'))
  const moved = caseMatrices(c)
  for (const id of ['side', 'back'])
    close(new Vector3().applyMatrix4(required(moved.get(id))).toArray(), [33, 0, 0])
  assert.equal(moved.has('tray'), false)
  close(
    required(routingSpace(result, layout, assets).obstacles.find((z) => z.label === 'rail')).min,
    [46, 5, 10],
  )
  assert.ok(result.v.chassis?.keepouts != null)
  assert.equal(required(result.v.chassis.keepouts.at(-1)).min[0], 13)
  assert.equal(caseMatrices(c, new Set(['board'])).has('side'), false)
  assert.equal(required(run({ board: undefined }, setup).c).boardSlides, undefined)
  const before = run({}, (h) => {
    setup(h)
    required(h.boardSlides?.[0]).baseWidth = 194
  })
  assert.equal(caseMatrices(before.c).has('side'), false)
  const end = run({}, (h) => {
    setup(h)
    Object.assign(required(h.boardSlides?.[0]), { axis: down, travel: 13 })
  })
  assert.ok(end.c?.boardSlides != null)
  assert.ok(end.c.boardSlides[0] != null)
  close(end.c.boardSlides[0].translation, [0, -13, 0])
  assert.equal(end.c.boardSlides[0].limited, true)
  assert.equal(issue(end.result, '滑轨已到限位'), true)
  for (const invalid of [
    { owners: ['ghost'] },
    { owners: ['side', 'side'] },
    { axis: [1, 1, 0] },
    { travel: -2 },
  ]) {
    const h = structuredClone(shell)
    setup(h)
    Object.assign(required(h.boardSlides?.[0]), invalid)
    assert.ok(inspectChassis(h, owners).issues.length)
  }
})

test('hiding stock wires keeps the rotor obstacle until the fan is physically removed', () => {
  const { result, c, layout } = run()
  const h = result.v.chassis
  assert.ok(h?.mounts != null)
  h.mounts.fans = [
    {
      id: 'intake',
      owner: 'side',
      label: 'air',
      installed: ['rotor', 'lead'],
      installedThickness: 40,
      size: 120,
      at: [180, 0, 0],
      into: [-1, 0, 0],
      lead: { hide: ['lead'], at: [170, 0, 0], axis: unit, pins: 4, source: required(h.manual) },
    },
  ]
  assert.ok(h.keepouts != null)
  h.keepouts.push({ owner: 'lead', label: 'lead', min: [150, 0, 1], max: [155, 10, 3] })
  const solids = () => routingSpace(result, layout, assets).obstacles
  close(required(solids().find((z) => z.label === 'air')).min, [140, -60, -60])
  assert.equal(
    solids().some((z) => z.label === 'lead'),
    false,
  )
  assert.ok(c != null)
  c.removedFans = ['intake']
  assert.equal(
    solids().some((z) => z.label === 'air'),
    false,
  )
  c.removedFans = []
  c.fans = [
    {
      ...required(h.mounts.fans[0]),
      extent: [25, 120, 120],
      center: [167.5, 0, 0],
      hub: [167.5, 0, 0],
      exhaust: false,
      installed: ['rotor', 'lead'],
      box: { min: [155, -60, -60], max: [180, 60, 60] },
    },
  ]
  assert.equal(
    solids().some((z) => z.label === 'air' && z.min[0] === 140),
    false,
  )
})

test('flexible host end travels only within its registered range, GPU end retains its own limits', () => {
  const change = (h: Shell) => {
    const r = h.mounts.gpu.riser
    r.host.at[1] += 20.32
    r.host.follow = { ids: ['host', 'back'], axis: [0, 1, 0], min: -21, max: 0 }
    Object.assign(required(r.positions[1]), { maxGpu: 235, gpuD: 38 })
  }
  const { result, c } = run({}, change)
  assert.equal(result.unplaced.has('gpu'), false)
  assert.ok(c?.riser != null)
  assert.equal(c.riser.hostError, 0)
  close(c.riser.host.at, [-73, -104, 10])
  assert.ok(removableOwners({ ...result.v.chassis, groups: undefined }).includes('back'))
  for (const id of ['host', 'back'])
    close(new Vector3().applyMatrix4(required(caseMatrices(c).get(id))).toArray(), [0, -20.32, 0])
  const outer = run({ riserMount: 'outer' }, change)
  assert.equal(outer.result.unplaced.has('gpu'), true)
  assert.ok(outer.result.v.chassis != null)
  assert.equal(outer.result.v.chassis.gpuD, 38)
  assert.equal(outer.result.fit.gpuMargin, -5)
  for (const axis of [0, 1, 2] as const) {
    const { result, c } = run({}, (h) => {
      change(h)
      h.mounts.gpu.riser.host.at[axis] += 2
    })
    assert.ok(result.unplaced.has('gpu'))
    assert.equal(caseMatrices(c).has('host'), false)
  }
  for (const ids of [['seat', 'host'], ['one'], ['host', 'missing'], ['host', 'lock']]) {
    const h = structuredClone(shell)
    change(h)
    required(h.mounts.gpu.riser.host.follow).ids = ids
    assert.ok(inspectChassis(h, owners).issues.length)
  }
})

test('external fan datum requires a measured bracket, available depth and a retained mount', () => {
  const h = structuredClone(shell)
  h.fanSizes = [120]
  Object.assign(h.groups, { accessories: ['back'] })
  h.mounts.fans = [
    {
      id: 'extra',
      label: 'External',
      size: 120,
      owner: 'back',
      at: [-216, 0, 0],
      into: unit,
      maxThickness: 25,
      bracketReach: 36,
      retain: ['back'],
    },
  ]
  const checked = inspectChassis(h, owners)
  assert.deepEqual(checked.issues, [])
  assert.ok(checked.body != null)
  close(required(checked.body.mounts.fans[0]).at, [-216, 0, 0])
  for (const patch of [
    { bracketReach: undefined },
    { bracketReach: 35 },
    { maxThickness: 40 },
    { at: [-216, 140, 0] },
    { into: [-1, 0, 0] },
    { retain: [] },
    { owner: 'ghost' },
  ]) {
    const bad = structuredClone(h)
    Object.assign(required(bad.mounts.fans[0]), patch)
    assert.ok(inspectChassis(bad, owners).issues.length)
  }
})

test('host plug replaces only the matching rear blank independently of the card-end bracket', () => {
  const change = (h: Shell, delta = 20.32) => {
    const host = h.mounts.gpu.riser.host
    host.at[1] += delta
    host.follow = { ids: ['host'], axis: [0, 1, 0], min: -21, max: 0 }
    host.covers = [
      { offset: 0, ids: ['side'] },
      { offset: -20.32, ids: ['back'] },
    ]
  }
  for (const delta of [0, 20.32, 20.6, 10]) {
    const { result, c, layout } = run({}, (h) => change(h, delta))
    const second = delta > 20
    assert.equal(result.unplaced.has('gpu'), delta === 10)
    assert.ok(layout.riserParts != null)
    assert.equal(layout.riserParts.includes('side'), !second)
    assert.equal(layout.riserParts.includes('back'), second)
    assert.equal(caseMatrices(c).has('host'), second)
    assert.equal(layout.riserParts.includes('one'), delta !== 10)
    assert.ok(removableOwners({ ...result.v.chassis, groups: undefined }).includes('back'))
  }
  for (const mutate of [
    (a) => a.pop() && a.pop(),
    (a) => a.shift(),
    (a) => (required(a[1]).offset = -0.8),
    (a) => (required(a[1]).offset = -30),
    ...['host', 'side', 'seat', 'one', 'lock', 'short', 'missing'].map(
      (id) => (a: Cover) => (required(a[1]).ids = [id]),
    ),
  ] satisfies ((a: Cover) => void)[]) {
    const h = structuredClone(shell)
    change(h)
    mutate(required(h.mounts.gpu.riser.host.covers))
    assert.ok(inspectChassis(h, owners).issues.length)
  }
})

test('直插后窗独立计数，只允许主板端按档位占用一片后窗', () => {
  const h = structuredClone(shell)
  const r = h.mounts.gpu.riser
  r.direct = { slots: 2, firstPosition: 1, covers: [['side'], ['back']], lowProfile: true }
  r.host.covers = [{ offset: 0, ids: ['side'] }]
  const checked = inspectChassis(h, owners)
  assert.deepEqual(checked.issues, [])
  assert.ok(checked.body?.mounts.gpu.riser != null)
  assert.deepEqual(checked.body.mounts.gpu.riser.direct, r.direct)
  assert.ok(riserOwners(h).includes('back'))
  assert.ok(removableOwners({ ...h, groups: undefined }).includes('back'))
  for (const edit of [
    (d) => d.covers.pop(),
    (d) => (d.covers[0] = ['one']),
    (d) => (d.covers[0] = ['host']),
    (d) => (d.covers[1] = ['side']),
    (d) => (d.covers[1] = ['ghost']),
    (d) => (d.firstPosition = 16),
    (d) => Object.assign(d, { lowProfile: 'yes' }),
  ] satisfies ((d: Direct) => void)[]) {
    const altered = structuredClone(h)
    edit(required(altered.mounts.gpu.riser.direct))
    assert.ok(inspectChassis(altered, owners).issues.length > 0)
  }
})

test('前置转接显卡的移动和限长独立于半高直插后窗', () => {
  const setup: Edit = (h, _g, b, aic) => {
    h.mounts.gpu.riser.direct = { slots: 2, firstPosition: 1, covers: [['side'], ['back']], lowProfile: true }
    h.mounts.gpu.riser.host.covers = [{ offset: 0, ids: ['side'] }]
    b.expansionSlots = [
      { id: 'PEG', position: 1, mechanical: 16, lanes: 16, primary: true },
      { id: 'AUX', position: 2, mechanical: 4, lanes: 2, gen: 4 },
    ]
    b.rules.frame.seats.AUX = { at: [62, 184.32, 5], axis: unit }
    Object.assign(aic, { length: 330, profile: 'low', lanes: 4, edge: { atBySlot: { 4: [7, 3, 0] } } })
  }
  const cards = [{ id: 'aic', key: 'c1', slot: 'AUX' }]
  for (const options of [{}, { riserMount: 'outer' }, { gpu: '' }]) {
    const { result, layout } = run({ ...options, cards }, setup)
    const state = result.fit.expansion
    assert.ok(state.hostSocket != null)
    assert.equal(state.hostSocket.id, 'PEG')
    assert.equal(state.occupied.filter((o) => o.position === 1).length, 1)
    assert.ok(state.cards[0] != null)
    assert.equal(state.cards[0].place, true)
    assert.equal(state.cards[0].first, 1)
    assert.ok(state.cards[0].link != null)
    assert.match(state.cards[0].link, /×2/)
    assert.ok(layout.riserParts != null)
    assert.ok(layout.riserParts.includes('side'))
    assert.ok(layout.expansionParts != null)
    assert.ok(layout.expansionParts.includes('back'))
    assert.ok(!layout.expansionParts.includes('side'))
    assert.ok(layout.plan.aic != null)
    assert.equal(required(layout.plan.aic[0]).location, 'AUX')
  }
  const occupied = run({ gpu: '', cards: [{ key: 'c1', id: 'aic', slot: 'PEG' }] }, setup)
  assert.ok(occupied.result.fit.expansion.cards[0]?.reason != null)
  assert.match(occupied.result.fit.expansion.cards[0].reason, /转接线/)
  for (const [change, expected] of [
    [(_h: unknown, a) => (a.profile = 'full'), /半高/],
    [(_h: unknown, a) => (a.size = [230, 110, 17]), /侧板净空/],
    [(h) => (required(h.mounts.gpu.riser.direct).maxLength = 220), /220 mm/],
  ] satisfies [(h: Shell, a: RigFields) => void, RegExp][]) {
    const { result, layout } = run({ cards }, (h, g, b, a) => {
      setup(h, g, b, a)
      change(h, a)
    })
    assert.ok(result.fit.expansion.cards[0]?.reason != null)
    assert.match(result.fit.expansion.cards[0].reason, expected)
    assert.equal(layout.plan.aic, undefined)
    assert.ok(layout.expansionParts != null)
    assert.ok(!layout.expansionParts.includes('back'))
  }
})
