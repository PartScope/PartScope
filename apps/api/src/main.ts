import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ModelStore, projectRoot, workshopRoot } from '@partscope/store'
import { createApp } from './app.ts'
const ports = Array.from(new Set((process.env.PS_PORTS || '5230').split(',').map(Number)))
if (!ports.every((n) => Number.isInteger(n) && n >= 1024 && n <= 65535)) throw Error('PS_PORTS 端口无效')
const webRoot = join(projectRoot, 'apps/web/dist')
const dev = process.env.PS_DEV === '1'
if (!dev && !existsSync(join(webRoot, 'index.html'))) throw Error('请先执行 npm run build')
const store = new ModelStore()
const db = workshopRoot()
const services: Awaited<ReturnType<typeof createApp>>[] = []
const workshop =
  process.env.PS_WORKSHOP === '0'
    ? null
    : await (async () => {
        // A blank workspace starts in the same manual skill mode as this project.
        // Existing workspaces keep their own policy, jobs and DB untouched.
        if (!existsSync(join(db, 'workshop.sqlite')) && !existsSync(join(db, '.partscope-skill-only'))) {
          mkdirSync(db, { recursive: true })
          writeFileSync(join(db, '.partscope-skill-only'), 'PartScope workspace\n', { flag: 'wx' })
        }
        const { openWorkshop } = await import('../../workshop/server.mjs')
        return openWorkshop({ dir: db, webRoot, portal: !dev, loadExamples: false, verbose: dev })
      })()
let closing = false
const close = async () => {
  if (closing) return
  closing = true
  await workshop?.stop()
  await Promise.all(services.map((s) => s.close()))
  workshop?.lib.close()
  store.close()
}
try {
  for (const port of ports) {
    const app = await createApp({
      store,
      workshop: workshop || undefined,
      webRoot,
      dev,
      log: process.env.PS_LOG === '1',
    })
    services.push(app)
    const url = await app.listen({ host: '127.0.0.1', port })
    console.log('PartScope', url, '·', store.catalog().products.length, '款 · 模型库', url + '/#packages')
  }
  workshop?.start()
} catch (e) {
  await close()
  throw e
}
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.once(signal, () => {
    void close()
  })
