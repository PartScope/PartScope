import type { XY, Source, Project } from '../project-types.ts'
import {
  surveyIndex,
  type SurveyData,
  type ViewBasis,
  type ImageSource,
  type PhotoRecord,
  type ReviewedPhoto,
  type PhotoMarks,
  type PhotoDraft,
} from './view-types.ts'
// Independent pixel observations of the same component across different
// photographs. These are never board-plane homographies, dimensions or BOM edits.
import type { Library } from '../library.ts'
import { hash, need, sha, now } from '../util.ts'
import { z } from 'zod'
import { photoRecord, storePhotoRecord, previousDraft, intact } from './view-history.ts'
export const eligible = (s: Source | undefined): s is ImageSource =>
  !!(
    s?.format === 'image' &&
    !s.parent &&
    !s.quarantine &&
    !s.productionLog &&
    ['photo', 'teardown'].includes(s.role) &&
    (s.width ?? 0) > 0 &&
    (s.height ?? 0) > 0 &&
    s.hash &&
    s.view !== 'drawing'
  )
export const anchors = (lib: Library, doc: Project) => {
  const packet = surveyIndex(lib, doc.id)
  // An earlier survey can still be present after conversion to the four-step workflow.
  const workflow =
    packet?.digest &&
    lib.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='crew_orders'").get()
      ? lib.db
          .prepare(
            "SELECT json_extract(payload,'$.workflow') AS version FROM crew_orders WHERE project=? ORDER BY at DESC,rowid DESC LIMIT 1",
          )
          .get(doc.id)?.version
      : undefined
  if (packet?.digest && (workflow ?? doc.model?.workflow) !== 4) {
    const data = lib.data(packet.digest) as SurveyData
    need(packet.gate === data.proof && Array.isArray(data.parts), '旧版零件表无法用于新图')
    return {
      parts: [...data.parts, ...data.zones],
      digest: packet.digest,
      gate: packet.gate,
      zones: new Set(data.zones.map((p) => p.id)),
    }
  }
  const parts = doc.bom.parts
    .filter((x) => x.physical)
    .map((p) => ({ id: p.id, label: p.name, side: p.side, source: p.proof, px: p.sourceBox?.slice(0, 2) }))
  return { parts, digest: hash(parts) }
}
const pixel = z.number().int().nonnegative().max(50000)
const id = z.string().trim().min(1).max(126)
export const markSchema = z.strictObject({
  id,
  label: z.string().trim().min(1).max(110).optional(),
  box: z.tuple([pixel, pixel, pixel, pixel]),
  note: z.string().trim().min(4).max(245),
})
const scopeSchema = z.string().trim().min(4).max(300)
export function basisFor(lib: Library, doc: Project): ViewBasis {
  const { parts, digest, gate, zones } = anchors(lib, doc)
  return {
    parts,
    digest,
    gate,
    zones,
    proof: hash([doc.id, doc.identity, digest]),
    lookup: new Map(parts.map((q) => [q.id, q])),
  }
}
export function photoMarks(basis: ViewBasis, s: Source, items: unknown, side: string, scope: string) {
  need(eligible(s) && ['front', 'back', 'detail'].includes(side), '需要有效的照片和观察方向')
  need(!['front', 'back'].includes(s.view) || side === 'detail' || side === s.view, '实拍和观测面别不一致')
  scope = scopeSchema.parse(scope)
  const ids = new Set<string>(),
    centres: XY[] = []
  const points = z
    .array(markSchema)
    .min(1)
    .max(180)
    .parse(items)
    .map((item) => {
      const { id, box, note } = item
      const known = basis.lookup.get(id)
      need(!ids.has(id), '同一物体不能重复占位 ' + id)
      ids.add(id)
      need(
        known || (/^aux-[a-z0-9][a-z0-9_-]{1,62}$/.test(id) && item.label),
        '请用工位已有编号，独立特写仅用 aux- 编号并指明部位 ' + id,
      )
      need(
        !known || side === 'detail' || !['front', 'back'].includes(known.side) || known.side === side,
        '工位正背面不一致 ' + id,
      )
      const [x, y, w, h] = box
      need(
        w >= 4 && h >= 4 && x + w <= s.width && y + h <= s.height && w * h < s.width * s.height * 0.8,
        '原件像素框越界、过小或过大 ' + id,
      )
      const px: XY = [x + w / 2, y + h / 2]
      need(!centres.some((c) => Math.hypot(c[0] - px[0], c[1] - px[1]) < 2), '重叠中心 ' + id)
      centres.push(px)
      return {
        id,
        source: s.id,
        side,
        px,
        box,
        label: known?.label || item.label!,
        category: 'part',
        level: 'measured',
        note,
      }
    })
  return { id: s.id, hash: s.hash, side, scope, points, quality: 'measured', canProject: false, rms: null }
}
const valid = (s: Source | undefined, b: ViewBasis, r: PhotoRecord | undefined): r is PhotoRecord =>
  !!(
    s &&
    r &&
    typeof r.session === 'string' &&
    r.session.length &&
    r.basis === b.proof &&
    s.hash === r.view?.hash &&
    s.id === r.view.id &&
    r.seal === hash([r.basis, r.view, r.session])
  )
function approved(s: Source, basis: ViewBasis, r: PhotoRecord | undefined): r is ReviewedPhoto {
  if (
    !valid(s, basis, r) ||
    !('review' in r) ||
    !r.review?.session ||
    r.review.session === r.session ||
    r.stamp !== hash([r.seal, r.review])
  )
    return false
  const check = photoMarks(
    basis,
    s,
    r.view.points.map(({ id, label, box, note }) => ({ id, label, box, note })),
    r.view.side,
    r.view.scope,
  )
  return hash(check) === hash(r.view)
}
export function viewsFor(lib: Library, doc: Project) {
  const rows = doc.sources
    .filter(eligible)
    .map((s) => [s, photoRecord(lib, doc.id, s.id, 'verified')] as const)
    .filter(([, r]) => r)
  if (!rows.length) return []
  let basis: ViewBasis
  try {
    basis = basisFor(lib, doc)
  } catch {
    return []
  }
  return rows.flatMap(([s, r]) => {
    try {
      if (!approved(s, basis, r) || !intact(lib, s.hash)) return []
      return [{ ...r.view, verified: true, at: r.review.at, proof: r.stamp, rechecked: !!r.review.history }]
    } catch {
      return []
    }
  })
}
export const draftFor = (
  lib: Library,
  doc: Project,
  s: Source | undefined,
  basis: ViewBasis,
): PhotoDraft | null => {
  if (!s) return null
  const r = photoRecord(lib, doc.id, s.id, 'measure')
  if (!valid(s, basis, r))
    return previousDraft(lib, doc, s, basis, photoRecord(lib, doc.id, s.id, 'verified'), approved, photoMarks)
  try {
    const check = photoMarks(
      basis,
      s,
      r.view.points.map(({ id, label, box, note }) => ({ id, label, box, note })),
      r.view.side,
      r.view.scope,
    )
    return hash(check) === hash(r.view) ? r : null
  } catch {
    return null
  }
}
export function keepDraft(
  lib: Library,
  doc: Project,
  s: Source | undefined,
  basis: ViewBasis,
  view: PhotoMarks,
  session: string,
) {
  const r = { basis: basis.proof, view, session, at: now(), seal: hash([basis.proof, view, session]) }
  need(s && valid(s, basis, r), '图片或标注来源不符')
  storePhotoRecord(lib, doc.id, s.id, 'measure', r)
  return r
}
export function confirmView(
  lib: Library,
  doc: Project,
  s: Source | undefined,
  basis: ViewBasis,
  seal: string,
  session: string,
  accept: string[],
  reason: string,
  guard?: () => void,
) {
  need(s, 'Missing photo')
  return lib.tx(() => {
    guard?.()
    const active = lib.read(doc.id).doc,
      source = active.sources.find((q) => q.id === s.id)
    const current = basisFor(lib, active)
    need(
      eligible(source) &&
        !active.approval &&
        source.hash === s.hash &&
        sha(lib.get(s.hash)) === s.hash &&
        current.proof === basis.proof,
      '原始图或工位依据已变更',
    )
    const d = draftFor(lib, active, source, current)
    need(
      d && d.seal === seal && d.session !== session && d.history?.reader !== session,
      '需要另一工位复核当前标注',
    )
    need(!viewsFor(lib, active).some((v) => v.id === s.id), '本片已有独立复核，不能覆盖')
    const take = new Set(accept)
    need(take.size > 0 && take.size === accept.length, '需明确接受可见部位，审查失败可跳过')
    const view = { ...d.view, points: d.view.points.filter((p) => take.has(p.id)) }
    need(view.points.length === take.size, '复核记录包含未标注编号')
    const review = { at: now(), session, seal, reason, ...(d.history ? { history: d.history } : {}) },
      token = hash([basis.proof, view, d.session])
    const r = {
      at: d.at,
      basis: d.basis,
      session: d.session,
      view,
      review,
      seal: token,
      stamp: hash([token, review]),
    }
    storePhotoRecord(lib, doc.id, s.id, 'verified', r)
    return {
      confirmed: view.points.length,
      excluded: d.view.points.length - view.points.length,
      proof: r.stamp,
    }
  })
}
