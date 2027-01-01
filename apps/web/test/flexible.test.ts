import type { ValidLoop } from '@partscope/fit/cooling'
import type {
  FanMount,
  RadiatorMount,
  Rotor,
  RoutedWire,
  MeasuredWire,
  RoutingSpace,
  Barrier,
} from '@partscope/fit/types'
import { required } from './check.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3, Box3, Quaternion } from 'three'
import { bendLimits, solveFlexible, FlexPath } from '@partscope/fit/flex'
import { sanitize, encode, decode } from '@partscope/fit/selection'
import { radiatorPose } from '@partscope/fit/liquid'
import { compatibleSeat, fanAccessory, shafts } from '@partscope/fit/cooling'

const v = (a: number[]) => new Vector3(...a)
const near = (n: number, r = 0.00001) => assert.ok(Math.abs(n) < r, String(n))
const shape: MeasuredWire = {
  id: 'tube',
  kind: 'hose',
  from: [0, 0, 0],
  fromAxis: [1, 0, 0],
  to: [200, 0, 0],
  toAxis: [-1, 0, 0],
  length: 242,
  radius: 4,
  minBendRadius: 28,
}
const obstacle: Barrier = { label: '试件', min: [78, -28, -32], max: [125, 28, 29] }
const world: RoutingSpace = { obstacles: [obstacle], bounds: { min: [-10, -95, -95], max: [210, 95, 95] } }
function provePath({ path, report }: RoutedWire, line: MeasuredWire) {
  assert.ok(path instanceof FlexPath)
  assert.ok(report.ok, JSON.stringify(report))
  near(path.getPoint(0).distanceTo(v(line.from)))
  near(path.getPoint(1).distanceTo(v(line.to)))
  near(path.getTangent(0).distanceTo(v(line.fromAxis).normalize()))
  near(path.getTangent(1).distanceTo(v(line.toAxis).normalize().negate()))
  const r = bendLimits(line).radius
  if (line.lengthMode === 'maximum') assert.ok(path.getLength() <= line.length + 0.0001)
  else near(path.getLength() - line.length, 0.001)
  assert.ok(required(report.bendDegPer10) <= required(report.maxBendDegPer10))
  for (const n of [71, 256, 2048]) {
    const pts = path.getSpacedPoints(n)
    let sum = 0
    for (let i = 1; i <= n; i++) {
      const a = path.getTangent((i - 1) / n),
        b = path.getTangent(i / n)
      assert.ok(a.angleTo(b) <= path.getLength() / n / r + 1e-6)
      sum += required(pts[i]).distanceTo(required(pts[i - 1]))
    }
    if (n === 2048) near(sum - path.length, 0.002)
  }
}
test('柔性件按物理长度限弯，端点、轴向和弧长不受网格细分改变', () => {
  const [a] = solveFlexible([shape], world)
  assert.ok(a != null)
  provePath(a, shape)
  const blocker = new Box3(v(obstacle.min), v(obstacle.max))
  for (const p of required(a.path).getSpacedPoints(2048))
    assert.ok(blocker.distanceToPoint(p) >= shape.radius)
  const b = solveFlexible([shape], world)[0]
  assert.ok(b != null)
  assert.deepEqual(a.report, b.report)
  assert.ok(a.path instanceof FlexPath)
  assert.ok(b.path instanceof FlexPath)
  assert.deepEqual(a.path.getPoints(16), b.path.getPoints(16))
  const moved: MeasuredWire = {
    ...shape,
    from: [8, 22, 12],
    to: [8, 222, 12],
    fromAxis: [0, 1, 0],
    toAxis: [0, -1, 0],
  }
  provePath(required(solveFlexible([moved])[0]), moved)
})
test('薄板、侧壁、短管和无效数据不能产生穿透或伸长的假解', () => {
  const short = { ...shape, length: 190 },
    straight = { ...shape, length: 200 }
  const [a, b] = solveFlexible([short, straight], {
    obstacles: [{ label: '薄板', min: [83, -5, -5], max: [83.01, 5, 5] }],
  })
  assert.ok(a != null)
  assert.equal(a.report.reason, '长度不足')
  assert.ok(b?.report.reason != null)
  assert.match(b.report.reason, /薄板/)
  assert.equal(a.path, undefined)
  assert.equal(b.path, undefined)
  const [c] = solveFlexible([straight], { bounds: { min: [-5, -3, -3], max: [230, 3, 3] } })
  assert.ok(c != null)
  assert.equal(c.report.ok, false)
  for (const change of [{ length: '250' }, { radius: NaN }, { from: [0, 0, NaN] }, { fromAxis: [0, 0, 0] }]) {
    const [x] = solveFlexible([Object.assign({ ...shape }, change)])
    assert.ok(x != null)
    assert.equal(x.report.ok, false)
    assert.equal(x.path, undefined)
  }
})
test('两条路径共同选解并避开不同半径的线束，后面的独立回路不受阻断影响', () => {
  const a: MeasuredWire = { ...shape, fromAxis: [0, 1, 0], toAxis: [0, 1, 0], length: 288, minBendRadius: 27 }
  const b: MeasuredWire = { ...a, id: 'second', radius: 6, length: 312, from: [0, 0, 19], to: [200, 0, 19] }
  const c = { ...shape, id: 'too-short', length: 85 }
  const [x, y, z] = solveFlexible([a, c, b])
  assert.ok(x != null)
  provePath(x, a)
  provePath(required(z), b)
  assert.ok(y != null)
  assert.equal(y.report.ok, false)
  assert.ok(x.report.separation != null)
  assert.ok(x.report.separation > 0.5)
  assert.ok(z?.path != null)
  const q = z.path.getSpacedPoints(420)
  for (const p of required(x.path).getSpacedPoints(420))
    assert.ok(q.every((u) => u.distanceTo(p) > a.radius + b.radius + 0.5))
})
test('线材允许留余，插头后保留直段，弯曲极限不能通过调整采样规避', () => {
  const lead = {
    ...shape,
    kind: 'wire',
    lengthMode: 'maximum',
    length: 600,
    fromStraight: 18,
    toStraight: 22,
    maxBendDegPer10: 13,
  }
  const [straight] = solveFlexible([lead])
  assert.ok(straight != null)
  provePath(straight, lead)
  assert.equal(straight.report.slack, 400)
  const [routed] = solveFlexible([lead], world)
  assert.ok(routed != null)
  provePath(routed, lead)
  assert.ok(routed.path != null)
  near(routed.path.getPoint(18 / routed.path.length).distanceTo(v([18, 0, 0])))
  near(routed.path.getPoint(1 - 22 / routed.path.length).distanceTo(v([178, 0, 0])))
  const [failed] = solveFlexible([{ ...lead, maxBendDegPer10: 1 }], world)
  assert.ok(failed != null)
  assert.equal(failed.report.ok, false)
  const cfg = { cooler: 'loop', chassis: 'frame', hoseBend: 9.5, wireBend: 23, hideWires: true }
  assert.deepEqual(decode(encode(cfg).split('/').pop()), cfg)
  assert.deepEqual(sanitize({ hoseBend: -1, wireBend: 999, paths: [{}], hideWires: 'yes' }), {})
})
test('冷排调转后两端坐标随安装面变换，水室与风扇有独立避障空间', () => {
  const rad: ValidLoop = {
    parts: ['radiator', 'left', 'right'],
    span: 240,
    at: [0, 0, 0],
    into: [0, 0, 1],
    along: [1, 0, 0],
    size: [275, 120, 27],
    stackDepth: 52,
    fans: ['left', 'right'].map((frame, i) => ({
      frame,
      rotor: frame + '-rotor',
      axis: [0, 0, 1],
      center: [i * 120 - 60, 0, 39.5],
    })),
    center: [3, 0, 13.5],
    hoses: [28, -28].map((y, i) => ({
      id: 'hose-' + i,
      from: [0, y, 96],
      fromAxis: [1, 0, 0],
      radius: 6,
      length: 360,
      to: [130, y, 38],
      toAxis: [0, 0, 1],
    })),
  }
  const target: RadiatorMount = {
    owner: 'rail',
    size: 240,
    fanIds: [],
    label: 'Top',
    id: 's',
    at: [9, 200, 20],
    along: [1, 0, 0],
    into: [0, -1, 0],
  }
  const a = radiatorPose(rad, target),
    b = radiatorPose(rad, target, true)
  assert.deepEqual(required(a.ports[0]).to, [139, 162, 48])
  assert.deepEqual(required(b.ports[0]).to, [-121, 162, -8])
  assert.equal(a.solids.length, 3)
  for (const p of [a, b]) {
    for (const cap of p.solids)
      for (const port of p.ports)
        assert.ok(new Box3(v(cap.min), v(cap.max)).distanceToPoint(v(port.to)) >= 10)
    const q = new Quaternion().setFromUnitVectors(v([0, 0, 1]), v(required(p.ports[0]).toAxis))
    near(v([0, 0, 1]).applyQuaternion(q).distanceTo(v(target.into)))
  }
})
test('同直径不替代专用孔距，拆防护网与拆两侧防振垫单独处理，转轴不重复', () => {
  const fan = { diameter: 120, thickness: 27, nominal: 25, pitch: 105, padIds: ['pads'] }
  assert.deepEqual(required(fanAccessory(fan)).ids, ['pads'])
  assert.equal(required(fanAccessory({ ...fan, guard: { ids: ['wire'], depth: 2 } })).front, 2)
  const seat: FanMount = {
    id: 'seat',
    label: 'Test fan',
    owner: 'panel',
    size: 120,
    at: [0, 0, 0],
    into: [0, 0, 1],
  }
  assert.equal(compatibleSeat({ ...seat, pitch: 104.8 }, fan), false)
  assert.equal(compatibleSeat({ ...seat, pitch: 105, maxThickness: 25 }, fan), true)
  assert.equal(compatibleSeat({ ...seat, pitch: 105, maxThickness: 24.9 }, fan), false)
  assert.equal(compatibleSeat({ ...seat, pitch: 105 }, { ...fan, pattern: 'special' }), false)
  assert.ok(compatibleSeat({ ...seat, pitch: 105, pattern: 'special' }, { ...fan, pattern: 'special' }))
  const motor: Rotor = { center: [0, 2, 0], axis: [0, 0, 1], ids: ['fan-a', 'hub-a'] }
  assert.equal(shafts({ rotors: [motor, motor, { ...motor, ids: ['other'], axis: [0, 0, 0] }] }).length, 1)
})
