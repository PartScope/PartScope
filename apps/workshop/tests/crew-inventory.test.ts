import { stockSeed, type StockRecord } from '../engine/stock/registry.ts'
import { Problem } from '../engine/util.ts'
import { required } from './assertions.ts'
import { sampleModel, samplePart, sampleProject, sampleSource } from './project-fixtures.ts'
import type { TestContext } from 'node:test'
// Offline inventory transport tests. Only disposable host/cell databases
// and immutable packaged fixtures are used. Never run a cell program.
import test from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { readFileSync, writeFileSync, unlinkSync, realpathSync } from 'node:fs'
import { Library } from '../engine/library.ts'
import { hash, now, root } from '../engine/util.ts'
import { refreshInventory } from '../engine/crew/refresh.ts'
import { temporary } from './support.ts'

const catalog = stockSeed.parse(
  JSON.parse(readFileSync(join(root, 'parts', 'registry.json'), 'utf8')),
).records
type InventoryItem = Omit<StockRecord, 'license'> & { license: string }
const base = required(catalog.find((q) => q.original))
const creator = catalog.filter((q) => q.license === 'author' && !q.original)
const bytes = (r: StockRecord) => readFileSync(join(root, 'parts', 'models', r.key + '.glb'))
const id = 'offline-receiver',
  source = 'offline-donor',
  owner = 'OFFLINE_COMPONENT',
  job = 'offline-inventory-job'
const row = (lib: Library, key: string) => lib.db.prepare('SELECT * FROM stock WHERE key=?').get(key)
const keys = (lib: Library) =>
  lib.db
    .prepare('SELECT key FROM stock ORDER BY key')
    .all()
    .map((r) => r.key)
const put = (lib: Library, r: InventoryItem) =>
  lib.db
    .prepare('INSERT INTO stock VALUES(?,?,?,?,?,?)')
    .run(r.key, r.id, r.version, JSON.stringify(r), hash(r), now())
const handoff = (receiver: string, r: Pick<StockRecord, 'key'>) => 'crew/reuse/1/' + receiver + '/' + r.key
function setup(t: TestContext) {
  const dir = temporary('inventory')
  const host = new Library(join(dir.dir, 'host'))
  const cell = new Library(join(dir.dir, 'cell', id, 'library'))
  t.after(() => {
    cell.close()
    host.close()
    dir.dispose()
  })
  const site = realpathSync(join(dir.dir, 'cell')),
    copy = cell.base
  const evidence = host.put(Buffer.from('Other project evidence byte stream'))
  const form = sampleProject(id, 'LAB-ONLY-A')
  const h = host.commit(form, 0, 'QA receiver')
  const before = cell.commit(form, 0, 'QA local copy')
  const sourceHash = host.put(bytes(required(creator[1])))
  const original = sampleProject(source, 'LAB-ONLY-B')
  original.model = sampleModel(sourceHash)
  original.sources.push(sampleSource(evidence))
  original.bom.parts.push(samplePart(owner, { name: 'Synthetic donor', detail: 'Offline fixture only' }))
  host.commit(original, 0, 'QA source')
  host.cache('unrelated/worker/' + source, { hash: evidence })
  cell.cache('local-only', { keep: true })
  const manifest = {
    id,
    project: id,
    path: id + '/library',
    fromRev: h.rev,
    source: h.digest,
    gate: hash(form),
  }
  const file = join(site, 'cell.json')
  writeFileSync(file, JSON.stringify(manifest))
  writeFileSync(join(site, id, 'worker.ts'), "throw Error('Inventory refresh cannot run local scripts')")
  const ctx = { lib: host, id, order: { id, key: job }, valid() {}, read: () => host.read(id) }
  const refresh = (context = ctx, m = manifest) => refreshInventory(context, site, copy, m)
  function stock(template: StockRecord = base, changes: Partial<InventoryItem> = {}) {
    const model = host.put(bytes(template))
    assert.equal(model, template.model)
    if (template.original)
      assert.equal(host.put(readFileSync(join(root, 'parts', required(template.file)))), template.original)
    const r = { ...template, ...changes }
    r.key = r.id + '@' + r.version
    put(host, r)
    return r
  }
  const privatePart = () => {
    const r = stock(required(creator[0]), {
      id: 'local.offline-packet',
      origin: 'extract',
      source: 'local',
      license: 'private',
      revision: sourceHash,
      review: 'Synthetic transfer retained for fixtures only',
    })
    // A receipt from a different session, an unreviewed extraction or an
    // agent that only viewed a prior stock item cannot authorise a transfer.
    const session = 'qa-inventory'
    for (const [seq, name] of ['model_extract', 'model_preview', 'model_add'].entries()) {
      const event = {
        job: session,
        ...(name === 'model_preview' ? { preview: evidence } : {}),
        at: now(),
        name,
        success: true,
        key: seq === 2 ? r.key : 'draft-receipt',
        model: r.model,
      }
      host.db
        .prepare('INSERT INTO stock_traces VALUES(?,?,?,?,?,?)')
        .run(session, seq + 1, source, event.at, name, JSON.stringify(event))
    }
    return r
  }
  const authorize = (r: InventoryItem, updates: object = {}, receiver = id) => {
    const value = {
      key: r.key,
      hash: r.model,
      revision: r.revision,
      project: source,
      owner,
      rev: 1,
      level: 'observed',
      size: r.size,
      detail: 'Offline fixture only',
      license: r.license,
      session: 'qa-inventory',
      job,
      at: now(),
      ...updates,
    }
    host.cache(handoff(receiver, r), value)
    return value
  }
  const unchanged = () => {
    assert.deepEqual(cell.read(id), before)
    assert.deepEqual(cell.ids(), [id])
    assert.deepEqual(cell.cache('local-only'), { keep: true })
    assert.equal(cell.cache('unrelated/worker/' + source), undefined)
    assert.equal(cell.present(evidence), false)
    assert.equal(cell.present(sourceHash), false)
    assert.deepEqual(host.read(id), h)
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), manifest)
    for (const table of ['stock_staging', 'stock_traces', 'factory_runs', 'events'])
      assert.equal(required(cell.db.prepare('SELECT count(*) n FROM ' + table).get()).n, 0)
  }
  return { host, cell, stock, privatePart, authorize, ctx, refresh, manifest, file, unchanged }
}

test('copies the missing public version, preserves the prior version and restores missing GLB or STEP independently', (t) => {
  const f = setup(t),
    r = f.stock()
  const initial = f.refresh()
  assert.deepEqual(initial, { added: 1, restored: 2, reuse: [] })
  assert.deepEqual(f.cell.get(r.model), f.host.get(r.model))
  assert.deepEqual(f.cell.get(required(r.original)), f.host.get(required(r.original)))
  assert.deepEqual(f.refresh(), { added: 0, restored: 0, reuse: [] })
  const prior = row(f.cell, r.key)
  const v = f.stock(base, { version: '1.4.2' })
  assert.deepEqual(f.refresh(), { added: 1, restored: 0, reuse: [] })
  assert.deepEqual(keys(f.cell), [r.key, v.key].sort())
  assert.deepEqual(row(f.cell, r.key), prior)
  for (const k of [required(r.original), r.model]) {
    unlinkSync(f.cell.path(k))
    assert.deepEqual(f.refresh(), { added: 0, restored: 1, reuse: [] })
    assert.deepEqual(f.cell.get(k), f.host.get(k))
  }
  f.unchanged()
})
test('private extraction stays on host without a targeted transfer, and a different receiver cannot grant it', (t) => {
  const f = setup(t),
    r = f.privatePart()
  const embargo = f.stock(required(creator[2]), { license: 'needs-review' })
  assert.deepEqual(f.refresh(), { added: 0, restored: 0, reuse: [] })
  f.authorize(r, {}, 'unrelated-order')
  f.authorize(embargo)
  assert.deepEqual(f.refresh(), { added: 0, restored: 0, reuse: [] })
  assert.deepEqual(keys(f.cell), [])
  assert.ok(!f.cell.present(r.model) && !f.cell.present(embargo.model))
  f.unchanged()
})
test('the targeted private transfer copies only its reviewed shape and reports its exact version and hash', (t) => {
  const f = setup(t),
    r = f.privatePart()
  f.authorize(r)
  const before = keys(f.host)
  const q = f.refresh()
  assert.equal(q.added, 1)
  assert.equal(q.restored, 1)
  assert.equal(q.reuse.length, 1)
  assert.deepEqual(q.reuse[0], {
    key: r.key,
    hash: r.model,
    title: r.title,
    size: r.size,
    review: r.review,
    origin: r.origin,
    license: 'private',
  })
  assert.deepEqual(row(f.cell, r.key), row(f.host, r.key))
  assert.deepEqual(f.cell.get(r.model), f.host.get(r.model))
  assert.equal(f.cell.cache(handoff(id, r)), undefined)
  const again = f.refresh()
  assert.equal(again.added, 0)
  assert.deepEqual(again.reuse, q.reuse)
  assert.deepEqual(keys(f.host), before)
  f.unchanged()
})
test('stale handoff key, digest, revision, licence or job cannot transfer a private object', (t) => {
  const f = setup(t),
    r = f.privatePart()
  for (const altered of [
    { key: r.key + '-old' },
    { hash: hash('other object') },
    { revision: hash('another assembly') },
    { job: 'other-job' },
    { license: 'author' },
  ]) {
    f.authorize(r, altered)
    assert.throws(() => f.refresh(), /转交|过期|凭据|不符/)
    assert.deepEqual(keys(f.cell), [])
    assert.equal(f.cell.present(r.model), false)
  }
  f.unchanged()
})
test('a different capsule, order, SKU or changed manifest cannot receive any host objects', (t) => {
  const f = setup(t),
    r = f.stock()
  assert.throws(() => f.refresh({ ...f.ctx, id: source }))
  assert.throws(() => f.refresh({ ...f.ctx, order: { id: source, key: job } }))
  assert.throws(() => f.refresh(f.ctx, { ...f.manifest, project: 'wrong-project' }))
  assert.throws(() => f.refresh(f.ctx, { ...f.manifest, source: hash('different version') }))
  const { doc, rev } = f.cell.read(id)
  f.cell.commit({ ...doc, identity: { ...doc.identity, sku: 'DIFFERENT' } }, rev, 'wrong product')
  assert.throws(() => f.refresh(), /产品|型号|工位/)
  assert.deepEqual(keys(f.cell), [])
  assert.equal(f.cell.present(r.model), false)
})
test('source record corruption cancels the transaction without registering earlier rows', (t) => {
  const f = setup(t)
  f.stock()
  const r = f.stock(creator[3])
  f.host.db.prepare('UPDATE stock SET digest=? WHERE key=?').run(hash('tainted'), r.key)
  assert.throws(() => f.refresh(), /校验|完整|指纹/)
  assert.deepEqual(keys(f.cell), [])
  f.unchanged()
})
test('a lost host object cannot create a local orphan record', (t) => {
  const f = setup(t),
    r = f.stock()
  unlinkSync(f.host.path(r.model))
  assert.throws(() => f.refresh(), /缺失|原件/)
  assert.deepEqual(keys(f.cell), [])
  assert.equal(f.cell.present(r.model), false)
  f.unchanged()
})
test('pre-existing same-key local content with different signature is preserved and blocks sync', (t) => {
  const f = setup(t),
    r = f.stock()
  put(f.cell, { ...r, title: 'An independently modified local title' })
  const before = row(f.cell, r.key)
  assert.throws(
    () => f.refresh(),
    (e) => e instanceof Problem && e.code === 'STOCK_COLLISION',
  )
  assert.deepEqual(row(f.cell, r.key), before)
  assert.equal(f.cell.present(r.model), false)
  assert.ok(before != null)
  f.cell.db
    .prepare('UPDATE stock SET record=?,digest=? WHERE key=?')
    .run(required(before.record), hash(r), r.key)
  assert.throws(
    () => f.refresh(),
    (e) => e instanceof Problem && e.code === 'STOCK_COLLISION',
  )
  f.unchanged()
})
test('a corrupted target private object cannot be accepted via a second refresh', (t) => {
  const f = setup(t),
    r = f.privatePart()
  f.authorize(r)
  f.refresh()
  writeFileSync(f.cell.path(r.model), 'bad geometry')
  assert.throws(
    () => f.refresh(),
    (e) => e instanceof Problem && e.code === 'CORRUPT',
  )
  assert.equal(readFileSync(f.cell.path(r.model), 'utf8'), 'bad geometry')
  f.unchanged()
})
test('cancellation before transaction completion and a foreign stock trigger both block registration', (t) => {
  const f = setup(t)
  f.stock()
  let calls = 0
  assert.throws(
    () =>
      f.refresh({
        ...f.ctx,
        valid() {
          if (++calls === 3) throw Error('stop inventory')
        },
      }),
    /stop inventory/,
  )
  assert.deepEqual(keys(f.cell), [])
  f.cell.db.exec('CREATE TRIGGER qa_inventory_guard AFTER INSERT ON stock BEGIN SELECT 1; END;')
  assert.throws(() => f.refresh(), /结构|异常/)
  assert.deepEqual(keys(f.cell), [])
  f.unchanged()
})
test('existing public GLB and STEP need valid contents on every refresh', (t) => {
  const f = setup(t),
    r = f.stock()
  f.refresh()
  for (const digest of [r.model, required(r.original)]) {
    const file = f.cell.path(digest),
      bad = Buffer.from(f.host.get(digest))
    bad[bad.length - 1] = required(bad.at(-1)) ^ 1
    writeFileSync(file, bad)
    assert.throws(
      () => f.refresh(),
      (e) => e instanceof Problem && e.code === 'CORRUPT',
    )
    assert.deepEqual(readFileSync(file), bad)
    writeFileSync(file, f.host.get(digest))
  }
  assert.deepEqual(f.refresh(), { added: 0, restored: 0, reuse: [] })
  f.unchanged()
})
test('local index identity and version must agree with the signed serialized record', (t) => {
  const f = setup(t),
    r = f.stock()
  f.refresh()
  for (const [id, version] of [
    ['foreign-id', r.version],
    [r.id, '9.4.1'],
  ] as const) {
    f.cell.db.prepare('UPDATE stock SET id=?,version=? WHERE key=?').run(id, version, r.key)
    const before = row(f.cell, r.key)
    assert.throws(
      () => f.refresh(),
      (e) => e instanceof Problem && e.code === 'STOCK_COLLISION',
    )
    assert.deepEqual(row(f.cell, r.key), before)
  }
  f.unchanged()
})
test('a host row whose version and fully qualified key disagree fails even with a recomputed digest', (t) => {
  const f = setup(t),
    r = f.stock()
  r.version = '9.4.1'
  f.host.db
    .prepare('UPDATE stock SET version=?,record=?,digest=? WHERE key=?')
    .run(r.version, JSON.stringify(r), hash(r), r.key)
  assert.throws(() => f.refresh(), /校验/)
  assert.deepEqual(keys(f.cell), [])
  assert.equal(f.cell.present(r.model), false)
  f.unchanged()
})
test('private transfer authenticates the source project, checked revision, physical component and receiving job', (t) => {
  const f = setup(t),
    r = f.privatePart()
  for (const changes of [
    { owner: 'NOT_IN_THIS_ASSEMBLY' },
    { owner: '' },
    { project: id },
    { project: 'unrelated' },
    { rev: 0 },
    { rev: 99 },
    { rev: null },
    { level: 'verified' },
    { detail: 'unknown source' },
    { size: [1, 2, 3] },
  ]) {
    f.authorize(r, changes)
    assert.throws(
      () => f.refresh(),
      (e) => e instanceof Problem && ['STALE_TRANSFER', 'NOT_FOUND'].includes(e.code),
    )
    assert.equal(f.cell.present(r.model), false)
  }
  f.authorize(r)
  for (const order of [{ id }, undefined, { key: job }]) {
    assert.throws(
      () => f.refresh(Object.defineProperty({ ...f.ctx }, 'order', { value: order })),
      (e) => e instanceof Problem && e.code === 'STALE_TRANSFER',
    )
  }
  assert.deepEqual(keys(f.cell), [])
  f.unchanged()
})
test('a valid historical source revision remains usable after later source changes', (t) => {
  const f = setup(t),
    r = f.privatePart(),
    sender = f.host.read(source)
  f.authorize(r)
  f.host.commit(
    { ...sender.doc, model: null, bom: { ...sender.doc.bom, parts: [] } },
    sender.rev,
    'new independent revision',
  )
  const q = f.refresh()
  assert.equal(q.added, 1)
  assert.equal(required(q.reuse[0]).hash, r.model)
  assert.deepEqual(keys(f.cell), [r.key])
  f.unchanged()
})
test('a different private origin cannot be promoted with a copied-looking handoff', (t) => {
  const f = setup(t),
    r = f.stock(required(creator[0]), {
      origin: 'glb',
      license: 'private',
      revision: required(f.host.read(source).doc.model).hash,
    })
  f.authorize(r)
  assert.throws(
    () => f.refresh(),
    (e) => e instanceof Problem && e.code === 'STALE_TRANSFER',
  )
  assert.equal(f.cell.present(r.model), false)
  f.unchanged()
})
test('a receiver-local copy of a grant is never authoritative', (t) => {
  const f = setup(t),
    r = f.privatePart()
  f.cell.cache(handoff(id, r), f.authorize(r, {}, 'unrelated-order'))
  assert.deepEqual(f.refresh(), { added: 0, restored: 0, reuse: [] })
  assert.equal(f.cell.present(r.model), false)
  f.unchanged()
})
test('a transfer without matching stock-session extraction, preview, and addition cannot copy private assets', (t) => {
  const f = setup(t),
    r = f.privatePart()
  f.authorize(r, { session: 'wrong-session' })
  assert.throws(
    () => f.refresh(),
    (e) => e instanceof Problem && e.code === 'STALE_TRANSFER',
  )
  f.authorize(r)
  const rows = f.host.db.prepare('SELECT seq,result FROM stock_traces ORDER BY seq').all()
  const update = f.host.db.prepare('UPDATE stock_traces SET result=? WHERE seq=?')
  for (const { seq, result } of rows) {
    assert.ok(typeof result === 'string' && typeof seq === 'number')
    const p: unknown = JSON.parse(result)
    assert.ok(p && typeof p === 'object')
    for (const q of [
      { success: false },
      { key: 'foreign-item' },
      { model: hash('different part') },
      { job: 'another-session' },
    ]) {
      update.run(JSON.stringify({ ...p, ...q }), seq)
      assert.throws(
        () => f.refresh(),
        (e) => e instanceof Problem && e.code === 'STALE_TRANSFER',
      )
      assert.equal(f.cell.present(r.model), false)
    }
    update.run(result, seq)
  }
  f.host.db.prepare("DELETE FROM stock_traces WHERE action='model_preview'").run()
  assert.throws(
    () => f.refresh(),
    (e) => e instanceof Problem && e.code === 'STALE_TRANSFER',
  )
  assert.deepEqual(keys(f.cell), [])
  f.unchanged()
})
test('the transfer does not silently treat unknown licence labels as public reuse', (t) => {
  const f = setup(t),
    r = f.stock(required(creator[0]), { license: 'unknown' })
  assert.throws(
    () => f.refresh(),
    (e) => e instanceof Problem && e.code === 'LICENSE',
  )
  assert.equal(f.cell.present(r.model), false)
  f.unchanged()
})
test('an expired grant cannot leave pending public records or new private geometry in a failed transaction', (t) => {
  const f = setup(t),
    r = f.privatePart(),
    q = f.stock()
  f.authorize(r)
  f.cell.put(f.host.get(required(q.original)))
  let guard = 0
  assert.throws(
    () =>
      f.refresh({
        ...f.ctx,
        valid() {
          if (++guard === 4) f.authorize(r, { job: 'a-different-order' })
        },
      }),
    (e) => e instanceof Problem && e.code === 'STALE_TRANSFER',
  )
  assert.deepEqual(keys(f.cell), [])
  assert.equal(f.cell.present(r.model), false)
  assert.equal(f.cell.present(q.model), false)
  assert.deepEqual(f.cell.get(required(q.original)), f.host.get(required(q.original)))
  f.unchanged()
})
