import type { StageWork } from './stage-view.ts'
import { parentPort, workerData } from 'node:worker_threads'
import { readFileSync } from 'node:fs'
import { pack } from './stage-view.ts'
const input: StageWork | undefined = workerData
if (parentPort && input?.scope === 'partscope.stage/1') {
  const { data, path, pictures } = input
  try {
    const bytes = pack(data, path ? readFileSync(path) : null, pictures)
    parentPort.postMessage(bytes, [bytes.buffer])
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    parentPort.postMessage({ error: e.message })
  }
}
