// Only this workshop module runs in the validation thread. A cell can
// supply data files, never a module specifier, database path or command.
import { workerData, parentPort } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Library } from '../../library.ts'
import { runReadOnlyReplay } from './transfer.ts'

if (parentPort && workerData?.scope === 'partscope-panel-check/1') {
  const { id, base, site, inspect }: { id: string; base: string; site: string; inspect: boolean } = workerData
  const lib: Library = Object.create(Library.prototype)
  try {
    Object.assign(lib, {
      base,
      cachedBoards: new Map(),
      db: new DatabaseSync(join(base, 'workshop.sqlite'), { readOnly: true }),
    })
    lib.db.exec('PRAGMA busy_timeout=5000; PRAGMA query_only=ON')
    const result = await runReadOnlyReplay({ id, lib, role: 'model' }, site)
    const reply = inspect ? { metrics: result.metrics } : result
    const transfer: ArrayBuffer[] = []
    for (const [, b] of inspect ? [] : result.pending)
      if (b.byteLength > 1024 ** 2 && b.buffer.byteLength === b.byteLength) transfer.push(b.buffer)
    parentPort.postMessage({ reply }, transfer)
  } catch (e) {
    parentPort.postMessage({ error: String(e instanceof Error ? e.message : '独立回验失败').slice(0, 1100) })
  } finally {
    lib.db?.close()
  }
}
