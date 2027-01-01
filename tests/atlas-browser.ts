// SPDX-License-Identifier: AGPL-3.0-only
import { required } from './assertions.ts'
import type { Browser } from 'playwright-core'
// Run after build:cloud against the public PartScope catalog or an equivalent
// localhost catalog selected with PARTSCOPE_CATALOG at build time.
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
import { chromium } from 'playwright-core'
import { publicServer } from '../tools/static-server.ts'

const server = await publicServer(resolve('apps/web/dist-public'), '/atlas/')
await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
const address = server.address()
assert.ok(address && typeof address !== 'string')
const base = 'http://127.0.0.1:' + address.port + '/atlas/'
let browser: Browser | undefined
try {
  browser = await chromium.launch({
    channel: process.env.PS_CHROME || 'chrome',
    args: ['--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({
    locale: 'en-US',
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
  })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message.slice(0, 150)))
  page.setDefaultTimeout(45000)
  const el = (selector: string) => page.locator(selector)
  async function settle() {
    await page.evaluate(async () => {
      await document.fonts.ready
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
    })
  }
  async function size(width: number, height: number) {
    await page.setViewportSize({ width, height })
    await settle()
  }
  async function open(hash: string, lang = 'en') {
    await page.goto(base + '?lang=' + lang + '#' + hash, { waitUntil: 'domcontentloaded' })
    await el('[data-stage=ready][data-product="' + hash.split('/')[0] + '"] canvas')
      .first()
      .waitFor()
    await settle()
  }
  async function fits(selector: string) {
    const panel = el(selector)
    await panel.waitFor()
    const over = await panel.evaluate((root) =>
      [root, ...root.querySelectorAll('*')]
        .filter(
          (e) =>
            e instanceof HTMLElement &&
            e.clientWidth > 0 &&
            e.tagName !== 'SELECT' &&
            e.scrollWidth > e.clientWidth + 2,
        )
        .map((e) => e.tagName + '.' + e.className),
    )
    assert.deepEqual(over, [], selector + ' overflows horizontally')
  }
  async function count(n: number) {
    assert.equal(await el('.hiddenTrigger b').innerText(), String(n))
  }
  const eye = (i: number) => el('.partRow .partEye[data-part-index="' + i + '"]')
  for (const [id, expected] of [
    ['noctua4080', ['asus', 'noctua']],
    ['antec-flux-pro-noctua-edition', ['antec', 'noctua']],
    ['lian-li-a4-h2o-x5', ['lianli', 'dancases']],
    ['prime-tx-1600-noctua-edition', ['seasonic', 'noctua']],
  ] as const) {
    await open(id)
    const names = await el('.brandRow img[data-vendor]').evaluateAll((images) =>
      Promise.all(
        images.map(async (img) => {
          if (!(img instanceof HTMLImageElement)) throw new Error('Expected an image element')
          await img.decode()
          return img.naturalWidth && img.width && img.alt ? img.dataset.vendor : null
        }),
      ),
    )
    assert.deepEqual(names, expected, id)
    assert.equal(await el('.brandRow .vendorName,.brandRow .vendorFallback').count(), 0, id)
    await fits('.brandRow')
  }
  await el('.psuDiagram').click()
  const filter = el('.stageBlock[data-node=filter]')
  await filter.click()
  await settle()
  assert.match(await el('.powerAtlas').innerText(), /four X capacitors, six Y capacitors/)
  for (const [w, h] of [
    [1440, 900],
    [390, 840],
  ] as const) {
    await size(w, h)
    await fits('.powerAtlas')
    const blocks = el('.stageBlock')
    const total = await blocks.count()
    assert.ok(total >= 14)
    for (let i = 0; i < total; i++) {
      await blocks.nth(i).click()
      await settle()
      assert.doesNotMatch(required(await el('.powerAtlas').textContent()), /[\u3400-\u9fff]/)
      assert.ok(
        await blocks.nth(i).evaluate((node) => {
          const rectangle = node.querySelector('rect')
          if (!rectangle) throw new Error('Missing diagram rectangle')
          const b = rectangle.getBoundingClientRect()
          return [...node.querySelectorAll('text')].every((text) => {
            const r = text.getBoundingClientRect()
            return (
              r.left >= b.left - 1 && r.right <= b.right + 1 && r.bottom <= b.bottom + 1 && r.top >= b.top - 1
            )
          })
        }),
        'out-of-bounds node ' + i + ' at ' + w,
      )
    }
  }
  await el('.powerDismiss').click()
  await size(1440, 900)
  await open('z890-xtreme')
  await el('.shelfHead .all').click()
  await size(320, 630)
  const category = el('.categorySelect select')
  await category.selectOption('6')
  await fits('dialog[open]')
  assert.match(await el('.results').innerText(), /PRIME TX-1600/)
  await size(1440, 900)
  assert.match(await el('.categoryChoices [aria-pressed=true]').innerText(), /Power supply/)
  await page.keyboard.press('Escape')
  await open('z890-xtreme/1')
  for (const [w, h] of [
    [2460, 1220],
    [1440, 900],
    [1280, 720],
    [390, 844],
    [320, 640],
  ] as const) {
    await size(w, h)
    await fits('.routeControl')
    assert.doesNotMatch(await el('.routeControl').innerText(), /[\u3400-\u9fff]/)
    await el('.rcClose').click({ trial: true })
    await el('.rcMacro').click({ trial: true })
  }
  await size(1440, 900)
  await el('.rcClose').click()
  await el('.tabs button').nth(1).click()
  await count(0)
  for (const i of [2, 6, 17]) await eye(i).click()
  await count(12)
  await el('.hiddenTrigger').click()
  const search = el('.hiddenSearch input')
  await search.fill('SATA')
  assert.equal(await el('.hiddenRestore').count(), 4)
  await search.press('Escape')
  await count(12)
  for (const [w, h] of [
    [1440, 900],
    [320, 630],
  ] as const) {
    await size(w, h)
    await fits('.hiddenPanel')
    assert.ok(
      await el('.hiddenPanel').evaluate((panel) => {
        const b = panel.getBoundingClientRect()
        for (let x = b.left + 12; x < b.right - 12; x += 6)
          for (let y = b.top + 12; y < b.bottom - 12; y += 6)
            if (!panel.contains(document.elementFromPoint(x, y))) return false
        return true
      }),
      'toolbar overlaps the hidden list at ' + w,
    )
    await search.click({ trial: true })
    await el('.hiddenRestore').first().click({ trial: true })
    await el('.hiddenPanel footer button').click({ trial: true })
  }
  await el('.hiddenRestore').first().click()
  await count(11)
  await page.keyboard.press('Escape')
  assert.ok(await el('.hiddenTrigger').evaluate((e) => document.activeElement === e))
  await el('.hiddenTrigger').click()
  await el('.hiddenPanel footer button').click()
  await count(0)
  await size(1440, 900)
  await open('masterframe-400-mesh-gold', 'zh-CN')
  await el('.tabs button').nth(1).click()
  await eye(30).click()
  await eye(31).click()
  await el('.stageTop .seg button').nth(1).click()
  await count(2)
  await el('.hiddenTrigger').click()
  assert.equal(await el('.hiddenPanel .hiddenRestore').count(), 2)
  await el('.hiddenPanel footer button').click()
  await count(0)
  // Q-DIMM.2 close-ups supply a boolean insert flag. Accessory options
  // supply actual owner IDs and must never be inferred from that flag.
  await open('rog-crosshair-x870e-glacial', 'zh-CN')
  for (const slot of ['DIMM.2_1', 'DIMM.2_2']) {
    await el('button.row').filter({ hasText: slot }).first().click()
    await page.getByRole('button', { name: '2280', exact: true }).last().click()
    await settle()
    await el('[data-stage=ready] canvas').first().waitFor()
    assert.deepEqual(errors, [])
  }
  assert.deepEqual(errors, [])
  console.log('Verified brand pairs, power nodes, CPU routing and part visibility in the atlas')
} finally {
  await browser?.close()
  server.close()
}
