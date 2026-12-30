import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { hasPinFrames } from '../../../packages/fit/src/conductors.js'
import { fitWireGroup, plugCorner } from '../../../packages/fit/src/wire-group.js'
import { supplyOpenings } from '../../../packages/fit/src/tray-routes.js'
import { lowerGeometry } from '../../../packages/fit/src/lower-bank.js'
import { sideFeedGeometry } from '../../../packages/fit/src/side-bank.js'
import { portMeasurements, installedStock } from '@partscope/fit/installed-ports'

const V = (x, y, z) => new Vector3(x, y, z)
const face = { up: [0, 1, 0] }

test('原配线按同版资料设总长，保留包内数据及未识别版次', () => {
  const id = 'prime-tx-1600-noctua-edition',
    hash = 'v-3e1b062e22b94b'
  for (const version of ['1.0.1', '1.1.1']) {
    const p = { id, type: 6, _bundle: { version } }
    const lead = { overallLength: 525, source: 'supplied' }
    const actual = { boardLead: lead }
    portMeasurements(p, actual)
    assert.equal(actual.cpuLead.overallLength, 700)
    assert.equal(actual.boardLead, lead)
    assert.equal(actual.gpuLead.overallLength, 700)
  }
  const empty = {}
  const a = installedStock(empty, { id, hash })
  assert.equal(a.boardLead.overallLength, 610)
  assert.equal(a.cpuLead.overallLength, 700)
  assert.equal(a.gpuLead.overallLength, 700)
  for (const lead of [a.boardLead, a.cpuLead, a.gpuLead])
    assert.equal(lead.source, 'https://seasonic.com/product/prime-tx-1600-noctua-edition/')
  assert.equal(installedStock(empty, { id, hash: 'other' }), empty)
  assert.equal(installedStock(empty, { id: 'other', hash }), empty)
  portMeasurements({ id, type: 6, _bundle: { version: '9.0.0' } }, empty)
  assert.deepEqual(empty, {})
})

test('侧孔被宽板盖住时保留第三个上窗，反装时随装配方向改变', () => {
  for (const sign of [1, -1]) {
    const w = (id, x, y, width, height, z = 4) => ({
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
    const get = (f) =>
      supplyOpenings({ windows, plane: 4 }, V(0, 0, 0), V(12, -140 * sign, 0), 4, 19, f).map((x) => x.id)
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
  assert.equal(hasPinFrames({ cores: 3, plugs: [face] }), false)
  assert.equal(hasPinFrames({ cores: 18, plugs: [face], commonPlug: face }), true)
  assert.equal(hasPinFrames({ cores: 8, plugs: [face, face] }), true)
  assert.equal(hasPinFrames({ cores: 5, plugs: [face], tail: face }), true)
  const one = { h: { kind: 'wire', cores: 3, plugs: [face], budget: 50, length: 50 } }
  const two = { h: { kind: 'wire', cores: 8, plugs: [face, face], budget: 50, length: 50 } }
  const specs = [one, two],
    fixed = { segments: ['fixed'] }
  const path = (i, length = 47) => ({ spec: specs[i], segments: [i], path: { length } })
  function run({ longest = 50, short = 47, blocked = false, drop = false } = {}) {
    const selected = new Map([[0, fixed]])
    const bank = new Map([
      [0, [path(0, short)]],
      [1, [path(1)]],
    ])
    const tools = {
      clearanceTest: () => !blocked,
      rearTravel: () => 12,
      completeBundle: (groups, requests, clear) => {
        const [a, b] = groups.map((g) => g.choices[0])
        if (!a || !b || !clear(a, b)) return
        return drop
          ? new Map([[0, a]])
          : new Map([
              [0, a],
              [1, b],
            ])
      },
      longestConductor: (p, h) => {
        assert.equal(h, two.h)
        return longest
      },
    }
    fitWireGroup(selected, bank, specs, { separateWires: true, tray: { plane: 0 } }, tools)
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
  assert.equal(okay.get(0).longest, undefined)
  assert.equal(okay.get(0).backRun, 12)
  assert.equal(okay.get(1).longest, 50)
})

const wire = (family, av, bv, radius, cores) => ({
  av,
  bv,
  minR: 22,
  ta: V(1, 0, 0),
  tb: V(0, 0, 1),
  allowSlack: true,
  h: {
    kind: 'wire',
    family,
    budget: 700,
    psuPort: family + cores,
    cores,
    radius,
    ...(family === 'atx' ? { bundle: 'pair', commonPlug: { id: 'atx' } } : {}),
  },
})
function ports(dx = 0) {
  return [
    wire('atx', V(20 + dx, -120, 20), V(90 + dx, 80, 72), 5.2, 18),
    wire('atx', V(23 + dx, -120, 40), V(90 + dx, 56, 72), 4, 10),
    wire('gpu', V(-26 + dx, -118, -12), V(15 + dx, 0, 87), 5.4, 16),
  ]
}
function below(dx = 0, last = 65) {
  const tray = {
    plane: 0,
    windows: [
      { id: 'entry', axis: 1, gate: true, at: [42 + dx, -74, 30], size: [76, 2, 40] },
      { id: 'eye', axis: 2, gate: true, at: [56 + dx, -42, 0], size: [64, 21, 2] },
    ],
  }
  const scene = {
    tray,
    bounds: { min: [dx - 170, -198, -35] },
    obstacles: [{ host: 'gpu', min: [dx - 90, -10, 16], max: [dx + last, 30, 142] }],
  }
  const specs = ports(dx)
  return { scene, specs }
}
function candidates({ scene, specs }, index = 0) {
  const geometry = lowerGeometry(scene, specs)
  const out = []
  geometry?.propose(specs[index], (points) => out.push(points))
  return out
}

test('下窗候选随开孔和显卡外廓移动，较长的卡可以绕过卡端', () => {
  const first = below(),
    next = below(150),
    long = below(0, 115)
  assert.deepEqual(
    [...lowerGeometry(first.scene, first.specs).leads.values()].map((e) => e.id),
    ['entry', 'eye', 'entry'],
  )
  for (const i of [0, 1, 2]) {
    const a = candidates(first, i),
      b = candidates(next, i)
    assert.ok(a.length > 0, '缺少第 ' + i + ' 组的可行切点')
    assert.equal(a.length, b.length)
    for (let j = 0; j < a.length; j++)
      for (const [k, p] of a[j].entries())
        assert.ok(
          p
            .clone()
            .add(V(150, 0, 0))
            .distanceTo(b[j][k]) < 1e-8,
        )
  }
  assert.ok(candidates(long, 1).length > candidates(first, 1).length)
  const masked = below()
  masked.scene.tray.windows[0].gate = false
  assert.equal(candidates(masked).length, 0)
  const orphan = below()
  orphan.specs[1].h.commonPlug.id = 'other'
  assert.equal(candidates(orphan).length, 0)
  const short = below()
  short.specs[1].h.budget = null
  assert.equal(candidates(short).length, 0)
})

test('侧出线依赖真实孔位、背部束带和共享插头，错误朝向不能借用侧窗', () => {
  const tray = {
    plane: 0,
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
    const paths = []
    generate(s, (p) => paths.push(p))
    assert.ok(paths.length)
    assert.ok(paths.every((p) => p.every((v) => v.toArray().every(Number.isFinite))))
  }
  assert.equal(sideFeedGeometry({ ...tray, channels: [] }, pair), undefined)
  assert.equal(sideFeedGeometry({ ...tray, windows: [tray.windows[0]] }, pair), undefined)
  pair[0].ta.z = 1
  assert.equal(sideFeedGeometry(tray, pair), undefined)
})
