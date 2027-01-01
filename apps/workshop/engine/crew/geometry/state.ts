import type { GeometryFault, GeometryDraft, GeometryState, LockedGroup, GeometryChoice } from './types.ts'
import type { GeometryInputs } from './contract.ts'
import type { Project, Revision } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import type { Library } from '../../library.ts'
import { Problem, hash, need, requireValue, round } from '../../util.ts'
import { profileRequired } from '../../profile.ts'
import { audit } from '../../audit.ts'
import { evidenceKey, physical, validateZone } from './evidence.ts'
import { ownerKey, paginated, localKey } from './stock.ts'
import { placements } from '../../stock/bindings.ts'
import { geometryDistributionIssues } from './receipt.ts'

const prefix = 'crew/geometry/1/'
const newDraft = (): GeometryDraft => ({
  schema: 'PartScope/crew-draft/1',
  zones: [],
  choices: [],
  groups: [],
})
const norm = (id: string) => prefix + id
const diagnostic = (id: string) => 'crew/geometry/fault/1/' + id
export function recordFault(v: GeometryState, error: unknown) {
  if (v.lib.head(v.id)?.rev !== v.rev) return
  v.lib.cache(
    diagnostic(v.id),
    error
      ? {
          key: v.key,
          code: (error && typeof error === 'object' && 'code' in error && String(error.code)) || 'INPUT',
          issue: String(error instanceof Error ? error.message : error).slice(0, 400),
        }
      : null,
  )
}
// Drafts are useful for uncommitted work. A completed work order must
// also be resumable after a cold restore that omits all replaceable caches.
const buildKey = (doc: Project, recipe: unknown, basis = evidenceKey(doc)) =>
  hash({ basis, bom: doc.bom, stock: doc.stock?.digest, recipe })
export function draftOf(lib: Library, id: string, doc = lib.read(id).doc): GeometryDraft {
  const cached = lib.cache(norm(id)) as GeometryDraft | undefined
  if (cached) return cached
  if (doc.model?.geometry && !geometryDistributionIssues(lib, doc).length) {
    const {
      recipe,
      schema: _schema,
      authority: _authority,
      evidence: _evidence,
      digest: _digest,
      ...measured
    } = lib.data(doc.model.geometry) as ReturnType<typeof import('./receipt.ts').certificate>
    return {
      ...newDraft(),
      ...recipe,
      preview: {
        key: buildKey(doc, recipe),
        asset: doc.model.hash,
        count: recipe.choices.length,
        full: true,
        metrics: measured.metrics,
        digest: hash(measured),
      },
    }
  }
  return newDraft()
}
const atom = (head: Revision, draft: unknown) => hash({ rev: head.rev, digest: head.digest, draft })
export function checkStamp(ctx: JobContext, expected: string) {
  ctx.signal?.throwIfAborted()
  const head = ctx.read()
  need(
    expected === atom(head, draftOf(ctx.lib, ctx.id, head.doc)),
    '几何工单已变化，请重新读取 geometry_state',
    409,
    'STALE',
  )
  return head
}
export function save(ctx: JobContext, draft: GeometryDraft, stamp?: string) {
  if (stamp) checkStamp(ctx, stamp)
  need(Buffer.byteLength(JSON.stringify(draft)) <= 16 * 1024 * 1024, '分件配方过大，请用阵列复用同一截面')
  ctx.lib.cache(norm(ctx.id), draft)
  return atom(ctx.read(), draft)
}

export function checkpoint(lib: Library, id: string) {
  const head = lib.read(id),
    doc = head.doc,
    draft = draftOf(lib, id, doc)
  need(draft.schema === 'PartScope/crew-draft/1', '工序草稿版本不匹配')
  const A = audit(lib, doc),
    basis = evidenceKey(doc)
  const before = A.issues
    .filter((q) => ['identity', 'sources', 'board', 'facts', 'align'].includes(q.stage))
    .map((v) => v.message)
  const bom = A.issues
    .filter((q) => q.stage === 'bom' && !['stock_stale', 'collision'].includes(q.code))
    .map((v) => v.message)
  const faults = A.issues.filter((q) => q.code === 'stock_stale').map((v) => v.message)
  const all = physical(doc),
    partById = new Map(all.map((p) => [p.id, p]))
  const rows = new Map(placements(lib, doc).map((v) => [v.owner, v]))
  const registered = new Map(draft.zones.map((v) => [v.id, v]))
  const unmarked = all.filter((p) => !p.sourceBox || !doc.align[p.proof] || p.level === 'unknown')
  // A zone is registered by the source image and its measured projection.
  // Older drafts may carry a separate display digest, which is not evidence.
  const unzoned = doc.bom.zones.filter((z) => {
    try {
      validateZone(doc, z, registered.get(z.id))
      return false
    } catch (error) {
      if (error instanceof Problem) return true
      throw error
    }
  })
  const decisions = new Map<string, GeometryChoice>()
  for (const d of draft.choices) {
    const p = partById.get(d.item.owner),
      row = rows.get(d.item.owner)
    if (!p || d.pose !== ownerKey(basis, p)) continue
    if (d.item.mode === 'library' ? row?.key !== d.item.key : !!row) continue
    decisions.set(p.id, d)
  }
  const groups = new Map<string, LockedGroup>()
  for (const g of draft.groups) {
    const p = partById.get(g.owner),
      d = decisions.get(g.owner)
    if (p && d && g.pose === localKey(doc, p, d, g.segments)) groups.set(p.id, g)
  }
  const rolesMissing = {
    annotate: [...unmarked, ...unzoned].map((q) => q.id),
    stock: all.filter((p) => !decisions.has(p.id)).map((p) => p.id),
    model: all
      .filter((p) => decisions.get(p.id)?.item.mode !== 'library' && !groups.has(p.id))
      .map((p) => p.id),
  }
  const recipe = {
    zones: draft.zones,
    choices: all.map((p) => decisions.get(p.id)).filter((x) => x != null),
    groups: all.map((p) => groups.get(p.id)).filter((x) => x != null),
  }
  const key = buildKey(doc, recipe, basis)
  const preview = draft.preview?.key === key ? draft.preview : null
  const warning = lib.cache(diagnostic(id)) as GeometryFault | undefined
  const fault = warning?.key === key ? warning : null
  return {
    lib,
    id,
    doc,
    fault,
    rev: head.rev,
    draft,
    A,
    basis,
    all,
    partById,
    stamp: atom(head, draft),
    rolesMissing,
    before,
    bom,
    faults,
    decisions,
    groups,
    recipe,
    preview,
    key,
    unmarked,
    unzoned,
  }
}
export function result(v: GeometryState, role: string) {
  const { all, doc, A, preview, decisions, groups, rolesMissing, before, bom, faults } = v
  const missing = requireValue(
    Object.hasOwn(rolesMissing, role) ? rolesMissing[role as keyof typeof rolesMissing] : undefined,
    '未知工序',
  )
  const issues = [...before, ...bom]
  if (!all.length) issues.push('缺少实体')
  if (role !== 'annotate' && rolesMissing.annotate.length)
    issues.push('需补录原图实体框和禁区 ' + rolesMissing.annotate.slice(0, 6).join('、'))
  if (role !== 'annotate') issues.push(...faults)
  if (missing.length)
    issues.push('本工序待补齐 ' + missing.length + ' 项 · ' + missing.slice(0, 10).join('、'))
  const library = [...decisions.values()].filter((d) => d.item.mode === 'library').length
  const segments = [...groups.values()].flatMap((g) => g.segments)
  const checked = !!(preview?.full && preview.asset === doc.model?.hash && doc.model?.geometry)
  const distributionIssues = A.issues.filter((q) => q.code === 'production_proof').map((q) => q.message)
  if (role === 'model') {
    if (!preview?.full) issues.push('尚未完成整机预览及量规复测')
    if (!checked) issues.push('尚未按本次配方完成模型检入')
    else issues.push(...geometryDistributionIssues(v.lib, doc))
    if (checked) issues.push(...A.issues.filter((q) => q.stage === 'model').map((q) => q.message))
  }
  const board = role === 'model' && profileRequired(doc)
  const staged = board && checked && v.draft.profilePlan?.key === v.key ? v.draft.profilePlan : null
  const pending = staged && staged.blob !== doc.profile?.blob
  if (pending && doc.profile?.blob) issues.push('交互定义已有更新，仍需重新检查并检入')
  const profile = !!(
    board &&
    checked &&
    doc.profile?.blob &&
    !pending &&
    !A.issues.some((q) => q.code === 'profile')
  )
  const stagedShare = pending ? 0.15 * staged.stages + (0.27 * staged.wired) / Math.max(1, staged.nodes) : 0
  const total =
    all.length + (role === 'model' ? 2 + Number(board) : role === 'annotate' ? doc.bom.zones.length : 0)
  const done =
    total -
    missing.length -
    Number(board && !profile) -
    (role === 'model' ? Number(!preview?.full) + Number(!checked) : 0)
  const rework: { role: string; issue: string }[] = []
  if (before.length) {
    const route: Record<string, string> = {
      identity: 'facts',
      sources: 'official',
      align: 'register',
      facts: 'facts',
      board: 'boardview',
    }
    for (const problem of A.issues) {
      const target = route[problem.stage]
      if (target && !rework.some((q) => q.role === target))
        rework.push({ role: target, issue: problem.message })
    }
  } else if (role !== 'annotate' && (bom.length || rolesMissing.annotate.length)) {
    rework.push({
      role: 'annotate',
      issue: bom[0] || '按本版原图补齐物料与安装禁区 ' + rolesMissing.annotate.slice(0, 10).join('、'),
    })
  } else if (role === 'model' && (faults.length || rolesMissing.stock.length)) {
    rework.push({
      role: 'stock',
      issue: faults[0] || '按当前实测尺寸重新匹配 ' + rolesMissing.stock.slice(0, 10).join('、'),
    })
  }
  if (role === 'model' && v.fault && !checked) {
    issues.push(v.fault.issue)
    if (
      !rework.length &&
      ['STOCK_GAUGE', 'STOCK_MISMATCH', 'STOCK_MISSING', 'STOCK_POSE'].includes(v.fault.code)
    )
      rework.push({ role: 'stock', issue: v.fault.issue })
  }
  const metrics = {
    role,
    rework,
    stamp: v.stamp,
    proof: v.basis,
    rev: v.rev,
    done,
    total,
    progress: total ? round((done + stagedShare) / total, 5) : 0,
    ...(board ? { profileRequired: board, profileImported: profile, profileDraft: staged } : {}),
    missingCount: missing.length,
    missing: missing.slice(0, 300),
    measured: {
      completed: done,
      placements: decisions.size,
      segments: segments.length,
      witnessedVertices: preview?.metrics?.vertices || 0,
      materialSamples: preview?.metrics?.samples || 0,
      previewParts: preview?.count || 0,
    },
    parts: all.length,
    sourceBoxes: all.length - v.unmarked.length,
    zones: doc.bom.zones.length - v.unzoned.length,
    nonphysical: doc.bom.parts.length - all.length,
    library,
    custom: decisions.size - library,
    defined: groups.size,
    overprints: [...groups.keys()].filter((id) => decisions.get(id)?.item.mode === 'library').length,
    segments: segments.length,
    instances: segments.reduce((s, g) => s + (g.repeat?.count || 1), library),
    previewGroups: preview?.count || 0,
    previewAsset: preview?.asset,
    geometryImported: checked,
    verifiedTriangles: preview?.metrics?.verifiedTriangles || 0,
    printed: preview?.metrics?.printed || 0,
    contacts: preview?.metrics?.contacts || 0,
    rays: preview?.metrics?.rays || 0,
    bores: preview?.metrics?.bores || 0,
    asset: checked ? doc.model?.hash : null,
    distributionIssues,
  }
  return { ok: !issues.length, issues: [...new Set(issues)], metrics }
}
export function geometryResult(lib: Library, id: string, role: string) {
  try {
    return result(checkpoint(lib, id), role)
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return { ok: false, issues: [e.message], metrics: { role, done: 0, total: 0, progress: 0, missing: [] } }
  }
}
export function summarize(v: GeometryState, role: string, q: GeometryInputs['geometry_state']) {
  const { doc, stamp, decisions, groups } = v
  const { count, page } = paginated(doc.bom.parts, q)
  const { issues, ok, metrics } = result(v, role)
  const parts = page.map((p) => ({
    ...p,
    lock: decisions.get(p.id)?.item,
    defined: groups.has(p.id),
    ...(q.recipe && groups.has(p.id) ? { recipe: groups.get(p.id) } : {}),
  }))
  const images = doc.sources.filter((s) => !s.quarantine && s.format === 'image' && !s.productionLog)
  return {
    ok,
    stamp,
    issues: issues.slice(0, 18),
    metrics: { ...metrics, missing: metrics.missing.slice(0, 160) },
    identity: doc.identity,
    count,
    parts,
    zones: doc.bom.zones,
    zoneNote: doc.zoneNote,
    images: images.map((s) => ({
      id: s.id,
      label: s.label,
      view: s.view,
      size: [s.width, s.height],
      side: doc.align[s.id]?.side,
    })),
    collisions: v.A.issues.filter((q) => q.code === 'collision').slice(0, 12),
  }
}
