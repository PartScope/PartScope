// SPDX-License-Identifier: AGPL-3.0-only
/* global __CLOUD__ */
import { getObject, registryCache } from '../packages/renderer/src/remote.js'
const { generation, registry, entries } = __CLOUD__
const scope = self.registration.scope
const namespace = 'partscope-' + scope + '/web-'
const shell = namespace + generation
const paths = new Set(entries.map((path) => new URL(path, scope).href))
const prefix = new URL('./objects/', registry).href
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
      for (const key of await caches.keys())
        if (key.startsWith(namespace) && key !== shell) await caches.delete(key)
      await self.clients.claim()
    })(),
  )
})
const imageTypes = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }
function isCover(url) {
  return url.startsWith(prefix) && /^[a-f0-9]{64}\.(webp|png|jpe?g)$/.test(url.slice(prefix.length))
}
self.addEventListener('fetch', (event) => {
  const { url, method } = event.request
  if (method !== 'GET') return
  if (isCover(url)) {
    event.respondWith(
      getObject(url, event.request.signal).then(
        (bytes) => new Response(bytes, { headers: { 'Content-Type': imageTypes[url.split('.').pop()] } }),
      ),
    )
    return
  }
  const target = new URL(url)
  target.search = ''
  target.hash = ''
  const key = target.href === scope + 'index.html' ? scope : target.href
  if (paths.has(key))
    event.respondWith(
      caches.open(shell).then(async (cache) => (await cache.match(key)) || fetch(event.request)),
    )
})
// Geometry is fetched on demand by the renderer. The user can explicitly
// request a resumable offline copy of the current catalog from the install UI.
let active = null
let lastError = ''
let paused = false
async function missing() {
  const cache = await caches.open(registryCache)
  const response = await cache.match(registry)
  if (!response) throw Error('请联网打开一次图鉴，或检查浏览器存储权限。')
  const index = await response.json()
  const saved = new Set((await cache.keys()).map((key) => key.url))
  const all = Object.entries(index.sizes).map(([p, size]) => [new URL(p, registry).href, size])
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
    return { total: 0, remaining: 0, bytes: 0, running: false, error: e.message }
  }
}
async function download(controller) {
  try {
    const { todo } = await missing()
    const cache = await caches.open(registryCache)
    let cursor = 0
    async function next() {
      while (cursor < todo.length) {
        controller.signal.throwIfAborted()
        const [url] = todo[cursor++]
        await getObject(url, controller.signal)
        if (!(await cache.match(url))) throw Error('保存失败，请检查浏览器剩余存储空间。')
      }
    }
    await Promise.all([next(), next()])
  } catch (error) {
    if (!controller.signal.aborted) lastError = error.message
    controller.abort()
  } finally {
    if (active === controller) active = null
  }
}
self.addEventListener('message', (event) => {
  const op = event.data
  if (op?.type === 'opened') {
    const urls = [...new Set(op.covers.filter(isCover))].slice(0, 200)
    event.waitUntil(
      (async () => {
        for (const url of urls) await getObject(url).catch(() => {})
      })(),
    )
    return
  }
  if (!event.ports[0] || !['offline-status', 'offline-stop', 'offline-all'].includes(op)) return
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
  event.waitUntil(snapshot().then((status) => event.ports[0].postMessage(status)))
})
