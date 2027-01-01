import { z } from 'zod'
import { toolingUDIMMTable } from '../engine/production/dram/mechanical.ts'
import { required } from './assertions.ts'
import { stockRunner, failureCode } from './stock-fixtures.ts'
// Read an archived pair of mechanical drawings and their 14 signed
// observations. Every tool write, candidate and deliberate failure runs
// in a disposable directory. No executable project or worker code is read.
// From work/bench: node tests/dram-mechanical-replay.ts royal-gold 103
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import { Library } from '../engine/library.ts'
import { temporary } from './support.ts'
import { toolsFor } from '../engine/stock/tools.ts'
import { hash, need, requireValue, safeId } from '../engine/util.ts'
import { registeredReading } from '../engine/crew/evidence/reading-proof.ts'
import { checkedUDIMMTable, fixtureUDIMM, measureUDIMM } from '../engine/production/dram/mechanical.ts'

const project = safeId(process.argv[2]),
  rev = Number(process.argv[3])
need(Number.isSafeInteger(rev) && rev > 0, 'pass <project> <revision>')
const base = resolve(dirname(fileURLToPath(import.meta.url)), '../../../storage/workshop')
const db = new DatabaseSync(join(base, 'workshop.sqlite'), { readOnly: true })
const temp = temporary('udimm-replay')
const lib = new Library(temp.dir)
const id = 'd5-udimm'
const cache = (key: string): unknown =>
  JSON.parse(
    z.string().parse(db.prepare('SELECT payload FROM cached WHERE key=?').get(key)?.payload ?? 'null'),
  )
const copy = (h: string) => {
  need(/^[a-f0-9]{64}$/.test(h), 'Invalid object')
  const p = join(base, 'objects', h.slice(0, 2), h)
  need(fs.realpathSync(p) === p && lib.put(fs.readFileSync(p)) === h, 'Mechanical source digest mismatch')
}
try {
  db.exec('BEGIN')
  const row = z
    .object({ at: z.string(), note: z.string(), content: z.string(), digest: z.string(), parent: z.string() })
    .parse(db.prepare('SELECT * FROM revisions WHERE id=? AND rev=?').get(project, rev))
  assert.ok(row?.content != null)
  lib.db
    .prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)')
    .run(project, rev, row.at, row.note, row.content, row.digest, row.parent)
  const doc = lib.read(project, rev).doc
  need(doc.id === project && row.digest === hash(doc), 'Revision digest mismatch')
  const blobs = new Set<string>(),
    records: string[] = []
  for (const f of doc.facts) {
    if (f.status !== 'accepted' || !f.field.startsWith('板边机械基准 · ')) continue
    const { p, seal } = registeredReading({ db, cache }, doc, f)
    const key = 'crew/readings/1/' + project + '/' + seal
    const receipt = requireValue(cache(key), 'Needs an archived local reading receipt')
    lib.cache(key, receipt)
    records.push(key)
    blobs.add(p.file)
    blobs.add(p.raster)
  }
  for (const b of blobs) copy(b)
  db.exec('COMMIT')
  const tools = toolsFor(lib, { session: 'mechanics-drawing', project, allowRemote: false, allowWrite: true })
  const { run } = stockRunner(tools)
  const reply = await tools.invoke('model_udimm_table', {})
  assert.equal(reply.ok, true)
  const table = toolingUDIMMTable(lib, doc)
  assert.deepEqual(reply.data, table)
  const mechanics = table.digest
  assert.deepEqual(
    table.sources.map((s) => [s.page, s.rows.length]),
    [
      [61, 6],
      [10, 8],
    ],
  )
  assert.deepEqual(checkedUDIMMTable(table), {
    width: 133.35,
    thickness: 1.27,
    pitch: 0.85,
    cross: 5.95,
    key: { width: 1.5, depth: 3.85, left: 1.85, right: 4.1 },
  })
  console.log({ project, rev, sourcePages: table.sources.map((s) => s.page), readings: 14, mechanics })
  const { digest: _digest, ...forged } = structuredClone(table)
  required(forged.sources[0]?.rows[0]).box = [10, 10, 12, 24]
  assert.throws(() => checkedUDIMMTable({ ...forged, digest: hash(forged) }), /标注框/)
  const stale = await tools.invoke('model_standard_generate', {
    id,
    version: '1.1.0',
    mechanics: '0'.repeat(64),
  })
  assert.equal(failureCode(stale), 'STALE')
  const wrong = await tools.invoke('model_standard_generate', { id, version: '1.0.0', mechanics })
  assert.equal(wrong.ok, false)
  for (const version of ['1.0.0', '1.1.0']) {
    const q = { id, version, ...(version === '1.1.0' ? { mechanics } : {}) }
    const generated = await run('model_standard_generate', q)
    assert.equal(generated.existing, false)
    const { ticket, key, sha256 } = generated
    const standalone = await run('model_udimm_check', { key: ticket, face: 'reverse', mechanics })
    assert.equal(standalone.datum.measured, false)
    assert.deepEqual(standalone.banks, [69, 75])
    assert.equal(standalone.independent, generated.validation)
    const page = await run('model_preview', { key: ticket, view: 'sheet' })
    assert.equal(page.sha256, sha256)
    const canonical = await run('model_standard_check', { key: ticket, id })
    assert.equal(canonical.validation, standalone.independent)
    const working = await run('model_add', {
      ticket,
      expected: page.sha256,
      review: '仅在临时库作机械核验。双面 288 端子、独立夹具、图纸读数与反向投影复核，未验证整条成品。',
    })
    assert.equal(working.key, key)
    const check = await run('model_udimm_check', { key, face: 'reverse', mechanics })
    assert.deepEqual(check, standalone)
    const params = {
      mode: 'exposed',
      face: 'reverse',
      height: 4.7,
      offsetZ: 0.27,
      envelope: [134, 44],
      stockAt: [67, 44],
      mechanics: table,
      version,
    }
    const blank = await fixtureUDIMM(lib.get(sha256), params)
    const proof = await measureUDIMM(blank, params)
    assert.deepEqual(proof.banks, [69, 75])
    assert.equal(proof.key.x, 65.575)
    assert.equal(proof.key.measured, true)
    assert.equal(proof.mechanics, mechanics)
    assert.equal(proof.contacts, 288)
    assert.ok(proof.pcb != null)
    assert.equal(proof.pcb.width, 133.35)
    assert.equal(proof.cross, 5.95)
    console.log({
      key,
      sha256,
      validation: check.independent,
      preview: page.preview,
      contacts: proof.contacts,
      face: proof.orientation,
      pitch: proof.pitch,
      cross: proof.cross,
      keyX: proof.key.x,
      keyWidth: proof.key.width,
      keyDepth: proof.key.depth,
      fixtureScope: proof.scope,
    })
  }
  // The caller cannot recover a revoked reading by holding the prior table
  // digest or by supplying a pre-existing, independently verified part.
  assert.ok(records[0] != null)
  lib.cache(records[0], { proof: 'invalidated-in-test' })
  const invalid = await tools.invoke('model_udimm_table', {})
  assert.equal(invalid.ok, false)
  assert.match(invalid.data.error, /本机归档/)
  assert.equal((await tools.invoke('model_standard_generate', { id, version: '1.1.0', mechanics })).ok, false)
  assert.equal(
    (
      await tools.invoke('model_udimm_check', {
        key: 'local.standard-' + id + '@1.1.0',
        face: 'reverse',
        mechanics,
      })
    ).ok,
    false,
  )
  assert.deepEqual({ ...lib.head(project) }, { rev, digest: row.digest })
  console.log(
    'Stale digest, displaced read window, stale agent receipt and legacy version override all rejected. Temporary library discarded.',
  )
} finally {
  db.close()
  lib.close()
  temp.dispose()
}
