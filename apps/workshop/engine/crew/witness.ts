import { surveyWitness, type SurveyWitness } from './view-types.ts'
import type { JobContext, CrewOptions, Order } from './types.ts'
import type { Library } from '../library.ts'
import { scopeReader } from './evidence/scope.ts'
import { readingIssues } from './evidence/reading-proof.ts'
import { fullFace } from './evidence/frame.ts'
import { reviewResult } from './review/index.ts'
import { z } from 'zod'
import { need, now } from '../util.ts'
import { entryStatus } from '../production/entry.ts'
import { audit } from '../audit.ts'
import { readReferenceAlignment, readReferenceImage } from './evidence/reference.ts'
import { isolated } from './host.ts'
import { policy, recipeFor } from '../../rules/contract.ts'

export function firstGates(lib: Library, id: string) {
  const g = entryStatus(lib, id, true)
  const doc = g ? lib.read(id).doc : null
  const grade = doc?.category === 'ram' ? scopeReader(lib, doc) : undefined
  const faces =
    doc && ['ram', 'board', 'gpu'].includes(doc.category)
      ? ['front', 'back'].filter((side) => !fullFace(doc, side, grade))
      : []
  const readings = doc ? readingIssues(lib, doc) : []
  const warnings = faces.map(
    (face) => '缺少' + (face === 'front' ? '正面' : '背面') + '完整配准，未见区域按推定处理',
  )
  return {
    ok: !!g && !g.blocked && !g.pending && g.align.length >= 1 && !readings.length,
    issues: g
      ? [
          ...readings,
          ...g.issues.map((v) => v.message),
          ...(g.pending ? ['规格库仍有 ' + g.pending + ' 条候选'] : []),
        ]
      : ['项目尚未启用装配前检查'],
    metrics: {
      faces,
      warnings,
      readings,
      proof: g?.proof,
      sources: g?.photos,
      facts: g?.accepted,
      points: g?.align.length,
    },
  }
}
const logKey = (id: string) => 'crew/verification/1/' + id
const parts = z.array(z.string().trim().min(1).max(92)).min(1).max(80)
const finding = z
  .object({
    role: z.enum(['official', 'teardown', 'boardview', 'facts', 'register']),
    issue: z.string().min(4).max(450),
  })
  .strict()
export async function witness(ctx: JobContext, options: CrewOptions) {
  const { id, lib } = ctx
  const prior = firstGates(lib, id)
  if (!prior.ok) {
    const role = prior.metrics.readings.length ? 'facts' : prior.metrics.faces.length ? 'register' : undefined
    const issue = prior.metrics.readings[0] || prior.issues[0] || prior.metrics.warnings[0]
    return role && issue ? { ...prior, metrics: { ...prior.metrics, rework: [{ role, issue }] } } : prior
  }
  const { doc } = ctx.read()
  const proof = prior.metrics.proof
  need(proof, 'Missing verification proof')
  if (doc.facts.some((f) => f.quote?.startsWith('区域盲读记录/1 '))) {
    const { verifyReadings } = await import('./evidence/readings.ts')
    const checked = await verifyReadings(lib, doc)
    if (!checked.ok)
      return {
        ...checked,
        metrics: { ...prior.metrics, rework: [{ role: 'facts', issue: checked.issues[0] }] },
      }
    ctx.valid?.()
  }
  const observed = new Set<string>(),
    seen = new Set<string>(),
    asked = new Set<string>()
  const required: readonly string[] = recipeFor(doc.category).facts
  const align = Object.entries(doc.align).map(([source, v]) => ({
    source,
    side: v.side,
    photo: doc.sources.find((s) => s.id === source)?.label,
  }))
  ctx.tool(
    'crew_read_basis',
    '把采纳规格与原始正文逐条回查，返回摘要、版次与点位限制。一次即可。',
    z.strictObject({}),
    async () => {
      const normal = (x: string) => String(x).normalize('NFKC').replace(/\s+/g, ' ').trim()
      const docs = new Map<string, string[]>(),
        entered: {
          field: string
          value: string
          source: string
          page: number
          match: boolean | null
          snippet: string | undefined
          level: string
        }[] = []
      for (const f of doc.facts.filter((v) => v.status === 'accepted')) {
        const s = doc.sources.find((a) => a.id === f.source && !a.quarantine)
        if (!s) continue
        let match: boolean | null = null,
          snippet: string | undefined
        if (s.extracted) {
          if (!docs.has(s.id)) docs.set(s.id, z.array(z.string()).parse(lib.data(s.extracted)))
          const page = normal(docs.get(s.id)?.[f.page - 1] || '')
          const pos = page.indexOf(normal(f.quote))
          match = pos >= 0
          if (match) {
            seen.add(s.id)
            snippet = page.slice(
              Math.max(0, pos - 18),
              Math.min(pos + normal(f.quote).length + 22, pos + 234),
            )
          }
        }
        const key = required.includes(f.field)
        if (key || (!match && match !== null) || f.level === 'inferred') {
          entered.push({
            field: f.field,
            value: f.value,
            source: s.id,
            page: f.page,
            match,
            snippet,
            level: f.level,
          })
        }
      }
      asked.add('ref_facts')
      return {
        required,
        fields: entered,
        checkedText: [...docs.keys()],
        point: doc.board,
        align,
        photos: doc.sources.length,
        removed: doc.facts
          .filter((f) => f.status === 'rejected')
          .slice(0, 9)
          .map((v) => ({ field: v.field, reason: v.reason.slice(0, 175) })),
      }
    },
  )
  ctx.tool(
    'crew_read_image',
    '一次读取一张已配准原图和该图配准点、镜像、RMS、独立偏差。每个来源只需一次。',
    z.strictObject({ source: z.enum(align.map((q) => q.source)) }),
    async (p) => {
      if (observed.has(p.source)) return { alreadyRead: true, tip: '已读取，请基于已返回的原图检查' }
      const alignment = await readReferenceAlignment(ctx, p)
      const image = await readReferenceImage(ctx, { ...p, maxEdge: 1200 })
      observed.add(p.source)
      seen.add(p.source)
      return { ...image, alignment: alignment.alignment, issues: alignment.issues }
    },
  )
  let value: SurveyWitness | undefined
  ctx.tool(
    'crew_recheck',
    '提交独立证据复核。只能引用本轮实际读取的来源，若有缺陷须逐条指定返工。',
    z.strictObject({
      outcome: z.enum(['continue', 'repair']),
      sources: parts,
      observation: z.string().min(14).max(1100),
      limitations: z.array(z.string().min(2).max(310)).max(14),
      rework: z.array(finding).max(15),
    }),
    (p) => {
      need(firstGates(lib, id).metrics.proof === proof, '依据发生变化，请重新核验')
      need(
        p.sources.every((q) => seen.has(q)),
        '请先打开所有声称已复核的原图或正文',
      )
      if (p.outcome === 'continue') {
        need(!p.rework.length, '有待修复项目时必须退回')
        const selected = doc.sources.filter((s) => p.sources.includes(s.id))
        need(selected.some((s) => s.extracted) && asked.has('ref_facts'), '请检查资料正文和已采纳的规格')
        const alignedSides = ['front', 'back'].filter((face) => align.some((a) => a.side === face))
        const requiredSides = alignedSides.length ? alignedSides : ['front']
        need(
          requiredSides.some((face) => p.sources.some((n) => doc.align[n]?.side === face && observed.has(n))),
          '请至少读取一张已配准原图与定位信息',
        )
      } else need(p.rework.length, '请输入返工问题和证据')
      value = { ...p, proof, at: now() }
      ctx.lib.cache(logKey(id), value)
      return { filed: true, action: p.outcome }
    },
  )
  const instruction =
    '你是未参与取证的技术复核员。仅需调用 crew_read_basis 一次、对列出的每一张配准照片调用 crew_read_image 各一次、crew_recheck 一次。每张只取一次，尽量并行。回查关键规格、方向、版次、真实尺寸及独立检查点。没有同版点位图要注明限制，不能编造电路。不要要求照片中每个部件都已有模型，此阶段只审核已采纳的资料与配准。有明确证据的缺陷才退回，其他不确定性写入 limitations。提交的 sources 使用正文来源编号和已读照片编号，不要填写字段号。提交完成后立即结束。'
  const out = await isolated(
    ctx,
    instruction,
    JSON.stringify({
      product: doc.identity,
      query: ctx.order.query,
      feedback: ctx.feedback,
      limits: { rms: policy.maxRmsMM, maxCheck: policy.maxCheckMM },
      registration: align,
    }),
    { effort: 'medium', ...options, maxCalls: align.length + 9 },
  )
  return {
    ok: value?.outcome === 'continue',
    issues: value ? value.rework.map((v) => v.issue) : ['独立核查未提交有效结果'],
    metrics: { ...prior.metrics, limits: value?.limitations, rework: value?.rework },
    message: out.message,
  }
}
export function verification(lib: Library, id: string) {
  const g = firstGates(lib, id),
    v = surveyWitness(lib, id)
  return g.ok && v?.outcome === 'continue' && v.proof === g.metrics.proof
}
import { deliveryFeedback } from './feedback-checks.ts'
export function handoff(lib: Library, id: string, order?: Order) {
  const snap = lib.read(id),
    doc = snap.doc
  const a = audit(lib, doc)
  const issues = a.issues.filter((x) => x.stage !== 'release')
  const check = deliveryFeedback(lib, order)
  const passed = check.ok && verification(lib, id),
    comparison = reviewResult(lib, id, 'visual')
  return {
    ok: passed && comparison.ok && a.canSign && !issues.length && !doc.approval && !!doc.model,
    issues: [
      ...comparison.issues,
      ...(!check.ok ? check.issues : !passed ? ['证据复核已过期'] : []),
      ...issues.map((e) => e.message),
    ],
    metrics: {
      rev: snap.rev,
      stamp: a.stamp,
      proof: surveyWitness(lib, id)?.proof,
      asset: doc.model?.hash,
      comparisons: Object.keys(doc.comparisons).length,
      parts: a.metrics.parts,
    },
  }
}
