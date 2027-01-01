import { taskFor } from '../engine/crew/plan.ts'
import { sampleOrder } from './crew-fixtures.ts'
import type { Order } from '../engine/crew/types.ts'
import { required } from './assertions.ts'
import type { TestContext } from 'node:test'
// Journal fixtures use disposable SQLite databases. No live order is opened.
import test from 'node:test'
import assert from 'node:assert/strict'
import { temporary } from './support.ts'
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { timeline, feedbackForDisplay, confirmFeedback } from '../engine/crew/timeline.ts'
import { hash } from '../engine/util.ts'

const old = {
  key: 'sample-job-07',
  id: 'sample-dashboard',
  at: '2024-03-11T12:18:07.623Z',
  role: 'model',
  note: '校验样本的环形刻线',
}
function fixture(t: TestContext, key = 'fixture-1', id = 'synthetic') {
  const tmp = temporary('journal'),
    lib = new Library(tmp.dir),
    store = new Orders(lib),
    db = lib.db
  t.after(() => {
    lib.close()
    tmp.dispose()
  })
  const o = sampleOrder(id, { key, workflow: 3, state: 'paused', tasks: {} })
  db.prepare('INSERT INTO crew_orders(key,project,query,state,at,version,payload) VALUES(?,?,?,?,?,1,?)').run(
    key,
    id,
    'synthetic',
    o.state,
    old.at,
    JSON.stringify(o),
  )
  const add = (kind: string, note: string, detail = {}, role = 'model', at = old.at, job = key) => {
    const sql = 'INSERT INTO crew_events(job,at,role,kind,note,detail) VALUES(?,?,?,?,?,?)'
    const seq = Number(
      db
        .prepare(sql)
        .run(job, at, role, kind, note, typeof detail === 'string' ? detail : JSON.stringify(detail))
        .lastInsertRowid,
    )
    assert.ok(Number.isSafeInteger(seq))
    return seq
  }
  const read = () => store.load(key)
  const save = (o: Order) =>
    db.prepare('UPDATE crew_orders SET payload=? WHERE key=?').run(JSON.stringify(o), key)
  const writes = () => required(db.prepare('SELECT total_changes() n').get()).n
  return { lib, store, o, add, db, read, save, writes }
}

test('shows direct stage speech and safe frame/inspection fields only', (t) => {
  const { store, add, read, db, writes } = fixture(t)
  for (const kind of [
    'thread',
    'call',
    'result',
    'usage',
    'start',
    'revision',
    'search',
    'work',
    'reading',
    'retry',
    'restore',
    'feedback',
    'unknown',
  ]) {
    add(kind, 'internal only', { text: 'unwanted', message: 'unwanted' })
  }
  add('note', 'display prefix and clipping', {
    type: 'note',
    text: '查看了原片。\n没有贴纸。',
    session: 'unwanted',
  })
  add('note', 'status message that was not stage speech', {})
  add('note', 'broken json', '{')
  add('note', 'noisy', { text: 'a'.repeat(30000) })
  add('note', 'empty', { text: '   ' })
  add('done', '几何建模完成', {})
  add('done', '几何建模完成', { message: '已核对 12 处可见结构。', metrics: 'unwanted' })
  add('issue', '这一版仍有缺件', { issues: ['孔位冲突', '接口遮挡'], private: 'unwanted' }, 'inspection')
  add(
    'rework',
    '退回建模工位',
    { fixes: [{ role: 'model', issue: '补证', internal: 'unwanted' }] },
    'inspection',
  )
  add('review', '待最终核对', { thread: 'unwanted' }, 'handoff')
  add('blocked', '暂停等待补证', {}, '')
  const frame = { label: '初次装配', seq: 2, parts: 24, hash: hash('asset'), partial: false }
  add('frame', '预览帧 2', { ...frame, tool: 'unwanted', trace: 'unwanted' })
  const o = read(),
    before = writes()
  db.exec('PRAGMA query_only=ON')
  const { items, before: cursor } = timeline(store, o)
  assert.deepEqual(
    items.map((x) => x.kind),
    ['note', 'done', 'issue', 'rework', 'review', 'blocked', 'frame'],
  )
  assert.equal(cursor, 0)
  assert.equal(required(items[0]).text, '查看了原片。\n没有贴纸。')
  assert.equal(required(items[1]).text, '已核对 12 处可见结构。')
  assert.deepEqual(required(items[2]).detail, { issues: ['孔位冲突', '接口遮挡'] })
  assert.deepEqual(required(items[3]).detail, {
    fixes: [{ role: 'build', legacyRole: 'model', issue: '补证' }],
  })
  assert.equal(required(items[4]).role, 'deliver')
  assert.equal(required(items[4]).legacyRole, 'handoff')
  assert.equal(required(items[5]).role, 'workflow')
  assert.deepEqual(required(items[6]).detail, frame)
  assert.ok(!JSON.stringify(items).includes('unwanted'))
  assert.ok(items.every((x) => x.id === 'event-' + x.seq && x.at === old.at))
  assert.equal(writes(), before)
})

test('exclusive pagination crosses long stretches of tool calls without mixing projects or sequence numbers', (t) => {
  const { store, read, add, lib } = fixture(t)
  const expected: number[] = []
  lib.tx(() => {
    for (let i = 0; i < 103; i++) {
      expected.push(add('note', 'short', { text: 'row ' + i }))
      for (let j = 0; j < 13; j++) add('work', 'details', { name: 'commandExecution' })
      add('note', 'not stage speech', {})
      add('note', 'foreign', { text: 'other order' }, 'model', old.at, 'fixture-2')
    }
  })
  const o = read(),
    page1 = timeline(store, o)
  assert.equal(page1.items.length, 48)
  assert.equal(page1.before, required(page1.items[0]).seq)
  add('note', 'newer', { text: 'new event' })
  const page2 = timeline(store, o, String(page1.before), '48')
  const page3 = timeline(store, o, page2.before)
  assert.equal(page2.items.length, 48)
  assert.equal(page3.items.length, 7)
  assert.equal(page3.before, 0)
  assert.deepEqual(
    [...page3.items, ...page2.items, ...page1.items].map((v) => v.seq),
    expected,
  )
  const latest = timeline(store, o, 0, 1)
  assert.equal(required(latest.items[0]).text, 'new event')
  assert.equal(timeline(store, o, required(expected[0])).items.length, 0)
  assert.equal(timeline(store, o, required(expected[1]), 1).before, 0)
})

test('only the matching latest completed task can expand a clipped report', (t) => {
  const { o, store, add } = fixture(t)
  const clip = '供电区域'.repeat(135),
    full = clip + ' · 复查确认。'
  add('done', '首次完成', { message: clip })
  add('done', '二次完成', { message: clip })
  o.tasks.model = { ...taskFor('model'), state: 'done', message: full, finished: '2024-03-11T12:18:07.622Z' }
  const page = timeline(store, o, 0, 1)
  assert.equal(required(page.items[0]).text, full)
  assert.equal(required(timeline(store, o, page.before, 1).items[0]).text, clip)
  for (const update of [
    { state: 'running' },
    { finished: '2024-03-12T12:18:07.622Z' },
    { message: '另一批报告' },
  ]) {
    const changed = structuredClone(o)
    Object.assign(required(changed.tasks.model), update)
    assert.equal(required(timeline(store, changed).items.at(-1)).text, clip)
  }
  add('done', '新一轮空结果', {})
  assert.deepEqual(
    timeline(store, o).items.map((v) => v.text),
    [clip, clip],
  )
})

test('studio messages survive the full current capture length; large process logs are excluded', (t) => {
  const { store, add, o } = fixture(t)
  const text = '实测说明'.repeat(650)
  add('note', 'clipped heading', { text })
  add('note', 'oversized log', { text: text + 'X' })
  assert.deepEqual(
    timeline(store, o).items.map((x) => x.text),
    [text],
  )
})

test('research retains the exact feedback reference and cannot splice a later investigation into an old result', (t) => {
  const { o, store, add, lib } = fixture(t)
  o.feedback = [{ at: old.at, role: 'model', by: 'user', note: '原始意见' }]
  const d = { session: 'research-1', feedback: old.at, goal: '核实通孔范围' }
  const text = '已有证据'.repeat(200),
    message = text + '。仍无其余层证据。'
  const path = 'crew/lead/' + o.key + '/' + hash([d.feedback, d.goal]).slice(0, 18)
  const snapshot = { ...d, id: o.id, state: 'done', message, thread: 'private' }
  lib.cache(path, snapshot)
  add('research', '已接到补证任务', d, 'teardown')
  add('finding', text, d, 'teardown')
  add('investigationError', '另一路未检得资料', { ...d, feedback: 'unknown' }, 'teardown')
  const { items } = timeline(store, o)
  assert.equal(required(items[1]).text, message)
  assert.deepEqual(required(items[0]).detail, { feedback: old.at, goal: d.goal })
  assert.deepEqual(required(items[2]).detail, { goal: d.goal })
  assert.ok(!JSON.stringify(items).includes('research-1'))
  for (const p of [
    { id: 'different' },
    { session: 'research-2' },
    { state: 'failed' },
    { message: '其他结果' },
  ]) {
    lib.cache(path, { ...snapshot, ...p })
    assert.equal(required(timeline(store, o).items[1]).text, text)
  }
})

test('only the confirmed historical feedback on its original order is attributed; delivery timestamps are never synthesized', (t) => {
  const { store, add, o, read, save, writes, db } = fixture(t, old.key, old.id)
  const f = { at: old.at, role: old.role, note: old.note, rev: 3 }
  o.feedback = [
    f,
    { ...f, at: '2024-03-11T12:18:07.622Z' },
    { ...f, role: 'register' },
    { ...f, note: '不同意见' },
    { ...f, by: 'inspection', note: 'inspection' },
    { ...f, by: 'supervisor', note: 'review' },
    { ...f, by: 'user', note: '自填', id: 'remark', sentAt: old.at },
  ]
  save(o)
  assert.equal(required(feedbackForDisplay(store, read())[0]).by, 'legacy')
  const seq = add('feedback', f.note, {}, f.role)
  add('start', '下一轮开始', {}, f.role, '2024-03-11T12:20:02.400Z')
  const event = db.prepare('SELECT * FROM crew_events WHERE seq=?').get(seq)
  const digest = hash({ project: o.id, order: o.key, event })
  assert.equal(required(feedbackForDisplay(store, read())[0]).by, 'legacy')
  assert.throws(() => confirmFeedback(store, o.key, seq, hash('other')), /指纹/)
  assert.throws(() => confirmFeedback(store, o.key, seq + 1, digest), /不存在/)
  const saved = read()
  assert.deepEqual(confirmFeedback(store, o.key, seq, digest), { seq, digest })
  assert.deepEqual(read(), saved)
  assert.deepEqual(db.prepare('SELECT * FROM crew_events WHERE seq=?').get(seq), event)
  const after = writes()
  confirmFeedback(store, o.key, seq, digest)
  assert.equal(writes(), after)
  const before = read(),
    stamp = writes()
  db.exec('PRAGMA query_only=ON')
  const shown = feedbackForDisplay(store, before)
  assert.deepEqual(
    shown.map((x) => x.by),
    ['user', 'legacy', 'legacy', 'legacy', 'inspection', 'supervisor', 'user'],
  )
  assert.deepEqual(shown[0], { ...f, by: 'user', role: 'build', legacyRole: 'model' })
  assert.deepEqual(shown.at(-1), { ...required(o.feedback.at(-1)), role: 'build', legacyRole: 'model' })
  assert.equal(required(feedbackForDisplay(store, { ...before, id: 'other' })[0]).by, 'legacy')
  assert.equal(required(feedbackForDisplay(store, { ...before, key: 'another-run' })[0]).by, 'legacy')
  assert.deepEqual(timeline(store, before), { items: [], before: 0 })
  assert.deepEqual(read(), before)
  assert.equal(writes(), stamp)
})

test('changed journal, ambiguous ownership and records with existing senders cannot be re-attributed', (t) => {
  const { o, store, db, add, read, save } = fixture(t)
  const f = { role: old.role, at: old.at, note: old.note }
  const seq = add('feedback', f.note),
    event = db.prepare('SELECT * FROM crew_events WHERE seq=?').get(seq)
  const digest = hash({ project: o.id, order: o.key, event })
  for (const feedback of [[f, f], [{ ...f, by: 'supervisor' }], []]) {
    save({ ...o, feedback })
    assert.throws(() => confirmFeedback(store, o.key, seq, digest), /未署名/)
  }
  save({ ...o, feedback: [f] })
  confirmFeedback(store, o.key, seq, digest)
  assert.equal(required(feedbackForDisplay(store, read())[0]).by, 'user')
  db.prepare('UPDATE crew_events SET detail=? WHERE seq=?').run('{"reviewed":true}', seq)
  assert.equal(required(feedbackForDisplay(store, read())[0]).by, 'legacy')
})
