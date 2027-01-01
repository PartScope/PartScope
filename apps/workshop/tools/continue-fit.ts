// Add the missing downstream tasks on existing, inspected sample orders.
// All evidence and the original user's donor grant remain bound to the same
// order and the same revision. There is no new signoff or authorization.
import { Library } from '../engine/library.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { donorRoles, taskFor } from '../engine/crew/plan.ts'
import { donorInspectionResult } from '../engine/crew/donor/inspection.ts'
import { need, now, safeId, requireValue } from '../engine/util.ts'
const [id] = process.argv.slice(2)
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
const host = new Foreman(lib, {
  width: 8,
  accept: (o) => o.id === id,
  supervisor: true,
  onError: (e) => console.error(now(), e instanceof Error ? e.message : String(e)),
  onEvent: ({ kind, role, note }) => {
    if (!['call', 'work'].includes(kind)) console.log(now(), role, kind, note.slice(0, 380))
  },
})
const s = host.store,
  key = requireValue(s.forProject(safeId(id)), 'Missing work order'),
  src = s.load(key)
need(
  id === 'royal-gold' && src.donor?.grant?.job === key && src.tasks.donorInspect?.state === 'done',
  '须在原授权参照复核完成后运行',
)
const check = await donorInspectionResult(lib, id, src.donor.grant)
need(
  check.ok && 'proof' in check.metrics && check.metrics.proof === src.tasks.donorInspect.metrics?.proof,
  '过期的参照不得继续',
)
lib.tx(() => {
  const o = s.load(key)
  need(
    o.version === src.version && o.state === 'sample' && !o.workers && !o.tasks.finishSurvey,
    '请在旧版样板完成后交接，只能迁移一次',
  )
  for (const r of donorRoles.slice(donorRoles.indexOf('finishSurvey'))) o.tasks[r] = taskFor(r)
  o.state = 'queued'
  o.round = 0
  o.last = '已接续金色成品合装，保留原样板、标注与公共件'
  s.save(o, true)
  s.log(o, 'finishSurvey', 'handover', o.last)
  need(s.claim(key), '工单已被接管')
})
host.start()
let stopped = false
const stop = async () => {
  if (stopped) return
  stopped = true
  clearInterval(timer)
  await host.stop()
  lib.close()
}
const timer = setInterval(() => {
  const o = s.load(key)
  if (!['running', 'queued'].includes(o.state) || (!host.jobs.has(key) && !s.owns(o))) {
    console.log(now(), id, o.state, o.last)
    stop()
  }
}, 1800)
for (const n of ['SIGTERM', 'SIGINT']) process.on(n, stop)
