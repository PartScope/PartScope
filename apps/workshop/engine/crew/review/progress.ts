// A display-only ledger. A valid geometry measurement is not a pass from
// the independent inspector. In particular, a model can be back at its
// evidence desk after eight turns and must not look like a first submission.
import type { Library } from '../../library.ts'
import { binding, currentDefects, get, matched } from './state.ts'
import { admission, measured, referenceGrade } from './gates.ts'
import { inspectionNotes } from './observations.ts'
import { choices, views } from './evidence.ts'
import { policy } from '../../../rules/contract.ts'
import { phases } from '../plan.ts'

// Keep prior-version measurements available while upstream work changes
// the binding. Use the checked ledger read, never carry a pass to a new
// admission stamp. Only the most recent report is expanded by default.
function previous(lib: Library, id: string, skip: string | null) {
  const prefix = 'PartScope/crew/review/1/' + id + '/inspection/'
  const keys = lib.db
    .prepare('SELECT key FROM cached WHERE key GLOB ? ORDER BY rowid DESC LIMIT 4')
    .all(prefix + '*')
  for (const { key } of keys) {
    if (typeof key !== 'string') continue
    const stamp = key.slice(prefix.length)
    if (stamp === skip || !/^[0-9a-f]{64}$/.test(stamp)) continue
    const rec = get(lib, id, 'inspection', stamp)
    if (!rec || rec.binding !== stamp || !rec?.model || !rec.at) continue
    return rec
  }
}
export function progress(lib: Library, o: import('../types.ts').Order) {
  const { id, tasks } = o
  if (!id || !tasks.inspection) return
  const { doc, rev } = lib.read(id)
  if (!doc.model && !tasks.inspection.attempts && !tasks.model?.attempts) return
  const stamp = binding(doc),
    chain = admission(lib, doc),
    rec = get(lib, id, 'inspection', stamp)
  const fresh = rec?.binding === stamp && rec?.model === doc.model?.hash && rec?.admission === chain.stamp
  const fit = measured(rec, doc.model, stamp, chain)
  const issues = currentDefects(lib, doc).map((t) => {
    const { id, at, stage, view, role, part, issue, blocked } = t
    return { id, at, stage, view, role, part, issue, blocked, current: stamp === t.binding }
  })
  const pending = issues.filter((t) => t.blocked)
  const physical = fit && tasks.inspection.state === 'done' && !issues.some((t) => t.stage === 'inspection')
  const notes = fresh ? inspectionNotes(lib, id, stamp, chain.stamp) : []
  const prior = notes.length ? null : previous(lib, id, fresh ? stamp : null)
  const history = prior ? inspectionNotes(lib, id, prior.binding, prior.admission) : []
  const readings = (notes.length ? notes : history).map(
    ({ ticket, part, name, at, observation, limit, rays, source, rev }) => ({
      ticket,
      part,
      name,
      at,
      observation,
      limit,
      rays,
      source,
      rev,
    }),
  )
  const grade = referenceGrade(lib, doc)
  const passed = physical
    ? matched(lib, doc, stamp, grade).filter((v) => !issues.some((t) => t.view === v))
    : []
  const comparison = views.map((view) => ({
    view,
    label: policy.comparisons[view as keyof typeof policy.comparisons],
    count: choices(doc, view, grade).length,
    passed: passed.includes(view),
  }))
  const assembly = physical
    ? 'done'
    : tasks.inspection.state === 'running'
      ? 'checking'
      : issues.some((t) => t.stage === 'inspection')
        ? 'returned'
        : tasks.inspection.state === 'blocked'
          ? 'blocked'
          : 'waiting'
  const stage = tasks.visual
  const first = Object.keys(phases).filter(
    (k) => tasks[k]?.state === 'running' || tasks[k]?.state === 'blocked',
  )
  const active = first.map((r) => phases[r]!.label)
  const log = lib.db
    .prepare(
      "SELECT seq,at,role,kind,note FROM crew_events WHERE job=? AND role IN ('inspection','visual','handoff') AND kind IN ('rework','done','issue','review','start','retry') ORDER BY seq DESC LIMIT 24",
    )
    .all(o.key)
  return {
    rev,
    model: doc.model?.hash?.slice(0, 12),
    active,
    assembly,
    attempts: tasks.inspection.attempts,
    visual: stage?.state,
    machine: fit ? 'measured' : fresh && !rec.ok ? 'failed' : doc.model ? 'waiting' : 'missing',
    at: fresh ? rec.at : null,
    measuredRev: fresh ? rec.rev : null,
    prior: prior
      ? { rev: prior.rev, at: prior.at, model: prior.model.slice(0, 12), measured: prior.ok }
      : null,
    errors: fresh && !rec.ok ? rec.issues.slice(0, 4) : [],
    issues,
    open: pending.length,
    recheck: issues.length - pending.length,
    readings: readings.reverse(),
    comparison,
    passed: passed.length,
    log,
    returned: log.find((q) => q.kind === 'rework')?.at,
    eligible:
      o.state === 'review' && physical && passed.length === views.length && !issues.length && o.rev === rev,
    signed: o.state === 'signed' && !!doc.approval,
  }
}
