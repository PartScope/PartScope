import type { SQLOutputValue } from 'node:sqlite'
import type { DownloadOptions, RemoteRecord } from './source.ts'
import { mapVector, vector } from '../coordinates.ts'
import type { BomPart, Vector } from '../project-types.ts'
import type { Library } from '../library.ts'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { hash, sha, root, need, now, uid, round } from '../util.ts'
import { inspectModel } from '../glb.ts'
import { fetchCandidate, remote, indexFor } from './source.ts'
import { author } from './house.ts'
import { normalizeGLB, meshInfo } from './shape.ts'
import { readSTEP } from './step.ts'
import { renderSheet } from './preview.ts'
const prepared = new WeakSet<Library>()
const dir = join(root, 'parts')
export const groups = [
  'resistor',
  'capacitor',
  'inductor',
  'led',
  'semiconductor',
  'pinHeader',
  'fan',
  'connector',
  'chassis',
  'other',
]
export const mounts = ['smd', 'tht', 'other']
const title = z.string().trim().min(1).max(152)
const who = z.string().trim().min(1).max(310)
const version = z
  .string()
  .trim()
  .regex(/^(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})\.(?:0|[1-9]\d{0,5})$/)
const id = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._-]{1,90}$/)
const number = z.number().positive().max(150)
const base = z
  .object({
    id,
    version,
    title,
    group: z.enum(groups),
    mount: z.enum(mounts),
    footprint: title,
    pitch: number.nullable().default(null),
    pins: z.number().int().min(1).max(10000).nullable().default(null),
    aliases: z.array(title).max(25).default([]),
    mpn: z.array(title).max(30).default([]),
    note: z.string().trim().max(500).default(''),
    credit: who,
    license: z.enum([
      'private',
      'author',
      'CC0-1.0',
      'CC-BY-4.0',
      'CC-BY-SA-4.0',
      'CC-BY-SA-4.0+KiCad',
      'needs-review',
    ]),
    url: z.string().max(1200).default(''),
    revision: z.string().max(160).default(''),
    source: z.enum(['local', 'studio', 'kicad']),
    origin: z.enum(['glb', 'step', 'parameter', 'extract']),
    original: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
    oid: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .optional(),
    params: z.object({}).passthrough().optional(),
    file: z.string().optional(),
  })
  .strict()
const manualMeta = base
  .pick({
    title: true,
    group: true,
    mount: true,
    footprint: true,
    pitch: true,
    pins: true,
    aliases: true,
    mpn: true,
    note: true,
    credit: true,
    url: true,
    revision: true,
  })
  .extend({
    license: z.enum(['private', 'author', 'CC0-1.0', 'CC-BY-4.0', 'CC-BY-SA-4.0']).default('private'),
    datum: z.array(z.number().min(-1000).max(1000)).length(3).optional(),
  })
  .strict()
const encode = JSON.stringify
const vec = z.tuple([z.number(), z.number(), z.number()])
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const stockSchema = base.extend({
  key: z.string(),
  model: digest,
  datum: vec,
  size: vec,
  bytes: z.number().int().positive(),
  triangles: z.number().int().positive(),
  materials: z.number().int().nonnegative(),
  images: z.number().int().nonnegative(),
  preview: digest.optional(),
  view: z.string().optional(),
  review: z.string().optional(),
})
export type StockRecord = z.output<typeof stockSchema>
// A private package used only to compare the original geometry may predate
// the public catalogue fields. Verify the original record, without defaults.
export const gaugeSchema = stockSchema
  .pick({
    key: true,
    id: true,
    version: true,
    origin: true,
    license: true,
    model: true,
    revision: true,
    datum: true,
    size: true,
    triangles: true,
    materials: true,
    images: true,
  })
  .strip()
const historicalGauge = gaugeSchema
  .extend({
    key: z.literal('local.intel-z890-pch@1.0.0'),
    origin: z.literal('extract'),
    license: z.literal('private'),
    original: digest.optional(),
  })
  .strict()
type GaugeRecord = z.output<typeof historicalGauge> & Partial<StockRecord>
const storedSchema = stockSchema.or(historicalGauge)
const catalogRecord = (record: StockRecord | GaugeRecord): record is StockRecord =>
  typeof record.title === 'string'
export const stockSeed = z
  .object({ format: z.string(), license: digest, records: z.array(stockSchema), digest })
  .strict()
type SearchRecord = Partial<StockRecord> &
  Partial<RemoteRecord> &
  Pick<StockRecord, 'group' | 'mount' | 'pins' | 'pitch' | 'aliases' | 'footprint'>
const readRecord = (row: Record<string, SQLOutputValue> | undefined): StockRecord | GaugeRecord => {
  need(row, '模型不存在或尚未入库', 404, 'NOT_FOUND')
  const raw: unknown = JSON.parse(z.string().parse(row.record))
  need(hash(raw) === row.digest, '库记录完整性检查失败', 409, 'CORRUPT')
  const r = storedSchema.parse(raw)
  need(!row.key || r.key === row.key, '库记录完整性检查失败', 409, 'CORRUPT')
  return r
}
function requireCatalog(r: StockRecord | GaugeRecord) {
  need(catalogRecord(r), '历史外形量规不可用作公共模型', 409, 'FOOTPRINT')
  return r
}
const recordFrom = (row: Record<string, SQLOutputValue> | undefined) => requireCatalog(readRecord(row))
function insert(lib: Library, r: StockRecord) {
  const digest = hash(r)
  const row = lib.db.prepare('SELECT * FROM stock WHERE key=?').get(r.key)
  if (row) {
    need(
      row.digest === digest && hash(recordFrom(row)) === digest,
      '同编号版本已有不同内容，不能覆盖。请创建新版本。',
      409,
      'VERSION_EXISTS',
    )
    return false
  }
  lib.db
    .prepare('INSERT INTO stock VALUES(?,?,?,?,?,?)')
    .run(r.key, r.id, r.version, encode(r), digest, now())
  return true
}
// Seed is an optional offline starter pack, never the limit of what the agent can retrieve.
export function initializeStock(lib: Library) {
  if (prepared.has(lib)) return
  const { digest, ...src } = stockSeed.parse(JSON.parse(readFileSync(join(dir, 'registry.json'), 'utf8')))
  need(
    src.format === 'PartScope/stock/1' &&
      hash(src) === digest &&
      sha(readFileSync(join(dir, 'kicad/LICENSE.md'))) === src.license,
    '初始模型包清单不完整',
  )
  lib.tx(() => {
    for (const raw of src.records) {
      const {
        model,
        datum: _datum,
        size: _size,
        bytes,
        triangles: _triangles,
        key,
        materials: _materials,
        images: _images,
        ...fields
      } = raw
      const meta = base.parse(fields)
      need(key === meta.id + '@' + meta.version, '初始库版本不一致')
      if (insert(lib, raw)) {
        const b = readFileSync(join(dir, 'models', key + '.glb'))
        need(b.length === bytes && sha(b) === model, '内置模型损坏 ' + key)
        lib.put(b)
        if (meta.original) {
          need(
            meta.file === 'kicad/' + meta.footprint + '.step' && !/[\\/]/.test(meta.footprint),
            '初始模型路径错误',
          )
          const input = readFileSync(join(dir, meta.file))
          need(sha(input) === meta.original, '原始 STEP 不匹配')
          lib.put(input)
        }
      }
    }
  })
  prepared.add(lib)
}
export function catalog(lib: Library) {
  initializeStock(lib)
  return lib.db.prepare('SELECT * FROM stock ORDER BY id,at DESC').all().map(readRecord).filter(catalogRecord)
}
export function stored(lib: Library, key: string, fetchBlobs = true) {
  initializeStock(lib)
  const r = readRecord(lib.db.prepare('SELECT * FROM stock WHERE key=?').get(key))
  if (fetchBlobs) {
    lib.get(r.model)
    if (r.original) lib.get(r.original)
  }
  return r
}
export function storedModel(lib: Library, key: string, fetchBlobs = true) {
  return requireCatalog(stored(lib, key, fetchBlobs))
}
export function stockObjects(lib: Library, seen: Set<string>) {
  const exists = (table: string) =>
    lib.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table)
  if (exists('stock_traces'))
    for (const row of lib.db.prepare('SELECT result FROM stock_traces').iterate()) {
      const q = z.object({ preview: z.string().optional() }).parse(JSON.parse(z.string().parse(row.result)))
      // Assembly previews point at an in-app route. Stock preview bytes are
      // addressed by digest. Skip only known live routes, not corrupt hashes.
      if (q.preview && !/^#live\/[a-z0-9_.-]+$/i.test(q.preview)) seen.add(q.preview)
    }
  for (const table of ['stock', 'stock_staging']) {
    if (!exists(table)) continue
    for (const row of lib.db.prepare('SELECT * FROM ' + table).iterate()) {
      const r = readRecord(row)
      for (const k of [r.original, r.model, r.preview]) if (k) seen.add(k)
    }
  }
}
export const canonical = (value: string) =>
  String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff.]+/g, '')
const parseInput = z
  .object({
    q: z.string().trim().max(160).default(''),
    group: z.enum(groups).optional(),
    mount: z.enum(mounts).optional(),
    pins: z.number().int().positive().max(10000).optional(),
    pitch: number.optional(),
    origin: z.enum(['all', 'library', 'kicad', 'local']).default('all'),
    limit: z.number().int().min(1).max(150).default(16),
    page: z.number().int().min(1).max(2000).default(1),
  })
  .strict()
const display = ({
  id,
  key,
  title,
  group,
  mount,
  pins,
  pitch,
  footprint,
  version,
  source,
  origin,
  size,
  mpn,
  candidate,
  provider,
  category,
  license,
  triangles,
}: SearchRecord) => ({
  id,
  key,
  title,
  group,
  mount,
  pins,
  pitch,
  footprint,
  version,
  source,
  origin,
  size,
  mpn,
  candidate,
  provider,
  category,
  license,
  triangles,
})
const chinese: Record<string, string> = {
  电阻: 'resistor',
  电容: 'capacitor',
  电感: 'inductor',
  排针: 'pinHeader',
  直针: 'pinHeader',
  风扇: 'fan',
  连接器: 'connector',
  芯片: 'semiconductor',
  发光二极管: 'led',
}
export function find(lib: Library, input: unknown = {}) {
  const f = parseInput.parse(input)
  const needle = canonical(f.q)
  const words = f.q
    .split(/\s+/)
    .filter(Boolean)
    .map((k) => canonical(chinese[k] || k))
    .filter(Boolean)
  const local = catalog(lib)
  const seen = new Set(local.filter((r) => r.source === 'kicad').map((r) => r.footprint + '@' + r.revision))
  const matches: { score: number; el: SearchRecord }[] = []
  const search = (el: SearchRecord) => {
    if (
      (f.group && el.group !== f.group) ||
      (f.mount && el.mount !== f.mount) ||
      (f.pins && f.pins !== el.pins) ||
      (f.pitch && Math.abs(f.pitch - (el.pitch || 0)) > 0.001)
    )
      return
    const fields = [
      el.key,
      el.id,
      el.title,
      el.footprint,
      ...el.aliases,
      ...(el.mpn || []),
      el.category,
      el.group,
    ]
      .filter((s): s is string => !!s)
      .map(canonical)
    const label = fields.join(' ')
    let score = 0
    if (needle) {
      if (fields.includes(needle)) score = 10
      else if (fields.some((k) => k.startsWith(needle))) score = 5
      else if (label.includes(needle)) score = 4
      else if (words.every((w) => label.includes(w))) score = 3
      else return
    }
    matches.push({ score: score + (el.key ? 1 : 0), el })
  }
  if (f.origin !== 'kicad')
    for (const el of local) if (f.origin !== 'local' || el.source !== 'kicad') search(el)
  if (f.origin === 'all' || f.origin === 'kicad')
    for (const el of remote(lib))
      if (f.origin === 'kicad' || !seen.has(el.footprint + '@' + el.revision)) search(el)
  matches.sort(
    (a, b) =>
      b.score - a.score ||
      Number(!!b.el.key) - Number(!!a.el.key) ||
      a.el.footprint.length - b.el.footprint.length ||
      a.el.footprint.localeCompare(b.el.footprint),
  )
  const offset = (f.page - 1) * f.limit
  return {
    total: matches.length,
    page: f.page,
    hasMore: matches.length > offset + f.limit,
    library: local.length,
    indexed: indexFor(lib).items.length,
    revision: indexFor(lib).revision,
    results: matches.slice(offset, offset + f.limit).map((v) => display(v.el)),
  }
}
export function compatibleSize(part: Pick<BomPart, 'w' | 'h' | 'd'>, asset: { size: number[] }, angle = 0) {
  const a = asset.size
  if (!a || a.length !== 3) return { ok: false, delta: [] }
  const dims: Vector = [part.w, part.h, part.d]
  const [x, y, z] = vector(a)
  const local: Vector = Math.abs(angle) % 180 === 90 ? [y, x, z] : [x, y, z]
  const delta = mapVector(local, (n, i) => round(n - dims[i]))
  return {
    ok: delta.every((v, i) => Math.abs(v) <= Math.max(0.06, Math.min(0.36, Number(dims[i]) * 0.04))),
    delta,
  }
}
export function suggestModels(
  part: BomPart,
  all: Iterable<Pick<StockRecord, 'key' | 'pitch' | 'pins' | 'footprint' | 'size' | 'aliases' | 'mpn'>>,
  footprint = '',
  pins = 0,
) {
  const search = [footprint, part.marking, part.role, part.name].map(canonical).filter(Boolean)
  const result: {
    key: string
    turn: number
    matched: boolean
    dimensions: boolean
    level: 'exact' | 'check-size' | 'geometry'
  }[] = []
  for (const item of all) {
    if (pins && item.pins && item.pins !== pins) continue
    const identities = [item.footprint, ...(item.aliases || []), ...(item.mpn || [])].map(canonical)
    const exact = search.some((v) => identities.includes(v))
    const test = [0, 90].map((turn) => ({ ...compatibleSize(part, item, turn), turn })).find((x) => x.ok)
    if (exact || test)
      result.push({
        key: item.key,
        turn: test?.turn || 0,
        matched: exact,
        dimensions: !!test,
        level: exact && test ? 'exact' : exact ? 'check-size' : 'geometry',
      })
  }
  return result
    .sort((a, b) => Number(b.matched) - Number(a.matched) || Number(b.dimensions) - Number(a.dimensions))
    .slice(0, 8)
}

function saveStage(lib: Library, session: string, r: StockRecord, existing?: string) {
  const ticket = existing || uid('draft')
  lib.db
    .prepare('INSERT OR REPLACE INTO stock_staging VALUES(?,?,?,?,?)')
    .run(ticket, session, encode(r), hash(r), now())
  return { ticket, ...r }
}
export function drafts(lib: Library, session: string) {
  return lib.db
    .prepare('SELECT * FROM stock_staging WHERE session=? ORDER BY at DESC')
    .all(session)
    .map((row) => ({ ticket: z.string().parse(row.ticket), ...recordFrom(row) }))
}
export function draft(lib: Library, session: string, ticket: string) {
  const row = lib.db.prepare('SELECT * FROM stock_staging WHERE ticket=? AND session=?').get(ticket, session)
  need(row, '未找到本次会话中的暂存模型', 404, 'NOT_FOUND')
  const r = recordFrom(row)
  lib.get(r.model)
  return r
}
async function stage(
  lib: Library,
  session: string,
  shape: { bytes: Buffer; datum: number[] },
  meta: unknown,
  signal?: AbortSignal,
) {
  const data = await meshInfo(shape.bytes)
  const checked = await inspectModel(shape.bytes)
  need(
    checked.triangles === data.triangles && !checked.noPBR && !checked.normalMissing,
    '转换后的模型缺少法线或 PBR 材质',
  )
  const info = base.parse(meta),
    key = info.id + '@' + info.version
  need(
    shape.datum.every((v) => Number.isFinite(v) && Math.abs(v) <= 1400),
    '模型的基准面偏差过大，需先修正原点',
  )
  signal?.throwIfAborted()
  const r = {
    ...info,
    key,
    ...data,
    datum: vector(shape.datum),
    bytes: shape.bytes.length,
    model: lib.put(shape.bytes),
  }
  // Identical meshes can be re-submitted with a different seating datum or
  // revised dimension evidence. A preview only applies to the same draft.
  const submission = hash(r)
  const prev = drafts(lib, session).find(
    ({ ticket: _ticket, preview: _preview, view: _view, ...o }) =>
      o.key === key && o.model === r.model && hash(o) === submission,
  )
  return prev || saveStage(lib, session, r)
}
export async function download(
  lib: Library,
  session: string,
  candidate: string,
  options: DownloadOptions = {},
) {
  const status = await fetchCandidate(lib, candidate, options)
  const { spec: s, bytes, url, oid, credit, license } = status
  const cached = catalog(lib).find((v) => v.original === status.sha && v.source === 'kicad')
  if (cached) return { existing: true, ...cached }
  const shape = await readSTEP(bytes, s.group)
  const stem = s.footprint
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/-$/, '')
    .slice(0, 62)
  const short = (stem || 'part') + '-' + hash(s.category + ':' + s.footprint).slice(0, 8)
  return stage(
    lib,
    session,
    shape,
    {
      id: 'kicad.' + short,
      version: '1.0.0',
      title: s.footprint,
      footprint: s.footprint,
      group: s.group,
      mount: s.mount,
      pins: s.pins,
      pitch: s.pitch,
      aliases: s.aliases,
      origin: 'step',
      source: 'kicad',
      url,
      oid,
      credit,
      license,
      revision: s.revision,
      original: lib.put(bytes),
      note: '原始 STEP 已核对来源版本。封装和引脚字段从上游文件名识别，需结合目标板核实。',
    },
    options.signal,
  )
}
export async function createShape(lib: Library, session: string, input: unknown, signal?: AbortSignal) {
  const {
    params,
    title: label,
    version: ver = '1.0.0',
    id: stem,
  } = z
    .object({
      id: z.string().optional(),
      title: z.string().optional(),
      version: z.string().optional(),
      params: z.unknown(),
    })
    .parse(input)
  const built = await author(params)
  const d = built.definition
  const code = stem
    ? 'local.' + id.parse(stem).replace(/^local\./, '')
    : 'local.' + d.params.kind + '-' + hash(d.params).slice(0, 14)
  return stage(
    lib,
    session,
    built,
    {
      ...d,
      id: code,
      title: label || d.title,
      version: ver,
      aliases: [d.footprint],
      source: 'studio',
      origin: 'parameter',
      license: 'author',
      credit: 'PartScope · 自建参数化模型',
      revision: 'ps-param/1',
      note: '按给定参数生成，不证明型号或用料。',
    },
    signal,
  )
}
export async function importShape(lib: Library, session: string, input: unknown, bytes: Buffer) {
  const {
    id: stem,
    version: ver = '1.0.0',
    format,
    ...raw
  } = z.looseObject({ id: z.string(), version: z.string().optional(), format: z.string() }).parse(input)
  const { datum, ...meta } = manualMeta.parse(raw)
  need(
    Buffer.isBuffer(bytes) && bytes.length && bytes.length < 48 * 1024 ** 2,
    '请选择 48 MB 以下的 GLB 或 STEP',
  )
  need(['glb', 'step'].includes(format), '请选择 GLB 或 STEP')
  if (meta.url) need(/^https?:\/\/[^@\s]+$/i.test(meta.url), '请使用不含登录信息的公开来源网址')
  if (['CC-BY-4.0', 'CC-BY-SA-4.0'].includes(meta.license)) need(meta.url, '需要提供署名来源链接')
  const shape = format === 'step' ? await readSTEP(bytes, meta.group) : await normalizeGLB(bytes, { datum })
  return stage(
    lib,
    session,
    { ...shape, datum: datum || shape.datum },
    {
      ...meta,
      id: 'local.' + id.parse(stem).replace(/^local\./, ''),
      version: ver,
      source: 'local',
      origin: format,
      original: lib.put(bytes),
    },
  )
}
export async function extractShape(
  lib: Library,
  session: string,
  project: string,
  owner: string,
  opts: unknown,
) {
  const { doc } = lib.read(project)
  const p = doc.bom.parts.find((p) => p.id === owner && p.physical)
  need(doc.model && p, '没有对应实体模型')
  const shape = await normalizeGLB(lib.get(doc.model.hash), { part: owner, check: false })
  const own = (doc.stock?.locks || []).every((lock) => lock.license === 'author')
  const {
    id: stem,
    version: ver = '1.0.0',
    ...input
  } = z.looseObject({ id: z.string(), version: z.string().optional() }).parse(opts)
  const { datum, ...meta } = manualMeta.parse(input)
  need(!doc.sandbox || meta.license === 'private', '演练样件只可作为内部参考')
  need(own || meta.license === 'private', '来源含独立许可的模型，请直接复用原版本或只作内部参考')
  return stage(
    lib,
    session,
    { ...shape, datum: datum || shape.datum },
    {
      ...meta,
      id: 'local.' + id.parse(stem).replace(/^local\./, ''),
      version: ver,
      source: 'local',
      origin: 'extract',
      revision: doc.model.hash,
    },
  )
}
export async function preview(lib: Library, session: string, key: string, mode = 'sheet') {
  const pending = key.startsWith('draft-')
  const record = pending ? draft(lib, session, key) : storedModel(lib, key)
  let png: Buffer
  const edgeDetail =
    /^local\.standard-(d[45]-udimm|d5-sodimm)$/.test(record.id) && ['sheet', 'top', 'front'].includes(mode)
  const cacheKey = (edgeDetail ? 'stock/proof/4/' : 'stock/proof/3/') + record.model + '/' + mode
  const entry = lib.cache(cacheKey)
  if (typeof entry === 'string' && lib.present(entry)) png = lib.get(entry)
  else {
    png = await renderSheet(lib.get(record.model), mode, { assembly: !!record.images, edgeDetail })
    lib.cache(cacheKey, lib.put(png))
  }
  const token = sha(png)
  if (pending) {
    const r = draft(lib, session, key)
    need(r.model === record.model, '候选已经变化，请重新查看', 409, 'STALE')
    if (!r.preview || mode === 'sheet') saveStage(lib, session, { ...r, preview: token, view: mode }, key)
  }
  return {
    png,
    info: {
      ...display(record),
      key: pending ? undefined : record.key,
      ticket: pending ? key : undefined,
      datum: record.datum,
      unit: 'mm',
      bounds: 'XYZ / centered; datum = footprint origin in this frame',
      sha256: record.model,
      preview: token,
      mode,
      license: record.license,
      warning: record.images ? '已应用实物纹理，微观表面在交互视图中核对。' : undefined,
    },
  }
}
const stageMeta = z
  .object({
    ticket: z.string().min(6).max(120),
    expected: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    review: z.string().trim().min(4).max(500),
    version: version.optional(),
  })
  .strict()
export function register(lib: Library, session: string, input: unknown) {
  const args = stageMeta.parse(input)
  initializeStock(lib)
  return lib.tx(() => {
    const proposed = draft(lib, session, args.ticket)
    const { preview: image, view: _view, ...r } = proposed
    if (args.expected) need(r.model === args.expected, '候选内容已经变化，需重新预览', 409, 'STALE')
    need(image && lib.get(image).length, '请先查看候选的几何预览', 409, 'PREVIEW')
    need(r.license !== 'needs-review', '该文件没有可自动确认的授权信息，已保留在待核对区', 409, 'LICENSE')
    if (r.original) lib.get(r.original)
    if (args.version) {
      r.version = args.version
      r.key = r.id + '@' + r.version
    }
    const same = lib.db.prepare('SELECT * FROM stock WHERE key=?').get(r.key)
    if (same) {
      const prev = recordFrom(same)
      const { review: _review, ...comparable } = prev
      need(
        hash(comparable) === hash(r),
        '现有版本不可改写。请保留原版本并指定新版本号。',
        409,
        'VERSION_EXISTS',
      )
      return { existing: true, ...prev }
    }
    r.review = args.review
    insert(lib, r)
    lib.log('@models', '公共模型入库', r.key)
    lib.db.prepare('DELETE FROM stock_staging WHERE ticket=? AND session=?').run(args.ticket, session)
    return { existing: false, ...r }
  })
}
export function discard(lib: Library, session: string, ticket: string) {
  draft(lib, session, ticket)
  lib.db.prepare('DELETE FROM stock_staging WHERE ticket=? AND session=?').run(ticket, session)
  return { discarded: ticket }
}
