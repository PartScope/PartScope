import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { Library } from '../engine/library.ts'
import { refreshInventory, manifestSchema } from '../engine/crew/refresh.ts'
import { Orders } from '../engine/crew/store.ts'
import { need, requireValue, safeId } from '../engine/util.ts'
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
try {
  const st = new Orders(lib)
  for (const id of process.argv.slice(2).map(safeId)) {
    const key = requireValue(st.forProject(id), 'Missing work order'),
      order = st.load(key)
    need(order.id === id && order.plugin === 'workcell', '只允许同步已登记的本地工位')
    const valid = () =>
      requireValue(
        !['signed', 'cancelled'].includes(st.load(key).state) && !lib.read(id).doc.approval,
        '已结束的工单不能修改',
      )
    const site = resolve('../crew-cells', id)
    const manifest = manifestSchema.parse(JSON.parse(readFileSync(resolve(site, 'cell.json'), 'utf8')))
    const local = resolve(site, safeId(manifest.project), 'library')
    const r = refreshInventory({ id, lib, order, valid }, site, local, manifest)
    if (r.added > 0)
      st.log(
        order,
        'stock',
        'note',
        '工位收录 ' +
          r.added +
          ' 个新增版本' +
          (r.reuse.length ? '，可重新选用 ' + r.reuse.map((v) => v.title).join('、') : ''),
      )
    console.log(
      id,
      r.added,
      'new',
      r.restored,
      'objects',
      r.reuse.map((v) => v.key),
    )
  }
} finally {
  lib.close()
}
