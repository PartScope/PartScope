import { grantSchema } from '../engine/crew/donor/types.ts'
import { z } from 'zod'
import { snapshotLibrary } from './snapshot-fixtures.ts'
import { sampleJob, sampleOrder } from './crew-fixtures.ts'
import { required } from './assertions.ts'
// Read-only host replay. Deliberately do not initialize a live Library:
// even routine migrations and timestamp writes are unavailable to this utility.
// node tests/crew-donor-replay.ts <id> <expected-rev> [path-to-library] [--ready]
import assert from 'node:assert/strict'
import { safeId, hash } from '../engine/util.ts'
import { donorResult } from '../engine/crew/donor/index.ts'
import {
  donorAnnotationState,
  donorAnnotationResult,
  donorAnnotationTools,
} from '../engine/crew/donor/annotation.ts'
import { annotationBasis } from '../engine/crew/donor/annotation-frame.ts'
import { survey } from '../engine/crew/donor/annotation-survey.ts'
import { recompute, annotationRecord } from '../engine/crew/donor/annotation-ops.ts'

const args = process.argv.slice(2)
const [id, rev, root = '../../storage/workshop'] = args.filter((a) => a !== '--ready')
if (!id || !rev) throw Error('用法 node tests/crew-donor-replay.ts 工单ID 版次 [库目录] [--ready]')
safeId(id)
const lib = snapshotLibrary(root),
  db = lib.db
const read = lib.read.bind(lib)
lib.read = (key, n) => {
  assert.equal(key, id)
  const value = read(key, n)
  assert.equal(value.rev, Number(rev), '请输入当前被授权的版次')
  return value
}
lib.head = (key) => {
  const { rev, digest } = lib.read(key)
  return { rev, digest }
}
const cache = lib.cache.bind(lib)
const readCache = (key: string, ...rest: unknown[]) => {
  assert.equal(rest.length, 0, '此适配器没有写入权限')
  return cache(key)
}
lib.cache = new Proxy(cache, {
  apply(_fn, _self: unknown, args: unknown[]) {
    return readCache(z.string().parse(args[0]), ...args.slice(1))
  },
})
try {
  // A single snapshot suffices; the active worker may add measurements
  // between test runs. The replay never acquires a write transaction.
  db.exec('BEGIN')
  const row = db
    .prepare('SELECT payload FROM cached WHERE key GLOB ?')
    .get('crew/donor/1/operator/' + id + '/*')
  assert.ok(row, '未找到此单授权，禁止另发授权')
  assert.ok(row.payload != null)
  const grant = grantSchema.parse(JSON.parse(z.string().parse(row.payload)))
  const src = await donorResult(lib, id, grant)
  assert.equal(src.ok, true, src.issues.join(' / '))
  const b = annotationBasis(lib, id, src.metrics)
  assert.equal(b.frame.banks.join(','), '69,75')
  assert.equal(b.fit.banks.join(','), '75,69')
  assert.equal(b.zones.length, 8)
  const spec = await survey(b, lib.get(b.source.hash))
  const a = donorAnnotationState(lib, id, grant)
  assert.notEqual(a.phase, 'blocked', a.issues?.[0])
  const key = 'crew/donor/annotations/1/' + grant.proof
  const work = annotationRecord.nullish().parse(lib.cache(key))
  if (work?.parts.length) recompute(spec, work)
  const replay = await donorAnnotationResult(lib, id, grant)
  assert.equal(replay.ok, a.phase === 'ready', replay.issues.join(' / '))
  if (args.includes('--ready')) assert.equal(replay.ok, true, replay.issues.join(' / '))
  const head = lib.head
  lib.head = () => ({ ...required(head(id)), rev: Number(rev) + 1 })
  try {
    assert.equal((await donorAnnotationResult(lib, id, grant)).ok, false)
  } finally {
    lib.head = head
  }
  const get = lib.get
  lib.get = (h) => {
    const raw = get(h)
    if (h === b.source.hash) raw[0] = required(raw[0]) ^ 1
    return raw
  }
  try {
    assert.equal((await donorResult(lib, id, grant)).ok, false)
  } finally {
    lib.get = get
  }
  if (work?.parts.length) {
    const original = lib.cache
    lib.cache = new Proxy(original, {
      apply(_fn, _self: unknown, args: unknown[]) {
        const k = z.string().parse(args[0]),
          v = readCache(k, ...args.slice(1))
        if (k !== key) return v
        const q = annotationRecord.parse(v)
        required(q.parts[0]).x += 0.25
        const { proof: _proof, ...rest } = q
        q.proof = hash(rest)
        return q
      },
    })
    try {
      assert.equal((await donorAnnotationResult(lib, id, grant)).ok, false)
    } finally {
      lib.cache = original
    }
  }
  const order = sampleOrder(id, { key: grant.job, donor: { grant, scope: 'read-only replay' } })
  const ctx = sampleJob(lib, id, 'donorAnnotate', { order, session: 'readonly-test' })
  const { catalog } = ctx
  donorAnnotationTools(ctx)
  const names = catalog.declarations.map((t) => t.name)
  assert.ok(names.includes('donor_annotation_status'))
  const status = await catalog.reply({
    tool: 'donor_annotation_status',
    callId: 'read-once',
    arguments: { limit: 1 },
  })
  assert.equal(status.success, true)
  assert.ok(status.contentItems[0]?.text != null)
  assert.ok('stamp' in a)
  assert.equal(z.object({ stamp: z.string() }).parse(JSON.parse(status.contentItems[0].text)).stamp, a.stamp)
  const probe = await catalog.reply({
    tool: 'donor_annotation_image',
    callId: 'read-overlay',
    arguments: { overlay: 'pending', labels: true, maxEdge: 730 },
  })
  assert.ok(probe.success && probe.contentItems.some((t) => t.type === 'inputImage'))
  console.log(
    JSON.stringify(
      {
        id,
        rev: Number(rev),
        registered: src.metrics.available.map((s) => ({
          source: s.id,
          role: s.role,
          rms: required(s.transform).rms,
          maxCheck: required(s.transform).maxCheck,
          banks: required(s.transform).banks,
        })),
        phase: a.phase,
        inventory: a.inventory,
        independentlyVerified: replay.ok,
        pending: a.issues,
        negativeChecks: ['stale revision', 'mutated raw', 'unsealed or tampered positions'],
        nativeRegions: spec.regions.length,
      },
      null,
      2,
    ),
  )
} finally {
  if (db.isTransaction) db.exec('ROLLBACK')
  db.close()
}
