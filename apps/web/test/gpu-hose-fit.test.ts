import type { MeasuredWire, RoutingSpace } from '@partscope/fit/types'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from 'three'
import { solveFlexible } from '@partscope/fit/flex'

function rig() {
  // Fixed horizontal sockets on a card, returning into a low radiator.
  const lines = [1, -1].map((side): MeasuredWire => ({
    id: 'line-' + side,
    bundle: 'gpu-loop',
    family: 'gpu-hose',
    kind: 'gpu-hose',
    from: [14, 1, 17 + side * 10],
    to: [-231, -86, 19 + side * 28],
    fromAxis: [1, 0, 0],
    toAxis: [0, 1, 0],
    length: 424,
    minBendRadius: 38,
    radius: 6.52,
  }))
  const world: RoutingSpace = { bounds: { min: [-262, -272, -121], max: [268, 272, 118] }, obstacles: [] }
  return { lines, world }
}
test('fixed GPU hoses keep both socket axes, exact lengths, and bend limits', () => {
  const { lines, world } = rig()
  const original = structuredClone(lines)
  const result = solveFlexible(lines, world)
  assert.deepEqual(lines, original)
  assert.equal(result.length, 2)
  const v = (point: number[]) => new Vector3(...point)
  for (const [i, { path, report }] of result.entries()) {
    assert.ok(report.ok, report.reason)
    const h = original[i]
    assert.ok(h != null)
    assert.ok(path != null)
    assert.ok(Math.abs(path.length - h.length) < 1e-4)
    assert.ok(path.getPoint(0).distanceTo(v(h.from)) < 1e-4)
    assert.ok(path.getPoint(1).distanceTo(v(h.to)) < 1e-4)
    assert.ok(path.getTangent(0).dot(v(h.fromAxis)) > 0.99999)
    assert.ok(path.getTangent(1).dot(v(h.toAxis)) < -0.99999)
    assert.ok(report.bendDegPer10 != null)
    assert.ok(report.maxBendDegPer10 != null)
    assert.ok(report.bendDegPer10 <= report.maxBendDegPer10)
  }
})
test('a fixed GPU outlet cannot escape a steel obstruction or gain hose length', () => {
  const { lines, world } = rig()
  world.obstacles = [{ label: '钢板', min: [17, -58, -55], max: [19, 60, 60] }]
  const blocked = solveFlexible(lines, world)
  assert.ok(blocked.every((row) => !row.report.ok && !row.path))
  world.obstacles = []
  assert.ok(lines[0] != null)
  lines[0].length = 135
  const [short] = solveFlexible(lines, world)
  assert.ok(short != null)
  assert.equal(short.report.ok, false)
  assert.ok(short.report.reason != null)
  assert.match(short.report.reason, /长度不足/)
})
