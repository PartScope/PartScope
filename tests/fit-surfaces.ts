import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Document, NodeIO, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { MeshoptSimplifier } from 'meshoptimizer'
import { CylinderGeometry, PlaneGeometry } from 'three'
import { gunzipSync } from 'node:zlib'
import { buildFitAsset } from '../apps/workshop/engine/stock/fit-asset.ts'
import {
  assertFitSurface,
  keepFrame,
  simplifySurface,
  surveyFit,
} from '../apps/workshop/engine/stock/fit-surface.ts'

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).setLogger(new Logger(Logger.Verbosity.ERROR))
function part() {
  const d = new Document(),
    b = d.createBuffer(),
    scene = d.createScene()
  function mesh(p: ArrayLike<number>, n: ArrayLike<number>, idx: ArrayLike<number>) {
    const attr = (type: 'VEC3' | 'SCALAR', values: Float32Array<ArrayBuffer> | Uint32Array<ArrayBuffer>) =>
      d.createAccessor().setBuffer(b).setType(type).setArray(values)
    const primitive = d
      .createPrimitive()
      .setAttribute('POSITION', attr('VEC3', new Float32Array(p)))
      .setAttribute('NORMAL', attr('VEC3', new Float32Array(n)))
      .setIndices(attr('SCALAR', new Uint32Array(idx)))
    const mesh = d.createMesh().addPrimitive(primitive)
    return mesh
  }
  return { d, scene, mesh }
}

test('fit audit rejects corrupt normals, reversed faces and zero-area caps independently', () => {
  const a = part()
  const p = [0, 0, 0, 0.001, 0, 0, 0, 0.001, 0]
  a.mesh(p, [0, 0, 1, 0, 0, 1, 0, 0, 1], [0, 1, 2, 0, 2, 1, 0, 2, 2])
  a.mesh(p, [0, 0, 0.5, 0, 0, 1, 0, 0, 1], [0, 1, 2])
  const r = surveyFit(a.d)
  assert.equal(r.back, 1)
  assert.equal(r.degenerate, 1)
  assert.equal(r.nonUnit, 1)
  assert.equal(r.triangles, 4)
  assert.throws(() => assertFitSurface(a.d), /Invalid assembly surfaces/)
})

test('an independent foil-thin part must not collapse when joined far from its own origin', async () => {
  const { d, scene, mesh } = part(),
    n = [0, 0, 1, 0, 0, 1, 0, 0, 1]
  const foil = mesh([0, 0, 0, 0.004, 0, 0, 0.002, 1e-8, 0], n, [0, 1, 2])
  const base = mesh([0, 0, 0, 0.004, 0, 0, 0.002, 0.009, 0], n, [0, 1, 2])
  assert.ok(keepFrame(foil))
  assert.equal(keepFrame(base), false)
  for (const m of [base, foil]) scene.addChild(d.createNode().setMesh(m).setTranslation([0.1, 0.5, 0]))
  const { asset } = await buildFitAsset(await io.writeBinary(d), 'psu', {})
  const result = assertFitSurface(await io.readBinary(gunzipSync(asset)))
  assert.equal(result.triangles, 2)
})

test('lower-cost surfaces retain distinct endcaps and do not discard a tiny isolated island', async () => {
  await MeshoptSimplifier.ready
  const p: number[] = [],
    n: number[] = [],
    idx: number[] = [],
    ends: number[] = []
  const add = (g: CylinderGeometry | PlaneGeometry) => {
    assert.ok(g.index && g.attributes.position && g.attributes.normal)
    const base = p.length / 3
    for (const i of g.index.array) idx.push(i + base)
    p.push(...g.attributes.position.array)
    n.push(...g.attributes.normal.array)
    ends.push(p.length / 3)
    g.dispose()
  }
  add(new CylinderGeometry(0.002, 0.002, 0.003, 64, 5, false))
  add(new PlaneGeometry(0.005, 0.003, 16, 12).translate(0.012, 0, 0))
  add(new PlaneGeometry(0.00001, 0.00001).translate(0.02, 0, 0))
  const reduced = simplifySurface(
    new Uint32Array(idx),
    new Float32Array(p),
    new Float32Array(n),
    Math.floor(idx.length / 15) * 3,
    0.0016,
    { preserved: 0, retry: 0 },
  )
  assert.ok(reduced.length < idx.length * 0.85)
  const seen = new Set<number>()
  for (let i = 0; i < reduced.length; i += 3) {
    const group = (k: number) => ends.findIndex((end) => end > required(reduced[k]))
    assert.equal(group(i), group(i + 1))
    assert.equal(group(i), group(i + 2))
    seen.add(group(i))
  }
  assert.equal(seen.size, 3)
  for (const sign of [-1, 1]) assert.ok(reduced.some((i) => n[3 * i + 1] === sign))
  const { d, mesh } = part()
  mesh(p, n, reduced)
  assert.equal(assertFitSurface(d).triangles, reduced.length / 3)
})

test('a drilled daughterboard keeps its bore geometry and named owner in the installed scene', async () => {
  const { d, scene, mesh } = part()
  const wall = new CylinderGeometry(0.0005, 0.0005, 0.001, 128, 2, true)
  for (const [id, kind] of [
    ['bridge', 'base'],
    ['card', 'pcb'],
  ] as const) {
    const node = d.createNode(id).setExtras({ partscopeId: id })
    assert.ok(wall.index != null)
    assert.ok(wall.attributes.normal != null)
    assert.ok(wall.attributes.position != null)
    node.setMesh(mesh(wall.attributes.position.array, wall.attributes.normal.array, wall.index.array))
    if (kind === 'pcb') node.setTranslation([0.03, 0, 0])
    scene.addChild(node)
  }
  const data = {
    components: [
      { id: 'bridge', kind: 'base', material: 'pcb' },
      { id: 'card', kind: 'pcb', material: 'pcb' },
    ],
  }
  const { asset } = await buildFitAsset(await io.writeBinary(d), 'board', {}, [], data)
  const decoded = await io.readBinary(gunzipSync(asset))
  for (const { id } of data.components) {
    const group = decoded
      .getRoot()
      .listNodes()
      .find((n) => n.getExtras().partscopeId === id)
    let faces = 0
    assert.ok(group != null)
    group.traverse((n) => {
      for (const p of n.getMesh()?.listPrimitives() || []) faces += required(p.getIndices()).getCount() / 3
    })
    assert.ok(wall.index != null)
    assert.equal(faces, wall.index.count / 3, id)
  }
})

test('encoding an assembly preserves opposing faces whose separation is below a 16-bit step', async () => {
  const { d, scene, mesh } = part()
  const p = [0, 0, 0, 0.041, 0, 0, 0, 0.009, 0, 0, 0, 0.0000005, 0.041, 0, 0.0000005, 0, 0.009, 0.0000005]
  const n = [0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, 1, 0, 0, 1, 0, 0, 1]
  scene.addChild(d.createNode().setMesh(mesh(p, n, [0, 2, 1, 3, 4, 5])))
  const { asset } = await buildFitAsset(await io.writeBinary(d), 'ram', {})
  const r = await io.readBinary(gunzipSync(asset))
  const attr = required(required(r.getRoot().listMeshes()[0]).listPrimitives()[0]).getAttribute('POSITION')
  assert.ok(attr != null)
  assert.equal(attr.getComponentType(), 5126)
  const z: number[] = [],
    vertex: number[] = []
  for (let i = 0; i < attr.getCount(); i++) z.push(required(attr.getElement(i, vertex)[2]))
  assert.ok(Math.abs(Math.max(...z) - Math.min(...z) - 0.0000005) < 1e-12)
  assert.equal(assertFitSurface(r).triangles, 2)
})

test('chassis diagnostics identify a zero-area source face before any reduction', async () => {
  const { d, scene, mesh } = part()
  const cap = mesh(
    [0, 0, 0, 0.001, 0, 0, 0.002, 0, 0, 0, 0.002, 0],
    [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1],
    [0, 1, 3, 0, 1, 2],
  )
  const plate = d.createNode('plate').setExtras({ partscopeId: 'carrier' })
  scene.addChild(plate.addChild(d.createNode('cap').setMesh(cap)))
  const bytes = await io.writeBinary(d)
  await assert.rejects(buildFitAsset(bytes, 'chassis', {}), (error) => {
    assert.ok(error instanceof Error)
    assert.match(error.message, /Invalid assembly surfaces/)
    const report: {
      stage: string
      degenerate: number
      zeroArea: { mesh: number; primitive: number; firstFace: number; count: number; owners: string[] }[]
    } = JSON.parse(error.message.slice(error.message.indexOf('{')))
    assert.equal(report.stage, 'source')
    assert.equal(report.degenerate, 1)
    assert.deepEqual(report.zeroArea, [
      { mesh: 0, primitive: 0, firstFace: 1, count: 1, owners: ['carrier'] },
    ])
    return true
  })
})

test('a shared shell keeps its fine seam, hard normals, transforms and every rotating owner', async () => {
  const { d, scene, mesh } = part()
  const plate = mesh(
    [0, 0, 0, 0.004, 0, 0, 0.002, 1e-10, 0, 0, 0, 0, 0.004, 0, 0, 0, 0, 0.002],
    [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, -1, 0, 0, -1, 0, 0, -1, 0],
    [0, 1, 2, 3, 4, 5],
  )
  for (const [i, id] of ['panel', 'rotor'].entries()) {
    const owner = d
      .createNode(id)
      .setExtras({ partscopeId: id })
      .setTranslation([0.25, 0.1, i * 0.044])
    scene.addChild(owner.addChild(d.createNode().setMesh(plate)))
  }
  const bytes = await io.writeBinary(d)
  const data = { spin: ['rotor'], rotors: [{ ids: ['rotor'] }] }
  const result = await buildFitAsset(bytes, 'chassis', {}, [], data)
  assert.equal(result.stats.triangles, 4)
  assert.equal(result.stats.uniqueTriangles, 2)
  assert.deepEqual(gunzipSync(result.asset), Buffer.from(bytes))
  assert.equal(assertFitSurface(await io.readBinary(gunzipSync(result.asset))).triangles, 2)
  await assert.rejects(buildFitAsset(bytes, 'chassis', {}, [], { rotors: [{ ids: ['gone'] }] }), /gone/)
})

test('an encoded part retains a spinning group apart from its static frame', async () => {
  const { d, scene, mesh } = part()
  const cap = mesh([0, 0, 0, 0.02, 0, 0, 0, 0.02, 0], [0, 0, 1, 0, 0, 1, 0, 0, 1], [0, 1, 2])
  scene.addChild(d.createNode('frame').setMesh(cap))
  const rotor = d.createNode('blade').setExtras({ partscopeId: 'rotor' })
  scene.addChild(rotor.addChild(d.createNode().setMesh(cap).setTranslation([0, 0, 0.001])))
  const bytes = await io.writeBinary(d)
  const { asset } = await buildFitAsset(bytes, 'psu', {}, [], { spin: ['rotor'] })
  const doc = await io.readBinary(gunzipSync(asset))
  const groups = required(doc.getRoot().listScenes()[0])
    .listChildren()
    .map((n) => n.getExtras().partscopeId)
  assert.deepEqual(groups.sort(), ['rotor', 'static'])
  await assert.rejects(buildFitAsset(bytes, 'psu', {}, [], { spin: ['gone'] }), /gone/)
})

test('material edges retain all shared perimeter segments while the interior is reduced', async () => {
  await MeshoptSimplifier.ready
  const g = new PlaneGeometry(0.02, 0.017, 20, 20)
  assert.ok(g.index != null)
  const original = new Uint32Array(g.index.array)
  assert.ok(g.attributes.normal != null)
  assert.ok(g.attributes.position != null)
  assert.ok(
    g.attributes.position.array instanceof Float32Array && g.attributes.normal.array instanceof Float32Array,
  )
  const result = simplifySurface(
    original,
    g.attributes.position.array,
    g.attributes.normal.array,
    360,
    0.001,
    { preserved: 0, retry: 0 },
  )
  function boundary(idx: Uint32Array) {
    const edges = new Set<string>()
    for (let i = 0; i < idx.length; i += 3) {
      for (let j = 0; j < 3; j++) {
        const a = idx[i + j],
          b = idx[i + ((j + 1) % 3)]
        assert.ok(a != null && b != null)
        const key = Math.min(a, b) + ':' + Math.max(a, b)
        if (!edges.delete(key)) edges.add(key)
      }
    }
    return edges
  }
  assert.ok(result.length < original.length / 2)
  assert.equal(boundary(original).size, 80)
  assert.deepEqual(boundary(result), boundary(original))
  g.dispose()
})

test('a collinear reduction restores the complete original shell without dropping its thin faces', async (t) => {
  await MeshoptSimplifier.ready
  const g = new PlaneGeometry(0.008, 0.004, 4, 2)
  assert.ok(g.index != null)
  const original = new Uint32Array(g.index.array)
  const stats = { preserved: 0, retry: 0 }
  const simplify = t.mock.method(MeshoptSimplifier, 'simplifyWithAttributes', () => [
    new Uint32Array([0, 1, 2, 0, 5, 1]),
    0,
  ])
  assert.ok(g.attributes.normal != null)
  assert.ok(g.attributes.position != null)
  assert.ok(
    g.attributes.position.array instanceof Float32Array && g.attributes.normal.array instanceof Float32Array,
  )
  const result = simplifySurface(
    original,
    g.attributes.position.array,
    g.attributes.normal.array,
    12,
    0.001,
    stats,
  )
  assert.equal(simplify.mock.callCount(), 2)
  assert.equal(stats.retry, 1)
  assert.deepEqual(result, original)
  g.dispose()
})
