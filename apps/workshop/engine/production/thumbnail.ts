import { thumbnailPayload } from './worker-protocol.ts'
import { workerData, parentPort } from 'node:worker_threads'
import { readFileSync } from 'node:fs'
import { sha, need, requireValue } from '../util.ts'
import { thumbnail } from '../stock/preview.ts'
const port = requireValue(parentPort, 'Missing thumbnail port')
try {
  const request = thumbnailPayload.parse(workerData)
  const b = readFileSync(request.path)
  need(sha(b) === request.digest, '缩略图对应的装配文件已更改')
  const result = Uint8Array.from(await thumbnail(b, request.flip, request.category))
  port.postMessage({ result }, [result.buffer])
} catch (caughtReason) {
  const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
  port.postMessage({ error: { message: e.message, code: 'THUMBNAIL' } })
}
