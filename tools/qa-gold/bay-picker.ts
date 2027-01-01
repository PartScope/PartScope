import type { Page } from 'playwright-core'
// node tools/qa-gold/bay-picker.ts [5230 | http://127.0.0.1:5230/]
// Runs against the catalog and the renderer served by that exact site.
// All edits live inside an isolated Chrome context. No installed models are written.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { localKey } from '@partscope/fit/selection'
import { catalogProducts } from './catalog.ts'
import { isRecord } from '../../apps/web/src/platform/products.ts'
import { bayStorageKey, type BayItem } from '../../apps/web/src/features/atlas/bay-picker.ts'

type StorageEdit = { name: 'setItem' | 'removeItem' | 'clear'; key?: string }
declare global {
  interface Window {
    reportBuilderEdit(edit: StorageEdit): Promise<number>
  }
}
const desktop = { width: 1540, height: 1020 }
const narrow = { width: 390, height: 844 }
const targets = [
  { id: 'icydock-mb218e5p-b', primary: '9550-pro', secondary: 'solidigm-d7-ps1010-e1s', count: 8 },
  { id: 'chenbro-sk62801-tri', primary: 'p5800x', secondary: 'optane-905p', count: 4 },
]
const site = (input = '5230') => {
  const value = input.replace(/^--(?:port|url)=/, '')
  const url = new URL(/^\d+$/.test(value) ? 'http://127.0.0.1:' + value : value)
  assert.ok(['http:', 'https:'].includes(url.protocol), '需要 HTTP 或 HTTPS 站点')
  url.hash = ''
  url.search = ''
  if (!url.pathname.endsWith('/') && !url.pathname.endsWith('.html')) url.pathname += '/'
  return url
}
const target = site(['--port', '--url'].includes(process.argv[2] || '') ? process.argv[3] : process.argv[2])
const address = (path: string) => new URL(path, target).href
async function json(path: string): Promise<unknown> {
  const url = address(path)
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!r.ok) throw Error('HTTP ' + r.status)
    return await r.json()
  } catch (caughtReason) {
    const error = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    throw Error('无法读取 ' + url + '，请确认目标站和模型库已就绪。' + error.message)
  }
}
async function detailsFor(path?: string) {
  assert.ok(path, 'Missing viewer URL')
  const payload = await json(path)
  assert.ok(isRecord(payload) && Array.isArray(payload.detail), 'Invalid viewer details')
  return payload.detail.map((item: unknown) => {
    assert.ok(isRecord(item) && typeof item.id === 'string', 'Missing detail id')
    return { id: item.id }
  })
}
async function fixtures() {
  const catalog = await json('./models/catalog.json')
  const products = catalogProducts(catalog)
  if (!products?.length) throw Error('目标站模型库为空，需先安装两款光驱扩展笼及配套硬盘。站点 ' + target)
  const byId = new Map(products.map((p) => [p.id, p]))
  const missing = targets.flatMap((c) => [c.id, c.primary, c.secondary]).filter((id) => !byId.has(id))
  if (missing.length)
    throw Error('目标站缺少测试产品 ' + missing.join('、') + '。请先安装或切换到包含这些产品的站点。')
  const cases = await Promise.all(
    targets.map(async (c) => {
      const bay = byId.get(c.id)
      assert.ok(bay)
      const models = [c.primary, c.secondary].map((id) => {
        const disk = byId.get(id)
        assert.ok(disk)
        const paths = [disk.modelUrl, disk.fitUrl, disk.assembly?.print?.url]
          .filter((s): s is string => !!s)
          .map(address)
        assert.ok(paths.length, id + ' 缺少盘体几何文件')
        return { id, paths }
      })
      const details = bay.detail ?? (await detailsFor(bay.viewerUrl))
      const ids = bay.rig?.info?.trays?.map((t) => {
        assert.ok(t.id, 'Missing tray id')
        return t.id
      })
      assert.equal(ids?.length, 8, c.id + ' 需要 8 个托盘')
      assert.ok(ids)
      const indices = ids.map((id) => details.findIndex((p) => p.id === id))
      assert.ok(
        indices.every((i) => i >= 0),
        c.id + ' 模型详情中缺少托盘分件',
      )
      return { ...c, models, ids, indices }
    }),
  )
  const [first] = cases
  assert.ok(first)
  const test = byId.get(first.secondary)
  assert.ok(test)
  // A compact GLB alone may fall back to the full one. Fail exactly one
  // required resource so the retry exercises the UI, even with fitted assets.
  const path = test.fitUrl ? test.viewerUrl : test.modelUrl || test.viewerUrl
  assert.ok(path, '测试盘缺少可用素材 URL')
  return { resource: address(path), cases }
}

const { resource, cases } = await fixtures()
const sentinel = JSON.stringify({ board: 'qa-keep-existing', count: 2 })
const browser = await chromium.launch({
  ...(process.env.CHROME_BIN ? { executablePath: process.env.CHROME_BIN } : { channel: 'chrome' }),
  args: ['--enable-gpu', ...(process.platform === 'win32' ? ['--use-angle=d3d11'] : [])],
})
const errors: string[] = [],
  writes: StorageEdit[] = [],
  snapshots = new Map<string, BayItem[]>(),
  renderSources = new Set<string>()
let failed = 0,
  recovered = 0,
  inject = false
let activePage: Page | undefined
try {
  const ctx = await browser.newContext({
    locale: 'zh-CN',
    viewport: desktop,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
    storageState: {
      cookies: [],
      origins: [{ origin: target.origin, localStorage: [{ name: localKey, value: sentinel }] }],
    },
  })
  // Catch even transient set/remove cycles which a final snapshot would miss.
  await ctx.exposeBinding('reportBuilderEdit', (_source, edit: StorageEdit) => writes.push(edit))
  await ctx.addInitScript((key) => {
    const prefix = key.split(':').slice(0, 2).join(':')
    const { setItem, removeItem, clear } = Storage.prototype
    Storage.prototype.setItem = function (key, value) {
      if (String(key).startsWith(prefix)) void window.reportBuilderEdit({ name: 'setItem', key })
      return setItem.call(this, key, value)
    }
    Storage.prototype.removeItem = function (key) {
      if (String(key).startsWith(prefix)) void window.reportBuilderEdit({ name: 'removeItem', key })
      return removeItem.call(this, key)
    }
    Storage.prototype.clear = function () {
      void window.reportBuilderEdit({ name: 'clear' })
      return clear.call(this)
    }
  }, localKey)
  await ctx.route(resource, (route) => {
    if (!inject) return route.continue()
    if (failed === 0) {
      failed++
      return route.fulfill({
        status: 503,
        body: 'Bay QA: one synthetic model failure',
        contentType: 'text/plain',
      })
    }
    return route.continue()
  })
  ctx.on('response', (r) => {
    if (r.ok() && /\.glb(?:\.gz)?($|\?)/i.test(r.url())) renderSources.add(r.url())
    if (r.url() === resource && inject && failed && r.ok()) recovered++
  })
  const page = await ctx.newPage()
  activePage = page
  page.setDefaultTimeout(18000)
  page.setDefaultNavigationTimeout(45000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('framenavigated', (f) => {
    if (f === page.mainFrame() && new URL(f.url()).hash.startsWith('#build')) errors.push('意外切换到装机台')
  })
  page.on('console', (m) => {
    if (m.type() !== 'error') return
    if (m.location().url === resource && failed && /503/.test(m.text())) return
    errors.push(m.text().slice(0, 200))
  })
  const root = page.locator('section[data-stage][data-bay-loaded]')
  const picker = page.locator('[data-bay-picker]')
  const tray = (i: number) => picker.locator('[data-bay-tray]').nth(i)
  const disk = (id: string) => picker.locator('[data-bay-drive="' + id + '"]')
  const button = (name: string) => picker.getByRole('button', { name, exact: true })
  const overview = async () => {
    await picker.locator('.bayOverview').click()
    await page.locator('section[data-stage][data-view=trays]').waitFor()
  }
  async function verifyStorage() {
    const actual = await page.evaluate(
      ({ key, keys }) => ({
        builder: localStorage.getItem(key),
        rows: keys.map((k): BayItem[] => JSON.parse(localStorage.getItem(k) ?? '[]')),
      }),
      { key: localKey, keys: cases.map((c) => bayStorageKey(c.id)) },
    )
    assert.equal(actual.builder, sentinel, '装机清单被改写')
    assert.deepEqual(writes, [], '不允许写入或删除装机台数据')
    for (const [i, c] of cases.entries()) {
      const expected = snapshots.get(c.id) ?? []
      const row = actual.rows[i]
      assert.ok(row)
      assert.deepEqual(
        row.sort((a, b) => a.tray.localeCompare(b.tray)),
        expected,
        c.id + ' 本机托盘记录与已选型号不符',
      )
    }
  }

  for (const c of cases) {
    const { id, ids, indices, primary, secondary, count } = c
    const verifyRenderedModels = () => {
      for (const model of c.models)
        assert.ok(
          model.paths.some((url) => renderSources.has(url)),
          '没有成功获取盘体几何 ' + model.id,
        )
    }
    const spec = count < ids.length
    const chosen = Array<string | null>(ids.length).fill(null)
    console.log('测试', id, target.href)
    const ready = async () => {
      await picker.and(page.locator('[data-bay-picker="' + id + '"]')).waitFor()
      await page
        .locator('section[data-product="' + id + '"][data-stage=ready][data-bay-loaded]')
        .waitFor({ timeout: 45000 })
      assert.deepEqual(
        await picker.locator('[data-bay-tray]').evaluateAll((a) => a.map((b) => b.dataset.bayTray)),
        ids,
      )
      assert.equal(await root.getAttribute('data-view'), 'normal', '首次进入或刷新后应保留完整机身')
    }
    const check = async (failedSlot = -1) => {
      const rows = ids.flatMap((tray, i) => (chosen[i] ? [{ tray, drive: chosen[i] }] : []))
      const selected = rows.map((x) => x.tray)
      const wanted = selected.filter((key) => key !== ids[failedSlot]).sort()
      snapshots.set(
        id,
        rows.slice().sort((a, b) => a.tray.localeCompare(b.tray)),
      )
      // Wait for the exact rendered IDs. A matching counter can otherwise
      // hide a stale instance attached to the wrong tray.
      await page.waitForFunction(
        ({ id, wanted, partial }) => {
          const s = document.querySelector<HTMLElement>('section[data-stage=ready][data-bay-loaded]')
          if (
            !s ||
            s.dataset.bayLoaded === undefined ||
            s.dataset.product !== id ||
            (!partial && s.querySelector('.bayProgress'))
          )
            return false
          const loaded = s.dataset.bayLoaded.split(/\s+/).filter(Boolean).sort()
          return JSON.stringify(loaded) === JSON.stringify(wanted)
        },
        { id, wanted, partial: failedSlot >= 0 },
        { timeout: 40000 },
      )
      const active = await picker
        .locator('[data-bay-tray][data-loaded=true]')
        .evaluateAll((a) => a.map((el) => el.dataset.bayTray))
      assert.deepEqual(active, selected, '面板的已装托盘与所选盘不一致')
      await verifyStorage()
      assert.deepEqual(errors, [], '图鉴页面运行错误')
    }
    const focus = async (i: number, fromStage = false) => {
      if (fromStage) {
        const index = indices[i]
        assert.ok(index !== undefined)
        const label = root.locator('button.pin').nth(index)
        await label.waitFor()
        assert.match(
          await label.innerText(),
          new RegExp('^' + (i + 1) + '\\s*·'),
          '3D 指示标签序号与托盘不符',
        )
        await label.click()
      } else await tray(i).click()
      await page.locator('section[data-stage=ready][data-component="' + indices[i] + '"]').waitFor()
      await picker.locator('[data-bay-tray="' + ids[i] + '"][aria-pressed=true]').waitFor()
      const pressed = await picker
        .locator('[data-bay-drive][aria-pressed=true]')
        .evaluateAll((a) => a.map((d) => d.dataset.bayDrive))
      assert.deepEqual(pressed, chosen[i] ? [chosen[i]] : [], '当前盘型号不对应所选托盘')
    }
    const fill = async (drive: string, limit: number) => {
      const control = picker.locator('.bayFill')
      assert.ok(await control.isEnabled(), '应当存在可装空位')
      await control.click()
      for (let i = 0; i < limit; i++) chosen[i] ??= drive
      await page.locator('section[data-stage][data-view=trays]').waitFor()
      await check()
    }
    const next = new URL(target)
    next.hash = id
    await page.goto(next.href, { waitUntil: 'domcontentloaded' })
    await ready()
    await check()
    await overview()
    await focus(3, true)
    await focus(0)
    await disk(primary).click()
    chosen[0] = primary
    await check()
    await fill(primary, count)
    await focus(1)
    if (!spec) inject = true
    await disk(secondary).click()
    chosen[1] = secondary
    if (!spec) {
      const notice = root.locator('.bayProgress')
      const retry = notice.getByRole('button', { name: /^(重试|重新载入)$/ })
      await retry.waitFor()
      assert.equal(failed, 1, '应当仅拦截一次模型请求')
      assert.equal(recovered, 0, '未点重试前不能自动回填')
      assert.match(await notice.innerText(), /1\s*块盘/)
      await check(1)
      await retry.click()
      await notice.waitFor({ state: 'hidden', timeout: 40000 })
      assert.ok(recovered > 0, '重试没有成功请求同一份盘体素材')
      inject = false
    }
    await check()
    if (spec) {
      await focus(count)
      assert.equal(await disk(primary).count(), 0, '禁止给蓝色托盘装入 U.2')
      assert.equal(await picker.locator('[data-bay-excluded="' + primary + '"]').count(), 1)
      const outline = picker.locator('.bayDisk:has(.bayOutline)').first()
      assert.match(await outline.innerText(), /尺寸参考.*无实体模型/)
      const ref = await outline.getAttribute('data-bay-drive')
      assert.ok(ref, '必须提供 SATA 尺寸参考选项')
      await outline.click()
      chosen[count] = ref
      await check()
      await fill(ref, ids.length)
    }
    assert.equal(chosen.filter(Boolean).length, 8)
    assert.equal(new Set(chosen).size, spec ? 3 : 2)
    verifyRenderedModels()
    assert.ok(await picker.locator('.bayFill').isDisabled(), '满盘后不可再次填充')
    await overview()
    await focus(1, true)
    await button('取出').click()
    chosen[1] = null
    await check()
    await button('撤销上次试装').click()
    chosen[1] = secondary
    await check()
    const full = chosen.slice()
    await button('清空托盘').click()
    chosen.fill(null)
    await check()
    await button('撤销上次试装').click()
    Object.assign(chosen, full)
    await check()
    renderSources.clear()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await ready()
    await check()
    verifyRenderedModels()
    await focus(1)
    if (spec) await focus(7)
    await page.setViewportSize(narrow)
    await picker.scrollIntoViewIfNeeded()
    const widths = await picker.evaluate((el) => ({
      viewport: innerWidth,
      body: document.documentElement.scrollWidth,
      panel: el.clientWidth,
      content: el.scrollWidth,
      clipped: [...el.querySelectorAll('[data-bay-tray],.bayOverview,.bayDisk')].some((b) => {
        const r = b.getBoundingClientRect()
        return r.left < -0.5 || r.right > innerWidth + 0.5
      }),
    }))
    assert.ok(
      widths.body <= widths.viewport + 1 && widths.content <= widths.panel + 1 && !widths.clipped,
      '窄屏托盘控件超出可用宽度 ' + JSON.stringify(widths),
    )
    await overview()
    await page.waitForFunction(() => {
      const s = document.querySelector<HTMLElement>('section[data-stage][data-view=trays]')
      if (!s) return false
      const rect = s.getBoundingClientRect()
      return rect.top >= -1 && rect.top < innerHeight / 3 && rect.bottom > innerHeight / 4
    })
    await check()
    await page.setViewportSize(desktop)
    console.log(
      '通过',
      id,
      '8 位混装',
      spec ? 'U.2 × 4 + SATA 尺寸框 × 4' : 'E1.S × 8，单盘失败后重试恢复',
      '· 托盘标签与面板互选、取出、清空、撤销、刷新及 390 px',
    )
  }
  assert.equal(failed, 1)
  assert.ok(recovered > 0)
  await verifyStorage()
  assert.deepEqual(errors, [])
  console.log('全部通过 · 两款图鉴记录独立，装机台写操作 0，页面错误 0')
} catch (error) {
  const page = activePage
  if (page && !page.isClosed())
    console.error(
      '失败现场',
      await page
        .evaluate(() => ({
          page: location.href,
          stage: { ...document.querySelector<HTMLElement>('section[data-stage]')?.dataset },
          chosen: document.querySelector<HTMLElement>('[data-bay-tray][aria-pressed=true]')?.dataset.bayTray,
          notification: document.querySelector<HTMLElement>('.stageError,.bayProgress')?.innerText,
        }))
        .catch(() => null),
      { errors, writes, failed, recovered },
    )
  throw error
} finally {
  await browser.close()
}
