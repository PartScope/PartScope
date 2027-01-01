import { surveyWitness } from './view-types.ts'
import type { Project, Revision } from '../project-types.ts'
// A corrected datum description can be relevant even when the measured
// points have not moved. Only recognise a recorded two-photo correction.
// The correction opens a review path. It never accepts a defect by itself.
import type { Library } from '../library.ts'
import { hash } from '../util.ts'
import { profileIssue } from '../profile.ts'
import { evidenceKey } from './geometry/evidence.ts'

const unchangedBasis = ({ dimensionNote: _dimensionNote, ...rest }: Project['identity']) => hash(rest)
export function frameCorrection(lib: Library, doc: Project, prior: Revision) {
  if (
    !prior?.rev ||
    !prior.doc ||
    doc.id !== prior.doc.id ||
    doc.approval ||
    !doc.identity.dimensionNote ||
    prior.doc.identity.dimensionNote === doc.identity.dimensionNote ||
    unchangedBasis(doc.identity) !== unchangedBasis(prior.doc.identity) ||
    hash(prior.doc.align) !== hash(doc.align)
  )
    return
  const op = lib.db
    .prepare(
      `SELECT rev,note FROM revisions WHERE id=? AND rev>? AND note LIKE '校正坐标原点及参照范围说明 · %'
   AND json_extract(content,'$.identity.dimensionNote')=? ORDER BY rev DESC LIMIT 1`,
    )
    .get(doc.id, prior.rev, doc.identity.dimensionNote)
  if (!op || typeof op.note !== 'string' || typeof op.rev !== 'number') return
  const src = op.note.split(' · ')[1]?.split(' / ') || []
  if (src.length !== 2) return
  const images = src.map((id) => doc.sources.find((s) => s.id === id))
  for (const [i, s] of images.entries()) {
    const a = s && doc.align[s.id]
    if (
      !s ||
      s.quarantine ||
      s.parent ||
      s.format !== 'image' ||
      !['teardown', 'photo'].includes(s.role) ||
      !a ||
      a.hash !== s.hash ||
      a.side !== ['front', 'back'][i] ||
      a.mirrored !== !!i ||
      !lib.present(s.hash)
    )
      return
  }
  if (images[0]?.hash === images[1]?.hash) return
  const witness = surveyWitness(lib, doc.id)
  if (witness?.outcome !== 'continue' || witness.proof !== evidenceKey(doc)) return
  return { rev: op.rev, sources: src, proof: witness.proof }
}

// The previous sealed panel may be physically unchanged only for an
// independently reverified, note-only update. Regular packet checks, locks,
// measurements and review still apply. Exact byte identity is mandatory.
export function panelNoteReplay(lib: Library, state: Revision, draft: Project) {
  const current = state.doc,
    model = current.model,
    origin = model?.panel?.provenance
  if (
    !model ||
    !draft.model ||
    !origin ||
    !Number.isInteger(origin.rev) ||
    origin.rev + 1 >= state.rev ||
    model.hash !== draft.model?.hash ||
    model.proof === draft.model.proof ||
    origin.proof !== model.proof ||
    current.sandbox ||
    current.approval
  )
    return false
  const prior = lib.read(current.id, origin.rev + 1)
  const corrected = frameCorrection(lib, current, prior)
  if (!corrected || corrected.proof !== draft.model.proof || model.proof !== evidenceKey(prior.doc))
    return false
  const omitNote = (d: Project) => ({ ...d, identity: { ...d.identity, dimensionNote: '' } })
  if (hash(omitNote(prior.doc)) !== hash(omitNote(current))) return false
  // BoardUX.model is a binding to the full identity (including the datum
  // note). Require the original and the new binding to each verify against
  // their own revision, and exactly the same underlying interaction blob.
  if (!current.profile || !draft.profile || profileIssue(lib, prior.doc) || profileIssue(lib, draft))
    return false
  const { model: oldBinding, ...oldProfile } = current.profile
  const { model: newBinding, ...newProfile } = draft.profile
  return (
    oldBinding !== newBinding &&
    hash(current.stock) === hash(draft.stock) &&
    hash(current.bom) === hash(draft.bom) &&
    hash(oldProfile) === hash(newProfile) &&
    current.zoneNote === draft.zoneNote
  )
}
