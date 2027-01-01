import { Library } from '../engine/library.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { donorRoles, taskFor } from '../engine/crew/plan.ts'
import { issueDonorGrant } from '../engine/crew/donor/index.ts'
import { now, need, safeId, requireValue } from '../engine/util.ts'
const [id, through, authorization] = process.argv.slice(2)
need(id && through, '请选择截止工位')
const until = donorRoles.indexOf(through)
need(until >= 0, '请选择截止工位')
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
const f = new Foreman(lib, {
  width: 8,
  supervisor: true,
  allowed: donorRoles.slice(0, until + 1),
  accept: (t) => t.id === id,
  onError: (e) => console.error(now(), e instanceof Error ? e.message : String(e)),
  onEvent: ({ role, kind, note }) => {
    if (kind !== 'call') console.log(now(), role, kind, note.slice(0, 270))
  },
})
const s = f.store,
  key = requireValue(s.forProject(safeId(id)), 'Missing work order')
lib.tx(() => {
  const o = s.load(key)
  need(
    o.id === id &&
      o.prefab &&
      o.tasks.prepModel?.state === 'done' &&
      !o.workers &&
      ['blocked', 'paused'].includes(o.state),
    '等待原任务完成',
  )
  need(
    !lib.db
      .prepare("SELECT 1 FROM crew_orders WHERE key=? AND owner<>'' AND until_ms>?")
      .get(key, Date.now()),
    '仍有其它工位工作中',
  )
  if (!o.donor) {
    need(authorization, 'Missing donor authorization')
    const grant = issueDonorGrant(lib, id, key, authorization)
    o.donor = { grant, scope: '仅借用银色裸板可见布局，金色实物内部未经核实' }
    for (const name of donorRoles) o.tasks[name] = taskFor(name)
    o.feedback.push({
      at: now(),
      by: 'user',
      note: authorization,
      role: 'donorSource',
      rev: o.rev,
      id: 'grant-' + grant.nonce,
    })
    s.log(o, 'donorSource', 'approvalScope', o.donor.scope)
  }
  for (const name of donorRoles.slice(0, until + 1)) {
    const task = requireValue(o.tasks[name], 'Missing task ' + name)
    if (task.state === 'blocked') {
      task.state = 'queued'
      task.after = 0
      task.tries = 0
    }
  }
  need(o.tasks[through] && o.tasks[through].state !== 'done', '这一步已完成')
  o.state = 'queued'
  o.pauseReason = ''
  o.last = '继续银色样板任务'
  s.save(o, true)
  need(s.claim(key), '接单失败')
})
f.start()
let stopping = false
const check = setInterval(async () => {
  if (stopping) return
  const o = s.load(key)
  if (
    !['running', 'queued'].includes(o.state) ||
    (!o.workers && o.tasks[through]?.state === 'done' && until < donorRoles.length - 1)
  ) {
    stopping = true
    clearInterval(check)
    if (s.owns(o) && !o.workers && ['queued', 'running'].includes(o.state))
      f.control(key, 'pause', { reason: '已保存本阶段，等待下个工位交接' })
    await f.stop()
    lib.close()
  }
}, 650)
