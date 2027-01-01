import type { GrantRef } from './types.ts'
import type { Order } from '../types.ts'
import type { Library } from '../../library.ts'
import { hash, need } from '../../util.ts'
import { address, archived, type AssemblyRecord, type CheckRecord } from './fit-io.ts'

export const fitViews = ['front', 'back', 'side', 'angle', 'explode', 'inside'] as const
const authentic = (r: AssemblyRecord | CheckRecord) => {
  if (!r?.proof) return false
  const { proof, ...rest } = r
  return hash(rest) === proof
}
interface ViewData {
  at?: string
  renders: Record<string, string>
  review: { views: Record<string, string>; issues: string[]; limits?: string[] }
}
export function viewNotes(lib: Pick<Library, 'present'>, q: ViewData, seq: number) {
  return {
    at: q.at,
    frame: seq,
    limits: q.review.limits,
    views: fitViews.map((view) => {
      const key = q.renders[view],
        note = q.review.views[view]
      need(note && key && lib.present(key), '独立复检缺少视图', 409)
      // Older inspectors echoed the image hash and put their observations in
      // a list. Only use a note explicitly tagged with the matching view.
      const prior = (q.review.issues || []).find((t) => t.startsWith(view + ' '))
      return {
        view,
        hash: key,
        note: note === key ? prior?.slice(view.length + 1) || '本轮未单列此图的观察记录' : note,
      }
    }),
  }
}
// Keep the rejected frame's evidence separate from future decisions.
// Nothing here can mark a task complete or supply a new production input.
export function archiveReturn(lib: Library, g: GrantRef, assembly: AssemblyRecord, check: CheckRecord) {
  need(
    authentic(assembly) &&
      authentic(check) &&
      check.grant === g.proof &&
      assembly.proof === check.assembly &&
      check.review.outcome === 'return' &&
      check.review.issues.length &&
      assembly.report.final &&
      assembly.step.hash === check.review.model &&
      assembly.receipt.asset === check.review.model &&
      assembly.session !== check.session,
    '复检退回记录与整条装配不符',
    409,
  )
  viewNotes(lib, check, assembly.step.seq)
  const key = address(g, 'return/' + check.proof)
  if (!lib.cache(key)) lib.cache(key, { assembly, check })
}
export function priorReturn(lib: Library, g: GrantRef, o: Order, survey: string) {
  const prefix = address(g, 'return/')
  const list = lib.db
    .prepare('SELECT key FROM cached WHERE key GLOB ? ORDER BY rowid DESC LIMIT 12')
    .all(prefix + '*')
  for (const { key } of list) {
    if (typeof key !== 'string') continue
    const entry = archived.safeParse(lib.cache(key)).data
    if (!entry) continue
    const { assembly, check } = entry
    if (
      !authentic(assembly) ||
      !authentic(check) ||
      key !== prefix + check.proof ||
      check.grant !== g.proof ||
      assembly.survey !== survey ||
      assembly.proof !== check.assembly ||
      check.review.outcome !== 'return' ||
      assembly.receipt.asset !== check.review.model ||
      check.review.model !== assembly.step.hash ||
      !o.feedback.some(
        (q) =>
          q.by === 'finishInspect' && q.role === 'finishModel' && q.note === check.review.issues.join('。'),
      )
    )
      continue
    return { ...viewNotes(lib, check, assembly.step.seq), issues: check.review.issues }
  }
}
