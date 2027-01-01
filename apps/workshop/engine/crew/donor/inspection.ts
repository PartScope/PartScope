import type { ModelFrame } from './model.ts'
import type { CrewOptions } from '../types.ts'
import type { ModelContext, GrantRef, Progress } from './types.ts'
// A reviewer only assesses the immutable, authorized layout hypothesis.
// This inspection cannot create a source, approve an SKU or advance publication.
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { hash, need, requireValue, sha, now } from '../../util.ts'
import { isolated } from '../host.ts'
import { current } from './state.ts'
import { donorPicture } from './model-compose.ts'
const schema = 'PartScope/donor-inspection/1'
const storage = (id: string, g: GrantRef) => 'crew/donor/inspection/1/' + id + '/' + g.proof
const viewpoints = ['front', 'back', 'explode']
const comment = z.string().trim().min(10).max(520)
const decision = z.strictObject({
  model: z.string().regex(/^[0-9a-f]{64}$/),
  outcome: z.enum(['return', 'sample']),
  front: comment,
  back: comment,
  explode: comment,
  limitations: comment,
  issues: z.array(z.string().trim().min(5).max(430)).max(12),
})
const text = z.string()
const review = z.strictObject({
  schema: text,
  id: text,
  grant: text,
  session: text,
  at: text,
  level: text,
  partial: z.boolean(),
  stamp: text,
  seq: z.number(),
  preview: text,
  views: z.array(text),
  seen: z.array(z.strictObject({ id: text, hash: text, role: text })),
  review: decision,
})
const report = review.extend({ proof: text })
type Review = z.output<typeof review>
function ensureScope(a: ModelFrame) {
  const m = a.metrics
  need(
    m.partial &&
      m.level === 'inferred' &&
      m.scope === 'inferred-layout-only' &&
      m.hash === sha(a.bytes) &&
      m.sampled > 0 &&
      m.hash === a.receipt.asset,
    '独立检查仅可用于有封存帧的推定布局',
  )
  return m
}
function records(s: Progress) {
  return Object.values(s.records)
    .map(({ id, hash, role }) => ({ id, hash, role }))
    .sort((a, b) => a.id.localeCompare(b.id))
}
function checkReport(r: Review, a: ModelFrame, expected: ReturnType<typeof records>) {
  const m = ensureScope(a),
    d = decision.parse(r.review)
  need(
    r.schema === schema &&
      r.session &&
      r.at &&
      r.stamp === m.proof &&
      d.model === m.hash &&
      r.grant === m.grant &&
      r.seq === m.seq &&
      r.preview === m.preview &&
      r.level === 'inferred' &&
      r.partial === true &&
      r.views?.join() === viewpoints.join() &&
      hash(expected) === hash(r.seen) &&
      r.seen?.length === 2,
    '核对报告与本次独立阅图或几何版本不符',
  )
  need(d.outcome === 'sample' ? !d.issues.length : !!d.issues.length, '结论与待返工问题矛盾')
  return {
    ok: d.outcome === 'sample',
    issues: d.issues,
    metrics: {
      schema,
      role: 'donorInspect',
      partial: true,
      level: 'inferred',
      scope: 'inferred-layout-only',
      progress: 1,
      hash: m.hash,
      seq: m.seq,
      proof: hash(r),
      review: d,
      limits: m.limits,
      sampled: m.sampled,
      contacts: m.contacts,
      locked: m.locked,
      grant: m.grant,
      registration: m.registration,
    },
  }
}
export async function donorInspectionResult(lib: Library, id: string, grant: GrantRef) {
  try {
    const { loadState } = await import('./state.ts')
    const { donorModelFrame } = await import('./model.ts')
    const a = await donorModelFrame(lib, id, grant)
    const { proof, ...r } = requireValue(
      report.safeParse(lib.cache(storage(id, grant))).data,
      '等待独立参照复核',
    )
    need(proof === hash(r) && r.id === id, '独立检查记录不符')
    return checkReport(r, a, records(loadState(lib, id, grant)))
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return {
      ok: false,
      issues: [e.message],
      metrics: { schema, role: 'donorInspect', partial: true, level: 'inferred', progress: 0 },
    }
  }
}
export async function inspectDonor(
  ctx: ModelContext,
  mod: typeof import('./model.ts'),
  options: CrewOptions = {},
) {
  const { id, lib, session, order } = ctx
  need(order.donor && order.tasks.donorModel, 'Missing donor model')
  const g = order.donor.grant
  need(
    ctx.role === 'donorInspect' && session && session !== order.tasks.donorModel.session,
    '必须由独立工位复核本次装配',
  )
  const a = await mod.donorModelFrame(lib, id, g),
    m = ensureScope(a),
    expected = records(current(ctx))
  const views = new Set<string>()
  let pending: Review | undefined
  const missing = () => ({
    originals: expected.filter((r) => ctx.seenDonor.get(r.id) !== r.hash).map((r) => r.id),
    renders: viewpoints.filter((v) => !views.has(v)),
  })
  ctx.tool(
    'sample_view',
    '从同一 GLB 渲染独立复核视角，附量规与证据边界。',
    z.strictObject({ view: z.enum(viewpoints) }),
    async ({ view }) => {
      current(ctx)
      const image = await donorPicture(a, view)
      need(image?.length, '视图生成失败')
      current(ctx)
      views.add(view)
      return { view, image, metrics: m, missing: missing(), unknown: a.unresolved.slice(0, 26) }
    },
  )
  ctx.tool(
    'sample_review',
    '对本次推断样板给出独立意见。model 为完整 GLB 哈希。确认仅可送交用户预览时选 sample，几何或依据有错则 return 并列明问题。',
    decision,
    (q) => {
      current(ctx)
      const left = missing()
      need(!left.originals.length && !left.renders.length, '请先逐张阅读 ' + JSON.stringify(left))
      const r = {
        schema,
        id,
        grant: g.proof,
        session,
        at: now(),
        level: 'inferred',
        partial: true,
        stamp: m.proof,
        seq: m.seq,
        preview: m.preview,
        views: viewpoints,
        seen: expected,
        review: q,
      }
      const out = checkReport(r, a, expected)
      pending = r
      return { outcome: q.outcome, proof: out.metrics.proof, issues: out.issues, scope: out.metrics.scope }
    },
  )
  const request =
    '你是独立工程复核工位。仅复核同一 GLB 的银色样板可见布局用于金色参照预览，绝不审批目标实物。通过 donor_sources 和 donor_image 全幅分别看两张原件，区别机械背面对照与拆盖布局。然后用 sample_view 逐个读 back、front、explode，比较样板实物顺序、孔轴、288 触点、导光层和爆炸方向，检查是否有穿模、无证器件、错用丝印或错误补齐另一面。对比量规及遮挡，写出实际观察，调用 sample_review。一旦仅适合推定样板预览，issues 为空并在 limitations 列明未知；若影响授权范围内的可用性则退回并列位号和原因。切勿因无金色拆解而把限定参照认作金色实测。'
  const turn = await isolated(
    ctx,
    request,
    JSON.stringify({ product: g.sku, expected, scope: order.donor.scope, metrics: m, remarks: ctx.feedback }),
    { maxCalls: 38, timeout: 900000, ...options },
  )
  need(turn.calls && pending, '未提交独立阅图结论')
  const approved = pending
  const replay = await mod.donorModelFrame(lib, id, g)
  return ctx.serialize(async () => {
    const save = () => {
      const out = checkReport(approved, replay, records(current(ctx)))
      lib.cache(storage(id, g), { ...approved, proof: out.metrics.proof })
      return { ...out, message: turn.message }
    }
    return lib.db.isTransaction ? save() : lib.tx(save)
  })
}
