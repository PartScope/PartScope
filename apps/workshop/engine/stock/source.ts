// Agents receive content addresses rather than URLs or file paths. Each provider
// resolves a public revision, builds its own index, and returns model bytes only.
import { z } from 'zod'
import { at } from '../coordinates.ts'
import type { Library } from '../library.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { root, need, sha, hash } from '../util.ts'
const base = 'https://gitlab.com/kicad/libraries/kicad-packages3D'
const api = 'https://gitlab.com/api/v4/projects/kicad%2Flibraries%2Fkicad-packages3D/repository/'
const token = 'stock/catalogue/kicad/v1'
const rowSchema = z.object({ path: z.string(), oid: z.string() }).strict()
const indexSchema = z
  .object({ format: z.string(), revision: z.string(), items: z.array(rowSchema), digest: z.string() })
  .strict()
type Index = z.infer<typeof indexSchema>
type Row = z.infer<typeof rowSchema>
export interface DownloadOptions {
  signal?: AbortSignal
  request?: (url: string, init: RequestInit) => Promise<Response>
}
interface IndexOptions extends DownloadOptions {
  revision?: string
  progress?: (done: number, total: number) => void
}
const revOK = (r: string) => typeof r === 'string' && /^[0-9a-f]{40}$/.test(r)
const itemOK = (r: Row) =>
  revOK(r.oid) &&
  // oxlint-disable-next-line no-control-regex -- Both parts of the archive path must be free of control characters.
  /^[^\\/\x00-\x1f]+\.3dshapes\/[^\\/\x00-\x1f]+\.step$/i.test(r.path) &&
  !r.path.includes('..')
const read = async (
  url: string,
  signal: AbortSignal | undefined,
  max: number,
  request: DownloadOptions['request'] = fetch,
) => {
  const resp = await request(url, {
    signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(25000)]) : AbortSignal.timeout(25000),
    redirect: 'error',
    credentials: 'omit',
    headers: { 'User-Agent': 'PartScope-Workshop/1.1' },
  })
  need(resp.ok, 'KiCad 公开库暂时不可用，HTTP ' + resp.status, 503, 'SOURCE')
  need(Number(resp.headers.get('content-length')) <= max, '器件文件超出限制')
  const chunks: Uint8Array<ArrayBuffer>[] = []
  let len = 0
  need(resp.body, 'Missing model data')
  for await (const v of resp.body) {
    len += v.length
    need(len <= max, '器件文件超出限制')
    chunks.push(v)
  }
  return { data: Buffer.concat(chunks), headers: resp.headers }
}
export async function refreshIndex({
  revision = 'latest',
  signal,
  progress,
  request = fetch,
}: IndexOptions = {}) {
  if (revision === 'latest')
    revision = z
      .object({ id: z.string() })
      .parse(
        JSON.parse((await read(api + 'commits/master', signal, 1000000, request)).data.toString('utf8')),
      ).id
  need(revOK(revision), '来源的版本号不完整')
  // Install the snapshot only after all pages have been read and verified.
  const page = async (n: number) => {
    const u = api + 'tree?ref=' + revision + '&per_page=100&recursive=true&page=' + n
    const { data, headers } = await read(u, signal, 1024 * 1024, request)
    const rows = z
      .array(z.object({ type: z.string(), path: z.string(), id: z.string() }))
      .parse(JSON.parse(data.toString('utf8')))
    need(Array.isArray(rows) && rows.length > 0, '来源目录不完整，保留上一个索引')
    return {
      items: rows
        .filter((v) => v.type === 'blob' && /\.step$/i.test(v.path))
        .map((v) => ({ path: v.path, oid: v.id })),
      pages: Number(headers.get('x-total-pages')),
    }
  }
  const first = await page(1),
    count = first.pages
  need(count >= 1 && count <= 400, '无法确定公开模型目录的完整页数')
  let k = 1,
    done = 1
  const list = [first.items]
  await Promise.all(
    Array.from({ length: Math.min(3, count - 1) }, async () => {
      while (k < count) {
        const i = ++k
        const result = await page(i)
        need(result.pages === count, '来源目录版本已变化，保留上一个索引')
        list[i - 1] = result.items
        progress?.(++done, count)
      }
    }),
  )
  const items = list.flat().filter(itemOK)
  need(
    items.length > 0 && new Set(items.map((r) => r.path)).size === items.length,
    '模型索引存在重复项或为空',
  )
  const data = { format: 'PartScope/KiCadIndex/1', revision, items }
  return { ...data, digest: hash(data) }
}
export function inspectIndex(input: unknown) {
  const result = indexSchema.parse(input)
  const { digest, ...src } = result
  need(
    src.format === 'PartScope/KiCadIndex/1' &&
      revOK(src.revision) &&
      src.items.length > 0 &&
      src.items.every(itemOK) &&
      hash(src) === digest,
    '公共索引已损坏',
  )
  return result
}
const lists = new WeakMap<Library, Index>()
export function indexFor(lib: Library) {
  const cached = lists.get(lib)
  if (cached) return cached
  const index = inspectIndex(
    lib.cache(token) || JSON.parse(readFileSync(join(root, 'parts', 'kicad.index.json'), 'utf8')),
  )
  lists.set(lib, index)
  return index
}
export async function updateIndex(lib: Library, options: IndexOptions = {}) {
  const q = await refreshIndex(options)
  lib.cache(token, q)
  lists.set(lib, q)
  return { revision: q.revision, total: q.items.length, digest: q.digest }
}
const family = (dir: string) =>
  ({ Resistor_SMD: 'resistor', Capacitor_SMD: 'capacitor', Inductor_SMD: 'inductor', LED_SMD: 'led' })[dir] ||
  (dir.startsWith('Package_')
    ? 'semiconductor'
    : dir.startsWith('Connector_PinHeader')
      ? 'pinHeader'
      : dir.startsWith('Connector')
        ? 'connector'
        : /^(Capacitor|Resistor|Inductor|LED)/.test(dir)
          ? at(dir.split('_'), 0).toLowerCase()
          : 'other')
export function describe(row: Row, revision: string) {
  const [folder, item] = row.path.split('/')
  need(folder && item, 'Invalid component path')
  const category = folder.replace(/\.3dshapes$/, ''),
    footprint = item.slice(0, -5)
  const grid = footprint.match(/(?:_|^)(\d)x(\d{1,3})_P([\d.]+)mm/i)
  const single = footprint.match(
    /^(?:[A-Z0-9]+-)?(?:SOIC|TSSOP|LQFP|TQFP|QFN|VQFN|SOT-23|DIP|SSOP|SOP)-(\d+)/i,
  )
  const group = family(category)
  const pins = grid
    ? Number(grid[1]) * Number(grid[2])
    : single
      ? Number(single[1])
      : /^(?:R|C|L|LED)_\d+_\d+Metric$/.test(footprint)
        ? 2
        : null
  const pitch = grid ? Number(grid[3]) : Number(footprint.match(/_P([\d.]+)mm/i)?.[1]) || null
  const mount = /PinHeader|PinSocket|_THT|_DIP|_TH_|ThroughHole/.test(row.path)
    ? 'tht'
    : /SMD|Package_(QFP|DFN|SO|BGA|LGA|CSP)/.test(row.path)
      ? 'smd'
      : 'other'
  return {
    candidate: 'kc-' + hash([revision, row.oid, row.path]).slice(0, 24),
    provider: 'kicad',
    group,
    category,
    footprint,
    pins,
    pitch,
    mount,
    revision,
    aliases: [category + ':' + footprint],
  }
}
export type RemoteRecord = ReturnType<typeof describe>
const lookup = new WeakMap<Index, RemoteRecord[]>()
export function remote(lib: Library) {
  const index = indexFor(lib)
  const result = lookup.get(index) ?? index.items.map((r) => describe(r, index.revision))
  lookup.set(index, result)
  return result
}
export async function fetchCandidate(
  lib: Library,
  candidate: string,
  { signal, request = fetch }: DownloadOptions = {},
) {
  const index = indexFor(lib),
    items = remote(lib),
    i = items.findIndex((r) => r.candidate === candidate)
  need(i >= 0, '目录已经变化，请重新检索候选', 409, 'STALE')
  const item = index.items[i],
    spec = items[i]
  need(item && spec && itemOK(item), '目录条目无效')
  const url = base + '/-/raw/' + index.revision + '/' + item.path.split('/').map(encodeURIComponent).join('/')
  const { data } = await read(url, signal, 24 * 1024 * 1024, request)
  const oid = createHash('sha1')
    .update('blob ' + data.length + '\0')
    .update(data)
    .digest('hex')
  need(oid === item.oid, 'STEP 与锁定的 Git 对象不一致，已拒绝下载', 409, 'SOURCE')
  const header = data.toString('utf8', 0, 3700).split('FILE_DESCRIPTION')[0] ?? ''
  need(header.startsWith('ISO-10303-21;'), '上游返回的不是 STEP 模型')
  const credit = header
    .split(/\r?\n/)
    .filter((l) => /Copyright/i.test(l) && !l.includes('holder'))
    .map((l) =>
      l
        .replace(/^[\s*]+/, '')
        .trim()
        .slice(0, 136),
    )
    .join(' / ')
    .slice(0, 310)
  const verified = !!(credit && /CC-BY-SA 4\.0/i.test(header) && /exception/i.test(header))
  return {
    spec,
    url,
    oid,
    bytes: data,
    sha: sha(data),
    credit: credit || 'KiCad Libraries',
    license: verified ? 'CC-BY-SA-4.0+KiCad' : 'needs-review',
  }
}
