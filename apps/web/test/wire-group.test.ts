import { routeSpec } from './fixtures/routes.ts'
import { psu, product } from './fixtures/hardware.ts'
import { FlexPath, skeleton } from '@partscope/fit/flex'
import type {
  RigFields,
  RouteScene,
  RouteCandidate,
  MeasuredWire,
  WireGate,
  CableTray,
  BankTools,
  Plug,
} from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { hasPinFrames } from '../../../packages/fit/src/conductors.ts'
import { fitWireGroup, plugCorner } from '../../../packages/fit/src/wire-group.ts'
import { supplyOpenings } from '../../../packages/fit/src/tray-routes.ts'
import { lowerGeometry } from '../../../packages/fit/src/lower-bank.ts'
import { sideFeedGeometry } from '../../../packages/fit/src/side-bank.ts'
import { portMeasurements, installedStock } from '@partscope/fit/installed-ports'

const V = (x: number, y: number, z: number) => new Vector3(x, y, z)
const face: Plug = { at: [0, 0, 0], axis: [1, 0, 0], up: [0, 1, 0], size: [20, 10], depth: 8 }

test('原配线按同版资料设总长，保留包内数据及未识别版次', () => {
  const id = 'prime-tx-1600-noctua-edition',
    hash = 'v-3e1b062e22b94b'
  for (const version of ['1.0.1', '1.1.1']) {
    const p = { ...product(6, id), _bundle: { version, source: 'fixture' } }
    const lead = { overallLength: 525, source: 'supplied' }
    const actual: RigFields = { boardLead: lead }
    portMeasurements(p, actual)
    assert.equal(required(actual.cpuLead).overallLength, 700)
    assert.equal(actual.boardLead, lead)
    assert.equal(required(actual.gpuLead).overallLength, 700)
  }
  const empty = psu()
  const original = structuredClone(empty)
  const a = installedStock(empty, { id, hash, components: [] })
  assert.ok(a?.boardLead != null)
  assert.equal(a.boardLead.overallLength, 610)
  assert.ok(a.cpuLead != null)
  assert.equal(a.cpuLead.overallLength, 700)
  assert.ok(a.gpuLead != null)
  assert.equal(a.gpuLead.overallLength, 700)
  for (const lead of [a.boardLead, a.cpuLead, a.gpuLead])
    assert.equal(lead.source, 'https://seasonic.com/product/prime-tx-1600-noctua-edition/')
  assert.equal(installedStock(empty, { id, hash: 'other', components: [] }), empty)
  assert.equal(installedStock(empty, { id: 'other', hash, components: [] }), empty)
  assert.deepEqual(empty, original)
  const unknownRelease = {}
  portMeasurements({ ...product(6, id), _bundle: { version: '9.0.0', source: 'fixture' } }, unknownRelease)
  assert.deepEqual(unknownRelease, {})
})

test('侧孔被宽板盖住时保留第三个上窗，反装时随装配方向改变', () => {
  for (const sign of [1, -1]) {
    const w = (id: string, x: number, y: number, width: number, height: number, z = 4): WireGate => ({
      id,
      axis: 2,
      at: [x, sign * y, z],
      size: [width, height, 4],
    })
    const windows = [
      w('left', -20, 0, 16, 42),
      w('right', 30, 0, 18, 40),
      w('behind', 0, -52, 57, 16),
      w('tiny', 5, 0, 7, 3),
      w('upper', 25, 70, 66, 18),
      w('off-plane', 12, 1, 60, 60, 40),
    ]
    const before = structuredClone(windows)
    const get = (f: string) =>
      supplyOpenings(
        { windows, plane: 4, channels: [], anchors: [], passages: [] },
        V(0, 0, 0),
        V(12, -140 * sign, 0),
        4,
        19,
        f,
      ).map((x) => x.id)
    assert.deepEqual(get('eps'), ['left', 'right', 'upper'])
    assert.deepEqual(get('atx'), ['left', 'right'])
    assert.deepEqual(windows, before)
  }
})

test('切点保留插头直段，退化轴线、过短法向间隔不可造弯', () => {
  const start = V(2, 1, -5),
    axis = V(1, 0, 0),
    target = V(44, 65, 0)
  const corner = plugCorner(start, axis, target, 16)
  assert.ok(corner)
  const theta = axis.angleTo(target.clone().sub(corner))
  assert.ok(Math.abs(corner.distanceTo(start) - 16 * Math.tan(theta / 2)) < 1e-8)
  assert.equal(corner.z, start.z)
  assert.equal(corner.y, start.y)
  assert.equal(plugCorner(start, axis, V(25, 1, -5), 16), undefined)
  assert.equal(plugCorner(start, axis, V(3, 3, -5), 16), undefined)
})

test('固定扇线只有一面针阵，主板线两端可逐芯检查，两种长度不可互相替代', () => {
  const line: MeasuredWire = {
    kind: 'wire',
    radius: 2,
    from: [0, 0, 0],
    fromAxis: [1, 0, 0],
    to: [47, 0, 0],
    toAxis: [-1, 0, 0],
    length: 50,
    budget: 50,
    lengthMode: 'maximum',
  }
  assert.equal(hasPinFrames({ ...line, cores: 3, plugs: [face] }), false)
  assert.equal(hasPinFrames({ ...line, cores: 18, plugs: [face], commonPlug: face }), true)
  assert.equal(hasPinFrames({ ...line, cores: 8, plugs: [face, face] }), true)
  assert.equal(hasPinFrames({ ...line, cores: 5, plugs: [face], tail: face }), true)
  const one = routeSpec({ ...line, cores: 3, plugs: [face] })
  const two = routeSpec({ ...line, cores: 8, plugs: [face, face] })
  const specs = [one, two]
  const path = (i: number, length = 47): RouteCandidate => {
    const spec = required(specs[i])
    const at = V(0, i * 10, 0),
      end = V(length, i * 10, 0),
      dir = V(1, 0, 0)
    const path = new FlexPath([{ start: 0, end: length, at, dir }])
    return {
      spec,
      path,
      control: [at, end],
      radius: spec.h.radius,
      turn: 0,
      score: 0,
      clearance: 6,
      wall: 10,
      segments: [{ a: at, b: end, u: dir, r: spec.h.radius, s: 0, t: length, arc: null, flat: null }],
    }
  }
  const fixed = path(0)
  function run({ longest = 50, short = 47, blocked = false, drop = false } = {}) {
    const selected = new Map([[0, fixed]])
    const bank = new Map([
      [0, [path(0, short)]],
      [1, [path(1)]],
    ])
    const unexpected = (): never => assert.fail('Group selection should reuse existing candidate geometry')
    const tools: BankTools = {
      skeleton,
      check: unexpected,
      inspect: unexpected,
      passesThrough: unexpected,
      crossedSections: unexpected,
      clearanceTest: () => !blocked,
      rearTravel: () => 12,
      completeBundle: (groups, _requests, clear) => {
        const [a, b] = groups.map((g) => g.choices[0])
        if (!a || !b || !clear(a, b)) return
        return drop
          ? new Map([[0, a]])
          : new Map([
              [0, a],
              [1, b],
            ])
      },
      longestConductor: (_path, h) => {
        assert.equal(h, two.h)
        return longest
      },
    }
    fitWireGroup(
      selected,
      bank,
      specs,
      {
        obstacles: [],
        bounds: null,
        separateWires: true,
        tray: { plane: 0, channels: [], anchors: [], windows: [], passages: [] },
      },
      tools,
    )
    return selected
  }
  for (const sample of [
    { blocked: true },
    { longest: 50.01 },
    { longest: NaN },
    { short: 51 },
    { drop: true },
  ]) {
    const rejected = run(sample)
    assert.equal(rejected.size, 1)
    assert.equal(rejected.get(0), fixed)
  }
  const okay = run()
  assert.equal(okay.size, 2)
  assert.equal(required(okay.get(0)).longest, undefined)
  assert.equal(required(okay.get(0)).backRun, 12)
  assert.equal(required(okay.get(1)).longest, 50)
})

const wire = (family: string, av: Vector3, bv: Vector3, radius: number, cores: number) =>
  routeSpec({
    kind: 'wire',
    family,
    budget: 700,
    length: 700,
    lengthMode: 'maximum',
    minBendRadius: 22,
    from: av.toArray(),
    to: bv.toArray(),
    fromAxis: [1, 0, 0],
    toAxis: [0, 0, 1],
    psuPort: family + cores,
    cores,
    radius,
    ...(family === 'atx' ? { bundle: 'pair', commonPlug: { ...face, at: bv.toArray(), id: 'atx' } } : {}),
  })
function ports(dx = 0) {
  return [
    wire('atx', V(20 + dx, -120, 20), V(90 + dx, 80, 72), 5.2, 18),
    wire('atx', V(23 + dx, -120, 40), V(90 + dx, 56, 72), 4, 10),
    wire('gpu', V(-26 + dx, -118, -12), V(15 + dx, 0, 87), 5.4, 16),
  ]
}
function below(dx = 0, last = 65) {
  const tray: CableTray = {
    plane: 0,
    channels: [],
    anchors: [],
    passages: [],
    windows: [
      {
        id: 'entry',
        axis: 1,
        gate: { at: [42 + dx, -74, 30], size: [76, 2, 40] },
        at: [42 + dx, -74, 30],
        size: [76, 2, 40],
      },
      {
        id: 'eye',
        axis: 2,
        gate: { at: [56 + dx, -42, 0], size: [64, 21, 2] },
        at: [56 + dx, -42, 0],
        size: [64, 21, 2],
      },
    ],
  }
  const scene: RouteScene & { tray: CableTray } = {
    tray,
    separateWires: false,
    bounds: { min: [dx - 170, -198, -35], max: [dx + 170, 180, 160] },
    obstacles: [{ host: 'gpu', min: [dx - 90, -10, 16], max: [dx + last, 30, 142] }],
  }
  const specs = ports(dx)
  return { scene, specs }
}
function candidates({ scene, specs }: ReturnType<typeof below>, index = 0) {
  const geometry = lowerGeometry(scene, specs)
  const out: Vector3[][] = []
  geometry?.propose(required(specs[index]), (points) => out.push(points))
  return out
}

test('下窗候选随开孔和显卡外廓移动，较长的卡可以绕过卡端', () => {
  const first = below(),
    next = below(150),
    long = below(0, 115)
  assert.deepEqual(
    [...required(lowerGeometry(first.scene, first.specs)).leads.values()].map((e) => required(e).id),
    ['entry', 'eye', 'entry'],
  )
  for (const i of [0, 1, 2]) {
    const a = candidates(first, i),
      b = candidates(next, i)
    assert.ok(a.length > 0, '缺少第 ' + i + ' 组的可行切点')
    assert.equal(a.length, b.length)
    for (let j = 0; j < a.length; j++)
      for (const [k, p] of required(a[j]).entries())
        assert.ok(
          p
            .clone()
            .add(V(150, 0, 0))
            .distanceTo(required(b[j]?.[k])) < 1e-8,
        )
  }
  assert.ok(candidates(long, 1).length > candidates(first, 1).length)
  const masked = below()
  assert.ok(masked.scene.tray.windows[0] != null)
  delete masked.scene.tray.windows[0].gate
  assert.equal(candidates(masked).length, 0)
  const orphan = below()
  assert.ok(orphan.specs[1] != null)
  required(orphan.specs[1].h.commonPlug).id = 'other'
  assert.equal(candidates(orphan).length, 0)
  const short = below()
  assert.ok(short.specs[1] != null)
  short.specs[1].h.budget = null
  assert.equal(candidates(short).length, 0)
})

test('侧出线依赖真实孔位、背部束带和共享插头，错误朝向不能借用侧窗', () => {
  const tray: CableTray = {
    plane: 0,
    anchors: [],
    passages: [],
    channels: [{ axis: 1, size: [40, 280, 16], depth: 16, at: [60, 0, -12] }],
    windows: [
      { axis: 2, size: [28, 110, 2], at: [140, 55, 0] },
      { axis: 2, size: [80, 32, 2], at: [60, 128, 0] },
    ],
  }
  const pair = ports().slice(0, 2)
  for (const s of pair) {
    s.ta.set(0, 0, -1)
    s.av.z = -10
  }
  const generate = sideFeedGeometry(tray, pair)
  assert.equal(typeof generate, 'function')
  for (const s of pair) {
    const paths: Vector3[][] = []
    required(generate)(s, (p) => paths.push(p))
    assert.ok(paths.length)
    assert.ok(paths.every((p) => p.every((v) => v.toArray().every(Number.isFinite))))
  }
  assert.equal(sideFeedGeometry({ ...tray, channels: [] }, pair), undefined)
  assert.equal(sideFeedGeometry({ ...tray, windows: [required(tray.windows[0])] }, pair), undefined)
  assert.ok(pair[0] != null)
  pair[0].ta.z = 1
  assert.equal(sideFeedGeometry(tray, pair), undefined)
})
