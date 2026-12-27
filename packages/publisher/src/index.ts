import { mkdir, writeFile, copyFile, rm, mkdtemp, readFile, rename, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { categories, safePath, manifestSchema, parse, requireValid } from '@partscope/contract'
import type { Manifest, Scope, Adapter } from '@partscope/contract'
import { entries, inspect, ModelStore, copyFolder, inside, jsonFile } from '@partscope/store'

type ObjectData = Record<string, unknown>
type Source = {
  product: ObjectData & { id: string; brand: string; name: string; type: number }
  version: string
  order: number
  scope: Scope
  adapter: Adapter
  geometry: string
  cover: string
  viewer?: string
  fit?: string
  study?: string
  rig: ObjectData
  sources: ObjectData
}
/** One way into the published registry, shared by the workbench, migration,
 * and external authors. Only declared, passive assets may go in a delivery. */
export class Delivery {
  readonly root: string
  constructor(root: string) {
    this.root = root
  }
  async add(path: string, bytes: Uint8Array | string) {
    requireValid(safePath(path), '不支持的资源 ' + path)
    await mkdir(dirname(join(this.root, path)), { recursive: true })
    await writeFile(join(this.root, path), bytes, { flag: 'wx' })
    return 'pkg:/' + path
  }
  async json(path: string, data: unknown) {
    return this.add(path, JSON.stringify(data, null, 2) + '\n')
  }
  async copy(path: string, source: string) {
    requireValid(safePath(path), '不支持的资源 ' + path)
    await mkdir(dirname(join(this.root, path)), { recursive: true })
    await copyFile(source, join(this.root, path), 1)
    return 'pkg:/' + path
  }
  async finish(source: Source) {
    const { product, version, order, scope, adapter, geometry, cover, viewer, fit, study, rig, sources } =
      source
    const { id, brand, name, type } = product
    const category = categories[type]
    const catalog = 'product.json',
      assembly = 'assembly.json'
    await this.json(catalog, product)
    await this.json(assembly, rig)
    await this.json('sources.json', sources)
    const raw = {
      schema: 'partscope/model@1',
      id,
      brand,
      name,
      category,
      adapter,
      version,
      order,
      scope,
      entries: { catalog, assembly, geometry, cover, viewer, fit, study, sources: 'sources.json' },
      files: await entries(this.root),
    }
    const manifest: Manifest = parse(manifestSchema, raw, '交付清单')
    await this.json('manifest.json', manifest)
    return manifest
  }
}
export async function publishDelivery(
  store: ModelStore,
  produce: (out: Delivery) => Promise<Source>,
  activate = true,
  revision = store.revision,
) {
  const folder = await mkdtemp(join(store.root, '.stage', 'publish-'))
  try {
    const out = new Delivery(folder)
    const source = await produce(out)
    await out.finish(source)
    await inspect(folder)
    return await store.install(folder, { activate, revision })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

export function nextPatch(store: ModelStore, id: string) {
  const item = store.inventory().items.find((p) => p.id === id)
  if (!item) return '1.0.0'
  const [major, minor, patch] = item.releases
    .map((x) => x.version.split('.').map(Number))
    .sort((a, b) => b[0]! - a[0]! || b[1]! - a[1]! || b[2]! - a[2]!)[0]!
  return [major, minor, patch! + 1].join('.')
}

/** Refresh the declared file list of an authoring directory. The registry
 * is never edited in place. Restore the draft's old manifest on failure. */
export async function seal(root: string, version?: string, fit?: string) {
  const file = join(root, 'manifest.json')
  const disk = await entries(root)
  const original = await readFile(file)
  const draft = (await jsonFile(file)) as Partial<Manifest>
  if (fit && draft.entries) draft.entries.fit = fit
  const files = disk.filter((f) => f.path !== 'manifest.json')
  const manifest = parse(manifestSchema, { ...draft, version: version || draft.version, files }, '交付清单')
  const tmp = join(root, '.manifest.tmp')
  await writeFile(tmp, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
  try {
    await rename(tmp, file)
    try {
      return (await inspect(root)).manifest
    } catch (error) {
      await writeFile(file, original)
      throw error
    }
  } finally {
    await unlink(tmp).catch(() => {})
  }
}
type Draft = {
  manifest: Manifest
  folder: string
  read: (name: string) => Promise<Record<string, unknown>>
  putFit: (bytes: Uint8Array) => Promise<string>
  put: (name: string, bytes: Uint8Array | string) => Promise<string>
  json: (name: string, value: unknown) => Promise<string>
}
/** Patch an approved package by copy-on-write. Review captions and microscope
 * media therefore participate in the same history and rollback as geometry. */
export async function revise(
  store: ModelStore,
  id: string,
  change: (draft: Draft) => Promise<void | false>,
  expectedVersion?: string,
) {
  const revision = store.revision
  const m = store.files(id)
  requireValid(
    store.inventory().items.some((p) => p.id === id && p.state === 'enabled'),
    '仅能增补在用的模型',
  )
  requireValid(!expectedVersion || m.version === expectedVersion, '图鉴已切换版本，请重新读取', 409)
  const version = nextPatch(store, id)
  const folder = await mkdtemp(join(store.root, '.stage', 'edit-'))
  const put = async (name: string, bytes: Uint8Array | string) => {
    requireValid(safePath(name) && name !== 'manifest.json', '资源路径无效')
    const path = inside(folder, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, bytes)
    return 'pkg:/' + name
  }
  try {
    await copyFolder(store.location(m), folder)
    let fit: string | undefined
    const changed = await change({
      manifest: m,
      folder,
      putFit: async (bytes) => {
        fit = m.entries.fit || 'fit.glb.gz'
        return put(fit, bytes)
      },
      put,
      json: (key, value) => put(key, JSON.stringify(value, null, 2) + '\n'),
      read: async (key) => (await jsonFile(inside(folder, key))) as Record<string, unknown>,
    })
    if (changed === false) return
    await seal(folder, version, fit)
    return await store.install(folder, { revision })
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
