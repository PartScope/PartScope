import { sampleModel } from './project-fixtures.ts'
import { z } from 'zod'
import type { Piece } from '../engine/samples/clearance.ts'
import { Problem } from '../engine/util.ts'
import { required } from './assertions.ts'
import type { Project } from '../engine/project-types.ts'
import type { TestContext } from 'node:test'
import { test, before, after, mock } from 'node:test'
import { archiveCatalog, archivedBoard } from './fixtures/archived-catalog.ts'
import assert from 'node:assert/strict'
import { temporary } from './support.ts'
import { Library } from '../engine/library.ts'
import { validFit, bindFit } from '../engine/fit-record.ts'
import { placementChecks } from '../engine/assembly.ts'
import { obstructs, verifyMate } from '../engine/samples/passages.ts'
import { listSamples, sampleRecipe, renderRecipe, materials } from '../engine/samples/api.ts'
import { products, lookup, recipeLibrary, sync } from '../engine/samples/source.ts'
import { prepare } from '../engine/samples/write.ts'
import { inspectAssembly } from '../engine/samples/build.ts'
import { buildSample, checkSample, initialize } from '../engine/samples/build.ts'
import { liveSnapshot } from '../engine/live.ts'
import { toolsFor } from '../engine/stock/tools.ts'
import { sha } from '../engine/util.ts'
before(() => {
  const catalog = archiveCatalog()
  mock.method(recipeLibrary, 'catalog', () => catalog)
  mock.method(recipeLibrary.components, 'buildComponent', archivedBoard)
  sync()
})
after(() => {
  mock.restoreAll()
  sync()
})
function memory(t: TestContext) {
  const { dir, dispose } = temporary('recipes')
  const lib = new Library(dir)
  t.after(() => {
    lib.close()
    dispose()
  })
  return lib
}
test('sample identity and evidence survive filtering and pagination', () => {
  const page = (q: string) => listSamples({ q, limit: 100 })
  assert.equal(page('').total, products.length)
  const all = page('').items
  for (const r of all) {
    assert.ok(r.sources > 0, r.id)
    const recipe = sampleRecipe(r.id)
    assert.equal(recipe.features.length, r.parts)
    assert.ok(recipe.sources.every((v) => v.url.startsWith('https://')))
  }
  assert.equal(all.length, new Set(all.map((p) => p.id)).size)
  assert.ok(page('B47R').items.some((v) => v.id === 'firecuda-530'))
  assert.equal(required(page('Samsung S4LV008').items[0]).id, 'ssd')
  assert.ok(page('K4RAH086VB').items.length >= 2)
  assert.deepEqual(page('MX500').items.map((x) => x.controllerMark).length >= 2, true)
  assert.notEqual(sampleRecipe('mx500-010').controller, sampleRecipe('mx500-033').controller)
  assert.ok(required(sampleRecipe('h10').extra).controller)
  assert.equal(sampleRecipe('lc9').packages, null)
  assert.equal(sampleRecipe('lc9').mediumMark, '')
  assert.equal(listSamples({ category: 'fan', page: 2, limit: 3 }).items.length, 3)
  assert.throws(() => sampleRecipe('../arbitrary'))
})
test('keepout catches a thin chord, enclosed centre, displaced axis and oversize ferrule', () => {
  const piece = (x: number, y: number, a: number, b: number, c: number, d: number): Piece => ({
    tag: 'sample',
    a: 0,
    b: 3,
    left: 0,
    right: 3,
    x: -1,
    X: 1,
    y: -1,
    Y: 1,
    z: -1,
    Z: 1,
    primitive: {
      spans: [[0, 3, 0, 3, 'sample']],
      index: Uint16Array.of(0, 1, 2),
      position: Float32Array.from([x, y, 0, a, b, 0, c, d, 0], (q) => q * 0.001),
    },
  })
  const edge = piece(-1, 0.491, 1, 0.491, 1, 0.501)
  assert.ok(obstructs(edge, 0, 0, 0, 0.5, 2))
  assert.ok(!obstructs(edge, 0, 0, 0, 0.49, 2))
  assert.ok(!obstructs(edge, 0, 0, 3, 0.5, 1))
  const wall = piece(-1, -1, 1, -1, 0, 1)
  assert.ok(obstructs(wall, 0, 0, 0, 0.01, 2))
  assert.equal(verifyMate(wall, 0, 0, 0, 1.4, 2), false)
  assert.equal(verifyMate(wall, 0.03, 0, 0, 1.5, 2), false)
  assert.equal(verifyMate(wall, 0, 0, 0, 1.5, 2.2), false)
  const radius = verifyMate(wall, 0, 0, 0, 1.45, 2)
  assert.ok(radius !== false && radius > 1.4)
})
test('historical draft can be inspected and never becomes evidence or a production revision', async (t) => {
  const lib = memory(t),
    id = 'ssd',
    frames: ReturnType<typeof liveSnapshot>[] = []
  await assert.rejects(
    buildSample(lib, id, { commit: true, rev: 0 }),
    (e) => e instanceof Problem && e.code === 'ARCHIVE',
  )
  assert.equal(lib.head(id), undefined)
  const created = await buildSample(lib, id, {
    commit: false,
    rev: 0,
    notify: (f) => {
      if (f.seq) frames.push(liveSnapshot(lib, id, f.seq))
    },
  })
  const { doc, rev } = lib.read(id)
  assert.equal(rev, 1)
  assert.equal(created.checkedIn, false)
  assert.equal(doc.sources.length, 0)
  assert.equal(doc.model == null, true)
  // Keep exercising the low-level collision certificate on a synthetic
  // in-memory fixture without writing a fabricated proof into the archive.
  const sample = await inspectAssembly(await prepare(lookup(id)))
  doc.bom = sample.bom
  Object.assign(doc.identity, sample.ident)
  doc.model = sampleModel(created.hash, { data: lib.putJSON(sample.detail), summary: sample.summary })
  bindFit(doc, sample.fit)
  assert.equal(doc.approval == null, true)
  assert.ok(doc.bom.parts.some((q) => q.marking === 'K9DVGY8JRD-DCK0' && q.level === 'inferred'))
  assert.ok(doc.bom.zones.some((z) => z.kind === 'bore'))
  assert.equal(doc.bom.exemptions.length, 0)
  assert.ok(doc.bom.zones.every((q) => !q.allowed.length))
  assert.equal(required(validFit(doc)).intersections.length, 0)
  assert.ok(required(validFit(doc)?.passages).every((q) => !q.failed.length))
  const errors = placementChecks(doc).errors
  assert.ok(errors.some((x) => x.code === 'unproven'))
  assert.ok(errors.some((x) => x.code === 'zone_proof'))
  assert.deepEqual(
    errors.filter((x) => !['unproven', 'zone_proof'].includes(x.code)),
    [],
  )
  assert.equal(frames.length, 5)
  const last = required(frames.at(-1)?.model)
  assert.ok(required(frames[0]?.model).components.length < last.components.length)
  assert.equal(last.components.length, doc.bom.parts.length)
  assert.equal(last.hash, created.hash)
  assert.equal(liveSnapshot(lib, id).saved, null)
  await assert.rejects(
    buildSample(lib, id, { commit: true, rev }),
    (e) => e instanceof Problem && e.code === 'ARCHIVE',
  )
  await assert.rejects(
    buildSample(lib, id, { commit: true, rev: 0 }),
    (e) => e instanceof Problem && e.code === 'STALE',
  )
  const edits: ((doc: Project) => unknown)[] = [
    (q) => (required(q.model).hash = '0'.repeat(64)),
    (q) => required(q.bom.zones[0]).x++,
    (q) => required(q.bom.parts[0]).z++,
    (q) => {
      const zone = required(q.bom.zones[0])
      zone.r = required(zone.r) + 1
    },
    (q) => required(q.model?.clearance).report.separated.push(['unreported', 'part']),
  ]
  for (const edit of edits) {
    const other = structuredClone(doc)
    edit(other)
    assert.equal(validFit(other), null)
  }
  const p = doc.bom.parts.find((v) => v.role === 'controller')
  assert.ok(p != null)
  assert.ok(doc.bom.zones[0] != null)
  p.x = doc.bom.zones[0].x
  p.y = doc.bom.zones[0].y
  assert.ok(placementChecks(doc).errors.some((v) => v.code === 'keepout'))
  lib.commit(doc, rev, 'manually positioned IC')
  assert.equal(checkSample(lib, id).writable, false)
  await assert.rejects(buildSample(lib, id, { commit: true, rev: rev + 1 }))
})
test('agent preview is a real multi-node assembly and writes only a project-scoped draft', async (t) => {
  const lib = memory(t),
    { rev } = initialize(lib, 'ssd')
  const has = (h: ReturnType<typeof toolsFor>, n: string) => h.declarations.some((d) => d.name === n)
  const ro = toolsFor(lib, { allowRemote: false, allowWrite: false, project: 'ssd' })
  assert.ok(has(ro, 'model_samples') && has(ro, 'model_sample_preview') && !has(ro, 'model_run_recipe'))
  const result = await ro.invoke('model_samples', { q: 'K9DVGY8JRD' })
  assert.ok(result.ok)
  assert.ok(
    z
      .object({ items: z.array(z.object({ id: z.string() })) })
      .parse(result.data)
      .items.some((v) => v.id === 'ssd'),
  )
  const cover = await ro.invoke('model_sample_preview', { id: 'ssd', view: 'top' })
  assert.equal(cover.ok, true, JSON.stringify(cover.data))
  const coverHash = z.object({ sha256: z.string() }).parse(cover.data).sha256
  const inside = await renderRecipe('ssd', 'inside-top')
  assert.ok(inside.info.visibleNodes != null)
  assert.ok(inside.info.visibleNodes < inside.info.nodes && inside.info.visibleNodes > 5)
  assert.equal(inside.info.sha256, coverHash)
  assert.notEqual(sha(inside.png), sha(required(cover.png)))
  assert.equal(inside.png.readUInt32BE(), 0x89504e47)
  const opts = { project: 'ssd', allowRecipe: true, recipeRev: rev, allowRemote: false }
  assert.ok(!has(toolsFor(lib, { ...opts, allowedOwners: ['base'] }), 'model_run_recipe'))
  const agent = toolsFor(lib, opts)
  for (const input of [
    { id: 'ram', rev },
    { id: 'ssd', rev: rev + 1 },
    { id: 'ssd', rev, path: 'other' },
  ])
    assert.equal((await agent.invoke('model_run_recipe', input)).ok, false)
  const r = await agent.invoke('model_run_recipe', { id: 'ssd', rev }, 'recipe1')
  assert.equal(r.ok, true, JSON.stringify(r.data))
  const recipe = z.object({ checkedIn: z.boolean(), job: z.string() })
  const trace = recipe.parse(r.data)
  assert.equal(trace.checkedIn, false)
  assert.equal(required(lib.head('ssd')).rev, rev)
  assert.equal(liveSnapshot(lib, 'ssd').saved, null)
  const second = await agent.invoke('model_run_recipe', { id: 'ssd', rev }, 'recipe1')
  assert.ok(second.ok)
  assert.equal(recipe.parse(second.data).job, trace.job)
  assert.equal(required(liveSnapshot(lib, 'ssd').model).hash, coverHash)
})

test('match only evidence-backed identity fields across controllers, dies, memory and PMIC', async (t) => {
  const all = materials()
  assert.ok(all.count >= 16)
  for (const q of all.items) {
    assert.notEqual(q.left, q.right)
    assert.equal(q.link, '#' + q.left + '/pair/' + q.right)
    assert.deepEqual(required(materials({ id: q.right, other: q.left }).items[0]).matches, q.matches)
    assert.ok(q.matches.every((m) => !/[?…]|未核|待核|自研|平台|未知/.test(required(m.value))))
  }
  const result = (id: string, other: string) =>
    materials({ id, other }).items.flatMap((row) => row.matches.map((m) => m.key))
  assert.deepEqual(result('p5800x', 'p5801x'), ['controller', 'technology'])
  assert.deepEqual(result('mx500-010', 'mx500-033'), ['sku'])
  assert.deepEqual(result('mx500-033', 'kc600'), ['controller', 'package'])
  assert.deepEqual(result('sam-udimm', 'z5-s36'), ['package'])
  assert.deepEqual(result('z5-s36', 'z5-neo-48'), ['pmic'])
  assert.deepEqual(result('lancer-8400', 'z5-neo-48'), ['dram'])
  assert.deepEqual(result('z5-neo-48', 'expert-64'), [])
  assert.deepEqual(result('tiplus7100-2t', 'tiplus7100-1t'), ['series'])
  assert.deepEqual(result('9550-pro', '6600-ion'), [])
  assert.deepEqual(result('860-m2', '860-pro-4t'), ['controller'])
  assert.deepEqual(result('p5-plus', 'firecuda-530'), ['technology'])
  assert.equal(sampleRecipe('p5520').packages, null)
  assert.deepEqual(result('cache-a', 'cache-b'), ['cache'])
  assert.deepEqual(result('hmb', 'cache-b'), [])
  assert.deepEqual(result('controller-a', 'uncertain'), [])
  const agent = toolsFor(memory(t), { allowRemote: false, allowWrite: false })
  const response = await agent.invoke('model_material_pairs', { id: 'renegade-g5', match: 'technology' })
  assert.ok(response.ok)
  const pairs = z
    .object({
      count: z.number(),
      items: z.array(z.object({ left: z.string(), matches: z.array(z.object({ value: z.string() })) })),
    })
    .parse(response.data)
  assert.equal(pairs.count, 2)
  assert.ok(
    pairs.items.every(
      (row) => row.left === 'renegade-g5' && row.matches.some((it) => it.value.includes('BiCS8')),
    ),
  )
  assert.equal((await agent.invoke('model_material_pairs', { id: 'p5800x', match: 'vendor' })).ok, false)
  assert.equal((await agent.invoke('model_material_pairs', { id: 'not-a-recipe' })).ok, false)
})
