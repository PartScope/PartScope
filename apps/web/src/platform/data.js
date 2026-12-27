import products from '#model-catalog'
import { labels } from '@partscope/contract/client'
import { atlas } from '@partscope/renderer/studio/rgb-atlas'
export const cats = labels
export default products
export const drafts = []
export const byId = (id) => products.find((p) => p.id === id)
const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/×/g, 'x')
    .replace(/[\s._/-]+/g, '')
const words = (p) =>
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
    .map(norm)
    .join(' ')

const entries = new WeakMap()
const clients = new Set()
const index = () => {
  for (const p of products) {
    entries.set(p, words(p) + ' ' + (p.optics?.dies.map((d) => norm(d.name + ' ' + d.id)).join(' ') || ''))
    if (p.lightDefinition) atlas[p.id] = p.lightDefinition
  }
}
index()
export const whenCatalogChanges = (fn) => {
  clients.add(fn)
  return () => clients.delete(fn)
}
export function replaceCatalog(next) {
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
export const match = (p, q) =>
  q
    .trim()
    .split(/\s+/)
    .every((k) => (entries.get(p) || '').includes(norm(k)))
