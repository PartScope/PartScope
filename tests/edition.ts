import { required } from './assertions.ts'
import { indexable } from '../apps/web/src/platform/products.ts'
// Validate the requested edition, including inactive releases. This
// command is deliberately separate from validation of future plugin installs.
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import { ModelStore, projectRoot } from '@partscope/store'
import { inventory, availablePlans } from '@partscope/fit/inventory'
import { evaluate } from '@partscope/fit/selection'
type Entry = {
  id: string
  category: string
  adapter: string
  scope: string
  version?: string
  workflow: { kind: string }
}
type Edition = { models: Entry[]; history: Entry[]; plans?: number }
const initial: Entry[] = JSON.parse(
  await readFile(join(projectRoot, 'tests/fixtures/editions/selection.json'), 'utf8'),
).models
const baseline = process.argv.includes('--initial')
const delta: Entry[] = baseline
  ? []
  : JSON.parse(await readFile(join(projectRoot, 'tests/fixtures/editions/cpu-edition.json'), 'utf8')).models
const studio = !baseline && !process.argv.includes('--cpu')
const update: Edition = studio
  ? JSON.parse(await readFile(join(projectRoot, 'tests/fixtures/editions/studio-edition.json'), 'utf8'))
  : { models: [], history: [] }
const cooling = studio && !process.argv.includes('--studio')
const additions: Edition = cooling
  ? JSON.parse(await readFile(join(projectRoot, 'tests/fixtures/editions/cooling-edition.json'), 'utf8'))
  : { models: [], history: [] }
const enhanced = cooling && !process.argv.includes('--cooling')
const gold: Edition = enhanced
  ? JSON.parse(await readFile(join(projectRoot, 'tests/fixtures/editions/gold-edition.json'), 'utf8'))
  : { models: [], history: [] }
const selection = [
  ...new Map(
    [...initial, ...delta, ...update.models, ...additions.models, ...gold.models].map((m) => [m.id, m]),
  ).values(),
]
const history = [...update.history, ...additions.history, ...update.models, ...gold.history]
const db = new ModelStore()
const selected = ['rocket-2230', 's990-2tb-bare']
try {
  const info = db.inventory(),
    catalog = db.catalog('static')
  const products = indexable(catalog.products)
  const names = (rows: readonly { id: string }[]) => rows.map((p) => p.id).sort()
  const pub = selection.filter((p) => p.scope === 'public')
  const restricted = selection.filter((p) => ['board', 'ram', 'ssd'].includes(p.category))
  const local = info.items.filter((item) => item.scope === 'local')
  assert.equal(initial.length, 35)
  assert.equal(selection.length, baseline ? 35 : enhanced ? 66 : cooling ? 50 : studio ? 44 : 37)
  assert.equal(local.length, local.length ? (enhanced ? 5 : 4) : 0)
  assert.equal(pub.length, baseline ? 31 : enhanced ? 61 : cooling ? 46 : studio ? 40 : 33)
  assert.deepEqual(names(info.items), names(local.length ? selection : pub))
  assert.deepEqual(names(products), names(pub))
  assert.deepEqual(names(restricted.filter((p) => p.workflow.kind === 'factory')), selected)
  assert.ok(restricted.every((r) => r.adapter !== 'recipe'))
  assert.ok(
    info.items
      .filter((row) => row.scope === 'local')
      .every((row) => row.category === 'fan' || (row.category === 'aic' && row.id === 'b650-prom21-aib')),
  )
  const files: string[] = []
  for (const scope of ['public', 'local']) {
    const list = await readdir(join(db.root, scope), { recursive: true }).catch((error: unknown) => {
      if (
        scope === 'local' &&
        !local.length &&
        error instanceof Error &&
        'code' in error &&
        error.code === 'ENOENT'
      )
        return []
      throw error
    })
    files.push(...list.filter((p) => p.endsWith('manifest.json')))
  }
  assert.equal(
    files.length,
    info.items.reduce((count, p) => count + p.releases.length, 0),
  )
  for (const row of info.items) {
    const expected = required(
      selection.find((p) => p.id === row.id),
      row.id,
    )
    for (const release of row.releases) {
      const candidate = db.files(row.id, release.version)
      const record =
        expected.version && release.version !== expected.version
          ? history.find((p) => p.id === row.id && p.version === release.version) ||
            initial.find((p) => p.id === row.id)
          : expected
      assert.ok(record, row.id)
      assert.equal(candidate.adapter, record.adapter)
      assert.equal(candidate.category, record.category)
      assert.equal(candidate.scope, record.scope)
      const provenance: { workflow: Entry['workflow'] } = JSON.parse(
        await readFile(join(db.location(candidate), candidate.entries.sources), 'utf8'),
      )
      assert.deepEqual(provenance.workflow, record.workflow, row.id)
    }
    if (selected.includes(row.id)) {
      const p = products.find((item) => item.id === row.id)
      assert.ok(p != null)
      assert.ok(p.cn && !p.cn.includes('本机样品'))
      assert.ok(p.assembly?.print)
      assert.equal(p.modelUrl, p.assembly.print.url)
    }
    assert.equal(row.scope, expected.scope)
    const m = db.files(row.id)
    assert.equal(m.adapter, expected.adapter)
    if (expected.version) assert.equal(m.version, expected.version)
  }
  const index = inventory(products)
  const plans = availablePlans(index)
  assert.equal(plans.length, enhanced ? gold.plans : cooling ? 7 : studio ? 6 : 5)
  if (studio) {
    const demo = plans.find((p) => 'demo' in p && p.demo && p.config.cooler === 'nh-c14s')
    assert.ok(demo)
    const fit = evaluate(index, demo.config).fit
    assert.equal(fit.coolerTurn, 2)
    assert.ok(fit.extension != null)
    assert.equal(fit.extension.omitted, false)
    assert.equal(fit.extension.coolerGap, 18.86)
    assert.ok(fit.case != null)
    assert.equal(fit.case.psuGap, 12.01)
    assert.ok(fit.intersections != null)
    assert.ok(fit.intersections.some((p) => p.host === 'ac-inlet'))
    for (const id of ['board', 'cpu', 'memory', 'psu', 'chassis', 'cooler', 'gpu', 'drive'] as const) {
      assert.ok(index.lookup.get(required(demo.config[id], id))?.product?.modelUrl, id)
    }
  }
  for (const { name, config } of plans) {
    const result = evaluate(index, config)
    assert.deepEqual(result.missing, [], name)
    assert.equal(result.counts.bad, 0, name)
    assert.equal(result.unplaced.size, 0, name)
  }
  if (!baseline) {
    for (const [id, parts, dieCount] of [
      ['cpu', 19, 3],
      ['epyc-9996', 30, 10],
      ['xeon-698x', 30, 4],
    ] as const) {
      const product = products.find((p) => p.id === id)
      assert.ok(product != null)
      assert.ok(product.modelUrl && product.viewerUrl, id)
      assert.equal(product.parts.length, parts)
      assert.ok(product.assembly?.dies, id)
      assert.equal(product.assembly.dies.length, dieCount)
      assert.ok(id != null)
      const rig: { info: { contactZ: number; ihsZ: number } } = JSON.parse(
        await readFile(join(db.location(db.files(id)), db.files(id).entries.assembly), 'utf8'),
      )
      assert.ok(rig.info.contactZ < 0 && rig.info.ihsZ > 0, id)
    }
    assert.equal(index.lookup.get('698x')?.id, 'xeon-698x')
    assert.equal(index.groups.cpu.filter((p) => /698x/i.test(p.name)).length, 1)
    assert.ok(plans.some((p) => p.config.cpu === 'xeon-698x' && p.config.board === 'x14sra-t-e5b73e31f72c41'))
    const sp3 = evaluate(index, { board: 'romed4id-2t', cpu: 'epyc-9996' })
    assert.ok(sp3.counts.bad && sp3.unplaced.has('cpu'))
  }
  console.log(`Edition checked · ${pub.length} public · ${local.length} local · ${plans.length} build lists`)
} finally {
  db.close()
}
