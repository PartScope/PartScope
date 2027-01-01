import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BufferGeometry,
  BoxGeometry,
  Float32BufferAttribute,
  Shape,
  Path,
  ExtrudeGeometry,
  TorusGeometry,
  Vector3,
} from 'three'
import { mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'
import { flatCaps, surfaceUV } from '../tools/ps/surface.ts'
import { diagnoseSurface } from '../tools/ps/surface-audit.ts'

const check = (g: BufferGeometry) =>
  diagnoseSurface(
    Float32Array.from(required(g.attributes.position).array),
    Float32Array.from(required(g.attributes.normal).array),
    g.attributes.tangent && Float32Array.from(g.attributes.tangent.array),
    g.index?.array,
  )
test('screw holes do not pull the face normal across a flat plate', () => {
  const s = new Shape()
  s.absarc(0, 0, 22, 0, Math.PI * 2, false)
  for (const [x, y, r] of [
    [0, 0, 7],
    [-14, 0, 1.2],
    [9, 9, 1.2],
    [9, -9, 1.2],
  ] as const) {
    const h = new Path()
    h.absarc(x, y, r, 0, 2 * Math.PI, true)
    s.holes.push(h)
  }
  const raw = new ExtrudeGeometry(s, {
    bevelThickness: 0.07,
    depth: 1.48,
    bevelSize: 0.07,
    bevelSegments: 1,
    curveSegments: 36,
  })
  const bad = toCreasedNormals(raw, 0.365 * Math.PI)
  assert.ok(check(mergeVertices(bad)).distorted > 200)
  const good = flatCaps(bad.clone())
  const n = good.attributes.normal,
    p = good.attributes.position
  let caps = 0,
    slopes = 0
  for (let k = 0; k < required(p).count; k += 3) {
    if (required(p).getZ(k) === required(p).getZ(k + 1) && required(p).getZ(k) === required(p).getZ(k + 2)) {
      for (let j = k; j < k + 3; j++) assert.equal(Math.abs(required(n).getZ(j)), 1)
      caps++
    } else if (Math.abs(required(n).getZ(k)) > 0.1 && Math.abs(required(n).getZ(k)) < 0.99) slopes++
  }
  assert.ok(caps > 400 && slopes > 100)
  assert.equal(check(mergeVertices(good)).distorted, 0)
  assert.ok(bad.attributes.position != null)
  assert.deepEqual(required(good.attributes.position).array, bad.attributes.position.array)
})
test('projection never straddles a change of axis or reflection', () => {
  const g = new BoxGeometry(21, 16, 9)
  g.deleteAttribute('uv')
  const shared = mergeVertices(g.deleteAttribute('normal'))
  shared.computeVertexNormals()
  assert.ok(shared.attributes.position != null)
  assert.equal(shared.attributes.position.count, 8)
  const unrolled = surfaceUV(shared)
  assert.equal(required(unrolled.attributes.position).count, 24)
  assert.equal(required(unrolled.index).count, 36)
  unrolled.computeTangents()
  assert.equal(check(unrolled).flips, 0)
  for (let k = 0; k < required(unrolled.index).count; k += 3) {
    const [i, j, h] = required(unrolled.index).array.subarray(k, k + 3)
    const uv = unrolled.attributes.uv
    assert.ok(h != null)
    assert.ok(i != null)
    assert.ok(j != null)
    assert.ok(uv != null)
    const det =
      (uv.getX(j) - uv.getX(i)) * (uv.getY(h) - uv.getY(i)) -
      (uv.getX(h) - uv.getX(i)) * (uv.getY(j) - uv.getY(i))
    assert.ok(det > 0)
  }
  const ring = new TorusGeometry(20, 1.2, 14, 90)
  const initial = ring.attributes.uv
  assert.equal(surfaceUV(ring).attributes.uv, initial)
  const raw = ring.toNonIndexed()
  assert.ok(raw.attributes.position != null)
  assert.equal(
    required(surfaceUV(raw.deleteAttribute('uv')).attributes.uv).count,
    raw.attributes.position.count,
  )
})
test('isolates a mirrored tangent, a discontinuity and a reversed face', () => {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3))
  g.setAttribute('normal', new Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3))
  g.setAttribute('tangent', new Float32BufferAttribute([1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, -1], 4))
  assert.equal(check(g).flips, 1)
  assert.ok(g.attributes.tangent != null)
  g.attributes.tangent.setXYZW(2, -1, 0, 0, 1)
  assert.equal(check(g).abrupt, 1)
  g.setIndex([2, 1, 0])
  assert.equal(check(g).inverted, 1)
  g.setIndex([0, 1, 2])
  g.attributes.tangent.setXYZW(2, 1, 0, 0, 1)
  assert.equal(check(g).abrupt, 0)
  const r = new Vector3()
  assert.ok(g.attributes.normal != null)
  assert.equal(r.fromBufferAttribute(g.attributes.normal, 2).z, 1)
})
