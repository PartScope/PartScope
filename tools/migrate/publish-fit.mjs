// Publish only audited, decoded derivatives of the installed full model.
// Run resurvey-pcie after the cards and before the boards. Its matrices
// must still describe the same high-resolution mating surfaces.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { NodeIO, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { version } from '../../apps/workshop/engine/stock/fit-asset.mjs'
import { assertFitSurface } from '../../apps/workshop/engine/stock/fit-surface.mjs'
import assert from 'node:assert/strict'

const hash = (b) => createHash('sha256').update(b).digest('hex')
const json = async (f) => JSON.parse(await readFile(f, 'utf8'))
const { values, positionals } = parseArgs({
  options: { write: { type: 'boolean' }, root: { type: 'string' }, pcie: { type: 'string' } },
  allowPositionals: true,
})
assert.ok(values.root && positionals.length, '--root <candidate root> [--pcie <results>] [--write] <id> ...')
const db = new ModelStore(),
  io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
io.setLogger(new Logger(Logger.Verbosity.ERROR))
async function updateSeats(id, assembly) {
  assert.ok(values.pcie, 'Refresh the insertion matrix before releasing board derivatives')
  const profiles = await json(resolve(values.pcie, id + '.json'))
  const seats = assembly.info.rules.frame.seats
  const gpu = db
    .inventory()
    .items.map((i) => db.files(i.id))
    .filter((m) => m.category === 'gpu' && m.scope === 'public')
  let n = 0
  for (const [key, s] of Object.entries(seats)) {
    const prior = s.engagement?.profiles
    if (!prior) continue
    const next = {}
    for (const m of gpu) {
      const label = m.id + '@' + m.version
      const measured = profiles[key]?.[label]
      const old = Object.keys(prior).find((k) => k.startsWith(m.id + '@'))
      if (!old && !measured) continue
      assert.ok(old && measured, id + ' / ' + key + ' / ' + label)
      const { windows, obstacles, interference } = measured
      const compact = { windows, obstacles, interference }
      assert.deepEqual(compact, prior[old], id + ' ' + key + ' ' + label + ' full-geometry insertion changed')
      next[label] = compact
      n++
    }
    assert.deepEqual(Object.keys(next).length, Object.keys(prior).length)
    s.engagement.profiles = next
  }
  assert.ok(n > 0)
  return n
}
try {
  for (const id of positionals) {
    assert.match(id, /^[a-z0-9][a-z0-9-]*$/)
    const dir = resolve(values.root, id),
      a = await json(join(dir, 'checks.json')),
      asset = await readFile(join(dir, 'fit.glb.gz'))
    const m = db.files(id),
      e = m.entries,
      path = (k) => join(db.location(m), e[k])
    assert.equal(a.id, id)
    assert.equal(a.recipe, version)
    assert.equal(a.category, m.category)
    assert.equal(a.scope, m.scope)
    assert.equal(a.inputSha, hash(await readFile(path('geometry'))))
    assert.equal(a.sha256, hash(asset))
    const old = hash(await readFile(path('fit')))
    if (old === a.sha256) {
      console.log(id, m.version, 'already installed')
      continue
    }
    assert.equal(m.version, a.version)
    assert.equal(old, a.priorSha)
    const survey = assertFitSurface(await io.readBinary(gunzipSync(asset)))
    for (const [k, v] of Object.entries(a.after)) assert.equal(survey[k], v, k)
    assert.equal(a.stats.bytes, asset.length)
    assert.equal(a.stats.triangles, survey.triangles)
    const assembly = m.category === 'board' ? await json(path('assembly')) : null
    const pairs = assembly ? await updateSeats(id, assembly) : 0
    console.log(id, m.version, a.prior.triangles, '=>', survey.triangles, 'triangles', pairs, 'card tests')
    if (!values.write) continue
    await revise(
      db,
      id,
      async (d) => {
        const meta = await d.read(e.sources)
        ;(meta.inspections ??= []).push({
          base: m.version,
          from: old,
          to: a.sha256,
          entry: e.fit,
          note:
            '装机简模保留微小薄片、独立接缝和法线，主板上的附属电路板保留孔壁原始精度。解码后逐面复核。' +
            (pairs ? ' 复测了 ' + pairs + ' 组显卡插接行程。' : ''),
          fit: { ...a.stats, recipe: version, sha256: a.sha256, source: a.inputSha, survey },
        })
        await d.putFit(asset)
        if (assembly) await d.json(e.assembly, assembly)
        await d.json(e.sources, meta)
      },
      m.version,
    )
    const next = db.files(id)
    assert.equal(m.scope, next.scope)
    for (const k of ['geometry', 'fit'])
      assert.equal(
        hash(await readFile(join(db.location(next), next.entries[k]))),
        k === 'fit' ? a.sha256 : a.inputSha,
      )
    console.log('installed', id, next.version, m.scope)
  }
} finally {
  db.close()
}
