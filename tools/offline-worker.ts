import type { WorkerScope } from './worker-types.ts'
declare const self: WorkerScope
declare const generation: string, entries: Readonly<Record<string, number>>
const root = self.registration.scope
const prefix = 'partscope-' + root + '/'
const key = prefix + generation
const url = (path: string) => new URL(path, root).href
const files = Object.keys(entries)
const shell = files.filter(
  (f) => !f.startsWith('models/') || f === 'models/catalog.json' || f.endsWith('/cover.webp'),
)
const paths = new Map(files.map((p) => [url(p), p]))
async function pool<T>(items: readonly T[], load: (item: T) => Promise<void>) {
  let i = 0
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (i < items.length) await load(items[i++]!)
    }),
  )
}
async function save(cache: Cache, path: string) {
  const name = url(path)
  if (await cache.match(name, { ignoreVary: true })) return
  const response = await fetch(name, { cache: 'no-cache' })
  if (!response.ok || response.redirected) throw Error(path)
  await cache.put(name, response)
}
self.addEventListener('install', (event) =>
  event.waitUntil(
    (async () => {
      const cache = await caches.open(key)
      try {
        await pool(shell, (p) => save(cache, p))
      } catch (e) {
        await caches.delete(key)
        throw e
      }
      // A new catalog and its shell activate together after old pages close.
    })(),
  ),
)
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      const current = await caches.open(key)
      for (const old of await caches.keys()) {
        if (old === key || !old.startsWith(prefix)) continue
        const previous = await caches.open(old)
        // Reuse immutable resources only when their model and version are identical.
        const keys = await previous.keys()
        await pool(keys, async (request) => {
          const path = paths.get(request.url)
          if (!path || !/^models\/[^/]+\/\d+\.\d+\.\d+\//.test(path) || shell.includes(path)) return
          const cached = await previous.match(request, { ignoreVary: true })
          if (cached) await current.put(url(path), cached).catch(() => {})
        })
        await caches.delete(old)
      }
      await self.clients.claim()
    })(),
  ),
)
self.addEventListener('fetch', (event) => {
  if (
    event.request.method !== 'GET' ||
    !event.request.url.startsWith(root) ||
    event.request.headers.has('range')
  )
    return
  const target = new URL(event.request.url)
  target.search = ''
  target.hash = ''
  if (target.href === root) target.pathname = new URL('index.html', root).pathname
  if (!paths.has(target.href)) return
  const cached = caches.open(key).then((cache) => cache.match(target.href, { ignoreVary: true }))
  const ready = cached.then(async (value) => {
    if (value) return { value }
    const response = await fetch(event.request)
    if (!response.ok || response.redirected) return { value: response }
    return { value: response, copy: response.clone() }
  })
  event.respondWith(ready.then((v) => v.value))
  event.waitUntil(
    ready
      .then(async (v) => {
        if (v.copy) await (await caches.open(key)).put(target.href, v.copy)
      })
      .catch(() => {}),
  )
})
let active: { cancelled: boolean } | null = null
let paused = false
let lastError = ''
async function status(cache: Cache) {
  const saved = new Set((await cache.keys()).map((k) => k.url))
  const missing = files.filter((path) => !saved.has(url(path)))
  return {
    total: files.length,
    remaining: missing.length,
    bytes: missing.reduce((n, p) => n + entries[p]!, 0),
    running: !!active,
    paused,
    error: lastError,
  }
}
async function cacheAll() {
  const cache = await caches.open(key)
  await pool(files, async (path) => {
    if (!active?.cancelled) await save(cache, path)
  })
}
self.addEventListener('message', (event) => {
  const port = event.ports[0]
  if (!port || !['offline-status', 'offline-all', 'offline-stop'].includes(event.data)) return
  if (event.data === 'offline-stop' && active) {
    paused = true
    active.cancelled = true
  }
  if (event.data === 'offline-all' && !active) {
    paused = false
    lastError = ''
    active = { cancelled: false }
    event.waitUntil(
      cacheAll()
        .catch(() => {
          lastError = '离线保存未完成，请检查连接和浏览器可用空间。已保存文件可以继续使用。'
        })
        .finally(() => {
          active = null
        }),
    )
  }
  event.waitUntil(
    caches
      .open(key)
      .then(status)
      .then((value) => port.postMessage(value)),
  )
})
