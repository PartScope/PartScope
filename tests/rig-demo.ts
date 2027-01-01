import type { BuildConfig } from '@partscope/fit/types'
import { required } from './assertions.ts'
// Exercise a clean user profile. Sample URLs must never overwrite a saved build.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { localKey, decode, encode } from '@partscope/fit/selection'
const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
const out = process.env.PS_QA || 'storage/checks/rig'
mkdirSync(out, { recursive: true })
type Export = {
  configuration: BuildConfig
  link: string
  cooler: { turnDegrees: number }
  mounts: { rearMount: string; boardPsuGap?: number }
  extension: { coolerGap?: number; coolerCheck: string; omitted: boolean }
  items: { id: string; version: string; installed: boolean }[]
  intersections: { host: string }[]
}
const report: { base: string; steps: DOMStringMap[]; errors: string[]; pass: boolean } = {
  base,
  steps: [],
  errors: [],
  pass: false,
}
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const page = await browser.newPage({
  locale: 'zh-CN',
  viewport: { width: 1830, height: 1094 },
  reducedMotion: 'reduce',
  acceptDownloads: true,
  serviceWorkers: 'block',
})
const locator = (s: string) => page.locator(s).first(),
  hit = (s: string) => locator(s).click()
const nap = (ms: number) => page.waitForTimeout(ms)
const btn = (where: string, name: string) =>
  locator(where).getByRole('button', { name, exact: true }).first().click()
const shot = async (name: string, selector = 'body') => {
  await page.mouse.move(0, 0)
  await nap(670)
  await locator(selector).screenshot({ path: join(out, name + '.png') })
}
const expected = ['board', 'chassis', 'cooler', 'cpu', 'drive', 'gpu', 'memory', 'psu']
const ready = async (turn = 180, inlet = 'default') => {
  await page.waitForFunction(
    ([t, i]) => {
      const g = document.querySelector<HTMLElement>('.rig')?.dataset
      return (
        g?.coolerTurn === String(t) &&
        g.inlet === i &&
        g.ready === 'true' &&
        g.installed?.split(' ').length === 8
      )
    },
    [turn, inlet],
    { timeout: 65000 },
  )
  const g = await locator('.rig').evaluate((n) => ({ ...n.dataset }))
  assert.ok(g.installed != null)
  assert.deepEqual(g.installed.split(' ').sort(), expected)
  assert.equal(g.failed, '')
  report.steps.push(g)
}
page.on('pageerror', (err) => report.errors.push(err.message))
page.on('response', (r) => {
  if (r.status() >= 400) report.errors.push(r.status() + ' ' + r.url())
})
const saved = { board: 'unify-x', memory: 'royal-gold', count: 2 }
page.setDefaultTimeout(15000)
try {
  await page.goto(base + '#nh-c14s')
  await locator('.caseDemo').waitFor()
  await page.evaluate(({ key, value }) => localStorage.setItem(key, JSON.stringify(value)), {
    key: localKey,
    value: saved,
  })
  await hit('.caseDemo')
  await ready()
  await shot('reverse')
  await shot('reverse-rig', '.rig')
  await hit('[data-component="cooler"]')
  const controls = locator('.fitFixed')
  assert.match(await controls.innerText(), /18.86 mm/)
  assert.match(await controls.innerText(), /DIMMA1 2.89 mm/)
  assert.equal(
    await controls.getByRole('button', { name: '装入', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await hit('.rigContact')
  const marker = locator('.rigClash')
  await page.locator('.rig[data-gauge="cooler"] .rigClash[d^=M]').waitFor()
  await shot('clearance-lower')
  const lower = await marker.getAttribute('d')
  assert.ok(lower && !/NaN|Infinity/.test(lower))
  await btn('.fitFixed', '上置')
  await ready(180, 'upper')
  await shot('clearance-upper')
  assert.notEqual(await marker.getAttribute('d'), lower)
  await btn('.rigBar', '后置')
  await shot('rear-upper', '.rig')
  await btn('.fitFixed', '下置')
  await ready()
  await shot('rear-lower', '.rig')
  await btn('.rigBar', '斜视')
  await btn('.fitFixed', '正装')
  await ready(0)
  await shot('forward')
  assert.match(await controls.innerText(), /竖卡挡住下置风扇/)
  assert.match(await locator('.rigNotes').innerText(), /与竖卡相交/)
  await btn('.fitFixed', '取下')
  await ready(0)
  assert.doesNotMatch(await controls.innerText(), /竖卡挡住下置风扇/)
  await hit('.fitHeadBtn[aria-label="撤销"]')
  await ready(0)
  await hit('.rigTurn')
  await ready()
  await btn('.fitFixed', '上置')
  await ready(180, 'upper')
  const trial = decode(page.url().split('#build/list/')[1])
  assert.ok(trial != null)
  assert.equal(trial.coolerTurn, 2)
  assert.equal(trial.rearMount, 'upper')
  assert.equal(trial.omitCard, false)
  await page.reload()
  await ready(180, 'upper')
  await btn('.rigBar', '分解')
  await page.locator('.rig[data-panels="explode"]').waitFor()
  await shot('exploded')
  await btn('.casePanels', '合盖')
  await ready(180, 'upper')
  await shot('panels')
  await btn('.casePanels', '开侧板')
  await hit('[data-component="psu"]')
  assert.match(await controls.innerText(), /主板边缘至电源 15 mm/)
  assert.match(await controls.innerText(), /12.01 mm/)
  await btn('.rigBar', '测量')
  await btn('.rulerPicker', '电源')
  await shot('psu')
  await hit('[data-component="gpu"]')
  await btn('.rulerPicker', '显卡')
  assert.match(await controls.innerText(), /19\.32 mm/)
  await shot('power-connector')
  const download = page.waitForEvent('download')
  await hit('[title="导出清单"]')
  const file = await download,
    data: Export = JSON.parse(readFileSync(await file.path(), 'utf8'))
  assert.equal(data.cooler.turnDegrees, 180)
  assert.equal(data.mounts.rearMount, 'upper')
  assert.deepEqual(data.configuration, trial)
  assert.equal(data.extension.coolerGap, 18.86)
  assert.equal(data.extension.coolerCheck, 'mesh')
  assert.equal(data.items.length, 8)
  assert.ok(data.items.every((item) => item.id && item.version && item.installed))
  assert.ok(data.intersections.some((c) => c.host === 'ac-inlet'))
  await file.saveAs(join(out, 'components.json'))
  await btn('.rigBar', '测量')
  for (const [width, height] of [
    [1366, 768],
    [980, 790],
    [768, 1024],
    [390, 844],
    [320, 720],
  ] as const) {
    await page.setViewportSize({ width, height })
    if (!(await locator('.rig').isVisible())) await btn('.fitSub', '3D 试装')
    await nap(475)
    const over = await page.evaluate(() => {
      const node = document.querySelector('.rig')
      if (!node) throw new Error('Missing assembly pane')
      const rig = node.getBoundingClientRect()
      return [...document.querySelectorAll<HTMLElement>('.rigTurn,.rigContact,.casePanels,.rigTools')]
        .filter((e) => {
          const r = e.getBoundingClientRect()
          return (
            e.offsetWidth > 0 &&
            (r.left < rig.left - 1 ||
              r.right > rig.right + 1 ||
              r.bottom > rig.bottom + 1 ||
              r.top < rig.top - 1)
          )
        })
        .map((e) => e.className)
    })
    assert.deepEqual(over, [])
    if (width === 390 || width === 1366) await shot('device-' + width)
  }
  // Reopen the earlier dimensional CPU selection. It must retain the
  // card, but cannot inherit the 225F contact plane or the measured gap.
  await page.setViewportSize({ width: 1510, height: 982 })
  await page.goto(base + encode({ ...trial, cpu: '225t', coolerTurn: undefined }))
  await locator('.rig[data-cooler-turn="180"][data-ready=true] .rigTurn')
    .filter({ hasText: '外廓估算' })
    .waitFor({ timeout: 60000 })
  await hit('[data-component="cooler"]')
  assert.match(await controls.innerText(), /自动避让竖卡/)
  assert.doesNotMatch(await controls.innerText(), /18.86 mm/)
  const boundsDownload = page.waitForEvent('download')
  await hit('[title="导出清单"]')
  const bounds: Export = JSON.parse(readFileSync(await (await boundsDownload).path(), 'utf8'))
  assert.equal(bounds.configuration.coolerTurn, 2)
  assert.equal(bounds.extension.coolerCheck, 'bounds')
  assert.equal(bounds.extension.coolerGap, undefined)
  assert.equal(bounds.extension.omitted, false)
  assert.equal(required(decode(bounds.link.split('#build/list/')[1])).coolerTurn, 2)
  await shot('spec-cpu')
  assert.deepEqual(await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), localKey), saved)
  assert.deepEqual(report.errors, [])
  report.pass = true
  console.log({
    renders: report.steps.length,
    turn: trial.coolerTurn,
    inlet: trial.rearMount,
    card: data.extension.coolerGap,
    board: data.mounts.boardPsuGap,
    errors: report.errors,
  })
} catch (e) {
  await page.screenshot({ path: join(out, 'fail.png') })
  throw e
} finally {
  writeFileSync(join(out, 'run.json'), JSON.stringify(report, null, 2))
  await browser.close()
}
