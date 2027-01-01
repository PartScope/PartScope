import { z } from 'zod'
import { samplePart } from './project-fixtures.ts'
import { sampleJob, FixtureTools, legacyTasks } from './crew-fixtures.ts'
import { required } from './assertions.ts'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { setTimeout as wait } from 'node:timers/promises'
import sharp from 'sharp'
import { demo } from './support.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { Dialogue, chatFrame } from '../engine/crew/dialogue.ts'
import {
  confirmStart,
  steerInbox,
  startPictures,
  messagesForStage,
  startPrompt,
} from '../engine/crew/inbox.ts'
import {
  deliveryFeedback,
  geometryFeedback,
  changes,
  targets,
  evaluateFeedback,
  feedbackPair,
  feedbackTools,
  visibleMeshes,
} from '../engine/crew/feedback-checks.ts'
import { binding, put, reject } from '../engine/crew/review/state.ts'
import { hash, now, uid } from '../engine/util.ts'
import { comparisonRoute, stageComparisons } from '../engine/crew/evidence/comparison.ts'
async function fixture(t: TestContext, state = 'running') {
  const sample = await demo(),
    { lib, id, doc } = sample
  const { rev } = lib.commit({ ...doc, sandbox: false }, required(lib.head(id)).rev, '临时测试')
  const f = new Foreman(lib, { accept: () => false })
  const o = f.store.enqueue({ id, query: '测试工单 · 反馈' })
  o.state = state
  Object.assign(required(o.tasks.build), {
    state: state === 'running' ? 'running' : 'blocked',
    attempts: 1,
    session: 'previous',
  })
  f.store.save(o, true)
  const chat = new Dialogue(f, {
    dialogue: async () => {
      throw Error('应在隔离收件箱中测试')
    },
  })
  chat.off = true
  assert.ok(doc.model != null)
  const context = {
    id,
    source: 'projects',
    seq: 0,
    rev,
    hash: doc.model.hash,
    pose: { eye: [0, 0, 0.31], aim: [0, 0, 0], up: [0, 1, 0], view: 'detail' },
    point: [0.25, 0.61],
    part: 'U1',
  }
  const bytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#31353a' } })
    .png()
    .toBuffer()
  const input = {
    mode: 'edit',
    target: 'model',
    restart: true,
    note: '请核对插座安装缺口',
    lengths: [bytes.length],
    context,
    nonce: uid('msg'),
  }
  const worker = (session = 'attempt-a') =>
    sampleJob(lib, id, 'build', { session, order: f.store.load(o.key) })
  t.after(async () => {
    await chat.stop()
    await f.stop()
    sample.dispose()
  })
  return { lib, id, doc: lib.read(id).doc, rev, o, chat, worker, f, input, bytes }
}
test('preview feedback validates its frame and follows the live turn without resetting the worker or losing the original point', async (t) => {
  const { chat, o, worker, input, bytes, f } = await fixture(t)
  const stale = { ...input.context, hash: '9'.repeat(64) }
  // Historical model handoffs require a matching preview. Four-step notes retain an older anchor for comparison.
  assert.throws(() => chatFrame(f.lib, { ...o, workflow: 3, tasks: legacyTasks() }, stale, bytes), /更新/)
  assert.equal(required(chatFrame(f.lib, o, stale, bytes)).hash, stale.hash)
  await assert.rejects(
    chat.post(o.key, { ...input, context: { ...input.context, id: 'another' } }, bytes),
    /不属于/,
  )
  await assert.rejects(chat.post(o.key, { ...input, mode: 'ask' }, bytes), /明确/)
  const r = await chat.post(o.key, input, bytes)
  assert.equal(r.delivery, 'queued')
  assert.deepEqual(required(r.context).point, [0.25, 0.61])
  assert.equal(required(required(r.context).part).id, 'U1')
  assert.equal((await chat.post(o.key, input, bytes)).id, r.id)
  assert.equal(chat.list(o.key).items.length, 1)
  assert.equal(f.store.load(o.key).version, o.version)
  const ctx = worker()
  messagesForStage(ctx)
  assert.ok(ctx.feedback[0] != null)
  assert.ok(ctx.feedback[0].frame?.part)
  assert.equal(ctx.feedback[0].frame.part.id, 'U1')
  assert.equal(ctx.feedback[0].frame.hash, input.context.hash)
  assert.deepEqual(startPictures(ctx)[0], chat.image(o.key, r.id, 0))
  confirmStart(ctx)
  const receipt = chat.message(o.key, r.id)
  assert.equal(receipt.session, 'attempt-a')
  assert.equal(receipt.delivery, 'sent')
  const retry = worker('attempt-b')
  messagesForStage(retry)
  assert.ok(retry.feedback[0] != null)
  assert.equal(retry.feedback[0].note, input.note)
  confirmStart(retry)
  const same = chat.message(o.key, r.id)
  assert.equal(same.session, 'attempt-b')
  assert.equal(same.receipt, receipt.receipt)
  assert.equal(deliveryFeedback(ctx.lib, o).ok, false)
  assert.equal(changes(ctx.lib, o).length, 1)
})
test('a held job restarts only on explicit edit and resumes exactly once', async (t) => {
  const { chat, o, worker, input, bytes, f } = await fixture(t, 'blocked')
  const hold = await chat.post(o.key, { ...input, restart: false }, bytes)
  assert.equal(hold.delivery, 'confirm')
  assert.equal(worker().order.state, 'blocked')
  chat.control(o.key, 'withdraw', hold.id)
  const body = { ...input, nonce: uid('msg') }
  const r = await chat.post(o.key, body, bytes)
  assert.equal(r.delivery, 'queued')
  const after = f.store.load(o.key)
  assert.equal(after.state, 'queued')
  assert.equal(after.feedback.length, 1)
  assert.ok(after.feedback[0] != null)
  assert.equal(after.feedback[0].chatId, r.id)
  assert.equal(changes(f.lib, after).length, 1)
  await chat.post(o.key, body, bytes)
  assert.equal(worker().order.version, after.version)
})
test('a turn/steer receipt must match the active turn, includes the frame and a valid screenshot', async (t) => {
  const { chat, o, worker, input, bytes } = await fixture(t)
  const r = await chat.post(o.key, input, bytes)
  const dir = mkdtempSync(join(tmpdir(), 'ps-message-'))
  t.after(() => rmSync(dir, { force: true, recursive: true }))
  const deliveries: { method: string; p: z.output<typeof steer> }[] = []
  const steer = z.object({ input: z.tuple([z.object({ text: z.string() }), z.object({ path: z.string() })]) })
  const ctx = worker()
  const start = (turnId: string) =>
    steerInbox(ctx, {
      dir,
      thread: 'thread-a',
      turn: () => 'turn-a',
      ask: async (method, p) => {
        deliveries.push({ method, p: steer.parse(p) })
        return { turnId }
      },
    })
  let off = start('someone-else')
  await wait(1200)
  required(off)()
  assert.equal(chat.message(o.key, r.id).delivery, 'queued')
  off = start('turn-a')
  await wait(1200)
  required(off)()
  assert.equal(chat.message(o.key, r.id).delivery, 'sent')
  const delivered = required(deliveries.at(-1))
  assert.equal(delivered.method, 'turn/steer')
  assert.match(delivered.p.input[0].text, /U1/)
  assert.deepEqual(readFileSync(delivered.p.input[1].path), chat.image(o.key, r.id, 0))
})
test('the two missing objects require separate meshes, a task or a row by itself is insufficient', async (t) => {
  const { o, lib, doc } = await fixture(t)
  const row = { by: 'user', role: 'model', at: now(), rev: o.rev, note: '没有芯片组 缺少IO挡板' }
  o.feedback.push(row)
  assert.deepEqual(
    targets(row, [
      samplePart('IO_SHIELD', { name: '后窗', physical: false }),
      { id: 'Z890_PCH', kind: 'ic', name: 'Z890' },
    ]).map((v) => v.id),
    ['IO_SHIELD', 'Z890_PCH'],
  )
  assert.deepEqual(targets({ note: '请核对芯片组散热器的表面缺口' }, [{ id: 'Z890_PCH', kind: 'ic' }]), [])
  assert.equal(required(evaluateFeedback(lib, o)[0]).status, 'missing')
  assert.equal(required(geometryFeedback(lib, o)).issues.length, 2)
  assert.equal(deliveryFeedback(lib, o).ok, false)
  assert.ok(doc.model != null)
  assert.ok(required(visibleMeshes(lib.get(doc.model.hash)).get('U1')) > 0)
})
test('only distinct visual review of current frames can close a request, never a completed turn', async (t) => {
  const { o, lib, doc, id, rev } = await fixture(t)
  const item = {
    id: 'r-claim',
    by: 'user',
    role: 'model',
    at: now(),
    rev,
    note: '请核对两侧表面',
    reworkedAt: now(),
  }
  o.feedback.push(item)
  const tools = new FixtureTools(),
    seen = new Set<string>()
  feedbackTools(sampleJob(lib, id, 'visual', { order: o, session: 'reader', tool: tools.tool }), seen)
  assert.equal(
    required(z.array(z.object({ status: z.string() })).parse(tools.invoke('review_feedback'))[0]).status,
    'pending',
  )
  const frame = hash('sample'),
    review = {
      key: item.id,
      views: [frame],
      outcome: 'matched',
      review: '已查看本次产品正反面，主板与散热片的轮廓可以对照。',
      limits: '只能核对外侧轮廓',
    }
  assert.throws(() => tools.invoke('review_response', review), /本轮刚查看/)
  const image = required(doc.sources.find((s) => s.format === 'image')).hash
  assert.ok(doc.model != null)
  const stamp = { id: frame, binding: binding(doc), image, view: 'front', model: doc.model.hash }
  put(lib, id, ['frame', frame], { ...stamp, issues: ['遮挡'] })
  seen.add(frame)
  assert.throws(() => tools.invoke('review_response', review), /存在问题/)
  put(lib, id, ['frame', frame], stamp)
  tools.invoke('review_response', review)
  assert.equal(deliveryFeedback(lib, o).ok, true)
  item.note = '修改后的意见需要复核。'
  assert.equal(deliveryFeedback(lib, o).ok, false)
  item.note = '请核对两侧表面'
  put(lib, id, ['frame', frame], { ...stamp, model: hash('changed') })
  assert.equal(deliveryFeedback(lib, o).ok, false)
})
test('external comparisons stay restricted to a single product, article, photo and source generation', async (t) => {
  const { o, lib, f, id, rev, bytes, doc } = await fixture(t)
  const at = now(),
    record = { note: '请看参考图', at, role: 'model', by: 'user' }
  o.feedback.push(record)
  f.store.save(o, true)
  const page = 'https://example.org/news',
    link = 'https://example.org/photo.jpg'
  const article = lib.put(Buffer.from('<title>Guide</title><img src="' + link + '"/>'))
  const asset = lib.put(bytes),
    goal = 'internal notation'
  const p = {
    page,
    url: link,
    link,
    article,
    title: 'Photo',
    hash: asset,
    size: [64, 48],
    finding: '外部照片',
    limit: '同族产品仅供结构对照',
  }
  const key = 'crew/lead/' + o.key + '/' + hash([at, goal]).slice(0, 18)
  lib.cache(key, { goal, id, rev, state: 'done', finished: now(), feedback: at, candidates: [p, p] })
  const result = (project = id, item = '') =>
    comparisonRoute(
      f.store,
      new URL('http://localhost/api/crew/compare?project=' + project + (item ? '&item=' + item : '')),
    )
  const list = () => {
    const { body } = result()
    assert.ok('items' in body)
    return body.items
  }
  const items = list()
  assert.equal(items.length, 1)
  assert.notEqual(required(items[0]).goal, goal)
  assert.deepEqual(result(id, asset).body, bytes)
  assert.throws(() => result(id, required(doc.model).hash), /没有这份/)
  assert.throws(() => result('other', asset), /没有这份/)
  const dest = mkdtempSync(join(tmpdir(), 'ps-compare-'))
  t.after(() => rmSync(dest, { force: true, recursive: true }))
  assert.match(stageComparisons({ order: o, lib, role: 'model', valid() {} }, dest), /reference-only-/)
  assert.equal(required(lib.head(id)).rev, rev)
  lib.commit({ ...doc, identity: { ...doc.identity, sku: 'other' } }, rev, '测试版次不同')
  assert.equal(list().length, 0)
})
test('a forwarded quote stays distinct from original delivery, requires the actual guide and the matching same-turn receipt', async (t) => {
  const { o, lib, f } = await fixture(t)
  const note = '没有芯片组 缺少IO挡板',
    guide = '工坊调度 · 工单原始反馈「' + note + '」优先。'
  const original = { by: 'user', role: 'model', at: '2020-06-01T01:02:03Z', rev: o.rev, note }
  o.feedback.push(original)
  const id = uid('guide'),
    session = uid('crew')
  const query = () => required(evaluateFeedback(lib, o, { preview: true })[0])
  f.store.log(o, 'model', 'start', '几何建模', { session })
  lib.db
    .prepare(
      "INSERT INTO crew_messages(job,id,nonce,at,rev,note,mode,target,media,state,route,delivery) VALUES(?,?,?,?,?,?,'guide','model','[]','done','model','queued')",
    )
    .run(o.key, id, id, now(), o.rev, guide)
  assert.equal(query().relay, undefined)
  f.store.log(o, 'model', 'guide', guide, { id })
  assert.equal(query().relay, undefined)
  const update = lib.db.prepare(
    "UPDATE crew_messages SET delivery='sent',receipt=?,session=? WHERE job=? AND id=?",
  )
  update.run(now(), 'wrong', o.key, id)
  assert.equal(query().relay, undefined)
  const receipt = now()
  update.run(receipt, session, o.key, id)
  assert.equal(required(query().relay).received, receipt)
  assert.equal(query().receipt, undefined)
  f.store.log(o, 'model', 'note', '几何建模 · 已开始复查。', { text: '已开始复查。' })
  f.store.log(o, 'model', 'start', '几何建模', { session: uid('crew') })
  f.store.log(o, 'model', 'note', '几何建模 · 新轮次', { text: '新轮次' })
  assert.equal(required(required(query().relay).followup).text, '已开始复查。')
  assert.equal(query().status, 'missing')
  assert.equal(query().inspection, null)
  assert.equal(required(evaluateFeedback(lib, o)[0]).relay, undefined)
  original.note += '有误'
  assert.equal(query().relay, undefined)
  original.note = note
  o.feedback.push({ ...original, at: '2020-06-02T01:02:03Z' })
  assert.equal(query().relay, undefined)
  assert.equal(changes(lib, o).length, 2)
})
test('only whitelisted model evidence reaches the live preview, donor evidence keeps its own origin', async () => {
  const { fromBOM } = await import('../engine/live.ts')
  const part = {
    ...samplePart('p1'),
    id: 'p1',
    name: '挡板',
    level: 'inferred',
    detail: '尺寸依据',
    proof: 'src1',
    description: '翻边',
    source: { kind: 'private', id: 'private', hash: hash('private'), file: 'secret.txt' },
    privateRemark: 'xyz',
  }
  const donor = {
    ...part,
    source: { kind: 'donor', id: 'donor', hash: hash('donor'), detail: '样板', file: 'secret.txt' },
  }
  const [a, b, c] = fromBOM([part, { ...part, physical: false }, { ...part, level: 'unchecked' }, donor])
  assert.ok(a != null)
  assert.equal(a.level, 'inferred')
  assert.equal(a.detail, '尺寸依据')
  assert.equal(a.description, '翻边')
  assert.equal(a.proof, 'src1')
  assert.equal(a.source, undefined)
  assert.equal('privateRemark' in a, false)
  assert.equal(required(b).detail, undefined)
  assert.ok(c != null)
  assert.ok(c.source != null)
  assert.equal(c.source.detail, '样板')
  assert.equal('file' in c.source, false)
})
test('a new frame can focus elsewhere without losing an earlier part or claiming a false reinspection', async (t) => {
  const { o, lib, doc, id } = await fixture(t)
  const { liveSnapshot, liveFrame, beginStream, endStream } = await import('../engine/live.ts')
  const part = doc.bom.parts.find((p) => p.id === 'U1'),
    other = doc.bom.parts.find((p) => p.id !== 'U1' && p.physical)
  assert.ok(doc.model != null)
  const first = Buffer.from(lib.get(doc.model.hash))
  function different(b: Buffer) {
    const out = Buffer.from(b),
      n = out.readUInt32LE(12),
      g = z.record(z.string(), z.unknown()).parse(JSON.parse(out.subarray(20, 20 + n).toString('utf8')))
    const chunk = Buffer.from(JSON.stringify({ ...g, extras: { testPreview: true } }).padEnd(n + 32, ' '))
    const v = Buffer.concat([out.subarray(0, 20), chunk, out.subarray(20 + n)])
    v.writeUInt32LE(v.length, 8)
    v.writeUInt32LE(chunk.length, 12)
    return v
  }
  const { job } = beginStream(lib, id, '分件流')
  const one = await liveFrame(lib, id, job, first, {
    parts: [required(part)],
    label: '主芯片',
    internal: true,
  })
  const two = await liveFrame(lib, id, job, different(first), {
    parts: [required(other)],
    label: '其它元件',
    internal: true,
  })
  endStream(lib, id, job)
  assert.notEqual(one.model.hash, two.model.hash)
  const s = liveSnapshot(lib, id)
  assert.equal(required(s.partFrames).U1, 1)
  assert.ok(!required(s.model).components.some((x) => x.id === 'U1'))
  o.feedback.push({
    by: 'user',
    role: 'model',
    at: now(),
    rev: o.rev,
    note: '看不到 U1 这颗芯片',
    context: { id, part: { id: 'U1', label: '主芯片' } },
  })
  const info = evaluateFeedback(lib, o, { preview: true })[0]
  assert.ok(info != null)
  assert.equal(info.status, 'partial')
  assert.ok(info.expected[0] != null)
  assert.equal(info.expected[0].asset, one.model.hash)
  assert.equal(info.expected[0].seq, one.seq)
  assert.equal(info.expected[0].previous, true)
  assert.equal(info.inspection, null)
  assert.equal(deliveryFeedback(lib, o).ok, false)
})
test('all intervening partial frames relay in order even when the producer rotates jobs during one poll', async () => {
  const { unreplayed, frameToken } = await import('../engine/crew/relay.ts')
  const started = '2026-12-01T00:00:05.000Z'
  const frame = (seq: number, hash: string, at: string) => ({
    seq,
    at: '2026-12-01T00:00:' + at + '.000Z',
    model: { hash },
    label: hash,
  })
  const rows = [
    frame(1, 'older', '01'),
    frame(2, 'shield', '06'),
    frame(3, 'ports', '07'),
    frame(4, 'pch', '08'),
  ]
  const item = { ...required(rows.at(-1)), steps: rows, job: 'last', history: rows.map((t) => t.model.hash) }
  const pick = (seen: string | null) => unreplayed(item, seen, started).map((r) => r.model.hash)
  assert.deepEqual(pick(null), ['shield', 'ports', 'pch'])
  assert.deepEqual(pick(frameToken({ ...rows[1], job: 'prior' })), ['ports', 'pch'])
  assert.deepEqual(pick('another/2/something-else'), ['shield', 'ports', 'pch'])
  item.history.splice(1, 1)
  assert.deepEqual(pick(null), ['ports', 'pch'])
})

test('first build handoff can queue with original pictures before layout is ready without jumping stages', async (t) => {
  const { chat, o, f, input, bytes, worker } = await fixture(t)
  Object.assign(required(o.tasks.build), { attempts: 0, state: 'queued', session: '' })
  assert.ok(o.tasks.layout != null)
  o.tasks.layout.state = 'running'
  f.store.save(o, true)
  const r = await chat.post(o.key, { ...input, restart: false }, bytes)
  assert.equal(r.delivery, 'queued')
  const stage = worker()
  assert.ok(stage.order.tasks.layout != null)
  assert.equal(stage.order.tasks.layout.state, 'running')
  assert.ok(stage.order.tasks.build != null)
  assert.equal(stage.order.tasks.build.attempts, 0)
  assert.equal(stage.order.version, o.version)
  const other = { ...stage, role: 'layout' }
  messagesForStage(other)
  assert.equal(startPrompt(other, 'layout'), 'layout')
  confirmStart(other)
  assert.equal(chat.message(o.key, r.id).receipt, null)
  messagesForStage(stage)
  assert.equal(chat.message(o.key, r.id).receipt, null)
  const raw = startPrompt(stage, 'model')
  const packet = z.array(
    z.object({
      id: z.string(),
      note: z.string(),
      attachments: z.array(z.number()),
      frame: z.object({ part: z.object({ id: z.string() }) }),
    }),
  )
  const message = required(packet.parse(JSON.parse(required(raw.split('\n').at(-1))))[0])
  assert.equal(message.id, r.id)
  assert.equal(message.note, input.note)
  assert.deepEqual(message.attachments, [1])
  assert.equal(message.frame.part.id, 'U1')
  confirmStart(stage)
  assert.ok(chat.message(o.key, r.id).receipt)
})
test('all notes and anchors reach the start packet in full even when longer than a prior history cap', async (t) => {
  const { chat, o, worker, input, bytes } = await fixture(t)
  const notes = Array.from({ length: 4 }, (_, i) => '测'.repeat(3960) + '第' + i + '处挡板开孔')
  for (const note of notes) await chat.post(o.key, { ...input, nonce: uid('msg'), note }, bytes)
  const stage = worker()
  messagesForStage(stage)
  const data = z
    .array(z.object({ note: z.string(), attachments: z.array(z.number()) }))
    .parse(JSON.parse(required(startPrompt(stage, 'truncated history').split('\n').at(-1))))
  assert.deepEqual(
    data.map((m) => m.note),
    notes,
  )
  assert.deepEqual(
    data.map((m) => m.attachments),
    [[1], [2], [3], [4]],
  )
  assert.equal(startPictures(stage).length, 4)
  assert.ok(chat.list(o.key).items.every((m) => m.delivery === 'queued'))
  confirmStart(stage)
  assert.ok(chat.list(o.key).items.every((m) => m.delivery === 'sent'))
})
test('a still open source request is visibly tied to the older asset it describes', async (t) => {
  const { o, lib, doc, rev, id } = await fixture(t)
  o.feedback.push({ id: 'check-u1', by: 'user', role: 'model', at: now(), rev, note: '缺少 U1' })
  reject(lib, doc, { role: 'teardown', issue: '请补充旧版开口正反面实物图', part: 'U1', stage: 'inspection' })
  const first = required(required(evaluateFeedback(lib, o, { preview: true })[0]).reviewIssues?.[0])
  assert.equal(required(first).rev, rev)
  assert.equal(required(first).older, false)
  assert.ok(doc.model != null)
  const updated = {
    ...doc,
    model: {
      ...doc.model,
      hash: lib.put(Buffer.concat([lib.get(doc.model.hash), Buffer.from([0, 0, 0, 0])])),
    },
  }
  const g = Buffer.from(lib.get(updated.model.hash))
  g.writeUInt32LE(g.length, 8)
  updated.model.hash = lib.put(g)
  lib.commit(updated, rev, '临时新版')
  const prior = required(required(evaluateFeedback(lib, o, { preview: true })[0]).reviewIssues?.[0])
  assert.ok(prior != null)
  assert.equal(prior.rev, rev)
  assert.equal(required(prior).older, true)
  assert.equal(prior.unchanged, true)
  const snapshot = evaluateFeedback(lib, o, { preview: true })[0]
  assert.equal(required(evaluateFeedback(lib, o)[0]).baseline, undefined)
  assert.ok(snapshot?.baseline != null)
  assert.equal(snapshot.baseline.rev, rev)
  assert.equal(snapshot.baseline.asset, doc.model.hash)
  const params = new URLSearchParams({
    item: snapshot.key,
    before: required(snapshot.baseline.asset),
    after: required(snapshot.asset),
  })
  const values = feedbackPair(lib, o, params)
  assert.equal(required(values.before).hash, doc.model.hash)
  assert.equal(required(values.after).hash, updated.model.hash)
  assert.ok(values.parts != null)
  assert.equal(required(values.parts[0]).id, 'U1')
  assert.equal('sources' in values.before, false)
  assert.equal('bom' in values.before, false)
  params.set('blob', 'before')
  assert.deepEqual(feedbackPair(lib, o, params).bytes, lib.get(doc.model.hash))
  for (const [field, value] of [
    ['before', updated.model.hash],
    ['after', doc.model.hash],
    ['item', 'some_other_id'],
  ] as const) {
    const bad = new URLSearchParams(params)
    bad.set(field, value)
    assert.throws(() => feedbackPair(lib, o, bad), /更新|匹配|不属于/)
  }
  assert.ok(o.feedback[0] != null)
  o.feedback[0].context = { id, hash: 'f'.repeat(64) }
  assert.equal(required(evaluateFeedback(lib, o, { preview: true })[0]).baseline, undefined)
  assert.throws(() => feedbackPair(lib, o, params), /原留言/)
  delete o.feedback[0].context
  lib.commit(
    { ...updated, identity: { ...doc.identity, width: doc.identity.width + 3 } },
    rev + 1,
    '其他包络',
  )
  assert.equal(required(evaluateFeedback(lib, o, { preview: true })[0]).baseline, undefined)
})

test('position feedback distinguishes a DIMM.2 cartridge and its socket from memory slots', () => {
  const parts = [{ id: 'DIMM_A2' }, { id: 'DIMM2' }, { id: 'DIMM2_CARD' }, { id: 'DIMM2_CARD_1' }]
  for (const note of ['DIMM2模块位置跑偏了', 'Q-DIMM.2 放反了', 'DIMM.2 插槽错位']) {
    assert.deepEqual(
      targets({ note }, parts).map((p) => p.id),
      ['DIMM2_CARD', 'DIMM2'],
    )
  }
  assert.deepEqual(
    targets({ note: 'DIMM_A2 跑偏了' }, parts).map((p) => p.id),
    ['DIMM_A2'],
  )
  assert.deepEqual(
    targets({ note: '插座位置偏了', context: 'DIMM_A2' }, parts).map((p) => p.id),
    ['DIMM_A2'],
  )
  assert.deepEqual(targets({ note: 'DIMM.2 模块如何安装' }, parts), [])
  assert.deepEqual(
    targets({ note: 'DIMM2位置不对' }, [{ id: 'DIMM2' }]).map((p) => p.id),
    ['DIMM2'],
  )
})
test('a tagged operator relay has a separate attributed review item and no premature receipt', async (t) => {
  const { lib, o, f, worker } = await fixture(t)
  const order = f.store.load(o.key)
  const sql = lib.db.prepare(
    "INSERT INTO crew_messages(job,id,nonce,at,rev,note,mode,target,media,state,route,delivery) VALUES(?,?,?,?,?,?,'guide','model','[]','done','model','queued')",
  )
  const note = '工坊调度 · 转达用户原话「DIMM2 模块位置跑偏了」。这是协调内容。'
  const id = uid('guide')
  sql.run(o.key, id, id, now(), o.rev, note)
  assert.equal(changes(lib, order).length, 0)
  f.store.log(order, 'model', 'guide', note, { id })
  const [item] = changes(lib, order)
  assert.ok(item != null)
  assert.equal(item.note, 'DIMM2 模块位置跑偏了')
  assert.equal(item.kind, 'relay')
  assert.equal(item.receipt, null)
  const ctx = worker()
  messagesForStage(ctx)
  assert.ok(ctx.feedback[0] != null)
  assert.equal(ctx.feedback[0].by, 'supervisor')
  confirmStart(ctx)
  assert(required(changes(lib, order)[0]).receipt)
})

test('a resumed writer cannot label the old installed asset as a new service pose', async () => {
  const { candidate, unreplayed } = await import('../engine/crew/relay.ts')
  const started = '2026-12-01T00:00:05.000Z'
  const step = { seq: 3, at: '2026-12-01T00:00:01.000Z', model: { hash: 'seated' }, label: '安装状态' }
  const next = {
    ...step,
    steps: [step],
    phase: 'writing',
    job: 'next',
    label: '拔卡',
    at: started,
    id: 'test',
    rev: 1,
    proof: 'ok',
    base: '',
  }
  const local = { head: () => ({ rev: 1, digest: 'current' }), cache: () => next }
  const item = candidate(
    local,
    'test',
    { source: 'current', gate: 'ok' },
    { doc: {}, digest: 'current' },
    null,
  )
  assert.ok(item != null)
  assert.equal(item.label, step.label)
  assert.equal(item.at, step.at)
  assert.deepEqual(unreplayed(item, 'last/3/seated', started), [])
  assert.deepEqual(unreplayed(item, null, started), [])
})
