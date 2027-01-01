import { FixtureTools, sampleJob } from './crew-fixtures.ts'
import { z } from 'zod'
import { snapshotLibrary, copyRevision, copyStock } from './snapshot-fixtures.ts'
import { required } from './assertions.ts'
// Read-only source. Reproduce a registered card or board inspection inside
// a throw-away copy without running station code or changing the main job.
import fs from 'node:fs'
import { resolve, join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Library, objects } from '../engine/library.ts'
import { reviewTools, reviewResult } from '../engine/crew/review/index.ts'
import { choices, views } from '../engine/crew/review/evidence.ts'
import { need, hash, safeId } from '../engine/util.ts'
import { handoff } from '../engine/crew/witness.ts'

const id = safeId(process.argv[2]),
  rev = Number(process.argv[3])
need(Number.isSafeInteger(rev) && rev > 0, 'pass <id> <revision>')
const here = fs.realpathSync(dirname(fileURLToPath(import.meta.url)))
const root = resolve(here, '../../../storage/workshop')
const site = fs.mkdtempSync(join(here, 'crew-cert-scratch-'))
const source = snapshotLibrary(root),
  db = source.db
const lib = new Library(site)
function copy(h: string) {
  need(/^[a-f0-9]{64}$/.test(h), 'invalid object')
  const p = join(root, 'objects', h.slice(0, 2), h)
  need(fs.realpathSync(p) === p && lib.put(fs.readFileSync(p)) === h, 'object digest mismatch')
}
function project(job: string, n?: number) {
  const doc = copyRevision(source, lib, job, n)
  for (const h of objects(doc)) copy(h)
  return doc
}
try {
  db.exec('BEGIN')
  const doc = project(id, rev)
  need(doc.model, 'missing registered model')
  if (doc.model.cell) project('optics-' + id)
  for (const name of [
    'production/gate/1/' + id,
    'crew/' + id + '/survey',
    'crew/' + id + '/supplies',
    'crew/verification/1/' + id,
  ]) {
    const row = db.prepare('SELECT payload FROM cached WHERE key=?').get(name)
    if (row) {
      const data: unknown = JSON.parse(z.string().parse(row.payload))
      lib.cache(name, data)
      const digest = z.looseObject({ digest: z.string() }).safeParse(data).data?.digest
      if (digest) copy(digest)
    }
  }
  copyStock(source, lib)
  db.exec('COMMIT')
  const current = lib.head(id)
  const tools = new FixtureTools(),
    ctx = sampleJob(lib, id, 'inspection', {
      tool: tools.tool,
      change: () => {
        throw new Error('read only')
      },
    })
  reviewTools(ctx)
  const issues = z.array(z.string())
  const state = await tools.method(
    'review_status',
    z.object({ parts: z.number(), issues, metrics: z.object({ binding: z.string() }) }),
  )({})
  console.log('target', id, rev, doc.model.hash, 'parts', state.parts, 'before', state.issues.slice(0, 10))
  const p = doc.bom.parts.find((b) => b.physical && b.kind === 'base')
  const point = p ? [p.x, p.y] : [doc.identity.width / 2, doc.identity.height / 2]
  const reach = doc.identity.depth * 1.2
  console.time('probe')
  const hit = z.object({ total: z.number(), hits: z.array(z.object({ id: z.string() })) })
  const probe = await tools.method(
    'review_probe',
    z.object({ measurements: z.array(hit) }),
  )({ binding: state.metrics.binding, lines: [{ from: [...point, reach], to: [...point, -reach] }] })
  console.timeEnd('probe')
  console.log(
    'hits',
    required(probe.measurements[0]).total,
    required(probe.measurements[0]).hits.map((h) => h.id),
  )
  console.time('inspect')
  const verdict = await tools.method(
    'review_inspect',
    z.object({
      ok: z.boolean(),
      issues,
      metrics: z.object({
        checks: z
          .object({
            triangles: z.unknown(),
            topology: z.unknown(),
            stock: z.unknown(),
            zones: z.unknown(),
            panel: z.object({ mountingHoles: z.unknown() }).nullish(),
          })
          .nullish(),
      }),
    }),
  )({})
  console.timeEnd('inspect')
  const { checks } = verdict.metrics
  console.log('ok', verdict.ok, verdict.issues.slice(0, 18))
  console.log(
    'actual',
    checks?.triangles,
    checks?.topology,
    checks?.stock,
    checks?.zones,
    checks?.panel?.mountingHoles,
  )
  const visual = reviewResult(lib, id, 'visual')
  console.log(
    'next',
    visual.metrics.action,
    'remaining' in visual.metrics ? visual.metrics.remaining : undefined,
    'handoff',
    handoff(lib, id).ok,
  )
  const shot = process.argv.indexOf('--camera')
  if (verdict.ok && shot > 0) {
    // Rendering compatibility only. Do not record an AI comparison.
    const camera = new FixtureTools()
    reviewTools({ ...ctx, role: 'visual', tool: camera.tool })
    const image = z.instanceof(Uint8Array)
    const frame = camera.method(
      'review_frame',
      z.object({
        image,
        frame: z.string(),
        rendered: z.array(z.number()),
        issues,
        measurement: z.object({ method: z.unknown(), modelOccupancy: z.unknown() }),
        visible: z.array(z.unknown()),
        visibility: z.object({ targetPixels: z.unknown() }),
        needsZoom: z.boolean(),
      }),
    )
    const zoom = camera.method(
      'review_zoom',
      z.object({ image, check: z.object({ painted: z.unknown() }), issues }),
    )
    const [part, close] = process.argv.slice(shot + 1, shot + 3)
    need(part && close, '--camera <physical BOM part> <its detail photo ID>')
    for (const view of views) {
      const source = view === 'detail' ? close : choices(doc, view)[0]?.id
      need(source, 'reference missing for ' + view)
      const params = { view, source, ...(view === 'detail' ? { part } : {}) }
      const f = await frame(params)
      need(f.image.length > 1000, 'empty capture')
      console.log(
        'camera',
        view,
        f.rendered,
        f.measurement.method,
        f.measurement.modelOccupancy,
        'regions',
        f.visible.length,
        'target',
        f.visibility.targetPixels,
        'issues',
        f.issues,
      )
      if (f.needsZoom) {
        const region: [number, number, number, number] = [32, 32, 36, 36]
        const z = await zoom({ frame: f.frame, photo: region, model: region })
        need(z.image.length > 1000, 'empty crop')
        console.log('zoom', view, z.check.painted, 'issues', z.issues)
      }
    }
    const after = reviewResult(lib, id, 'visual')
    need(
      !after.ok && 'done' in after.metrics && !after.metrics.done && !handoff(lib, id).ok,
      'image rendering must never count as an approval',
    )
  }
  need(hash(current) === hash(lib.head(id)), 'inspection mutated the project')
  if (!verdict.ok) process.exitCode = 1
} finally {
  db.close()
  lib.close()
  if (dirname(site) === here && fs.realpathSync(site) === site)
    fs.rmSync(site, { recursive: true, maxRetries: 4, retryDelay: 260 })
}
