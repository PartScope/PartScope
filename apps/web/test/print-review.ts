import { required } from './check.ts'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
const url = process.env.HOME_URL || 'http://127.0.0.1:5193/'
const folder = resolve('../qa/letters/review')
const list: {
  id: string
  areas: { id: string }[]
  exterior?: boolean
  coverage?: string
  print?: { sheets: { areas: string[] }[] }
}[] = await fetch(url + 'api/factory').then((r) => r.json())
mkdirSync(folder, { recursive: true })
const c = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const errors: (string | (string | number)[])[] = []
try {
  const page = await c.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(14400)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  const dialog = page.locator('.proof-sheet')
  for (const [width, height, id, area] of [
    [1512, 940, 'rocket-2230', 'controller'],
    [1366, 820, 'rocket-2230', 'flash'],
    [1366, 768, 'ct64-m16b1', 'spd'],
    [390, 814, 'ct64-m16b1', 'pmic'],
    [390, 814, 'p4326-15360', 'label'],
    [1280, 820, 'ps1010-7680', 'interface'],
    [1512, 940, 'neo48-2636h', 'dram'],
  ] as const) {
    const entry = required(list.find((p) => p.id === id)),
      index = entry.areas.findIndex((m) => m.id === area)
    const shot = id + '-' + area + '-' + width
    await page.setViewportSize({ width, height })
    await page.goto(url + '#' + id + '/' + index)
    const st = page.locator(
      '.stage[data-product="' + id + '"][data-ready=true][data-component="' + index + '"]',
    )
    await st.waitFor()
    if (entry.exterior) assert.equal(await st.locator('.insideBtn').count(), 0)
    if (entry.coverage === 'front-envelope') assert.equal(await st.locator('.rearToggle').count(), 0)
    const count = entry.print?.sheets.filter((m) => m.areas.includes(area)).length
    if (!count) {
      assert.equal(await st.locator('.proof-open').count(), 0)
      continue
    }
    await st.locator('.proof-open').click()
    const loaded = async () =>
      page.waitForFunction(
        () =>
          [...document.querySelectorAll<HTMLImageElement>('dialog[open] .proof-photo img')].filter(
            (m) => m.naturalWidth > 0,
          ).length === 2,
      )
    await loaded()
    await page.waitForTimeout(200)
    await dialog.screenshot({ path: resolve(folder, shot + '.png') })
    const info = await dialog.evaluate((d) => {
      const photo = d.querySelector<HTMLImageElement>('.proof-photo img')
      if (!(d instanceof HTMLElement) || !photo) throw Error('Expected a proof photo in the dialog')
      return [d.scrollWidth - d.clientWidth, d.offsetWidth, d.offsetHeight, photo.naturalWidth] as const
    })
    assert.ok(info[0] <= 1)
    const divider = dialog.locator('.proof-canvas input')
    await divider.focus()
    await page.keyboard.press('Home')
    assert.equal(await divider.inputValue(), '0')
    await dialog.locator('[aria-label="两倍放大"]').click()
    if (count > 1) {
      await dialog.locator('nav button').last().click()
      await loaded()
    }
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'detached' })
    assert.ok(await st.count())
    console.log(shot, info.join(','))
  }
  assert.deepEqual(errors, [])
} catch (e) {
  console.error(errors.slice(-4))
  const page = required(required(c.contexts()[0]).pages()[0])
  await page.screenshot({ path: resolve(folder, 'error.png') })
  throw e
} finally {
  await c.close()
}
