import type { EntryReport, PrefabReview } from '../../project-types.ts'
import type { JobContext, CrewOptions } from '../types.ts'
// A partial assembly can be worked on independently of the finished model.
// Validate the positive evidence again. Never mark a missing photo complete.
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { need, now, hash } from '../../util.ts'
import { entryStatus } from '../../production/entry.ts'
import { alignmentProblems } from '../../audit.ts'
import { visibleScope } from './visible-scope.ts'
import { scopeReader } from '../evidence/scope.ts'
import { referenceFrame } from '../evidence/frame.ts'
import { readingIssues } from '../evidence/reading-proof.ts'
import { readReferenceImage, readReferenceAlignment } from '../evidence/reference.ts'
import { isolated } from '../host.ts'
import { policy } from '../../../rules/contract.ts'
const witnessKey = (id: string) => `crew/prefab/witness/1/${id}` as const
export const prefabKey = (id: string) => `crew/prefab/stream/1/${id}` as const
const limit = [
  '仅制作同料号实物可见的外表、导光件与能追溯到图纸的标准接口。厚度估值和轮廓依据须分开注明。',
  '未拆区域、裸板、完整背面、LED 点位和内部电路不在范围内。局部背标仅供核对，不能通过对称补齐。',
  '规格和 QVL 仅限其适用样品。不可据此生成芯片、焊点或发光分区。分件不计作整体验收。',
]
export function availableScope(lib: Library, id: string) {
  if (!id) return
  const { doc, rev } = lib.read(id)
  if (
    !['ssd', 'ram', 'board'].includes(doc.category) ||
    !doc.entryPolicy ||
    doc.sandbox ||
    doc.approval ||
    doc.model ||
    doc.factory ||
    doc.bom.parts.length
  )
    return
  const g = entryStatus(lib, id, true)
  if (!g?.blocked || g.pending || !g.accepted || readingIssues(lib, doc).length) return
  const permissible = (v: EntryReport['issues'][number]) =>
    (v.stage === 'sources' && v.code === 'photo' && v.target === 'bare') ||
    (v.stage === 'align' && v.code === 'partial_face' && doc.align[v.target]?.side === 'back')
  if (doc.category !== 'ram' || !g.issues.length || !g.issues.every(permissible))
    return visibleScope(lib, doc, rev, g)
  const grade = scopeReader(lib, doc)
  const images: import('./visible-scope.ts').ScopeImage[] = []
  for (const s of doc.sources) {
    const a = doc.align[s.id]
    if (
      !a ||
      a.hash !== s.hash ||
      s.format !== 'image' ||
      s.parent ||
      s.quarantine ||
      !['photo', 'teardown'].includes(s.role)
    )
      continue
    if (Math.max(s.width ?? 0, s.height ?? 0) < policy.viewMinPx || alignmentProblems(a, doc.identity).length)
      continue
    const scope = grade(s)
    if (!scope.strict || !scope.eligible) continue
    const frame = referenceFrame(doc, s, a)
    images.push({
      source: s.id,
      side: a.side,
      view: s.view,
      caption: s.label,
      owner: s.owner,
      full: frame.usable,
      area: frame.areaRatio,
      tier: scope.tier,
      origin: scope.parent,
      rms: a.rms,
      check: a.maxCheck,
    })
  }
  const front = images.filter((i) => i.full && i.side === 'front' && i.view === 'front')
  if (
    !front.some((i) => i.owner === 'maker' && i.tier === 'sku') ||
    !front.some((i) => i.owner !== 'maker') ||
    !images.some((i) => i.side === 'back' && i.view === 'back')
  )
    return
  const allowed = front.map((v) => v.source)
  const proof = hash({ basis: g.proof, images, limit, allowed })
  return {
    proof,
    base: g.proof,
    rev,
    images,
    allowed,
    limits: limit,
    missing: g.issues.map((v) => v.message),
  }
}
export function scopeFor(lib: Library, id: string, proof: string, reviewed = true) {
  const scope = availableScope(lib, id)
  need(scope && scope.proof === proof, '预制依据已更新，需重新核对可见范围', 409, 'STALE_SCOPE')
  if (!reviewed) return scope
  const v = lib.cache(witnessKey(id))
  need(
    v?.proof === proof &&
      v?.approved &&
      v.allowed?.length &&
      v.allowed.every((k) => scope.allowed.includes(k)),
    '尚未取得该范围的独立复核',
    409,
    'NO_WITNESS',
  )
  return { ...scope, allowed: v.allowed, limits: [...scope.limits, ...v.limits], observation: v.observation }
}
export async function reviewScope(ctx: JobContext, options: CrewOptions) {
  const { lib, id, valid } = ctx
  need(ctx.order.prefab, 'Missing prefab scope')
  const scope = scopeFor(lib, id, ctx.order.prefab.proof, false),
    doc = ctx.read().doc
  const { verifyReadings } = await import('../evidence/readings.ts')
  const check = await verifyReadings(lib, doc)
  valid()
  need(check.ok, check.issues[0] || '需重新核对资料原件', 409, 'STALE_SCOPE')
  const seen = new Set<string>(),
    support = 'support' in scope ? scope.support : []
  const facts = doc.facts
    .filter((q) => q.status === 'accepted')
    .map((q) => ({ field: q.field, value: q.value, source: q.source, level: q.level }))
  const result: { review?: PrefabReview } = {}
  if (support.length)
    ctx.tool(
      'prefab_compare',
      '检查辅助视角的原件。仅用于独立复核，不可直接取点。',
      z.strictObject({ source: z.enum(support.map((v) => v.source)) }),
      async (p) => {
        const img = await readReferenceImage(ctx, { ...p, maxEdge: 1300 })
        seen.add(p.source)
        return img
      },
    )
  ctx.tool(
    'prefab_review_image',
    '读取一张已配准原片、坐标和范围。每张各检查一次。',
    z.strictObject({ source: z.enum(scope.images.map((v) => v.source)) }),
    async (p) => {
      const alignment = await readReferenceAlignment(ctx, p)
      const image = await readReferenceImage(ctx, { ...p, maxEdge: 1300 })
      seen.add(p.source)
      return { ...image, alignment: alignment.alignment, issues: alignment.issues }
    },
  )
  ctx.tool(
    'prefab_review_submit',
    '仅批准已核实且可见的外表面。任何决定均不解除整机门禁。',
    z.strictObject({
      approved: z.boolean(),
      allowed: z.array(z.string()).max(20),
      observation: z.string().trim().min(12).max(940),
      limits: z.array(z.string().trim().min(4).max(380)).min(1).max(15),
    }),
    (p) => {
      valid()
      scopeFor(lib, id, scope.proof, false)
      need(!result.review, '已经提交复核')
      need(
        p.allowed.every((k) => scope.allowed.includes(k)),
        '只能使用范围内已校准的原片',
      )
      if (p.approved) {
        need(
          scope.images.every((i) => seen.has(i.source)),
          '请先读取每张已登记配准图',
        )
        if ('kind' in scope && scope.kind) {
          need(
            p.allowed.length && new Set(p.allowed).size === p.allowed.length,
            '独立核对需要至少一个有效可见面',
          )
          need(
            support.some((i) => seen.has(i.source)),
            '请核验至少一张不同方向的辅助原图',
          )
        } else
          need(
            p.allowed.some((k) => scope.images.find((i) => i.source === k)?.owner === 'maker'),
            '需保留实测且匹配的厂商正面',
          )
      }
      result.review = { ...p, at: now(), proof: scope.proof, session: ctx.session }
      lib.cache(witnessKey(id), result.review)
      return { recorded: true, scope: 'visible-only', approved: p.approved }
    },
  )
  const message =
    'kind' in scope && scope.kind
      ? '独立复核已配准的可见分件。并行用 prefab_review_image 查看所有 images，用 prefab_compare 核对 support 中至少一张不同角度的实物，独立确认同一产品、容量及版别、镜像、基准和残差。对每张有疑点的原图，从 allowed 排除并解释原因。背面裸板只证明该面实际可见元件。核对可见连接端分组、键位与标准件，产品图示意触点数量不准时，仅当机械图和原片键位一致才允许按标准件装配，标明与示意图的差异。缺证区域单列 limits。其余未见面不影响局部原件判定。若无足够证据拒绝预制。只用 prefab_review_submit 裁定一次后结束。'
      : '独立复核本次预制。请并行调用 prefab_review_image 逐张查阅，核对同料号、尺寸基准、方向、外露卡边、防呆键、完整正面的轮廓与检查点。区分局部背标和完整原件，不要把局部背面当成已覆盖，也不能采信不一致的背面方向。仅需裁定已证完整正面可见的分件、标准接口是否有足够依据预制。任何缺证处写入 limits。若正面或外露接口有矛盾写清依据并退回。仅用 prefab_review_submit 提交一次，结束。'
  const output = await isolated(
    ctx,
    message,
    JSON.stringify({
      product: doc.identity,
      scope,
      facts,
      board: doc.board,
      limits: { rms: policy.maxRmsMM, maxCheck: policy.maxCheckMM },
    }),
    {
      ...options,
      effort: 'medium',
      maxCalls: Math.max(24, scope.images.length * 2 + support.length * 2 + 10),
    },
  )
  valid()
  const { review } = result
  return {
    ok: !!review?.approved,
    issues: review?.approved ? [] : [review?.observation || '分件范围未获得复核'],
    metrics: { proof: scope.proof, allowed: review?.allowed, limits: review?.limits, retryable: !review },
    message: review?.observation || output.message,
  }
}
