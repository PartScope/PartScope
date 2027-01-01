import { sampleOrder } from './crew-fixtures.ts'
import { required } from './assertions.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry } from 'three'
import { Document } from '@gltf-transform/core'
import { hash, sha } from '../engine/util.ts'
import { readGLB } from '../engine/stock/shape.ts'
import { writeAssembly } from '../engine/crew/geometry/build.ts'
import { fitShell } from '../engine/crew/donor/fit-shape.ts'
import { verifySurvey } from '../engine/crew/donor/finish.ts'
import { fitViews, viewNotes } from '../engine/crew/donor/fit-history.ts'
import { retainSteps } from '../engine/crew/prefab/stream.ts'
import { table, dispatchReturns, stageFeedback } from '../engine/crew/plan.ts'
import { failureStatus, mergeAlerts } from '../ui/MessageStatus.ts'

// Deliberately tiny, disconnected calibration coupons. No production files.
type Coupon = [string, number, number, number, number, number, number]
async function fixture(rows: Coupon[]) {
  const doc = new Document(),
    scene = doc.createScene(),
    buffer = doc.createBuffer()
  doc.getRoot().setDefaultScene(scene)
  for (const [id, x, y, z, w, h, d] of rows) {
    const g = new BoxGeometry(w / 1000, h / 1000, d / 1000, 3, 3, 3).toNonIndexed()
    const attr = (k: string) =>
      doc
        .createAccessor()
        .setBuffer(buffer)
        .setType('VEC3')
        .setArray(Float32Array.from(required(g.attributes[k]).array))
    const primitive = doc
      .createPrimitive()
      .setMaterial(doc.createMaterial())
      .setAttribute('POSITION', attr('position'))
      .setAttribute('NORMAL', attr('normal'))
    scene.addChild(
      doc
        .createNode(id)
        .setTranslation([x / 1000, y / 1000, z / 1000])
        .setMesh(doc.createMesh().addPrimitive(primitive)),
    )
    g.dispose()
  }
  return writeAssembly(doc)
}
test('a verified shell can be replayed with one default scene, a fixed base and unchanged GLB digest', async () => {
  const rows: Coupon[] = [
    ['tr5g-front-gold', 0, 0, 2, 12, 8, 1],
    ['EDGE', 0, -7, 0, 10, 1, 1],
    ['DNR_PCB', 0, 0, 0, 10, 7, 0.9],
  ]
  const bytes = await fixture(rows)
  const a = {
    bytes,
    parts: rows.map(([id, , , , w, h]) => ({ id, w, h })),
    receipt: { contacts: 288 },
    metrics: { locked: 2 },
  }
  const manifest = {
    model: sha(bytes),
    basis: hash(rows),
    dimensions: [16, 16, 7],
    photos: [{ id: 'observed', group: 'target' }],
  }
  const skin = await fixture([
    ['FIT_A', 0, 0, -2, 12, 8, 1],
    ['FIT_B', 0, 0, -2.75, 4, 2, 0.2],
  ])
  const parts = ['spreader', 'label'].map((kind, i) => ({
    id: i ? 'FIT_B' : 'FIT_A',
    kind,
    side: 'back',
    name: '测试夹具',
    material: 'coupon',
    source: 'observed',
    detail: 'synthetic scene fixture only',
    explode: [0, 0, i ? -15 : -8],
  }))
  const data = {
    label: 'test',
    basis: manifest.basis,
    hash: sha(skin),
    parts,
    final: true,
    limits: ['synthetic', 'internal'],
  }
  const out = await fitShell({ a, manifest }, skin, data),
    again = await fitShell({ a, manifest }, skin, data)
  assert.equal(sha(out.bytes), sha(again.bytes))
  assert.equal(out.receipt.kept, 3)
  assert.equal(out.receipt.parts, 5)
  const { root } = await readGLB(out.bytes)
  assert.equal(required(root.getDefaultScene()).listChildren().length, 5)
  assert.equal(required(root.getDefaultScene()).getExtras().base, manifest.model)
  assert.equal(required(root.getDefaultScene()).getExtras().partial, true)
  await assert.rejects(fitShell({ a, manifest }, skin, { ...data, hash: sha('other') }), /版本/)
  await assert.rejects(
    fitShell({ a, manifest }, skin, { ...data, parts: parts.map((p) => ({ ...p, source: 'unapproved' })) }),
    /目标产品照片/,
  )
  const crossed = await fixture([
    ['FIT_A', 0, 0, -2, 12, 8, 1],
    ['FIT_B', 0, 0, -2.48, 4, 2, 0.2],
  ])
  await assert.rejects(fitShell({ a, manifest }, crossed, { ...data, hash: sha(crossed) }), /实体相交/)
})
test('a separately inspected base is pinned across both count and byte pressure', () => {
  const frames = Array.from({ length: 27 }, (_, i) => ({
    seq: i + 1,
    model: { hash: sha('f' + i), bytes: 28 * 1024 ** 2 },
  }))
  assert.ok(frames[6] != null)
  const base = { seq: 7, hash: frames[6].model.hash }
  const kept = retainSteps(frames, base)
  assert.deepEqual(
    kept.map((t) => t.seq),
    [7, 23, 24, 25, 26, 27],
  )
  assert.equal(required(retainSteps(frames, { ...base, hash: 'mismatch' })[0]).seq, 22)
  assert.equal(
    retainSteps(
      frames.map((f) => ({ ...f, model: { ...f.model, bytes: 10 } })),
      base,
    ).length,
    12,
  )
  assert.equal(frames.length, 27)
})
test('survey never upgrades a related sample to measured, or accepts a missing face or out-of-image location', () => {
  const photos = ['front', 'back', 'side', 'angle', 'detail', 'detail'].map((view, i) => ({
    view,
    id: 'photo' + i,
    group: i === 5 ? 'donor' : 'target',
    hash: sha('row' + i),
    width: 200,
    height: 100,
  }))
  const m = { photos, basis: hash(photos) }
  const readings = photos.map((q) => ({
    source: q.id,
    region: [100, 20, 30, 35],
    feature: 'visible edge',
    finding: 'measurement from raw pixels',
    use: q.group === 'donor' ? 'inferred' : 'measured',
  }))
  const doc = {
    basis: m.basis,
    readings,
    references: [],
    fit: 'synthetic measurement for tests only',
    limits: ['no tolerance', 'fixture only'],
  }
  assert.equal(verifySurvey(doc, m).readings.length, 6)
  assert.ok(readings[5] != null)
  readings[5].use = 'measured'
  assert.throws(() => verifySurvey(doc, m), /不能视为/)
  readings[5].use = 'unknown'
  assert.ok(readings[2] != null)
  readings[2].use = 'unknown'
  assert.throws(() => verifySurvey(doc, m), /侧向厚度/)
  readings[2].use = 'measured'
  assert.ok(readings[1] != null)
  readings[1].region[0] = 180
  assert.throws(() => verifySurvey(doc, m), /超出原图/)
})
test('a historical view gets only its own recorded observation, never a digest as a description', () => {
  const renders = Object.fromEntries(fitViews.map((v) => [v, sha(v)]))
  const report = {
    renders,
    review: { views: renders, issues: ['side right flange missing', 'front separate observation'] },
  }
  const views = viewNotes({ present: () => true }, report, 10).views
  assert.equal(required(views.find((q) => q.view === 'side')).note, 'right flange missing')
  assert.ok(views.every((q) => q.hash !== q.note))
  assert.throws(() => viewNotes({ present: () => false }, report, 10), /缺少视图/)
})
test('every return for the current role survives downstream invalidation, even with 39 later entries', () => {
  const o = sampleOrder('coupon', { tasks: table(), state: 'running', rev: 99 })
  required(o.tasks.deliver).state = 'done'
  const at = '2026-12-24T01:02:03.000Z'
  const list = [
    { role: 'facts', issue: 'page 74' },
    { role: 'facts', issue: 'port order' },
    ...Array.from({ length: 39 }, (_, i) => ({ role: 'annotate', issue: 'gap ' + i })),
  ]
  dispatchReturns(o, 'deliver', list, at)
  const saved = structuredClone(o)
  const feedback = (role: string) =>
    stageFeedback(saved.feedback, role, required(saved.tasks[role])).map((q) => q.note)
  assert.deepEqual(feedback('collect'), ['page 74', 'port order'])
  const gaps = saved.feedback.filter((q) => q.role === 'layout').map((q) => q.note)
  assert.deepEqual(
    gaps,
    list.slice(2).map((q) => q.issue),
  )
  assert.deepEqual(feedback('layout'), [...gaps.slice(-10), 'gap 0'])
  assert.equal(required(saved.tasks.deliver).state, 'queued')
})
test('a recovered failure is historical, two different failures remain distinct', () => {
  const at = '2026-12-24T11:55:25.000Z',
    role = 'finishModel',
    issue = { at, role, kind: 'issue', seq: 1, text: '工位 · 执行工具不一致' }
  const duplicate = { at, kind: 'blocked', text: '助手 · 执行工具不一致', seq: 2 }
  const items = mergeAlerts([issue, duplicate])
  assert.deepEqual(items, [issue])
  assert.equal(mergeAlerts([issue, { ...duplicate, text: '工坊 · 其它错误' }]).length, 2)
  const task = { state: 'blocked', started: '2026-12-24T11:55:19.000Z' },
    o = { tasks: { [role]: task }, state: 'blocked' }
  assert.equal(failureStatus(o, issue).alert, true)
  task.state = 'running'
  task.started = '2026-12-24T11:55:33.000Z'
  o.state = 'running'
  assert.equal(failureStatus(o, issue).past, true)
  task.state = 'done'
  assert.equal(failureStatus(o, issue).label, '重试后已完成')
})
