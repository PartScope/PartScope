// A deterministic stand-in for the app-server model's tool turns only.
// This module has no access to Library, edit, Foreman or any verifier.
import assert from 'node:assert/strict'
import { z } from 'zod'
import type { AstraChat } from '../../../engine/astra.ts'
import { required } from '../../assertions.ts'
import { responses } from '../../evidence-fixtures.ts'
import {
  article,
  views,
  size,
  measurements,
  fiducials,
  type Article,
  type offlineSources,
} from './reference.ts'
import { families, outline, segments, notes } from './design.ts'
import { client, journal, overview, pictures, summary, type Call } from './protocol.ts'

const str = z.string(),
  num = z.number()
export async function chooseStock(call: Call, parts: { id: string }[], legacy = false) {
  const { items: standards } = await call(
    'model_standard_catalog',
    z.object({
      items: z.array(z.object({ id: str, footprint: str, pins: num.nullish(), pitch: num.nullish() })),
    }),
  )
  const items: {
    owner: string
    mode: string
    note: string
    key?: string
    footprint?: string
    pins?: number
    pitch?: number
  }[] = []
  for (const p of parts) {
    const profile = families[p.id]
    if (!profile) {
      items.push({ owner: p.id, mode: 'custom', note: '本校验件专用外形与实测开孔，仅限该件' })
      continue
    }
    const meta = standards.find((v) => v.id === profile)
    assert.ok(meta, profile)
    await call('model_search', z.object({}), { q: meta.footprint, origin: 'library' })
    const built = await call(
      'model_standard_generate',
      z.object({ existing: z.boolean(), ticket: str.optional(), key: str.optional(), sha256: str }),
      { id: profile },
    )
    const record = await call(
      'model_preview',
      z.object({ sha256: str }),
      { key: built.ticket || built.key, view: 'sheet' },
      true,
    )
    assert.equal(record.sha256, built.sha256)
    const stored = built.existing
      ? built
      : await call('model_add', z.object({ key: str }), {
          ticket: built.ticket,
          ...(legacy ? { expected: record.sha256 } : {}),
          review: '核对合成校验样件四面尺寸、机械边界与独立量规。',
        })
    const verified = await call('model_standard_check', z.object({ sha256: str }), {
      key: stored.key,
      id: profile,
    })
    assert.equal(verified.sha256, built.sha256)
    items.push({
      owner: p.id,
      key: required(stored.key),
      mode: 'library',
      footprint: meta.footprint,
      note: '按独立封装机械量规和校验尺寸匹配版次',
      ...(meta.pins ? { pins: meta.pins, pitch: meta.pitch ?? undefined } : {}),
    })
  }
  return items
}

async function perform(role: string, call: Call, product: Article) {
  const { identity, sku, url, survey, imageUrl, facts, board } = product
  const count = board ? 9 : 7,
    library = count - 3
  if (role === 'collect') {
    const identified = await call('crew_identify', z.object({ identity: z.object({ sku: str }) }), identity)
    assert.equal(identified.identity.sku, sku)
    const page = await call('evidence_explore', responses.evidence_explore, { url, find: sku })
    assert.equal(page.skuOrName, true)
    const spec = await call('evidence_capture', responses.evidence_capture, {
      url,
      role: 'spec',
      owner: 'maker',
      origin: 'PartScope synthetic maker fixture',
      label: sku + ' · static envelope drawing',
      note: 'Offline test transport. Static fixture sheet only.',
    })
    assert.equal(spec.source.format, 'text')

    for (const view of views) {
      const meta = await call('evidence_capture', responses.evidence_capture, {
        url: imageUrl(view),
        role: view === 'bare' || view === 'detail' ? 'teardown' : 'photo',
        view,
        owner: 'review',
        origin: 'PartScope synthetic optical fixture',
        label: sku + ' · SYNTHETIC ' + view,
        note: 'Static calibration input for this offline journey. Not product evidence.',
      })
      assert.equal(meta.source.view, view)
      assert.equal(meta.source.width, 1800)
    }

    const index = await call('evidence_explore', responses.evidence_explore, { url: survey, find: sku })
    assert.match(required(index.excerpt).text, /no boardview/)
    const check = await call('evidence_board_absent', responses.evidence_board_absent, {
      checks: [{ url: survey, query: sku + ' boardview', outcome: 'Fixture index lists drawings only.' }],
      limitation: '此离线校验样件只有位置图，不提供电气网络。',
    })
    assert.equal(check.board.mode, 'absent')
    const current = await call('ref_overview', overview)
    assert.equal(current.identity.sku, sku)
    const source = required(current.items.find((q) => q.role === 'spec')).id
    const doc = await call('ref_text', responses.ref_text, { source, page: 1 })
    assert.ok(JSON.stringify(doc).includes(measurements))
    await call('evidence_dimensions', responses.evidence_dimensions, {
      source,
      quote: measurements,
      width: size[0],
      height: size[1],
      depth: size[2],
      note: '图内注明成品包络，包含载板、标称顶面与侧边。',
    })
    for (const [field, value, quote] of facts) {
      assert.ok(JSON.stringify(doc).includes(quote))
      const candidate = await call('evidence_nominate', responses.evidence_nominate, {
        source,
        field,
        value,
        quote,
        page: 1,
      })
      const row = required(
        (await call('ref_facts', responses.ref_facts, { candidate: candidate.candidate })).items[0],
      )
      assert.equal(row.quote, quote)
      assert.equal(row.value, value)
      if (row.status === 'candidate')
        await call('evidence_resolve', responses.evidence_resolve, {
          candidate: row.id,
          quote,
          value,
          status: 'accepted',
          reason: '逐字对应本版静态校验规格表第 1 页的 ' + field,
        })
    }
    const pending = await call('ref_facts', responses.ref_facts, { status: 'candidate' })
    for (const row of pending.items) {
      await call('evidence_resolve', responses.evidence_resolve, {
        candidate: row.id,
        quote: row.quote,
        value: row.value,
        status: 'rejected',
        reason: '演练目录仅按列出的校验规格判读，其余规则提取结果不作为新结论。',
      })
    }
    return
  }
  const current = await call('ref_overview', overview)
  assert.equal(current.identity.sku, sku)
  const images = pictures(current)
  if (role === 'layout') {
    for (const view of ['front', 'back', 'bare']) {
      const source = images[view],
        back = view === 'back'
      assert.ok(source, JSON.stringify(current.items.map((s) => [s.id, s.format, s.view])))
      await call('ref_image', z.object({}), { source, maxEdge: 960, grid: true }, true)
      const q = { source, side: back ? 'back' : 'front', points: fiducials(back) }
      const trial = await call('evidence_register', responses.evidence_register, q)
      assert.equal(trial.pass, true, summary(trial))
      const entry = await call('evidence_register', responses.evidence_register, { ...q, commit: true })
      assert.ok(
        entry.committed && required(entry.maxCheck) < 0.001 && entry.mirrored === back,
        summary(entry),
      )
    }
    const { parts, zones } = outline(images, board)
    const shot = await call(
      'geometry_photo',
      z.object({ original: z.array(num) }),
      { source: images.bare, pixels: 1000 },
      true,
    )
    assert.deepEqual(shot.original, [1800, 1152])
    const measured = await call('geometry_project', z.object({ boxes: z.array(z.unknown()) }), {
      source: images.bare,
      boxes: parts.filter((p) => p.source === images.bare).map((p) => p.box),
    })
    assert.equal(measured.boxes.length, count - 1)
    const saved = await call(
      'geometry_annotate',
      z.object({ current: z.object({ parts: num, zones: num }) }),
      { parts, zones },
    )
    assert.equal(saved.current.parts, count)
    assert.equal(saved.current.zones, 6)
    return
  }
  if (role === 'build') {
    const state = await call('geometry_state', z.object({ entries: z.array(z.object({ id: str })) }))
    assert.equal(state.entries.length, count)
    const part = await call('geometry_candidates', z.object({ count: num }))
    assert.equal(part.count, count)
    const items = await chooseStock(call, state.entries)
    const locked = await call(
      'geometry_lock',
      z.object({ saved: z.array(str), warnings: z.array(z.unknown()) }),
      { items },
    )
    assert.deepEqual(
      locked.saved,
      items.map((i) => i.owner),
      summary(locked.warnings),
    )
    const [base, ...other] = segments(images)
    const defined = z.object({ saved: z.array(str), skipped: z.array(str) })
    const push = z.object({ parts: num, defined: num, library: num, estimated: num })
    const body = await call('geometry_define', defined, { groups: [base] })
    assert.deepEqual(body, { saved: ['PCB'], skipped: [] })
    const partial = await call('geometry_push', push, { label: '装配底板与标准件' }, true)
    assert.equal(partial.library, library)
    assert.equal(partial.defined + partial.library, count - 2)
    assert.equal(partial.estimated, 2)
    const saved = await call('geometry_define', defined, { groups: other })
    assert.deepEqual(saved, { saved: ['HS1', 'F1'], skipped: [] })
    const check = await call('geometry_push', push, { label: '整套校验样件' }, true)
    assert.deepEqual(check, { parts: count, defined: 3, library, estimated: 0 })
    return
  }
  assert.equal(role, 'deliver')
  const snapshot = await call(
    'crew_preview',
    z.object({ parts: num, library: num, defined: num, estimated: num }),
    {},
    true,
  )
  assert.deepEqual(snapshot, { parts: count, defined: 3, library, estimated: 0 })
  const holes = await call('geometry_bores', z.object({ items: z.array(z.object({ count: num })) }), {
    zones: Array.from({ length: 6 }, (_, i) => 'H' + (i + 1)),
  })
  assert.equal(holes.items.length, 6)
  assert.ok(
    holes.items.every((q) => q.count === 0),
    summary(holes),
  )
  const targets = [
    ['front', 'top', undefined],
    ['back', 'bottom', undefined],
    ['inside', 'inside', undefined],
    ['side', 'edge', 'side'],
    ['angle', 'top', 'hero'],
    ['explode', 'inside', 'inboard'],
    ['clay', 'top', 'north'],
    ['detail', 'socket', 'top'],
  ] as const
  const checked: { key: string; view: string; source: string; observation: string }[] = []
  const sources = new Set<string>()
  for (const [key, view, angle] of targets) {
    const ref = key === 'inside' || key === 'explode' ? 'bare' : key === 'clay' ? 'front' : key
    const source = required(images[ref])
    sources.add(source)
    await call('ref_image', z.object({}), { source, maxEdge: 1200 }, true)
    const inspected = z.object({ view: str, count: num, ids: z.array(str) })
    const shot = await call(
      'crew_examine',
      inspected,
      {
        view,
        angle,
        ...(key === 'detail' ? { ids: ['U1'] } : key === 'side' ? { ids: ['J1', 'PCB', 'C1'] } : {}),
      },
      true,
    )
    assert.equal(shot.view, view)
    assert.ok(shot.count > 0)
    if (['front', 'back', 'inside', 'detail'].includes(key)) {
      const ids = [key === 'front' ? 'HS1' : key === 'back' ? 'PCB' : 'U1']
      const close = await call('crew_examine', inspected, { view, ids }, true)
      assert.deepEqual(close.ids, ids)
    }
    checked.push({ key, view, source, observation: notes[key].join('。') })
    if (checked.length === 1)
      await call('review_record', z.object({ compared: z.literal(true) }), {
        sources: [source],
        summary: notes.front.join('。'),
        findings: [],
        checked,
      })
  }
  const review = await call(
    'review_record',
    z.object({ compared: z.boolean(), checked: z.array(z.object({ key: str })), sources: z.array(str) }),
    {
      sources: [...sources],
      summary: '已核对六处安装孔、中央鳍片、方向和两面校验字样。',
      findings: ['静态样品没有同版布线文件，不提供电气网络推断。'],
      checked,
    },
  )
  assert.ok(review.compared)
  assert.deepEqual(review.sources, [...sources])
  assert.deepEqual(
    review.checked.map((q) => q.key),
    checked.filter((q) => ['top', 'bottom', 'inside'].includes(q.view)).map((q) => q.key),
  )
}

export function offlineDriver(
  request: Awaited<ReturnType<typeof offlineSources>>['request'],
  onFailure: (err: Error) => void,
  product = article(),
) {
  const log = journal()
  let active = 0
  const start: AstraChat = async (req, options) => {
    const ctx = required(options?.inbox)
    const { role } = ctx
    log.sessions.push(role)
    active++
    log.peak = Math.max(active, log.peak)
    try {
      const payload = z.object({ product: str, step: str }).parse(JSON.parse(req.prompt))
      assert.equal(payload.product, product.query)
      assert.equal(options?.subscriptionOnly, true)
      assert.equal(req.mode, 'stock')
      assert.equal(options?.catalog, ctx.catalog)
      ctx.event({ type: 'thread', thread: 'journey-' + log.sessions.length + '-' + role })
      await perform(role, client(ctx, log, product), product)
      return '本地隔离夹具工序已通过真实工具执行 ' + role
    } catch (reason) {
      const err = reason instanceof Error ? reason : new Error(String(reason))
      log.errors.push({ role, message: err.message, stack: err.stack?.slice(0, 620) })
      onFailure(err)
      throw err
    } finally {
      active--
    }
  }
  return { driver: { start, evidenceRequest: request }, log }
}
