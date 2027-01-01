import { parentPort, workerData } from 'node:worker_threads'
import load from 'occt-import-js'
import { tessellate } from './step.ts'
if (!parentPort) throw Error('Expected a worker thread')
const input: { bytes: Uint8Array; group: string } = workerData
try {
  const asset = await tessellate(await load(), Buffer.from(input.bytes), input.group)
  parentPort.postMessage({ asset })
} catch (e) {
  parentPort.postMessage({
    error:
      (e != null && typeof e === 'object' && 'status' in e ? e.status : undefined) === 422
        ? e instanceof Error
          ? e.message
          : String(e)
        : 'STEP 解析失败。请确认单位、实体与导出格式。',
  })
}
