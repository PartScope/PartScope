import type { Browser } from 'playwright-core'
// Build the public site first. Use an isolated browser profile and a temporary
// loopback port so an old studio worker cannot make this check pass by accident.
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import products from '../src/platform/data.ts'
import { brandKey } from '../src/branding/brand-key.ts'
import { asset } from '../src/platform/preview.ts'
import marks from '../src/branding/brands.json' with { type: 'json' }

const host = spawn(process.execPath, ['serve.mjs'], {
  windowsHide: true,
  env: { ...process.env, PORT: '0' },
  stdio: ['ignore', 'pipe', 'inherit'],
})
let browser: Browser | undefined
try {
  const [info]: unknown[] = await once(host.stdout, 'data')
  const base = String(info).match(/http:\/\/127\.0\.0\.1:\d+\//)?.[0]
  assert.ok(base)
  const start = products.find((p) => brandKey(p.brand) === 'gloway') || products[0]
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
  const context = await browser.newContext({
    viewport: { width: 1390, height: 910 },
    reducedMotion: 'reduce',
  })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  page.on('pageerror', (e) => errors.push(e.message.slice(0, 180)))
  assert.ok(start != null)
  await page.goto(base + '#' + start.id)
  await page.locator('img.vendor').waitFor()
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 120000 })
  const cached = await page.evaluate(async () => {
    const keys = await caches.keys()
    const key = keys.find((k) => k.startsWith('partscope-'))
    if (!key) throw Error('Missing PartScope cache')
    const c = await caches.open(key)
    const urls = (await c.keys()).map((r) => r.url)
    return { assets: urls.length, compressed: urls.filter((url) => url.endsWith('.glb.gz')).length }
  })
  assert.ok(cached.compressed > 0)
  await context.setOffline(true)
  await page.reload()
  await page.getByText('数据来源', { exact: true }).first().click()
  const src = await page.getByRole('link', { name: '下载品牌标识来源' }).getAttribute('href')
  assert.ok(src)
  const attribution = await page.evaluate(async (src) => (await fetch(src)).text(), src)
  for (const { file } of Object.values(marks)) assert.ok(attribution.includes('| ' + file + ' |'), file)
  for (const product of products.filter((p) => 'scripted' in p && p.scripted)) {
    const offline = await page.evaluate(
      async (urls) => {
        for (const url of urls)
          if (!url || !(await caches.match(new URL(url, location.href), { ignoreVary: true }))) return false
        return true
      },
      [product.modelUrl, product.viewerUrl],
    )
    assert.ok(offline, product.id + ' is missing its released geometry or viewer data')
  }
  const seen = new Set<string>()
  for (const item of products) {
    await page.evaluate((id) => {
      location.hash = id
    }, item.id)
    await page.waitForFunction(
      (name) => document.querySelector<HTMLElement>('.headInfo h1')?.innerText.replace(/\s+/g, '') === name,
      item.name.replace(/\s+/g, ''),
    )
    const key = await page.locator('.brandRow img.vendor').evaluate(async (img) => {
      if (!(img instanceof HTMLImageElement)) throw Error('Expected a vendor image')
      await img.decode()
      return img.naturalWidth && img.offsetWidth && img.dataset.vendor
    })
    assert.equal(key, brandKey(item.brand), item.id)
    seen.add(key)
  }
  const covers = await page.evaluate(async (sources) => {
    for (const url of sources) {
      const im = new Image()
      im.src = url
      await im.decode()
    }
    return sources.length
  }, products.map(asset))
  await page.goto(base + '#build')
  await page.waitForFunction(
    () => {
      const rig = document.querySelector<HTMLElement>('.rig')
      return (
        rig?.querySelector('[role=alert]') ||
        (rig?.dataset.ready === 'true' &&
          (rig.dataset.failed ||
            ['board', 'cpu', 'gpu', 'memory', 'drive', 'psu', 'fan'].every((k) =>
              rig.dataset.installed?.split(' ').includes(k),
            )))
      )
    },
    null,
    { timeout: 45000 },
  )
  const rig = await page.locator('.rig').evaluate((r) => ({
    failed: r.dataset.failed,
    alert: r.querySelector<HTMLElement>('[role=alert]')?.innerText,
    width: r.querySelector('canvas')?.width,
  }))
  assert.ok(!rig.alert && !rig.failed && rig.width != null && rig.width > 150, JSON.stringify(rig))
  await page.goto(base + '#formd-t1-reference')
  await page.locator('.caseEntry').waitFor()
  await page.locator('.caseViews').getByRole('button', { name: '裸架', exact: true }).click()
  await page.locator('.pin:visible').filter({ hasText: '承托柱' }).first().waitFor({ timeout: 30000 })
  await page.locator('.caseEntry').click()
  await page.waitForFunction(
    () => {
      const r = document.querySelector<HTMLElement>('.rig')
      return (
        r?.dataset.ready === 'true' &&
        !r.dataset.failed &&
        ['chassis', 'board', 'memory', 'fan', 'drive'].every((k) =>
          r.dataset.installed?.split(' ').includes(k),
        )
      )
    },
    null,
    { timeout: 45000 },
  )
  await page.locator('.stackStudy').getByRole('button', { name: '280', exact: true }).click()
  assert.match(await page.locator('.stackChecks').innerText(), /C14/)
  await page.locator('.rigBar').getByRole('button', { name: '测量', exact: true }).click()
  await page.locator('.rulerPicker').getByRole('button', { name: '主板', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('.rigRuler')?.textContent.includes('M2_3'))
  assert.deepEqual(errors, [])
  assert.ok([...seen].every((k) => Object.hasOwn(marks, k)))
  console.log(
    JSON.stringify({
      ...cached,
      offlineProducts: products.length,
      vendors: seen.size,
      covers,
      rig: true,
      reference: true,
      errors,
    }),
  )
} finally {
  try {
    await browser?.close()
  } finally {
    host.kill()
  }
}
