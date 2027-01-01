import type { BuildConfig } from '@partscope/fit/types'
import type { IndexedProduct } from '../apps/web/src/platform/products.ts'
import { required } from './assertions.ts'
import type { Locator, Page, Route } from 'playwright-core'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { families, diagrams } from '../apps/web/src/features/atlas/power/library.ts'
const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
const out = process.env.PS_QA || 'storage/checks/studio'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const page = await browser.newPage({
  locale: 'zh-CN',
  viewport: { width: 1710, height: 1050 },
  reducedMotion: 'reduce',
  serviceWorkers: 'block',
})
type PerformanceLog = { long: number[]; stalls: number[] }
declare global {
  interface Window {
    __performanceLog: PerformanceLog
  }
}
interface RunRecord {
  heldPowerMs?: number
  heldRigMs?: number
  initialInteraction?: PerformanceLog
  units: Record<string, { nodes: number; edges: number }>
  circuits?: number
  relit?: number
  errors?: string[]
}
const errors: string[] = []
const record: RunRecord = { units: {} }
const go = (id: string) => page.goto(base + '#' + id),
  nap = (ms: number) => page.waitForTimeout(ms)
const shot = (id: string, el: Locator | Page = page) => el.screenshot({ path: join(out, id + '.png') })
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error' || m.text().includes('将使用兼容模式')) errors.push(m.text().slice(0, 230))
})
page.setDefaultTimeout(8900)
await page.addInitScript(() => {
  window.__performanceLog = { long: [], stalls: [] }
  const { long, stalls } = window.__performanceLog
  new PerformanceObserver((list) => {
    for (const item of list.getEntries()) long.push(Math.round(item.duration))
  }).observe({ type: 'longtask' })
  let last = performance.now()
  setInterval(() => {
    const now = performance.now()
    if (now - last > 80) stalls.push(Math.round(now - last))
    last = now
  }, 20)
})
try {
  const stageOf = (id: string) => page.locator('.stage[data-product="' + id + '"]')
  const tap = (name: string, loc: Locator | Page = page) =>
    loc.getByRole('button', { name, exact: true }).first().click({ timeout: 3900 })
  const pause = () => {
    let unlock: () => void
    const promise = new Promise<void>((resolve) => {
      unlock = resolve
    })
    return { promise, resolve: () => unlock() }
  }
  const psu = 'prime-tx-1600-noctua-edition'
  const holdFile = async (glob: string) => {
    const gate = pause(),
      hit = pause()
    const swallow = async (route: Route) => {
      hit.resolve()
      await gate.promise
      await route.continue().catch(() => {})
    }
    await page.context().route(glob, swallow)
    return {
      async hit() {
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          await Promise.race([
            hit.promise,
            new Promise((r, reject) => {
              timer = setTimeout(() => reject(new Error('request missed ' + glob)), 7000)
            }),
          ])
        } finally {
          clearTimeout(timer)
        }
      },
      async release() {
        gate.resolve()
        await page.context().unroute(glob, swallow)
      },
    }
  }
  const waitProduct = async (id: string) => {
    await page
      .locator('.stage[data-product="' + id + '"][data-stage="ready"] canvas')
      .first()
      .waitFor({ timeout: 26000 })
    return stageOf(id)
  }
  const sceneKey = (data: BuildConfig) => 'build/list/' + encodeURIComponent(JSON.stringify(data))
  const keep = await holdFile('**/models/' + psu + '/**/*.glb*')
  try {
    await go(psu)
    await keep.hit()
    const start = Date.now()
    assert.equal(await stageOf(psu).getAttribute('data-stage'), 'loading')
    await tap('爆炸视图', stageOf(psu))
    await tap('电源架构图', stageOf(psu))
    const dialog = page.getByRole('dialog', { name: '电源架构图' })
    await dialog.locator('[data-node=llc]').click({ timeout: 2200 })
    await tap('定位 3D 实体', dialog)
    await page.locator('.stage .powerArea').waitFor({ timeout: 1800 })
    record.heldPowerMs = Date.now() - start
    await go('sl-inf')
    await waitProduct('sl-inf')
  } finally {
    await keep.release()
  }
  await nap(410)
  assert.equal(await page.locator('.stage').getAttribute('data-product'), 'sl-inf')
  const old = await holdFile('**/models/' + psu + '/**/*.glb*')
  try {
    await go(sceneKey({ board: 'unify-x', chassis: 'northxl', memory: 'royal-gold', psu }))
    await old.hit()
    await page.locator('.rig[data-installed~="board"]').waitFor({ timeout: 22000 })
    const el = page.locator('.rig')
    assert.equal(await el.getAttribute('data-ready'), 'false')
    const start = Date.now()
    await tap('正视', el)
    await page.locator('[data-component="psu"]').click({ timeout: 2400 })
    await page.locator('button[title="移除电源"]').click({ timeout: 2400 })
    await page.locator('.rig[data-ready="true"]').waitFor({ timeout: 8500 })
    record.heldRigMs = Date.now() - start
    await shot('held-without-psu', el)
  } finally {
    await old.release()
  }
  await nap(700)
  assert.ok(!required(await page.locator('.rig').getAttribute('data-installed')).includes('psu'))
  console.log('stale model blocked')
  record.initialInteraction = await page.evaluate(() => window.__performanceLog)
  const threaded = async (id: string) => {
    const target = await waitProduct(id)
    const canvas = target.locator('canvas').first()
    assert.equal(await canvas.getAttribute('data-thread'), 'worker', id)
    return target
  }
  const download = async (id: string, target: Locator) => {
    await tap('渲染设置', target)
    const task = page.waitForEvent('download', { timeout: 25000 })
    await tap('导出 PNG', target)
    const file = await task
    const dest = join(out, 'render-' + id + '.png')
    await file.saveAs(dest)
    assert.ok(statSync(dest).size > 10000)
    await tap('渲染设置', target)
  }
  await go('gpu')
  const gpu = await threaded('gpu')
  await tap('爆炸视图', gpu)
  await gpu.locator('canvas').first().press('ArrowLeft')
  await nap(550)
  await download('gpu', gpu)
  const { products }: { products: IndexedProduct[] } = await (
    await fetch(base + 'models/catalog.json')
  ).json()
  const power = products.filter((p) => p.type === 6 && p.viewerUrl)
  for (const unit of power) {
    const id = unit.id
    await go(id)
    const target = await threaded(id)
    const data: Pick<IndexedProduct, 'power'> = await (
      await fetch(new URL(required(unit.viewerUrl), base))
    ).json()
    assert.ok(data.power && data.power.nodes.length > 1, id)
    await tap('电源架构图', target)
    const dialog = page.getByRole('dialog', { name: '电源架构图' })
    await dialog.waitFor()
    const svg = dialog.locator('svg.powerCircuit')
    await svg.first().waitFor()
    assert.equal(await svg.locator('[data-node]').count(), data.power.nodes.length)
    assert.equal(await svg.locator('[data-line]').count(), data.power.links.length)
    await shot('power-' + id, dialog)
    for (const node of data.power.nodes) {
      await svg.locator('[data-node="' + node.id + '"]').click()
      await dialog.getByRole('button', { name: '定位 3D 实体' }).waitFor()
      assert.equal(await dialog.locator('aside h3').last().innerText(), node.label)
    }
    if (id === psu) {
      await tap('架构对照 ' + diagrams.length, dialog)
      const tested = new Set<null | string>()
      for (const family of families) {
        await tap(family, dialog)
        for (const design of await dialog.locator('[data-design]').all()) {
          await design.click()
          const key = await design.getAttribute('data-design')
          const item = diagrams.find((d) => d.id === key)
          assert.equal(await svg.getAttribute('data-layout'), key)
          assert.ok(item != null)
          assert.equal(await svg.locator('[data-node]').count(), item.nodes.length)
          assert.equal(await svg.locator('[data-line]').count(), item.links.length)
          await svg.locator('[data-node]').first().press('Enter')
          await dialog.locator('aside .powerPager').waitFor()
          tested.add(key)
        }
      }
      assert.equal(tested.size, diagrams.length)
      record.circuits = tested.size
      await tap('本机架构', dialog)
    }
    await svg.locator('[data-node="llc"]').click()
    await tap('查看上游全程', dialog)
    await target.locator('.powerArea').waitFor()
    await nap(420)
    await shot('feed-' + id, target)
    await tap('退出功率路径', target)
    if (id === psu) await download(id, target)
    await page.setViewportSize({ width: 390, height: 854 })
    await tap('电源架构图', target)
    await dialog.locator('select').selectOption('pfc')
    await nap(155)
    assert.ok(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
    await shot('phone-' + id)
    await page.keyboard.press('Escape')
    await dialog.waitFor({ state: 'hidden' })
    await page.setViewportSize({ width: 1710, height: 1050 })
    record.units[id] = { nodes: data.power.nodes.length, edges: data.power.links.length }
  }
  const rig = page.locator('.rig')
  const checkRig = async (quality: string) => {
    const c = rig.locator('canvas[data-thread="worker"][data-quality="' + quality + '"]')
    await c.waitFor({ timeout: 28000 })
    await page.locator('.rig[data-ready="true"]').waitFor({ timeout: 38000 })
    assert.equal(await rig.getAttribute('data-failed'), '')
    await nap(550)
  }
  await go(
    sceneKey({
      board: 'unify-x',
      cpu: 'cpu',
      memory: 'rog-ddr5-rgb-6000-48gb-24gbx2-20-a513a2c71bed46',
      fan: 'sl-inf',
      gpu: 'gpu',
      chassis: 'northxl',
      psu: 'prime-tx-1600-noctua-edition',
    }),
  )
  await checkRig('studio')
  const readyRoles = required(await rig.getAttribute('data-installed'))
    .split(' ')
    .sort()
  assert.deepEqual(readyRoles, ['board', 'cpu', 'fan', 'gpu', 'memory', 'psu'])
  await tap('影棚灯光')
  const lights = page.locator('.benchStudio')
  await lights.waitFor()
  assert.equal(await lights.locator('[data-lamp]').count(), 4)
  assert.equal(await lights.locator('[data-lamp="psu"]').count(), 0)
  await tap('常亮', lights)
  const sample = async (id: string) => {
    await page.mouse.move(1, 1)
    await nap(630)
    return shot(id, rig)
  }
  await tap('选择 #ff4f54', lights)
  const red = await sample('studio-red')
  await tap('选择 #4585ff', lights)
  const blue = await sample('studio-blue')
  // Compare actual rendered pixels inside the assembly. Exclude toolbars and swatch controls.
  record.relit = await page.evaluate(
    async (list) => {
      const shots = await Promise.all(
        list.map(async (raw) => {
          const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + raw)).blob())
          const { width: w, height: h } = image,
            canvas = new OffscreenCanvas(w, h)
          const ctx = canvas.getContext('2d')
          if (!ctx) throw new Error('Cannot read the assembly pixels')
          ctx.drawImage(image, 0, 0)
          image.close()
          return ctx.getImageData(w * 0.1, h * 0.15, w * 0.8, h * 0.7).data
        }),
      )
      let count = 0
      const [r, b] = shots
      if (!r || !b || r.length !== b.length) throw new Error('Expected two equally sized assembly images')
      for (let i = 0; i < r.length; i += 4) {
        const red = r[i],
          blue = b[i],
          redBlue = r[i + 2],
          blueBlue = b[i + 2]
        if (red == null || blue == null || redBlue == null || blueBlue == null)
          throw new Error('Incomplete assembly pixel')
        if (red - blue > 22 && blueBlue - redBlue > 22) count++
      }
      return count
    },
    [red, blue].map((b) => b.toString('base64')),
  )
  assert.ok(record.relit > 300, String(record.relit))
  const device = lights.getByLabel('内存灯光')
  await device.selectOption('off')
  await lights.locator('[data-lamp="memory"][data-routing="off"]').waitFor()
  await device.selectOption('local')
  await tap('恢复同步', lights)
  await lights.locator('[data-lamp="memory"][data-routing="sync"]').waitFor()
  await tap('流动', lights)
  await tap('暂停', lights)
  await tap('继续', lights)
  await lights.getByRole('switch').click()
  await sample('studio-off')
  await lights.getByRole('switch').click()
  await tap('轻量预览', lights)
  await checkRig('compact')
  await tap('原模影棚', lights)
  await checkRig('studio')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('.fitSub').getByRole('button', { name: '灯光' }).click()
  await nap(620)
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1))
  await shot('rig-phone')
  record.errors = errors
  assert.deepEqual(errors, [])
  console.log(JSON.stringify(record))
} finally {
  writeFileSync(join(out, 'results.json'), JSON.stringify({ ...record, errors }, null, 2))
  await browser.close()
}
