import type { IndexedProduct } from '../apps/web/src/platform/products.ts'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { checkCPUViews } from './cpu-views.ts'

const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
const dir = process.env.PS_QA || 'storage/checks/processors'
await mkdir(dir, { recursive: true })
const { products }: { products: IndexedProduct[] } = await (await fetch(base + 'models/catalog.json')).json()
const br = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const page = await br.newPage({
  locale: 'zh-CN',
  viewport: { width: 1710, height: 1050 },
  reducedMotion: 'reduce',
})
page.setDefaultTimeout(10000)
const errors: (string | (string | number)[])[] = []
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 240))
})
page.on('response', (r) => {
  if (r.status() >= 400) errors.push([r.url(), r.status()])
})
try {
  const rows = await checkCPUViews(page, base, products, dir, {
    required: true,
    inspectRegions: process.env.PS_ALL === '1',
    shots: process.env.PS_SHOTS === '1',
  })
  assert.equal(rows.length, 3)
  // Verify that a non-mouse die picker is reachable on a narrow phone as well.
  await page.setViewportSize({ width: 390, height: 844 })
  for (const { id, lenses } of rows) {
    await page.goto(base + '#' + id)
    const stage = page.locator('.stage[data-product="' + id + '"][data-stage=ready]')
    await stage.getByRole('button', { name: '内部结构' }).click({ timeout: 20000 })
    const selector = stage.locator('.chipPicker select')
    await selector.selectOption({ index: lenses })
    await stage.getByRole('button', { name: '芯粒总览' }).click()
    await stage.getByRole('button', { name: '爆炸视图' }).click()
    const a = await stage.locator('.spreadLayers').boundingBox(),
      b = await stage.boundingBox()
    assert.ok(a != null)
    assert.ok(b != null)
    assert.ok(a.x >= b.x && a.x + a.width <= b.x + b.width && a.y + a.height <= b.y + b.height + 1)
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  }
  assert.deepEqual(errors, [])
  await writeFile(join(dir, 'cpu.json'), JSON.stringify({ rows, errors }, null, 2) + '\n')
  console.log('CPU gallery and mobile OK')
} catch (e) {
  console.error(page.url(), errors.slice(0, 6))
  await page.screenshot({ path: join(dir, 'cpu-error.png') })
  throw e
} finally {
  await br.close()
}
