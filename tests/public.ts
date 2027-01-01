import type { IndexedProduct } from '../apps/web/src/platform/products.ts'
import { required } from './assertions.ts'
// Serve under a non-root path and disconnect Chrome from the network after
// opt-in cache population. CI can exercise each public model, not only the shell.
import { checkCPUViews } from './cpu-views.ts'
import { checkMedia } from './selected-media.ts'
import { publicServer } from '../tools/static-server.ts'
import { chromium } from 'playwright-core'
import { readFile, readdir, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { ModelStore, projectRoot } from '@partscope/store'
const dist = join(projectRoot, 'apps/web/dist-public')
const store = new ModelStore()
const expected = store.catalog('static')
const excluded = store
  .catalog()
  .products.filter((p) => {
    assert.ok(typeof p._bundle === 'object' && p._bundle && 'scope' in p._bundle)
    return p._bundle.scope === 'local'
  })
  .map((p) => p.id)
store.close()
const data: { products: IndexedProduct[] } = JSON.parse(
  await readFile(join(dist, 'models/catalog.json'), 'utf8'),
)
assert.deepEqual(data, JSON.parse(JSON.stringify(expected)))
assert(data.products.every((p) => p._bundle.scope === 'public'))
const published = await readdir(dist, { recursive: true })
assert(
  !published.some((f) =>
    f.split(/[\\/]/).some((k) => k === 'private' || k === 'local' || excluded.includes(k)),
  ),
)
for (const file of published.filter((f) => f.endsWith('.json'))) {
  const json = await readFile(join(dist, file), 'utf8')
  assert(
    !/file:\/\/|(?:127\.0\.0\.1|localhost):|\/api\/(?:crew|live)\/|\.\.\/|pkg:\/|\/private\/|[a-z]:\\\\Users\\\\/i.test(
      json,
    ),
    file,
  )
}
const dir = resolve(process.env.PS_QA || 'storage/checks/public')
await mkdir(dir, { recursive: true })
const prefix = '/hardware/'
const server = await publicServer(dist, prefix)
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
const address = server.address()
assert.ok(address && typeof address !== 'string')
const url = 'http://127.0.0.1:' + address.port + prefix
const br = await chromium.launch({
  channel: process.env.PS_CHROME || 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11'],
})
const ctx = await br.newContext({
  locale: 'zh-CN',
  viewport: { width: 1540, height: 975 },
  reducedMotion: 'reduce',
})
const p = await ctx.newPage()
const errors: string[] = []
p.on('pageerror', (e) => errors.push(e.message.slice(0, 160)))
p.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
})
p.on('requestfailed', (r) => {
  const failure = required(r.failure())
  if (!failure.errorText.includes('ABORTED')) errors.push(failure.errorText + ' ' + r.url())
})
p.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 130))
})
p.setDefaultTimeout(25000)
const ready = (id: string) =>
  p
    .locator('[data-stage=ready][data-product="' + id + '"] canvas')
    .first()
    .waitFor()
try {
  const start = data.products.find((p) => p.type === 7)?.id || required(data.products[0]).id
  await p.goto(url + '#' + start)
  await ready(start)
  assert.equal(await p.getByRole('button', { name: '模型包管理' }).count(), 0)
  await p.waitForFunction(() => !!navigator.serviceWorker.controller)
  await p.getByRole('button', { name: '微应用', exact: true }).first().click()
  await p.getByRole('button', { name: '下载完整图鉴' }).click()
  await p.getByText('整库已保存在此浏览器').waitFor({ timeout: 360000 })
  console.log('Cached public site, no private paths or dependencies')
  await p.screenshot({ path: join(dir, 'offline-ready.png') })
  await ctx.setOffline(true)
  await p.reload()
  await ready(start)
  const full = process.env.PS_ALL === '1'
  let count = 0
  for (const item of data.products) {
    if (
      !full &&
      !['edition-20', 'gpu', 'fan', 'formd-t1-reference', 'p5800x', 'cpu', 'unify-x'].includes(item.id)
    )
      continue
    await p.goto(url + '#' + item.id)
    await ready(item.id)
    count++
    if (count % 10 === 0) console.log('offline', count)
  }
  await checkMedia(p, url, data.products, dir)
  await checkCPUViews(p, url, data.products, dir)
  await p.goto(url + '#build/case/' + start)
  await p.locator('.fitApp').waitFor()
  await p.waitForTimeout(2200)
  await p.screenshot({ path: join(dir, 'offline-case.png') })
  assert.deepEqual(errors, [])
  console.log('offline reload and transitions', count, 'models, assembly desk, no runtime errors')
} catch (e) {
  await p.screenshot({ path: join(dir, 'error.png') })
  console.error(p.url(), errors.slice(0, 8))
  throw e
} finally {
  await br.close()
  server.close()
  server.closeAllConnections()
}
