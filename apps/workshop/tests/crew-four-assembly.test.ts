import { testLibrary } from './support.ts'
import { samplePart, sampleModel, sampleProject, sampleLock, sampleStock } from './project-fixtures.ts'
import type { TestContext } from 'node:test'
import type { BomPart, Zone, StockLock } from '../engine/project-types.ts'
import type { GeometrySegment, GeometryGroup } from '../engine/crew/geometry/contract.ts'
import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Ray, Vector3 } from 'three'
import { assemble } from '../engine/crew/four/assembly.ts'
import { boreSamples } from '../engine/crew/four/bores.ts'
import { inspectModel, readHeader } from '../engine/glb.ts'
import { readGLB } from '../engine/stock/shape.ts'

// No published models, services or queues. Each test has its own SQLite library.
const part = (id: string, a: Partial<BomPart> = {}) =>
  samplePart(id, { material: 'mask', x: 15, y: 9, z: 0, w: 30, h: 18, d: 2, ...a })
type TestZone<T extends Zone = Zone> = T extends Zone
  ? Omit<T, 'angle' | 'reason' | 'proof' | 'name'> & { name?: string }
  : never
function order(parts: BomPart[], zones: TestZone[] = []) {
  const doc = sampleProject('preview-fixture', 'preview fixture')
  Object.assign(doc.identity, { width: 30, height: 18, depth: 10 })
  doc.bom.parts = parts
  doc.bom.zones = zones.map((q) => ({ angle: 0, reason: '', proof: '', name: q.id, ...q }))
  return doc
}
const record = (
  owner: string,
  segments: GeometrySegment[],
  also?: string[],
): GeometryGroup & { pose?: string } => ({ owner, note: 'mock', segments, also })
const bolt = (x: number, y: number, r: number, d = 4, z = 0) => ({
  id: 'h' + r,
  kind: 'bore' as const,
  x,
  y,
  r,
  d,
  z,
  allowed: ['board'],
})
async function surface(bytes: Buffer) {
  const { scene } = await readGLB(bytes),
    triangles: [Vector3, Vector3, Vector3][] = []
  const a = new Vector3(),
    v = new Vector3(),
    ray = new Ray(a, new Vector3(0, 0, -1))
  scene.traverse((node) => {
    const world = new Matrix4().fromArray(node.getWorldMatrix())
    for (const prim of node.getMesh()?.listPrimitives() || []) {
      const points = required(prim.getAttribute('POSITION')).getArray(),
        idx = prim.getIndices()?.getArray()
      const p = (i: number) =>
        new Vector3()
          .fromArray(required(points), 3 * (idx ? required(idx[i]) : i))
          .applyMatrix4(world)
          .multiplyScalar(1000)
      for (let i = 0; i < (idx?.length || required(points).length / 3); i += 3)
        triangles.push([p(i), p(i + 1), p(i + 2)])
    }
  })
  return (x: number, y: number) => {
    a.set(x - 15, 9 - y, 20)
    let top = -Infinity
    for (const t of triangles) if (ray.intersectTriangle(...t, false, v)) top = Math.max(top, v.z)
    return top
  }
}
async function library(t: TestContext) {
  const lib = testLibrary(t)
  const stockDoc = order([part('key', { w: 6, h: 4, d: 2 })])
  const stock = await assemble(lib, stockDoc, {
    groups: [record('key', [{ type: 'box', size: [2, 2, 1], at: [2, 1, 0.5] }])],
  })
  const r = sampleLock('local.standard-test-hole@1.0.0', {
    model: 'fixture-model',
    group: 'connector',
    size: [6, 4, 2],
    footprint: 'test-hole',
    license: 'author',
  })
  const loads: string[] = []
  const insert = (row: StockLock) => {
    const [id, version] = row.key.split('@')
    lib.db
      .prepare('INSERT INTO stock(key,id,version,record,digest,at) VALUES (?,?,?,?,?,?)')
      .run(row.key, required(id), required(version), JSON.stringify(row), 'fixture', '')
  }
  insert(r)
  const get = lib.get.bind(lib)
  lib.get = (key) => {
    if (key !== r.model) return get(key)
    loads.push(key)
    return stock.bytes
  }
  return { lib, r, insert, loads }
}
test('requires physical BOM, honours cancellation and never reads earlier workflow output', async (t) => {
  const lib = testLibrary(t)
  await assert.rejects(assemble(lib, order([])), { code: 'NO_BOM' })
  await assert.rejects(assemble(lib, order([part('note', { physical: false })])), { code: 'NO_BOM' })
  const doc = order([part('a')])
  await assert.rejects(assemble(lib, doc, { signal: AbortSignal.abort() }), { name: 'AbortError' })
  let calls = 0
  lib.get = () => {
    calls++
    return Buffer.alloc(0)
  }
  doc.model = sampleModel('older', { workflow: 4 })
  lib.commit(doc, 0, 'Previous assembly')
  assert.equal((await assemble(lib, doc)).estimated, 1)
  delete doc.model.workflow
  doc.renewalBase = { rev: 2, order: 'fixture', digest: 'fixture' }
  assert.equal((await assemble(lib, doc)).estimated, 1)
  assert.equal(calls, 0)
})
test('real open through bore, partial-depth counterbore, calibrated edge notch, back face and rounded perimeter', async (t) => {
  const board = part('board', { side: 'back', angle: 180 })
  const doc = order(
    [board, part('guide', { physical: false })],
    [
      bolt(8, 6, 1),
      bolt(8, 6, 2, 0.6, 0.7),
      {
        id: 'key-gap',
        name: 'key slot',
        kind: 'keepout',
        allowed: ['board'],
        x: 14,
        y: 16.5,
        w: 2,
        h: 3,
        d: 4,
        z: 0,
      },
    ],
  )
  const snapshot = structuredClone(doc),
    r = await assemble(testLibrary(t), doc),
    at = await surface(r.bytes)
  assert.equal(r.estimated, 1)
  assert.ok(r.parts[0] != null)
  assert.equal(r.parts[0].level, 'inferred')
  assert.ok(r.warnings[0] != null)
  assert.equal(r.warnings[0].part, 'board')
  assert.equal(r.warnings.length, 1)
  assert.equal(at(8, 6), -Infinity)
  assert.ok(Math.abs(at(9.5, 6) - 0.4) < 0.001)
  assert.ok(Math.abs(at(10.5, 6) - 1) < 0.001)
  assert.equal(at(14, 17), -Infinity)
  assert.equal(at(0.01, 0.01), -Infinity)
  assert.ok(at(11, 11) > 0)
  assert.equal((await inspectModel(r.bytes)).triangles, r.triangles)
  assert.deepEqual(doc, snapshot)
})
test('an optional depth sample locates a thin overhanging film, distinguishes the owner and leaves the GLB usable', async (t) => {
  const doc = order(
    [part('board'), part('film', { x: 15.85, y: 9, w: 0.55, h: 3, z: 1.08, d: 0.055 })],
    [bolt(15, 9, 1.2)],
  )
  const r = await assemble(testLibrary(t), doc, {
    groups: [record('film', [{ type: 'box', size: [0.55, 3, 0.055], at: [0, 0, 0] }])],
  })
  const { samplesPerBore, items } = await boreSamples(doc, r.bytes)
  assert.ok(items[0] != null)
  assert.equal(items[0].id, 'h1.2')
  assert.equal(items[0].count, 1)
  const [hit] = items[0].hits
  assert.ok(hit != null)
  assert.equal(hit.owner, 'film')
  assert(hit.sampleCount > 0 && hit.sampleCount < samplesPerBore)
  assert(required(hit.pointMM[0]) > 15.5 && required(hit.pointMM[2]) > 1.04)
  assert.equal(required((await boreSamples(doc, r.bytes, { owners: ['board'] })).items[0]).count, 0)
  assert.equal((await inspectModel(r.bytes)).triangles, r.triangles)
})
test('preserves fine grouped segments, local rotations, repeats and shared PBR despite obsolete draft stamps', async (t) => {
  const d = order([part('one', { x: 6, w: 10 }), part('two', { x: 24, w: 10 })])
  const g = record(
    'one',
    [
      {
        type: 'box',
        size: [2, 2, 1],
        at: [-3, 0, 0],
        rotate: [0, 0, 45],
        repeat: { count: 3, step: [3, 0, 0] },
        finish: { texture: 'milled', roughness: 0.22, metalness: 0.8 },
      },
    ],
    ['two'],
  )
  g.pose = 'historical pose'
  const r = await assemble(testLibrary(t), d, { groups: [g] })
  assert.deepEqual([r.defined, r.library, r.estimated], [2, 0, 0])
  const meta = await inspectModel(r.bytes),
    { desc } = readHeader(r.bytes)
  assert.equal(r.triangles, 72)
  assert.equal(meta.triangles, r.triangles)
  assert.equal(required(desc.meshes).length, 1)
  assert.ok(desc.materials != null)
  assert.equal(desc.materials.length, 1)
  assert.equal(required(desc.materials[0]?.pbrMetallicRoughness).metallicFactor, 0.8)
  assert.equal(meta.meshNodes.length, 6)
  assert.equal(meta.images, 2)
  assert.equal(r.warnings.length, 0)
  assert.ok(Math.abs(required(meta.meshNodes[0]).min[0] - (-12 - Math.SQRT2)) < 0.001)
})
test('library placement retains named models, flip and turn with no dependence on cross-stage digests', async (t) => {
  const { lib, r, loads } = await library(t)
  const d = order([part('socket', { kind: 'socket', w: 6, h: 4 })])
  d.stock = sampleStock([r], { placements: 'instances', digest: 'old' })
  lib.data = (key: string) => {
    assert.equal(key, 'instances')
    return [{ owner: 'socket', key: r.key, x: 15, y: 9, z: 0, side: 'front', flip: true, angle: 90 }]
  }
  const choice = {
    item: { owner: 'socket', mode: 'library' as const, key: r.key, turn: 90, note: 'fixture' },
    pose: 'old',
  }
  const q = await assemble(lib, d, { choices: [choice] })
  assert.deepEqual([q.library, q.defined, q.estimated], [1, 0, 0])
  assert.deepEqual((await inspectModel(q.bytes)).center, [1, -2, -0.5])
  assert.deepEqual(loads, [r.model])
  assert.equal(q.warnings.length, 0)
})
test('identical envelopes never choose between connectors, explicit stock identity keeps BOM orientation', async (t) => {
  const { lib, r, insert } = await library(t)
  const p = part('socket', { kind: 'socket', side: 'back', angle: 180, w: 6, h: 4 })
  const doc = order([p])
  assert.equal((await assemble(lib, doc)).estimated, 1)
  p.name = 'test-hole'
  const found = await assemble(lib, doc)
  assert.deepEqual(found.auto, [{ owner: 'socket', key: r.key, turn: 0 }])
  assert.ok(found.parts[0] != null)
  assert.equal(found.parts[0].level, 'inferred')
  assert.deepEqual((await inspectModel(found.bytes)).center, [-2, -1, -0.5])
  insert({ ...r, key: 'local.standard-test-hole@2.0.0' })
  assert.equal((await assemble(lib, doc)).estimated, 1)
  p.role = r.key
  assert.equal((await assemble(lib, doc)).library, 1)
  p.w = 7.5
  assert.equal((await assemble(lib, doc)).estimated, 1)
})
test('reuses an exact same-order entity, but a current segment replaces it and not vice versa', async (t) => {
  const d = order([part('one'), part('two')])
  const original = await assemble(testLibrary(t), d, {
    groups: [
      record('one', [{ type: 'box', size: [2, 2, 1], at: [-6, 0, 0] }]),
      record('two', [{ type: 'box', size: [3, 2, 1], at: [5, 0, 0] }]),
    ],
  })
  const lib = testLibrary(t)
  d.model = sampleModel(lib.put(original.bytes))
  const q = await assemble(lib, d, {
    groups: [record('one', [{ type: 'box', size: [3, 1, 1], at: [-8, 0, 0] }])],
  })
  const meta = await inspectModel(q.bytes)
  assert.equal(q.defined, 2)
  assert.equal(q.triangles, 24)
  assert.equal(required(meta.meshNodes[0]).min[0], -9.5)
  assert.equal(required(meta.meshNodes[1]).min[0], 3.5)
})
test('uses the observed open key and two plated sides to resolve a reversed edge, retaining the same physical pose after confirmation', async (t) => {
  const owner = 'edge',
    key = 'local.standard-edge-fixture@1.0.0'
  const spec = part(owner, { kind: 'contact', material: 'gold', w: 20, h: 3, d: 2 })
  const strips = [-0.96, 0.96].flatMap((z): GeometrySegment[] => [
    { type: 'box', size: [10, 3, 0.08], at: [-5, 0, z] },
    { type: 'box', size: [6, 3, 0.08], at: [7, 0, z] },
  ])
  const libraryPart = await assemble(testLibrary(t), order([spec]), { groups: [record(owner, strips)] })
  const lib = testLibrary(t)
  const lock = sampleLock(key, {
    group: 'connector',
    license: 'author',
    model: lib.put(libraryPart.bytes),
    size: [20, 3, 2],
  })
  const doc = order(
    [part('carrier'), { ...spec, role: key, y: 16.5, parent: 'carrier' }],
    [{ id: 'key-gap', kind: 'keepout', x: 13, y: 16, w: 2, h: 4, d: 4, z: 0, allowed: ['carrier', owner] }],
  )
  doc.stock = sampleStock([lock])
  const r = await assemble(lib, doc)
  assert.deepEqual(r.auto, [{ owner, key, turn: 180, flip: true }])
  const confirmed = await assemble(lib, doc, {
    choices: [{ item: { mode: 'library', note: 'fixture', ...required(r.auto[0]) } }],
  })
  for (const q of [r, confirmed]) {
    const at = await surface(q.bytes)
    assert.equal(at(13, 16), -Infinity)
    assert.ok(Math.abs(at(18, 16) - 1) < 0.001)
    assert.ok(Math.abs(at(15, 9) - 0.92) < 0.001)
    assert.equal(q.estimated, 1)
    assert.equal(q.library, 1)
  }
  assert.equal(confirmed.auto.length, 0)
})
test('one host can place multiple instances, retaining a shared mesh and all original positions', async (t) => {
  const { lib, loads, r } = await library(t)
  const doc = order([part('host')])
  doc.stock = sampleStock([r], {
    placements: lib.putJSON(
      [6, 17].map((x) => ({ owner: 'host', key: r.key, x, y: 9, z: 0, angle: 0, side: 'front' })),
    ),
  })
  const out = await assemble(lib, doc)
  assert.equal(out.library, 1)
  assert.equal(out.triangles, 24)
  assert.equal(loads.length, 1)
  const meta = await inspectModel(out.bytes)
  assert.deepEqual(
    meta.meshNodes.map((n) => n.min[0]),
    [-8, 3],
  )
  const { desc } = readHeader(out.bytes)
  assert.equal(required(desc.meshes).length, 1)
  assert.equal(required(desc.nodes?.[0]?.extras).stockInstances, 2)
})
test('unknown fine segment or unavailable public model cannot hide the rest of the assembly', async (t) => {
  const doc = order([part('plate'), part('lost'), part('known', { w: 3, h: 2, d: 1 })])
  const invalid: GeometrySegment = { type: 'box' }
  Object.assign(invalid, { type: 'bad-form' })
  const q = await assemble(testLibrary(t), doc, {
    groups: [record('plate', [{ type: 'cylinder' }, invalid]), record('known', [{ type: 'box' }])],
    choices: [{ item: { owner: 'lost', key: 'absent', mode: 'library', note: 'fixture' } }],
  })
  assert.equal(q.defined, 2)
  assert.equal(q.estimated, 1)
  assert.ok(q.warnings.some((v) => v.code === 'segment_unavailable' && v.part === 'plate'))
  assert.ok(q.warnings.some((v) => v.code === 'stock_unavailable' && v.part === 'lost'))
  assert.equal((await inspectModel(q.bytes)).meshNodes.length, 3)
})
