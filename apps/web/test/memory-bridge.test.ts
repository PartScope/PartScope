import { sku, asset, caseFit } from './fixtures/hardware.ts'
import type { Object3D } from 'three'
import type {
  BuildConfig,
  ModelComponent,
  SlotSeat,
  Triple,
  BoardInfo,
  MemoryInfo,
  Bounds,
  ModelData,
  AtlasProfile,
  MemorySeats,
} from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PointLight, Vector3 } from 'three'
import { inventory } from '@partscope/fit/inventory'
import { decode, encode, evaluate, replace, sanitize } from '@partscope/fit/selection'
import { plan } from '@partscope/fit/placement'
import { routingSpace } from '@partscope/fit/routing'
import { bindShafts, motorSet, visibleBounds } from '@partscope/renderer/assembly/flow'
import { memorySection } from '@partscope/renderer/assembly/memory'

const names: [string, string, string, string] = ['DIMMA1', 'DIMMA2', 'DIMMB1', 'DIMMB2']
const kit = {
  type: 'DDR5',
  kind: 'UDIMM',
  gb: 24,
  height: 47.3,
  length: 145.2,
  thickness: 8.5,
  kit: 2,
  edgeTurn: 2,
  modules: [
    { ids: ['a'], edge: [1, -36, 8.5] },
    { ids: ['b'], edge: [1, -36, -1] },
  ],
  bridge: {
    center: [1, -36, 3.75],
    top: 71.97,
    size: [145.17, 24.67, 47.04],
    pitch: [8.62, 28.08],
    ids: ['frame', 'blade', 'badge', 'loose'],
    fasteners: [
      { module: 0, ids: ['screw-a'] },
      { module: 1, ids: ['screw-b'] },
    ],
    options: [
      { pitch: [8.62, 12.08], offset: 0, slots: [3, 2] },
      { pitch: [14.92, 19.08], offset: 4.5, slots: [3, 1] },
      { pitch: [14.92, 19.08], offset: -4.5, slots: [4, 2] },
      { pitch: [23.92, 28.08], offset: 0, slots: [4, 1] },
    ],
    holes: [-69, 71].flatMap((x) => [-13.5, -4.5, 4.5, 13.5].map((z): Triple => [x, 11.3, z + 3.75])),
    slotSize: [2.61, 5.36],
    shaft: 2.1,
  },
  fitHidden: ['loose'],
  rotors: [{ ids: ['blade', 'badge'], axis: [0, 1, 0], center: [1, 23, 3.75], sign: 1 }],
} satisfies MemoryInfo
const config = { board: 'board', memory: 'kit' }
const vec = (a: Triple) => new Vector3(...a)
const near = (a: Vector3, b: Vector3) => assert.ok(a.distanceTo(b) < 1e-6, a.toArray() + ' vs ' + b.toArray())
function fixture({
  step = 9,
  turns = 0,
  reverse = false,
  info = kit,
  lazy = false,
  obstacle,
  fan,
}: {
  step?: number
  turns?: number
  reverse?: boolean
  info?: MemoryInfo
  lazy?: boolean
  obstacle?: Bounds & { id: string }
  fan?: boolean
} = {}) {
  const positions = names.map((_, i): [number, number, number] => [151 + (reverse ? 3 - i : i) * step, 80, 3])
  const seats = Object.fromEntries(
    names.map((key, i): [string, SlotSeat] => [key, { at: required(positions[i]), axis: [0, 1, 0] }]),
  )
  const fields: BoardInfo = {
    socket: 'AM5',
    type: 'DDR5',
    w: 244,
    h: 244,
    shape: 'mATX',
    positions: 4,
    maxGB: 128,
    slots: [],
    one: [names[1]],
    two: [names[1], names[3]],
    four: names,
    mount: { cpu: { min: [80, -100, 2], max: [120, -60, 6] }, outliers: obstacle ? [obstacle] : [] },
    extension: obstacle ? { members: [obstacle.id], name: '竖卡', slots: [] } : undefined,
    rules: { frame: { turns, seats: lazy ? undefined : seats, coolerHoles: { maskOffset: 0 } } },
  }
  const board: { data: ModelData; profile?: AtlasProfile } = {
    data: {
      dimensions: { width: 244, height: 244 },
      components: [
        { id: 'PCB', center: [122, 122, -0.8], size: [244, 244, 1.6] },
        ...names.map((id, i): ModelComponent => ({ id, center: required(positions[i]), size: [7, 144, 10] })),
      ],
    },
  }
  if (fan) {
    const members = ['guard', 'rotor']
    board.profile = {
      id: 'board',
      engine: 'test',
      pick: {},
      views: {},
      targets: {},
      parts: [{ id: 'guard', label: '主板内存风罩', members }],
      shots: Object.fromEntries(names.map((name) => [name, { main: { view: 'main', hidden: members } }])),
    }
    board.data.components.push(
      ...members.map((id): ModelComponent => ({ id, kind: id, center: [160, 80, 57], size: [46, 120, 8] })),
    )
  }
  const index = inventory([{ ...sku(0, 'board', fields), ...(!lazy ? board : {}) }, sku(3, 'kit', info)])
  return (options: BuildConfig = {}, measurements?: MemorySeats) => {
    const c = { ...config, ...options }
    const result = evaluate(index, c, measurements)
    const layout = plan(result, { board, memory: asset() }, c)
    return { result, layout, places: layout.plan.memory, state: result.fit.memoryBridge, board }
  }
}

test('两条各用自己的插入边，跨架居中或偏置，螺钉按模块跟随并且不受槽位顺序影响', () => {
  for (const turns of [0, 1, 2, 3])
    for (const reverse of [true, false]) {
      const run = fixture({ turns, reverse })
      for (const index of [1, 2]) {
        const { places, state, layout, result } = run({ memoryBridge: index })
        assert.ok(state != null)
        assert.equal(state.active, true)
        assert.equal(state.pitch, 18)
        assert.deepEqual(
          state.options.map((o) => o.index),
          [1, 2],
        )
        assert.ok(places != null)
        assert.equal(places.length, 3)
        const [a, b, rack] = places
        assert.equal(new Set(places.flatMap((x) => x.memoryIds)).size, 7)
        assert.ok(rack?.rot && rack.center && rack.datum && a?.center && b?.center)
        assert.ok(!required(rack.memoryIds).includes('loose'))
        const positive = vec([0, 0, 1]).applyQuaternion(rack.rot)
        near(
          rack.center,
          a.center
            .clone()
            .lerp(b.center, 0.5)
            .addScaledVector(positive, index === 1 ? 4.5 : -4.5),
        )
        assert.ok(b != null)
        assert.ok(a != null)
        assert.ok(required(rack.shift).z > Math.max(required(a.shift).z, required(b.shift).z))
        for (const m of [a, b]) {
          assert.ok(layout.b != null)
          assert.ok(m.center && m.rot && m.datum && m.module != null && m.slot)
          const seat = layout.b.memory(m.slot)
          assert.ok(seat?.center != null)
          assert.ok(layout.center != null)
          assert.ok(m != null)
          near(m.center, seat.center.clone().add(layout.center))
          near(m.datum, vec(required(kit.modules[m.module]).edge))
          near(vec([1, 0, 0]).applyQuaternion(m.rot), vec([-1, 0, 0]).applyQuaternion(seat.rot))
          near(vec([0, 1, 0]).applyQuaternion(m.rot), vec([0, 0, 1]))
          assert.deepEqual(m.memoryIds, m.module === 0 ? ['a', 'screw-a'] : ['b', 'screw-b'])
          for (const row of [0, 4]) {
            assert.ok(state?.selected != null)
            const offset: number = required(state.selected.slots?.[m.module])
            const hole: Triple = required(kit.bridge.holes[row + offset - 1])
            const axis = vec(hole).sub(rack.datum).applyQuaternion(rack.rot).add(rack.center)
            assert.ok(hole != null)
            assert.ok(m != null)
            const screw = vec([hole[0], hole[1], required(m.datum).z])
              .sub(m.datum)
              .applyQuaternion(m.rot)
              .add(m.center)
            near(axis, screw)
          }
        }
        assert.equal(result.fit.dimmHeight, 74.97)
      }
    }
})

test('切换槽位重算长孔，拒绝档位之间的间距及错开的孔，自动选孔避让竖卡', () => {
  const run = fixture()
  const adjacent = run({ dimmPair: [names[1], names[2]] })
  assert.ok(adjacent.state != null)
  assert.equal(adjacent.state.pitch, 9)
  assert.equal(adjacent.result.fit.otherSlot, true)
  assert.ok(adjacent.state.selected != null)
  assert.deepEqual(adjacent.state.selected.slots, [3, 2])
  assert.deepEqual(required(run({ dimmPair: [names[0], names[3]] }).state?.selected).slots, [4, 1])
  assert.equal(required(run({ dimmPair: [names[0], names[3]], memoryBridge: 1 }).places).length, 2)
  assert.equal(required(fixture({ step: 6.5 })().state).active, false)
  assert.equal(required(fixture({ step: 9.54 })().state).active, true)
  assert.equal(required(fixture({ step: 9.55 })().state).active, false)
  const shifted = structuredClone(kit)
  assert.ok(shifted.bridge.holes[6] != null)
  shifted.bridge.holes[6][2] += 3
  assert.deepEqual(
    required(fixture({ info: shifted })().state).options.map((q) => q.index),
    [2],
  )
  const collision = fixture({ obstacle: { id: 'card', min: [192, -95, 52], max: [197, -50, 66] } })
  assert.equal(required(collision().state?.selected).offset, -4.5)
  assert.equal(required(collision({ omitCard: true }).state?.selected).offset, 4.5)
  assert.deepEqual(required(collision({ memoryBridge: 1 }).state?.selected).hits, ['竖卡'])
})

test('主板内存风罩随跨架拆装，保持板载非内存零件可见', () => {
  const run = fixture({ fan: true })
  assert.deepEqual([...run().layout.hidden], ['guard', 'rotor'])
  assert.deepEqual([...run({ memoryBridge: 'off' }).layout.hidden], [])
  assert.deepEqual([...run({ count: 1 }).layout.hidden], [])
})

test('拆架后清除风扇、螺钉和走线障碍，散热限高恢复单条尺寸', () => {
  const run = fixture()
  for (const options of [{}, { memoryBridge: 'off' }, { count: 1 }, { count: 4 }] satisfies BuildConfig[]) {
    const { state, places, layout, result, board } = run({ ...options, cooler: 'd15' })
    const installed = !Object.keys(options).length
    assert.ok(state != null)
    assert.equal(state.active, installed)
    assert.equal(result.unplaced.has('cooler'), installed)
    assert.ok(places != null)
    assert.equal(places.length, (options.count || 2) + Number(installed))
    if (!installed) assert.ok(places.every((p) => required(p.memoryIds).length === 1))
    assert.equal(result.fit.dimmHeight, installed ? 74.97 : 50.3)
    result.fit.case = caseFit()
    const space = routingSpace(result, layout, { board })
    const rack = space.obstacles.filter((o) => o.label === '内存散热架')
    assert.equal(rack.length, Number(installed))
    if (installed) assert.ok(Math.abs(required(rack[0]).max[2] - required(layout.center).z - 74.97) < 1e-6)
  }
  const tooNarrow = fixture({ step: 8.31 })({ dimmPair: [names[0], names[1]] })
  assert.ok(tooNarrow.state != null)
  assert.equal(tooNarrow.state.active, false)
  assert.ok(tooNarrow.result.issues.some((o) => o.label.includes('0.19 mm')))
})

test('分享后只恢复槽位和孔组，按收件方的主板定位重新检查', () => {
  const choice = { ...config, dimmPair: [names[0], names[2]], memoryBridge: 2 }
  assert.deepEqual(decode(encode(choice).split('/').at(-1)), choice)
  assert.equal(replace(choice, 'memory', 'other').memoryBridge, undefined)
  assert.equal(replace(choice, 'board', 'other').dimmPair, undefined)
  assert.equal(replace({ ...choice, memoryBridge: 'off' }, 'board', 'new').memoryBridge, 'off')
  assert.deepEqual(sanitize({ ...choice, memoryBridge: 99, dimmPair: ['<a>', names[1]] }), config)
  const run = fixture({ lazy: true })
  const initial = run()
  assert.ok(initial.state != null)
  assert.ok(initial.state.pending)
  const ready = run({}, JSON.parse(required(initial.layout.memorySeats)))
  assert.ok(ready.state != null)
  assert.equal(ready.state.pitch, 18)
  assert.equal(ready.state.active, true)
  assert.equal(ready.layout.memorySeats, initial.layout.memorySeats)
  const broken = structuredClone(kit)
  broken.bridge.ids.push('a')
  assert.equal(fixture({ info: broken })().places, undefined)
})

test('只复制已装分件，保留米制父变换、灯光和转轴，拆架无幽灵转子', () => {
  const group = new Group(),
    parent = new Group()
  group.scale.setScalar(1000)
  group.add(parent)
  parent.position.set(0.001, 0.023, 0.00375)
  const ids = ['a', 'b', 'screw-a', 'screw-b', 'frame', 'blade', 'badge', 'loose']
  const asset = {
    group,
    parts: new Map<string, Object3D>(),
    data: {
      components: ids.map((id, i): ModelComponent => ({ id, center: [i + 1, 0, 0], size: [1, 1, 1] })),
    },
  }
  const geo = new BoxGeometry(0.001, 0.001, 0.001),
    mat = new MeshBasicMaterial()
  for (const [i, id] of ids.entries()) {
    const node = new Mesh(geo, mat)
    node.name = id
    node.position.x = (i + 1) * 0.001
    parent.add(node)
    asset.parts.set(id, node)
  }
  required(asset.parts.get('a')).add(new PointLight())
  bindShafts({ ...asset.data, rotors: kit.rotors }, asset.parts, group)
  const run = fixture()
  for (const off of [false, true, false]) {
    const motors: Parameters<typeof motorSet>[1] = [],
      mirrors: [PointLight, PointLight][] = [],
      seen: string[] = []
    let count = 0
    for (const p of required(run({ memoryBridge: off ? 'off' : undefined }).places)) {
      const root = memorySection(asset, required(p.memoryIds), [], mirrors)
      assert.ok(root instanceof Group)
      root.updateMatrixWorld(true)
      root.traverseVisible((n) => {
        if (n instanceof Mesh) seen.push(n.name)
      })
      count += motorSet(root, motors)
      if (!p.memoryBridge) assert.ok(visibleBounds(root).getSize(new Vector3()).x < 4)
      else {
        assert.ok(root != null)
        const frame = root.getObjectByName('frame'),
          blade = root.getObjectByName('blade')
        assert.ok(frame != null)
        const fixed = frame.getWorldPosition(new Vector3())
        assert.ok(blade != null)
        const initial = blade.getWorldPosition(new Vector3())
        for (const m of motors) m.node.rotateOnAxis(m.axis, Math.PI / 2)
        near(frame.getWorldPosition(new Vector3()), fixed)
        near(blade.getWorldPosition(new Vector3()), vec([1, 23, -2.25]))
        assert.ok(initial.distanceTo(blade.getWorldPosition(new Vector3())) > 8)
      }
    }
    assert.equal(count, off ? 0 : 1)
    assert.equal(motors.length, off ? 0 : 2)
    assert.equal(mirrors.length, 1)
    assert.equal(seen.length, off ? 2 : 7)
    assert.equal(seen.length, new Set(seen).size)
  }
  geo.dispose()
  mat.dispose()
})
