import type { Page, Locator } from 'playwright-core'
import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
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
  const selectPair = async (a: string, b: string) => {
    if (phone) await dialog.getByRole('combobox', { name: '切换对照组' }).selectOption(a + '/' + b)
    else await dialog.locator('[data-pair-link="' + a + '/' + b + '"]').click()
    await shown(a, b)
  }
  const shown = async (a: string, b: string) => {
    const visible = dialog.locator('[data-left="' + a + '"][data-right="' + b + '"]')
    await visible.waitFor()
    assert(!(await visible.evaluate((el) => el.scrollWidth > el.clientWidth + 2)), 'horizontal overflow ' + a)
    assert(page.url().endsWith('#' + a + '/pair/' + b))
  }
  const stage = page.locator('.stage')
  await go('mx500-010')
  await page.getByRole('link', { name: '查看用料对照' }).click()
  await shown('mx500-010', 'mx500-033')
  await snap('pair-mx')
  assert.equal(await dialog.locator('.pairLine:has-text("封装数量")').count(), 1)
  assert(
    await dialog
      .locator('.pairLine:has-text("封装数量")')
      .textContent()
      .then((t) => t != null && t.includes('16 颗') && t.includes('4 颗')),
  )
  const lines = dialog.locator('.pairLine')
  const n = await lines.count()
  await button('隐藏相同项', dialog).click()
  assert((await lines.count()) < n)
  await button('隐藏相同项', dialog).click()
  await dialog.getByRole('link', { name: '交换位置' }).click()
  await shown('mx500-033', 'mx500-010')
  await selectPair('p5800x', 'p5801x')
  await snap('pair-xpoint')
  await page.reload()
  await shown('p5800x', 'p5801x')
  const map = dialog.locator('[data-board-compare="p5800x"]')
  const chip = button('背面空焊位 1', map)
  if (!phone) {
    await map.locator('.ctl').hover()
    assert((await dialog.locator('[data-board-compare="p5801x"] .media.muted').count()) > 0)
  }
  await chip.focus()
  await page.keyboard.press('Enter')
  await page.waitForSelector('.stage[data-component="9"][data-site="6"]')
  await snap('pair-vacant')
  await button('翻到正面空焊位', stage).click()
  await page.waitForSelector('.stage[data-component="4"][data-site="1"]')
  await button('下一个焊位', stage).click()
  await page.waitForSelector('.stage[data-component="4"][data-site="2"]')
  await page.goBack()
  await shown('p5800x', 'p5801x')
  await dialog.locator('button[data-side="p5800x"][data-to="11"]').click()
  await state('p5800x', 11)
  await button('第 2 层', stage).click()
  await snap('pair-array')
  await page.goBack()
  await shown('p5800x', 'p5801x')
  await selectPair('sam-udimm', 'z5-s36')
  await snap('pair-samsung')
  await button('正面内存颗粒 5', dialog.locator('[data-board-compare="sam-udimm"]')).click()
  await page.waitForSelector('.stage[data-component="1"][data-site="5"]')
  await snap('pair-samsung-chip')
  await page.goBack()
  await shown('sam-udimm', 'z5-s36')
  await selectPair('ct64-5600', 'ct64-6400')
  await snap('pair-crucial')
  assert.equal(await dialog.locator('.pairLine:has-text("MPSM 5431 E49"):has-text("MPST 5431")').count(), 1)
  await dialog.locator('.pairLine:has-text("时钟驱动") button[data-side="ct64-6400"]').click()
  await state('ct64-6400', 7)
  await snap('pair-ckd')
  await page.goBack()
  await shown('ct64-5600', 'ct64-6400')
  await selectPair('mp700-elite', 'renegade-g5')
  await snap('pair-bics')
  await button('用料图谱', dialog).click()
  await dialog.locator('.atlasList').waitFor()
  await dialog.getByRole('link', { name: '用料对照' }).click()
  await shown('mp700-elite', 'mp700-pro-xt')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  assert(!page.url().includes('pair/'))
  await go('tiplus7100-1t')
  await page.goto(url + '#tiplus7100-1t/4/p2')
  await page.waitForSelector('.stage[data-component="4"][data-site="2"]')
  await snap('pair-yangtze')
  console.log('Pairs OK', phone ? 'mobile' : 'desktop')
} finally {
  await b.close()
}
