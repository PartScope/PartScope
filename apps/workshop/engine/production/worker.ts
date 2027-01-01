import { actionPayload } from './worker-protocol.ts'
import { requireValue, explain } from '../util.ts'
import { workerData, parentPort } from 'node:worker_threads'
import { Library } from '../library.ts'
import { toolsFor } from '../stock/tools.ts'

const { base, id, op, p } = actionPayload.parse(workerData),
  lib = new Library(base)
const port = requireValue(parentPort, 'Missing worker port')
try {
  const host = toolsFor(lib, {
    project: id,
    recipeRev: p.rev,
    allowRemote: false,
    allowFactory: true,
    allowCheckin: op === 'checkin',
  })
  const { ok, data } = await host.invoke('model_assembly_' + op, p)
  port.postMessage(ok ? { result: data } : { error: { message: data.error, code: data.code } })
} catch (err) {
  const { message, code, status } = explain(err)
  port.postMessage({ error: { message, code, status } })
} finally {
  lib.close()
}
