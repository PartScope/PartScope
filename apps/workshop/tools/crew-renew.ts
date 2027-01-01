import { Library } from '../engine/library.ts'
import { renewals } from '../engine/crew/renewals.ts'
import catalog from '../../web/src/platform/data.ts'
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop')
try {
  const items = renewals(lib, catalog)
  const counts = new Map<string, number>()
  for (const { form } of items) counts.set(form, (counts.get(form) ?? 0) + 1)
  console.log('各类返工', Object.fromEntries(counts))
  console.log(
    '新增',
    items.filter((q) => !('reused' in q)).length,
    '接续',
    items.filter((q) => 'reused' in q).length,
  )
  for (const x of items) console.log(x.priority, x.id, x.key)
} finally {
  lib.close()
}
