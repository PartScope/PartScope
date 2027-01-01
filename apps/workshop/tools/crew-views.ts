import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { safeId, text, now, requireValue } from '../engine/util.ts'
import { measureViews } from '../engine/crew/view-worker.ts'
const [id, numbers, focus] = process.argv.slice(2)
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
try {
  const st = new Orders(lib),
    key = requireValue(st.forProject(safeId(id)), 'Missing work order'),
    { doc } = lib.read(safeId(id))
  const photos = requireValue(numbers, 'Missing photo numbers')
    .split(',')
    .map((n) => requireValue(doc.sources[Number(n) - 1], '请输入工单的原片序号').id)
  const out = await measureViews(st, key, photos, text(focus, '拍摄面', 320, true), {
    log: (k, v) => console.log(now(), k, v),
    trace: (e) => {
      if (e.type === 'result') console.log(now(), e.name, e.ok ? 'ok' : e.summary?.slice(0, 172))
    },
  })
  console.log(out)
} finally {
  lib.close()
}
