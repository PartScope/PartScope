import { required } from './check.ts'
import type { BuildConfig } from '@partscope/fit/types'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { presets, names } from '@partscope/fit/inventory'
import { localKey, decode, encode } from '@partscope/fit/selection'

const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
const out = resolve(process.env.PS_BUILD_QA || '../qa/builder')
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const app = await browser.newContext({
  viewport: { width: 1680, height: 1000 },
  reducedMotion: 'reduce',
  acceptDownloads: true,
})
await app.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(base).origin })
const errors: string[] = [],
  result: { views: Record<string, string[]>; resizes: number[]; errors: string[] } = {
    views: {},
    resizes: [],
    errors,
  }
const setup = async () => {
  const p = await app.newPage()
  p.setDefaultTimeout(14500)
  p.on('pageerror', (e) => errors.push(e.message.slice(0, 210)))
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url().slice(0, 150))
  })
  return p
}
const page = await setup()
const click = (s: string) => page.locator(s).first().click()
const preset = (n: number | string) => page.locator('.fitPreset select').selectOption(String(n))
const pick = (k: string) => click('[data-component="' + k + '"]')
const option = (k: string) => click('[data-option="' + k + '"]')
const undo = () => click('button[title="撤销上一步"]')
const options = page.locator('.fitOptions')
const setSlot = (v: string, n = 0) => options.locator('select').nth(n).selectOption(v)
const stored = (p = page) =>
  p.evaluate((k): BuildConfig => {
    const raw = localStorage.getItem(k)
    if (!raw) throw Error('Missing saved build')
    return JSON.parse(raw)
  }, localKey)
const snap = (name: string, p = page) => p.screenshot({ path: resolve(out, name + '.png') })
async function mounted(name: string, expected: string[], p = page) {
  await p.waitForFunction(
    (list) => {
      const r = document.querySelector<HTMLElement>('.rig')
      return (
        r?.querySelector('[role=alert]') ||
        (r?.dataset.ready === 'true' &&
          (r.dataset.failed || list.every((k) => r.dataset.installed?.split(' ').includes(k))))
      )
    },
    expected,
    { timeout: 55000 },
  )
  const entry = await p.locator('.rig').evaluate((el) => ({
    active: el.dataset.installed?.split(' '),
    failed: el.dataset.failed,
    alert: el.querySelector<HTMLElement>('[role=alert]')?.innerText,
    box: el.querySelector('canvas')?.width,
  }))
  assert.ok(
    !entry.alert && !entry.failed && entry.active && entry.box != null && entry.box > 150,
    name + ' ' + JSON.stringify(entry),
  )
  result.views[name] = entry.active
  await p.waitForTimeout(350)
  assert.equal(await p.locator('.rig').getAttribute('data-ready'), 'true', name + ' changed during redraw')
  assert.equal(await p.locator('.rig [role=status]').count(), 0, name + ' still loading')
  await snap(name, p)
}
async function checkWidth(width: number, p = page) {
  await p.setViewportSize({ width, height: width < 900 ? 776 : 846 })
  await p.waitForTimeout(125)
  const overflow = await p.evaluate(() => {
    const a: (string | number)[][] = []
    for (const el of document.querySelectorAll<HTMLElement>(
      '.header,.builderPane,.fitApp,.fitHead,.fitCenter,.fitList,.fitPanel,.fitOptions,.fitBar,.rigSwitch,.fitChoices,.fitSub,.fitChecks,.fitParts,.fitMetrics,.fitSave',
    )) {
      if (!el.offsetWidth) continue
      const rect = el.getBoundingClientRect()
      if (el.scrollWidth > el.clientWidth + 2 || rect.left < -1 || rect.right > innerWidth + 1)
        a.push([el.className, el.scrollWidth, el.clientWidth, rect.right])
    }
    return a
  })
  assert.deepEqual(overflow, [], width + ' overflow ' + JSON.stringify(overflow))
  result.resizes.push(width)
}
try {
  await page.goto(base + '#build')
  await page.locator('.fitApp').waitFor()
  await mounted('am5', ['board', 'cpu', 'gpu', 'memory', 'drive', 'psu', 'fan'])
  assert.ok(presets[0] != null)
  assert.deepEqual(await stored(), presets[0].config)
  await pick('cooler')
  await options.getByText('双风扇', { exact: true }).click()
  assert.match(await page.locator('.fitWarning').innerText(), /2.8 mm/)
  await click('.fitCheckNow')
  assert.match(await page.locator('.fitChecks').innerText(), /187.8 mm/)
  await snap('clearance')
  await undo()
  await pick('cpu')
  await option('285k')
  assert.match(await page.locator('.fitWarning').innerText(), /CPU 插座不同/)
  await click('.fitFilter')
  assert.equal(await page.locator('[data-option="285k"]').count(), 0)
  await page.locator('.fitFixed input').fill('9950')
  assert.equal(await page.locator('.fitChoice').count(), 1)
  await option(names.x3d)
  await pick('drive')
  await setSlot('M.2_2')
  assert.match(await options.innerText(), /Gen4 ×2/)
  await setSlot('full', 1)
  assert.match(await options.innerText(), /Gen4 ×4/)
  await pick('second')
  await option('s990-2tb-bare')
  await setSlot('M.2_2')
  assert.match(await page.locator('.fitWarning').innerText(), /已装另一块盘/)
  await setSlot('M.2_4')
  await mounted('two-disks', ['board', 'drive', 'second'])
  await click('.fitCheckNow')
  assert.match(await page.locator('.fitChecks').innerText(), /USB 2.0/)
  await snap('split')
  await pick('memory')
  await options.locator('button').filter({ hasText: '4 条' }).click()
  await mounted('full-bank', ['board', 'drive', 'second', 'memory'])
  await click('button[title="分解或合拢各个零件"]')
  await page.getByRole('button', { name: '正视', exact: true }).click()
  await snap('exploded')
  await click('button[title="显示机箱与无模型配件的尺寸框"]')
  await click('button[title="定位内存"]')
  await click('button[title="分解或合拢各个零件"]')
  await click('button[title="显示机箱与无模型配件的尺寸框"]')
  await click('button[title="还原机位"]')
  await click('[title="复制装机链接"]')
  const url = await page.evaluate(() => navigator.clipboard.readText())
  assert.ok(url.startsWith(base + '#build/list/'))
  assert.deepEqual(decode(url.split('/').at(-1)), await stored())
  const pending = page.waitForEvent('download')
  await click('[title="导出清单"]')
  const download = await pending
  const list: {
    link: string
    items: { quantity: number; position: string; source: string }[]
    configuration: BuildConfig
  } = JSON.parse(readFileSync(await download.path(), 'utf8'))
  assert.equal(list.link, url)
  assert.equal(list.items.length, 10)
  assert.ok(list.items.some((row) => row.quantity === 4))
  assert.ok(list.items.some((row) => row.position === 'M.2_2'))
  assert.ok(list.items.every((row) => /^https?:/.test(row.source)))
  await preset('blank')
  await page.locator('.rigBlank').waitFor()
  assert.deepEqual(await stored(), {})
  await undo()
  assert.equal((await stored()).count, 4)
  await preset(0)
  await pick('board')
  await option('unify-x')
  await mounted('registered', ['board', 'drive'])
  await preset(0)
  await pick('gpu')
  await option('waterforce')
  await mounted('water', ['board', 'cpu', 'gpu', 'fan'])
  await preset(1)
  await mounted('itx', ['board', 'memory', 'drive', 'fan'])
  await pick('drive')
  await setSlot('M2_4')
  await mounted('itx-vertical', ['board', 'drive'])
  await preset(2)
  await pick('memory')
  await options.locator('button').filter({ hasText: '4 条' }).click()
  await mounted('sp3', ['board', 'drive', 'psu'])
  await preset(3)
  await pick('memory')
  await options.locator('button').filter({ hasText: '8 条' }).click()
  await mounted('xeon', ['board', 'drive', 'gpu', 'psu'])
  await preset(1)
  await mounted('small', ['board', 'memory', 'drive'])
  await page.goto(base + '#rocket-2230')
  await click('.toBuild')
  await page.locator('.fitApp').waitFor()
  await page.locator('.fitWarning').filter({ hasText: '2230' }).waitFor()
  assert.equal((await stored()).second, 'rocket-2230')
  await pick('second')
  await option('s990-2tb-bare')
  await mounted('add-second', ['board', 'second'])
  assert.equal((await stored()).second, 's990-2tb-bare')
  await page.reload()
  await mounted('restored', ['board', 'second'])
  const local = await stored()
  const mobile = await setup()
  const models: string[] = []
  mobile.on('request', (r) => {
    if (/\.glb(\.gz)?(\?|$)/.test(r.url())) models.push(r.url())
  })
  await mobile.setViewportSize({ width: 390, height: 776 })
  await mobile.goto(url)
  await mobile.locator('.fitSave button').waitFor()
  await mobile.waitForTimeout(400)
  assert.equal(models.length, 0, 'no hidden 3D loads on initial list')
  assert.deepEqual(await stored(mobile), local)
  await checkWidth(320, mobile)
  await mobile.locator('[data-component="memory"]').click()
  await mobile.locator('.fitOptions button').filter({ hasText: '2 条' }).click()
  assert.equal(required(decode(mobile.url().split('/').at(-1))).count, 2)
  assert.deepEqual(await stored(mobile), local)
  await mobile.locator('button[title="撤销上一步"]').click()
  assert.equal(required(decode(mobile.url().split('/').at(-1))).count, 4)
  await mobile.locator('.fitSub button').nth(1).click()
  await mounted('mobile-view', ['board', 'cpu', 'memory', 'second'], mobile)
  await checkWidth(320, mobile)
  await mobile.locator('.fitSub button').nth(3).click()
  await checkWidth(390, mobile)
  await mobile.locator('.fitSave button').click()
  assert.deepEqual(await stored(mobile), list.configuration)
  await mobile.close()
  await pick('drive')
  for (const w of [1680, 1366, 1280, 1100, 1024, 960, 881, 880, 768, 390, 320]) await checkWidth(w)
  await page.locator('.fitSub button').nth(2).click()
  await checkWidth(320)
  await snap('mobile-picker')
  await page.locator('.fitSub button').nth(3).click()
  await checkWidth(320)
  await snap('mobile-checks')
  await page.goto(base + encode({ board: names.rom, cpu: '7302p', memory: 'rd4', count: 4, drive: 'p5800x' }))
  await page.locator('.fitSub button').nth(3).click()
  assert.match(await page.locator('.fitChecks').innerText(), /U.2/)
  assert.deepEqual(errors, [])
  console.log(
    JSON.stringify({ views: Object.keys(result.views).length, resizes: result.resizes.length, errors }),
  )
} catch (e) {
  console.error('Completed', Object.keys(result.views), result.errors)
  await snap('last')
  throw e
} finally {
  await browser.close()
}
