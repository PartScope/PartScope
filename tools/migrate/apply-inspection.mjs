// Materialize a reviewed inspection candidate in a new, reversible package
// revision. The installed source and all referenced files stay immutable.
// Default = validate only. Pass --write after the physical inspection.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { isDeepStrictEqual } from 'node:util'
import validator from 'gltf-validator'
import {
  buildFitAsset,
  removableOwners,
  version as fitVersion,
} from '../../apps/workshop/engine/stock/fit-asset.mjs'
import { portMeasurements } from '../../packages/fit/src/installed-ports.js'
const sha = (b) => createHash('sha256').update(b).digest('hex')
const json = async (f) => JSON.parse(await readFile(f, 'utf8'))
const { values, positionals } = parseArgs({
  options: { write: { type: 'boolean' }, root: { type: 'string' }, note: { type: 'string' } },
  allowPositionals: true,
})
assert.ok(values.root && positionals.length, '--root <folder> [--note <revision note>] [--write] <id> ...')
const db = new ModelStore()
try {
  for (const id of positionals) {
    assert.match(id, /^[a-z0-9][a-z0-9-]*$/)
    const dir = resolve(values.root, id),
      audit = await json(join(dir, 'checks.json'))
    const casting = audit.adapter === 'recipe'
    if (casting) assert.equal(audit.target, 'geometry/casting.json')
    const bytes = await readFile(join(dir, casting ? audit.target : 'product.glb'))
    const m = db.files(id),
      e = m.entries
    const note = values.note || audit.note
    assert.ok(note && typeof note === 'string')
    assert.equal(audit.id, id)
    assert.equal(audit.sha256, sha(bytes))
    if (casting) {
      assert.equal(m.adapter, 'recipe')
      assert.equal(m.scope, audit.scope)
      assert.equal(m.category, 'fan')
      const old = await readFile(join(db.location(m), audit.target))
      if (sha(old) === audit.sha256) {
        console.log(id, 'already installed', m.version)
        continue
      }
      assert.equal(sha(old), audit.inputSha)
      assert.equal(m.version, audit.version)
      const before = JSON.parse(old),
        after = JSON.parse(bytes)
      assert.deepEqual(Object.keys(before), Object.keys(after))
      const changed = Object.keys(before).filter((k) => !isDeepStrictEqual(before[k], after[k]))
      assert.equal(changed.length, 1)
      console.log(id, m.version, 'casting', changed)
      if (!values.write) continue
      await revise(
        db,
        id,
        async (draft) => {
          const meta = await draft.read(e.sources)
          ;(meta.inspections ??= []).push({
            base: m.version,
            from: audit.inputSha,
            to: audit.sha256,
            note,
            entry: audit.target,
            changed,
          })
          await draft.put(audit.target, bytes)
          await draft.json(e.sources, meta)
        },
        m.version,
      )
      const next = db.files(id)
      assert.equal(sha(await readFile(join(db.location(next), audit.target))), audit.sha256)
      assert.equal(next.scope, m.scope)
      continue
    }
    if (m.adapter === 'assembly') {
      assert.equal(audit.metadataOnly, true, 'Reviewed samples keep their original GLB')
      assert.deepEqual(audit.updates, ['catalog'])
    } else assert.ok(['workbench', 'glb'].includes(m.adapter))
    const path = (k) => join(db.location(m), e[k])
    const input = await readFile(path('geometry'))
    const sameAsset = sha(input) === audit.sha256
    if (sameAsset && (!audit.metadataOnly || m.version !== audit.version)) {
      console.log(id, 'already installed', m.version)
      continue
    }
    if (audit.metadataOnly)
      assert.ok(sameAsset && audit.updates?.length, 'Metadata requires an identical asset')
    assert.equal(sha(input), audit.inputSha, 'Model changed. Inspect again before applying this result.')
    if (audit.version) assert.equal(m.version, audit.version)
    const validate = async (b) => {
      const { issues } = await validator.validateBytes(new Uint8Array(b.buffer, b.byteOffset, b.length), {
        maxIssues: 0,
      })
      assert.equal(
        issues.numErrors,
        0,
        JSON.stringify(issues.messages.filter((m) => !m.severity).slice(0, 5)),
      )
      return issues.numWarnings
    }
    const warnings = await validate(bytes)
    assert.ok(!warnings || warnings <= (await validate(input)), 'New GLB warnings')
    // Preserve the inspected portrait with its source geometry in the
    // same immutable revision. Never silently pick up a work-in-progress
    // cover sitting next to the model.
    const portrait = audit.coverSha ? await readFile(join(dir, 'cover.webp')) : null
    if (portrait) {
      assert.ok(e.cover && e.cover.endsWith('.webp'))
      assert.equal(sha(portrait), audit.coverSha)
      assert.equal(portrait.toString('ascii', 0, 4), 'RIFF')
      assert.equal(portrait.toString('ascii', 8, 12), 'WEBP')
      assert.equal(portrait.readUInt32LE(4) + 8, portrait.length)
    }
    const dataFor = async (k) => json(path(k))
    const catalog = await dataFor('catalog')
    const viewer = e.viewer ? await dataFor('viewer') : catalog
    const meta = await dataFor('sources')
    const assembly = e.assembly ? await dataFor('assembly') : null
    const delta = structuredClone({ catalog, viewer, assembly })
    if (audit.updates) {
      for (const key of audit.updates) {
        assert.ok(['viewer', 'assembly', 'catalog'].includes(key) && e[key])
        assert.ok(audit.baseSha[key] && audit.baseSha[key] === sha(await readFile(path(key))))
        const dest = { viewer, catalog, assembly }[key],
          obj = await json(join(dir, key + '.json'))
        for (const k of Object.keys(dest)) delete dest[k]
        Object.assign(dest, obj)
      }
    }
    // Count instances in the displayed scene. The validator's primitive
    // count alone underreports repeated blades, contacts and perforations.
    function faceCount(b) {
      const g = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)))
      function sum(nodes) {
        let n = 0
        for (const key of nodes || []) {
          const node = g.nodes[key]
          for (const p of g.meshes[node.mesh]?.primitives || []) {
            assert.equal(p.mode ?? 4, 4)
            n += g.accessors[p.indices ?? p.attributes.POSITION].count / 3
          }
          n += sum(node.children)
        }
        return n
      }
      return sum(g.scenes[g.scene ?? 0].nodes)
    }
    const before = faceCount(input),
      after = faceCount(bytes)
    assert.ok(Number.isInteger(after) && after > 0)
    if (viewer.data?.triangles === before) viewer.data.triangles = after
    if (meta.review?.triangles === before) meta.review.triangles = after
    const info = assembly?.info
    if (info) portMeasurements({ ...catalog, _bundle: m }, info)
    const profile =
      viewer.profile ||
      viewer.chassis ||
      (['cooler', 'fan', 'bay', 'aic', 'ram'].includes(m.category) ? info : null)
    if (sameAsset) assert.ok(!isDeepStrictEqual(delta, { catalog, viewer, assembly }), 'No metadata changes')
    const fit =
      !sameAsset && (e.fit || m.category === 'board')
        ? await buildFitAsset(bytes, m.category, profile, removableOwners(info), viewer.data)
        : null
    const record = {
      base: m.version,
      from: sha(input),
      to: sha(bytes),
      before,
      after,
      note,
      ...(fit ? { fit: { ...fit.stats, recipe: fitVersion, sha256: sha(fit.asset) } } : {}),
      ...(audit.links?.length ? { links: audit.links } : {}),
    }
    ;(meta.inspections ??= []).push(record)
    if (audit.links) meta.links = [...new Set([...(meta.links || []), ...audit.links])]
    meta.notes = [meta.notes, note].filter(Boolean).join(' ')
    console.log(id, m.version, before, '->', after, 'triangles,', warnings, 'warnings, fit', fit?.stats)
    if (!values.write) continue
    await revise(
      db,
      id,
      async (draft) => {
        if (!sameAsset) await draft.put(e.geometry, bytes)
        if (portrait) await draft.put(e.cover, portrait)
        if (fit) await draft.putFit(fit.asset)
        await draft.json(e.sources, meta)
        for (const [k, v] of Object.entries({ catalog, viewer, assembly })) {
          if (e[k] && !isDeepStrictEqual(delta[k], v)) await draft.json(e[k], v)
        }
      },
      m.version,
    )
    const next = db.files(id)
    assert.equal(next.scope, m.scope)
    if (portrait)
      assert.equal(sha(await readFile(join(db.location(next), next.entries.cover))), audit.coverSha)
    assert.equal(sha(await readFile(join(db.location(next), next.entries.geometry))), record.to)
    console.log('installed', id, next.version, next.scope)
  }
} finally {
  db.close()
}
