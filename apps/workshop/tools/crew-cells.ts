import { requireValue } from '../engine/util.ts'
import { Library } from '../engine/library.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { roles } from '../engine/crew/plan.ts'
import { installed } from '../engine/crew/cell.ts'
const lib = new Library('../../storage/workshop')
const allowed = roles.slice(0, roles.indexOf('inspection'))
const worker = new Foreman(lib, {
  width: 2,
  accept: (o) => o.plugin === 'workcell',
  allowed,
  onEvent: ({ id, role, kind, note }) => {
    const label = String(note).replace(/\s+/g, ' ').slice(0, 166)
    if (kind !== 'work') console.log(new Date().toISOString(), id, role, kind, label)
  },
  onError: (e) => console.error(e instanceof Error ? e.message : String(e)),
})
const all: string[] = []
for (const id of process.argv.slice(2)) {
  const key = requireValue(worker.store.forProject(id), 'Missing work order ' + id)
  const q = worker.store.load(key)
  if (!installed(id) || q.plugin !== 'workcell' || q.tasks.verify?.state !== 'done')
    throw Error('未准备好独立车间 ' + id)
  if (['running', 'queued'].includes(q.state) && !q.workers) worker.control(key, 'pause')
  const state = worker.store.load(key).state
  if (state === 'paused' || state === 'blocked') worker.control(key, 'resume')
  all.push(key)
  worker.store.claim(key)
}
worker.start()
let stopping = false
async function close() {
  if (stopping) return
  stopping = true
  clearInterval(timer)
  await worker.stop()
  lib.close()
}
const timer = setInterval(() => {
  if (
    all.every((key) => {
      const o = worker.store.load(key)
      return !['running', 'queued'].includes(o.state) || o.tasks.model?.state === 'done'
    })
  )
    close()
}, 3100)
for (const name of ['SIGINT', 'SIGTERM']) process.on(name, close)
