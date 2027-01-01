import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Library } from '../engine/library.ts'
import { beginStream, endStream, liveFrame, liveSnapshot, showDraft } from '../engine/live.ts'
import { enroll, entryStatus, requireEntry } from '../engine/production/entry.ts'
import { mergeBranch } from '../engine/production/branch.ts'
import { edit, newProject } from '../engine/project.ts'
import { temporary, demo } from './support.ts'

test('every new real order requires its own evidence before either draft or assembly, including in a new workshop', async () => {
  const a = temporary(),
    b = temporary(),
    src = new Library(a.dir),
    dst = new Library(b.dir),
    id = 'photo-a'
  try {
    newProject(src, { id, category: 'gpu', identity: { name: 'Trial board' } })
    mergeBranch(src, dst, [id])
    for (const db of [src, dst]) {
      const state = liveSnapshot(db, id)
      assert.equal(state.phase, 'review')
      assert.ok(state.gate != null)
      assert.deepEqual(
        state.gate.steps.filter((q) => q.count).map((q) => q.id),
        ['identity', 'sources', 'board', 'facts', 'align'],
      )
      assert.equal(state.model, null)
      assert.throws(() => beginStream(db, id, 'draft'), { code: 'EVIDENCE_REQUIRED' })
      await assert.rejects(() => showDraft(db, id, Buffer.from('no')), { code: 'EVIDENCE_REQUIRED' })
      for (const op of ['model', 'bom', 'bomCsv'])
        await assert.rejects(() => edit(db, id, op, { rev: 1 }), { code: 'EVIDENCE_REQUIRED' })
      assert.equal(required(db.head(id)).rev, 1)
    }
    await edit(dst, id, 'identity', {
      rev: 1,
      identity: { ...dst.read(id).doc.identity, name: 'separate change' },
    })
    assert.throws(() => mergeBranch(src, dst, [id]), { code: 'STALE' })
    assert.equal(required(dst.head(id)).rev, 2)
  } finally {
    src.close()
    dst.close()
    a.dispose()
    b.dispose()
  }
})
test('changing the accepted evidence invalidates the visible frame and prevents stale replays', async () => {
  const ctx = await demo(),
    { lib, id, doc } = ctx
  try {
    assert.equal(entryStatus(lib, id), null)
    enroll(lib, id)
    const gate = requireEntry(lib, id)
    assert.ok(gate != null)
    assert.equal(gate.alignmentWarning, null)
    assert.ok(doc.model != null)
    const bytes = lib.get(doc.model.hash)
    const state = beginStream(lib, id, 'first')
    await liveFrame(lib, id, state.job, bytes, { parts: doc.bom.parts })
    assert.equal(required(liveSnapshot(lib, id).model).hash, doc.model.hash)
    const q = lib.read(id).doc
    q.identity.scopeNote += ' • coordinate review'
    lib.commit(q, required(lib.head(id)).rev, 'independent update')
    assert.notEqual(required(requireEntry(lib, id)).proof, gate.proof)
    assert.equal(liveSnapshot(lib, id).model, null)
    await assert.rejects(() => liveFrame(lib, id, state.job, bytes), { code: 'EVIDENCE_CHANGED' })
    endStream(lib, id, state.job, true)
    assert.equal((await showDraft(lib, id, bytes, 'updated')).seq, 1)
    assert.equal(liveSnapshot(lib, id).steps.length, 1)
    const images = q.sources.filter((s) => s.format === 'image' && q.align[s.id]).map((s) => s.id)
    const src = required(images.find((k) => required(q.align[k]).side === 'back'))
    const before = requireEntry(lib, id)
    const pending = beginStream(lib, id, 'both faces')
    await ctx.edit('dropAlign', { source: src })
    const single = liveSnapshot(lib, id)
    assert.equal(single.workflow, undefined)
    assert.equal(single.phase, 'queued')
    assert.ok(single.gate != null)
    assert.equal(single.gate.blocked, false)
    assert.ok(single.gate.alignmentWarning != null)
    assert.equal(single.gate.alignmentWarning.code, 'missing')
    assert.equal(single.gate.alignmentWarning.target, 'back')
    assert.match(single.label, /缺少背面/)
    assert.ok(before != null)
    assert.notEqual(required(requireEntry(lib, id)).proof, before.proof)
    assert.equal(single.model, null)
    assert.equal(single.saved, null)
    assert.deepEqual(single.steps, [])
    assert.throws(() => liveSnapshot(lib, id, 1), { code: 'STALE' })
    await assert.rejects(() => liveFrame(lib, id, pending.job, bytes), { code: 'EVIDENCE_CHANGED' })
    endStream(lib, id, pending.job, true)

    // A board drawing is still present. It cannot stand in for a calibrated photo.
    for (const source of images) if (source !== src) await ctx.edit('dropAlign', { source })
    const none = liveSnapshot(lib, id)
    assert.equal(none.phase, 'review')
    assert.equal(none.model, null)
    assert.ok(none.gate != null)
    assert.ok(none.gate.blocked && none.gate.issues.some((v) => v.stage === 'align' && v.code === 'missing'))
    assert.throws(() => requireEntry(lib, id), { code: 'EVIDENCE_REQUIRED' })
    assert.throws(() => beginStream(lib, id, 'unregistered'), { code: 'EVIDENCE_REQUIRED' })
    await assert.rejects(() => showDraft(lib, id, bytes), { code: 'EVIDENCE_REQUIRED' })

    await ctx.edit('align', { source: src, side: 'back', points: required(q.align[src]).points })
    const reverse = liveSnapshot(lib, id)
    assert.equal(reverse.phase, 'queued')
    assert.ok(reverse.gate != null)
    assert.equal(required(reverse.gate.alignmentWarning).target, 'front')
    assert.match(reverse.label, /缺少正面/)
    assert.equal(reverse.model, null)
    assert.equal((await showDraft(lib, id, bytes, 'back only')).seq, 1)
  } finally {
    ctx.dispose()
  }
})
