import { DatabaseSync } from 'node:sqlite'
import { join, resolve } from 'node:path'
import { mkdirSync, renameSync, existsSync, readFileSync } from 'node:fs'
import { mkdtemp, rm, stat, readFile, writeFile, mkdir, copyFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import {
  variants,
  manifestSchema,
  categories,
  idSchema,
  versionSchema,
  commandSchema,
  parse,
  requireValid,
} from '@partscope/contract'
import type { Manifest, Inventory, Package, Command, Catalog } from '@partscope/contract'
import { archive, copyFolder, extractZip, inside } from './files.ts'
import { inspect, projectLinks } from './inspect.ts'
import type { Validated } from './inspect.ts'
export { inspect, projectLinks } from './inspect.ts'
export { entries, limitStream, archive, extractZip, copyFolder, inside, jsonFile } from './files.ts'
export const projectRoot = fileURLToPath(new URL('../../../', import.meta.url))
const config = join(projectRoot, '.env.local')
if (existsSync(config)) process.loadEnvFile(config)
export const libraryRoot = () => resolve(projectRoot, process.env.PS_MODELS || 'library')
export const workshopRoot = () => resolve(projectRoot, process.env.PARTSCOPE_LIBRARY || 'storage/workshop')
const fields = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
function activeRow(row: Record<string, unknown>) {
  const { id, version, category, scope, data, state } = row
  requireValid(
    typeof id === 'string' &&
      typeof version === 'string' &&
      typeof data === 'string' &&
      typeof category === 'string' &&
      (scope === 'local' || scope === 'public') &&
      (state === 'enabled' || state === 'disabled' || state === 'removed'),
    'Invalid installed package record',
  )
  return { id, version, category, scope, data, state } satisfies {
    id: string
    version: string
    category: string
    scope: Manifest['scope']
    data: string
    state: Package['state']
  }
}
function decode(row: Record<string, unknown>): Validated {
  requireValid(typeof row.data === 'string', 'Invalid package record')
  const value: unknown = JSON.parse(row.data)
  requireValid(
    fields(value) && fields(value.product) && fields(value.privateExtras) && typeof value.size === 'number',
    'Invalid stored package data',
  )
  const manifest = parse(manifestSchema, value.manifest, 'manifest.json')
  requireValid(
    manifest.id === row.id &&
      manifest.version === row.version &&
      manifest.scope === row.scope &&
      manifest.category === row.category,
    'Mismatched package record',
  )
  return { manifest, product: value.product, privateExtras: value.privateExtras, size: value.size }
}
const activeSQL = 'SELECT a.id,a.state,p.* FROM active a JOIN packages p ON a.id=p.id AND a.version=p.version'
const stamp = () => new Date().toISOString()

/** Immutable files and one tiny mutable pointer per model. The writer lock is
 * held only for the switch. Unpacking and geometry checks run before it. */
export function readInstalled(path: string, root = libraryRoot()): Buffer {
  const matched = /^\.\/models\/([^/]+)\/([^/]+)\/(.+)$/.exec(path)
  requireValid(matched, '需要已安装的模型资源地址')
  const store = new ModelStore(root)
  try {
    const [, id, version, key] = matched
    const file = store.resolveFile(id!, version!, key!)
    const bytes = readFileSync(file.path)
    return key!.endsWith('.json')
      ? Buffer.from(
          JSON.stringify(
            projectLinks(
              JSON.parse(bytes.toString()),
              file.manifest,
              file.manifest.scope === 'local' || key!.startsWith('private/'),
            ),
          ),
        )
      : bytes
  } finally {
    store.close()
  }
}
export class ModelStore {
  readonly root: string
  readonly db: DatabaseSync
  constructor(root = libraryRoot()) {
    this.root = resolve(root)
    mkdirSync(join(this.root, '.stage'), { recursive: true })
    this.db = new DatabaseSync(join(this.root, 'index.sqlite'))
    this.db.exec(`PRAGMA busy_timeout=10000;
  PRAGMA journal_mode=WAL;
  PRAGMA synchronous=FULL;
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS packages(
    id TEXT NOT NULL,version TEXT NOT NULL, category TEXT NOT NULL,scope TEXT NOT NULL,
    data TEXT NOT NULL,installed TEXT NOT NULL, PRIMARY KEY (id,version));
  CREATE TABLE IF NOT EXISTS active(
    id TEXT PRIMARY KEY,version TEXT NOT NULL,state TEXT NOT NULL CHECK(state IN ('enabled','disabled','removed')),
    FOREIGN KEY(id,version) REFERENCES packages(id,version));
  CREATE TABLE IF NOT EXISTS changes(
    revision INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL, id TEXT NOT NULL,
    version TEXT NOT NULL, previous TEXT);
  PRAGMA user_version=1;`)
  }
  close() {
    this.db.close()
  }
  get revision() {
    return Number(
      this.db.prepare('SELECT coalesce(max(revision),0) AS revision FROM changes').get()!.revision,
    )
  }
  log(limit = 40) {
    return this.db.prepare('SELECT * FROM changes ORDER BY revision DESC LIMIT ?').all(limit)
  }
  private write<T>(fn: () => T, revision?: number): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      if (revision !== undefined)
        requireValid(this.revision === revision, '模型库已发生变化，请刷新后重试', 409)
      const result = fn()
      this.db.exec('COMMIT')
      return result
    } catch (error) {
      this.db.exec('ROLLBACK')
      throw error
    }
  }
  private row(id: string) {
    const result = this.db.prepare(activeSQL + ' WHERE a.id=?').get(id)
    return result && activeRow(result)
  }
  private get(id: string, version: string) {
    return this.db.prepare('SELECT * FROM packages WHERE id=? AND version=?').get(id, version)
  }
  private set(
    id: string,
    version: string,
    state: Package['state'],
    action: string,
    previous?: string,
    subject = version,
  ) {
    this.db.prepare('INSERT OR REPLACE INTO active (id,version,state) VALUES (?,?,?)').run(id, version, state)
    this.db
      .prepare('INSERT INTO changes (at,action,id,version,previous) VALUES (?,?,?,?,?)')
      .run(stamp(), action, id, subject, previous || null)
    return { id, version, state, revision: this.revision }
  }
  location(m: Pick<Manifest, 'scope' | 'category' | 'id' | 'version'>) {
    return join(this.root, m.scope, m.category, m.id, m.version)
  }
  async install(
    source: string,
    options: { revision?: number; scope?: 'public' | 'local'; activate?: boolean } = {},
  ) {
    const temp = await mkdtemp(join(this.root, '.stage', 'install-'))
    try {
      if ((await stat(source)).isDirectory()) await copyFolder(source, temp)
      else await extractZip(source, temp)
      const verified = await inspect(temp)
      const m = verified.manifest
      if (options.scope) requireValid(options.scope === m.scope, '不允许切换分发范围', 403)
      const dest = this.location(m)
      const data = JSON.stringify(verified)
      let placed = false
      try {
        return this.write(() => {
          const previous = this.row(m.id)
          if (previous)
            requireValid(
              previous.category === m.category && previous.scope === m.scope,
              '同一编号的品类及公开范围不能改变',
              409,
            )
          requireValid(
            !this.get(m.id, m.version) && !existsSync(dest),
            '该版本已安装，请选择现有版本或提高版本号',
            409,
          )
          this.db
            .prepare('INSERT INTO packages VALUES (?,?,?,?,?,?)')
            .run(m.id, m.version, m.category, m.scope, data, stamp())
          mkdirSync(join(dest, '..'), { recursive: true })
          renameSync(temp, dest)
          placed = true
          if (previous && options.activate === false)
            return {
              ...this.set(m.id, previous.version, previous.state, 'stage', previous.version, m.version),
              installed: m.version,
            }
          return this.set(
            m.id,
            m.version,
            options.activate === false ? 'disabled' : 'enabled',
            previous ? 'upgrade' : 'install',
            previous?.version,
          )
        }, options.revision)
      } catch (error) {
        if (placed) renameSync(dest, temp)
        throw error
      }
    } finally {
      await rm(temp, { recursive: true, force: true })
    }
  }
  change(key: string, request: Command) {
    const id = parse(idSchema, key, '模型编号')
    const { action, revision, version } = parse(commandSchema, request, '模型操作')
    return this.write(() => {
      const row = this.row(id)
      requireValid(row, '未找到此模型', 404)
      const rules: Record<Command['action'], [Package['state'][], Package['state']]> = {
        enable: [['disabled'], 'enabled'],
        disable: [['enabled'], 'disabled'],
        remove: [['enabled', 'disabled'], 'removed'],
        restore: [['removed'], 'enabled'],
        switch: [['enabled', 'disabled'], row.state],
      }
      const [allow, next] = rules[action]
      requireValid(allow.includes(row.state), '当前状态不支持此操作', 409)
      const to = action === 'switch' ? version! : row.version
      const selected = this.get(id, to)
      requireValid(selected, '未安装指定版本', 404)
      if (action === 'switch') requireValid(to !== row.version, '此版本已在使用', 409)
      if (next === 'enabled')
        requireValid(
          existsSync(join(this.location(decode(selected).manifest), 'manifest.json')),
          '磁盘中缺少所选版本',
          409,
        )
      return this.set(id, to, next, action, row.version)
    }, revision)
  }
  private current(mode: 'studio' | 'static') {
    // Rank only visible products. Switching or upgrading a version must not
    // promote the model, and the catalog needs neither dates nor private gaps.
    const firstSeen = ' ORDER BY (SELECT MIN(v.installed) FROM packages v WHERE v.id=a.id), a.id'
    const visible = " WHERE a.state='enabled'" + (mode === 'static' ? " AND p.scope='public'" : '')
    return this.db
      .prepare(activeSQL + visible + firstSeen)
      .all()
      .map((row, i) => {
        const item = decode(row)
        item.product.installOrder = i + 1
        return item
      })
      .sort(
        (a, b) =>
          categories.indexOf(a.manifest.category) - categories.indexOf(b.manifest.category) ||
          a.manifest.order - b.manifest.order ||
          a.manifest.id.localeCompare(b.manifest.id),
      )
  }
  catalog(mode: 'studio' | 'static' = 'studio'): Catalog {
    const revision = this.revision
    return {
      api: 1,
      revision,
      mode,
      products: this.current(mode).map((v) =>
        mode === 'studio' ? { ...v.product, ...v.privateExtras } : v.product,
      ),
    }
  }
  inventory(): Inventory {
    const revision = this.revision
    const items: Package[] = []
    const versions = this.db.prepare(
      "SELECT version,installed,json_extract(data,'$.size') AS size,json_array_length(data,'$.manifest.files') AS files,json_extract(data,'$.manifest.adapter') AS adapter FROM packages WHERE id=? ORDER BY installed DESC",
    )
    for (const row of this.db
      .prepare(activeSQL + ' ORDER BY p.installed DESC')
      .all()
      .map(activeRow)) {
      const { manifest: m, product } = decode(row)
      items.push({
        id: m.id,
        category: m.category,
        scope: m.scope,
        version: row.version,
        state: row.state,
        brand: m.brand,
        name: m.name,
        cover: String(product.cover),
        releases: versions.all(row.id).map(({ version, installed, files, size, adapter }) => {
          const kind = variants.find((v) => v === adapter)
          if (
            !kind ||
            typeof version !== 'string' ||
            typeof installed !== 'string' ||
            typeof files !== 'number' ||
            typeof size !== 'number'
          )
            throw Error('Invalid stored release for ' + row.id)
          return { version, installed, files, size, adapter: kind }
        }),
      })
    }
    return { revision, items }
  }

  private stored(id: string, version?: string) {
    parse(idSchema, id, '模型编号')
    const row = version ? this.get(id, parse(versionSchema, version, '版本')) : this.row(id)
    requireValid(row, '未找到模型版本', 404)
    return decode(row)
  }
  resolveFile(id: string, version: string, name: string, mode: 'static' | 'studio' = 'studio') {
    const item = this.stored(id, version),
      m = item.manifest
    requireValid(
      mode === 'studio' || (m.scope === 'public' && !name.startsWith('private/')),
      '未找到资源',
      404,
    )
    requireValid(
      m.files.some((q) => q.path === name),
      '未声明的文件',
      404,
    )
    const current = this.row(id)
    requireValid(
      current?.state === 'enabled' || (mode === 'studio' && name === m.entries.cover),
      '模型未启用',
      404,
    )
    return { path: inside(this.location(m), name), manifest: m }
  }
  files(id: string, version?: string) {
    return this.stored(id, version).manifest
  }
  async verify(id: string, version?: string) {
    const stored = this.stored(id, version)
    const fresh = await inspect(this.location(stored.manifest))
    // Legacy indexes predate this derived field. Keep their exact verification
    // contract without backfilling or rehashing models during catalog reads.
    requireValid(fields(stored.product._bundle) && fields(fresh.product._bundle), 'Invalid model version')
    if (!Object.hasOwn(stored.product._bundle, 'geometrySha256')) {
      const bundle = fresh.product._bundle
      delete bundle.geometrySha256
    }
    requireValid(JSON.stringify(fresh) === JSON.stringify(stored), '模型内容与安装记录不一致，请发布新版本')
    return fresh.manifest
  }
  async download(id: string, version?: string, includeLocal = false) {
    const m = await this.verify(id, version)
    requireValid(includeLocal || m.scope === 'public', '本机样品不能随公开模型包分发', 403)
    const files = includeLocal ? m.files : m.files.filter((f) => !f.path.startsWith('private/'))
    return archive(this.location(m), files, { ...m, files })
  }
  async snapshot(target: string) {
    const dir = resolve(target)
    const revision = this.revision
    const models = this.current('static')
    for (const item of models) {
      const m = item.manifest
      await this.verify(m.id, m.version)
      const dest = inside(dir, m.id + '/' + m.version)
      for (const f of m.files) {
        if (f.path.startsWith('private/')) continue
        const output = inside(dest, f.path)
        await mkdir(join(output, '..'), { recursive: true })
        const source = inside(this.location(m), f.path)
        if (f.path.endsWith('.json')) {
          const json: unknown = JSON.parse(await readFile(source, 'utf8'))
          await writeFile(output, JSON.stringify(projectLinks(json, m)))
        } else await copyFile(source, output)
      }
    }
    const catalog: Catalog = { api: 1, revision, mode: 'static', products: models.map((m) => m.product) }
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'catalog.json'), JSON.stringify(catalog))
    return catalog
  }
}
