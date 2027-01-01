import { Orders } from '../engine/crew/store.ts'
import { FixtureTools, sampleJob, sampleOrder, legacyTasks } from './crew-fixtures.ts'
import type { Demo } from './support.ts'
import { z } from 'zod'
import { required } from './assertions.ts'
import type { Project } from '../engine/project-types.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { demo, reference, unitReview } from './support.ts'
import { referenceTools as addReferenceTools } from '../engine/crew/evidence/reference.ts'
import { reviewInstructions, reviewTools, reviewResult } from '../engine/crew/review/index.ts'
import { views } from '../engine/crew/review/evidence.ts'
import { hash, sha } from '../engine/util.ts'
import { readGLB, io } from '../engine/stock/shape.ts'
import { writeFileSync } from 'node:fs'
import { Worker } from 'node:worker_threads'
import { contentDigest } from '../engine/audit.ts'
import { enroll } from '../engine/production/entry.ts'
import { get, put } from '../engine/crew/review/state.ts'
import { admission } from '../engine/crew/review/gates.ts'
import { evidenceKey } from '../engine/crew/geometry/evidence.ts'
import { handoff } from '../engine/crew/witness.ts'

// All image and text fixtures are the synthetic PS-04. No production
// project is approved, opened or modified by this suite.
const ticket = z.object({ ticket: z.string() })
const strings = z.array(z.string())
const checks = z.object({
  topology: z.object({ owners: z.number() }),
  triangles: z.number(),
  zones: z.object({
    holes: z.number(),
    rays: z.number(),
    blocked: z.number(),
    examples: z.array(z.object({ ids: strings })),
  }),
})
const metrics = z.object({
  binding: z.string(),
  retryable: z.boolean(),
  checks: checks.nullish(),
  rework: z.array(z.object({ role: z.string(), attempts: z.number().optional() })),
  recheck: z.array(ticket.extend({ referenceRecheck: z.object({ sources: strings }).optional() })),
})
const receipt = z.object({ recorded: z.boolean(), ticket: z.string() })
const replies = {
  review_inspect: z.object({ ok: z.boolean(), issues: strings, metrics }),
  review_part: z.object({
    entries: z.array(
      z.object({ physical: z.boolean(), explode: z.array(z.number()), description: z.string() }),
    ),
    model: z.string(),
    assembly: z.string(),
  }),
  review_status: z.object({
    metrics,
    datum: z.object({ sources: strings }).optional(),
    zones: z.array(z.object({ reason: z.string(), allowed: strings })),
  }),
  review_probe: z.object({
    measurements: z.array(z.object({ hits: z.array(z.object({ id: z.string() })) })),
  }),
  review_rework: z.object({ ok: z.boolean(), ticket }),
  review_frame: z.object({
    frame: z.string(),
    source: z.string(),
    image: z.instanceof(Buffer),
    visible: z.array(z.unknown()),
    measurement: z.unknown(),
    needsZoom: z.boolean(),
    issues: strings,
    visibility: z.object({ targetPixels: z.number().nullish() }),
  }),
  review_zoom: z.object({
    zoom: z.string(),
    image: z.instanceof(Buffer),
    issues: strings,
    check: z.unknown(),
  }),
  review_decide: z.object({
    ok: z.boolean(),
    unchanged: z.boolean().optional(),
    comparison: z.string().optional(),
    ticket: ticket.optional(),
  }),
  review_record: receipt.extend({ rays: z.number() }),
  review_coordinate: receipt,
  review_reference: receipt,
  ref_image: z.object({ image: z.instanceof(Buffer) }),
}
function requestFor(tools: FixtureTools) {
  function request<K extends keyof typeof replies>(
    k: K,
    params?: unknown,
  ): Promise<z.output<(typeof replies)[K]>>
  async function request(k: keyof typeof replies, params: unknown = {}): Promise<unknown> {
    return replies[k].parse(await tools.invoke(k, params))
  }
  return Object.assign(request, { tools: [...tools.handlers.keys()] })
}
function calls(sample: Demo, role: string, signal?: AbortSignal, withReferences = false) {
  new Orders(sample.lib)
  const tools = new FixtureTools()
  const ctx = sampleJob(sample.lib, sample.id, role, {
    ...(signal ? { signal } : {}),
    change: sample.edit,
    tool: tools.tool,
  })
  if (withReferences) addReferenceTools(ctx)
  reviewTools(ctx)
  return requestFor(tools)
}
function score(s: Demo, role = 'visual') {
  const result = reviewResult(s.lib, s.id, role)
  assert.ok('binding' in result.metrics, result.issues.join())
  return { ...result, metrics: result.metrics }
}
const photo = (s: Demo, view: string, options = {}) => ({
  view,
  source: required(reference(s.doc, view)).id,
  ...options,
})
const notes: Record<string, string[]> = {
  front: ['左下和右下外轮廓都有圆角', '四枚贯穿安装孔外面可见金属环', '正面散热件在中心，接口在两侧'],
  back: ['反面右端与正面左端处于镜像方位', '四个安装孔和正面中心一致', '背面仅存中心一枚校验芯片'],
  side: ['散热件高于周围的芯片', '一高一低的两组端子在两端', '基板下方的器件向下突出'],
  angle: ['两侧连接器与基板材质颜色不同', '中心顶部有规则的梳状结构', '两端的孔口无其他零件遮挡'],
  inside: ['去掉散热件后中心芯片露出', '基体四孔贯穿，左右各有小器件', '左右分列的接插件都有可见引脚'],
  explode: ['可见中心散热片与芯片分开', '端子的运动方向离开中心', '四个圆形安装孔仍然在基板上'],
  clay: ['中间梳状件可见材质以外的起伏', '孔洞能看到背景且有壁厚', '左右边缘保留连续弧面'],
  detail: ['夹具中央为外形校验芯片', '四边封装和外围端子轮廓独立', '芯片顶面与下方的基板可区分'],
}
test('inspection validates actual GLB. The aggregate result cannot be obtained with pre-existing images or unsupported roles', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const ctx = sampleJob(s.lib, s.id, 'inspection', { change: s.edit })
  reviewTools(ctx)
  assert.match(reviewInstructions.inspection, /review_inspect/)
  assert.equal(score(s, 'inspection').ok, false)
  assert.deepEqual(calls(s, 'model').tools, [])
  assert.ok(!calls(s, 'visual').tools.some((k) => /sign|approve|publish/.test(k)))
  const req = { tool: 'review_inspect', callId: 'unique', arguments: {} }
  const reply = await ctx.catalog.reply(req)
  assert.equal(reply.success, true)
  const verified = replies.review_inspect.parse(JSON.parse(required(reply.contentItems[0]?.text)))
  assert.ok(verified.metrics.checks)
  assert.equal(verified.ok, true, verified.issues.join())
  assert.equal(verified.metrics.checks.topology.owners, 18)
  assert.equal(verified.metrics.checks.zones.holes, 4)
  assert.equal(verified.metrics.checks.zones.rays, 20)
  assert.ok(s.doc.model != null)
  assert.equal(verified.metrics.checks.triangles, s.doc.model.summary.triangles)
  assert.deepEqual(await ctx.catalog.reply(req), reply)
  assert.equal(ctx.catalog.successes, 1)
  const inspect = calls(s, 'inspection'),
    binding = verified.metrics.binding
  const metadata = await inspect('review_part', { binding, parts: ['HS1', 'U1', 'U1'] })
  assert.equal(metadata.entries.length, 2)
  assert.ok(metadata.entries[0] && metadata.entries[1])
  assert.equal(metadata.entries[0].physical, true)
  assert.deepEqual(metadata.entries[0].explode, required(s.doc.bom.parts.find((p) => p.id === 'HS1')).explode)
  const status = await inspect('review_status')
  assert.ok(s.doc.bom.zones[0] != null)
  assert.ok(status.zones[0])
  assert.equal(status.zones[0].reason, s.doc.bom.zones[0].reason)
  assert.deepEqual(status.zones[0].allowed, s.doc.bom.zones[0].allowed)
  await assert.rejects(
    inspect('review_rework', { binding, role: 'inspection', issue: '未核对本轮安装和拆卸顺序' }),
    /当前为装配复测工位/,
  )
  assert.equal(metadata.model, s.doc.model.hash)
  assert.equal(metadata.assembly, s.doc.zoneNote)
  assert.equal(
    metadata.entries[1].description,
    required(s.doc.bom.parts.find((p) => p.id === 'U1')).description,
  )
  await assert.rejects(inspect('review_part', { binding, parts: ['NO_SUCH_PART'] }), /未登记/)
  await assert.rejects(inspect('review_part', { binding: '0'.repeat(64), parts: ['U1'] }), /改变/)
  const rep = await calls(s, 'inspection')('review_probe', {
    binding: verified.metrics.binding,
    lines: [
      { from: [5, 5, 12], to: [5, 5, -12] },
      { from: [44, 27, 12], to: [44, 27, -12] },
    ],
  })
  assert.equal(required(rep.measurements[0]).hits.length, 0)
  assert.equal(required(rep.measurements[1]?.hits[0]).id, 'HS1')
  await unitReview(s)
  assert.equal(score(s).ok, false)
  assert.equal(score(s).metrics.remaining.length, 8)
})
test('an allowed substrate with a missing physical hole fails even when a BOM exemption passes', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const bom = structuredClone(s.doc.bom)
  assert.ok(bom.zones[0] != null)
  bom.zones[0].x = 17.01
  await s.edit('bom', { bom })
  assert.ok(!s.snap().audit.issues.some((v) => !['review', 'release'].includes(v.stage)))
  const failed = await calls(s, 'inspection')('review_inspect')
  assert.equal(failed.ok, false)
  assert.ok(failed.metrics.checks)
  assert.equal(failed.metrics.checks.zones.blocked, 1)
  assert.deepEqual(required(failed.metrics.checks.zones.examples[0]).ids, ['PCB'])
  assert.equal(required(failed.metrics.rework[0]).role, 'model')
  assert.match(failed.issues.join(), /H1/)
  await assert.rejects(calls(s, 'visual')('review_frame', photo(s, 'front')), /独立实体验证/)
})
test('a process can return an exact defect once, cannot dismiss it on an unchanged model, and observes aborts', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const inspect = calls(s, 'inspection')
  const checked = await inspect('review_inspect')
  const defect = {
    role: 'model',
    issue: 'H1 孔的边缘有不应出现的封堵几何，需重建主体',
    part: 'PCB',
    binding: checked.metrics.binding,
  }
  const a = await inspect('review_rework', defect)
  assert.deepEqual(await inspect('review_rework', defect), a)
  assert.equal(score(s, 'inspection').ok, false)
  assert.equal(score(s, 'inspection').metrics.rework.length, 1)
  assert.equal((await inspect('review_inspect')).ok, false)
  await s.edit('identity', { identity: { scopeNote: '测试更改无关项，GLB 未更新' } })
  assert.equal((await inspect('review_inspect')).ok, false)
  await assert.rejects(inspect('review_rework', defect), /改变/)
  const c = new AbortController()
  c.abort()
  await assert.rejects(calls(s, 'inspection', c.signal)('review_inspect'), /abort/i)
})
test(
  'eight real offline camera captures, calibrated paired zoom, duplicate suppression and invalidation',
  { timeout: 180000 },
  async (t) => {
    const s = await demo()
    t.after(() => s.dispose())
    const inspect = calls(s, 'inspection'),
      v = calls(s, 'visual')
    await assert.rejects(v('review_frame', photo(s, 'front')), /独立实体验证/)
    const first = await inspect('review_inspect')
    assert.ok(first.ok)
    await assert.rejects(
      v('review_frame', photo(s, 'front', { source: required(reference(s.doc, 'back')).id })),
      /视角|方向/,
    )
    await assert.rejects(v('review_frame', photo(s, 'front', { peel: ['PCB'] })), /全景/)
    await assert.rejects(v('review_frame', photo(s, 'detail', { part: 'U1', peel: ['PCB'] })), /移除/)
    const initial = required(s.lib.head(s.id)).rev,
      hashes = new Set<string>()
    let fprevious: { frame: string; zoom?: string } | undefined
    for (const view of views) {
      const rendered = await v('review_frame', photo(s, view, view === 'detail' ? { part: 'U1' } : {}))
      assert.ok(Buffer.isBuffer(rendered.image))
      assert.equal((await sharp(rendered.image).metadata()).width, 1863)
      assert.ok(rendered.visible.length)
      assert.deepEqual(rendered.issues, [], view + ' ' + JSON.stringify(rendered.measurement))
      const q: { frame: string; verdict: string; observations: string[]; zoom?: string } = {
        frame: rendered.frame,
        verdict: 'match',
        observations: required(notes[view]),
      }
      if (rendered.needsZoom || view === 'front' || view === 'back') {
        if (rendered.needsZoom) await assert.rejects(v('review_decide', q), /放大/)
        const area = view === 'detail' ? [14, 16, 49, 58] : [31, 24, 38, 52]
        if (view === 'front') {
          await assert.rejects(
            v('review_zoom', { frame: q.frame, photo: [96, 95, 30, 20], model: area }),
            /百分比/,
          )
          const wrong = await v('review_zoom', {
            frame: q.frame,
            photo: [4, 5, 16, 15],
            model: [39, 29, 25, 37],
          })
          assert.ok(wrong.issues.some((t) => t.includes('模型框外')))
          await assert.rejects(v('review_decide', { ...q, zoom: wrong.zoom }), /模型框外/)
        }
        const z = await v('review_zoom', { frame: q.frame, photo: area, model: area })
        assert.deepEqual(z.issues, [], view + ' ' + JSON.stringify(z.check))
        assert.ok(z.image.length > 2000)
        q.zoom = z.zoom
        if (fprevious)
          await assert.rejects(v('review_decide', { ...q, zoom: fprevious.zoom }), /不属于此画面/)
      }
      if (view === 'front') {
        await assert.rejects(
          v('review_decide', { ...q, observations: ['这里的零件无法确认', ...q.observations.slice(1)] }),
          /Unverified observation/,
        )
        await assert.rejects(
          v('review_decide', {
            ...q,
            observations: ['Cannot confirm the mounting holes', ...q.observations.slice(1)],
          }),
          /Unverified observation/,
        )
        await assert.rejects(
          v('review_decide', { ...q, observations: Array<string>(3).fill('已经观察过此零件外形') }),
          /独立/,
        )
        await assert.rejects(
          v('review_decide', {
            ...q,
            observations: ['机身左侧固定孔被遮挡，无法核实孔位', ...q.observations.slice(1)],
          }),
          /Unverified observation/,
        )
        fprevious = q
      }
      const r = await v('review_decide', q)
      assert.equal(r.ok, true)
      const stored = s.lib.read(s.id).doc.comparisons[view]
      assert.ok(stored != null)
      hashes.add(stored.image)
      assert.equal(stored.source, rendered.source)
      assert.notEqual(stored.image, required(reference(s.doc, view)).hash)
      assert.notEqual(stored.image, sha(rendered.image))
      assert.equal(hash(stored), r.comparison)
      assert.equal((await v('review_decide', q)).unchanged, true)
    }
    assert.equal(hashes.size, 8)
    assert.equal(required(s.lib.head(s.id)).rev, initial + 8)
    assert.equal(score(s).ok, true, score(s).issues.join())
    assert.equal(score(s, 'inspection').ok, true)
    assert.equal(s.lib.read(s.id).doc.approval, null)
    // Pre-upgrade machine results cannot reauthorize a previous comparison.
    const binding = score(s).metrics.binding
    const { admission: discarded, ...legacy } = required(get(s.lib, s.id, 'inspection', binding))
    assert.ok(discarded)
    put(s.lib, s.id, ['inspection', binding], legacy)
    assert.equal(score(s).ok, false)
    assert.equal(required(score(s).metrics.rework[0]).role, 'inspection')
    assert.equal(score(s).metrics.done, 0)
    await assert.rejects(v('review_decide', fprevious), /review_inspect/)
    assert.equal((await calls(s, 'inspection')('review_inspect')).ok, true)
    assert.equal(score(s).ok, true)
    // Enrollment changes workflow requirements outside the document. Even
    // eight real, unmodified renders of an earlier fixture must be rejected.
    const rev = required(s.lib.head(s.id)).rev
    enroll(s.lib, s.id)
    const recheck = score(s)
    assert.equal(recheck.ok, false)
    assert.equal(recheck.metrics.passed.length, 0)
    assert.equal(recheck.metrics.done, 0)
    assert.equal(recheck.metrics.remaining.length, 8)
    assert.equal(recheck.metrics.inspected, false)
    assert.equal(recheck.metrics.checks, null)
    assert.ok(recheck.metrics.rework[0] != null)
    assert.equal(recheck.metrics.rework[0].role, 'model')
    assert.match(recheck.issues.join(), /正式装配收据/)
    assert.equal((await calls(s, 'inspection')('review_inspect')).ok, false)
    await assert.rejects(v('review_frame', photo(s, 'front')), /正式装配收据/)
    assert.ok(fprevious != null)
    await assert.rejects(
      v('review_zoom', { frame: fprevious.frame, photo: [20, 20, 20, 20], model: [20, 20, 20, 20] }),
      /正式装配收据/,
    )
    await assert.rejects(v('review_decide', fprevious), /正式装配收据/)
    assert.equal(handoff(s.lib, s.id).ok, false)
    assert.equal(required(s.lib.head(s.id)).rev, rev)
    await s.edit('identity', { identity: { scopeNote: '实拍归属发生变化，重新核对原件' } })
    assert.equal(score(s).metrics.remaining.length, 8)
    assert.equal(score(s, 'inspection').ok, false)
    await assert.rejects(v('review_decide', fprevious), /证据已经改变/)
  },
)
test('admission distinguishes dedicated receipts and binds annotations, host supply and independent witness', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const d = structuredClone(s.doc),
    { lib } = s
  // Deliberately incomplete documents, only to exercise the routing layer.
  // None is committed, certified or supplied to a worker.
  d.sandbox = false
  for (const id of ['edition-20', 'tachyon-ice', 'pro6000', 'noctua4080']) {
    d.id = id
    d.category = ['edition-20', 'tachyon-ice'].includes(id) ? 'board' : 'gpu'
    const text = d.category === 'board' ? /主板车间/ : /显卡车间/
    assert.match(required(admission(lib, d).issues[0]).issue, text)
    assert.ok(d.model != null)
    d.model.geometry = d.model.hash
    const geometry = admission(lib, d)
    assert.doesNotMatch(geometry.issues.map((q) => q.issue).join(), text)
    assert.ok(geometry.issues.some((q) => q.role === 'register' && q.issue.includes('独立见证')))
    delete d.model.geometry
  }
  d.id = 'edition-20'
  d.category = 'board'
  const proof = evidenceKey(d)
  const w = { outcome: 'continue', proof, sources: d.sources.map((r) => r.id), rework: [] }
  const key = (k: string) => 'crew/' + d.id + '/' + k
  const save = (k: string, n: number) => {
    const digest = lib.putJSON({ proof, n })
    lib.cache(key(k), { digest, gate: proof })
    return digest
  }
  const witness = 'crew/verification/1/' + d.id
  lib.cache(witness, w)
  assert.ok(d.model != null)
  d.model.proof = proof
  Object.assign(d.model, { panel: { provenance: {} } })
  assert.ok(d.model.panel != null)
  const p = d.model.panel.provenance
  const issues = () =>
    admission(lib, d)
      .issues.map((q) => q.issue)
      .join()
  assert.match(issues(), /主工坊实物标注/)
  assert.match(issues(), /主工坊公共件/)
  assert.ok(p != null)
  p.hostSurvey = save('survey', 1)
  required(p).hostSupply = save('supplies', 2)
  assert.match(issues(), /旧版主板收据/)
  p.witness = hash(w)
  assert.doesNotMatch(issues(), /旧版主板收据/)
  const earlier = admission(lib, d).stamp
  p.hostSurvey = save('survey', 3)
  assert.notEqual(earlier, admission(lib, d).stamp)
  save('supplies', 4)
  assert.match(issues(), /旧版主板收据/)
  p.hostSupply = save('supplies', 2)
  assert.doesNotMatch(issues(), /旧版主板收据/)
  lib.cache(witness, { ...w, at: 'a new independent review' })
  assert.match(issues(), /旧版主板收据/)
  d.model.cell = d.model.hash
  assert.match(issues(), /多套装配收据/)
})
test(
  'occluded detail and unresolved surface rework cannot be marked complete',
  { timeout: 60000 },
  async (t) => {
    const s = await demo()
    t.after(() => s.dispose())
    assert.equal((await calls(s, 'inspection')('review_inspect')).ok, true)
    const v = calls(s, 'visual'),
      x = await v('review_frame', photo(s, 'detail', { part: 'U2' }))
    assert.equal(x.visibility.targetPixels, 0)
    assert.match(x.issues.join(), /遮挡/)
    const returned = await v('review_decide', {
      frame: x.frame,
      verdict: 'rework',
      role: 'model',
      issue: '中心背面 U2 应能从当前拆分位置看见，检查外壳间隙',
    })
    assert.equal(returned.ok, false)
    const repeated = await v('review_decide', {
      frame: x.frame,
      verdict: 'rework',
      role: 'model',
      issue: '中心背面 U2 应能从当前拆分位置看见，检查外壳间隙',
    })
    assert.equal(required(returned.ticket).ticket, required(repeated.ticket).ticket)
    await assert.rejects(
      v('review_decide', { frame: x.frame, verdict: 'match', observations: required(notes.detail) }),
      /已知缺陷/,
    )
    assert.equal(Object.keys(s.lib.read(s.id).doc.comparisons).length, 0)
    assert.equal(required(score(s).metrics.rework[0]).role, 'model')
    assert.equal(z.object({ view: z.string() }).parse(score(s).metrics.rework[0]).view, 'detail')
  },
)
test(
  'single-finish replacements are remeasured with bounded retry, then a repaired model can pass',
  { timeout: 60000 },
  async (t) => {
    const s = await demo()
    t.after(() => s.dispose())
    const inspect = calls(s, 'inspection')
    assert.ok(s.doc.model != null)
    const file = s.lib.get(s.doc.model.hash),
      { doc } = await readGLB(file)
    for (let i = 1; i <= 3; i++) {
      for (const m of doc.getRoot().listMaterials())
        m.setBaseColorFactor([0.1 + 0.01 * i, 0.13, 0.11, 1])
          .setMetallicFactor(0.1)
          .setRoughnessFactor(0.5)
      const bytes = Buffer.from(await io().writeBinary(doc))
      await s.edit('model', { filename: 'wrong.glb' }, bytes)
      assert.equal(score(s, 'inspection').ok, false)
      const trial = await inspect('review_inspect')
      assert.equal(trial.ok, false)
      assert.match(trial.issues.join(), /纯色表面/)
      assert.equal(required(trial.metrics.rework[0]).attempts, i)
      assert.equal(trial.metrics.retryable, i < 3)
    }
    await s.edit('model', { filename: 'restored.glb' }, file)
    const repaired = await inspect('review_inspect')
    assert.ok(repaired.ok, repaired.issues.join())
  },
)
test('verified bytes on disk change without an edit', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const inspect = calls(s, 'inspection')
  assert.ok((await inspect('review_inspect')).ok)
  assert.ok(s.doc.model != null)
  const path = s.lib.path(s.doc.model.hash),
    b = s.lib.get(s.doc.model.hash)
  b[b.length - 1] = required(b.at(-1)) ^ 1
  writeFileSync(path, b)
  const corrupt = reviewResult(s.lib, s.id, 'inspection')
  assert.equal(corrupt.ok, false)
  assert.match(corrupt.issues.join(), /digest mismatch/)
})
test(
  'the independent receipt replayer can reuse the inspection solver from a worker without waiting on itself',
  { timeout: 15000 },
  async (t) => {
    const s = await demo()
    t.after(() => s.dispose())
    const state = s.lib.read(s.id)
    assert.ok(state.doc.model != null)
    state.doc.model.cell = s.lib.putJSON({ forged: true })
    const snap = s.lib.commit(state.doc, state.rev, 'negative fixture')
    const w = new Worker(new URL('../engine/crew/review/worker.ts', import.meta.url), {
      workerData: {
        scope: 'crew-inspect/1',
        base: s.dir,
        id: s.id,
        rev: snap.rev,
        content: contentDigest(snap.doc),
      },
      execArgv: [],
    })
    t.after(() => w.terminate())
    const m = await new Promise((resolve, reject) => {
      w.once('message', resolve)
      w.once('error', reject)
      w.once('exit', (code) => reject(new Error('unexpected worker exit ' + code)))
    })
    assert.match(z.object({ failure: z.string() }).parse(m).failure, /显卡车间独立复测未通过/)
  },
)

test('inspection notes need fresh readings and a real probe, cannot clear tickets or complete another stage', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const call = calls(s, 'inspection'),
    x = await call('review_inspect'),
    binding = x.metrics.binding
  const data = {
    binding,
    part: 'HS1',
    observation: 'X44 Y27 的正向测线首先命中散热片。',
    limit: '未检查另一面的夹具。',
  }
  await assert.rejects(call('review_record', data), /review_part/)
  await call('review_part', { binding, parts: ['HS1'] })
  await assert.rejects(call('review_record', data), /review_probe/)
  await call('review_probe', { binding, lines: [{ from: [44, 27, 12], to: [44, 27, -12] }] })
  const issue = { binding, part: 'HS1', role: 'model', issue: '固定孔背面缺少可见金属扣件' }
  await call('review_rework', issue)
  const ok = await call('review_record', data)
  assert.equal(ok.recorded, true)
  assert.equal(ok.rays, 1)
  assert.deepEqual(await call('review_record', data), ok)
  assert.equal(score(s, 'inspection').ok, false)
  assert.equal(score(s, 'inspection').metrics.rework.length, 1)
  assert.equal(score(s, 'visual').metrics.done, 0)
  const { inspectionNotes } = await import('../engine/crew/review/observations.ts')
  const { admission } = await import('../engine/crew/review/gates.ts')
  assert.equal(inspectionNotes(s.lib, s.id, binding, admission(s.lib, s.doc).stamp).length, 1)
  assert.deepEqual(inspectionNotes(s.lib, s.id, binding, 'changed'), [])
  const second = calls(s, 'inspection')
  await assert.rejects(second('review_record', data), /review_part/)
  await assert.rejects(call('review_record', { ...data, binding: '0'.repeat(64) }), /变化|改变/)
})

test('a two-sided datum clarification requires independent readings for each exact ticket and does not release geometry', async (t) => {
  const s = await demo()
  t.after(() => s.dispose())
  const { lib, id } = s
  const prev = lib.read(id)
  // Only the isolated synthetic fixture is used here.
  const ids = Object.keys(prev.doc.align).slice(1, 3)
  for (const id of ids) required(prev.doc.sources.find((v) => v.id === id)).role = 'photo'
  assert.ok(prev.doc.model != null)
  prev.doc.model.proof = evidenceKey(prev.doc)
  const before = lib.commit(prev.doc, prev.rev, 'test fixture')
  const call = calls(s, 'inspection', undefined, true),
    old = score(s, 'inspection').metrics.binding
  const defect = async (part: string, role: string, issue: string) =>
    (await call('review_rework', { binding: old, part, role, issue })).ticket.ticket
  const a = await defect('HS1', 'register', '说明未列盖板和裸板两种状态，保留已测点位')
  const b = await defect('U1', 'register', '芯片的实际安装高度仍需要侧视尺图')
  const c = await defect('HS1', 'model', '仍缺锁销，补充盖板上的锁定几何')
  const write = (doc: Project, note: string) => lib.commit(doc, required(lib.head(id)).rev, note)
  const updated = structuredClone(before.doc)
  updated.identity.dimensionNote = '剖视图左上为坐标原点，正背面同时标定，盖板与裸板厚度分别标注。'
  assert.ok(updated.model != null)
  updated.model.proof = evidenceKey(updated)
  lib.cache('crew/verification/1/' + id, {
    outcome: 'continue',
    proof: updated.model.proof,
    sources: ids,
    rework: [],
  })
  write(updated, 'arbitrary edit')
  assert.equal(score(s, 'inspection').metrics.recheck.length, 0)
  write(before.doc, 'undo')
  write(updated, '校正坐标原点及参照范围说明 · ' + ids.join(' / '))
  const status = await call('review_status', {}),
    binding = status.metrics.binding
  assert.deepEqual(required(status.datum).sources, ids)
  assert.deepEqual(
    status.metrics.recheck.map((r) => r.ticket),
    [a, b],
  )
  const data = {
    binding,
    ticket: a,
    part: 'HS1',
    sources: ids,
    observation: '中心实测 x44 y27，盖板与板身使用相同原点，说明补充了盖板在位的基准。',
    limit: '只确认平面原点，未确认芯片厚度。',
  }
  await assert.rejects(call('review_coordinate', data), /review_inspect/)
  const r = await call('review_inspect')
  assert.equal(r.ok, false)
  assert.deepEqual(
    r.metrics.recheck.map((q) => q.ticket),
    [a, b],
  )
  await assert.rejects(call('review_coordinate', { ...data, ticket: c }), /当前部件/)
  await assert.rejects(call('review_coordinate', { ...data, sources: [ids[1], ids[0]] }), /按顺序/)
  await assert.rejects(call('review_coordinate', data), /ref_image/)
  for (const source of ids) await call('ref_image', { source, maxEdge: 300 })
  await assert.rejects(call('review_coordinate', data), /review_part/)
  await call('review_part', { binding, parts: ['HS1'] })
  await assert.rejects(call('review_coordinate', data), /review_probe/)
  await call('review_probe', { binding, lines: [{ from: [44, 27, 50], to: [44, 27, -50] }] })
  assert.equal((await call('review_coordinate', data)).ticket, a)
  await assert.rejects(call('review_coordinate', data), /当前部件/)
  assert.equal(score(s, 'inspection').ok, false)
  assert.deepEqual(
    score(s, 'inspection').metrics.rework.map((t) => ticket.parse(t).ticket),
    [c],
  )
  assert.deepEqual(
    score(s, 'inspection').metrics.recheck.map((t) => t.ticket),
    [b],
  )
  assert.ok(before.doc.model != null)
  lib.cache('crew/verification/1/' + id, { outcome: 'continue', proof: before.doc.model.proof })
  assert.equal(score(s, 'inspection').metrics.recheck.length, 0)
  assert.equal(score(s, 'inspection').metrics.rework.length, 2)
  assert(!lib.read(id).doc.approval)
})

test('a photo addition cannot clear a mechanical request without a current independent view, read and probe', async (t) => {
  const { referenceTools } = await import('../engine/crew/evidence/reference.ts')
  const { requestsFor, answerRequests, withResponses } = await import('../engine/crew/evidence/responses.ts')
  const { checkNewEvidence } = await import('../engine/crew/unchanged.ts')
  const { compact, reject } = await import('../engine/crew/review/state.ts')
  const s = await demo()
  t.after(() => s.dispose())
  const { lib, id } = s,
    latest = lib.read(id)
  const picture = latest.doc.sources.find(
    (x) => x.format === 'image' && latest.doc.align[x.id]?.side === 'front' && x.role === 'drawing',
  )
  assert.ok(picture != null)
  picture.role = 'photo'
  const part = 'HS1',
    back = latest.doc.sources.find((x) => latest.doc.align[x.id]?.side === 'back')
  const base = structuredClone(latest.doc)
  base.sources = base.sources.filter((x) => x.id !== picture.id)
  const old = lib.commit(base, latest.rev, 'isolated test before photo')
  const ticket = compact(
    reject(lib, base, {
      role: 'teardown',
      part,
      stage: 'inspection',
      issue: '补同一零件带标尺正面实拍，确认孔距与盖板位置。',
    }),
  )
  // The old teardown reader consumes the persisted batch before conversion to four steps.
  const order = sampleOrder(id, {
    key: 'test-photos',
    plugin: 'workcell',
    rev: old.rev,
    workflow: 3,
    tasks: legacyTasks(),
  })
  required(order.tasks.teardown).returnBatch = { at: 'test', by: 'inspection' }
  order.feedback.push({ ...ticket, rev: old.rev, note: ticket.issue, by: 'inspection', at: 'test' })
  lib.commit(latest.doc, old.rev, 'isolated test photo addition')
  const make = (role: string) => {
    const tools = new FixtureTools()
    const ctx = sampleJob(lib, id, role, { order, session: role, tool: tools.tool })
    referenceTools(ctx)
    reviewTools(ctx)
    return { ctx, call: requestFor(tools) }
  }
  const collector = make('teardown'),
    ctx = collector.ctx
  assert.equal(required(requestsFor(ctx)[0]).ticket, ticket.ticket)
  const item = {
    index: 0,
    status: 'candidate' as const,
    sources: [picture.id],
    observation: '校验夹具中心具有十字基准，孔心位置可量。',
  }
  assert.throws(() => answerRequests(ctx, [item]), /ref_image/)
  await collector.call('ref_image', { source: picture.id, maxEdge: 400 })
  answerRequests(ctx, [{ ...item, status: 'partial' }])
  const partial = withResponses(ctx, { ok: true, issues: [], metrics: {} })
  assert.ok('sourceCoverage' in partial.metrics && partial.metrics.sourceCoverage === true)
  assert.equal(checkNewEvidence(lib, order, 'teardown', partial).ok, false)
  answerRequests(ctx, [item])
  const proposal = withResponses(ctx, { ok: true, issues: [], metrics: {} })
  assert.equal(checkNewEvidence(lib, order, 'teardown', proposal).ok, true)
  const { call } = make('inspection'),
    inspection = await call('review_inspect')
  assert.equal(inspection.ok, false)
  const binding = inspection.metrics.binding
  assert.deepEqual(required(inspection.metrics.recheck[0]?.referenceRecheck).sources, [picture.id])
  const data = {
    binding,
    ticket: ticket.ticket,
    part,
    sources: [picture.id],
    observation: '实测 X44 Y27 对应正面原图中心的盖板与立柱，中心线与校验标线重合。',
    limit: '仅限校验夹具的正面基准。',
  }
  await assert.rejects(call('review_reference', data), /ref_image/)
  await call('ref_image', { source: picture.id, maxEdge: 400 })
  assert.ok(back != null)
  await assert.rejects(call('review_reference', { ...data, sources: [back.id] }), /ref_image/)
  await assert.rejects(call('review_reference', data), /review_part/)
  await call('review_part', { binding, parts: [part] })
  await assert.rejects(call('review_reference', data), /review_probe/)
  await call('review_probe', { binding, lines: [{ from: [44, 27, 55], to: [44, 27, -55] }] })
  assert.equal((await call('review_reference', data)).recorded, true)
  assert.equal(score(s, 'inspection').ok, true)
  assert.equal(score(s, 'visual').ok, false)
  assert(!lib.read(id).doc.approval)
})
