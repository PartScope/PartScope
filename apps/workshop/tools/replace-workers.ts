import type { Order } from '../engine/crew/types.ts'
// One-shot rolling upgrade of an identified local host. Let every existing
// thread finish. A new, unconnected turn is recoverable by the standard
// lease protocol. Do not adopt a different host's jobs or a paused order.
import { Library } from '../engine/library.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { installed } from '../engine/crew/cell.ts'
import { need, now, safeId } from '../engine/util.ts'
const [source, ...items] = process.argv.slice(2)
need(source && /^foreman-[a-z0-9]{14}$/.test(source) && items.length, '指定当前的工位和工单')
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
const batch = items[0] === '--catalogue'
const ids = new Set((batch ? items.slice(1) : items).map(safeId))
const accepts = (o: Order) => ids.has(o.id) && (batch ? !o.plugin : o.plugin === 'workcell')
const engine = new Foreman(lib, {
  width: 8,
  accept: accepts,
  onEvent: ({ kind, role, note, id }) => {
    if (!['call', 'work'].includes(kind))
      console.log(now(), id, role, kind, note.replace(/\s+/g, ' ').slice(0, 300))
  },
  onError: (e) => console.error(now(), e instanceof Error ? e.message : String(e)),
})
const store = engine.store
const row = lib.db.prepare(
  "SELECT key,owner,version,state,json_extract(payload,'$.workers') AS busy FROM crew_orders WHERE project=? ORDER BY at DESC LIMIT 1",
)

need(ids.size, '未指定待交接产品')
for (const id of ids) {
  const key = row.get(id)?.key
  need(
    (batch || installed(id)) && typeof key === 'string' && accepts(store.load(key)),
    '本地工单或适用车间不存在',
  )
}
const stages = new Map<string, number>()
const poll = () => {
  let left = false,
    active = 0
  for (const id of ids) {
    const q = row.get(id)
    if (!q || typeof q.state !== 'string' || !['running', 'queued'].includes(q.state)) continue
    need(typeof q.key === 'string' && typeof q.version === 'number', 'Invalid work order ' + id)
    if (q.owner === store.owner) {
      active++
      continue
    }
    if (q.owner !== source) continue
    left = true
    if (stages.get(id) === q.version) continue
    stages.set(id, q.version)
    const o = store.load(q.key)
    const running = Object.values(o.tasks).filter((t) => t.state === 'running')
    if (!accepts(o) || o.workers !== running.length || running.length > 1) continue
    if (
      running.some(
        (t) =>
          t.thread ||
          t.calls ||
          t.reading ||
          !t.started ||
          Date.now() - Date.parse(t.started) > 275 ||
          t.activity !== '启动独立线程',
      )
    )
      continue
    if (store.transfer(q.key, source, q.version, true, batch ? 'catalogue' : 'workcell')) {
      console.log(now(), id, '交接', o.state, running[0]?.role || '工序间', store.owner)
      engine.tick()
    }
  }
  if (!left && !noted) {
    noted = true
    console.log(now(), '上一代执行器已无工单', source)
  }
  if (left) noted = false
  if (!left && !active) finish()
}
let noted = false,
  stopping = false
const timer = setInterval(poll, 140)
async function finish() {
  if (stopping) return
  stopping = true
  clearInterval(timer)
  await engine.stop()
  lib.close()
}
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, finish)
engine.start()
poll()
