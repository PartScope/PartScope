// SPDX-License-Identifier: AGPL-3.0-only
import { required } from './assertions.ts'
import type { Browser } from 'playwright-core'
// Run after build:cloud. PS_ALL=1 explicitly downloads the entire public
// catalog into a disposable browser profile and checks it while disconnected.
import { strict as assert } from 'node:assert'
import { readFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { registryCache } from '@partscope/renderer/remote'
import { publicServer } from '../tools/static-server.ts'
import { checkCloudUpdate } from './cloud-update.ts'
import marks from '../apps/web/src/branding/brands.json' with { type: 'json' }
import { productBrands } from '../apps/web/src/branding/brand-key.ts'
const root = resolve('apps/web/dist-public')
const { registry, revision }: { registry: string; revision?: string } = JSON.parse(
  await readFile(join(root, 'remote.json'), 'utf8'),
)
const result = await fetch(registry, { redirect: 'error' })
assert.equal(result.status, 200)
type Entry = Parameters<typeof productBrands>[0] & {
  id: string
  version: string
  adapter: string
  category: string
  resources: string[]
}
const { entries, locales }: { entries: Entry[]; locales?: { en?: string } } = await result.json()
const start =
  entries.find((e) => e.id === 'g360-atmos-ii-pro-gold') ||
  entries.find((e) => e.adapter === 'workbench') ||
  entries[0]
assert.ok(start)
const full = process.env.PS_ALL === '1'
const dir = resolve(process.env.PS_QA || 'storage/checks/cloud')
await mkdir(dir, { recursive: true })
const prefix = '/atlas/'
const server = await publicServer(root, prefix)
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
const address = server.address()
assert.ok(address && typeof address !== 'string')
const origin = 'http://127.0.0.1:' + address.port
const base = origin + prefix
let browser: Browser | undefined
try {
  browser = await chromium.launch({
    channel: process.env.PS_CHROME || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  await checkCloudUpdate(browser, root)
  const context = await browser.newContext({
    locale: 'zh-CN',
    viewport: { width: 1420, height: 920 },
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  page.setDefaultTimeout(60000)
  const requests: string[] = [],
    errors: (string | [string | number, string])[] = []
  let offline = false
  page.on('request', (req) => {
    if (req.url().startsWith('http')) requests.push(req.url())
  })
  page.on('pageerror', (err) => errors.push(err.message.slice(0, 200)))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  page.on('requestfailed', (r) => {
    const failure = required(r.failure())
    if (!failure.errorText.includes('ABORTED') && !(offline && r.url() === registry))
      errors.push([failure.errorText, r.url()])
  })
  async function waitForModel(item: Entry) {
    // Software WebGL can queue a long frame while the previous context
    // is torn down on reload. Poll the DOM independently of that frame.
    await page.waitForFunction(
      (id) => {
        const canvas = document.querySelector(
          '[data-stage=ready][data-product="' + CSS.escape(id) + '"] canvas',
        )
        if (!canvas || getComputedStyle(canvas).visibility !== 'visible') return false
        const box = canvas.getBoundingClientRect()
        return box.width > 0 && box.height > 0
      },
      item.id,
      { polling: 200, timeout: process.env.CI ? 180000 : 60000 },
    )
    assert.equal(await page.locator('.app').getAttribute('data-version'), item.version)
  }
  async function open(item: Entry) {
    await page.goto(base + '#' + item.id, { waitUntil: 'domcontentloaded' })
    await waitForModel(item)
    // The service worker must include partner marks even for models the user
    // has never opened online. Unregistered manufacturers can still use text.
    if (offline) {
      for (const { key } of productBrands(item, marks)) {
        if (!Object.hasOwn(marks, key)) continue
        const logo = page.locator('.brandRow img[data-vendor="' + key + '"]')
        assert.equal(await logo.count(), 1, item.id + ' / ' + key)
        assert.ok(
          await logo.evaluate(async (img) => {
            if (!(img instanceof HTMLImageElement)) throw new Error('Expected an image element')
            await img.decode()
            return img.naturalWidth
          }),
          item.id + ' / ' + key,
        )
      }
    }
  }
  try {
    await open(start)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    const meshes = requests.filter((p) => p.endsWith('.psbr'))
    const allowed = start.resources.map((r) => new URL(r, registry).href)
    assert.ok(meshes.every((p) => allowed.includes(p)))
    if (start.adapter !== 'recipe') assert.ok(meshes.length > 0)
    assert.equal(await page.getByRole('button', { name: '模型包管理' }).count(), 0)
    await page.getByRole('button', { name: '开源与共创', exact: true }).click()
    const anchor = page.getByRole('link', { name: /获取本版本源码/ })
    const link = required(await anchor.getAttribute('href'))
    assert.ok(link.startsWith('https://'))
    const models = page.getByRole('link', { name: /硬件模型库/ })
    assert.equal(await models.getAttribute('href'), 'https://partscope-models.madtom.us/?lang=zh-CN')
    for (const template of ['request', 'model-fix']) {
      assert.equal(await page.locator('.psCommunity a[href$="template=' + template + '.yml"]').count(), 1)
    }
    assert.equal(await page.locator('.psCommunity a[href*="template=video."]').count(), 0)
    if (revision && !process.env.VITE_PARTSCOPE_SOURCE) assert.ok(link.endsWith('/' + revision))
    await page.keyboard.press('Escape')
    console.log('On-demand geometry', meshes.length, start.id)
    const textAsset = locales?.en && new URL(locales.en, registry).href
    if (textAsset)
      assert.ok(!requests.includes(textAsset), 'Chinese views do not need the English dictionary')
    const englishLoaded = textAsset ? page.waitForResponse((r) => r.url() === textAsset) : undefined
    const toggle = page.locator('button.psLang:visible').first()
    const original = page.url()
    const model = page.locator('[data-stage=ready][data-product="' + start.id + '"] canvas').first()
    const canvas = await model.elementHandle()
    await toggle.click()
    if (englishLoaded) assert.ok((await englishLoaded).ok())
    await page.locator('html[lang="en"]').waitFor()
    await page.getByRole('button', { name: 'Open source & community', exact: true }).click()
    const library = page.getByRole('link', { name: /Hardware models/ })
    assert.equal(await library.getAttribute('href'), 'https://partscope-models.madtom.us/?lang=en')
    await page.getByRole('link', { name: /Report a model issue/ }).waitFor()
    await page.keyboard.press('Escape')
    assert.equal(original, page.url())
    assert.equal(await model.evaluate((element, first) => first === element, canvas), true)
    assert.equal(requests.filter((p) => p.endsWith('.psbr')).length, meshes.length)
    await toggle.click()
    await page.locator('html[lang="zh-CN"]').waitFor()
    console.log('Language switch retained the product, canvas and meshes')
    if (full) {
      await page.getByRole('button', { name: '微应用', exact: true }).first().click()
      const button = page.getByRole('button', { name: '下载完整图鉴' })
      await button.click()
      await page.getByRole('button', { name: '暂停下载' }).click()
      await page.getByText('下载已暂停').waitFor()
      await page.getByRole('button', { name: '继续下载' }).click()
      await page.getByText('整库已保存在此浏览器').waitFor({ timeout: 600000 })
      console.log('Download resumed and complete')
    }
    // A fresh install may take control while thumbnails are still loading.
    // Require the first visible shelf to survive a reload without the network.
    const prefix = new URL('./objects/', registry).href
    // The horizontal shelf extends past the viewport. Await the actual
    // Cache API result on every poll, including newly added products.
    const deadline = Date.now() + 30000
    let shelf: { src: string; ready: boolean }[]
    for (;;) {
      shelf = await page.evaluate(
        async ({ prefix, registryCache }) => {
          const stored = new Set((await (await caches.open(registryCache)).keys()).map((key) => key.url))
          return Array.from(document.images)
            .filter((image) => image.src.startsWith(prefix) && image.offsetWidth)
            .map((image) => ({ src: image.src, ready: image.naturalWidth > 0 && stored.has(image.src) }))
        },
        { prefix, registryCache },
      )
      if (shelf.length && shelf.every((row) => row.ready)) break
      if (Date.now() > deadline)
        assert.fail('Incomplete shelf cache ' + JSON.stringify(shelf.filter((row) => !row.ready)))
      await new Promise((resolve) => setTimeout(resolve, 200))
    }
    console.log('First visible covers are cached', shelf.length)
    offline = true
    await context.setOffline(true)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForModel(start)
    // Decode the actual offline images. Waiting for the next animation
    // frame can stall behind a high-detail software WebGL frame on CI.
    const offlineCovers = await page.evaluate(async (prefix) => {
      const images = Array.from(document.images).filter(
        (image) => image.src.startsWith(prefix) && image.offsetWidth,
      )
      return Promise.all(
        images.map(async (image) => {
          try {
            await Promise.race([
              image.decode(),
              new Promise((_, reject) => setTimeout(() => reject(Error('Cover decode timed out')), 30000)),
            ])
          } catch {
            return { url: image.src, width: 0 }
          }
          return { url: image.src, width: image.naturalWidth }
        }),
      )
    }, prefix)
    console.log(
      'Offline visible thumbnails',
      offlineCovers.map((i) => i.width),
    )
    assert.deepEqual(offlineCovers.map((image) => image.url).sort(), shelf.map((image) => image.src).sort())
    for (const { url, width } of offlineCovers) assert.ok(width > 0, 'Could not decode ' + url)
    await page.screenshot({ path: join(dir, 'offline.png') })
    if (full) {
      let count = 0
      for (const item of entries) {
        console.log('Checking', ++count, item.id)
        await open(item)
      }
      const chassis = entries.find((e) => e.category === 'chassis')
      if (chassis) {
        await page.goto(base + '#build/case/' + chassis.id)
        await page.locator('.fitApp canvas').first().waitFor()
        await page.screenshot({ path: join(dir, 'build.png') })
      }
    }
    for (const url of requests) {
      assert.ok(
        url.startsWith(base) || url === registry || url.startsWith(new URL('./objects/', registry).href),
        url,
      )
      assert.ok(!url.startsWith(base + 'api/'), url)
    }
    assert.deepEqual(errors, [])
    console.log('Verified offline reload', full ? entries.length : 1, 'products')
  } catch (e) {
    const status = await page
      .locator('[data-product][data-stage]')
      .evaluateAll((nodes) =>
        nodes
          .slice(0, 4)
          .map((el) => [el.dataset.product, el.dataset.stage, el.querySelectorAll('canvas').length]),
      )
      .catch(() => [])
    console.error('Renderer state', status)
    await page.screenshot({ path: join(dir, 'error.png'), timeout: 10000 }).catch(() => {})
    console.error('Current model', page.url(), errors.slice(0, 10))
    throw e
  }
} finally {
  await browser?.close()
  server.close()
}
