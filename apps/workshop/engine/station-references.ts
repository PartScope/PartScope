import { z } from 'zod'
import type { Orders } from './crew/store.ts'
// Read-only photos kept alongside a pre-existing workshop document.
// Never promote them to verified BOM inputs or expose filesystem paths.
import type { Library } from './library.ts'
import { safeId, need } from './util.ts'

const reference = z.object({
  hash: z.string(),
  format: z.string(),
  station: z.boolean().optional(),
  title: z.string().optional(),
  url: z.string().optional(),
  size: z.array(z.number()).optional(),
  finding: z.string().optional(),
  at: z.string().optional(),
  limit: z.string().optional(),
})
const saved = z.object({ id: z.string(), rev: z.number(), items: z.array(reference) })
type Photo = z.output<typeof reference>
type Comparison =
  | { body: Buffer; mime: string }
  | { body: { id: string; items: { hash: string }[] }; mime?: undefined }
  | { status: number; body?: undefined; mime?: undefined }
const keyFor = (id: string, rev: number) => 'station-references/' + safeId(id) + '/' + rev

export function keepReferences(lib: Library, id: string, rev: number, items: Photo[]) {
  lib.compare(id, rev)
  lib.cache(keyFor(id, rev), { id, rev, items })
}

export function referencesFor(lib: Library, id: string, rev: number) {
  const data = saved.safeParse(lib.cache(keyFor(id, rev))).data
  return data?.id === id && data.rev === rev ? data.items : []
}

export function stationComparison<T extends Comparison>(
  store: Orders,
  url: URL,
  fallback: (store: Orders, url: URL) => T,
) {
  const id = safeId(url.searchParams.get('project'))
  const { lib } = store
  const rev = lib.head(id)?.rev
  if (!rev) return fallback(store, url)
  const photos = referencesFor(lib, id, rev)
  if (!photos.length) return fallback(store, url)
  const item = url.searchParams.get('item')
  if (item) {
    const entry = photos.find((p) => p.hash === item)
    if (!entry) return fallback(store, url)
    need(['jpeg', 'png', 'webp'].includes(entry.format) && lib.present(item), '工位原图不可用', 404)
    return { body: lib.get(item), mime: 'image/' + entry.format }
  }
  const result = fallback(store, url)
  const { body } = result
  if (!body || Buffer.isBuffer(body)) return result
  const local = photos.filter((p) => lib.present(p.hash))
  return { body: { id, items: [...local, ...body.items] } }
}
