import type { StockScope } from '../engine/stock/tools.ts'
import { z } from 'zod'
import { failureCode } from './stock-fixtures.ts'
import { required } from './assertions.ts'
import { sampleModel, samplePart, sampleProject } from './project-fixtures.ts'
import type { TestContext } from 'node:test'
// This suite never opens a product library or invokes a product workcell.
// It recreates the shared geometry in an isolated, offset coordinate system
// and adds four synthetic test swatches as a private comparison fixture.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { temporary } from './support.ts'
import { drawingSpace } from '../pcb/solids.ts'
import { surfacePalette } from '../pcb/surfaces.ts'
import { components } from '../pcb/electronics.ts'
import { binaryScene } from '../pcb/write.ts'
import { Library } from '../engine/library.ts'
import { hash, sha, now } from '../engine/util.ts'
import { normalizeGLB, io, readGLB, meshInfo } from '../engine/stock/shape.ts'
import { z890Package } from '../engine/stock/native-z890.ts'
import { stageNative } from '../engine/stock/native.ts'
import { toolsFor } from '../engine/stock/tools.ts'
import { drafts, stored } from '../engine/stock/registry.ts'

const project = 'z890-xtreme',
  owner = 'Z890',
  session = 'native-qa'
const oldKey = 'local.intel-z890-pch@1.0.0',
  nextKey = 'local.native-intel-z890-pch@1.0.0'
const options = {
  project,
  session,
  allowRemote: false,
  allowNative: true,
  allowedOwners: [owner],
  allowWrite: true,
}
async function chart() {
  const surfaces = surfacePalette()
  const dimensions = { L: 8.609, T: 6.8, ww: 316.908, hh: 311.6, zShift: -27.3305 }
  const solids = drawingSpace(dimensions, surfaces, { refs: { chart: 'test' }, reg: {} })
  const p = solids.create(owner, 'qa', 'ic', 'silicon', 'chart', '')
  const { ceramic } = components(solids, surfaces)
  z890Package(
    p,
    {
      material: surfaces.material,
      plane: solids.plane,
      die: [197.55, 235.91],
      ceramic,
      PI: Math.PI,
      signs: [-1, 1],
    },
    () => {
      for (let i = 0; i < 4; i++) p.print('QA_MARK', -8 + i * 4, -10, 1.154, 2.2, 0.7, { ink: 'legendGrey' })
    },
  )
  const raw = await binaryScene(surfaces, solids, dimensions).glb([p], true)
  const { doc, root } = await readGLB(raw),
    mesh = root.listMeshes()[0],
    mark = required(mesh).listPrimitives().at(-1)
  const image = await sharp(Buffer.from([0, 0, 0, 255, 255, 255, 128, 128, 128, 64, 64, 64]), {
    raw: { width: 2, height: 2, channels: 3 },
  })
    .png()
    .toBuffer()
  const tx = doc.createTexture().setImage(image).setMimeType('image/png')
  const uv = doc
    .createAccessor()
    .setType('VEC2')
    .setBuffer(required(root.listBuffers()[0]))
    .setArray(new Float32Array(Array(4).fill([0, 0, 0, 1, 1, 1, 1, 0]).flat()))
  assert.ok(mark != null)
  mark.setAttribute('TEXCOORD_0', uv)
  required(mark.getMaterial()).setBaseColorTexture(tx)
  const source = Buffer.from(await io().writeBinary(doc))
  const privateShape = await normalizeGLB(source, { part: owner, check: false })
  return { source, privateShape }
}
async function fixture(t: TestContext) {
  const temp = temporary('stock-native')
  const lib = new Library(temp.dir)
  t.after(() => {
    lib.close()
    temp.dispose()
  })
  const { source, privateShape } = await chart()
  const doc = sampleProject(project, 'Z890 AORUS XTREME AI TOP', 'board')
  doc.model = sampleModel(lib.put(source), { bytes: source.length })
  doc.bom.parts.push(samplePart(owner))
  const state = lib.commit(doc, 0, 'Isolated native controls')
  assert.ok(state.doc.model != null)
  const r = {
    id: required(oldKey.split('@')[0]),
    version: '1.0.0',
    key: oldKey,
    origin: 'extract',
    license: 'private',
    model: lib.put(privateShape.bytes),
    revision: state.doc.model.hash,
    datum: [0, 0, 0],
    ...(await meshInfo(privateShape.bytes)),
  }
  const write = (row: typeof r) =>
    lib.db
      .prepare('INSERT OR REPLACE INTO stock VALUES(?,?,?,?,?,?)')
      .run(row.key, row.id, row.version, JSON.stringify(row), hash(row), now())
  write(r)
  return { lib, r, state, write }
}

test('model_native exists only for the exact explicitly enabled scope and exposes no metadata or file override', async (t) => {
  const { lib } = await fixture(t)
  const available = (scope: StockScope) =>
    toolsFor(lib, scope).declarations.some((d) => d.name === 'model_native')
  assert.equal(available(options), true)
  for (const patch of [
    { allowWrite: false },
    { allowNative: false },
    { project: 'other' },
    { allowedOwners: [] },
    { allowedOwners: undefined },
    { allowedOwners: ['CPU'] },
  ]) {
    assert.equal(available({ ...options, ...patch }), false)
  }
  const tools = toolsFor(lib, options)
  for (const args of [
    { owner: 'CPU' },
    { owner, license: 'author' },
    { owner, project },
    { owner, id: 'other' },
    { owner, version: '9.0.0' },
    { owner, datum: [0, 0, 0] },
  ]) {
    assert.equal((await tools.invoke('model_native', args)).ok, false)
  }
  assert.equal(drafts(lib, session).length, 0)
})
test('regeneration produces exactly the unprinted geometry, and the new key still requires preview and review', async (t) => {
  const { lib, r, state } = await fixture(t)
  const tools = toolsFor(lib, options)
  const call = await tools.invoke('model_native', { owner })
  assert.equal(call.ok, true, JSON.stringify(call.data))
  const q = call.data
  assert.equal(q.key, nextKey)
  assert.equal(q.license, 'author')
  assert.equal(q.images, 0)
  assert.equal(q.materials, 10)
  assert.equal(q.triangles, 11516)
  assert.deepEqual(q.size, r.size)
  assert.deepEqual(q.datum, [0, 0, 0])
  assert.ok(q.verification.maxDeltaMm <= 0.00001)
  const again = await tools.invoke('model_native', { owner })
  assert.equal(again.ok, true)
  assert.equal(again.data.ticket, q.ticket)
  assert.equal(again.data.sha256, q.sha256)
  assert.notEqual(q.sha256, r.model)
  const [draft] = drafts(lib, session)
  for (const h of [required(draft).model, required(draft).original]) {
    const bytes = lib.get(required(h)),
      { root } = await readGLB(bytes)
    assert.equal(root.listTextures().length, 0)
    assert.equal(root.listNodes().length, 1)
    assert.equal(root.listMaterials().length, 10)
    assert.equal(
      required(root.listMeshes()[0])
        .listPrimitives()
        .some((p) => p.getAttribute('TEXCOORD_0')),
      false,
    )
    for (const word of ['QA_MARK', 'SRPEZ', '00889', 'V432H958', 'F5D', 'legendGrey', 'xf25'])
      assert.equal(bytes.includes(word), false)
  }
  const add = { ticket: q.ticket, expected: q.sha256, review: 'QA fixture geometry only' }
  assert.equal((await tools.invoke('model_add', add)).ok, false)
  const view = await tools.invoke('model_preview', { key: q.ticket, view: 'sheet' })
  assert.ok(view.ok && required(view.png).length > 2000)
  assert.equal((await tools.invoke('model_add', add)).ok, true)
  assert.equal(stored(lib, nextKey).license, 'author')
  assert.deepEqual(stored(lib, oldKey), r)
  assert.deepEqual(lib.read(project), state)
})
test('same outer size, triangle count and licence cannot excuse a changed internal face or normal', async (t) => {
  const { lib, r, write } = await fixture(t)
  for (const channel of ['POSITION', 'NORMAL']) {
    const { doc, root } = await readGLB(lib.get(r.model))
    const face = required(root.listMeshes()[0]?.listPrimitives()[5], 'Missing internal face')
    const g = required(face.getAttribute(channel), channel).getArray()
    assert.ok(g != null)
    g[2] = required(g[2]) + (channel === 'POSITION' ? 0.00002 : 0.05)
    const bytes = Buffer.from(await io().writeBinary(doc))
    assert.deepEqual((await meshInfo(bytes)).size, r.size)
    write({ ...r, model: lib.put(bytes) })
    await assert.rejects(stageNative(lib, session, { project, owner }), /逐面复测/)
  }
  assert.equal(drafts(lib, session).length, 0)
})
test('a mismatched datum, untrusted source, missing legacy print, cancelled signal or foreign selection cannot stage anything', async (t) => {
  const { lib, r, write } = await fixture(t)
  for (const changes of [
    { datum: [0, 0.1, 0] },
    { images: 0 },
    { origin: 'glb' },
    { revision: sha('another') },
    { license: 'author' },
  ]) {
    write({ ...r, ...changes })
    await assert.rejects(stageNative(lib, session, { project, owner }), /历史外形/)
  }
  write(r)
  await assert.rejects(stageNative(lib, session, { project, owner }, AbortSignal.abort()), {
    name: 'AbortError',
  })
  for (const request of [
    { project: 'another', owner },
    { project, owner: 'U1' },
    { project, owner, license: 'author' },
  ])
    await assert.rejects(stageNative(lib, session, request))
  assert.equal(drafts(lib, session).length, 0)
})
test('only the registered native key is reserved; a custom prefix or another version remains available', async (t) => {
  const { lib } = await fixture(t)
  const tools = toolsFor(lib, { ...options, allowExtract: true })
  const id = 'native-intel-z890-pch',
    params = { kind: 'fan', pins: 4 }
  for (const key of [id, 'local.' + id]) {
    const g = await tools.invoke('model_generate', { id: key, params })
    assert.equal(failureCode(g), 'NATIVE_KEY')
    const x = await tools.invoke('model_extract', {
      owner,
      id: key,
      title: 'fixture',
      footprint: 'fixture',
      group: 'other',
      mount: 'smd',
    })
    assert.equal(failureCode(x), 'NATIVE_KEY')
  }
  const other = await tools.invoke('model_generate', { id: 'native-an-existing-lab-part', params })
  assert.equal(other.ok, true)
  const custom = await tools.invoke('model_generate', { id, version: '7.0.0', params })
  assert.equal(custom.ok, true)
  const input = { ticket: custom.data.ticket, expected: custom.data.sha256, review: 'Custom local fixture' }
  assert.equal(failureCode(await tools.invoke('model_add', { ...input, version: '1.0.0' })), 'NATIVE_KEY')
  assert.equal((await tools.invoke('model_preview', { key: input.ticket })).ok, true)
  assert.equal((await tools.invoke('model_add', input)).ok, true)
  assert.equal(stored(lib, 'local.' + id + '@7.0.0').origin, 'parameter')
})
test('registration replays the specific recipe and rejects a re-signed draft, rebinding and a version change', async (t) => {
  const { lib } = await fixture(t)
  const tools = toolsFor(lib, options)
  const native = await tools.invoke('model_native', { owner })
  assert.equal(native.ok, true)
  const p = native.data
  const input = { ticket: p.ticket, expected: p.sha256, review: 'Checking a synthetic receipt' }
  assert.equal((await tools.invoke('model_preview', { key: p.ticket })).ok, true)
  assert.equal(failureCode(await tools.invoke('model_add', { ...input, version: '2.0.0' })), 'NATIVE_KEY')
  const other = toolsFor(lib, { ...options, allowNative: false })
  assert.equal(failureCode(await other.invoke('model_add', input)), 'NATIVE_KEY')
  const row = lib.db.prepare('SELECT record FROM stock_staging WHERE ticket=?').get(p.ticket)
  assert.ok(row?.record != null)
  const fake = {
    ...z.record(z.string(), z.unknown()).parse(JSON.parse(z.string().parse(row.record))),
    datum: [0, 0, 0.001],
  }
  lib.db
    .prepare('UPDATE stock_staging SET record=?,digest=? WHERE ticket=?')
    .run(JSON.stringify(fake), hash(fake), p.ticket)
  assert.equal(failureCode(await tools.invoke('model_add', input)), 'NATIVE_REPLAY')
  assert.equal(lib.db.prepare('SELECT key FROM stock WHERE key=?').get(nextKey), undefined)
  assert.deepEqual(
    lib.db
      .prepare('SELECT seq FROM stock_traces WHERE job=? ORDER BY seq')
      .all(session)
      .map((r) => r.seq),
    [1, 2, 3, 4, 5],
  )
})
test('two local workcell clients reusing the same session append separate, ordered tool records', async (t) => {
  const { lib } = await fixture(t)
  const second = new Library(lib.base)
  try {
    const a = toolsFor(lib, options),
      b = toolsFor(second, options)
    const calls = await Promise.all([a, b, a, b].map((tool) => tool.invoke('model_staged', {})))
    assert.ok(calls.every((r) => r.ok))
    const trace = () =>
      lib.db
        .prepare('SELECT seq FROM stock_traces WHERE job=? ORDER BY seq')
        .all(session)
        .map((r) => r.seq)
    assert.deepEqual(trace(), [1, 2, 3, 4])
    lib.db.exec('BEGIN IMMEDIATE')
    try {
      assert.equal((await a.invoke('model_staged', {})).ok, true)
      assert.deepEqual(trace(), [1, 2, 3, 4, 5])
    } finally {
      lib.db.exec('ROLLBACK')
    }
    assert.deepEqual(trace(), [1, 2, 3, 4])
    assert.equal((await b.invoke('model_staged', {})).ok, true)
    assert.deepEqual(trace(), [1, 2, 3, 4, 5])
  } finally {
    second.close()
  }
})
