import { z } from 'zod'
import { runTask } from './work-orders.ts'
import { requireValue } from '../util.ts'
import { workerData, parentPort } from 'node:worker_threads'
import { Library } from '../library.ts'
import { runOne } from './runs.ts'
const port = requireValue(parentPort, 'Missing assembly worker port')
const { base, entry } = z.object({ base: z.string(), entry: runTask }).parse(workerData),
  lib = new Library(base)
try {
  port.postMessage(await runOne(lib, entry))
} catch (caughtReason) {
  const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
  port.postMessage({ error: e.message })
} finally {
  lib.close()
}
