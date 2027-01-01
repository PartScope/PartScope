import { z } from 'zod'
import { stockSchema, type StockRecord } from '../stock/registry.ts'
import type { StockTrace } from '../stock/tools.ts'
import type { Order, JobContext } from './types.ts'
export const manifestSchema = z.looseObject({
  id: z.string(),
  project: z.string(),
  path: z.string(),
  gate: z.string(),
  source: z.string(),
  base: z.number().optional(),
  baseJob: z.string().optional(),
})
export type CellManifest = z.output<typeof manifestSchema>
type InventoryContext = Pick<JobContext, 'lib' | 'id' | 'valid'> & { order?: Pick<Order, 'id' | 'key'> }
type BasisContext = InventoryContext & Pick<JobContext, 'read'> & Partial<Pick<JobContext, 'event'>>
interface TransferRecord {
  job: string
  session: string
  project: string
  rev: number
  owner: string
  key: string
  license: string
  hash: string
  revision: string
  size: number[]
  detail: string
  level: string
}
type Reused = Pick<StockRecord, 'key' | 'title' | 'size' | 'review' | 'origin' | 'license'> & { hash: string }
const stockTrace = z.object({
  job: z.string(),
  name: z.string(),
  success: z.boolean(),
  key: z.string().optional(),
  model: z.string().optional(),
  preview: z.string().optional(),
})
export function parseStockTrace(
  value: unknown,
): Pick<StockTrace, 'job' | 'name' | 'success' | 'key' | 'model' | 'preview'> {
  return stockTrace.parse(JSON.parse(String(value)))
}

// Synchronise one enrolled order's evidence in a single write transaction.
// No workers, order logs, unrelated proof caches or executable files cross
// this boundary. The former document and all previous output stay in place.
import fs from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { join, dirname, resolve, sep } from 'node:path'
import { need, atomic, now, hash, safeId, sha } from '../util.ts'
import { Library, objects } from '../library.ts'
import { requireEntry } from '../production/entry.ts'
import { verification } from './witness.ts'
import { readingStamp, visualReading } from './evidence/reading-proof.ts'

function check(f: string, kind: string, required: true): fs.Stats
function check(f: string, kind: string, required?: boolean): fs.Stats | undefined
function check(f: string, kind: string, required = false) {
  // existsSync returns false for dangling symlinks. Inspect the directory
  // entry before realpath or SQLite can follow it.
  const v = fs.lstatSync(f, { throwIfNoEntry: false })
  if (!v && !required) return
  need(
    v &&
      !v.isSymbolicLink() &&
      (kind === 'dir' ? v.isDirectory() : v.isFile() && v.nlink === 1) &&
      fs.realpathSync(f) === f,
    '独立副本含非本地链接或路径异常，请从备份恢复',
    409,
    'UNSAFE_COPY',
  )
  return v
}
function binding(site: string, copy: string, manifest: CellManifest) {
  const project = safeId(manifest.project)
  const path = String(manifest.path || '').replaceAll('\\', '/')
  need(
    path === project + '/library' && site === resolve(site) && copy === join(site, project, 'library'),
    '副本路径与工作区不符',
    409,
    'UNSAFE_COPY',
  )
  check(site, 'dir', true)
  check(join(site, project), 'dir', true)
  check(copy, 'dir', true)
  check(join(copy, 'objects'), 'dir')
  for (const f of [
    'workshop.sqlite',
    'workshop.sqlite-shm',
    'workshop.sqlite-wal',
    'workshop.sqlite-journal',
  ])
    check(join(copy, f), 'file', f === 'workshop.sqlite')
  const file = join(site, 'cell.json')
  need(check(file, 'file', true).size < 16 * 1024 ** 2, '车间清单异常')
  const bytes = fs.readFileSync(file)
  need(
    hash(JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''))) === hash(manifest),
    '车间清单已变化，停止刷新',
    409,
    'STALE_CELL',
  )
  return { file, bytes }
}
function localLibrary(copy: string) {
  // Open only the pre-existing cell database. In particular do not create
  // a catalogue or run schema upgrades while checking an unrelated path.
  const lib: Library = Object.create(Library.prototype)
  Object.assign(lib, {
    base: copy,
    db: new DatabaseSync(join(copy, 'workshop.sqlite')),
    cachedBoards: new Map(),
  })
  try {
    lib.db.exec(
      'PRAGMA busy_timeout=6000; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF;',
    )
    need(
      !lib.db
        .prepare(
          "SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name IN ('cached','revisions') LIMIT 1",
        )
        .get(),
      '副本数据结构异常',
    )
    return lib
  } catch (e) {
    lib.close()
    throw e
  }
}
function readObject(lib: Library, key: string) {
  const bytes = lib.get(key)
  need(sha(bytes) === key, 'Stored object failed its content check', 409, 'CORRUPT')
  return bytes
}
function validObject(lib: Library, key: string) {
  const p = lib.path(key)
  check(dirname(p), 'dir')
  if (!check(p, 'file')) return false
  readObject(lib, key)
  return true
}
// entryStatus writes a disposable report cache even on read paths. Keep
// all such computations in memory on the host and before the local commit.
function preview(lib: Library) {
  const scratch: Library = Object.create(lib),
    cache = new Map<string, unknown>()
  const cached = (k: string, v?: unknown) => {
    if (v !== undefined) cache.set(k, v)
    else return cache.has(k) ? cache.get(k) : lib.cache(k)
  }
  Object.assign(scratch, { cache: cached, cachedBoards: new Map() })
  scratch.tx = (fn) => fn()
  return scratch
}

export function refreshBasis(ctx: BasisContext, site: string, copy: string, manifest: CellManifest) {
  const { lib, id, valid } = ctx
  valid()
  const { doc, digest, rev } = ctx.read()
  need(
    doc.id === id &&
      (!ctx.order?.id || ctx.order.id === id) &&
      !doc.approval &&
      !doc.sandbox &&
      manifest.id === id &&
      digest === hash(doc),
    '需核对新资料、工单和签核状态',
    409,
    'STALE_CELL',
  )
  need(
    copy !== lib.base && !copy.startsWith(lib.base + sep) && !lib.base.startsWith(copy + sep),
    '副本路径与工作区不符',
  )
  const { file, bytes: before } = binding(site, copy, manifest)
  const host = preview(lib),
    g = requireEntry(host, id)
  need(g?.proof && verification(host, id), '新资料须先完成独立复核', 409, 'STALE_CELL')
  const proof = g.proof,
    witnessKey = 'crew/verification/1/' + id,
    cache = `render/live/2/${id}` as const
  const witness = lib.cache(witnessKey),
    stamp = hash(witness)
  const stamps = doc.facts
    .filter((f) => f.status === 'accepted' && visualReading(f))
    .map((f) => readingStamp(lib, doc, f))
  const same = manifest.gate === proof && manifest.source === digest
  const guard = () => {
    valid()
    const actual = lib.head(id)
    need(
      actual?.rev === rev && actual.digest === digest && stamp === hash(lib.cache(witnessKey) || null),
      '同步期间资料或复核记录已变，请重验',
      409,
      'STALE',
    )
    need(binding(site, copy, manifest).bytes.equals(before), '车间清单已变，请重验', 409, 'STALE_CELL')
  }
  const local = localLibrary(copy)
  let published: Buffer<ArrayBuffer> | undefined
  try {
    const head = local.read(id)
    need(
      !head.doc.sandbox &&
        head.doc.identity.sku === doc.identity.sku &&
        head.doc.category === doc.category &&
        !head.doc.approval,
      '副本型号与当前工单不符，拒绝覆盖',
      409,
      'BLOCKED',
    )
    // When only the independent witness was renewed, keep the worker's
    // current model revision. Its evidence must still match the host gate.
    const missing: string[] = []
    for (const h of objects(doc)) {
      readObject(lib, h)
      if (!validObject(local, h)) missing.push(h)
    }
    const stale = stamps.filter(
      (v) => (local.cache(v.key) as { proof: string } | undefined)?.proof !== v.proof,
    )
    guard()
    if (same && !missing.length && !stale.length && hash(local.cache(witnessKey) || null) === stamp) {
      const scratch = preview(local)
      need(
        requireEntry(scratch, id)?.proof === proof && verification(scratch, id),
        '副本证据与主工单不符',
        409,
        'STALE_CELL',
      )
      return manifest
    }
    const next = local.tx(() => {
      // Library.commit normally begins its own transaction. Reuse the outer
      // transaction so revision, readings and witness roll back together.
      const tx: Library = Object.create(local)
      tx.tx = (fn) => fn()
      tx.compare(id, head.rev)
      guard()
      // Stage new files by reference for a read-only gate replay first.
      // Invalid imports and stale witnesses leave no new model or evidence.
      const pending = new Set(missing)
      tx.get = (k: string) => (pending.has(k) ? lib.get(k) : local.get(k))
      tx.present = (k: string) => (pending.has(k) ? lib.present(k) : local.present(k))
      for (const v of stale) tx.cache(v.key, { proof: v.proof })
      const updated = same
        ? head
        : tx.commit(doc, head.rev, '接续主工单 r' + rev + ' · 保留历史装配与独立工作区')
      need(
        (same || updated.digest === digest) && requireEntry(tx, id)?.proof === proof,
        '副本重新计算的证据与主工单不符',
        409,
        'STALE_CELL',
      )
      tx.cache(witnessKey, witness)
      need(verification(tx, id), '独立副本复核记录不完整', 409, 'STALE_CELL')
      const older = tx.cache(cache)
      const base = same
        ? manifest.base
        : older?.proof === proof && older?.base === (doc.model?.hash || '')
          ? older.seq || 0
          : 0
      const data = {
        ...manifest,
        source: digest,
        gate: proof,
        align: g.align,
        fromRev: rev,
        localRev: updated.rev,
        witness: stamp,
        refreshed: now(),
        base,
        baseJob: same ? manifest.baseJob : older?.job,
      }
      // Legacy cells can have no preview job. Match the on-disk JSON exactly.
      if (data.baseJob === undefined) delete data.baseJob
      guard()
      for (const h of missing) {
        if (validObject(local, h)) continue
        need(local.put(lib.get(h)) === h, '独立副本资料校验失败')
      }
      if (missing.length) guard()
      const body = Buffer.from(JSON.stringify(data, null, 2))
      atomic(file, body)
      published = body
      return data
    })
    published = undefined
    ctx.event?.({
      type: 'note',
      text: '已同步 r' + rev + ' 的复核依据 · ' + missing.length + ' 个新原件 · 保留工作区与历史模型',
    })
    return next
  } catch (e) {
    // Restore the old marker if SQLite's own COMMIT failed. Do not roll back
    // a newer marker written by someone else or follow a changed file link.
    if (published && check(file, 'file', true) && fs.readFileSync(file).equals(published))
      atomic(file, before)
    throw e
  } finally {
    local.close()
  }
}

// A handoff authorises an exact checked-in component. Authenticate it
// against the sender's immutable revision, never the sender's current
// head, and never consult a copy of the receipt inside the destination.
const inventoryLicences = new Set([
  'author',
  'CC0-1.0',
  'CC-BY-4.0',
  'CC-BY-SA-4.0',
  'CC-BY-SA-4.0+KiCad',
  'private',
])
function transferredFromStock(lib: Library, r: StockRecord, record: TransferRecord) {
  if (!record.session || typeof record.session !== 'string') return false
  const rows = lib.db.prepare(`SELECT action,result FROM stock_traces
   WHERE job=? AND project=? AND action IN ('model_extract','model_preview','model_add') ORDER BY seq`)
  const drafts = new Set<string>(),
    seen = new Set<string>()
  for (const row of rows.iterate(record.session, record.project)) {
    const result = parseStockTrace(row.result)
    if (
      !result.key ||
      result.job !== record.session ||
      result.name !== row.action ||
      result.success !== true ||
      result.model !== r.model
    )
      continue
    if (row.action === 'model_extract' && result.key?.startsWith('draft-')) drafts.add(result.key)
    else if (
      row.action === 'model_preview' &&
      drafts.has(result.key) &&
      result.preview &&
      lib.present(result.preview)
    ) {
      readObject(lib, result.preview)
      seen.add(result.key)
    } else if (row.action === 'model_add' && seen.size && result.key === r.key) return true
  }
  return false
}
function checkTransfer(ctx: InventoryContext, r: StockRecord, record: TransferRecord) {
  const { lib, id, order } = ctx
  const stale = '器件转交记录已过期或来源分件不符 ' + r.key
  need(
    order?.id === id &&
      order.key &&
      order.key === record.job &&
      record.project &&
      record.project !== id &&
      Number.isInteger(record.rev) &&
      record.rev > 0 &&
      record.owner &&
      r.license === 'private' &&
      r.origin === 'extract' &&
      r.source === 'local' &&
      !r.original &&
      record.license === r.license &&
      record.key === r.key &&
      record.hash === r.model &&
      record.revision === r.revision &&
      Array.isArray(record.size) &&
      hash(record.size) === hash(r.size),
    stale,
    409,
    'STALE_TRANSFER',
  )
  const { doc, rev } = lib.read(safeId(record.project), record.rev)
  const piece = doc.bom?.parts?.find((v) => v.id === record.owner && v.physical)
  need(
    rev === record.rev &&
      !doc.sandbox &&
      doc.model?.hash === record.revision &&
      lib.present(record.revision) &&
      piece &&
      piece.level === record.level &&
      piece.detail === record.detail &&
      transferredFromStock(lib, r, record),
    stale,
    409,
    'STALE_TRANSFER',
  )
}

// Keep the inventory current without copying another project's evidence,
// traces, credentials, staging tickets or files selected by the workcell.
// A private extraction is eligible only with a receiver-specific handoff.
export function refreshInventory(ctx: InventoryContext, site: string, copy: string, manifest: CellManifest) {
  const { lib, id, valid } = ctx
  valid()
  need(
    manifest.id === id &&
      (!ctx.order?.id || ctx.order.id === id) &&
      copy !== lib.base &&
      !copy.startsWith(lib.base + sep) &&
      !lib.base.startsWith(copy + sep),
    '工位和器件库不匹配',
  )
  const source = binding(site, copy, manifest)
  const rows = lib.db.prepare('SELECT key,id,version,record,digest,at FROM stock ORDER BY key').all()
  const local = localLibrary(copy)
  const reuse: Reused[] = [],
    permissions = new Map<string, string>(),
    published: { path: string; stat: fs.Stats }[] = []
  let added = 0,
    restored = 0
  try {
    const guard = () => {
      valid()
      need(source.bytes.equals(binding(site, copy, manifest).bytes), '工位清单已更新', 409, 'STALE_CELL')
      need(
        !local.db
          .prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND tbl_name='stock' LIMIT 1")
          .get(),
        '独立库结构异常',
      )
      for (const [k, digest] of permissions) {
        const transfer = lib.cache(k) as TransferRecord | undefined
        need(
          transfer && hash(transfer) === digest && ctx.order?.key === transfer.job,
          '器件转交记录已过期',
          409,
          'STALE_TRANSFER',
        )
      }
    }
    guard()
    const host = lib.read(id).doc
    const get = local.db.prepare('SELECT id,version,record,digest FROM stock WHERE key=?')
    const add = local.db.prepare('INSERT INTO stock(key,id,version,record,digest,at) VALUES(?,?,?,?,?,?)')
    local.tx(() => {
      const target = local.read(id).doc
      need(
        !target.sandbox &&
          !host.sandbox &&
          !target.approval &&
          !host.approval &&
          target.category === host.category &&
          target.identity.sku === host.identity.sku,
        '禁止同步到其他产品、演练或已签核的工位',
      )
      const objects = new Set<string>()
      for (const row of rows) {
        need(typeof row.record === 'string' && typeof row.at === 'string', 'Invalid stock record')
        const raw: unknown = JSON.parse(row.record)
        const parsed = stockSchema.safeParse(raw)
        if (!parsed.success) {
          if (parsed.error.issues.some((q) => q.path[0] === 'license'))
            need(false, '器件许可未知，禁止复制 ' + row.key, 409, 'LICENSE')
          need(false, '器件库记录校验失败', 409, 'CORRUPT')
        }
        const r = parsed.data
        need(
          row.key === r.key &&
            r.id === row.id &&
            r.version === row.version &&
            r.key === r.id + '@' + r.version &&
            hash(raw) === row.digest &&
            /^[a-f0-9]{64}$/.test(r.model),
          '器件库记录校验失败',
        )
        if (r.license === 'needs-review') continue
        need(inventoryLicences.has(r.license), '器件许可未知，禁止复制 ' + r.key, 409, 'LICENSE')
        const k = 'crew/reuse/1/' + id + '/' + r.key
        const record = lib.cache(k) as TransferRecord | undefined
        if (record) {
          checkTransfer(ctx, r, record)
          permissions.set(k, hash(record))
          reuse.push({
            key: r.key,
            hash: r.model,
            title: r.title,
            size: r.size,
            review: r.review,
            origin: r.origin,
            license: r.license,
          })
        }
        if (!record && r.license === 'private') continue
        const old = get.get(r.key)
        if (old) {
          need(
            old.id === r.id &&
              old.version === r.version &&
              old.digest === row.digest &&
              hash(JSON.parse(String(old.record))) === old.digest,
            '工位同版器件与主库不符，保留原记录 ' + r.key,
            409,
            'STOCK_COLLISION',
          )
        } else {
          add.run(row.key, row.id, row.version, row.record, row.digest, row.at)
          added++
        }
        objects.add(r.model)
        if (r.original) objects.add(r.original)
      }
      // A matching metadata row is not evidence the GLB/STEP still matches.
      // Audit each distinct local object once, before publishing new files.
      const pending = [...objects].filter((h) => !validObject(local, h))
      guard()
      for (const h of pending) {
        const bytes = readObject(lib, h)
        if (validObject(local, h)) continue
        need(local.put(bytes) === h, '同步器件几何校验失败')
        const path = local.path(h)
        published.push({ path, stat: check(path, 'file', true) })
        restored++
      }
      if (pending.length) guard()
    })
    return { added, restored, reuse }
  } catch (error) {
    // SQLite rolled back. Remove only files created by this transfer, and
    // never a pre-existing file or a newer concurrent replacement.
    for (const { path, stat } of published) {
      check(dirname(path), 'dir', true)
      const cur = check(path, 'file')
      if (cur && cur.dev === stat.dev && cur.ino === stat.ino && cur.ctimeMs === stat.ctimeMs)
        fs.unlinkSync(path)
    }
    throw error
  } finally {
    local.close()
  }
}
