// Adjust only the initial interior side for reviewed workshop exports.
// Default is a read-only preflight. --write creates reversible patch releases.
// Optional positional IDs limit a run to specific reviewed inputs.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs, isDeepStrictEqual } from 'node:util'
import { fileURLToPath } from 'node:url'
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { insideBackFor, sceneFor } from '../../apps/workshop/tools/ps/product-view.mjs'

const reviewed = [
  {
    id: 'origin-code-vortex-ddr5-48',
    version: '1.0.0',
    station: '42-origin-code-vortex-ddr5-48',
    geometry: 'c9fab7998b626e8c6ccdd6f138c9ffcd6a8d0ca8e4d9306da9b945c2a00993d6',
    viewer: 'c5c101ecc0ef72171d73323460b8435717db25568c7ba8cfa3627499e91ed1d1',
    catalog: '91471dfd7ad511995b17ee6bd5232d85a131b694d3f4a03db25948664ff0afd3',
  },
  {
    id: 'p5800x',
    version: '1.0.1',
    station: '07-p5800x',
    geometry: '0e927d3cc8a7bb3eb6534b82b873b97b38d4c3ac7c439ea2c94a36d75f23d120',
    viewer: '511811f1d627e3d44f0da9d8d09f3d074534bfd7cd4110309ac0bd5566bb708d',
    catalog: 'a0409bb3c8b99b0e1f98f917ae86900444d57c5ce471d74939084caf73827b20',
  },
  {
    id: 'optane-905p',
    version: '1.0.1',
    station: '04-905p',
    geometry: 'fc7acf9988090e1fa9ab6af70b2adf4bf058a034446be094129a768a228b7904',
    viewer: 'b2b396e43b86168b4b998aaa3a7f1150cd7711f633e3778aa19b52d345d82c84',
    catalog: 'aa71f05828edaa736c4971a9279c57d860287313ce0559a646400e577b6c9e6c',
  },
  {
    id: '9550-pro',
    version: '1.0.1',
    station: '08-9550-pro',
    geometry: '79741667656320741c78e680b556fade348ae89aec4e749f759f2e32c30c9a18',
    viewer: 'd4104266ef00d0a7cae7ceafd1b2ac72f7b16bedbe3808d254c71deb3fa6131b',
    catalog: '613f364cf7a237beefa6f109589abcab6f6f343984f2a189ccdcb33fd0f7665d',
  },
  {
    id: '6550-ion',
    version: '1.0.1',
    station: '01-6550-ion',
    geometry: '998b57611be9c4795f7b981890e8de456a9a8a6ab2b6c8082b35e1ea3aae409e',
    viewer: '830642c0c81991851be9fbb9786fe12fc3bbdf0141cc6362f189efeadfc8eeab',
    catalog: 'a77ae47dd1f982c0edd188d67cc0ae2c1c378264c4000456c2234bc9739303c9',
  },
]
const stations = fileURLToPath(new URL('../../apps/workshop/products/', import.meta.url))
const { values, positionals } = parseArgs({ options: { write: { type: 'boolean' } }, allowPositionals: true })
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
const selected = reviewed.filter((row) => !positionals.length || positionals.includes(row.id))
assert.ok(!positionals.length || selected.length === positionals.length, 'Unknown or repeated package ID')
const db = new ModelStore()
const get = (m, key) => readFileSync(join(db.location(m), m.entries[key]))
const json = (bytes) => JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))
const current = (m) => ({
  catalog: json(get(m, 'catalog')),
  viewer: json(get(m, 'viewer')),
})
function check(row) {
  const m = db.files(row.id)
  const product = json(readFileSync(join(stations, row.station, 'product.json')))
  assert.equal(product.id, m.id)
  assert.equal(m.category, product.category)
  assert.equal(m.adapter, 'workbench')
  assert.equal(sha(get(m, 'geometry')), row.geometry, m.id + ' geometry changed')
  assert.equal(insideBackFor(product.views), true, m.id + ' station camera changed')
  const target = sceneFor(product, []).views.inside
  assert.ok(target.direction[2] < 0)
  const { catalog, viewer } = current(m)
  const original = viewer.scene.views.inside
  assert.deepEqual(target.hidden, original.hidden, m.id + ' interior contents changed')
  if (catalog.insideBack === true && isDeepStrictEqual(original, target)) {
    console.log(m.id, m.version, 'already aligned')
    return
  }
  assert.equal(m.version, row.version, m.id + ' version changed')
  for (const key of ['catalog', 'viewer']) {
    assert.equal(sha(get(m, key)), row[key], m.id + ' ' + key + ' changed')
  }
  assert.equal(catalog.insideBack, undefined, m.id + ' explicit orientation must be reviewed')
  const nonCamera = (view) =>
    Object.fromEntries(Object.entries(view).filter(([key]) => key !== 'direction' && key !== 'yaw'))
  assert.deepEqual(nonCamera(target), nonCamera(original), 'Only the camera may change')
  catalog.insideBack = true
  const changeViewer = !isDeepStrictEqual(target, original)
  if (changeViewer) viewer.scene.views.inside = target
  console.log(m.id, m.version, changeViewer ? 'catalog + interior camera' : 'catalog only', target.direction)
  return { m, row, catalog, viewer, changeViewer }
}
try {
  // Inspect all requested metadata before creating the first patch.
  const changes = selected.map(check).filter(Boolean)
  if (!values.write) console.log('Dry run, no writes.', changes.length, 'pending')
  else
    for (const { m, row, catalog, viewer, changeViewer } of changes) {
      await revise(
        db,
        m.id,
        async (draft) => {
          await draft.json(m.entries.catalog, catalog)
          if (changeViewer) await draft.json(m.entries.viewer, viewer)
        },
        m.version,
      )
      const next = db.files(m.id)
      assert.equal(next.scope, m.scope)
      assert.deepEqual(current(next), { catalog, viewer })
      assert.equal(sha(get(next, 'geometry')), row.geometry)
      for (const key of ['assembly', 'sources', 'cover', 'fit']) {
        if (m.entries[key]) assert.equal(sha(get(m, key)), sha(get(next, key)))
      }
      console.log('Aligned', m.id, next.version)
    }
} finally {
  db.close()
}
