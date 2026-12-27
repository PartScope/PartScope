// Measured outlet and lead data for the original drawings. Usage:
// node tools/migrate/register-fan-leads.mjs [--root <inspected candidates>] [--local] [--write] [model IDs ...]
// No change to catalog visibility, no private geometry in public packages.
import { ModelStore } from '@partscope/store'
import { revise } from '@partscope/publisher'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import validator from 'gltf-validator'
import { portMeasurements } from '../../packages/fit/src/installed-ports.js'

const sha = (b) => createHash('sha256').update(b).digest('hex')
const json = async (f) => JSON.parse(await readFile(f, 'utf8'))
const catalog = await json(new URL('./fan-ports.json', import.meta.url))
const { values, positionals } = parseArgs({
  options: { root: { type: 'string' }, write: { type: 'boolean' }, local: { type: 'boolean' } },
  allowPositionals: true,
})
const db = new ModelStore()
const xyz = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
async function prepare(row) {
  const { id, scope, version, inputSha, assemblyInputSha, port, upgrade } = row
  const m = db.files(id),
    e = m.entries,
    dir = db.location(m)
  assert.equal(m.scope, scope)
  assert.equal(m.category, 'fan')
  const data = (name) => json(join(dir, e[name]))
  const meta = await data('sources')
  const key = sha(JSON.stringify(row))
  const installed = meta.inspections?.find((c) => c.fanRegistration === key)
  const hash = sha(await readFile(join(dir, e.geometry)))
  if (installed && installed.to === hash) {
    console.log(id, 'registered', m.version)
    return
  }
  assert.equal(m.version, version, id)
  assert.equal(hash, inputSha, id)
  if (assemblyInputSha) assert.equal(sha(await readFile(join(dir, e.assembly))), assemblyInputSha, id)
  const before = await data('catalog')
  const rig = await data('assembly')
  // Preserve archived measurements such as shaft groups and pad owners before
  // changing the assembly digest. Only registered revisions supply defaults.
  const info = rig.info
  portMeasurements({ ...before, _bundle: m }, info)
  if (m.adapter === 'workbench') {
    assert.deepEqual(info.center, row.modelCenter)
    assert.deepEqual(info.exit, row.modelExit)
  }
  const changes = new Map()
  let note = '',
    measurements
  if (upgrade) {
    assert.ok(values.root, 'Pass --root for the inspected slide geometry')
    const src = join(values.root, scope, id)
    const load = (k) => json(join(src, k + '.json'))
    const [audit, next, assembly] = await Promise.all(['checks', 'product', 'assembly'].map(load))
    for (const name of ['id', 'scope', 'version', 'inputSha']) assert.equal(audit[name], row[name])
    assert.equal(audit.sha256, upgrade.geometry)
    assert.equal(next.id, id)
    assert.equal(next.sku, before.sku)
    assert.equal(next.type, before.type)
    const candidate = async (target, name, check) => {
      assert.ok(m.files.some((f) => f.path === target))
      const bytes = await readFile(join(src, name))
      assert.equal(sha(bytes), check)
      if (target.endsWith('.glb')) {
        const { issues } = await validator.validateBytes(new Uint8Array(bytes), { maxIssues: 0 })
        assert.equal(issues.numErrors, 0)
      }
      changes.set(target, bytes)
      return bytes
    }
    if (m.adapter === 'recipe') {
      const recipe = JSON.parse(await candidate(e.geometry, e.geometry, upgrade.geometry))
      assert.equal(recipe.inputs.fan.slideVersion, 2)
      const casting = 'geometry/casting.json'
      assert.equal(sha(await readFile(join(dir, casting))), audit.inputCasting)
      await candidate(casting, casting, upgrade.casting)
      measurements = { casting: upgrade.casting }
    } else {
      assert.equal(m.adapter, 'assembly')
      const v = await load('viewer')
      const a = next.assembly
      for (const x of [v, a]) {
        assert.equal(x.receipt.asset, audit.sha256)
        assert.equal(x.print.base, audit.sha256)
        assert.equal(x.lighting.assembly, audit.sha256)
      }
      assert.equal(a.hash, audit.sha256)
      assert.ok(v.receipt.instances === 10 && v.receipt.witness)
      await candidate(e.geometry, 'product.glb', upgrade.geometry)
      await candidate('media/7.glb', '7.glb', upgrade.print)
      changes.set(e.viewer, v)
      measurements = { print: upgrade.print, witness: v.receipt.witness }
    }
    changes.set(e.catalog, next)
    Object.assign(info, assembly.info)
    if (info.rotors) for (const r of info.rotors) r.center = info.center.slice()
    assert.deepEqual(info.removableKeys, ['key-top', 'key-bottom'])
    assert.deepEqual(info.center, port.center)
    assert.deepEqual(info.exit, port.exit)
    note = audit.note + ' '
  }
  const { rail, ...rest } = port
  Object.assign(info, rest)
  if (rail) info.lead = { rail }
  assert.ok([info.center, info.exit, info.exitAxis].every(xyz))
  assert.ok(Math.abs(Math.hypot(...info.exitAxis) - 1) < 0.001)
  assert.ok(
    (info.pitch > 0 && info.pitch < info.diameter) ||
      (info.pattern && info.holes?.length === 4 && info.holes.every(xyz)),
    id,
  )
  assert.ok(info.amps > 0 || info.ratedAmps > 0)
  assert.ok(!info.extensionLength || info.wireLength > 0)
  const links = [...new Set([port.source, port.ratingSource, rail?.adapter?.source].filter(Boolean))]
  meta.links = [...new Set([...(meta.links || []), ...links])]
  ;(meta.inspections ??= []).push({
    base: version,
    from: inputSha,
    to: upgrade?.geometry || inputSha,
    fanRegistration: key,
    basis: row.basis,
    measurements,
    links,
    note: note + (port.wireLengthNote || '登记供电出口与最大电流，实际线长待核。'),
  })
  changes.set(e.sources, meta)
  changes.set(e.assembly, rig)
  return async () => {
    if (values.write)
      await revise(
        db,
        id,
        async (draft) => {
          for (const [name, v] of changes)
            if (Buffer.isBuffer(v)) await draft.put(name, v)
            else await draft.json(name, v)
        },
        version,
      )
    const final = db.files(id)
    assert.equal(final.scope, scope)
    if (values.write)
      assert.equal(sha(await readFile(join(db.location(final), e.geometry))), upgrade?.geometry || inputSha)
    console.log(id, final.version, scope, values.write ? 'installed' : 'dry run')
  }
}
try {
  const items = catalog.filter(
    (c) => (values.local || c.scope === 'public') && (!positionals.length || positionals.includes(c.id)),
  )
  for (const id of positionals)
    assert.ok(
      items.some((c) => c.id === id),
      'Unknown fan or missing --local: ' + id,
    )
  const actions = []
  for (const row of items) actions.push(await prepare(row))
  for (const action of actions) await action?.()
} finally {
  db.close()
}
