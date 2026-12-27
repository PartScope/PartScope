// Produce an isolated assembly derivative and compare its actual triangles,
// including the final encoder round-trip. The model and its hashes stay intact.
import { ModelStore } from '@partscope/store'
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
import { NodeIO, Logger } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { surveyFit } from '../../apps/workshop/engine/stock/fit-surface.mjs'
import {
  buildFitAsset,
  removableOwners,
  version as recipe,
} from '../../apps/workshop/engine/stock/fit-asset.mjs'
import { portMeasurements } from '../../packages/fit/src/installed-ports.js'
const sha = (b) => createHash('sha256').update(b).digest('hex')
const { values, positionals } = parseArgs({ options: { out: { type: 'string' } }, allowPositionals: true })
assert.ok(values.out && positionals.length, '--out <folder> <id> ...')
const db = new ModelStore()
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
io.setLogger(new Logger(Logger.Verbosity.ERROR))
async function survey(bytes) {
  return surveyFit(await io.readBinary(bytes))
}
async function build(id) {
  const now = performance.now()
  const m = db.files(id),
    e = m.entries,
    loc = db.location(m)
  assert.match(id, /^[a-z0-9][a-z0-9-]*$/)
  assert.ok(['workbench', 'glb'].includes(m.adapter) && e.fit)
  const data = (k) => readFile(join(loc, e[k]))
  const json = async (k) => JSON.parse(await data(k))
  const [bytes, old, viewer, catalog, rig] = await Promise.all([
    data('geometry'),
    data('fit'),
    json(e.viewer ? 'viewer' : 'catalog'),
    json('catalog'),
    e.assembly ? json('assembly') : null,
  ])
  const info = rig?.info
  if (info) portMeasurements({ ...catalog, _bundle: m }, info)
  const profile =
    viewer.profile ||
    viewer.chassis ||
    (['cooler', 'fan', 'bay', 'aic', 'ram'].includes(m.category) ? info : null)
  const { asset, stats } = await buildFitAsset(bytes, m.category, profile, removableOwners(info), viewer.data)
  const [prior, after] = await Promise.all([old, asset].map((file) => survey(gunzipSync(file))))
  const dir = resolve(values.out, id)
  await mkdir(dir, { recursive: true })
  const audit = {
    id,
    category: m.category,
    version: m.version,
    scope: m.scope,
    inputSha: sha(bytes),
    priorSha: sha(old),
    sha256: sha(asset),
    recipe,
    stats,
    prior: { ...prior, bytes: old.length },
    after,
  }
  await writeFile(join(dir, 'fit.glb.gz'), asset, { flag: 'wx' })
  await writeFile(join(dir, 'checks.json'), JSON.stringify(audit, null, 2) + '\n', { flag: 'wx' })
  console.log(
    id,
    Math.round(performance.now() - now),
    'ms',
    prior.triangles,
    '->',
    after.triangles,
    'back',
    prior.back,
    '->',
    after.back,
    'deg',
    prior.degenerate,
    '->',
    after.degenerate,
    'sizes',
    old.length,
    '->',
    asset.length,
    'kept',
    stats.reduction?.preserved,
  )
}
try {
  for (const id of positionals) await build(id)
} finally {
  db.close()
}
