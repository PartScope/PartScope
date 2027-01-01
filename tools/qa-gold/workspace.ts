// Browser journey in a fresh profile. No workspace mutation, clipboard
// writes or installed user data. Can point to the public static export.
import { chromium, type Locator, type Page } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

declare global {
  interface Window {
    __testLink?: string
  }
}
const out = resolve(process.env.PS_QA || '../../work/gold/workspace')
const base = (process.env.PS_URL || 'http://127.0.0.1:5230/').replace(/#.*$/, '') + '#'
const publicMode = process.env.PS_PUBLIC === '1'
const build = {
  board: 'mpg-z890i-edge-ti-wifi',
  cpu: 'core-ultra-5-225f',
  memory: 'rog-ddr5-rgb-6000-48gb-24gbx2-20-a513a2c71bed46',
  drive: 's990-2tb-bare',
  gpu: 'pro6000',
  cooler: 'g360-atmos-ii-pro-gold',
  psu: 'fsp-hydro-ti-pro-1000w',
  chassis: 'masterframe-400-mesh-gold',
  second: 's990-2tb-bare',
  secondSlot: 'M2_4',
  pumpTurn: 3,
  fans: [
    ['bottom-120-a', 'sl-inf-r120b', 1],
    ['bottom-120-b', 'sl-inf-r120b', 1],
    ['bottom-120-c', 'sl-inf-r120b', 1],
  ],
}
if (publicMode) for (const entry of build.fans) entry[1] = 'sl-inf'
const url = base + 'build/list/' + encodeURIComponent(JSON.stringify(build))
const sizes: [number, number][] = [
  [320, 740],
  [390, 844],
  [568, 320],
  [844, 390],
  [880, 680],
  [881, 730],
  [1024, 768],
  [1366, 768],
  [1512, 940],
  [2560, 1400],
]
const blank: (string | string[])[][] = [],
  errors: (string | (string | number)[])[] = [],
  metrics: { width: number; scrollX: number; outside: string[]; missing: string[]; k: string }[] = []
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: process.env.PS_BROWSER || 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11'],
})
const context = await browser.newContext({
  locale: 'zh-CN',
  viewport: { width: 1366, height: 768 },
  serviceWorkers: 'block',
  reducedMotion: 'reduce',
})
await context.addInitScript(() => {
  Object.defineProperty(navigator, 'clipboard', {
    value: {
      writeText: async (value: string) => {
        window.__testLink = value
      },
    },
  })
})
const page = await context.newPage()
page.setDefaultTimeout(13000)
const css = (sel: string) => page.locator(sel).first()
const button = (name: string, root: Page | Locator = page) =>
  root.getByRole('button', { name, exact: true }).first()
const sleep = (ms: number) => page.waitForTimeout(ms)
const press = (key: string) => page.keyboard.press(key)
const exists = async (s: string) => await css(s).isVisible()
const attr = (s: string, a: string) => css(s).getAttribute(a)
const take = async (k: string) => {
  await sleep(220)
  const report = await page.evaluate(() => {
    const root = document.documentElement
    const hot = [...document.querySelectorAll<HTMLElement>('button,input[type=text],select')].filter(
      (x) => x.getClientRects().length && getComputedStyle(x).visibility === 'visible',
    )
    const missing = hot
      .filter(
        (x) =>
          x.tagName === 'BUTTON' &&
          !(x.ariaLabel || x.title || x.innerText.trim() || x.getAttribute('aria-labelledby')),
      )
      .map((x) => x.className || x.outerHTML.slice(0, 90))
    const outside = hot
      .filter((x) => {
        const b = x.getBoundingClientRect()
        if (b.left >= -1 && b.right <= innerWidth + 1) return false
        for (let p = x.parentElement; p; p = p.parentElement) {
          if (
            /(scroll|auto|hidden|clip)/.test(getComputedStyle(p).overflowX) &&
            p.scrollWidth > p.clientWidth + 1
          )
            return false
        }
        return true
      })
      .map((x) => x.className)
    return {
      width: innerWidth,
      scrollX: root.scrollWidth - innerWidth,
      outside: outside.slice(0, 10),
      missing: [...new Set(missing)].slice(0, 8),
    }
  })
  if (report.missing.length) blank.push([k, report.missing])
  metrics.push({ k, ...report })
  assert.ok(report.scrollX <= 1, k + ' body overflow ' + report.scrollX)
  await page.screenshot({ path: join(out, k + '.jpg'), quality: 86 })
}
const resize = async (w: number, h: number) => {
  await page.setViewportSize({ width: w, height: h })
  await sleep(120)
}
const rigHeight = async () => {
  const box = await css('.rig').boundingBox()
  assert.ok(box, 'No visible rig bounds')
  return box.height
}
const ready = async () => {
  await css('.rig canvas').waitFor()
  await page.locator('.rigProgress').waitFor({ state: 'detached', timeout: 70000 })
  await sleep(400)
  assert.equal(await exists('.rigBlank[role=alert]'), false)
}
page.on('pageerror', (e) => errors.push(e.stack || e.message))
page.on('response', (r) => {
  if (r.status() >= 400 && r.url().startsWith(base.slice(0, -1))) errors.push([r.status(), r.url()])
})
try {
  await page.goto(base + 'waterforce')
  await css('.rail button').waitFor()
  const rail = css('.rail')
  const card = button('显卡', rail)
  assert.equal(await card.getAttribute('aria-pressed'), 'true')
  await card.focus()
  await press('ArrowDown')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent?.trim()), '内存')
  assert.equal(await card.getAttribute('aria-pressed'), 'true')
  await press('Enter')
  await page.waitForURL(/#(?!waterforce)/)
  await card.click()
  await page.waitForURL(/#waterforce/)
  await press('Control+k')
  const input = css('input[aria-label=输入搜索内容]')
  await input.fill('WATERFORCE')
  await take('search')
  await press('Escape')
  await input.waitFor({ state: 'hidden' })
  await css('.stage .packageLoading').waitFor({ state: 'hidden', timeout: 40000 })
  await css('.stage canvas').waitFor({ state: 'visible', timeout: 22000 })
  for (const [w, h] of sizes) {
    await resize(w, h)
    await take('library-' + w)
  }
  console.log('Library OK')
  await resize(1366, 768)
  await page.goto(url)
  await css('.fitParts button').waitFor()
  const choice = css('.fitFind input')
  await choice.fill('gene')
  await css('button[data-option=rog-crosshair-x670e-gene]').waitFor()
  await choice.fill('')
  await ready()
  assert.ok((await css('.fitListTop').innerText()).includes('10'))
  await take('rig-ready')
  const t = css('.rigExpand')
  if (await t.isVisible()) {
    await t.click()
    await page.waitForSelector('.fitApp[data-expanded=true]')
    await press('Escape')
    await page.waitForSelector('.fitApp[data-expanded=false]')
  }
  await css('.fitParts [data-component=cooler]').click()
  const turn = css('.fitOptions[aria-label=水冷安装]')
  const first = button('朝显卡', turn),
    second = button('朝内存', turn)
  assert.equal(await first.getAttribute('aria-pressed'), 'true')
  await second.click()
  await button('撤销').waitFor()
  assert.equal(await second.getAttribute('aria-pressed'), 'true')
  await press('Control+z')
  assert.equal(await first.getAttribute('aria-pressed'), 'true')
  await press('Control+Shift+z')
  assert.equal(await second.getAttribute('aria-pressed'), 'true')
  await button('撤销').click()
  await press('Control+y')
  assert.equal(await second.getAttribute('aria-pressed'), 'true')
  await button('撤销').click()
  await css('.fitShare').click()
  const urlCopy = await page.evaluate(() => window.__testLink)
  const payload = urlCopy?.split('#build/list/')[1]
  assert.ok(payload, 'No build copied to the clipboard')
  const snapshot: unknown = JSON.parse(decodeURIComponent(payload))
  assert.ok(
    snapshot &&
      typeof snapshot === 'object' &&
      'pumpTurn' in snapshot &&
      'fans' in snapshot &&
      Array.isArray(snapshot.fans),
  )
  assert.equal(snapshot.pumpTurn, 3)
  assert.equal(snapshot.fans.length, 3)
  await ready()
  await css('.fitTabs .routeTab').click()
  await css('.routePanel article').waitFor({ timeout: 50000 })
  const total = await page.locator('.routeItem').count()
  const fail = await page.locator('.routeItem:not([data-ok=true])').count()
  assert.ok(total >= 2)
  if (fail) {
    await css('.routeReview button').click()
    assert.equal(await page.locator('.routeItem').count(), fail)
    const colors = await css('.routeReview button').evaluate((e) => [
      getComputedStyle(e).color,
      getComputedStyle(e).backgroundColor,
    ])
    assert.notEqual(colors[0], colors[1])
    await take('pending')
    await css('.routeReview button').click()
    assert.equal(await page.locator('.routeItem').count(), total)
  }
  console.log('Rig and route history OK', total, fail)
  await css('.fitTabs button').click()
  for (const [w, h] of sizes) {
    await resize(w, h)
    if (w <= 880) await button('3D 试装', css('.fitSub')).click()
    await take('bench-' + w)
    if (w <= 880) {
      const expand = css('.rigExpand')
      const hBefore = await rigHeight()
      if (w >= 540 && h < 480)
        assert.ok(hBefore >= h - 148, 'usable canvas ' + w + ' x ' + h + ' height ' + hBefore)
      await expand.click()
      await sleep(160)
      assert.ok((await rigHeight()) >= h - 5)
      await take('wide-' + w)
      await expand.click()
      await css('.fitSub').waitFor()
    }
    if (w === 390 || w === 320 || w === 844) {
      for (const label of ['清单', '选件', '检查', '管线', '灯光']) {
        const tab =
          label === '检查' ? css('.fitSub button').locator('../button').nth(3) : button(label, css('.fitSub'))
        await tab.click()
        if (label === '管线') await css('.routePanel article').waitFor({ timeout: 20000 })
        assert.equal(await tab.getAttribute('aria-pressed'), 'true')
        await take('mobile-' + w + '-' + ['清单', '选件', '检查', '管线', '灯光'].indexOf(label))
      }
      await button('3D 试装', css('.fitSub')).click()
    }
  }
  await resize(1366, 768)
  await css('[aria-label=主导航] button').click()
  await css('.rail').waitFor()
  await page.waitForURL(/#waterforce/)
  assert.equal(await attr('[aria-label=主导航] button', 'aria-current'), 'page')
  await page.goto(base + 'nh-c14s')
  await css('.rail button[aria-pressed=true]').filter({ hasText: '散热' }).waitFor()
  await page.evaluate(() => document.fonts.ready)
  for (const [width, height] of [
    [1024, 768],
    [390, 844],
    [320, 710],
    [881, 690],
  ] as const) {
    await resize(width, height)
    const fullyVisible = await css('.rail button[aria-pressed=true]').evaluate((el) => {
      if (!el.parentElement) throw Error('Rail button has no parent')
      const strip = el.parentElement.getBoundingClientRect(),
        b = el.getBoundingClientRect()
      return (
        b.left >= strip.left - 1 &&
        b.right <= strip.right + 1 &&
        b.top >= strip.top - 1 &&
        b.bottom <= strip.bottom + 1
      )
    })
    assert.ok(fullyVisible, 'Selected category clipped at ' + width)
  }
  console.log('Navigation OK', metrics.length, 'screens')
  assert.deepEqual(blank, [])
  assert.deepEqual(
    metrics.filter((r) => r.outside.length).map((r) => [r.k, r.outside]),
    [],
  )
  assert.deepEqual(errors, [])
} catch (e) {
  console.log('Failure', page.url().slice(0, 84), errors.slice(-2))
  await page.screenshot({ path: join(out, 'failed.jpg'), quality: 90 }).catch(() => {})
  throw e
} finally {
  writeFileSync(join(out, 'report.json'), JSON.stringify({ errors, metrics, blank }, null, 2))
  await browser.close()
}
