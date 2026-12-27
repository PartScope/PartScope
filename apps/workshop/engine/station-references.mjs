// Read-only photos kept alongside a pre-existing workshop document.
// Never promote them to verified BOM inputs or expose filesystem paths.
import { safeId, need } from './util.mjs'

const keyFor = (id, rev) => 'station-references/' + safeId(id) + '/' + rev

export function keepReferences(lib, id, rev, items) {
  lib.compare(id, rev)
  lib.cache(keyFor(id, rev), { id, rev, items })
}

export function referencesFor(lib, id, rev) {
  const data = lib.cache(keyFor(id, rev))
  return data?.id === id && data.rev === rev ? data.items : []
}

export function stationComparison(store, url, fallback) {
  const id = safeId(url.searchParams.get('project'))
  const { lib } = store
  const rev = lib.head(id)?.rev
  if (!rev) return fallback(store, url)
  const photos = referencesFor(lib, id, rev)
  if (!photos.length) return fallback(store, url)
  const item = url.searchParams.get('item')
  if (item) {
    const entry = photos.find(p => p.hash === item)
    if (!entry) return fallback(store, url)
    need(['jpeg', 'png', 'webp'].includes(entry.format) && lib.present(item), '工位原图不可用', 404)
    return { body: lib.get(item), mime: 'image/' + entry.format }
  }
  const { body } = fallback(store, url)
  const local = photos.filter(p => lib.present(p.hash))
  return { body: { id, items: [...local, ...body.items] } }
}
