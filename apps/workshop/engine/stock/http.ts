import type { ServerResponse } from 'node:http'
import type { Reply, Send } from '../http-types.ts'
import { z } from 'zod'
import type { Library } from '../library.ts'
import { uid, explain, need, safeId, Problem, now } from '../util.ts'
import { catalog, drafts, draft, stored, importShape, extractShape, discard, find } from './registry.ts'
import { toolsFor, history } from './tools.ts'
import { runStockAgent, stockAgentRequest } from './agent.ts'
import { indexFor } from './source.ts'
const read = (lib: Library, session: string, key: string) =>
  key.startsWith('draft-') ? draft(lib, session, key) : stored(lib, key)
export function serveStock(lib: Library, reply: Reply, send: Send) {
  const jobs = new Map<string, { job: string; status: string; at: string }>()
  const desk = 'studio'
  const publicStatus = (job: string) => {
    const status = jobs.get(job)
    const log = history(lib, job)
    need(status || log.length, '没有该任务记录', 404)
    return { ...status, job, status: status?.status || 'archived', log }
  }
  return async function route(
    res: ServerResponse,
    id: string | undefined,
    op: string | undefined,
    url: URL,
    p?: unknown,
    bytes?: Buffer,
  ) {
    if (!p) {
      const key = url.searchParams.get('key') || ''
      if (id === 'tools') return reply(res, toolsFor(lib, { session: desk }).declarations)
      if (id === 'jobs') return reply(res, publicStatus(safeId(op)))
      if (id === 'home' || !id) {
        const index = indexFor(lib),
          data = catalog(lib)
        const log = lib.db
          .prepare(
            "SELECT job,MAX(at) AS at,COUNT(*) AS n FROM stock_traces WHERE job LIKE 'agent-%' GROUP BY job ORDER BY at DESC LIMIT 18",
          )
          .all()
        const recent = [...jobs.values()]
          .filter((j) => j.status === 'running' && !log.some((v) => v.job === j.job))
          .map(({ job, at }) => ({ job, at, n: 0 }))
        return reply(res, {
          assets: data,
          pending: drafts(lib, desk),
          total: index.items.length,
          revision: index.revision,
          recent: [...recent, ...log],
        })
      }
      if (id === 'asset' || id === 'original') {
        const entry = read(lib, desk, key)
        if (id === 'original') {
          need(entry.original, '本模型没有独立原文件')
          return send(res, lib.get(entry.original), entry.id + (entry.origin === 'step' ? '.step' : '.glb'))
        }
        return reply(res, lib.get(entry.model), 'model/gltf-binary')
      }
      if (id === 'proof') {
        const job = safeId(op),
          info = history(lib, job).find((v) => v.preview && v.preview === key)
        need(info?.preview && lib.present(info.preview), '未找到对应的工具预览图', 404)
        return reply(res, lib.get(info.preview), 'image/png')
      }
      if (id === 'bindings') {
        const { doc } = lib.read(safeId(op))
        return reply(
          res,
          doc.stock ? { ...doc.stock, entries: lib.data(doc.stock.placements) } : { entries: [], locks: [] },
        )
      }
      throw new Problem('没有此模型资源', 404)
    }
    if (id === 'search') return reply(res, find(lib, p))
    if (id === 'import') {
      need(bytes, '请选择 48 MB 以下的 GLB 或 STEP')
      return reply(res, await importShape(lib, desk, p, bytes))
    }
    if (id === 'extract') {
      const { project, owner, meta } = z
        .object({ project: z.string(), owner: z.string(), meta: z.unknown() })
        .parse(p)
      return reply(res, await extractShape(lib, desk, safeId(project), owner, meta))
    }
    if (id === 'discard')
      return reply(res, discard(lib, desk, z.object({ ticket: z.string() }).parse(p).ticket))
    if (id === 'agent') {
      const task = stockAgentRequest.parse(p)
      need(task.prompt.trim() && task.prompt.length <= 2200, '请填写器件任务')
      need(
        [...jobs.values()].filter((q) => q.status === 'running').length < 2,
        '已有两个确定的建模任务在执行中，请稍候',
        409,
      )
      const job = uid('agent')
      const status = { job, status: 'running', at: now() }
      jobs.set(job, status)
      if (jobs.size > 48) {
        const item = Array.from(jobs.values()).find((r) => r.status !== 'running')
        if (item) jobs.delete(item.job)
      }
      runStockAgent(lib, task, { session: job })
        .then((out) => {
          Object.assign(status, { status: 'finished', message: out.message })
        })
        .catch((err: unknown) => {
          Object.assign(status, { status: 'failed', error: explain(err).message })
        })
      return reply(res, status)
    }
    if (id === 'tool') {
      need(op, '模型操作无法识别', 404)
      const action = toolsFor(lib, { session: desk })
      const r = await action.invoke(op, p)
      if (!r.ok) throw new Problem(r.data.error, 422, r.data.code)
      if (r.png) return reply(res, { ...r.data, image: 'data:image/png;base64,' + r.png.toString('base64') })
      return reply(res, r.data)
    }
    throw new Problem('模型操作无法识别', 404)
  }
}
