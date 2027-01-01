import type { WorkerScope } from '../../../../tools/worker-types.ts'
declare const self: WorkerScope
// The studio is connected to live private data. Only static exports cache a catalog.
self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) =>
  event.waitUntil(
    (async () => {
      const prefix = 'partscope-' + self.registration.scope + '/'
      for (const key of await caches.keys()) if (key.startsWith(prefix)) await caches.delete(key)
      await self.clients.claim()
    })(),
  ),
)
