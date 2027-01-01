import type { ValidLoop } from '@partscope/fit/cooling'
import { routeSpec } from './fixtures/routes.ts'
import type { Pair, RadiatorMount, Bounds, RouteScene, MeasuredWire } from '@partscope/fit/types'
import { required } from './check.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { clearPortSlide } from '@partscope/fit/liquid'
import { solveFlexible } from '@partscope/fit/flex'
import { hoseReturn } from '../../../packages/fit/src/hose-detour.ts'

function fixture(toStraight: number) {
  const holes = [-60, 60].flatMap((x) =>
    [-52.5, 52.5].flatMap((a) => [-52.5, 52.5].map((b): [number, number] => [x + a, b])),
  )
  const mount = {
    version: 1,
    bore: 3.2,
    depth: 3.5,
    holes,
    fastener: { major: 3, shaft: 2.9, head: 6.8, height: 3, insert: 2.6 },
  }
  const loop: ValidLoop = {
    parts: ['radiator', 'fan-0', 'fan-1'],
    span: 240,
    size: [280, 120, 27],
    center: [0, 0, 13.5],
    stackDepth: 52,
    at: [0, 0, 0],
    along: [1, 0, 0],
    into: [0, 0, 1],
    fans: [-60, 60].map((x, i) => ({
      frame: 'fan-' + i,
      rotor: 'blades-' + i,
      axis: [0, 0, 1],
      center: [x, 0, 40],
    })),
    mount,
    hoses: [-12, 12].map((y, i) => ({
      id: 'hose-' + i,
      from: [0, y, 100],
      fromAxis: [-1, 0, 0],
      length: 360,
      to: [-130, y, 40],
      toAxis: [0, 0, 1],
      radius: 6,
      toStraight,
    })),
  }
  const carrier: NonNullable<RadiatorMount['carrier']> = {
    inspect: [],
    steps: [],
    version: 1,
    travel: [-3, 123],
    headroom: 6,
    sheet: 1.3,
    profile: [
      [-4, -2.5],
      [4, -2.5],
      [4, 2.5],
      [-4, 2.5],
    ],
    slots: [...holes, ...holes.slice(-4).map(([x, y]): Pair => [x + 120, y])].map((at) => ({
      at,
      owner: 'rail',
    })),
  }
  const target: RadiatorMount = {
    size: 240,
    label: 'Top',
    owner: 'rail',
    id: 'top',
    at: [0, 0, 0],
    along: [1, 0, 0],
    into: [0, -1, 0],
    carrier,
    fanIds: [],
  }
  const wall: Bounds = { min: [-135, -100, -90], max: [-134, 1, 90] }
  return (offset?: number, obstacles = [wall]) => clearPortSlide(loop, target, false, offset, obstacles)
}

test('排口靠墙时仅沿原挂轨选合法孔组，保留用户钉死的零偏移和无障碍位置', () => {
  for (const straight of [0, 7]) {
    const fit = fixture(straight)
    const pose = fit()
    assert.equal(pose.fixture.ok, true)
    assert.equal(pose.flip, false)
    assert.equal(pose.id, 'top')
    assert.ok(pose.fixture.slide > 110)
    assert.ok(
      pose.fixture.ranges.some(
        ([a, b]) => required(pose.fixture.slide) >= a && required(pose.fixture.slide) <= b,
      ),
    )
    assert.equal(fit(0).fixture.slide, 0)
    assert.equal(fit(1).fixture.slide, 1)
    assert.equal(fit(undefined, []).fixture.slide, 0)
  }
})

test('垂直出口余管形成连续圆弧，实际长度、两端方向和曲率上限保持', () => {
  const h: MeasuredWire & { minBendRadius: number } = {
    kind: 'hose',
    bundle: 'pair',
    id: 'tube',
    from: [0, 0, 0],
    fromAxis: [0, 0, 1],
    fromStraight: 7,
    to: [22, 152, 31],
    toAxis: [0, -1, 0],
    toStraight: 7,
    length: 450,
    radius: 6.2,
    minBendRadius: 34,
  }
  const world: RouteScene = {
    separateWires: false,
    bounds: { min: [-220, -30, -60], max: [220, 180, 112] },
    obstacles: [],
  }
  const args = routeSpec(h)
  const { ta, tb } = args
  const paths: Vector3[][] = []
  hoseReturn(args, world, (p) => {
    paths.push(p)
    return true
  })
  assert.ok(paths.length)
  for (const path of paths) {
    const distance = path.slice(1).reduce((n, p, i) => n + p.distanceTo(required(path[i])), 0)
    const radius = (distance - args.free) / (4 * (2 - Math.PI / 2))
    assert.ok(radius >= h.minBendRadius)
    for (let i = 1; i < path.length - 1; i++) {
      assert.ok(path[i] != null)
      const a = required(path[i])
          .clone()
          .sub(required(path[i - 1])),
        b = required(path[i + 1])
          .clone()
          .sub(required(path[i]))
      assert.ok(Math.abs(a.dot(b)) < 1e-5)
    }
  }
  const back: MeasuredWire = { ...h, id: 'return', from: [24, 0, 0], to: [22, 152, 7] }
  const [first, other] = solveFlexible([h, back], world)
  const { path, report } = required(first)
  assert.ok(path)
  assert.ok(report.ok, report.reason)
  assert.ok(other != null)
  assert.ok(other.report.ok, other.report.reason)
  assert.ok(Math.abs(path.length - h.length) < 1e-4)
  assert.ok(other.path != null)
  assert.ok(Math.abs(other.path.length - back.length) < 1e-4)
  assert.ok(path.getTangent(0).dot(ta) > 0.999999)
  assert.ok(path.getTangent(1).dot(tb) < -0.999999)
  assert.ok(required(report.bendDegPer10) <= required(report.maxBendDegPer10))
  const [short] = solveFlexible([{ ...h, length: 100 }, back], world)
  assert.ok(short != null)
  assert.equal(short.report.ok, false)
  assert.ok(short.report.reason != null)
  assert.match(short.report.reason, /长度不足/)
})
