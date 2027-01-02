// SPDX-License-Identifier: AGPL-3.0-only
import type { WorkerScope } from './worker-types.ts'
declare const self: WorkerScope
declare const __CLOUD__: { generation: string; registry: string; entries: readonly string[] }
import { getObject, registryCache } from '../packages/renderer/src/remote.ts'
const { generation, registry, entries } = __CLOUD__
const scope = self.registration.scope
const namespace = 'partscope-' + scope + '/web-'
const shell = namespace + generation
const paths = new Set(entries.map((path) => new URL(path, scope).href))
const assets = new URL('./assets/', scope).href
const prefix = new URL('./objects/', registry).href
async function olderShells() {
  return (await caches.keys()).filter((key) => key.startsWith(namespace) && key !== shell)
}
self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(shell)
      await cache.addAll([...paths].map((url) => new Request(url, { cache: 'reload' })))
      await self.skipWaiting()
    })(),
  )
})
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      // Open tabs can defer an update and still request their previous hashed chunks.
      // Keep one prior shell, never its navigation responses or a different app's caches.
      for (const key of (await olderShells()).slice(0, -1)) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})
async function navigate(request: Request): Promise<Response> {
  // A normal reload must see a deployment even if the old worker still controls this tab.
  // Leave the precached document paired with its assets for offline / failed connections.
  try {
    const response = await fetch(request, { cache: 'no-store', signal: AbortSignal.timeout(4500) })
    if (response.status < 500) return response
    return (await caches.match(scope, { cacheName: shell })) ?? response
  } catch (error) {
    const fallback = await caches.match(scope, { cacheName: shell })
    if (fallback) return fallback
    throw error
  }
}
async function previousAsset(request: Request, key: string) {
  const previous = (await olderShells()).at(-1)
  return (previous && (await caches.match(key, { cacheName: previous }))) || fetch(request)
}
const imageTypes: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
}
function isCover(url: unknown): url is string {
  return (
    typeof url === 'string' &&
    url.startsWith(prefix) &&
    /^[a-f0-9]{64}\.(webp|png|jpe?g)$/.test(url.slice(prefix.length))
  )
}
self.addEventListener('fetch', (event) => {
  const { url, method } = event.request
  if (method !== 'GET') return
  if (isCover(url)) {
    event.respondWith(
      getObject(url, event.request.signal).then(
        (bytes) =>
          new Response(bytes, {
            headers: { 'Content-Type': imageTypes[url.split('.').pop() ?? ''] ?? 'application/octet-stream' },
          }),
      ),
    )
    return
  }
  const target = new URL(url)
  target.search = ''
  target.hash = ''
  const key = target.href === scope + 'index.html' ? scope : target.href
  if (key === scope && event.request.mode === 'navigate') {
    event.respondWith(navigate(event.request))
  } else if (paths.has(key))
    event.respondWith(
      caches.open(shell).then(async (cache) => (await cache.match(key)) || fetch(event.request)),
    )
  else if (key.startsWith(assets)) event.respondWith(previousAsset(event.request, key))
})
// Geometry is fetched on demand by the renderer. The user can explicitly
// request a resumable offline copy of the current catalog from the install UI.
let active: AbortController | null = null
let lastError = ''
let paused = false
async function missing() {
  const cache = await caches.open(registryCache)
  const response = await cache.match(registry)
  if (!response) throw Error('请联网打开一次图鉴，或检查浏览器存储权限。')
  const index: unknown = await response.json()
  if (
    !index ||
    typeof index !== 'object' ||
    !('sizes' in index) ||
    !index.sizes ||
    typeof index.sizes !== 'object' ||
    Array.isArray(index.sizes)
  )
    throw Error('Invalid cache index')
  const saved = new Set((await cache.keys()).map((key) => key.url))
  const all = Object.entries(index.sizes as Record<string, unknown>).map(([p, size]) => {
    if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0) throw Error('Invalid cache size')
    return [new URL(p, registry).href, size] as const
  })
  const todo = all.filter(([url]) => url.startsWith(prefix) && !saved.has(url))
  return { all, todo }
}
async function snapshot() {
  try {
    const { all, todo } = await missing()
    return {
      total: all.length,
      remaining: todo.length,
      bytes: todo.reduce((sum, [, size]) => sum + size, 0),
      running: !!active,
      paused,
      error: lastError,
    }
  } catch (e) {
    return {
      total: 0,
      remaining: 0,
      bytes: 0,
      running: false,
      error: e instanceof Error ? e.message : String(e),
    }
  }
}
async function download(controller: AbortController) {
  try {
    const { todo } = await missing()
    const cache = await caches.open(registryCache)
    let cursor = 0
    async function next() {
      while (cursor < todo.length) {
        controller.signal.throwIfAborted()
        const [url] = todo[cursor++]!
        await getObject(url, controller.signal)
        if (!(await cache.match(url))) throw Error('保存失败，请检查浏览器剩余存储空间。')
      }
    }
    await Promise.all([next(), next()])
  } catch (error) {
    if (!controller.signal.aborted) lastError = error instanceof Error ? error.message : String(error)
    controller.abort()
  } finally {
    if (active === controller) active = null
  }
}
self.addEventListener('message', (event) => {
  const op: unknown = event.data
  if (
    op &&
    typeof op === 'object' &&
    'type' in op &&
    op.type === 'opened' &&
    'covers' in op &&
    Array.isArray(op.covers)
  ) {
    const urls = [...new Set((op.covers as unknown[]).filter(isCover))].slice(0, 200)
    event.waitUntil(
      (async () => {
        for (const url of urls) await getObject(url).catch(() => {})
      })(),
    )
    return
  }
  const port = event.ports[0]
  if (!port || typeof op !== 'string' || !['offline-status', 'offline-stop', 'offline-all'].includes(op))
    return
  if (op === 'offline-stop' && active) {
    paused = true
    active.abort()
  }
  if (op === 'offline-all' && !active) {
    lastError = ''
    paused = false
    active = new AbortController()
    event.waitUntil(download(active))
  }
  event.waitUntil(snapshot().then((status) => port.postMessage(status)))
})
