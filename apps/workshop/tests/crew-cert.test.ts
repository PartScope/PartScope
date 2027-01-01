import { sampleProject, sampleInspection } from './project-fixtures.ts'
import type { ProjectChange, Vector, XY } from '../engine/project-types.ts'
import type { Survey, SurveyPoint } from '../engine/crew/cert/contract.ts'
import type { MeasuredFace, MeasuredAssembly } from '../engine/production/types.ts'
import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { Box3, Vector3 } from 'three'
import { demo, temporary, revisionLibrary } from './support.ts'
import { edit } from '../engine/project.ts'
import { enroll } from '../engine/production/entry.ts'
import { beginStream, liveFrame, endStream } from '../engine/live.ts'
import { hash, sha } from '../engine/util.ts'
import { certIssues, importCell, inspectCell, verifyCellReceipt } from '../engine/crew/cert/index.ts'
import { workspace, frameCheck, replayMode, checkPhysical } from '../engine/crew/cert/transfer.ts'
import { format, proofFormat, ledgerSchema, surveyKey, packet, spec } from '../engine/crew/cert/contract.ts'
import { resolveReceipt } from '../engine/crew/cert/evidence.ts'
import { geometry, verifyPiece } from '../engine/crew/cert/mesh.ts'
import { probeScene, sweepFan, detailProbes } from '../engine/crew/cert/probes.ts'
import { produce } from '../engine/crew/cert/producer.ts'
import { pack } from '../engine/crew/cert/pack.ts'
import { readHeader, inspectModel } from '../engine/glb.ts'

const digest = sha(Buffer.from('test only')),
  id = 'noctua4080'
const candidate = (asset: string) => ({
  format,
  id,
  sku: spec(id).sku,
  proof: digest,
  rev: 3,
  source: digest,
  asset,
  survey: digest,
  supply: digest,
  origin: [0, 0, 0],
  groups: [
    {
      id: 'one',
      trace: {
        name: 'test',
        kind: 'base',
        material: 'mask',
        proof: 's-test',
        level: 'observed',
        part: 0,
        detail: 'abstract test',
      },
      explode: [0, 0, 0],
      description: 'test',
      spans: [[[0, 3, 0, 3, 'PSI/1']]],
    },
  ],
  stock: [
    {
      id: 'toy',
      instance: 't',
      key: 'toy@0',
      owner: 'one',
      model: digest,
      packet: digest,
      at: [0, 0, 0],
      angle: 0,
      flip: false,
      validation: digest,
    },
  ],
  atlas: digest,
  ink: [{ index: 1, part: 'one', at: [0, 0, 0], size: [1, 1], mode: 'film' }],
  pins: [
    { owner: 'one', at: [0, 0, 0], center: [0, 0, 0], width: 1, height: 1, angles: [0, 0, 0], hide: [] },
  ],
  rotors: [
    { owner: 'first', at: [2, 2] },
    { owner: 'second', at: [7, 2] },
  ],
  zones: [{ id: 'hole', point: 'p', kind: 'bore', at: [2, 3, 0], r: 1, d: 2, reason: 'test' }],
  mapping: {},
})
test('the receiver consumes static files only, rejects fields asserting approval, mismatches and unrelated worker edits', async (t) => {
  const tmp = temporary('card-cell')
  t.after(tmp.dispose)
  const out = join(tmp.dir, 'cert'),
    bytes = Buffer.from('not a model')
  mkdirSync(out)
  const flag = join(tmp.dir, 'executed')
  writeFileSync(
    join(tmp.dir, 'assemble.mjs'),
    'import fs from "node:fs";fs.writeFileSync(' + JSON.stringify(flag) + ',"no")',
  )
  writeFileSync(join(out, 'assembly.glb'), bytes)
  const path = join(out, 'ledger.json'),
    body = candidate(sha(bytes))
  writeFileSync(path, JSON.stringify({ ...body, approved: true }))
  assert.throws(() => packet(tmp.dir), /approved/)
  writeFileSync(path, JSON.stringify(body))
  assert.equal(packet(tmp.dir).ledger.id, id)
  const stage = {
    role: 'model',
    id,
    order: { id },
    lib: revisionLibrary(t, sampleProject(id, spec(id).sku, 'gpu'), 4),
    serialize: () => assert.fail('commit'),
  }
  for (const operation of [inspectCell, importCell]) {
    const result = await operation(stage, tmp.dir)
    assert.equal(result.ok, false)
    assert.match(required(result.message), /修订已变化/)
  }
  writeFileSync(join(out, 'assembly.glb'), Buffer.from('replaced'))
  assert.throws(() => packet(tmp.dir), /不同步/)
  const aborted = new AbortController()
  aborted.abort()
  assert.equal((await importCell({ ...stage, signal: aborted.signal }, tmp.dir)).ok, false)
  assert.equal((await importCell({ ...stage, role: 'inspection' }, tmp.dir)).ok, false)
  assert.equal(existsSync(flag), false)
  await assert.rejects(produce(id), /独立副本/)
  assert.throws(() => spec('../../other'), /未登记/)
})
test('in-memory replay uses edit and leaves no project, object, cache or stock mutation on unsuccessful certification', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const { lib, id } = s
  enroll(lib, id)
  const head = lib.read(id),
    temp = workspace(lib, head)
  t.after(() => temp.close())
  const action = (op: string, p: ProjectChange, bytes?: Buffer) =>
    edit(temp.lib, id, op, { ...p, rev: required(temp.lib.head(id)).rev }, bytes)
  const incoming = structuredClone(head.doc.bom)
  required(incoming.parts[0]).name = '隔离测试'
  await action('bom', { bom: incoming })
  await action('stockBatch', { expected: '', entries: [] })
  assert.ok(head.doc.model != null)
  const bytes = lib.get(head.doc.model.hash)
  const invalid = temp.lib.putJSON({ approved: true })
  await assert.rejects(action('model', { filename: 'test.glb', cell: invalid }, bytes), /实物|复验|收据|校验/)
  assert.equal(required(temp.lib.read(id).doc.bom.parts[0]).name, '隔离测试')
  assert.equal(lib.read(id).digest, head.digest)
  assert.equal(lib.present(invalid), false)
  temp.lib.cache('isolation', { test: true })
  assert.equal(lib.cache('isolation'), undefined)
  const result = await verifyCellReceipt(lib, head.doc)
  assert.equal(result.ok, false)
  assert.equal(certIssues(lib, head.doc).length, 1)
  assert.equal(lib.read(id).rev, head.rev)
})
test('live-frame checks bind asset, current project revision and unmodified observations', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const { lib, id } = s
  const gate = enroll(lib, id),
    stage = beginStream(lib, id, '摘要核对')
  const { doc } = lib.read(id)
  assert.ok(doc.model != null)
  const data = lib.get(doc.model.hash)
  await liveFrame(lib, id, stage.job, data, { label: '测试帧' })
  endStream(lib, id, stage.job, false, 'ready')
  const a = lib.read(id),
    l = { id, rev: a.rev, proof: required(stage.proof), asset: sha(data), source: a.digest }
  assert.equal(frameCheck(lib, a, l).job, stage.job)
  assert.throws(() => frameCheck(lib, a, { ...l, asset: digest }), /最后|最终/)
  assert.throws(() => frameCheck(lib, a, { ...l, source: digest }), /修订/)
  assert.ok(gate)
  const p: SurveyPoint = {
    id: 'p',
    label: '芯片',
    note: '配准原图',
    px: [1, 2],
    source: 's-a',
    side: 'front',
  }
  const survey: Survey = {
    parts: Array.from({ length: 8 }, (_, i) => ({ ...p, id: 'p' + i })),
    zones: [
      { ...p, id: 'a' },
      { ...p, id: 'b' },
    ],
    proof: digest,
    missing: [],
  }
  const k = surveyKey(survey)
  assert.ok(survey.parts[0] != null)
  survey.parts[0].mm = [0.1, 0.2]
  assert.equal(surveyKey(survey), k)
  survey.parts[0].px = [1, 2.1]
  assert.notEqual(surveyKey(survey), k)
  const q = ledgerSchema.parse(candidate(digest))
  assert.throws(
    () =>
      resolveReceipt(
        { ...doc, id: q.id, category: 'gpu' },
        q,
        {
          survey,
          supply: { proof: digest, bindings: [], custom: [] },
          verification: { proof: digest, outcome: 'continue' },
        },
        sampleInspection(),
      ),
    /型号/,
  )
  assert.throws(() => geometry(data, q, [1, 2, 3], []), /实物版本/)
})
test('full corner and normal check detects flip, a single moved vertex, wrong pose and missing material', () => {
  const raw = { p: [0, 0, 0, 1, 0, 0, 0, 1, 0], n: [0, 0, 1, 0, 0, 1, 0, 0, 1], i: [0, 1, 2] }
  const row = { owner: 'probe', at: [10, 10, 0], flip: true, angle: 90, instance: 'test' }
  const piece = {
    id: 'probe',
    left: 0,
    right: 3,
    part: {
      position: Float32Array.from([0, 0, 0, 0, -0.001, 0, -0.001, 0, 0]),
      normal: Float32Array.from([0, 0, -1, 0, 0, -1, 0, 0, -1]),
      index: raw.i,
      material: {},
    },
  }
  const verify = (r = row) => verifyPiece(piece, r, raw, [20, 20, 1])
  assert.ok(verify() < 0.0001)
  assert.throws(() => verify({ ...row, flip: false }), /法线|网格/)
  assert.throws(() => verify({ ...row, angle: 180 }), /网格/)
  piece.part.position[0] = 0.00001
  assert.ok(Math.abs(verify() - 0.01) < 1e-6)
  piece.part.position[0] = 0.000051
  assert.throws(() => verify(), /网格/)
  piece.part.position[0] = 0
  piece.part.normal[2] = 1
  assert.throws(() => verify(), /法线/)
  piece.part.material = { alphaMode: 'BLEND' }
  assert.throws(() => verify(), /可见性/)
})
test('projected points have to hit the named GLB surface, not only the envelope', () => {
  const model: MeasuredAssembly = {
    bores: [],
    size: [100, 100, 10],
    places: [
      {
        id: 'sample',
        primitives: [
          {
            position: Float32Array.from([0, 0, 0, 0.01, 0, 0, 0, 0.01, 0]),
            index: Uint32Array.from([0, 1, 2]),
            color: [],
            spans: [[0, 3, 0, 3, 't']],
            metal: 0.5,
          },
        ],
      },
    ],
  }
  const r = probeScene(model, { stock: [] })
  const call = (x: number, y: number, z: number) =>
    detailProbes(r, { details: [{ id: 'p', owner: 'sample', at: [x, y, z], side: 'front' }] })
  assert.equal(call(52, 48, 0).count, 1)
  assert.throws(() => call(59, 41, 0), /实体|实物/)
  assert.throws(() => call(52, 48, 0.04), /实物/)
})
test('each locked component inside a shared group requires non-recycled original evidence', () => {
  const owner = 'power',
    place = (x: number, instance: string): MeasuredFace => ({
      position: Float32Array.from([x, 0, 0, x + 0.004, 0, 0, x, 0.004, 0]),
      index: Uint32Array.from([0, 1, 2]),
      color: [],
      spans: [[0, 3, 0, 3, 'PSC/' + instance + '/0']],
      metal: 0.5,
    })
  const model: MeasuredAssembly = {
    bores: [],
    size: [100, 100, 10],
    places: [{ id: owner, primitives: [place(0, 'a'), place(0.011, 'b')] }],
  }
  const ledger = { stock: ['a', 'b'].map((instance) => ({ id: 'capacitor', instance, owner })) }
  const scene = probeScene(model, ledger)
  const anchor = {
    id: 'bank',
    owner,
    source: 's-photo',
    side: 'front',
    mm: [52, 48] satisfies XY,
    px: [520, 480] satisfies XY,
  }
  const observation = {
    ...anchor,
    id: 'second-top',
    mm: [62, 49] satisfies XY,
    px: [620, 490] satisfies XY,
    at: [62, 49, 0] satisfies Vector,
  }
  const call = (details: (typeof observation)[] = [], primary = anchor) =>
    detailProbes(scene, { details, anchors: [primary] }, ledger)
  assert.equal(call().bindings, 1)
  assert.equal(required(call().missing[0]).instance, 'b')
  assert.match(required(call().missing[0]).issue, /power.*capacitor.*#b.*正面.*s-photo/)
  const linked = call([observation])
  assert.equal(linked.bindings, 2)
  assert.ok(linked.links != null)
  assert.deepEqual(
    linked.links.map((q) => q.kind),
    ['centre', 'surface'],
  )
  assert.equal(required(linked.links[1]).tag, 'PSC/b/0')
  assert.equal(call([{ ...observation, px: anchor.px }]).bindings, 1)
  assert.equal(call([{ ...observation, mm: [58, 48] }]).bindings, 1)
  assert.equal(call([observation], { ...anchor, mm: [55, 48] }).bindings, 1)
  assert.throws(() => call([{ ...observation, at: [62, 49, 0.08] }]), /实测标注/)
})
test('a stale receipt permits full replay of the same bytes only, never a header-only repair', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const doc = structuredClone(s.doc),
    asset = required(doc.model).hash
  assert.throws(() => replayMode(s.lib, doc, asset), /不能重复交件/)
  const prior = {
    schema: proofFormat,
    ledger: { asset, id: doc.id },
    frame: { asset },
    measures: { physical: digest },
  }
  const put = (row: typeof prior) => {
    required(doc.model).cell = s.lib.putJSON({ ...row, digest: hash(row) })
  }
  put(prior)
  assert.ok(certIssues(s.lib, doc).length)
  assert.equal(replayMode(s.lib, doc, asset), true)
  assert.equal(replayMode(s.lib, doc, 'different'), false)
  assert.throws(() => checkPhysical(prior, { physical: digest }, false), /重写标签或文件头/)
  assert.throws(() => checkPhysical(prior, { physical: asset }, true), /表面发生变化/)
  assert.doesNotThrow(() => checkPhysical(prior, { physical: digest }, true))
  put({ ...prior, frame: { asset: digest } })
  assert.throws(() => replayMode(s.lib, doc, asset), /完全相同/)
  assert.equal((await verifyCellReceipt(s.lib, doc)).ok, false)
  assert.equal(required(s.lib.head(s.id)).rev, s.sample.rev)
})
test('swept rotor catches a non-overlapping strut at a different azimuth and ignores a strut outside the axial slab', () => {
  type Group = ReturnType<typeof probeScene>['groups'][number]
  const v = (...a: Vector) => new Vector3(...a)
  const g: Group = {
    tag: 'rotor',
    metal: 0,
    stock: null,
    owner: 'axial-0',
    box: new Box3(v(-50, -50, -2), v(50, 50, 2)),
    triangles: (f) => !!f(v(45, 0, -2), v(50, 0, 0), v(48, 0, 2)),
  }
  const q = (z: number): Group => ({
    metal: 0,
    stock: null,
    owner: 'strut',
    tag: 'brace',
    box: new Box3(v(-1, 46, z), v(1, 49, z + 0.2)),
    triangles: (f) => !!f(v(0, 46, z), v(0, 47, z + 0.15), v(0, 49, z + 0.2)),
  })
  const test = (z: number) => sweepFan({ groups: [g, q(z)] }, { owner: g.owner, at: [0, 0] })
  assert.ok(test(3).cells > 0)
  assert.throws(() => test(0.2), /全回转干涉/)
})
test('lossless buffer reuse preserves every accessor, byte, dimension and validator finding', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  assert.ok(s.doc.model != null)
  const bytes = s.lib.get(s.doc.model.hash)
  const compact = pack(bytes),
    source = readHeader(bytes),
    checked = readHeader(compact)
  const raw = (b: Buffer, p: typeof source, a: { byteOffset?: number; byteLength: number }) =>
    b.subarray(p.bin + (a.byteOffset || 0), p.bin + (a.byteOffset || 0) + a.byteLength)
  assert.deepEqual(checked.desc.accessors, source.desc.accessors)
  for (const [i, a] of required(source.desc.bufferViews).entries()) {
    assert.deepEqual(raw(compact, checked, required(checked.desc.bufferViews?.[i])), raw(bytes, source, a))
  }
  assert.deepEqual(await inspectModel(compact), await inspectModel(bytes))
  assert.deepEqual(pack(compact), compact)
})
