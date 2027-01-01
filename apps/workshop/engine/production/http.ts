import type { Reply } from '../http-types.ts'
import type { ServerResponse } from 'node:http'
import { planType } from './contract.ts'
import { factoryAction, actionPayload, thumbnailPayload, workerMessage } from './worker-protocol.ts'
import type { z } from 'zod'
import type { Library } from '../library.ts'
import { printView } from './display.ts'
export { printView } from './display.ts'
import { lightView } from './lighting.ts'
import { finishTable } from './finish-map.ts'
import { sha } from '../util.ts'
import { readHeader } from '../glb.ts'
import { Worker } from 'node:worker_threads'
import { Problem, need, safeId } from '../util.ts'
import { status } from './flow.ts'
import { fromBOM } from '../live.ts'
import { privateObject } from '../stream.ts'
import { archiveKey } from '../stock/catalog-pose.ts'
import { summary } from '../project.ts'

// Only the current lightweight projection lives here. Cross-process saves,
// reverts and worker commits advance rev, even if the digest repeats.
export function projectIndex(lib: Library) {
  const rows = new Map<string, ReturnType<typeof summary>>()
  const heads = lib.db.prepare('SELECT id, MAX(rev) rev FROM revisions GROUP BY id ORDER BY id')
  return () => {
    const pending = new Set(rows.keys())
    const list = heads.all().map(({ id, rev }) => {
      need(typeof id === 'string', 'Invalid project id')
      pending.delete(id)
      const cached = rows.get(id)
      if (cached && cached.rev === rev) return cached
      const value = summary(lib, id)
      rows.set(id, value)
      return value
    })
    for (const k of pending) rows.delete(k)
    return list.filter((p) => !p.opticalStudy)
  }
}
const cover = (s?: string) => (/^\/assets\/[0-9a-z_/-]+\.webp$/i.test(s || '') ? s : '')
const link = (s?: string) => (/^https?:\/\//i.test(s || '') ? s : '')
function overview(lib: Library, row: ReturnType<typeof summary>) {
  const { doc, rev } = lib.read(row.id)
  const f = doc.factory
  if (!f?.receipt || f.receipt.asset !== doc.model?.hash) return
  const p = planType.parse(lib.data(f.plan))
  const out = {
    id: row.id,
    rev,
    manufacturer: row.manufacturer,
    name: row.name,
    sku: row.sku,
    variant: row.variant,
    category: row.category,
    coverage: p.coverage,
    lighting: lightView(doc),
    hash: f.receipt.asset,
    print: printView(doc, lib, p),
    exterior:
      p.assemblyDatum === 'envelope' && row.category === 'ssd' && !p.families.some((f) => f.kind === 'ic'),
    cover: cover(doc.cover) || '/api/factory/' + row.id + '/cover?hash=' + f.receipt.asset,
    width: doc.identity.width,
    height: doc.identity.height,
    depth: doc.identity.depth,
    areas: p.areas,
    scope: p.scope,
    phases: p.phases,
    receipt: f.receipt,
    report: f.report,
    missing: p.missing,
    url: link(
      doc.sources.find((s) => s.owner === 'maker' && s.url)?.url || doc.sources.find((s) => s.url)?.url,
    ),
    links: [...new Set(doc.sources.map((s) => link(s.url)).filter(Boolean))],
    dies: p.microscopy.map(({ id, name, area, subtitle, layers, relationship }) => ({
      id,
      name,
      area,
      subtitle,
      relationship,
      kind: layers[0]?.kind || 'die',
      architecture: layers.some((q) => q.kind === 'architecture'),
    })),
  }
  return out
}
export function details(lib: Library, id: string, rev?: number | string | null) {
  const { doc, rev: current } = lib.read(id)
  if (rev != null) need(Number(rev) === current, '已更新工程，请刷新后查看当前照片与模型', 409, 'STALE')
  const ui = status(lib, id)
  if (!doc.factory) return ui
  const plan = planType.parse(lib.data(doc.factory.plan))
  const sources = plan.sources.map(({ id: key, hash, role, note, registration }) => {
    const s = doc.sources.find((t) => t.hash === hash && !t.quarantine)
    return {
      id: key,
      hash,
      role,
      note,
      registration,
      label: s?.label,
      format: s?.format,
      width: s?.width,
      height: s?.height,
      url: link(s?.url),
      image: s?.display ? '/api/projects/' + id + '/source/' + s.id + '/image?hash=' + s.display : '',
    }
  })
  const { parts, families, missing, microscopy, areas, phases, zones, scope, size, thickness } = plan
  return {
    ...ui,
    lighting: lightView(doc),
    print: printView(doc, lib, plan),
    finishes: finishTable(lib, doc),
    components: ui.ready ? fromBOM(doc.bom.parts) : [],
    sources,
    parts,
    families,
    missing,
    microscopy,
    areas,
    phases,
    zones,
    scope,
    size,
    thickness,
  }
}
function action(input: z.output<typeof thumbnailPayload>, thumbnail: true): Promise<Uint8Array>
function action(input: z.output<typeof actionPayload>, thumbnail?: false): Promise<unknown>
function action(
  input: z.output<typeof actionPayload> | z.output<typeof thumbnailPayload>,
  thumbnail = false,
) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(thumbnail ? './thumbnail.ts' : './worker.ts', import.meta.url), {
      workerData: input,
    })
    worker.once('error', reject)
    worker.once('message', (message: unknown) => {
      const parsed = workerMessage.safeParse(message)
      if (!parsed.success) return reject(parsed.error)
      const { result, error } = parsed.data
      if (error) reject(new Problem(error.message, error.status || 409, error.code))
      else if (thumbnail && !(result instanceof Uint8Array)) reject(new Error('Invalid thumbnail response'))
      else resolve(result)
    })
    worker.once('exit', () => reject(new Problem('装配线程已退出，请检查实物证据和锁定清单', 500)))
  })
}
export function serveFactory(lib: Library, reply: Reply, projects: ReturnType<typeof projectIndex>) {
  const active = new Set<string>()
  const data = new Map<string, ReturnType<typeof overview>>(),
    thumbnails = new Map<string, Promise<Uint8Array>>()
  let thumbnailQueue = Promise.resolve()
  return async (
    res: ServerResponse,
    project: string | undefined,
    op: string | undefined,
    url: URL,
    p?: unknown,
  ) => {
    if (p === undefined && !project) {
      const list: NonNullable<ReturnType<typeof overview>>[] = []
      for (const item of projects()) {
        if (item.assembly !== 'proof') {
          data.delete(item.id)
          continue
        }
        if (data.get(item.id)?.rev !== item.rev) data.set(item.id, overview(lib, item))
        const o = data.get(item.id)
        if (o) list.push(o)
      }
      return reply(res, list)
    }
    const id = safeId(project)
    if (p === undefined && op === 'sheet') {
      const { doc } = lib.read(id),
        v = printView(doc)
      need(v && v.model === url.searchParams.get('hash'), '排印层已变化，请刷新', 409, 'STALE')
      const { index, face } = Object.fromEntries(url.searchParams)
      need(
        index && face && /^\d{1,3}$/.test(index) && ['before', 'after'].includes(face),
        '请指定原始图层或重绘图层',
      )
      const t = doc.factory?.imprint?.textures[+index]
      need(t?.redrawn, '未重绘此区域', 404)
      const digest = face === 'before' ? t.reference : t.sha256
      const data = lib.get(face === 'before' ? v.base : v.model)
      const { desc, bin } = readHeader(data)
      for (const m of desc.images || []) {
        if (m.bufferView == null || !m.mimeType) continue
        const b = desc.bufferViews?.[m.bufferView]
        if (!b) continue
        const start = bin + (b.byteOffset || 0)
        const slice = data.subarray(start, start + b.byteLength)
        if (!['image/png', 'image/jpeg'].includes(m.mimeType) || sha(slice) !== digest) continue
        res.setHeader('Cache-Control', 'private, no-store')
        res.setHeader('Content-Type', m.mimeType)
        res.setHeader('Content-Length', slice.length)
        res.end(slice)
        return
      }
      throw new Problem('原始纹理未能和排印记录匹配', 409, 'STALE')
    }
    if (p === undefined && op === 'print') {
      const v = printView(lib.read(id).doc)
      need(v && v.model === url.searchParams.get('hash'), '重绘图层与工单版本不符', 409, 'STALE')
      return privateObject(lib, res, v.model, 'model/gltf-binary')
    }
    if (p === undefined && op === 'cover') {
      const digest = url.searchParams.get('hash')
      const { doc } = lib.read(id)
      need(
        digest && doc.factory?.receipt?.asset === digest && doc.model?.hash === digest,
        '封面与工单版本不符',
        409,
        'STALE',
      )
      const flip = doc.factory?.presentation?.turn === 180
      const portrait = lib.cache(archiveKey(digest, flip ? 180 : 0))
      if (
        portrait &&
        typeof portrait === 'object' &&
        'image' in portrait &&
        typeof portrait.image === 'string' &&
        portrait.image
      )
        return privateObject(lib, res, portrait.image, 'image/webp')
      const key = digest + '-' + flip
      let result = thumbnails.get(key)
      if (!result) {
        const run = thumbnailQueue.then(() =>
          action({ path: lib.path(digest), digest, flip, category: doc.category }, true),
        )
        thumbnailQueue = run.then(
          () => {},
          () => {
            thumbnails.delete(key)
          },
        )
        const first = thumbnails.keys().next()
        if (thumbnails.size >= 48 && !first.done) thumbnails.delete(first.value)
        thumbnails.set(key, run)
        result = run
      }
      const bytes = await result
      if (!res.destroyed) {
        res.setHeader('Content-Type', 'image/webp')
        res.setHeader('Content-Length', bytes.byteLength)
        res.setHeader('Cache-Control', 'private, no-store')
        res.end(bytes)
      }
      return
    }
    if (p === undefined) {
      need(!op, '装配页面不存在', 404)
      return reply(res, details(lib, id, url.searchParams.get('rev')))
    }
    const operation = factoryAction.safeParse(op)
    need(operation.success, '不支持该装配操作', 404)
    const payload = actionPayload.shape.p.safeParse(p)
    need(payload.success, '请先选择工程修订')
    lib.compare(id, payload.data.rev)
    need(active.size < 2 && !active.has(id), '已有装配任务正在运行', 409, 'BUSY')
    active.add(id)
    try {
      return reply(res, await action({ base: lib.base, id, op: operation.data, p: payload.data }))
    } finally {
      active.delete(id)
    }
  }
}
