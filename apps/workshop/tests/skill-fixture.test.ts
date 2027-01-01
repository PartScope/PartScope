import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Matrix4 } from 'three'
import { Document, NodeIO } from '@gltf-transform/core'
import { fixture, nearestSurface } from '../tools/ps/fixture.ts'

const block = (x: number, z: number, segments: number) => {
  const g = new BoxGeometry(8, 8, 2, segments, segments, segments)
  g.clearGroups()
  g.translate(x, 0, z)
  g.computeBoundingBox()
  assert.ok(g.boundingBox != null)
  const bounds = g.boundingBox.clone()
  return { id: x + '-' + z, bounds, meshes: [{ g, bounds, m: new Matrix4(), inv: new Matrix4() }] }
}
test('薄板量规到细分件的最近距离不受前一次查询的叶子框影响', () => {
  const a = block(100, 0, 1),
    b = block(100, 4, 6)
  for (const x of [-100, 100, -100]) {
    assert.equal(nearestSurface(block(x, 0, 5), block(x, 4, 6), 5)?.gap, 2)
    const gap = nearestSurface(a, b, 5)
    assert.equal(gap?.gap, 2)
    assert.equal(gap.trayPoint[2], 1)
    assert.equal(gap.partPoint[2], 3)
    assert.equal(nearestSurface(a, b, 1.99), undefined)
    assert.equal(required(nearestSurface(b, a, 5)).gap, 2)
  }
})
test('同一 GLB 中共用索引的分件可按不同空间顺序构造 BVH', async () => {
  const doc = new Document(),
    scene = doc.createScene(),
    buf = doc.createBuffer()
  const indices = doc
    .createAccessor()
    .setBuffer(buf)
    .setType('SCALAR')
    .setArray(Uint16Array.from({ length: 120 }, (_, i) => i))
  for (const sign of [-1, 1]) {
    const pts: number[] = []
    for (let n = 0; n < 40; n++) {
      const x = ((n % 2 ? -1 : 1) * n * sign) / 100
      pts.push(x, 0, 0, x + 0.002, 0, 0, x, 0.002, 0)
    }
    const attr = doc.createAccessor().setBuffer(buf).setType('VEC3').setArray(new Float32Array(pts))
    const primitive = doc.createPrimitive().setIndices(indices).setAttribute('POSITION', attr)
    scene.addChild(doc.createNode('side' + sign).setMesh(doc.createMesh().addPrimitive(primitive)))
  }
  const [first, second] = await fixture(await new NodeIO().writeBinary(doc))
  assert.ok(second != null)
  assert.ok(second.meshes[0] != null)
  assert.ok(first)
  const index = required(second.meshes[0].g.index)
  assert.notEqual(required(first.meshes[0]?.g.index).array.buffer, index.array.buffer)
  const before = index.array.slice()
  nearestSurface(first, block(0, 4, 2), 8)
  assert.deepEqual(required(second.meshes[0].g.index).array, before)
})
