import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { projectedEnvelope } from '../engine/crew/evidence/photogrammetry.ts'

function pose(yaw: number, pitch: number, depth: number, parallel = false) {
  const C = Math.cos(yaw),
    S = Math.sin(yaw),
    c = Math.cos(pitch),
    s = Math.sin(pitch)
  function snap(x?: number, y?: number, z = 0): [number, number] {
    assert.ok(x != null)
    assert.ok(y != null)
    const X = C * x + S * z,
      Y = s * S * x + c * y - s * C * z,
      Z = -c * S * x + s * y + c * C * z
    const scale = parallel ? 9 : 2460 / (260 + Z)
    return [800 + scale * X, 700 + scale * Y]
  }
  return {
    size: [1600, 1400],
    match: (
      [
        [-64, -22],
        [64, -22],
        [64, 22],
        [-64, 22],
        [25, 3],
        [3, 14],
      ] as const
    ).map(([x, y]) => [[800 + 9 * x, 700 + 9 * y], snap(x, y)]),
    rays: [-22, 22].map((y) => [snap(64, y), snap(64, y, depth)]),
  }
}
const params = {
  reference: 120,
  span: [
    [260, 801],
    [1340, 801],
  ],
  outline: [
    [224, 502],
    [1376, 898],
  ],
}
for (const parallel of [true, false]) {
  test(
    'exterior caliper with two ' + (parallel ? 'orthographic' : 'perspective') + ' views and multiple rays',
    () => {
      const r = projectedEnvelope({
        ...params,
        views: [pose(0.6, -0.38, 7.8, parallel), pose(-0.75, -0.28, 7.8, parallel)],
      })
      assert.equal(r.consistent, true)
      assert.equal(r.depth, 7.8)
      assert.deepEqual([r.width, r.height], [128, 44])
      assert.equal(required(r.checks[1]).method, parallel ? 'parallel' : 'perspective')
    },
  )
}
test('conflicting depth samples cannot provide envelope thickness', () => {
  const a = pose(0.82, 0.31, 7.8),
    b = pose(-0.55, 0.27, 10)
  assert.equal(projectedEnvelope({ ...params, views: [a, b] }).depth, null)
  assert.ok(b.rays[0] != null)
  b.rays[0].reverse()
  assert.equal(required(projectedEnvelope({ ...params, views: [a, b] }).checks[1]).usable, false)
  assert.throws(() =>
    projectedEnvelope({
      ...params,
      span: [
        [777, 99],
        [838, 109],
      ],
      views: [a, b],
    }),
  )
})
