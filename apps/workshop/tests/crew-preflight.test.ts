import { revisionLibrary } from './support.ts'
import { required } from './assertions.ts'
import { sampleProject } from './project-fixtures.ts'
import { sampleJob, sampleOrder } from './crew-fixtures.ts'
import { z } from 'zod'
import type { TestContext } from 'node:test'
import type { CrewEvent } from '../engine/crew/types.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { taskFor, stageFeedback, dispatchReturns, changeScopes, fourRole } from '../engine/crew/plan.ts'
import { preflightTools, checklistFor } from '../engine/crew/preflight.ts'
import { observations } from '../engine/crew/cert/preflight.ts'

const page = z.object({
  total: z.number(),
  byRole: z.record(z.string(), z.number()),
  items: z.array(z.object({ issue: z.string(), index: z.number().optional() })),
  next: z.number().nullable(),
})
const inspection = page.extend({
  ok: z.boolean(),
  readOnly: z.boolean(),
  receiverIssues: z.number(),
  mechanical: z.object({ groups: z.number().optional() }).optional(),
  byKind: z.record(z.string(), z.number()),
})
function sample(t: TestContext) {
  const id = 'sample',
    events: CrewEvent[] = [],
    session = 'current-session'
  const order = sampleOrder(id, { key: 'sample-run', rev: 7, state: 'running' })
  const task = (order.tasks.model = taskFor('model'))
  Object.assign(task, { session, state: 'running' })
  const frame = { job: 'local-job', seq: 14, model: { hash: 'current-frame' } }
  const doc = sampleProject(id, 'Test')
  const lib = revisionLibrary(t, doc, order.rev)
  const ctx = sampleJob(lib, id, 'model', { order, session, event: (e) => events.push(e) })
  function publish() {
    lib.cache('render/live/2/' + id, frame)
  }
  publish()
  let seq = 0,
    monitored = 0
  function tools(inspect?: Parameters<typeof preflightTools>[1]['inspect']) {
    const checklist = checklistFor(ctx, doc)
    const { catalog } = preflightTools(ctx, {
      site: 'static',
      panel: true,
      inspect,
      monitor: async () => {
        monitored++
      },
      checklist,
    })
    const call = async (tool: string, args?: unknown) => {
      const q = await catalog.reply({ tool, arguments: args, callId: String(++seq) })
      const text = required(q.contentItems[0]?.text)
      return { success: q.success, text }
    }
    const parsed = async (tool: string, args?: unknown): Promise<unknown> => {
      const q = await call(tool, args)
      assert.equal(q.success, true, q.text)
      return JSON.parse(q.text)
    }
    return {
      catalog,
      checklist,
      check: async (args?: unknown) => inspection.parse(await parsed('workshop_preflight', args)),
      attempt: (args?: unknown) => call('workshop_preflight', args),
      list: async (args?: unknown) => page.parse(await parsed('workshop_checklist', args)),
    }
  }
  return { id, ctx, doc, lib, frame, publish, task, tools, events, order, monitored: () => monitored }
}
test('the integrator retains every owner in a batch and audit callers keep their own permissions', async (t) => {
  const { order: o } = sample(t)
  const items = Array.from({ length: 23 }, (_, i) => ({
    role: i % 2 ? 'facts' : 'register',
    issue: '原件和点位 ' + i,
  }))
  dispatchReturns(o, 'inspection', items, 'audit')
  const saved = structuredClone(o)
  assert.deepEqual(
    saved.feedback.map((q) => [q.role, q.note]),
    items.map((q) => [fourRole(q.role), q.issue]),
  )
  for (const role of ['collect', 'layout']) {
    const task = required(saved.tasks[role])
    const own = items.filter((q) => fourRole(q.role) === role).map((q) => q.issue)
    const notes = stageFeedback(saved.feedback, role, task).map((v) => v.note)
    assert.deepEqual(notes, [...new Set([...own.slice(-10), required(own[0])])])
  }
  assert.ok(changeScopes.layout != null)
  assert(changeScopes.layout.includes('frameNote'))
  assert(!changeScopes.layout.includes('identity'))
  assert.ok(changeScopes.build != null)
  assert(!changeScopes.build.includes('frameNote'))
})
test('one receiver report + duplicate text + original survey produce one entry per actual gap', async (t) => {
  const { lib, doc, task, tools, order, ctx } = sample(t)
  const missing = ['实物拆解尚缺原片', '待补正面完整图像']
  lib.cache('crew/sample/survey', { digest: lib.putJSON({ missing }) })
  const issue = '待交接的实物缺口 0 · ' + missing[0]
  const rework = [
    { role: 'annotate', issue },
    { role: 'model', issue: '外壳缺件', part: 'rim' },
  ]
  assert.ok(task != null)
  task.metrics = { rework }
  task.issues = [issue, '外壳缺件']
  const { list } = tools()
  const v = await list()
  assert.equal(v.total, 3)
  assert.deepEqual(v.byRole, { annotate: 2, model: 1 })
  assert.ok(v.items[0] != null)
  assert.equal(v.items[0].issue, missing[0])
  assert.equal(v.items[0].index, 0)
  delete task.metrics
  task.issues = []
  task.priorReceipt = lib.putJSON({ id: 'sample', job: order.key, items: rework })
  dispatchReturns(order, 'model', [{ role: 'annotate', issue }], 'later')
  assert.equal(checklistFor(ctx, doc).total, 3)
  task.priorReceipt = lib.putJSON({ id: 'sample', job: 'another', items: rework })
  assert.equal(checklistFor(ctx, doc).total, 2)
})
test('the model can get all failures and independent observations on one frame without committing', async (t) => {
  const { tools, events, monitored, order } = sample(t)
  let calls = 0
  const rework = Array.from({ length: 43 }, (_, i) => ({
    role: 'annotate',
    issue: '原片 ' + i,
    kind: 'missing-centre',
  }))
  const { check, attempt, catalog } = tools(async () => {
    calls++
    return {
      ok: false,
      issues: [],
      metrics: { rework },
      probes: {
        items: [{ kind: 'interface', owner: 'model', issue: '孔位', from: 'probe' }],
        summary: { groups: 27 },
      },
    }
  })
  assert.deepEqual(
    catalog.declarations.map((q) => q.name),
    ['workshop_checklist', 'workshop_preflight'],
  )
  const first = await check(),
    next = await check({ offset: first.next }),
    last = await check({ offset: next.next })
  assert.equal(first.total, 44)
  assert.equal(first.receiverIssues, 43)
  assert.equal(required(first.mechanical).groups, 27)
  assert.equal(first.byKind.interface, 1)
  assert.equal(required(first.items[0]).issue, '孔位')
  assert.deepEqual([first.items.length, next.items.length, last.items.length, last.next], [20, 20, 4, null])
  assert(first.readOnly && !first.ok)
  assert.equal(calls, 1)
  assert.equal(monitored(), 1)
  assert.equal(events.filter((e) => e.type === 'note').length, 1)
  assert.equal(order.rev, 7)
  assert.ok(order.tasks.model != null)
  assert.equal(order.tasks.model.state, 'running')
  assert.equal((await attempt({ path: '/tmp/other' })).success, false)
})
test('a changed job, session, revision, frame, or owner invalidates a preview result', async (t) => {
  for (const mutate of [
    (s) => {
      s.doc.identity.name = 'Next'
      s.lib.commit(s.doc, s.order.rev++, 'Edit')
    },
    (s) => (s.task.session = 'next'),
    (s) => (s.ctx.role = 'stock'),
    (s) => (s.task.state = 'done'),
    (s) => s.frame.seq++,
    (s) => (s.frame.job = 'other'),
    (s) => (s.frame.model = { hash: 'new' }),
  ] satisfies ((s: ReturnType<typeof sample>) => void)[]) {
    const s = sample(t)
    const { attempt } = s.tools(async () => {
      mutate(s)
      s.publish()
      return { ok: true, issues: [] }
    })
    assert.equal((await attempt()).success, false)
  }
  const s = sample(t),
    { check, attempt } = s.tools(async () => ({ ok: true, issues: [] }))
  assert.equal((await attempt({ offset: 1 })).success, false)
  assert.equal((await check()).ok, true)
  s.frame.seq++
  s.publish()
  assert.equal((await attempt({ offset: 1 })).success, false)
})
test('mechanical probes keep scope distinct from receipt and report each adverse finding', () => {
  const r = observations({
    parts: 19,
    stock: 7,
    axes: { count: 4 },
    ports: { blocked: '外壳穿入插接面' },
    sites: { bindings: 6, missing: [{ role: 'annotate', part: 'J1', issue: '缺照片' }] },
    holes: [{ zone: 'H5', failed: [['base', 'ring']] }],
    rotors: [{ owner: 'fan' }, { blocked: '风扇碰线' }],
    interferences: [['shell', 'heat', 8]],
  })
  assert.equal(r.summary.failedPassages, 1)
  assert.equal(r.summary.interferencePairs, 1)
  assert.equal(r.summary.contacts, null)
  assert.deepEqual(
    r.items.map((q) => q.kind),
    ['interface', 'rotor', 'interference', 'passage', 'stock-location'],
  )
  assert(r.items.every((q) => q.from === 'probe'))
})
