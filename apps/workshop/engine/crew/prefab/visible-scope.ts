import type { Project, EntryReport } from '../../project-types.ts'
// A scoped workpiece has its own independent review and stream. Unseen
// faces are never signed off, imputed from symmetry or written to the BOM.
import type { Library } from '../../library.ts'
import { alignmentProblems } from '../../audit.ts'
import { hash } from '../../util.ts'
import { policy } from '../../../rules/contract.ts'
import { scopeReader } from '../evidence/scope.ts'
import { referenceFrame } from '../evidence/frame.ts'

export interface ScopeImage {
  source: string
  side: string
  view: string
  caption: string
  owner: string
  full: boolean
  area: number
  tier: ReturnType<ReturnType<typeof scopeReader>>['tier']
  origin?: string
  rms?: number
  check?: number | null
}
export function visibleScope(lib: Library, doc: Project, rev: number, g: EntryReport) {
  if (
    !['ssd', 'board', 'ram'].includes(doc.category) ||
    !g?.blocked ||
    !g.accepted ||
    g.pending ||
    !g.issues?.length
  )
    return
  // A blocked gauge, even on the unseen side, is not waived.
  const incomplete = (v: EntryReport['issues'][number]) =>
    (v.stage === 'sources' && v.code === 'photo') ||
    (v.stage === 'align' &&
      ((v.code === 'missing' && ['front', 'back'].includes(v.target)) ||
        (v.code === 'partial_face' &&
          !!doc.align[v.target] &&
          !alignmentProblems(doc.align[v.target], doc.identity).length)))
  if (!g.issues.every(incomplete)) return
  const strict = scopeReader(lib, doc),
    images: ScopeImage[] = [],
    allowed: string[] = []
  const raw = doc.sources.filter(
    (s) =>
      s.format === 'image' &&
      !s.parent &&
      !s.quarantine &&
      s.url?.startsWith('https://') &&
      ['photo', 'teardown'].includes(s.role) &&
      ['maker', 'community', 'review'].includes(s.owner) &&
      Math.max(s.width ?? 0, s.height ?? 0) >= policy.viewMinPx,
  )
  const catalog = doc.sources.filter(
    (s) =>
      s.owner === 'maker' &&
      !s.quarantine &&
      !s.parent &&
      s.url?.startsWith('https://') &&
      ['manual', 'spec', 'drawing'].includes(s.role) &&
      s.extracted &&
      (s.chars ?? 0) > 0,
  )
  if (!catalog.length || !doc.identity.basis || !doc.identity.dimensionNote) return
  const context = raw.filter((s) => !strict(s).strict || strict(s).eligible)
  if (
    new Set(context.map((s) => s.hash)).size < 2 ||
    !context.some((s) => ['angle', 'side', 'detail', 'bare'].includes(s.view))
  )
    return
  for (const s of context) {
    const a = doc.align[s.id]
    if (
      !a ||
      a.hash !== s.hash ||
      !['front', 'back'].includes(a.side) ||
      alignmentProblems(a, doc.identity).length
    )
      continue
    const f = referenceFrame(doc, s, a)
    if (
      !f.usable ||
      (s.view !== a.side && s.view !== 'bare') ||
      (doc.category === 'ram' && (s.view !== 'front' || s.owner !== 'maker'))
    )
      continue
    if (!a.points?.some((p) => p.check)) continue
    images.push({
      source: s.id,
      side: a.side,
      view: s.view,
      caption: s.label,
      owner: s.owner,
      full: true,
      area: f.areaRatio,
      tier: strict(s).tier,
      origin: s.url,
      rms: a.rms,
      check: a.maxCheck,
    })
    allowed.push(s.id)
  }
  if (!allowed.length || images.length > 14) return
  const support = context
    .filter((s) => !allowed.includes(s.id))
    .sort((a, b) => Number(b.owner === 'maker') - Number(a.owner === 'maker'))
    .slice(0, 5)
    .map((s) => ({ source: s.id, view: s.view, owner: s.owner, caption: s.label, origin: s.url }))
  if (!support.length) return
  const limits = [
    '仅能在独立核准的原片上定位实体。未见面不镜像推断，尺寸估算不能当作装机或生产公差。',
    '不得由外观推定电路、背面、灯位、焊点或内部元件。芯片仅限本版已配准拆解图可见的封装，不凭系列资料套用。',
    '标准连接件须核对方向、版本、触点数量及间距。无法确认时保留空缺。当前结果仅供分件预览，不解除整机门禁。',
  ]
  const missing = g.issues.map((v) => v.message)
  const visible = {
    kind: doc.category === 'ram' ? 'module' : 'visible',
    base: g.proof,
    images,
    allowed,
    support,
    limits,
    missing,
  }
  return {
    ...visible,
    rev,
    proof: hash({
      schema: 'visible/v1',
      ...visible,
      identity: doc.identity,
      align: doc.align,
      files: context.map((s) => s.hash),
      documents: catalog.map((s) => s.hash),
    }),
  }
}
