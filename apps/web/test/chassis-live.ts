import { required } from './check.ts'
import type { BuildConfig } from '@partscope/fit/types'
// Real production build, throwaway browser context. No user drafts are touched.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { names } from '@partscope/fit/inventory'
import { localKey, decode } from '@partscope/fit/selection'
const { t1 } = names
const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
const folder = resolve(process.env.PS_CASE_QA || '../qa/chassis/release')
mkdirSync(folder, { recursive: true })
const br = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const ctx = await br.newContext({
  viewport: { width: 1780, height: 1060 },
  acceptDownloads: true,
  reducedMotion: 'reduce',
})
const p = await ctx.newPage(),
  errors: string[] = [],
  checks: (undefined | string)[] = [],
  pages: Record<string, DOMStringMap> = {},
  devices: { width: number | undefined; height: number | undefined; clips: (string | number)[][] }[] = []
const audit = { base, checks, pages, devices, errors, pass: false }
p.setDefaultTimeout(9900)
p.on('pageerror', (e) => errors.push(e.message.slice(0, 232)))
p.on('response', (r) => {
  if (r.status() >= 400) errors.push(r.status() + ' ' + r.url().slice(0, 160))
})
const l = (k: string) => p.locator(k).first(),
  click = (k: string) => l(k).click(),
  pause = (n: number) => p.waitForTimeout(n)
const btn = (name?: string, selector = 'body') =>
  l(selector).getByRole('button', { name, exact: true }).first().click()
const pick = (k: string) => click('[data-component="' + k + '"]')
const use = (id: string) => click('[data-option="' + id + '"]')
const see = async (name?: string) => {
  await pause(245)
  await p.screenshot({ path: resolve(folder, name + '.png') })
}
const storage = async () =>
  p.evaluate((k): BuildConfig => {
    const raw = localStorage.getItem(k)
    if (!raw) throw Error('Missing saved build')
    return JSON.parse(raw)
  }, localKey)
const shot = async (name: string, expected: string[] = []) => {
  await p.waitForFunction(
    (ids) => {
      const r = document.querySelector<HTMLElement>('.rig')
      return (
        r?.querySelector('[role=alert]') ||
        (r?.dataset.ready === 'true' &&
          (r.dataset.failed || ids.every((k) => r.dataset.installed?.split(' ').includes(k))))
      )
    },
    expected,
    { timeout: 46000 },
  )
  await pause(215)
  const state = await l('.rig').evaluate((e) => {
    const { hidden, installed } = e.dataset
    if (hidden == null || installed == null) throw Error('Missing rig visibility state')
    return {
      ...e.dataset,
      ready: e.dataset.ready,
      failed: e.dataset.failed,
      gauge: e.dataset.gauge,
      panels: e.dataset.panels,
      hidden,
      installed,
      error: e.querySelector<HTMLElement>('[role=alert]')?.innerText,
    }
  })
  assert.ok(!state.failed && !state.error, name + ' ' + JSON.stringify(state))
  assert.equal(state.ready, 'true')
  pages[name] = state
  await see(name)
  return state
}
async function checkWidth(width: number, height: number) {
  await p.setViewportSize({ width, height })
  await pause(365)
  if (!(await l('.rig').isVisible())) await btn('3D 试装', '.fitSub')
  await pause(250)
  const clips = await p.evaluate(() => {
    const rows: (string | number)[][] = [],
      bar: { id: string; top: number; bottom: number; left: number; right: number }[] = []
    for (const e of document.querySelectorAll<HTMLElement>(
      '.fitHead,.fitSub,.fitFixed,.fitChoices,.fitMetrics,.rig,.casePanels,.rulerPicker,.rigBar>.rigSwitch,.fitParts,.caseFit',
    )) {
      const r = e.getBoundingClientRect()
      if (!e.offsetWidth) continue
      if (r.x < -1 || r.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 2)
        rows.push([e.className, e.scrollWidth, e.clientWidth, r.x, r.right])
      if (!e.classList.contains('rigSwitch')) continue
      for (const b of bar)
        if (
          Math.min(r.bottom, b.bottom) > Math.max(r.top, b.top) + 1 &&
          Math.min(r.right, b.right) > Math.max(r.left, b.left) + 1
        )
          rows.push(['cover', b.id, e.className])
      bar.push({ top: r.top, bottom: r.bottom, left: r.left, right: r.right, id: e.className })
    }
    return rows
  })
  devices.push({ width, height, clips })
  if ([1280, 1024, 768, 390, 320].includes(width) || clips.length) await see('screen-' + width)
}
const baseModels = ['board', 'memory', 'drive', 'chassis', 'fan']
try {
  await p.goto(base + '#' + t1)
  await l('.caseEntry:not(.caseDemo)').waitFor()
  await l('.pin:visible').waitFor({ timeout: 26000 })
  await pause(780)
  assert.equal(await l('.caseEntry:not(.caseDemo)').getAttribute('href'), '#build/case/' + t1)
  await see('cover')
  for (const [name, id, match] of [
    ['后板', 'rear', 'C14'],
    ['开侧板', 'opened', '侧扇架'],
    ['裸架', 'frame', '承托柱'],
    ['背面', 'tray', '主板托盘'],
    ['爆炸视图', 'parts', '上盖'],
  ] as const) {
    await btn(name, '.caseViews')
    await pause(760)
    const labels = (await p.locator('.pin:visible').allTextContents()).join(' ')
    assert.ok(match != null)
    assert.ok(labels.includes(match), id + ' ' + labels)
    if (id === 'rear') assert.doesNotMatch(labels, /上盖|可拆侧网/)
    if (id === 'frame') assert.doesNotMatch(labels, /上盖|侧扇架|可拆侧网/)
    checks.push(name)
    await see(id)
  }
  await btn('后板', '.caseViews')
  await pause(610)
  await p.locator('.pin:visible').filter({ hasText: '三极座' }).first().click()
  await p.waitForFunction(() => location.hash.split('/').length > 1)
  assert.match(p.url(), /#formd-t1-reference\/\d+/)
  await pause(510)
  await see('inlet')
  await p.goto(base + '#' + t1)
  await click('.filter')
  await pause(280)
  await see('facets')
  const body = await l('body').innerText()
  assert.ok(body.includes('SFX-L') && body.includes('140'))
  await p.keyboard.press('Escape')
  await pause(250)
  await click('.toBuild')
  await shot('empty-case', ['chassis'])
  assert.equal((await storage()).chassis, t1)
  const saved = await storage()
  await p.goto(base + '#' + t1)
  await click('.caseEntry:not(.caseDemo)')
  await shot('rig', baseModels)
  assert.deepEqual(await storage(), saved)
  assert.match(await l('.caseFit').innerText(), /242 \/ 325/)
  await btn('合盖', '.casePanels')
  const closed = await shot('closed', baseModels)
  assert.ok(!closed.hidden.includes('side-mesh'))
  await btn('看主板', '.casePanels')
  const frame = await shot('tray-with-board', ['chassis', 'board'])
  assert.ok(frame.hidden.includes('side-bracket') && !frame.installed.includes('fan'))
  await btn('测量', '.rigBar')
  for (const [label, key, msg] of [
    ['主板', 'board', 'M2_3'],
    ['机箱', 'chassis', '335 mm'],
    ['显卡', 'gpu', '242 / 325'],
    ['电源', 'psu', '100 / 130'],
    ['风冷', 'cooler', '37 / 115'],
    ['风扇', 'fan', '27 mm'],
  ] as const) {
    if (key === 'gpu') await btn('开侧板', '.casePanels')
    await btn(label, '.rulerPicker')
    await pause(245)
    const txt = await p.locator('.rigRuler text:visible').allTextContents()
    if (key === 'psu') assert.match(txt.join(), /板边距 15 mm/)
    assert.ok(msg != null)
    assert.ok(txt.join().includes(msg), label + ' ' + txt)
    await shot('measure-' + key, ['chassis'])
  }
  await btn('分解', '.rigBar')
  const exploded = await shot('explode', baseModels)
  assert.equal(exploded.gauge, '')
  assert.equal(exploded.panels, 'explode')
  await btn('开侧板', '.casePanels')
  await pause(440)
  if (await l('.rulerPicker').isVisible()) await btn('测量', '.rigBar')
  await pick('board')
  await btn('装入', '.fitOptions')
  await shot('daughtercard', baseModels)
  await click('.fitCheckNow')
  assert.doesNotMatch(await l('.fitChecks').innerText(), /竖卡与电源包络相交/)
  assert.match(await l('.fitChecks').innerText(), /主板与电源间距 15 mm/)
  await pick('board')
  await btn('取下', '.fitOptions')
  await pick('fan')
  await btn('双扇', '.fitOptions')
  await shot('two-fans', baseModels)
  assert.match(await l('.fitMetrics').innerText(), /47.64/)
  await p.getByLabel('防振垫', { exact: true }).selectOption('off')
  assert.match(await l('.fitMetrics').innerText(), /49.64/)
  await pick('cooler')
  await use('d9lb')
  await click('.fitCheckNow')
  assert.match(await l('.fitChecks').innerText(), /侧扇挡住散热器/)
  await see('collision')
  await pick('fan')
  await btn('单扇', '.fitOptions')
  await shot('tall', baseModels)
  assert.match(await l('.fitMetrics').innerText(), /5 mm/)
  await p.getByLabel('风扇位置', { exact: true }).selectOption('side-120-a')
  await click('.fitCheckNow')
  assert.match(await l('.fitChecks').innerText(), /侧扇挡住散热器/)
  await pick('fan')
  await use('a6x25')
  await btn('双扇', '.fitOptions')
  await shot('rear-fans', ['chassis', 'board'])
  const link = p.url(),
    cfg = decode(link.split('#build/list/')[1])
  assert.ok(cfg != null)
  assert.equal(cfg.fan, 'a6x25')
  assert.equal(cfg.fanCount, 2)
  assert.equal(cfg.omitCard, true)
  assert.deepEqual(await storage(), saved)
  await pick('chassis')
  await btn('280', '.stackStudy')
  await shot('side-280-rear', ['chassis', 'board'])
  assert.equal(await l('.stackChecks').getAttribute('data-hits'), '5')
  assert.match(await l('.stackChecks').innerText(), /CPU 散热器/)
  await pick('cooler')
  await use('l9i')
  await pick('chassis')
  assert.equal(await l('.stackChecks').getAttribute('data-hits'), '4')
  assert.match(await l('.stackChecks').innerText(), /C14/)
  await btn('测量', '.rigBar')
  await btn('侧排', '.rulerPicker')
  await shot('side-measure', ['chassis', 'board'])
  assert.match(required(await l('.rigRuler').textContent()), /310 mm/)
  await btn('240', '.stackStudy')
  await shot('side-240-rear', ['chassis', 'board'])
  assert.equal(await l('.stackChecks').getAttribute('data-hits'), '0')
  await btn('测量', '.rigBar')
  await btn('关', '.stackStudy')
  await pause(280)
  const file = p.waitForEvent('download')
  await click('[title="导出清单"]')
  const dl = await file
  const dump: {
    configuration: BuildConfig
    items: { role: string; quantity: number }[]
    mounts: { traySurface: { part: string } }
  } = JSON.parse(readFileSync(await dl.path(), 'utf8'))
  assert.equal(dump.configuration.chassis, t1)
  assert.equal(required(dump.items.find((it) => it.role === '机箱风扇')).quantity, 2)
  assert.equal(dump.mounts.traySurface.part, 'M2_3')
  await dl.saveAs(resolve(folder, 'build-export.json'))
  await p.reload()
  await shot('share', ['chassis', 'board'])
  assert.match(await l('[data-component="fan"]').innerText(), /NF-A6x25/)
  await pick('chassis')
  await use('nr200')
  await shot('legacy', ['board'])
  assert.equal(await p.locator('.casePanels').count(), 0)
  await use(t1)
  await shot('return-case', ['chassis', 'board'])
  await l('.fitPreset select').selectOption({ label: 'T1 Reference · 双槽直插 · ITX' })
  await shot('restore-demo', baseModels)
  assert.deepEqual(await storage(), saved)
  await btn('测量', '.rigBar')
  await btn('主板', '.rulerPicker')
  await btn('280', '.stackStudy')
  await btn('侧排', '.rulerPicker')
  for (const [w, h] of [
    [1440, 900],
    [1280, 720],
    [1152, 768],
    [1024, 768],
    [900, 820],
    [881, 790],
    [800, 890],
    [768, 1024],
    [600, 840],
    [540, 780],
    [465, 844],
    [414, 896],
    [390, 844],
    [360, 780],
    [320, 708],
  ] as const)
    await checkWidth(w, h)
  await btn('选件', '.fitSub')
  await see('pick-mobile')
  await btn('关', '.stackStudy')
  await btn('清单', '.fitSub')
  await pick('fan')
  await btn('双扇', '.fitOptions')
  await btn('3D 试装', '.fitSub')
  await shot('mobile-fans', baseModels)
  assert.equal(decode(p.url().split('#build/list/')[1])?.fanCount, 2)
  assert.deepEqual(await storage(), saved)
  assert.deepEqual(
    devices.filter((r) => r.clips.length),
    [],
  )
  assert.deepEqual(errors, [])
  audit.pass = true
  console.log({ base, views: Object.keys(pages).length, devices: devices.length, errors })
} catch (e) {
  console.log('url', p.url().slice(0, 100), 'last view', Object.keys(pages).at(-1))
  await see('fail')
  throw e
} finally {
  writeFileSync(resolve(folder, 'check.json'), JSON.stringify(audit, null, 2))
  await br.close()
}
