import type {
  BoardMap,
  Project,
  Source,
  Revision,
  LiveState,
  EntryReport,
  EntryMarker,
  PrefabState,
  PrefabReview,
} from './project-types.ts'
import { z } from 'zod'
import { workshopRoot } from '@partscope/store'
import { DatabaseSync } from 'node:sqlite'
import { mkdirSync, readFileSync, existsSync, statSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { need, atomic, sha, hash, safeId, now } from './util.ts'

const json = (x: unknown) => JSON.stringify(x)
const metadata = z.object({ rev: z.number().int(), at: z.string(), digest: z.string(), note: z.string() })
const versionHead = metadata.pick({ rev: true, digest: true })
const isRecord = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x)
function isProject(doc: unknown, id: string): doc is Project {
  return (
    isRecord(doc) &&
    doc.id === id &&
    isRecord(doc.identity) &&
    isRecord(doc.bom) &&
    Array.isArray(doc.bom.parts) &&
    Array.isArray(doc.sources) &&
    Array.isArray(doc.facts)
  )
}
function isBoard(v: unknown): v is BoardMap {
  return isRecord(v) && Array.isArray(v.parts) && isRecord(v.bounds) && Array.isArray(v.nets)
}
export const defaultBase = workshopRoot
export class Library {
  readonly base: string
  readonly db: DatabaseSync
  private readonly cachedBoards = new Map<string, BoardMap>()
  constructor(dir = defaultBase(), options?: { snapshot: string }) {
    if (!options) mkdirSync(dir, { recursive: true })
    this.base = realpathSync(dir)
    if (options) {
      this.db = new DatabaseSync(options.snapshot, { readOnly: true })
      return
    }
    this.db = new DatabaseSync(join(this.base, 'workshop.sqlite'))
    this.db
      .exec(`PRAGMA busy_timeout=6000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS revisions(
      id TEXT NOT NULL, rev INTEGER NOT NULL, at TEXT NOT NULL, note TEXT NOT NULL, content TEXT NOT NULL,
      digest TEXT NOT NULL, parent TEXT NOT NULL, PRIMARY KEY(id,rev));
    CREATE TABLE IF NOT EXISTS releases(
      project TEXT NOT NULL, version TEXT NOT NULL, at TEXT NOT NULL, rev INTEGER NOT NULL, digest TEXT NOT NULL,
      manifest TEXT NOT NULL, PRIMARY KEY(project,version));
    CREATE TABLE IF NOT EXISTS active(project TEXT PRIMARY KEY, version TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS events(
      seq INTEGER PRIMARY KEY, project TEXT NOT NULL, at TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS cached(key TEXT PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS stock(
      key TEXT PRIMARY KEY, id TEXT NOT NULL, version TEXT NOT NULL,
      record TEXT NOT NULL, digest TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS stock_traces(
      job TEXT NOT NULL, seq INTEGER NOT NULL, project TEXT NOT NULL, at TEXT NOT NULL,
      action TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(job,seq));
    CREATE TABLE IF NOT EXISTS factory_runs(
      job TEXT PRIMARY KEY, project TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL, data TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS factory_project ON factory_runs(project,at DESC);
    CREATE TABLE IF NOT EXISTS stock_staging(
      ticket TEXT PRIMARY KEY, session TEXT NOT NULL, record TEXT NOT NULL, digest TEXT NOT NULL, at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS attempts(project TEXT, link TEXT, at TEXT, state TEXT, message TEXT,
      PRIMARY KEY(project,link));
  `)
  }
  close() {
    this.db.close()
  }
  tx<T>(callback: () => T) {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const out = callback()
      this.db.exec('COMMIT')
      return out
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  ids() {
    return this.db
      .prepare('SELECT DISTINCT id FROM revisions ORDER BY id')
      .all()
      .map((v) => z.string().parse(v.id))
  }
  read(id: string, rev?: number): Revision {
    safeId(id)
    const r =
      rev != null
        ? this.db.prepare('SELECT * FROM revisions WHERE id=? AND rev=?').get(id, rev)
        : this.db.prepare('SELECT * FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1').get(id)
    need(r, '项目或修订不存在', 404, 'NOT_FOUND')
    need(typeof r.content === 'string', '项目内容无效', 409, 'CORRUPT')
    const doc: unknown = JSON.parse(r.content)
    need(isProject(doc, id), '项目编号不匹配，请从备份恢复', 409, 'CORRUPT')
    return { doc, ...metadata.parse(r) }
  }
  history(id: string) {
    return this.db
      .prepare('SELECT rev,at,note,digest,parent FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 300')
      .all(safeId(id))
      .map((row) => metadata.extend({ parent: z.string() }).parse(row))
  }
  head(id: string) {
    const row = this.db
      .prepare('SELECT rev,digest FROM revisions WHERE id=? ORDER BY rev DESC LIMIT 1')
      .get(safeId(id))
    return row && versionHead.parse(row)
  }
  compare(id: string, rev: number) {
    const current = this.head(id)
    need(
      Number.isInteger(rev) && rev === (current?.rev || 0),
      current ? '另一个窗口已经修改了该项目，请刷新后再试' : '项目尚未建立',
      409,
      'STALE',
      { rev: current?.rev || 0 },
    )
    return current
  }
  commit(doc: Project, expected: number, note: string) {
    const digest = hash(doc),
      id = safeId(doc.id)
    return this.tx(() => {
      const current = this.compare(id, expected)
      if (digest === current?.digest) return this.read(id)
      const data = json(doc)
      need(Buffer.byteLength(data) <= 20 * 1024 * 1024, '单个项目清单超过 20 MB，请分批拆分')
      this.db
        .prepare('INSERT INTO revisions VALUES (?,?,?,?,?,?,?)')
        .run(id, expected + 1, now(), note, data, digest, current?.digest || '')
      return this.read(id)
    })
  }
  restore(id: string, rev: number, fromRev: number) {
    const prev = this.read(id, fromRev)
    prev.doc.approval = null
    return this.commit(prev.doc, rev, '恢复到修订 ' + fromRev + '，保留后续历史')
  }
  cache(key: string, value: unknown): void
  cache(key: `sample/build/${string}`): { time: number; key: string } | null | undefined
  cache(key: `factory/build/${string}`): { at: number; token: string } | undefined
  cache(key: 'render/latest'): string | undefined
  cache(key: `render/live/2/${string}`): LiveState | undefined
  cache(key: `crew/prefab/stream/1/${string}`): PrefabState | undefined
  cache(key: `production/entry/1/${string}`): EntryReport | undefined
  cache(key: `production/gate/1/${string}`): EntryMarker | undefined
  cache(key: `crew/prefab/witness/1/${string}`): PrefabReview | undefined
  cache(key: string): unknown
  cache(key: string, value?: unknown): unknown {
    if (value !== undefined)
      this.db.prepare('INSERT OR REPLACE INTO cached VALUES (?,?)').run(key, json(value))
    else {
      const r = this.db.prepare('SELECT payload FROM cached WHERE key=?').get(key)
      return r && JSON.parse(z.string().parse(r.payload))
    }
  }
  path(digest: string) {
    need(typeof digest === 'string' && /^[a-f0-9]{64}$/.test(digest), '资料指纹无效', 400)
    return join(this.base, 'objects', digest.slice(0, 2), digest)
  }
  put(bytes: Uint8Array) {
    const digest = sha(bytes),
      path = this.path(digest)
    if (!existsSync(path) || statSync(path).size !== bytes.length) atomic(path, bytes)
    return digest
  }
  putJSON(data: unknown) {
    return this.put(Buffer.from(json(data)))
  }
  present(digest: string) {
    return !!digest && existsSync(this.path(digest)) && statSync(this.path(digest)).isFile()
  }
  get(digest: string) {
    need(this.present(digest), '原件缺失，请重新导入同一文件', 409, 'MISSING')
    const b = readFileSync(this.path(digest))
    return b
  }
  data(digest: string): unknown {
    return JSON.parse(this.get(digest).toString('utf8'))
  }
  board(source: Pick<Source, 'format' | 'data'> | undefined) {
    need(source?.format === 'board' && source?.data, '没有可用的点位图')
    const k = source.data
    const prior = this.cachedBoards.get(k)
    if (prior) return prior
    const board = this.data(k)
    need(isBoard(board), '点位图数据无效', 409, 'CORRUPT')
    const first = this.cachedBoards.keys().next()
    if (this.cachedBoards.size > 2 && !first.done) this.cachedBoards.delete(first.value)
    this.cachedBoards.set(k, board)
    return board
  }
  listVersions(id: string) {
    const active = this.db.prepare('SELECT version,at FROM active WHERE project=?').get(id)
    const versions = this.db
      .prepare('SELECT version,at,rev,digest FROM releases WHERE project=? ORDER BY at DESC')
      .all(id)
    const log = this.db
      .prepare('SELECT action,target,at FROM events WHERE project=? ORDER BY seq DESC LIMIT 40')
      .all(id)
    const release = z.object({ version: z.string(), at: z.string() })
    const history = release.extend({ rev: z.number().int(), digest: z.string() })
    const event = z.object({ action: z.string(), target: z.string(), at: z.string() })
    return {
      active: active && release.parse(active),
      versions: history.array().parse(versions),
      log: event.array().parse(log),
    }
  }
  log(id: string, action: string, which: string) {
    this.db
      .prepare('INSERT INTO events(project,at,action,target) VALUES(?,?,?,?)')
      .run(id, now(), action, which)
  }
  attempt(id: string, link: string, state: string, message: string) {
    this.db.prepare('INSERT OR REPLACE INTO attempts VALUES (?,?,?,?,?)').run(id, link, now(), state, message)
  }
  attempts(id: string) {
    const rows = this.db
      .prepare('SELECT link,at,state,message FROM attempts WHERE project=? ORDER BY at DESC')
      .all(id)
    return z
      .array(z.object({ link: z.string(), at: z.string(), state: z.string(), message: z.string() }))
      .parse(rows)
  }
}
export function objects(doc: Project) {
  const seen = new Set<string>()
  for (const s of doc.sources)
    for (const k of ['hash', 'display', 'extracted', 'data'] as const) if (s[k]) seen.add(s[k])
  if (doc.model?.hash) {
    seen.add(doc.model.hash)
    seen.add(doc.model.data)
  }
  if (doc.model?.cell) seen.add(doc.model.cell)
  if (doc.model?.geometry) seen.add(doc.model.geometry)
  if (doc.stock?.placements) seen.add(doc.stock.placements)
  if (doc.factory) {
    const f = doc.factory
    for (const v of [
      f.plan,
      f.inventory,
      f.selections,
      f.receipt?.witness,
      f.imprint?.model,
      f.imprint?.order,
    ])
      if (v) seen.add(v)
  }
  if (doc.optics?.transferSources) seen.add(doc.optics.transferSources)
  if (doc.optics?.transfer) {
    const { order, image, table } = doc.optics.transfer
    seen.add(order)
    seen.add(image)
    seen.add(table)
  }
  for (const row of doc.optics?.surfaces || []) {
    seen.add(row.model)
    seen.add(row.basis)
  }
  if (doc.profile?.blob) seen.add(doc.profile.blob)
  for (const q of doc.stock?.locks || []) {
    seen.add(q.model)
    if (q.original) seen.add(q.original)
  }
  for (const r of Object.values(doc.comparisons)) if (r.image) seen.add(r.image)
  return [...seen]
}
export function verifyStorage(lib: Library, doc: Project) {
  const problems: { hash: string; error: string }[] = []
  for (const d of objects(doc))
    try {
      lib.get(d)
    } catch (e) {
      problems.push({ hash: d, error: e instanceof Error ? e.message : String(e) })
    }
  return problems
}
