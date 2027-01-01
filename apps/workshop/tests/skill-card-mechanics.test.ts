import { required } from './assertions.ts'
import type { Mesh, Node, Accessor, TypedArray } from '@gltf-transform/core'
import test from 'node:test'
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
import { Document } from '@gltf-transform/core'
import { Box3, BoxGeometry, Matrix4, Vector3 } from 'three'
import { componentIO } from '../tools/ps/precision.ts'
import { buildFitAsset } from '../engine/stock/fit-asset.ts'

// All dimensions are mm. Repeated ports share the same mesh, including
// a front shell and interior detail. Several owners use the same coating.
async function card() {
  const doc = new Document(),
    root = doc.createScene(),
    buffer = doc.createBuffer(),
    material = doc.createMaterial()
  const components: { id: string; kind: string }[] = []
  const attribute = (type: ReturnType<Accessor['getType']>, array: TypedArray) =>
    doc.createAccessor().setBuffer(buffer).setType(type).setArray(array)
  function plate(
    size: [number, number, number],
    center: [number, number, number],
    divisions: [number, number, number] = [24, 8, 1],
  ) {
    const box = new BoxGeometry(...size, ...divisions).translate(...center).scale(0.001, 0.001, 0.001)
    assert.ok(box.index != null)
    assert.ok(box.attributes.normal != null)
    assert.ok(box.attributes.position != null)
    return doc
      .createPrimitive()
      .setMaterial(material)
      .setAttribute('POSITION', attribute('VEC3', Float32Array.from(box.attributes.position.array)))
      .setAttribute('NORMAL', attribute('VEC3', Float32Array.from(box.attributes.normal.array)))
      .setIndices(attribute('SCALAR', Uint32Array.from(box.index.array)))
  }
  function owner(id: string, kind: string, mesh: Mesh, offset = 0) {
    const node = doc
      .createNode(id)
      .setExtras({ partscopeId: id })
      .setTranslation([0, offset * 0.001, 0])
    root.addChild(node.addChild(doc.createNode().setMesh(mesh)))
    components.push({ id, kind })
  }
  const edge = plate([84.3, 7, 1.57], [0, 3.5, 0])
  const board = plate([110, 48, 1.53], [12.85, 31, 0])
  const ear = plate([11.1, 0.835, 38], [-94.15, 105.4525, 16])
  const mouth = plate([11, 14, 6], [-83.55, 0, 10])
  const port = doc
    .createMesh()
    .addPrimitive(mouth)
    .addPrimitive(plate([3, 1, 0.4], [-71, 0, 10]))
  owner('x16', 'contact', doc.createMesh().addPrimitive(edge))
  owner(
    'daughter',
    'pcb',
    doc
      .createMesh()
      .addPrimitive(board)
      .addPrimitive(plate([120, 48, 1.54], [0, 31, 0], [19, 8, 1])),
  )
  // The large shroud reaches the rear plane but must remain cheap.
  owner(
    'rear',
    'mount',
    doc
      .createMesh()
      .addPrimitive(ear)
      .addPrimitive(plate([240, 103, 32], [30.95, 54, 16])),
  )
  owner('out-a', 'connector', port, 32)
  owner('out-b', 'connector', port, 52)
  const io = componentIO()
  return {
    bytes: await io.writeBinary(doc),
    data: { components },
    faces: [edge, board, ear, mouth].map((p) => required(p.getIndices()).getCount() / 3),
  }
}
test('显卡低模保留承力区，压缩同网格内的外罩和非插合件，重复插口各自量化', async () => {
  const { bytes, data, faces } = await card()
  const { asset } = await buildFitAsset(bytes, 'gpu', null, [], data)
  const result = await componentIO().readBinary(gunzipSync(asset)),
    counts = new Map<string, number>(),
    bounds = new Map<string, Box3>()
  required(result.getRoot().listScenes()[0]).traverse((node) => {
    for (const p of node.getMesh()?.listPrimitives() || []) {
      let owner: Node | null = node
      while (owner && !owner.getExtras().partscopeId) owner = owner.getParentNode()
      const key = owner?.getExtras().partscopeId
      assert.ok(typeof key === 'string')
      const v = p.getAttribute('POSITION')
      assert.ok(v != null)
      const box = new Box3(new Vector3(...v.getMinNormalized([])), new Vector3(...v.getMaxNormalized([])))
      box.applyMatrix4(new Matrix4().fromArray(node.getWorldMatrix()))
      counts.set(key, (counts.get(key) || 0) + required(p.getIndices()).getCount() / 3)
      bounds.set(key, (bounds.get(key) || new Box3()).union(box))
    }
  })
  const [edge, board, ear, mouth] = faces
  for (const [id, n] of [
    ['x16', edge],
    ['daughter', board],
    ['rear', ear],
    ['out-a', mouth],
    ['out-b', mouth],
  ] as const)
    assert.equal(counts.get(id), n, id)
  const merged = required(counts.get('static'))
  assert.ok(merged > 0 && merged < 3 * required(edge))
  for (const [id, expected] of [
    ['out-a', 32],
    ['out-b', 52],
  ] as const) {
    const b = required(bounds.get(id))
    assert.ok(expected != null)
    assert.ok(Math.abs(b.getCenter(new Vector3()).y * 1000 - expected) < 0.01)
    assert.ok(Math.abs(b.getSize(new Vector3()).y * 1000 - 14) < 0.01)
  }
  assert.ok(Math.abs(required(bounds.get('rear')).min.y * 1000 - 105.035) < 0.01)
  assert.ok(Math.abs(required(bounds.get('x16')).min.y * 1000) < 0.01)
})
test('扩展卡沿用原有无损压缩，所有承力件及可拆外罩保持原坐标', async () => {
  const { bytes, data } = await card()
  const { asset } = await buildFitAsset(bytes, 'aic', null, [], data)
  assert.ok(gunzipSync(asset).equals(bytes))
})
