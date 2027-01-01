import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import sharp from 'sharp'
import { sha, root, hash } from './util.ts'

// Only immutable public resources belonging to this model are available offline.
// This function is serialized as ordinary JS. It must not close over Node values.
interface InstallEvent {
  waitUntil(promise: Promise<unknown>): void
}
interface WorkerScope {
  registration: { scope: string }
  clients: { claim: () => Promise<void> }
  skipWaiting(): Promise<void>
  addEventListener(type: 'install' | 'activate', listener: (event: InstallEvent) => void): void
  addEventListener(
    type: 'fetch',
    listener: (event: { request: Request; respondWith: (response: Promise<Response>) => void }) => void,
  ): void
  addEventListener(type: 'message', listener: (event: MessageEvent<unknown> & InstallEvent) => void): void
}
function worker(list: Record<string, string>, revision: string, self: WorkerScope) {
  const base = self.registration.scope
  const prefix = 'partscope/show/v1/' + encodeURIComponent(base) + '/'
  const name = prefix + revision
  const paths = new Map(Object.entries(list).map(([file, v]) => [new URL(file, base).href, v]))
  const index = new URL('index.html', base).href
  async function cachedInstall() {
    const c = await caches.open(name)
    try {
      for (const [url, sum] of paths) {
        const r = await fetch(url, { cache: 'no-store', redirect: 'error', credentials: 'omit' })
        if (!r.ok) throw Error('Missing ' + url)
        const buf = await r.clone().arrayBuffer()
        const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', buf)), (v) =>
          v.toString(16).padStart(2, '0'),
        ).join('')
        if (actual !== sum) throw Error('Modified ' + url)
        await c.put(url, r)
      }
      await self.skipWaiting()
    } catch (e) {
      await caches.delete(name)
      throw e
    }
  }
  self.addEventListener('install', (e) => e.waitUntil(cachedInstall()))
  self.addEventListener('activate', (e) =>
    e.waitUntil(
      (async () => {
        const keys = await caches.keys()
        await Promise.all(
          keys.filter((key) => key.startsWith(prefix) && key !== name).map((key) => caches.delete(key)),
        )
        await self.clients.claim()
      })(),
    ),
  )
  self.addEventListener('fetch', (e) => {
    if (e.request.method !== 'GET') return
    const address = new URL(e.request.url)
    // Navigation requests may include a deep-link fragment (e.g. #unify-x/1).
    // Keep the URL in the browser but serve the same sealed HTML document.
    address.hash = ''
    if (e.request.mode === 'navigate') address.search = ''
    const href = address.href === base ? index : address.href
    if (!paths.has(href)) return
    e.respondWith(caches.open(name).then(async (c) => (await c.match(href)) || fetch(e.request)))
  })
  self.addEventListener('message', (e) => {
    const port = e.ports[0]
    if (e.data === 'status' && port)
      e.waitUntil(
        (async () => {
          const c = await caches.open(name),
            keys = await c.keys()
          port.postMessage({ ready: keys.length === paths.size, revision })
        })(),
      )
  })
}
export async function addOffline(
  files: Record<string, Buffer>,
  info: { name: string; sandbox: boolean; sku: string },
) {
  const svg = readFileSync(join(root, 'web/mark.svg'))
  const icons: { src: string; sizes: string; type: string; purpose: string }[] = []
  for (const width of [192, 512]) {
    const src = 'icon-' + width + '.png'
    files[src] = await sharp(svg).resize(width, width).png().toBuffer()
    icons.push({ src, sizes: width + 'x' + width, type: 'image/png', purpose: 'any' })
  }
  const manifest = {
    name: 'PartScope · ' + info.name,
    short_name: info.sandbox ? 'PS 校验演练' : info.sku.slice(0, 15),
    lang: 'zh-CN',
    id: './',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: '#122632',
    theme_color: '#106a72',
    icons,
  }
  files['app.webmanifest'] = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')
  files['THIRD_PARTY.txt'] = readFileSync(join(root, 'licenses/Viewer.txt'))
  const items = Object.fromEntries(Object.entries(files).map(([key, data]) => [key, sha(data)]))
  files['sw.js'] = Buffer.from(
    '(' + worker.toString() + ')(' + JSON.stringify(items) + ',' + JSON.stringify(hash(items)) + ',self)\n',
  )
}
