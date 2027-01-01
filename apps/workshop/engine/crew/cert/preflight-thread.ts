import { z } from 'zod'
import { parentPort, workerData } from 'node:worker_threads'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { Library } from '../../library.ts'
import { readOnlyChecks } from './preflight.ts'
if (parentPort && workerData?.scope === 'partscope-card-preflight/1') {
  const { id, base, site } = z
    .object({ id: z.string(), base: z.string(), site: z.string() })
    .parse(workerData)
  const lib: Library = Object.create(Library.prototype)
  try {
    Object.assign(lib, {
      base,
      cachedBoards: new Map<string, import('../../project-types.ts').BoardMap>(),
      db: new DatabaseSync(join(base, 'workshop.sqlite'), { readOnly: true }),
    })
    lib.db.exec('PRAGMA busy_timeout=5000; PRAGMA query_only=ON')
    parentPort.postMessage({ reply: await readOnlyChecks({ lib, id, role: 'model' }, site) })
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    parentPort.postMessage({ error: String(e.message || '显卡预检失败').slice(0, 520) })
  } finally {
    lib.db?.close()
  }
}
