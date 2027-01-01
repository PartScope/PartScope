import type { TestContext } from 'node:test'
import type { RegisteredBoard } from '../engine/profile.ts'
import { replayGeometry, reviewImages } from './fixtures/crew-journey/replay.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { temporary } from './support.ts'
import { Library, verifyStorage } from '../engine/library.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { roles } from '../engine/crew/plan.ts'
import { audit } from '../engine/audit.ts'
import { verification, handoff } from '../engine/crew/witness.ts'
import { verifyGeometryReceipt } from '../engine/crew/geometry/receipt.ts'
import { routePlan, sessionFor } from '../standard/board.ts'
import { offlineSources, article } from './fixtures/crew-journey/reference.ts'
import { offlineDriver } from './fixtures/crew-journey/driver.ts'

// No pre-created product, sandbox flag, preloaded BOM, source files in
// the host, cached answers, fixture sign-off, custom workcell or injected
// execute(). Only the HTTP response and app-server tool turns are simulated.
for (const board of [false, true]) {
  const category = board ? 'BoardUX' : 'CPU'
  test(
    'Offline Foreman ' + category + ' name to human review via isolated dynamic tool rounds',
    { timeout: 210000 },
    (t) => journey(t, board, false),
  )
  test(
    'Legacy visual ' + category + ' review checks all cameras and release eligibility',
    { timeout: 420000 },
    (t) => journey(t, board, true),
  )
}
async function journey(t: TestContext, board: boolean, visual: boolean) {
  const product = article(board)
  const { query, sku } = product
  const tmp = temporary('crew-journey')
  const lib = new Library(tmp.dir)
  const source = await offlineSources(product)
  let resolve: (key: string) => void = () => assert.fail('missing completion')
  let reject: (error: unknown) => void = () => assert.fail('missing rejection')
  const promise = new Promise<string>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  const done = { resolve, reject, promise },
    events: { key: string; id: string; role: string; kind: string; note: string }[] = []
  const { driver, log } = offlineDriver(source.request, done.reject, product)
  const foreman = new Foreman(lib, {
    width: 3,
    driver,
    backoff: 0,
    onError: done.reject,
    onEvent: (e) => {
      events.push(e)
      if (e.kind === 'review') done.resolve(e.key)
      if (e.kind === 'blocked')
        done.reject(Error('Blocked ' + JSON.stringify(foreman.store.load(e.key).tasks).slice(-1600)))
      if (e.kind === 'retry' || e.kind === 'issue' || e.kind === 'rework')
        done.reject(Error('Unexpected ' + e.role + ' ' + e.note))
    },
  })
  const guard = setTimeout(
    () => done.reject(Error('Worker deadline ' + JSON.stringify(events.slice(-4)))),
    185000,
  )
  t.after(async () => {
    clearTimeout(guard)
    await foreman.stop()
    lib.close()
    tmp.dispose()
  })
  assert.deepEqual(foreman.store.list(), [])
  foreman.start()
  const queued = foreman.submit({ query })
  assert.ok(!queued.id)
  try {
    assert.equal(await done.promise, queued.key)
  } catch (e) {
    t.diagnostic(
      JSON.stringify({
        lastEvents: events.slice(-4),
        sessions: log.sessions,
        errors: log.errors.slice(0, 2),
      }),
    )
    throw e
  }
  const order = foreman.store.load(queued.key)
  assert.equal(order.state, 'review')
  assert.equal(order.query, query)
  assert.ok(order.id)
  assert.equal(order.workers, 0)
  assert.ok(!order.plugin)
  assert.equal(log.errors.length, 0)
  assert.equal(order.usage.total, 0)
  assert.equal(log.peak, 1)
  assert.deepEqual(log.sessions, ['collect', 'layout', 'build', 'deliver'])
  assert.equal(new Set(log.sessions).size, log.sessions.length)
  assert.deepEqual(log.sessions, roles)
  for (const role of roles) {
    const task = order.tasks[role]
    assert.ok(task != null)
    assert.equal(task.state, 'done', role)
    assert.equal(task.attempts, 1, role)
    assert.ok(task.calls > 0, role)
    assert.ok(task.thread?.endsWith('-' + role), role)
  }
  assert.equal(new Set(source.log).size, 8)
  assert.equal(log.images.filter((v) => v === 'model_preview').length, board ? 6 : 4)
  assert.equal(log.images.filter((v) => v === 'crew_examine').length, 12)
  assert.equal(log.images.filter((v) => v === 'crew_preview').length, 1)
  assert.equal(events.filter((v) => v.kind === 'frame').length, 3)
  const original = lib.read(order.id)
  const { doc: current, rev: currentRev } = original
  assert.ok(current.model?.assembly)
  assert.equal(current.model.workflow, 4)
  assert.equal(current.model.assembly.library, board ? 6 : 4)
  assert.equal(current.model.assembly.defined, 3)
  assert.equal(current.model.assembly.estimated, 0)
  assert.equal(current.bom.parts.length, board ? 9 : 7)
  assert.equal(current.bom.zones.length, 6)
  assert.equal(order.review?.asset, current.model.hash)
  assert.equal(order.delivery?.hash, current.model.hash)
  assert.equal(order.delivery?.rev, currentRev)
  assert.ok(order.review?.report?.compared)
  assert.equal(order.review.report.sources.length, 6)
  assert.equal(order.delivery?.level, 'L2')
  assert.ok(!current.sandbox && !current.approval)
  assert.deepEqual(verifyStorage(lib, current), [])
  const archive = await replayGeometry(t, lib, order.id, product)
  const { lib: registered } = archive
  const { doc, rev } = registered.read(order.id)
  assert.ok(!doc.sandbox && !doc.approval)
  assert.equal(doc.identity.sku, sku)
  assert.equal(doc.sources.length, 7)
  assert.equal(doc.board.mode, 'absent')
  assert.ok(verification(registered, order.id))
  assert.equal(doc.facts.filter((v) => v.status === 'accepted').length, product.facts.length)
  assert.equal(doc.bom.parts.length, board ? 9 : 7)
  assert.equal(doc.bom.zones.length, 6)
  assert.ok(doc.stock != null)
  assert.equal(doc.stock.count, board ? 6 : 4)
  assert.ok(doc.model != null)
  assert.ok(doc.model.geometry)
  const replay = await verifyGeometryReceipt(registered, doc)
  assert.ok(replay.ok, JSON.stringify(replay.issues))
  assert.ok('contacts' in replay.metrics)
  assert.equal(replay.metrics.contacts, board ? 102 : 51)
  assert.equal(replay.metrics.printed, 2)
  if (board) {
    assert.ok(doc.profile != null)
    const data = registered.data(doc.profile.blob)
    const { boardDraft, inspectBoard } = await import('../engine/crew/geometry/board.ts')
    function checked(value: unknown): asserts value is RegisteredBoard {
      inspectBoard(doc, value)
    }
    checked(data)
    const def = data
    const wire = (d: RegisteredBoard) => required(d.wires.second?.[0], 'Missing second memory path')
    const reject = (change: (candidate: RegisteredBoard) => void, why: RegExp) => {
      const altered = structuredClone(def)
      change(altered)
      assert.throws(() => inspectBoard(doc, altered), why)
    }
    assert.throws(() => boardDraft(doc, def, { sku: 'different-grade' }), /覆写/)
    assert.throws(
      () => boardDraft(doc, def, { references: [['unknown', 'https://parts.example.org/other']] }),
      /已归档/,
    )
    assert.throws(() => boardDraft(doc, def, JSON.parse('{"shots":{"__proto__":{}}}')), /属性/)
    reject((d) => {
      d.memory.parts[1] = 'UNKNOWN'
    }, /内存插槽/)
    reject((d) => {
      required(d.edges.second).inferred = false
    }, /推定/)
    reject((d) => {
      required(wire(d).hops?.[0], 'Missing selector hop').at = 1
    }, /未穿过/)
    reject((d) => {
      required(wire(d).paths[0]?.[1], 'Missing approach point')[0] = 48
    }, /上游路径/)
    reject((d) => {
      required(d.variants[1]?.allocation.first, 'Missing selector allocation').off = false
    }, /同时占用/)
    reject((d) => {
      Reflect.set(required(d.shots.U1), 'route', null)
    }, /视角/)
    reject((d) => {
      required(d.parts.find((p) => p.id === 'U2')?.anchor, 'Missing selector anchor')[0] += 0.08
    }, /锚点/)
    assert.equal(registered.read(order.id).rev, rev)
    assert.equal(def.sku, sku)
    assert.ok(doc.stock != null)
    assert.equal(doc.stock.locks.length, 4)
    assert.equal(def.memory.parts.length, 2)
    assert.deepEqual(required(def.views.bare).hidden, ['HS1'])
    for (const [selection, y] of [
      ['first', 20],
      ['second', 10],
    ] as const) {
      const state = sessionFor(def, { values: { selection }, memoryMode: 'single' })
      const plan = routePlan(state, 'ram')
      assert.equal(plan.gates.length, 1)
      assert.ok(plan.gates[0] != null)
      assert.equal(plan.gates[0].part, 'U2')
      assert.deepEqual(plan.gates[0].outputs, { [selection]: 1 })
      assert.equal(plan.links.length, 1)
      const link = plan.links[0]
      assert.ok(link != null)
      assert.equal(link.inferred, true)
      assert.ok(link.paths[0] != null)
      assert.deepEqual(
        link.paths[0][required(link.hops?.[0]?.at, 'Missing selector index')],
        [60.2, 11.5, -2],
      )
      assert.deepEqual(link.paths[0].at(-1), [72, y, -2.76])
    }
  }
  assert.deepEqual(verifyStorage(registered, doc), [])
  assert.equal(handoff(registered, order.id).ok, false)
  assert.equal(audit(registered, doc).canSign, false)
  if (visual) {
    await reviewImages(archive)
    const reviewed = registered.read(order.id)
    const { comparisons } = reviewed.doc
    assert.equal(new Set(Object.values(comparisons).map((r) => r.image)).size, 8)
    assert.ok(Object.values(comparisons).every((r) => r.source && r.by))
    assert.ok(!reviewed.doc.approval)
    assert.deepEqual(verifyStorage(registered, reviewed.doc), [])
    const status = handoff(registered, order.id)
    assert.equal(status.metrics.asset, doc.model.hash)
    assert.equal(status.metrics.rev, reviewed.rev)
    assert.equal(status.metrics.comparisons, 8)
    assert.ok(status.ok, JSON.stringify(status.issues))
    assert.ok(audit(registered, reviewed.doc).canSign)
  }
  assert.deepEqual(lib.read(order.id), original)
  t.diagnostic(
    'Synthetic sample · ' +
      log.sessions.length +
      ' independent tool turns · ' +
      log.calls.length +
      ' calls · revision ' +
      currentRev +
      ' · ' +
      replay.metrics.verifiedTriangles +
      ' triangles · ' +
      replay.metrics.rays +
      ' rays · approval remains empty',
  )
}

test(
  'DDR5 and DDR4 288-pin UDIMM and 262-pin SO-DIMM public edges re-gauged on assembled carriers and mirrored images',
  { timeout: 120000 },
  async (t) => {
    const tmp = temporary('crew-dimm')
    const lib = new Library(tmp.dir)
    t.after(() => {
      lib.close()
      tmp.dispose()
    })
    const { verifyDIMM } = await import('./fixtures/crew-journey/dimm.ts')
    await verifyDIMM(lib, t)
  },
)

test('A large BoardUX trace survives bounded dynamic tool reads without a cut JSON response', async () => {
  const { boardPage } = await import('../engine/crew/geometry/board.ts')
  const path = Array.from({ length: 12500 }, (_, i): [number, number, number] => [i * 0.001, 17, -2])
  const data = { wires: { a: [{ paths: [path] }] } }
  const root = boardPage(data, { offset: 0, limit: 80 })
  assert.ok(root.sizes != null)
  assert.equal(root.sizes.wires, 1)
  assert.deepEqual(boardPage(data, { path: ['wires'], offset: 0, limit: 1 }).subpath, ['wires', 'a'])
  const points: unknown[] = []
  let offset: number | null = 0
  while (offset !== null) {
    const batch: ReturnType<typeof boardPage> = boardPage(data, {
      path: ['wires', 'a', '0', 'paths', '0'],
      offset,
      limit: 150,
    })
    assert.ok(JSON.stringify(batch).length < 60000)
    assert.ok(batch.next !== undefined && Array.isArray(batch.data))
    offset = batch.next
    points.push(...batch.data)
  }
  assert.deepEqual(points, path)
  assert.throws(() => boardPage(data, { path: ['wires', '__proto__'], offset: 0, limit: 80 }), /无效交互路径/)
})
