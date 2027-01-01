import { manifestSchema } from '../engine/crew/refresh.ts'
// Recover a finished frame dropped by a worker upgrade. Send only through
// the ordinary validated live channel. Never touch the committed project.
import { resolve, join } from 'node:path'
import { readFileSync, realpathSync } from 'node:fs'
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { need, root, safeId, requireValue } from '../engine/util.ts'
import { recoverRelay } from '../engine/crew/relay.ts'
import { installed } from '../engine/crew/cell.ts'
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
let local: Library | undefined
try {
  const id = safeId(process.argv[2]),
    store = new Orders(lib)
  const key = requireValue(store.forProject(id), 'Missing work order'),
    o = store.load(key)
  const valid = () => {
    const t = store.load(key)
    need(
      installed(id) &&
        t.id === id &&
        t.plugin === 'workcell' &&
        t.tasks.stock?.state === 'done' &&
        t.tasks.model?.state === 'running' &&
        o.tasks.model &&
        t.tasks.model.session === o.tasks.model.session,
      '只有正在执行的专属建模工位可恢复预览',
    )
  }
  valid()
  const site = resolve(root, '../crew-cells', id)
  const m = manifestSchema.parse(JSON.parse(readFileSync(join(site, 'cell.json'), 'utf8')))
  const copy = join(site, safeId(m.project), 'library')
  need(
    realpathSync(site) === site &&
      realpathSync(copy) === copy &&
      resolve(site, m.path) === copy &&
      lib.base !== copy,
    '独立副本路径无效',
  )
  local = new Library(copy)
  const frame = await recoverRelay(
    {
      lib,
      id,
      valid,
      role: 'model',
      event: (v) => {
        store.log(o, 'model', 'frame', '已恢复独立工位预览 · ' + v.label, v)
      },
    },
    local,
    m,
  )
  console.log(id, frame)
} finally {
  local?.close()
  lib.close()
}
