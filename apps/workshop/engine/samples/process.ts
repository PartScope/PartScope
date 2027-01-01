// Rendering and mesh certification run outside the HTTP event loop, so live
// subscribers can read the intermediate GLBs as each one is committed.
import { parentPort, workerData } from 'node:worker_threads'
import { Library } from '../library.ts'
import { explain } from '../util.ts'
import { buildSample } from './build.ts'
import { renderRecipe } from './api.ts'
if (!parentPort) throw Error('Expected a worker thread')
const { base, id, op, rev, view }: import('./http.ts').SampleRequest = workerData
let lib: Library | undefined
try {
  if (op === 'view') {
    const { png } = await renderRecipe(id, view)
    parentPort.postMessage({ png })
  } else {
    lib = new Library(base)
    const result = await buildSample(lib, id, { rev, commit: op === 'checkin' })
    parentPort.postMessage({ result })
  }
} catch (err) {
  const { code, status, message } = explain(err)
  parentPort.postMessage({ error: { code, status, message } })
} finally {
  lib?.close()
}
