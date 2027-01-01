// Export the immutable version currently selected by an existing order.
// No intake, worker takeover, edits to a model or access to unsigned releases.
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { readCheckpoint, checkpointSummary } from '../engine/crew/checkpoint.ts'
import { exportStage } from '../engine/crew/stage-download.ts'
import { resolve, join } from 'node:path'
import { mkdirSync } from 'node:fs'
import { need, requireValue, safeId, sha, atomic } from '../engine/util.ts'
const [destination, ...items] = process.argv.slice(2)
need(destination && items.length, '请指定目录和已建档的产品')
const dir = resolve(destination)
mkdirSync(dir, { recursive: true })
const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop'),
  store = new Orders(lib)
try {
  for (const arg of items) {
    const id = safeId(arg),
      o = store.load(requireValue(store.forProject(id), 'Missing work order ' + id))
    const h = requireValue(checkpointSummary(lib, o), '工单尚无可导出版本')
    const data = readCheckpoint(lib, o, h.token)
    const bytes = await exportStage(lib, data, h.token)
    const file = id + '-stage.zip'
    atomic(join(dir, file), bytes)
    console.log(
      JSON.stringify({
        id,
        file,
        token: h.token,
        hash: h.hash,
        rev: h.modelRev,
        seq: h.seq,
        parts: h.parts,
        pending: h.pending,
        bytes: bytes.length,
        sha256: sha(bytes),
      }),
    )
  }
} finally {
  lib.close()
}
