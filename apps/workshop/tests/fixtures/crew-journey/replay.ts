import { Orders } from '../../../engine/crew/store.ts'
// Replay the historical geometry and review contracts against an independent
// copy of the actual four-step job's registered sources, before any BOM edits.
import { z } from 'zod'
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { Library } from '../../../engine/library.ts'
import { objects } from '../../../engine/library.ts'
import { edit } from '../../../engine/project.ts'
import { sha } from '../../../engine/util.ts'
import { enroll } from '../../../engine/production/entry.ts'
import { witness, verification } from '../../../engine/crew/witness.ts'
import { geometryTools } from '../../../engine/crew/geometry/index.ts'
import { reviewTools } from '../../../engine/crew/review/index.ts'
import { toolsFor } from '../../../engine/stock/tools.ts'
import { sampleJob, sampleOrder, legacyTasks } from '../../crew-fixtures.ts'
import { required } from '../../assertions.ts'
import { testLibrary } from '../../support.ts'
import { copyRevision } from '../../snapshot-fixtures.ts'
import { notes, outline, segments } from './design.ts'
import { bindBoard, committed } from './profile.ts'
import { client, journal, overview, pictures, summary } from './protocol.ts'
import { chooseStock } from './driver.ts'
import type { Article } from './reference.ts'

const str = z.string(),
  num = z.number()
export async function replayGeometry(t: TestContext, source: Library, id: string, product: Article) {
  const lib = testLibrary(t, 'registered-replay')
  new Orders(lib)
  const { board, facts } = product,
    count = board ? 9 : 7
  const origin = required(
    source.history(id).find((r) => {
      const { doc } = source.read(id, r.rev)
      return !doc.model && !doc.bom.parts.length && Object.keys(doc.align).length === 3
    }),
  )
  const doc = copyRevision(source, lib, id, origin.rev)
  for (const h of objects(doc)) assert.equal(lib.put(source.get(h)), h)
  const images = pictures(overview.parse({ identity: doc.identity, board: doc.board, items: doc.sources }))
  enroll(lib, id)
  const frames: string[] = []
  const job = (role: string) =>
    sampleJob(lib, id, role, {
      order: sampleOrder(id, { query: product.query, workflow: 3, tasks: legacyTasks() }),
      session: 'replay-' + role,
      change: (op, p, bytes) => edit(lib, id, op, { rev: required(lib.head(id)).rev, ...p }, bytes),
      frame: async (bytes, parts) => ({ seq: frames.push(sha(bytes)), parts: parts.length }),
    })
  const log = journal()
  const verify = job('verify')
  const verified = await witness(verify, {
    start: async () => {
      const call = client(verify, log, product)
      const r = await call(
        'crew_read_basis',
        z.object({
          fields: z.array(z.object({ match: z.boolean() })),
          point: z.object({ mode: str }),
          checkedText: z.array(str),
          align: z.array(z.object({ source: str })),
        }),
      )
      assert.equal(r.fields.length, facts.length)
      assert.ok(r.fields.every((x) => x.match))
      assert.equal(r.point.mode, 'absent')
      const selected = [...r.checkedText]
      for (const v of r.align) {
        const seen = await call(
          'crew_read_image',
          z.object({ issues: z.array(str) }),
          { source: v.source },
          true,
        )
        assert.deepEqual(seen.issues, [])
        selected.push(v.source)
      }
      const checked = await call('crew_recheck', z.object({ action: str }), {
        outcome: 'continue',
        sources: selected,
        observation: '独立校验两面方向、四角孔心和两处保留孔心，对应规格字段逐项核对。仅用于离线测试。',
        limitations: ['静态样品没有同版布线文件，不提供网络或电气连接推断。'],
        rework: [],
      })
      assert.equal(checked.action, 'continue')
      return '核对规格与配准'
    },
  })
  assert.ok(verified.ok, summary(verified.issues))
  assert.ok(verification(lib, id))
  const shape = (role: string) => {
    const ctx = job(role)
    geometryTools(ctx)
    if (role === 'stock') {
      const stock = toolsFor(lib, {
        session: ctx.session,
        project: id,
        allowRemote: false,
        allowWrite: true,
        allowAdd: true,
        allowCheckin: false,
      })
      for (const item of stock.declarations) ctx.add(item, (p) => stock.reply(p))
    }
    return client(ctx, log, product)
  }
  const stage = z.object({ stamp: str, parts: z.array(z.object({ id: str })) })
  const stamp = z.object({ stamp: str })
  {
    const call = shape('annotate')
    const state = await call('geometry_state', stage)
    const { parts, zones } = outline(images, board)
    const saved = await call(
      'geometry_annotate',
      z.object({ ok: z.boolean(), issues: z.array(str), metrics: z.object({ sourceBoxes: num }) }),
      {
        expected: state.stamp,
        parts,
        zones,
      },
    )
    assert.ok(saved.ok, summary(saved.issues))
    assert.equal(saved.metrics.sourceBoxes, count)
  }
  {
    const call = shape('stock')
    const state = await call('geometry_state', stage)
    const items = await chooseStock(call, state.parts, true)
    const locked = await call('geometry_lock', z.object({ ok: z.boolean(), issues: z.array(str) }), {
      expected: state.stamp,
      items,
    })
    assert.ok(locked.ok, summary(locked.issues))
  }
  {
    const call = shape('model')
    const initial = await call('geometry_state', stage)
    const [base, ...other] = segments(images)
    const preview = stamp.extend({ asset: str, full: z.boolean(), frame: z.object({ parts: num }) })
    const body = await call('geometry_define', stamp, { expected: initial.stamp, groups: [base] })
    const partial = await call(
      'geometry_push',
      preview,
      { expected: body.stamp, label: '装配底板与标准件' },
      true,
    )
    assert.ok(!partial.full && partial.frame.parts === count - 2, summary(partial))
    const saved = await call('geometry_define', stamp, { expected: partial.stamp, groups: other })
    const check = await call('geometry_push', preview, { expected: saved.stamp, label: '整套校验样件' }, true)
    assert.ok(check.full && check.frame.parts === count, summary(check))
    const model = await call('geometry_commit', committed, { expected: check.stamp })
    if (board) await bindBoard(call, model, product)
    else assert.ok(model.ok, summary(model.issues))
    assert.equal(model.asset, check.asset)
    assert.deepEqual(frames, [partial.asset, check.asset])
  }
  {
    const ctx = job('inspection')
    reviewTools(ctx)
    const call = client(ctx, log, product)
    const q = await call('review_status', z.object({ parts: num }))
    assert.equal(q.parts, count)
    const verified = await call(
      'review_inspect',
      z.object({
        ok: z.boolean(),
        metrics: z.object({
          binding: str,
          checks: z.object({ geometry: z.object({ contacts: num }), zones: z.object({ holes: num }) }),
        }),
      }),
    )
    assert.ok(verified.ok, summary(verified))
    assert.equal(verified.metrics.checks.geometry.contacts, board ? 102 : 51)
    assert.equal(verified.metrics.checks.zones.holes, 6)
    const readings = await call(
      'review_probe',
      z.object({ measurements: z.array(z.object({ hits: z.array(z.object({ id: str })) })) }),
      {
        binding: verified.metrics.binding,
        lines: [
          { from: [5, 5, 10], to: [5, 5, -10] },
          { from: [44, 27, 10], to: [44, 27, -10] },
        ],
      },
    )
    assert.equal(required(readings.measurements[0]).hits.length, 0)
    assert.equal(required(required(readings.measurements[1]).hits[0]).id, 'HS1')
  }
  return {
    lib,
    images,
    log,
    visual: () => {
      const ctx = job('visual')
      reviewTools(ctx)
      return client(ctx, log, product)
    },
  }
}

export async function reviewImages(replay: Awaited<ReturnType<typeof replayGeometry>>) {
  const { images, log } = replay
  const call = replay.visual()
  const next = await call(
    'review_status',
    z.object({
      metrics: z.object({
        remaining: z.array(z.enum(['front', 'back', 'side', 'angle', 'inside', 'explode', 'clay', 'detail'])),
      }),
    }),
  )
  const remaining = next.metrics.remaining
  assert.equal(remaining.length, 8)
  for (const view of remaining) {
    const shot = await call(
      'review_frame',
      z.object({ view: str, frame: str, needsZoom: z.boolean(), issues: z.array(str) }),
      {
        view,
        source: required(
          images[view === 'inside' || view === 'explode' ? 'bare' : view === 'clay' ? 'front' : view],
        ),
        ...(view === 'detail' ? { part: 'U1' } : {}),
      },
      true,
    )
    assert.equal(shot.view, view)
    assert.deepEqual(shot.issues, [], view + ' ' + summary(shot))
    const verdict: { frame: string; verdict: string; observations: string[]; zoom?: string } = {
      frame: shot.frame,
      verdict: 'match',
      observations: notes[view],
    }
    // Keep the four original close inspections even when zoom is optional.
    if (shot.needsZoom || ['front', 'back', 'inside', 'detail'].includes(view)) {
      const box = view === 'detail' ? [14, 16, 55, 56] : [23, 20, 54, 60]
      const detail = await call(
        'review_zoom',
        z.object({ zoom: str, issues: z.array(str) }),
        { frame: shot.frame, photo: box, model: box },
        true,
      )
      assert.deepEqual(detail.issues, [], view + ' ' + summary(detail))
      verdict.zoom = detail.zoom
    }
    const decision = await call('review_decide', z.looseObject({ ok: z.boolean() }), verdict)
    assert.ok(decision.ok, summary(decision))
  }
  assert.equal(log.images.filter((t) => t === 'review_frame').length, 8)
  assert.equal(log.images.filter((t) => t === 'review_zoom').length, 4)
}
