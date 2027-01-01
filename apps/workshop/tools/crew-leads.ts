// Submit concrete new leads to an idle, blocked work order through the same
// controller the workshop uses. Does not edit the archive or any model data.
import fs from 'node:fs'
import { Library } from '../engine/library.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { need, now, safeId, requireValue } from '../engine/util.ts'
const [id, role, notes] = process.argv.slice(2)
need(
  id && notes && role && ['facts', 'teardown', 'register', 'boardview', 'official'].includes(role),
  '请选择待补资料的工序',
)
const note = fs
  .readFileSync(notes, 'utf8')
  .replace(/^\uFEFF/, '')
  .trim()
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
const worker = new Foreman(lib, {
  width: 8,
  accept: (o) => o.id === id,
  onEvent: ({ kind, note, role }) => {
    if (!['call', 'work'].includes(kind))
      console.log(now(), role, kind, String(note).replace(/\s+/g, ' ').slice(0, 280))
  },
  onError: (e) => console.error('工位错误', e instanceof Error ? e.message : String(e)),
})
const key = requireValue(worker.store.forProject(safeId(id)), 'Missing work order')
let o = worker.store.load(key)
const boundary = process.argv.includes('--at-retry')
const stopAt = Date.now() + 15 * 60 * 1000
while (
  boundary &&
  ['running', 'queued'].includes(o.state) &&
  o.workers > 0 &&
  o.tasks.teardown?.state === 'blocked' &&
  Date.now() < stopAt
) {
  await new Promise((r) => setTimeout(r, 400))
  o = worker.store.load(key)
}
need(
  !o.workers &&
    (o.state === 'blocked' ||
      (boundary &&
        ['queued', 'running'].includes(o.state) &&
        o.tasks.teardown?.state === 'blocked' &&
        o.tasks.register?.state === 'queued')),
  '仅可给阻塞且没有在执行的工单补充线索',
)
if (o.state !== 'blocked') worker.control(key, 'pause', { reason: '工序间交接补充资料，保留已完成的配准' })
worker.store.release(key)
worker.control(key, 'feedback', { role, note })
if (!worker.store.claim(key)) {
  const j = worker.store.load(key)
  need(typeof j.version === 'number' && !j.workers && j.state === 'queued', '工位已启动')
  const swap = lib.db
    .prepare(
      "UPDATE crew_orders SET owner=?,until_ms=? WHERE key=? AND version=? AND state='queued' AND json_extract(payload,'$.workers')=0",
    )
    .run(worker.store.owner, Date.now() + 45000, key, j.version)
  need(swap.changes, '工单状态已更新')
}
worker.start()
let finished = false
async function close() {
  if (finished) return
  finished = true
  clearInterval(timer)
  await worker.stop()
  lib.close()
}
const timer = setInterval(() => {
  const p = worker.store.load(key)
  if (!['running', 'queued'].includes(p.state)) {
    console.log(now(), p.state, p.rev)
    close()
  }
}, 2100)
for (const event of ['SIGINT', 'SIGTERM']) process.on(event, close)
