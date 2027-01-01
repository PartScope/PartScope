import type { CrewFix, CrewTask, CrewResult, Order } from './types.ts'
import { budgetFor } from './history.ts'
import { surveyIndex, surveyWitness, type SurveyIndex } from './view-types.ts'
// A successful *search* is not a new measurement. When an inspection
// requests photographs, take a receipt of the still-valid upstream chain
// before invalidation. Reuse it only if the order, content and all relevant
// independent records are byte-for-byte unchanged and no request is pending.
import type { Library } from '../library.ts'
import { hash } from '../util.ts'
import { currentDefects, originals } from './review/state.ts'
import { verification } from './witness.ts'

const reusable = ['verify', 'annotate', 'stock']
function snapshot(lib: Library, id: string) {
  const head = lib.head(id)
  if (!head) return
  const witness = surveyWitness(lib, id)
  const survey = surveyIndex(lib, id),
    supplies = lib.cache('crew/' + id + '/supplies') as SurveyIndex | undefined
  if (
    !witness ||
    ![survey, supplies].every((r) => r && r.gate === witness.proof && r.digest && lib.present(r.digest))
  )
    return
  return hash([head, [witness, survey, supplies]])
}
export function preserveChain(lib: Library, o: Order, origin: string, batch: CrewFix[], at: string) {
  const budget = budgetFor(o)
  delete budget.savedChain
  if (
    !o.plugin ||
    !o.id ||
    origin !== 'inspection' ||
    !batch.some((q) => q.role === 'teardown') ||
    !batch.every((q) => ['teardown', 'model'].includes(q.role)) ||
    !reusable.every((k) => o.tasks[k]?.state === 'done')
  )
    return
  const stamp = snapshot(lib, o.id)
  if (!stamp) return
  budget.savedChain = lib.putJSON({
    job: o.key,
    id: o.id,
    stamp,
    at,
    rev: o.rev,
    steps: reusable.map((k) => {
      const { role, finished, message, handoff, metrics, attempts } = o.tasks[k]!
      return { role, finished, message, handoff, metrics, attempts }
    }),
  })
}
export function checkNewEvidence(lib: Library, o: Order, role: string, result: CrewResult): CrewResult {
  if (!result.ok || !o.id || role !== 'teardown' || !o.plugin) return result
  const batch = o.tasks[role]?.returnBatch
  if (!batch || batch.by !== 'inspection') return result
  const requests = o.feedback.filter((q) => q.at === batch.at && q.by === batch.by)
  const head = lib.head(o.id)
  if (!head || !requests.length || !requests.every((q) => ['teardown', 'model'].includes(q.role)))
    return result
  const unchanged = requests.every((q) => q.rev === head.rev)
  const responses = result.metrics?.responses || []
  const incomplete = responses.filter((q) => q.status === 'missing' || q.status === 'partial')
  if (
    !unchanged &&
    (!incomplete.length || incomplete.length !== responses.length || requests.some((q) => q.role === 'model'))
  )
    return result
  const { doc } = lib.read(o.id)
  const waiting = currentDefects(lib, doc).filter(
    (q) =>
      q.stage === 'inspection' &&
      q.role === role &&
      (q.blocked || incomplete.some((v) => v.ticket === q.id)) &&
      requests.some((v) => v.role === role && (v.ticket ? v.ticket === q.id : q.issue === v.note)),
  )
  if (!waiting.length) return result
  const findings = waiting.map((q) => ({
    role: q.role,
    issue: q.issue,
    part: q.part,
    ticket: q.id,
    view: q.view,
  }))
  if (!requests.some((q) => q.role === 'model')) {
    return {
      ...result,
      ok: false,
      issues: findings.map((q) => q.issue),
      metrics: { ...result.metrics, rework: findings, code: 'NO_NEW_EVIDENCE', retryable: false },
    }
  }
  if (!unchanged) return result
  const budget = o.budget,
    token = budget?.savedChain
  if (!token || !lib.present(token)) return result
  const saved = lib.data(token) as {
    job: string
    id: string
    at: string
    rev: number
    stamp: string
    steps: Pick<CrewTask, 'role' | 'finished' | 'message' | 'handoff' | 'metrics' | 'attempts'>[]
  }
  if (
    saved.job !== o.key ||
    saved.id !== o.id ||
    saved.at !== batch.at ||
    saved.rev !== head.rev ||
    saved.stamp !== snapshot(lib, o.id)
  )
    return result
  if (
    !saved.steps.every(
      (q, i) =>
        q.role === reusable[i] &&
        o.tasks[q.role]?.state === 'queued' &&
        q.attempts === o.tasks[q.role]?.attempts,
    ) ||
    saved.steps.length !== reusable.length
  )
    return result
  if (
    lib.db
      .prepare(
        "SELECT 1 FROM crew_messages WHERE job=? AND route IN ('verify','annotate','stock') AND delivery IN ('queued','sent') LIMIT 1",
      )
      .get(o.key)
  )
    return result
  if (o.feedback.some((q) => q.by === 'user' && !q.reworkedAt && reusable.includes(q.role))) return result
  if (!verification(lib, o.id)) return result
  originals(lib, doc)
  // Reuse only real completed records from this order, never synthesize a
  // pass for a missing prerequisite. The unresolved inspection remains open.
  for (const q of saved.steps)
    Object.assign(o.tasks[q.role]!, q, { state: 'done', metrics: { ...q.metrics, reusedAt: head.rev } })
  budget.heldEvidence = findings
  budget.heldReason = 'evidence'
  delete budget.savedChain
  return { ...result, metrics: { ...result.metrics, unchangedEvidence: true, open: findings.length } }
}
