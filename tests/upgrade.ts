import type { IndexedProduct } from '../apps/web/src/platform/products.ts'
declare global {
  interface Window {
    __sessionAlive?: boolean
  }
}
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { projectRoot } from '@partscope/store'
const url = process.env.PS_URL || 'http://127.0.0.1:5230/'
const browser = await chromium.launch({
  channel: process.env.PS_CHROME || 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11'],
})
const page = await browser.newPage({
  locale: 'zh-CN',
  viewport: { width: 1536, height: 927 },
  reducedMotion: 'reduce',
})
const errors: string[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.url())
})
try {
  const { products }: { products: IndexedProduct[] } = await (await fetch(url + 'models/catalog.json')).json()
  const fan = products.find((item) => item.type === 5)
  assert.ok(fan, 'Requires a fan model')
  await page.goto(url + '#unify-x')
  await page.locator('[data-stage=ready] canvas').first().waitFor()
  const version = await page.locator('script[type=module][src]').first().getAttribute('src')
  await page.evaluate(() => (window.__sessionAlive = true))
  const result = spawnSync(process.execPath, [resolve(projectRoot, 'tools/build-studio.ts')], {
    cwd: projectRoot,
    encoding: 'utf8',
    windowsHide: true,
  })
  assert.equal(result.status, 0, result.stderr?.slice(-700))
  const html = await (await fetch(url)).text()
  console.log('Initial bundle', version, 'new entry', html.match(/src="([^"]+\.js)"/)?.[1])
  for (const label of ['固态硬盘', '散热风扇', '固态硬盘']) {
    await page.getByRole('button', { name: label, exact: true }).click()
    const match = label === '固态硬盘' ? 's990-2tb-bare' : fan.id
    await page
      .locator('[data-stage=ready][data-product="' + match + '"] canvas')
      .first()
      .waitFor({ timeout: 13000 })
    console.log('From previous tab', label, match)
  }
  assert.equal(await page.evaluate(() => window.__sessionAlive), true)
  assert.deepEqual(errors, [])

  // A user returning from an even older deployment may have a cached document
  // referencing a chunk that is already gone. Simulate that one failed request.
  const stale = await browser.newPage({ locale: 'zh-CN', serviceWorkers: 'block', reducedMotion: 'reduce' })
  let missed = 0
  let documents = 0
  stale.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === stale.mainFrame()) documents++
  })
  await stale.route(
    '**/assets/assembly-catalog-*.js',
    async (route) => {
      missed++
      await route.fulfill({ status: 404, contentType: 'text/plain', body: 'retired chunk' })
    },
    { times: 1 },
  )
  await stale.goto(url + '#s990-2tb-bare', { waitUntil: 'commit' })
  await stale
    .locator('[data-stage=ready][data-product="s990-2tb-bare"] canvas')
    .first()
    .waitFor({ timeout: 15000 })
  assert.equal(missed, 1)
  assert.equal(documents, 2)
  assert.equal(new URL(stale.url()).hash, '#s990-2tb-bare')
  console.log('One simulated 404, one recovery, same SSD loaded')
} finally {
  await browser.close()
}
