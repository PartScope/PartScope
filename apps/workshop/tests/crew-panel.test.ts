import { z } from 'zod'
import { legacyTasks, sampleJob, sampleOrder } from './crew-fixtures.ts'
import type { CrewFix } from '../engine/crew/types.ts'
import { surveyIndex, surveyWitness } from '../engine/crew/view-types.ts'
import { required } from './assertions.ts'
import type { Project, BoardMap } from '../engine/project-types.ts'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  writeFileSync,
  readFileSync,
  existsSync,
  mkdirSync,
  copyFileSync,
  linkSync,
  unlinkSync,
} from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { dirname, join, resolve } from 'node:path'
import { temporary } from './support.ts'
import { Library, objects } from '../engine/library.ts'
import { root, hash } from '../engine/util.ts'
import { project } from '../lib/spatial.ts'
import { firstGates } from '../engine/crew/witness.ts'
import { fromBOM } from '../engine/live.ts'
import { packPanel } from '../engine/crew/panel/export.ts'
import { packetAt, scrub } from '../engine/crew/panel/envelope.ts'
import { checkStructure, measurePanel } from '../engine/crew/panel/gauges.ts'
import { verifyPanelReceipt, panelDistributionIssues } from '../engine/crew/panel/receipt.ts'
import { inspectPanel, importPanel, preflightPanel } from '../engine/crew/panel/transfer.ts'

const id = 'tachyon-ice'
const archive = resolve(root, '../tachyon-ice/library')
const available = existsSync(join(archive, 'workshop.sqlite'))
const opt = { skip: available ? false : 'No locally archived r130 / r134 workshop specimen' }
const save = (path: string, value: unknown) =>
  writeFileSync(path, Buffer.isBuffer(value) ? value : JSON.stringify(value))

// Integration tests replay two existing historical assets, without loading
// the isolated cell database, generating any product or writing the archive.
function prepare(t: TestContext, revision: number) {
  const tmp = temporary('panel-check'),
    site = join(tmp.dir, id)
  const ro: Library = Object.create(Library.prototype)
  Object.assign(ro, {
    base: archive,
    db: new DatabaseSync(join(archive, 'workshop.sqlite'), { readOnly: true }),
    cachedBoards: new Map<string, BoardMap>(),
  })
  const lib = new Library(join(tmp.dir, 'test-host'))
  t.after(() => {
    lib.close()
    ro.close()
    tmp.dispose()
  })
  const base = ro.read(id, revision),
    { doc: v } = ro.read(id, 134)
  // The independent thread opens this disposable host read-only.
  for (const key of new Set([...objects(base.doc), ...objects(v)])) {
    mkdirSync(dirname(lib.path(key)), { recursive: true })
    copyFileSync(ro.path(key), lib.path(key))
  }
  assert.ok(v.stock && v.model && v.profile && base.doc.model)
  const history = required(ro.db.prepare('SELECT * FROM revisions WHERE id=? AND rev=?').get(id, revision))
  lib.db
    .prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)')
    .run(...['id', 'rev', 'at', 'note', 'content', 'digest', 'parent'].map((key) => required(history[key])))
  for (const item of ro.db.prepare('SELECT * FROM stock').all()) {
    lib.db
      .prepare('INSERT INTO stock VALUES(?,?,?,?,?,?)')
      .run(...['key', 'id', 'version', 'record', 'digest', 'at'].map((key) => required(item[key])))
  }
  lib.cache('production/gate/1/' + id, { id, prior: null })
  const gate = firstGates(lib, id)
  assert(gate.ok, gate.issues.join(' '))
  const proof = required(gate.metrics.proof)
  lib.cache('crew/verification/1/' + id, { outcome: 'continue', proof })
  const { doc } = base
  const dirs = join(site, 'bench', 'ice', 'art')
  mkdirSync(dirs, { recursive: true })
  save(join(site, 'cell.json'), { id, gate: proof, source: base.digest })
  save(join(site, 'cell-input.json'), { id, rev: base.rev, identity: doc.identity, planes: doc.align, proof })
  const sources = ['front', 'back'].map((side) => doc.sources.find((s) => s.view === side && doc.align[s.id]))
  const rows: {
    id: string
    label: string
    side: string
    source: string
    px: number[]
    mm?: number[]
    note: string
  }[] = []
  for (const s of sources) {
    assert.ok(s)
    const a = required(doc.align[s.id])
    for (const p of required(a.points).slice(0, 5))
      rows.push({
        id: 'test-' + rows.length,
        label: 'point',
        side: s.view,
        source: s.id,
        px: p.px,
        note: 'Test of alignment bookkeeping',
      })
  }
  assert(rows.length === 10)
  const survey = { proof, parts: rows.slice(0, 8), zones: rows.slice(8), missing: [] }
  save(join(site, 'survey.json'), survey)
  for (const row of rows)
    row.mm = project(required(doc.align[row.source]).H, row.px).map((v) => +v.toFixed(4))
  lib.cache('crew/' + id + '/survey', { gate: proof, digest: lib.putJSON(survey) })
  const supply = {
    proof,
    bindings: v.stock.locks.map((r) => ({ key: r.key, hash: r.model, role: 'exercise locked part' })),
    custom: [],
  }
  save(join(site, 'supply.json'), supply)
  lib.cache('crew/' + id + '/supplies', { gate: proof, digest: lib.putJSON(supply) })
  save(join(dirs, 'bom.json'), v.bom)
  save(join(dirs, 'placements.json'), ro.data(v.stock.placements))
  save(join(dirs, 'model.glb'), ro.get(v.model.hash))
  writeFileSync(join(dirs, 'zone-note.txt'), v.zoneNote)
  const station = join(site, 'station', 'src', 'boards')
  mkdirSync(station, { recursive: true })
  save(join(station, id + '.board.json'), ro.data(v.profile.blob))
  const frame = {
    id,
    rev: base.rev,
    phase: 'ready',
    job: 'test',
    base: required(doc.model).hash,
    seq: 1,
    proof,
    model: { hash: v.model.hash, components: fromBOM(v.bom.parts) },
  }
  lib.cache('render/live/2/' + id, frame)
  const preview = join(lib.base, 'previews', id)
  mkdirSync(preview, { recursive: true })
  save(join(preview, v.model.hash + '.glb'), ro.get(v.model.hash))
  const sealed = packPanel(site)
  const ctx = sampleJob(lib, id, 'model')
  return { ctx, site, base, lib, sealed, v, dirs, frame }
}

test('static data reader rejects non-finite numbers, unsafe links and active content', () => {
  const invalid: unknown[] = [
    Infinity,
    JSON.parse('{"constructor":1}'),
    '<script>alert(1)</script>',
    'javascript:malicious',
    'https://localhost/a',
    'https://www.example.org/a?token=xyz',
  ]
  for (const s of invalid) assert.throws(() => scrub(s, { publicText: true }))
  assert.doesNotThrow(() => scrub({ component: 'Socket', x: 3.7, title: '3.0 < 4.2' }))
})

test(
  'all-or-nothing panel import replays the prior ICE revision and its current interaction contract',
  opt,
  async (t) => {
    const { ctx, lib, site, base, v } = prepare(t, 130)
    const receipt = await importPanel(ctx, site)
    assert(receipt.ok, receipt.issues.join(' '))
    const state = lib.read(id)
    assert.equal(state.rev, base.rev + 1)
    assert.ok(state.doc.model?.panel != null)
    const stamp = state.doc.model.panel.provenance
    assert.ok(stamp != null)
    assert.equal(stamp.hostSurvey, required(surveyIndex(lib, id)).digest)
    assert.equal(
      stamp.hostSupply,
      z.object({ digest: z.string() }).parse(lib.cache('crew/' + id + '/supplies')).digest,
    )
    assert.equal(stamp.witness, hash(lib.cache('crew/verification/1/' + id)))
    assert.equal(state.doc.model.hash, required(v.model).hash)
    assert.ok(state.doc.profile != null)
    assert.equal(state.doc.profile.blob, required(v.profile).blob)
    assert.ok(state.doc.stock != null)
    assert.equal(state.doc.stock.digest, required(v.stock).digest)
    assert.ok(state.doc.model.stock != null)
    assert.equal(state.doc.model.stock.instances, 403)
    assert.deepEqual(state.doc.sources, base.doc.sources)
    assert.deepEqual(state.doc.facts, base.doc.facts)
    assert.deepEqual(state.doc.comparisons, base.doc.comparisons)
    assert.equal(state.doc.approval, null)
    const metrics = z
      .object({
        windows: z.number(),
        dimm: z.array(z.object({ contacts: z.number() })),
        paths: z.number(),
        modes: z.number(),
      })
      .parse(receipt.metrics)
    assert.equal(metrics.windows, 92)
    assert.equal(metrics.dimm.length, 2)
    assert(metrics.dimm.every((m) => m.contacts === 288))
    assert.equal(metrics.paths, 42)
    assert.equal(metrics.modes, 96)
    assert.deepEqual(panelDistributionIssues(lib, state.doc), [])
    assert((await verifyPanelReceipt(lib, state.doc)).ok)
    const changes: ((s: Project) => void)[] = [
      (s: Project) => (required(s.bom.parts[0]).z += 0.1),
      (s) => (required(s.profile).blob = 'a'.repeat(64)),
      (s) => (required(required(s.stock).locks[0]).model = 'b'.repeat(64)),
      (s) => s.sources.pop(),
      (s) => (required(required(s.model).panel).provenance.witness = 'c'.repeat(64)),
      (s) => s.facts.pop(),
      (s) => (s.align = {}),
      (s) => required(required(required(s.model).panel).measured.dimm[0]).contacts--,
    ]
    for (const change of changes) {
      const doc = structuredClone(state.doc)
      change(doc)
      assert(panelDistributionIssues(lib, doc).length)
    }
    assert(!(await importPanel(ctx, site)).ok)
    assert.equal(lib.read(id).rev, state.rev)
  },
)

test('existing r134 can be replayed read-only but cannot be re-checked in unchanged', opt, async (t) => {
  const { ctx, lib, site, base } = prepare(t, 134)
  const out = await inspectPanel(ctx, site)
  assert(out.ok, out.issues.join(' '))
  assert.equal(out.metrics.readOnly, true)
  assert.equal(out.metrics.changed, false)
  assert.equal(out.metrics.eligible, false)
  const proposed = await preflightPanel(ctx, site)
  assert.equal(proposed.ok, false)
  assert.ok(proposed.issues[0] != null)
  assert.match(proposed.issues[0], /实质变化/)
  assert.equal(lib.read(id).digest, base.digest)
  const status = await importPanel(ctx, site)
  assert(!status.ok && required(status.issues[0]).includes('实质变化'))
  assert.equal(lib.read(id).digest, base.digest)
})
test(
  'tampered packet, hard links, invalid worker scope or stale preview never modify the host',
  opt,
  async (t) => {
    const { ctx, site, base, lib, frame, sealed } = prepare(t, 130)
    const panel = join(site, 'panel'),
      path = join(panel, 'manifest.json')
    const deny = async (predicate: RegExp, alternate = ctx) => {
      const out = await importPanel(alternate, site)
      assert(!out.ok && predicate.test(required(out.issues[0])), out.issues[0])
      assert.equal(lib.read(id).digest, base.digest)
    }
    await deny(/建模工序/, { ...ctx, role: 'visual' })
    const invalid = { ...sealed, approval: { ok: true } }
    save(path, invalid)
    await deny(/approval|Unrecognized/)
    save(path, sealed)
    const bom = join(panel, 'bom.json'),
      link = join(panel, 'alias.json')
    linkSync(bom, link)
    assert.throws(() => packetAt(site, id), /独立文件/)
    unlinkSync(link)
    const raw = readFileSync(bom)
    save(bom, Buffer.concat([raw, Buffer.from('\n')]))
    await deny(/清单不符/)
    save(bom, raw)
    lib.cache('render/live/2/' + id, { ...frame, phase: 'interrupted' })
    await deny(/最终精度/)
    lib.cache('render/live/2/' + id, frame)
    lib.cache('crew/verification/1/' + id, { outcome: 'repair', proof: frame.proof })
    await deny(/独立复核/)
    lib.cache('crew/verification/1/' + id, { outcome: 'continue', proof: frame.proof })
    const q = required(surveyIndex(lib, id))
    const copy = z
      .looseObject({ parts: z.array(z.looseObject({ mm: z.array(z.number()) })) })
      .parse(lib.data(q.digest))
    const mm = required(copy.parts[0]).mm
    mm[0] = required(mm[0]) + 1
    lib.cache('crew/' + id + '/survey', { ...q, digest: lib.putJSON(copy) })
    await deny(/配准位置变化/)
  },
)

test(
  'the central validator replays actual board openings, stock placement and interaction anchors',
  opt,
  async (t) => {
    const { ctx, site, base, lib, dirs, v } = prepare(t, 130)
    const { bytes } = packetAt(site, id)
    const moved = structuredClone(v)
    required(moved.bom.zones[0]).x += 0.9
    assert.throws(() => checkStructure(moved, bytes), /安装孔/)
    // A displacement in the imported GLB must be detected by the *physical*
    // gauge even when the worker says the mounting bore is still clear.
    const changed = Buffer.from(bytes)
    const end = 20 + bytes.readUInt32LE(12)
    const original = bytes.subarray(20, end).toString()
    const shifted = original.replace('0.0018044999999999904', '0.0048044999999999904')
    assert.notEqual(shifted, original)
    assert.equal(Buffer.byteLength(shifted), end - 20)
    changed.write(shifted, 20)
    assert.throws(() => measurePanel(v, changed), /遮挡|装配|干涉/)
    const file = join(dirs, 'placements.json')
    const list = z.array(z.looseObject({ x: z.number() })).parse(JSON.parse(readFileSync(file, 'utf8')))
    assert.ok(list[0])
    const x = list[0].x
    list[0].x += 14
    save(file, list)
    packPanel(site)
    const stale = await importPanel(ctx, site)
    assert.ok(stale.issues[0] != null)
    assert(!stale.ok)
    assert.match(stale.issues[0], /姿态|装配|几何|超出/)
    assert.equal(base.rev, required(lib.head(id)).rev)
    list[0].x = x
    save(file, list)
    const profile = join(site, 'station', 'src', 'boards', id + '.board.json')
    const ux = z
      .looseObject({
        parts: z.array(z.looseObject({ id: z.string(), anchor: z.array(z.number()).nullish() })),
      })
      .parse(JSON.parse(readFileSync(profile, 'utf8')))
    const hit = ux.parts.find((p) => p.anchor && v.bom.parts.some((q) => q.physical && p.id === q.id))
    assert(hit?.anchor)
    hit.anchor[0] = required(hit.anchor[0]) + 9
    save(profile, ux)
    packPanel(site)
    const wrong = await importPanel(ctx, site)
    assert(!wrong.ok && /锚点|交互检查/.test(required(wrong.issues[0])), wrong.issues[0])
    assert.equal(base.rev, required(lib.head(id)).rev)
  },
)

test(
  'a later concurrent revision wins while a completed replay waits for the shared write queue',
  opt,
  async (t) => {
    const { ctx, site, lib, base } = prepare(t, 130)
    ctx.serialize = async (callback) => {
      const other = lib.read(id)
      other.doc.identity.scopeNote += ' Subsequent measurement.'
      lib.commit(other.doc, other.rev, 'separate edit')
      return callback()
    }
    const out = await importPanel(ctx, site)
    assert(!out.ok && /发生变化/.test(required(out.issues[0])), out.issues[0])
    const current = lib.read(id)
    assert.equal(current.rev, base.rev + 1)
    assert.ok(current.doc.model != null)
    assert.equal(current.doc.model.hash, required(base.doc.model).hash)
    assert.match(current.doc.identity.scopeNote, /Subsequent measurement\.$/)
  },
)
test(
  'a newer witness with identical outcome and evidence cannot be smuggled into a completed replay',
  opt,
  async (t) => {
    const { ctx, lib, site, base } = prepare(t, 130)
    const key = 'crew/verification/1/' + id
    ctx.serialize = async (f) => {
      lib.cache(key, { ...required(surveyWitness(lib, id)), at: 'revision two' })
      return f()
    }
    const result = await importPanel(ctx, site)
    assert.equal(result.ok, false)
    assert.ok(result.issues[0] != null)
    assert.match(result.issues[0], /独立复核版本变化/)
    assert.equal(lib.read(id).digest, base.digest)
  },
)

test(
  'revalidation of an unchanged model is confined to the two-sided note correction and new valid interaction binding',
  opt,
  async (t) => {
    const { lib, site, ctx } = prepare(t, 130)
    const { setProfile } = await import('../engine/profile.ts')
    const { panelNoteReplay } = await import('../engine/crew/coordinate.ts')
    const { evidenceKey } = await import('../engine/crew/geometry/evidence.ts')
    const admitted = await importPanel(ctx, site)
    assert(admitted.ok, admitted.issues.join(' '))
    const old = lib.read(id),
      front = old.doc.sources.find((v) => old.doc.align[v.id]?.side === 'front' && v.view === 'front')
    const back = old.doc.sources.find((v) => old.doc.align[v.id]?.side === 'back')
    const doc = structuredClone(old.doc)
    doc.identity.dimensionNote += ' 澄清正面原点和背面镜像关系，不改动实际点位。'
    assert.ok(back != null)
    assert.ok(front != null)
    const state = lib.commit(doc, old.rev, '校正坐标原点及参照范围说明 · ' + front.id + ' / ' + back.id)
    const draft = structuredClone(doc)
    assert.ok(draft.model != null)
    draft.model.proof = evidenceKey(draft)
    lib.cache('crew/verification/1/' + id, {
      outcome: 'continue',
      proof: draft.model.proof,
      sources: [front.id, back.id],
    })
    assert.equal(panelNoteReplay(lib, state, draft), false)
    assert.ok(doc.profile != null)
    setProfile(lib, draft, lib.get(doc.profile.blob))
    assert.equal(panelNoteReplay(lib, state, draft), true)
    const changes: ((q: Project) => void)[] = [
      (q) => (required(q.model).hash = '0'.repeat(64)),
      (q) => required(q.stock).count++,
      (q) => (q.zoneNote += '1'),
      (q) => (required(q.profile).blob = '1'.repeat(64)),
      (q) => required(q.bom.parts[0]).x++,
    ]
    for (const change of changes) {
      const edit = structuredClone(draft)
      change(edit)
      assert.equal(panelNoteReplay(lib, state, edit), false)
    }
    const stale = structuredClone(state)
    stale.doc.identity.width += 1
    assert.equal(panelNoteReplay(lib, stale, draft), false)
    assert.ok(old.doc.model != null)
    lib.cache('crew/verification/1/' + id, { outcome: 'continue', proof: old.doc.model.proof })
    assert.equal(panelNoteReplay(lib, state, draft), false)
    assert.equal(lib.read(id).digest, state.digest)
  },
)

test(
  'unchanged evidence stops an evidence-only loop and reuses the same verified prerequisites for unrelated geometry',
  opt,
  async (t) => {
    const { preserveChain, checkNewEvidence } = await import('../engine/crew/unchanged.ts')
    const { Orders } = await import('../engine/crew/store.ts')
    const { reject, compact, currentDefects } = await import('../engine/crew/review/state.ts')
    const { lib, base } = prepare(t, 134)
    new Orders(lib)
    const ticket = compact(
      reject(lib, base.doc, {
        role: 'teardown',
        part: 'IO_SHIELD',
        issue: '同板型挡板正背与装机就位图缺失，需补证',
        stage: 'inspection',
      }),
    )
    // Restore a persisted pre-four-step order with its original return batch.
    const create = (items: CrewFix[]) => {
      const o = sampleOrder(id, {
        key: 'test-order',
        plugin: 'workcell',
        rev: base.rev,
        workflow: 3,
        tasks: legacyTasks(),
      })
      for (const task of Object.values(o.tasks)) {
        task.state = 'done'
        task.attempts = 3
        task.metrics = { proof: 'trusted-' + task.role }
      }
      preserveChain(lib, o, 'inspection', items, 't1')
      for (const role of ['verify', 'stock', 'annotate', 'model', 'teardown'])
        required(o.tasks[role]).state = 'queued'
      for (const item of items) {
        required(o.tasks[item.role]).returnBatch = { at: 't1', by: 'inspection' }
        o.feedback.push({ ...item, at: 't1', by: 'inspection', rev: o.rev, note: item.issue })
      }
      return o
    }
    const ok = { ok: true, metrics: {}, issues: [] }
    const only = create([ticket])
    const end = checkNewEvidence(lib, only, 'teardown', ok)
    assert(!end.ok)
    assert.equal(required(end.metrics).code, 'NO_NEW_EVIDENCE')
    assert.equal(required(end.metrics).retryable, false)
    const o = create([ticket, { role: 'model', part: 'OTHER', issue: '有标定图可查的接地焊盘缺件' }])
    const withRemark = structuredClone(o)
    withRemark.feedback.push({ by: 'user', at: 't2', role: 'stock', note: '更换公共件' })
    assert(!checkNewEvidence(lib, withRemark, 'teardown', ok).metrics?.unchangedEvidence)
    assert.ok(withRemark.tasks.stock != null)
    assert.equal(withRemark.tasks.stock.state, 'queued')
    const replaced = structuredClone(o),
      witness = required(surveyWitness(lib, id))
    lib.cache('crew/verification/1/' + id, { ...witness, at: 'changed' })
    assert(!checkNewEvidence(lib, replaced, 'teardown', ok).metrics?.unchangedEvidence)
    lib.cache('crew/verification/1/' + id, witness)
    assert.equal(checkNewEvidence(lib, o, 'teardown', ok).metrics?.unchangedEvidence, true)
    for (const k of ['verify', 'stock', 'annotate']) {
      assert.ok(o.tasks[k] != null)
      assert.equal(o.tasks[k].state, 'done')
      assert.equal(o.tasks[k].attempts, 3)
      assert.equal(required(o.tasks[k]).metrics?.proof, 'trusted-' + k)
    }
    assert.ok(o.tasks.model != null)
    assert.equal(o.tasks.model.state, 'queued')
    assert.equal(o.budget?.heldEvidence?.[0]?.ticket, ticket.ticket)
    assert(required(currentDefects(lib, base.doc)[0]).blocked)
    const q = lib.read(id)
    q.doc.identity.scopeNote += ' Updated'
    lib.commit(q.doc, q.rev, 'new content')
    assert.equal(checkNewEvidence(lib, only, 'teardown', ok), ok)
  },
)
