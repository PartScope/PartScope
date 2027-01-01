import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { NodeIO, Document, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { Matrix4, Vector3 } from 'three'
import { gunzipSync } from 'node:zlib'
import { buildFitAsset } from '../apps/workshop/engine/stock/fit-asset.ts'

test('fit GLB retains each instance tangent across a rotated or mirrored join', async () => {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setLogger(new Logger(Logger.Verbosity.ERROR))
  const doc = new Document(),
    buffer = doc.createBuffer()
  const vec = (kind: 'VEC2' | 'VEC3' | 'VEC4', values: number[]) =>
    doc.createAccessor().setType(kind).setBuffer(buffer).setArray(new Float32Array(values))
  const scene = doc.createScene(),
    mesh = doc.createMesh()
  const p = doc
    .createPrimitive()
    .setAttribute('POSITION', vec('VEC3', [0, 0, 0, 1, 0, 0, 0, 1, 0]))
    .setAttribute('NORMAL', vec('VEC3', [0, 0, 1, 0, 0, 1, 0, 0, 1]))
    .setAttribute('TANGENT', vec('VEC4', [1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1]))
    .setAttribute('TEXCOORD_0', vec('VEC2', [0, 0, 1, 0, 0, 1]))
  mesh.addPrimitive(p)
  // Deliberately share the input mesh. No mutation may leak to its siblings.
  const frames: [number, number, number, number][] = [
    [0, 1, 0, 1],
    [10, 0, 1, 1],
    [20, -1, 0, -1],
    [30, 0, -1, 1],
  ]
  for (const [x, tx, ty, w] of frames) {
    const turn = w === -1 ? 0 : Math.atan2(ty, tx)
    scene.addChild(
      doc
        .createNode()
        .setMesh(mesh)
        .setTranslation([x, 0, 0])
        .setScale([w, 1, 1])
        .setRotation([0, 0, Math.sin(turn / 2), Math.cos(turn / 2)]),
    )
  }
  const { asset } = await buildFitAsset(await io.writeBinary(doc), 'psu', {})
  const check = await io.readBinary(gunzipSync(asset)),
    found = new Set<number>()
  required(check.getRoot().listScenes()[0]).traverse((node) => {
    const mat = new Matrix4().fromArray(node.getWorldMatrix())
    for (const prim of node.getMesh()?.listPrimitives() || []) {
      const pos = prim.getAttribute('POSITION'),
        t = prim.getAttribute('TANGENT')
      assert.ok(t)
      assert.ok(!prim.listSemantics().some((k) => k.startsWith('_PARTSCOPE_WORLD')))
      for (let i = 0; i < t.getCount(); i++) {
        const v: number[] = [],
          u: number[] = []
        assert.ok(pos != null)
        pos.getElement(i, v)
        t.getElement(i, u)
        const x = new Vector3().fromArray(v).applyMatrix4(mat).x
        const idx = Math.round(x / 10),
          [, tx, ty, hand] = required(frames[idx])
        const dir = new Vector3().fromArray(u).transformDirection(mat)
        assert.ok(dir.distanceTo(new Vector3(tx, ty, 0)) < 0.002)
        assert.equal(required(u[3]) * Math.sign(mat.determinant()), hand)
        found.add(idx)
      }
    }
  })
  assert.equal(found.size, 4)
})
