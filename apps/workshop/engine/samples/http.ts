import type { ServerResponse } from 'node:http'
import type { Reply } from '../http-types.ts'
import type { Library } from '../library.ts'
import { Worker } from 'node:worker_threads'
import { Problem, need, safeId } from '../util.ts'
import { listSamples, sampleRecipe, installed } from './api.ts'
import { initialize } from './build.ts'
import { lookup } from './source.ts'
const allowedViews = new Set([
  'sheet',
  'hero',
  'top',
  'front',
  'side',
  'bottom',
  'rear',
  'inside',
  'inside-top',
  'inside-bottom',
  'inside-sheet',
])
export interface SampleRequest {
  base: string
  id: string
  op: string
  view: string
  rev?: number
}
export function serveSamples(lib: Library, reply: Reply, seed = false) {
  const rows = () => listSamples({ limit: Number.MAX_SAFE_INTEGER }).items
  const active = new Set<undefined | string>()
  if (seed) for (const p of rows()) if (!lib.head(p.id)) initialize(lib, p.id)
  function invoke(packet: SampleRequest) {
    type Answer = {
      error?: { message: string; status: number; code: string }
      png?: Uint8Array
      result?: Awaited<ReturnType<typeof import('./build.ts').buildSample>>
    }
    return new Promise<Buffer | Answer['result']>((resolve, reject) => {
      const worker = new Worker(new URL('./process.ts', import.meta.url), { workerData: packet })
      worker.once('error', reject)
      worker.once('message', ({ error, png, result }: Answer) => {
        if (error) reject(new Problem(error.message, error.status, error.code))
        else resolve(png ? Buffer.from(png) : result)
      })
      worker.once('exit', () => reject(new Problem('装配工作线程已中止，可重新生成', 500)))
    })
  }
  async function route(
    res: ServerResponse,
    id: string | undefined,
    op: string | undefined,
    url: URL,
    p?: { view?: string; rev?: number },
  ) {
    if (!p && !id) {
      const q = url.searchParams.get('q') || '',
        category = url.searchParams.get('category') || ''
      const limit = Number(url.searchParams.get('limit') || 24),
        page = Number(url.searchParams.get('page') || 1)
      need(
        q.length <= 180 &&
          Number.isSafeInteger(page) &&
          page >= 1 &&
          Number.isInteger(limit) &&
          limit >= 1 &&
          limit <= 100,
        '检索范围无效',
      )
      return reply(res, listSamples({ q, category, page, limit }))
    }
    id = safeId(id)
    lookup(id)
    if (!p) {
      if (!op) return reply(res, { ...sampleRecipe(id), state: installed(lib, id) })
      if (op === 'status') return reply(res, installed(lib, id))
      throw new Problem('配方操作未找到', 404)
    }
    need(op && ['preview', 'checkin', 'view'].includes(op), '配方操作未找到', 404)
    const view = p.view || 'inside-top'
    need(allowedViews.has(view), '视角不存在')
    if (op !== 'view') {
      need(p.rev != null && Number.isInteger(p.rev) && p.rev >= 0, '请刷新页面后再生成')
      lib.compare(id, p.rev)
    }
    need(!active.has(id) && active.size < 2, '其他配方正在生成，请稍后重试', 409, 'BUSY')
    active.add(id)
    try {
      const result = await invoke({ base: lib.base, id, op, view, rev: p.rev })
      return op === 'view' ? reply(res, result, 'image/png') : reply(res, result)
    } finally {
      active.delete(id)
    }
  }
  return {
    get rows() {
      return rows()
    },
    route,
  }
}
