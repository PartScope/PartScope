// Explicit operator action, never run on boot. Keep data and invalidate
// the worker lease before any other process can dispatch an off-list task.
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { reservations } from '../engine/crew/reservations.ts'
import { need } from '../engine/util.ts'
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
try {
  const store = new Orders(lib)
  lib.tx(() => {
    const keep = reservations(store.db)
    need(keep.size === 8, '八件优先产品尚未指定齐全')
    const list = store.active().filter((k) => !keep.has(k))
    const stopped: string[] = []
    for (const key of list) {
      const o = store.load(key)
      if (o.workers) stopped.push(o.id)
      for (const t of Object.values(o.tasks))
        if (t.state === 'running') {
          t.state = 'queued'
          t.tries = Math.max(0, t.tries - 1)
          t.activity = ''
          t.after = 0
        }
      o.workers = 0
      o.state = 'paused'
      o.last = o.pauseReason = '按用户指令停止非指定任务，已保存现有进度。手动继续后才能再派单。'
      store.save(o, true)
      store.db.prepare("UPDATE crew_orders SET owner='',until_ms=0 WHERE key=? AND state='paused'").run(key)
      store.log(o, '', 'pause', o.last, { scope: 'unreserved', manual: true })
    }
    const active = store.active()
    need(
      active.every((k) => keep.has(k)),
      '存在未停止的非指定任务',
    )
    console.log('stopped', list.length, 'in progress', stopped, 'active', active.length)
  })
} finally {
  lib.close()
}
