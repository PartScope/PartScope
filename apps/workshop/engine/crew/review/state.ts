import type { ReviewRecords, Finding, Defect, Rework } from './records.ts'
import type { Project } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import type { Library } from '../../library.ts'
import { audit, contentDigest } from '../../audit.ts'
import { need, requireValue, hash, sha, now, normalize, safeId } from '../../util.ts'
import { policy } from '../../../rules/contract.ts'
import { choices, views, referenceGrade } from './evidence.ts'
import { statSync } from 'node:fs'
import { objects } from '../../library.ts'
import { rootIssue } from '../history.ts'
import { frameCorrection } from '../coordinate.ts'
import { admission, measured } from './gates.ts'

// Audit transcripts are private to this workshop. Keep them outside the
// content digest so recording one view does not invalidate the other seven.
const protocol = 'PartScope/crew/review/1'
export const roles = [
  'official',
  'teardown',
  'boardview',
  'facts',
  'register',
  'annotate',
  'stock',
  'model',
  'inspection',
]
export const limits = { rework: 3 }
export const by = '工坊 AI 初审 · 独立 GLB 对照'
export const topics: Record<string, string[]> = {
  front: ['整体外形与比例', '装配孔和开口', '正面标记及方向'],
  back: ['背面布局与朝向', '焊点或固定件', '背侧标识'],
  side: ['厚度与阶差', '接口方向与插合空间', '侧边接缝和缺口'],
  angle: ['材质和倒角', '装配间隙', '遮挡与轮廓'],
  inside: ['器件实装与空焊位', '孔位和接触面', '引脚与连接器'],
  explode: ['拆分次序', '活动件净空', '紧固和定位结构'],
  clay: ['实体厚度与缺件', '开孔与凹槽', '边缘及异常高光'],
  detail: ['局部文字与图形', '端子或边缘结构', '局部材质与方位'],
}
export const needsZoom = new Set<string>()
const key = (id: string, ...parts: string[]) => [protocol, safeId(id), ...parts].join('/')
// The dashboard reads progress frequently. Verify immutable blobs on first
// use and after a metadata change, without buffering every photo every poll.
const checked = new WeakMap<Library, Map<string, string>>()
function authentic(lib: Library, digest: string) {
  let seen = checked.get(lib)
  if (!seen) {
    seen = new Map()
    checked.set(lib, seen)
  }
  if (!lib.present(digest)) throw new Error('验收原件已丢失 ' + digest.slice(0, 16))
  const info = statSync(lib.path(digest), { bigint: true })
  const key = [info.dev, info.ino, info.ctimeNs, info.mtimeNs, info.size].join('/')
  if (seen.get(digest) === key) return
  need(
    sha(lib.get(digest)) === digest,
    'Review object digest mismatch ' + digest.slice(0, 16),
    409,
    'CORRUPT',
  )
  if (seen.size >= 4096) seen.clear()
  seen.set(digest, key)
}
// The transfer recipe belongs to the companion optics job. Its original
// photos are external to objects(doc), so recheck the exact captured files.
export function originals(lib: Library, doc: Project) {
  for (const digest of objects(doc)) authentic(lib, digest)
  if (doc.model?.cell) {
    const t = lib.read('optics-' + doc.id).doc.optics
    need(t?.transferSources && t.transfer, 'Missing transfer sources')
    for (const key of [t.transferSources, t.transfer.order, t.transfer.image, t.transfer.table])
      authentic(lib, key)
    for (const src of Object.values(
      (lib.data(t.transferSources) as { sources: Record<string, { sha256: string }> }).sources,
    ))
      authentic(lib, src.sha256)
  }
}
export function get<K extends keyof ReviewRecords>(
  lib: Library,
  id: string,
  ...args: [K, ...string[]]
): ReviewRecords[K] | undefined {
  const r = lib.cache(key(id, ...args)) as { item: ReviewRecords[K]; check: string } | undefined
  if (!r) return
  need(hash(r.item) === r.check, '本机验收记录指纹已变化，需重新检测', 409, 'REVIEW_RECORD')
  return r.item
}
export function put<T>(lib: Library, id: string, args: string[], value: T): T {
  const item: T = JSON.parse(JSON.stringify(value))
  lib.cache(key(id, ...args), { item, check: hash(item) })
  return item
}
export function binding(doc: Project) {
  return hash([protocol, contentDigest(doc)])
}
export function unchanged(ctx: JobContext, stamp: string) {
  ctx.signal?.throwIfAborted()
  const r = ctx.read()
  need(
    r.doc.id === ctx.id && binding(r.doc) === stamp,
    '模型或证据已经改变，请读取当前状态并重新检查',
    409,
    'STALE',
  )
  return r
}
export function baseRole(v: { stage: string; code: string }) {
  if (['identity', 'facts', 'board', 'align'].includes(v.stage))
    return { identity: 'official', facts: 'facts', board: 'boardview', align: 'register' }[v.stage]!
  if (v.stage === 'sources') return v.code === 'photo' ? 'teardown' : 'official'
  if (v.code.includes('stock')) return 'stock'
  if (v.stage === 'bom') return 'annotate'
  return 'model'
}
export function preliminary(lib: Library, doc: Project) {
  const assessment = audit(lib, doc),
    chain = admission(lib, doc)
  const rework: Rework[] = assessment.issues
    .filter((i) => !['review', 'release'].includes(i.stage))
    .map((v) => ({
      role: baseRole(v),
      issue: v.message,
      code: v.code,
      ...(v.target ? { target: v.target } : {}),
    }))
  return { audit: assessment, chain, rework: [...chain.issues, ...rework] }
}
function proof(doc: Project, role: string) {
  if (role === 'inspection') return binding(doc)
  if (role === 'model') return doc.model?.hash || '-'
  if (role === 'stock') return hash([doc.model?.hash, doc.stock])
  if (role === 'annotate') return hash([doc.model?.hash, doc.bom])
  if (role === 'register') return hash(doc.align)
  if (role === 'teardown') return hash(doc.sources.filter((s) => s.format === 'image'))
  if (role === 'facts') return hash(doc.facts)
  if (role === 'boardview')
    return hash([doc.board, doc.identity.boardNo, doc.identity.revision, doc.sources.filter((s) => s.board)])
  return hash([doc.identity, doc.sources.filter((s) => s.owner === 'maker')])
}
export function queue(lib: Library, id: string) {
  return get(lib, id, 'queue') || []
}
export function currentDefects(lib: Library, doc: Project) {
  const proofs = new Map<string, string>(),
    corrections = new Map<string, Defect['coordinateRecheck'] | null>(),
    photos = new Map<string, string[]>()
  return queue(lib, doc.id).map((t): Defect & { blocked: boolean } => {
    if (!proofs.has(t.role)) proofs.set(t.role, proof(doc, t.role))
    const blocked = t.proof === proofs.get(t.role)
    if (!blocked && t.stage === 'inspection' && t.role === 'teardown' && t.part) {
      // Extra shots can corroborate one part without answering any of the
      // others. An inspection must explicitly cite and measure each one.
      if (!photos.has(t.binding)) {
        const rev =
          t.rev ||
          lib.db
            .prepare('SELECT rev FROM revisions WHERE id=? AND at<=? ORDER BY rev DESC LIMIT 1')
            .get(doc.id, t.at)?.rev
        const prior = typeof rev === 'number' ? lib.read(doc.id, rev).doc : undefined
        const refs = new Set(prior?.sources.map((s) => s.hash) || [])
        const sources =
          prior && binding(prior) === t.binding
            ? doc.sources
                .filter(
                  (s) =>
                    !s.quarantine &&
                    !s.productionLog &&
                    !s.parent &&
                    !refs.has(s.hash) &&
                    s.format === 'image' &&
                    ['photo', 'teardown'].includes(s.role) &&
                    lib.present(s.hash),
                )
                .map((s) => s.id)
            : []
        photos.set(t.binding, sources)
      }
      const sources = photos.get(t.binding)!
      if (!sources.length || !doc.bom.parts.some((q) => q.physical && q.id === t.part))
        return { ...t, blocked: true }
      return { ...t, blocked: false, referenceRecheck: { sources } }
    }
    if (
      blocked &&
      t.stage === 'inspection' &&
      t.role === 'register' &&
      t.part &&
      doc.model?.proof &&
      doc.bom.parts.some((q) => q.physical && q.id === t.part)
    ) {
      if (!corrections.has(t.binding)) {
        const rev =
          t.rev ||
          lib.db
            .prepare('SELECT rev FROM revisions WHERE id=? AND at<=? ORDER BY rev DESC LIMIT 1')
            .get(doc.id, t.at)?.rev
        const prior = typeof rev === 'number' ? lib.read(doc.id, rev) : undefined
        const change = prior && binding(prior.doc) === t.binding ? frameCorrection(lib, doc, prior) : null
        corrections.set(t.binding, change?.proof === doc.model.proof ? change : null)
      }
      const correction = corrections.get(t.binding)
      if (correction) return { ...t, blocked: false, coordinateRecheck: correction }
    }
    return { ...t, blocked }
  })
}
export function reject(
  lib: Library,
  doc: Project,
  { issue, role, view, frame, source, part, zoom, stage }: Finding,
) {
  need(roles.includes(role) && issue.trim().length >= 8, '需要说明具体返工部位和原因')
  const id = doc.id,
    stamp = binding(doc),
    prior = queue(lib, id)
  const ticket = hash([stamp, role, view, part, normalize(issue)])
  const existing = prior.find((t) => t.id === ticket)
  if (existing) return existing
  const related = prior.filter(
    (t) =>
      t.view === view &&
      t.stage === stage &&
      t.role === role &&
      t.part === part &&
      rootIssue(t) === rootIssue({ role, view, part, issue }),
  )
  const attempts = new Set([...related.map((q) => q.binding), stamp]).size
  const item = {
    id: ticket,
    role,
    issue,
    view,
    stage,
    frame,
    source,
    zoom,
    part,
    rev: lib.head(id)?.rev,
    at: now(),
    attempts,
    binding: stamp,
    proof: proof(doc, role),
    model: doc.model?.hash || null,
  }
  put(lib, id, ['rejected', ticket], item)
  put(lib, id, ['queue'], [...prior, item])
  return item
}
export function complete(
  lib: Library,
  doc: Project,
  stage: string,
  view: string | undefined,
  receipt: string,
  explanation?: string,
) {
  const old = queue(lib, doc.id)
  const close = currentDefects(lib, doc).filter(
    (q) => q.stage === stage && q.view === view && !q.blocked && !q.coordinateRecheck && !q.referenceRecheck,
  )
  if (!close.length) return
  const ids = new Set(close.map((t) => t.id))
  for (const ticket of ids)
    put(lib, doc.id, ['resolved', ticket], { receipt, binding: binding(doc), at: now(), explanation })
  put(
    lib,
    doc.id,
    ['queue'],
    old.filter((q) => !ids.has(q.id)),
  )
}
export function compact(t: Defect) {
  return {
    role: t.role,
    issue: t.issue,
    view: t.view,
    part: t.part,
    ticket: t.id,
    attempts: t.attempts,
    source: t.source,
    ...(t.coordinateRecheck ? { coordinateRecheck: t.coordinateRecheck } : {}),
    ...(t.referenceRecheck ? { referenceRecheck: t.referenceRecheck } : {}),
  }
}
export function approval(
  lib: Library,
  doc: Project,
  view: string,
  stamp = binding(doc),
  grade = referenceGrade(lib, doc),
) {
  const r = get(lib, doc.id, 'decision', stamp, view),
    c = doc.comparisons[view]
  if (
    !r ||
    !c ||
    c.by !== by ||
    r.binding !== stamp ||
    c.digest !== contentDigest(doc) ||
    r.comparison !== hash(c) ||
    r.note !== c.note ||
    r.view !== view ||
    r.admission !== get(lib, doc.id, 'inspection', stamp)?.admission
  )
    return
  const s = choices(doc, view, grade).find((q) => q.id === r.source)
  if (!s || r.photo !== s.hash || !lib.present(c.image) || c.source !== s.id || r.model !== doc.model?.hash)
    return
  const f = get(lib, doc.id, 'frame', r.frame)
  if (
    !f ||
    f.id !== r.frame ||
    f.binding !== stamp ||
    f.photo !== s.hash ||
    f.model !== r.model ||
    f.admission !== r.admission ||
    f.source !== s.id ||
    f.view !== view ||
    f.issues.length ||
    !lib.present(f.image)
  )
    return
  if (needsZoom.has(view) && !r.zoom) return
  if (r.zoom) {
    const z = get(lib, doc.id, 'zoom', r.zoom)
    if (
      !z ||
      z.id !== r.zoom ||
      z.frame !== r.frame ||
      z.binding !== stamp ||
      z.issues.length ||
      !lib.present(z.image)
    )
      return
  }
  return r
}
export function matched(lib: Library, doc: Project, stamp = binding(doc), grade = referenceGrade(lib, doc)) {
  return views.filter((view) => approval(lib, doc, view, stamp, grade))
}
export function reviewResult(lib: Library, id: string, role: string) {
  try {
    need(role === 'inspection' || role === 'visual', '未知验收角色')
    const { doc, rev } = lib.read(id),
      stamp = binding(doc),
      inspection = get(lib, id, 'inspection', stamp)
    const { chain, rework } = preliminary(lib, doc)
    const admitted = !rework.length
    const failures = currentDefects(lib, doc).filter((t) => role === 'visual' || t.stage === 'inspection')
    const blocked = failures.filter((t) => t.blocked)
    const acknowledged = failures.filter((t) => !t.blocked)
    for (const t of blocked) rework.push(compact(t))
    if (
      inspection?.binding === stamp &&
      inspection.model === doc.model?.hash &&
      inspection.admission === chain.stamp
    ) {
      for (const issue of inspection.issues)
        if (!rework.some((t) => t.issue === issue)) rework.push({ role: 'model', issue })
    }
    const verified =
      admitted &&
      measured(inspection, doc.model, stamp, chain) &&
      !failures.some((t) => t.stage === 'inspection')
    const messages = [...new Set(rework.map((v) => v.issue))]
    if (
      !verified &&
      !messages.length &&
      !(
        measured(inspection, doc.model, stamp, chain) &&
        acknowledged.some((t) => t.coordinateRecheck || t.referenceRecheck)
      )
    ) {
      messages.push(
        (inspection ? '旧版复测记录不适用或上游依据已变。' : '') +
          '需要调用 review_inspect 对当前检入的 GLB 独立复测',
      )
      if (role === 'visual') rework.push({ role: 'inspection', issue: messages[0]! })
    }
    const grade = role === 'visual' && verified ? referenceGrade(lib, doc) : null
    const requiredViews = role === 'visual' ? views.filter((v) => choices(doc, v, grade).length > 0) : []
    const targetViews = role === 'visual' ? (requiredViews.length ? requiredViews : ['front']) : []
    const passed =
      role === 'visual' && verified
        ? matched(lib, doc, stamp, grade).filter(
            (v) => targetViews.includes(v) && !failures.some((t) => t.view === v),
          )
        : []
    const remaining = role === 'visual' ? targetViews.filter((x) => !passed.includes(x)) : []
    if (role === 'visual' && remaining.length)
      messages.push(
        '待核验 ' + remaining.map((v) => policy.comparisons[v as keyof typeof policy.comparisons]).join('、'),
      )
    if (acknowledged.some((t) => t.referenceRecheck))
      messages.push(
        '新增原片须用 ref_image 逐件核对并复测。能直接证实的部件使用 review_reference，缺口仍在则退回原工位。',
      )
    if (acknowledged.some((t) => t.coordinateRecheck))
      messages.push(
        '坐标说明已更正，按 review_status 中的 coordinateRecheck 逐件复测。仅在说明已解决问题且实测吻合时调用 review_coordinate，仍缺实证则保留退回。',
      )
    if (acknowledged.length) messages.push('新版本仍需复查上次退回的 ' + acknowledged.length + ' 处问题')
    const stopped = blocked.some((q) => q.attempts >= limits.rework)
    const done = role === 'inspection' ? Number(verified && !messages.length) : passed.length
    const total = role === 'inspection' ? 1 : Math.max(1, targetViews.length)
    const ok = !messages.length && verified && done === total
    const metrics = {
      rev,
      binding: stamp,
      role,
      total,
      done,
      progress: done / total,
      action: ok ? 'done' : stopped ? 'blocked' : rework.length ? 'rework' : !verified ? 'inspect' : 'render',
      retryable: !ok && !stopped,
      rework,
      remaining,
      passed,
      recheck: acknowledged.map(compact),
      inspected: !!verified,
      checks: admitted && inspection?.admission === chain.stamp ? inspection.metrics : null,
    }
    // Images are hashed once again at the transition. A cache entry alone
    // cannot authorize a project whose GLB, photo or comparison was replaced.
    if (ok) {
      originals(lib, doc)
      for (const view of passed) {
        const row = approval(lib, doc, view, stamp, grade)
        need(row && doc.comparisons[view], 'Missing comparison')
        authentic(lib, doc.comparisons[view].image)
        authentic(lib, requireValue(get(lib, id, 'frame', row.frame), 'Missing frame').image)
        if (row.zoom)
          authentic(lib, requireValue(get(lib, id, 'zoom', row.zoom), 'Missing detail frame').image)
      }
    }
    return { ok, issues: messages.slice(0, 48), metrics }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    const issue = String(e.message).slice(0, 700)
    return {
      ok: false,
      issues: [issue],
      metrics: {
        role,
        action: 'blocked',
        retryable: false,
        progress: 0,
        rework: [{ role: 'inspection', issue }],
      },
    }
  }
}
