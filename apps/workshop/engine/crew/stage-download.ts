import type { StageRecord } from './checkpoint.ts'
import type { StageWork } from './stage-view.ts'
import type { ServerResponse } from 'node:http'
import type { Reply } from '../http-types.ts'
import type { Order } from './types.ts'
import type { Library } from '../library.ts'
import { Worker } from 'node:worker_threads'
import { referencePictures } from './stage-pictures.ts'
import { readCheckpoint } from './checkpoint.ts'
import { stageView, player } from './stage-view.ts'
import { need } from '../util.ts'
// One CPU-intensive archive at a time. Keep lease renewal and chat on the
// main event loop. Concurrent downloads for one revision share the work.
const pending = new Map<string, Promise<Uint8Array>>()
let last: Promise<unknown> = Promise.resolve()
export function exportStage(lib: Library, r: StageRecord, token: string) {
  const k = lib.base + '|' + token
  const queued = pending.get(k)
  if (queued) return queued
  const data = last
    .then(() => referencePictures(lib, r))
    .then(
      (pictures) =>
        new Promise<Uint8Array>((resolve, reject) => {
          const worker = new Worker(new URL('./stage-thread.ts', import.meta.url), {
            execArgv: [],
            workerData: {
              scope: 'partscope.stage/1',
              data: r,
              pictures,
              path: r.asset ? lib.path(r.asset.hash) : null,
            } satisfies StageWork,
          })
          const stop = setTimeout(() => {
            worker.terminate().catch(() => {})
            reject(new Error('阶段包生成超时，仍可单独查看模型和记录'))
          }, 120000)
          stop.unref?.()
          worker.once('message', (value: Uint8Array | { error: string }) => {
            clearTimeout(stop)
            if ('error' in value) reject(new Error(value.error))
            else resolve(Buffer.from(value.buffer, value.byteOffset, value.byteLength))
          })
          worker.once('error', (e) => {
            clearTimeout(stop)
            reject(e)
          })
          worker.once('exit', (code) => {
            clearTimeout(stop)
            reject(new Error('阶段包生成未完成 ' + code))
          })
        }),
    )
  pending.set(k, data)
  last = data.then(
    () => pending.delete(k),
    () => pending.delete(k),
  )
  return data
}
export async function stageRoute(
  lib: Library,
  o: Order,
  op: string,
  res: ServerResponse,
  url: URL,
  reply: Reply,
) {
  if (op === 'stage-player') return reply(res, player(), 'text/javascript; charset=utf-8')
  const token = url.searchParams.get('token')
  need(token && /^[a-f0-9]{64}$/.test(token), '需要指定已保存的阶段版本', 404)
  const record = readCheckpoint(lib, o, token)
  if (op === 'stage-view') {
    // Only this non-mutating reader is embeddable inside the local SPA.
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'self'; connect-src 'self' blob: data:; img-src 'self' data: blob:; style-src 'unsafe-inline'; script-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'",
    )
    return reply(
      res,
      stageView(record, token, await referencePictures(lib, record)),
      'text/html; charset=utf-8',
    )
  }
  if (op === 'stage-model') {
    need(record.asset, '此阶段尚无模型', 404)
    return reply(res, lib.get(record.asset.hash), 'model/gltf-binary')
  }
  if (op === 'stage-pack') {
    const zip = await exportStage(lib, record, token)
    res.setHeader(
      'Content-Disposition',
      'attachment; filename="PartScope-' + (o.id || o.key) + '-' + token.slice(0, 10) + '.zip"',
    )
    return reply(res, zip, 'application/zip')
  }
  if (op === 'stage-data') return reply(res, record)
  throw new Error('此交付资源不可用')
}
