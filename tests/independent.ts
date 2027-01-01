import type { Browser } from 'playwright-core'
import { sample } from './fixture.ts'
import { createApp } from '../apps/api/src/app.ts'
import { ModelStore } from '@partscope/store'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// No existing product code, private worker, or source catalog is needed.
const root = await mkdtemp(join(tmpdir(), 'ps-empty-'))
const store = new ModelStore(join(root, 'library'))
const app = await createApp({ store })
let browser: Browser | undefined
try {
  const base = await app.listen({ host: '127.0.0.1', port: 0 })
  browser = await chromium.launch({
    channel: process.env.PS_CHROME || 'chrome',
    args:
      process.platform === 'win32' ? ['--enable-gpu', '--use-angle=d3d11'] : ['--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({ locale: 'zh-CN' })
  const errors: (string | (string | number)[])[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()])
  })
  await page.goto(base + '/')
  await page.getByText('安装模型包', { exact: true }).first().waitFor()
  const toggle = page.locator('button.psLang:visible').first()
  await toggle.click()
  await page.getByRole('heading', { name: 'Model packages', exact: true }).waitFor()
  await page.getByText('Install model pack', { exact: true }).first().waitFor()
  await page.reload()
  await page.locator('html[lang="en"]').waitFor()
  await page.getByRole('heading', { name: 'Model packages', exact: true }).waitFor()
  await toggle.click()
  await page.locator('html[lang="zh-CN"]').waitFor()
  const model = await sample(root, { id: 'independent-fixture' })
  await store.install(model)
  await page
    .locator('[data-product="independent-fixture"][data-stage="ready"] canvas')
    .first()
    .waitFor({ timeout: 18000 })
  assert.ok(
    await page
      .locator('body')
      .innerText()
      .then((v) => v.includes('Fixture 1.0.0')),
  )
  const canvas = page.locator('[data-product="independent-fixture"][data-stage="ready"] canvas').first()
  const identity = await canvas.elementHandle()
  const url = page.url()
  await toggle.click()
  await page.locator('html[lang="en"]').waitFor()
  await page.getByText('Hardware atlas', { exact: true }).first().waitFor()
  assert.equal(page.url(), url)
  assert.equal(await canvas.evaluate((element, initial) => element === initial, identity), true)
  await toggle.click()
  await page.getByText('硬件图鉴', { exact: true }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log('Empty library → new generic GLB → WebGL with no source catalog')
} finally {
  await browser?.close()
  await app.close()
  store.close()
  await rm(root, { recursive: true, force: true })
}
