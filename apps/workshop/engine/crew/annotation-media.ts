import type { ServerResponse } from 'node:http'
interface Thumbnail {
  bytes: Buffer
  etag: string
}
interface RasterCache {
  lru: Map<string, Thumbnail>
  jobs: Map<string, Promise<Thumbnail>>
  size: number
}
import type { Source, Project } from '../project-types.ts'
import type { Library } from '../library.ts'
import { statSync } from 'node:fs'
import sharp from 'sharp'
import { need, sha } from '../util.ts'
import { usablePhoto } from './annotation-views.ts'

// Work is queued before opening a file. Bound decoded memory, in-flight
// requests and resident thumbnails independently. Never touch the DB cache.
let busy = 0
const queue: Array<() => void> = []
const libraries = new WeakMap<Library, RasterCache>()
export async function smallRaster<T>(fn: () => Promise<T>) {
  if (busy >= 2) {
    need(queue.length < 96, '缩略图队列繁忙，请稍后重试', 503, 'BUSY')
    await new Promise<void>((resolve) => queue.push(resolve))
  } else busy++
  try {
    return await fn()
  } finally {
    if (queue.length) queue.shift()!()
    else busy--
  }
}
export function fingerprint(lib: Library, digest: string) {
  const f = statSync(lib.path(digest), { bigint: true, throwIfNoEntry: false })
  need(f && f.isFile(), '归档原片缺失', 409, 'MISSING')
  return [digest, f.dev, f.ino, f.size, f.mtimeNs, f.ctimeNs].join('|')
}
const tag = (lib: Library, s: Source & { display: string }) =>
  fingerprint(lib, s.hash) + '|' + fingerprint(lib, s.display)
async function miniature(lib: Library, s: Source & { display: string }, key: string, cache: RasterCache) {
  const bytes = await smallRaster(async () => {
    const picture = sharp(lib.get(s.display), { limitInputPixels: 150000000, pages: 1, sequentialRead: true })
    try {
      return await picture
        .resize({ width: 288, height: 192, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78, effort: 2 })
        .toBuffer()
    } finally {
      picture.destroy()
    }
  })
  need(key === tag(lib, s), '原片变更，请重新载入', 409, 'STALE')
  const value = { bytes, etag: '"' + sha(bytes) + '"' }
  cache.lru.set(key, value)
  cache.size += bytes.length
  while (cache.size > 4 * 1024 * 1024 || cache.lru.size > 128) {
    const first = cache.lru.keys().next().value!
    cache.size -= cache.lru.get(first)!.bytes.length
    cache.lru.delete(first)
  }
  return value
}
export async function thumbnail(
  lib: Library,
  doc: Project,
  rev: number,
  s: Source,
  url: URL,
  res: ServerResponse,
) {
  const q = url.searchParams
  need(q.get('thumb') === '1' && q.get('hash') === s.display, '缩略图缺少当前照片指纹', 409, 'STALE')
  need(usablePhoto(lib, doc, s, true), '没有可用的实拍图', 404, 'MISSING')
  if (q.has('original')) need(q.get('original') === s.hash, '原件已更新', 409, 'STALE')
  const key = tag(lib, s)
  if (!libraries.has(lib)) libraries.set(lib, { lru: new Map(), jobs: new Map(), size: 0 })
  const cache = libraries.get(lib)!
  let image = cache.lru.get(key)
  if (image) {
    cache.lru.delete(key)
    cache.lru.set(key, image)
  } else {
    let job = cache.jobs.get(key)
    if (!job) {
      job = miniature(lib, s, key, cache).finally(() => cache.jobs.delete(key))
      cache.jobs.set(key, job)
    }
    image = await job
  }
  if (res.destroyed) return
  lib.compare(doc.id, rev)
  res.setHeader('Cache-Control', 'private, no-cache')
  res.setHeader('ETag', image.etag)
  if (res.req.headers['if-none-match'] === image.etag) {
    res.writeHead(304)
    res.end()
    return
  }
  res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': image.bytes.length })
  res.end(res.req.method === 'HEAD' ? undefined : image.bytes)
}
