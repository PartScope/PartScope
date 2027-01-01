import { surveyWitness, type SurveyIndex } from '../view-types.ts'
import type { InspectionRecord } from './records.ts'
import type { Project, Source, ProjectModel } from '../../project-types.ts'
// Workshop admission is stricter than legacy, signed package distribution.
// Read cache pointers without mutating the evidence or opening a new gate.
// These records live outside the project revision. Bind them as well as the
// GLB, to invalidate an in-flight comparison when a different job is filed.
import type { Library } from '../../library.ts'
import { hash } from '../../util.ts'
import { definitions } from '../cert/contract.ts'
import { evidenceKey } from '../geometry/evidence.ts'
import { fullFace } from '../evidence/frame.ts'
import { scopeReader } from '../evidence/scope.ts'
import { readingIssues } from '../evidence/reading-proof.ts'

const schema = 'PartScope/crew/inspection/2'
const panelIds = new Set(['edition-20', 'tachyon-ice'])
const expected = (id: string) => (Object.hasOwn(definitions, id) ? 'cell' : panelIds.has(id) ? 'panel' : null)
// Per-operation grading only. An explicitly different lot must not
// authorize a review of this sample even if it has the same SKU.
export function referenceGrade(lib: Library, doc: Project) {
  if (doc.category !== 'ram') return null
  const read = scopeReader(lib, doc)
  return (
    s: Source,
  ): {
    strict: boolean
    eligible: boolean
    tier?: string
    linkage?: string
    limits?: ReturnType<typeof read>['limits']
  } => (s?.batch && s.batch !== doc.identity.batch ? { strict: true, eligible: false } : read(s))
}
export function currentFace(doc: Project, s: Source, side: string, grade: ReturnType<typeof referenceGrade>) {
  return doc.align[s.id]?.hash === s.hash && fullFace({ ...doc, sources: [s] }, side, grade ?? undefined)
}
export function admission(lib: Library, doc: Project) {
  const { id, model: m } = doc,
    mandate = expected(id)
  const issues: { role: string; issue: string; code: string }[] = []
  const add = (role: string, issue: string) => issues.push({ role, issue, code: 'review_admission' })
  const demo =
    doc.sandbox &&
    doc.category === 'fixture' &&
    !doc.entryPolicy &&
    !mandate &&
    !lib.cache('production/gate/1/' + id)
  const modes: string[] = (['cell', 'panel', 'geometry'] as const).filter((k) => m?.[k])
  if (doc.factory?.receipt) modes.push('factory')
  if (demo && !modes.length) return { mode: 'fixture', stamp: hash([schema, 'fixture']), issues }
  if (mandate && !m?.[mandate] && !m?.geometry)
    add(
      'model',
      mandate === 'cell'
        ? '缺少本轮显卡车间独立复验收据，请重放专业显卡工位'
        : '缺少本轮主板车间独立复验收据，请重放专业主板工位',
    )
  else if (!modes.length)
    add('model', '工坊实体验收需要正式装配收据。请先完成本轮装配检入，不能沿用预览或历史裸模型')
  if (modes.length > 1) add('model', '当前模型同时引用多套装配收据，需要按唯一工位重新检入')
  const mode = modes[0]
  const proof = evidenceKey(doc),
    w = surveyWitness(lib, id)
  if (
    !w ||
    w.outcome !== 'continue' ||
    !Array.isArray(w.rework) ||
    w.rework.length ||
    !Array.isArray(w.sources) ||
    !['front', 'back'].some((side) => w.sources.some((s) => doc.align[s]?.side === side)) ||
    !doc.sources.some((s) => s.extracted && !s.quarantine && w.sources.includes(s.id))
  )
    add('register', '本轮规格、配准或独立见证不完整，请重新复核当前证据')
  if (doc.facts.some((f) => f.status === 'candidate')) add('facts', '当前仍有待核对的规格，不能进入实体验收')
  if (doc.category === 'ram') {
    const grade = referenceGrade(lib, doc)
    for (const side of ['front', 'back']) {
      const faces = doc.sources.filter((s) => currentFace(doc, s, side, grade))
      if (!faces.length) add('register', 'RAM ' + side + ' face requires a current full-image registration')
      else if (!faces.some((s) => w?.sources?.includes(s.id)))
        add('register', 'Independent review did not cover the RAM ' + side + ' face')
    }
    for (const message of readingIssues(lib, doc)) add('facts', message)
  }
  const witness = w ? hash(w) : null
  let hostSurvey: string | undefined, hostSupply: string | undefined
  if (mandate && mode === mandate) {
    const current = (key: string, role: string, title: string) => {
      const x = lib.cache('crew/' + id + '/' + key) as SurveyIndex | undefined
      try {
        if (
          x?.gate === proof &&
          x.digest &&
          (lib.data(x.digest) as { proof: string } | undefined)?.proof === proof
        )
          return x.digest
      } catch {}
      add(role, title + '缺失、损坏或不属于本轮证据，请重新核验')
    }
    hostSurvey = current('survey', 'annotate', '主工坊实物标注')
    hostSupply = current('supplies', 'stock', '主工坊公共件核验')
    if (m?.proof !== proof) add('model', '车间实测依据与工单当前证据不符，请重放装配检入')
    const p = m?.panel?.provenance
    if (
      mandate === 'panel' &&
      m?.panel &&
      (!p ||
        !p.hostSurvey ||
        !p.hostSupply ||
        !p.witness ||
        p.hostSurvey !== hostSurvey ||
        p.hostSupply !== hostSupply ||
        p.witness !== witness)
    )
      add('model', '旧版主板收据缺少主库核验指纹或上游记录已变，请在专业主板工位重放装配检入')
  }
  // Revisit old RAM decisions that predate the individual image gate,
  // leaving all unrelated stock, board and GPU receipts untouched.
  const stamp = hash([
    doc.category === 'ram' ? schema + '/ram-full/1' : schema,
    mode || null,
    proof,
    witness,
    hostSurvey || null,
    hostSupply || null,
  ])
  return { mode, issues, stamp }
}
export function measured(
  record: InspectionRecord | undefined,
  model: ProjectModel | null,
  stamp: string,
  chain: ReturnType<typeof admission>,
): record is InspectionRecord & { ok: true } {
  if (
    !model ||
    !record?.ok ||
    record.binding !== stamp ||
    record.model !== model.hash ||
    record.issues?.length ||
    record.admission !== chain.stamp ||
    chain.issues.length
  )
    return false
  const m = record.metrics
  if (
    !m?.topology?.owners ||
    !(
      m.topology.triangles > 0 &&
      m.topology.triangles === m.triangles &&
      m.triangles === model.summary?.triangles
    )
  )
    return false
  return (
    chain.mode === 'fixture' ||
    (chain.mode === 'factory'
      ? !!m.gauges?.length
      : (chain.mode === 'cell' || chain.mode === 'geometry' || chain.mode === 'panel') &&
        !!m[chain.mode] &&
        Object.keys(m[chain.mode]!).length > 0)
  )
}
