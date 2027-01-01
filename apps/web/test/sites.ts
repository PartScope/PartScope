import type { Page, Locator } from 'playwright-core'
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import products from '../src/platform/data.ts'
const url = process.env.HOME_URL || 'http://127.0.0.1:5213/'
const phone = process.argv.includes('phone')
const path = resolve(process.env.PS_SHOTS || '../qa', phone ? 'parts-m' : 'parts')
mkdirSync(path, { recursive: true })
const b = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11', '--force_high_performance_gpu'],
})
try {
  const page = await b.newPage({
    viewport: phone ? { width: 391, height: 845 } : { width: 1540, height: 945 },
    reducedMotion: 'reduce',
  })
  page.setDefaultTimeout(10000)
  const errors: string[] = []
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url().slice(-72) + ' ' + r.status())
  })
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 220))
  })
  const button = (name: string, where: Page | Locator = page) =>
    where.getByRole('button', { name, exact: true }).first()
  const go = async (id: string) => {
    await page.goto(url + '#' + id)
    await page.waitForSelector('[data-product="' + id + '"] canvas')
  }
  const snap = async (name: string) => {
    await page.mouse.move(1, 1)
    await page.waitForTimeout(620)
    await page.screenshot({ path: resolve(path, name + '-ui.png') })
    assert.equal(await page.locator('.fallback').count(), 0)
    assert.equal(await page.evaluate(() => document.body.scrollWidth > innerWidth + 1), false)
    if (errors.length) throw Error(errors.join(',').slice(0, 500))
  }
  const dialog = page.getByRole('dialog')
  const state = (id: string, n: number) =>
    page.waitForSelector('[data-product="' + id + '"][data-component="' + n + '"]')
  const stage = page.locator('.stage')
  const check = async (id: string, i: number, n: number, back = false) => {
    await page.waitForSelector(
      '[data-product="' +
        id +
        '"][data-component="' +
        i +
        '"][data-site="' +
        n +
        '"][data-chip-side="' +
        (back ? 'back' : 'front') +
        '"]',
    )
    const s = stage.locator('.siteNav')
    const button = stage.locator('[data-seq="' + n + '"]')
    assert.equal(await button.getAttribute('aria-pressed'), 'true')
    assert.equal(await s.evaluate((el) => el.scrollWidth > el.clientWidth + 2), false, 'overflow ' + id)
    assert.ok(page.url().endsWith('#' + id + '/' + i + '/p' + n))
  }
  const atlas = async () => {
    await button('用料图谱').click()
    await dialog.locator('.atlasList').waitFor()
  }
  await go('mx500-010')
  await atlas()
  const sample = (id: string) => dialog.locator('[data-sample="' + id + '"]')
  const item = sample('mx500-010')
  await button('查看正面布局', item).click()
  await button('正面闪存 4', item).click()
  await check('mx500-010', 1, 4)
  await snap('site-mx500')
  await button('翻到背面闪存', stage).click()
  await check('mx500-010', 8, 12, true)
  await button('下一颗', stage).click()
  await check('mx500-010', 8, 13, true)
  await snap('site-mx500-rear')
  await page.reload()
  await check('mx500-010', 8, 13, true)
  await button('整组', stage).click()
  await state('mx500-010', 8)
  assert.equal(await stage.getAttribute('data-site'), null)
  await atlas()
  await button('内存', dialog).click()
  await dialog.getByRole('combobox', { name: '样品范围' }).selectOption('ckd')
  assert.equal(await dialog.locator('[data-sample]').count(), products.filter((p) => p.module?.ckd).length)
  const ckd = sample('lancer-8400')
  await ckd.locator('.dieBoard .clock').focus()
  await page.keyboard.press('Enter')
  await state('lancer-8400', 7)
  await snap('site-lancer-ckd')
  await atlas()
  await button('正面内存颗粒 8', sample('gloway-yi-pro')).click()
  await check('gloway-yi-pro', 1, 8)
  await snap('site-gloway')
  await button('下一颗', stage).click()
  await check('gloway-yi-pro', 1, 1)
  await page.goto(url + '#kc600/8/p4')
  await check('kc600', 8, 4, true)
  await snap('site-kc600')
  await page.goto(url + '#kc600/8/p1')
  await state('kc600', 8)
  assert.equal(await stage.getAttribute('data-site'), null)
  await page.goto(url + '#firecuda-530/4/p2')
  await check('firecuda-530', 4, 2, true)
  await snap('site-firecuda')
  await button('上一颗', stage).click()
  await check('firecuda-530', 4, 1, false)
  await snap('site-firecuda-front')
  if (!phone) {
    // Normal user pointer hit on a package, including its marking mesh.
    await page.goto(url + '#gloway-yi-pro/1/p3')
    await check('gloway-yi-pro', 1, 3)
    await page.waitForTimeout(626)
    const v = await stage.locator('canvas').first().boundingBox()
    const tip = await stage.locator('.tip').first().boundingBox()
    assert.ok(v != null)
    assert.ok(tip != null)
    await page.mouse.click(v.x + v.width / 2, v.y + v.height / 2 - (tip.height - 32) / 2)
    await page.waitForTimeout(210)
    await check('gloway-yi-pro', 1, 3)
  }
  console.log(phone ? 'mobile' : 'desktop', 'multi-site packages, CUDIMM and hash round trip OK')
} finally {
  await b.close()
}
