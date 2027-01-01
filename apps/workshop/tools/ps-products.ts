import type { Manifest } from '@partscope/contract'
import type { StationRig, Dimensions } from './ps/station.ts'
interface ProductMeta {
  id: string
  name: string
  category: string
  brand?: string
  sku?: string
  manufacturer?: string
  version?: string
  scope?: string
  entries?: { geometry?: string }
  dimensions?: Dimensions
  dir?: string
}
interface SearchOptions {
  library?: string
  repo?: string
  category?: string
  hash?: boolean
  workshop?: string
}
// Read-only discovery of complete products and subassemblies before authoring.
// Loads metadata only. Never imports scripts from the library or model folders.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { DatabaseSync } from 'node:sqlite'
import { brotliDecompressSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { libraryRoot } from '@partscope/store'

const app = fileURLToPath(new URL('..', import.meta.url))
const json = <T>(f: string): T | undefined =>
  existsSync(f) ? JSON.parse(readFileSync(f, 'utf8').replace(/^\ufeff/, '')) : undefined
const directories = (p: string) =>
  existsSync(p)
    ? readdirSync(p, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => join(p, d.name))
    : []
const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
const local = (d: string, f: string) =>
  typeof f === 'string' && /^[a-z0-9_.-]+$/i.test(f) && !f.includes('..') ? join(d, f) : null

export function searchProducts(
  terms: string[],
  { library = libraryRoot(), repo, category, hash = false, workshop = app }: SearchOptions = {},
) {
  const wanted = terms.map(norm).filter(Boolean)
  const found: NonNullable<ReturnType<typeof candidate>>[] = []
  function offer(meta: ProductMeta | undefined, dir: string, source: string) {
    const item = candidate(meta, dir, source)
    if (item) found.push(item)
  }
  function candidate(meta: ProductMeta | undefined, dir: string, source: string) {
    if (!meta?.id || (category && meta.category !== category)) return
    const match = (o: unknown) => wanted.every((t) => norm(o).includes(t))
    const main = [meta.id, meta.name, meta.sku, meta.manufacturer, meta.brand, meta.category]
    if (!match(main) && !match([...main, json<ProductMeta>(join(dir, 'product.json'))?.sku])) return
    const geometry = local(dir, meta.entries?.geometry || 'product.glb')
    const file = geometry && [geometry, geometry + '.br'].find((p) => existsSync(p))
    const product = json<ProductMeta>(join(dir, 'product.json'))
    const rig = json<StationRig>(join(dir, source === 'station' ? 'rig.json' : 'assembly.json'))?.info
    const record = {
      source,
      id: meta.id,
      version: meta.version || null,
      category: meta.category,
      brand: meta.brand || product?.manufacturer,
      name: meta.name,
      sku: product?.sku ?? meta.sku,
      scope: meta.scope,
      dir,
      geometry: file || null,
      dimensions: rig?.size || product?.dimensions,
      diameter: rig?.diameter,
      thickness: rig?.thickness,
      rotors: rig?.rotors?.map((r) => ({ axis: r.axis, sign: r.sign })),
      exit: rig?.exit,
    }
    const row: typeof record & { glbSha256?: string } = record
    if (hash && file) {
      const b = readFileSync(file)
      row.glbSha256 = createHash('sha256')
        .update(file.endsWith('.br') ? brotliDecompressSync(b, { maxOutputLength: 512 * 1024 * 1024 }) : b)
        .digest('hex')
    }
    return row
  }
  const idx = join(library, 'index.sqlite')
  if (existsSync(idx)) {
    const db = new DatabaseSync(idx, { readOnly: true })
    try {
      for (const p of db
        .prepare(
          "SELECT p.data FROM active a JOIN packages p ON a.id=p.id AND a.version=p.version WHERE a.state='enabled' ORDER BY a.id",
        )
        .all()) {
        if (typeof p.data !== 'string') throw Error('Invalid model metadata')
        const { manifest: m }: { manifest: Manifest } = JSON.parse(p.data)
        if (
          [m.scope, m.category, m.id, m.version].every(
            (x) => typeof x === 'string' && /^[a-z0-9_.-]+$/i.test(x) && !x.includes('..'),
          )
        )
          offer(m, join(library, m.scope, m.category, m.id, m.version), 'installed')
      }
    } finally {
      db.close()
    }
  }
  const models = repo ? resolve(repo) : resolve(workshop, '../../../PartScope-Models/models')
  if (repo && !existsSync(models)) throw Error('Missing models directory: ' + models)
  for (const dir of directories(models).flatMap(directories))
    offer(json(join(dir, 'model.json')), dir, 'repository')
  const products = join(workshop, 'products')
  for (const s of json<(ProductMeta & { dir: string })[]>(join(products, 'slots.json')) || []) {
    const folder = local(products, s.dir)
    if (folder) offer(s, folder, 'station')
  }
  return found
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values, positionals } = parseArgs({
    options: {
      library: { type: 'string' },
      repo: { type: 'string' },
      category: { type: 'string' },
      hash: { type: 'boolean' },
      help: { type: 'boolean' },
    },
    allowPositionals: true,
  })
  if (values.help)
    console.log(
      'ps-products [brand] [series] [SKU] [--category fan] [--repo ../PartScope-Models/models] [--library DIR] [--hash]',
    )
  else console.log(JSON.stringify(searchProducts(positionals, values), null, 2))
}
