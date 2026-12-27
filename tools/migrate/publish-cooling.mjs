// Publish the measured coolerSurvey field, retaining all user-visible metadata.
// Stage results with resurvey-coolers first. Every observed input is tied to
// a specific installed file and revision, including pressure and fan trials.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { createHash } from 'node:crypto'
import { readFileSync as read } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import assert from 'node:assert/strict'
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { root: { type: 'string' }, write: { type: 'boolean' } },
})
assert.ok(values.root, '--root <survey> [--write] [<cooler id> ...]')
const root = resolve(values.root)
const json = (f) => JSON.parse(read(f, 'utf8'))
const hash = (d) => createHash('sha256').update(d).digest('hex')
const batch = json(join(root, 'report.json')),
  db = new ModelStore()
try {
  const ids = positionals.length ? positionals : batch.items.map((x) => x.id)
  const edits = []
  assert.ok(ids.length)
  for (const id of new Set(ids)) {
    assert.match(id, /^[a-z0-9-]+$/)
    const dir = join(root, id),
      rec = json(join(dir, 'checks.json'))
    assert.deepEqual(
      rec,
      batch.items.find((x) => x.id === id),
    )
    assert.deepEqual(rec.removed, [])
    assert.ok(rec.pairs.length && rec.poses > 0)
    const m = db.files(id),
      e = m.entries
    assert.equal(m.category, 'cooler')
    const file = (k) => join(db.location(m), e[k])
    const current = read(file('catalog'))
    if (hash(current) === rec.sha256) {
      console.log(id, 'already installed', m.version)
      continue
    }
    assert.equal(m.version, rec.version)
    assert.equal(hash(current), rec.inputSha)
    assert.equal(hash(read(file('geometry'))), rec.modelSha256)
    for (const input of rec.files) {
      const active = db.files(input.id)
      assert.equal(input.version, active.version, input.id)
      assert.equal(active.category, input.category)
      assert.ok(active.files.some((r) => r.path === input.file && r.bytes === input.bytes))
      assert.equal(hash(read(join(db.location(active), input.file))), input.sha256)
    }
    const candidate = read(join(dir, 'product.json'))
    assert.equal(hash(candidate), rec.sha256)
    const survey = json(join(dir, 'coolerSurvey.json'))
    assert.deepEqual(JSON.parse(candidate), { ...JSON.parse(current), coolerSurvey: survey })
    edits.push({ id, m, e, candidate, rec })
    console.log(id, rec.pairs.length, 'groups', rec.poses, 'poses', rec.mountCount, 'mounts')
  }
  if (values.write)
    for (const { id, m, e, candidate, rec } of edits) {
      await revise(
        db,
        id,
        async (draft) => {
          const meta = await draft.read(e.sources)
          ;(meta.inspections ??= []).push({
            base: m.version,
            from: rec.inputSha,
            to: rec.sha256,
            entry: e.catalog,
            note: rec.note,
            model: rec.modelSha256,
            mounts: rec.mountCount,
            poses: rec.poses,
          })
          await draft.put(e.catalog, candidate)
          await draft.json(e.sources, meta)
        },
        m.version,
      )
      const next = db.files(id)
      assert.equal(next.scope, m.scope)
      assert.equal(hash(read(join(db.location(next), e.catalog))), rec.sha256)
      console.log('installed', id, next.version, m.scope)
    }
} finally {
  db.close()
}
