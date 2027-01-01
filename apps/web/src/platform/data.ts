import { english, modelTextVersion } from '@partscope/i18n'
import initial from '#model-catalog'
import { indexable, type IndexedProduct } from './products.ts'
import { labels } from '@partscope/contract/client'
import { atlas } from '@partscope/renderer/studio/rgb-atlas'
const products = indexable(initial)
export const cats = labels
export default products
export const drafts: { id: string }[] = []
export const byId = (id?: string) => products.find((p) => p.id === id)
const norm = (s: unknown) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/[\s._/-]+/g, '')
const words = (p: IndexedProduct) =>
  [
    p.name,
    p.cn,
    p.brand,
    cats[p.type],
    p.id,
    ...p.tags,
    ...(p.keywords || []),
    ...p.specs.flat(3).filter((v) => typeof v === 'string'),
    ...p.parts.flat(),
  ]
    .map((value) => {
      const label = String(value ?? '')
      const alias = english(label)
      return alias === label ? norm(label) : norm(label) + ' ' + norm(alias)
    })
    .join(' ')

const entries = new WeakMap<IndexedProduct, { version: number; text: string }>()
const clients = new Set<() => void>()
const index = () => {
  for (const p of products) {
    entries.delete(p)
    if (p.lightDefinition) atlas[p.id] = p.lightDefinition
  }
}
index()
export const whenCatalogChanges = (fn: () => void) => {
  clients.add(fn)
  return () => {
    clients.delete(fn)
  }
}
export function replaceCatalog(rows: unknown) {
  const next = indexable(rows)
  const cache = new Map(products.map((p) => [p.id, p]))
  for (const p of products) if (p.lightDefinition) delete atlas[p.id]
  products.splice(
    0,
    products.length,
    ...next.map((v) => {
      const old = cache.get(v.id)
      return old &&
        old._bundle.version === v._bundle.version &&
        old._bundle.source === v._bundle.source &&
        old.modelUrl === v.modelUrl &&
        old.viewerUrl === v.viewerUrl &&
        old.installOrder === v.installOrder
        ? old
        : v
    }),
  )
  index()
  for (const update of clients) update()
}
// Build the bilingual index lazily. Updating translations must not reset a scene.
export function match(p: IndexedProduct, q: string) {
  const query = q.trim()
  if (!query) return true
  const version = modelTextVersion()
  let entry = entries.get(p)
  if (entry?.version !== version) {
    const optics = p.optics?.dies?.map((d) => norm(d.name + ' ' + d.id)).join(' ') || ''
    entry = { version, text: words(p) + ' ' + optics }
    entries.set(p, entry)
  }
  return query.split(/\s+/).every((k) => entry.text.includes(norm(k)))
}
