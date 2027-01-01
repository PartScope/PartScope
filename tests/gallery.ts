import type { IndexedProduct } from '../apps/web/src/platform/products.ts'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
const target = process.env.PS_QA || 'storage/checks/gallery'
mkdirSync(target, { recursive: true })
const { products }: { products: IndexedProduct[] } = await (await fetch(base + 'models/catalog.json')).json()
const br = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const page = await br.newPage({
  locale: 'zh-CN',
  viewport: { width: 1430, height: 880 },
  reducedMotion: 'reduce',
})
const results: [string, number, number, number, string | undefined][] = [],
  errors: [string, number | string, string][] = []
let id = ''
page.on('response', (res) => {
  if (res.status() >= 400) errors.push([id, res.status(), res.url()])
})
page.on('pageerror', (error) => errors.push([id, 'exception', error.message.slice(0, 200)]))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push([id, 'console', m.text().slice(0, 200)])
})
try {
  for (const p of products) {
    if (process.env.PS_IDS && !process.env.PS_IDS.split(',').includes(p.id)) continue
    id = p.id
    await page.goto(base + '#' + id)
    const stage = page.locator('[data-product="' + id + '"][data-stage="ready"] canvas').first()
    const start = Date.now()
    try {
      await stage.waitFor({ timeout: 13000 })
      await page.waitForTimeout(175)
      const info = await stage.evaluate((c) => {
        if (!(c instanceof HTMLCanvasElement)) throw new Error('Missing stage canvas')
        return [c.width, c.height, c.closest<HTMLElement>('[data-version]')?.dataset.version] as const
      })
      assert.ok(info[0] > 100 && info[1] > 100 && info[2] === p._bundle.version)
      results.push([id, Date.now() - start, ...info])
      console.log(id, Date.now() - start)
      if (process.env.PS_SHOTS === '1') await page.screenshot({ path: target + '/' + id + '.png' })
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      console.log('FAILED', id, e.message.slice(0, 85))
      errors.push([id, 'load', e.message.slice(0, 220)])
      await page.screenshot({ path: target + '/error-' + id + '.png' })
      await page.reload()
      if (errors.length > 16) break
    }
  }
} finally {
  await br.close()
  writeFileSync(target + '/results.json', JSON.stringify({ results, errors }, null, 2))
}
console.log(results.length + ' viewed', errors.length + ' errors')
assert.ok(results.length)
assert.deepEqual(errors, [])
