import type { Project } from '../project-types.ts'
// Evidence and registration must belong to the product revision itself.
// A component-library validation is not evidence of placement on this SKU.
import type { Library } from '../library.ts'
import { audit } from '../audit.ts'
import { need, requireValue, safeId, hash, now } from '../util.ts'

const stages = ['identity', 'sources', 'board', 'facts', 'align']
export function enroll(lib: Library, id: string) {
  const key = `production/gate/1/${safeId(id)}` as const
  const old = lib.cache(key)
  if (old) return old
  const state = { id, at: now(), prior: lib.cache(`render/live/2/${id}`)?.job || null }
  lib.cache(key, state)
  return state
}
export function inspection(lib: Library, doc: Project) {
  const result = audit(lib, doc)
  const steps = stages.map((id) =>
    requireValue(
      result.stages.find((s) => s.id === id),
      'Missing review stage ' + id,
    ),
  )
  const first = steps.find((s) => s.count)
  const blocked = !!first
  const issues = result.issues.filter((v) => stages.includes(v.stage))
  // One calibrated face can enter the draft queue. Keep that limitation
  // visible without admitting a stale frame or claiming both faces passed.
  const alignmentWarning =
    result.warnings.find((v) => v.stage === 'align' && v.code === 'missing') ||
    result.warnings.find((v) => v.stage === 'align' && v.code === 'partial_face') ||
    null
  const align = Object.entries(doc.align).map(([source, a]) => ({
    source,
    side: a.side,
    rms: a.rms,
    maxCheck: a.maxCheck,
  }))
  const sources = doc.sources.filter((s) => !s.quarantine)
  const photo = ['bare', 'front', 'back', 'angle']
    .map((view) => sources.find((s) => s.view === view && s.format === 'image' && s.display))
    .find(Boolean)
  const cover = photo
    ? {
        id: photo.id,
        url: '/api/projects/' + doc.id + '/source/' + photo.id + '/image?hash=' + photo.display,
        label: photo.label,
      }
    : null
  const proof = hash({
    identity: doc.identity,
    board: doc.board,
    sources: sources.map((s) => s.hash),
    facts: doc.facts.filter((f) => f.status === 'accepted'),
    align: doc.align,
  })
  return {
    id: doc.id,
    cover,
    proof,
    steps,
    issues,
    blocked,
    align,
    images: sources.filter((s) => s.format === 'image').length,
    documents: sources.filter((s) => s.extracted).length,
    photos: sources.length,
    accepted: result.metrics.accepted,
    pending: doc.facts.filter((f) => f.status === 'candidate').length,
    pointMode: doc.board.mode,
    pointNote: doc.board.note,
    alignmentWarning,
    text: first ? '装配前核对 · ' + first.first : alignmentWarning?.message || '证据、规格与正反面配准已通过',
  }
}
export function entryStatus(lib: Library, id: string, fresh = false) {
  let state = lib.cache(`production/gate/1/${safeId(id)}`)
  if (!state) {
    const marker = lib.db
      .prepare(
        "SELECT json_extract(content,'$.entryPolicy') AS policy FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1",
      )
      .get(id)
    if (marker?.policy !== 1) return null
    state = enroll(lib, id)
  }
  const r = lib.head(id)
  if (!r) return null
  const key = `production/entry/1/${id}` as const,
    prior = lib.cache(key)
  if (!fresh && prior?.digest === r.digest && 'cover' in prior && 'alignmentWarning' in prior) return prior
  const report = {
    ...inspection(lib, lib.read(id, r.rev).doc),
    digest: r.digest,
    rev: r.rev,
    prior: state.prior,
  }
  lib.cache(key, report)
  return report
}
export function requireEntry(lib: Library, id: string) {
  const detail = entryStatus(lib, id, true)
  if (!detail) return
  need(!detail.blocked, detail.text, 409, 'EVIDENCE_REQUIRED', { id, issues: detail.issues })
  return detail
}
