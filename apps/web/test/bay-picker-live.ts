import { required } from './check.ts'
import type { Locator } from 'playwright-core'
// Run directly, optionally setting PS_BAY_QA to an evidence directory.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { pickerBrowser } from './picker-browser.ts'
import { category } from '@partscope/fit/inventory'
import { localKey } from '@partscope/fit/selection'
import rawProducts from '../src/platform/catalog-node.ts'
import { indexable } from '../src/platform/products.ts'
const products = indexable(rawProducts)
import { isBay, bayStorageKey, bayCatalog } from '../src/features/atlas/bay-picker.ts'

type Picker = NonNullable<ReturnType<typeof import('../src/features/atlas/BayPicker.tsx').useBayPicker>>
declare global {
  interface Window {
    activeBayPicker(): Picker
    hold: Picker['units']
    showModel(id: string): void
    bootBay(products: typeof candidates, id: string): void
  }
}
const path = process.env.PS_BAY_QA
if (path) mkdirSync(path, { recursive: true })
const candidates = products.filter((p) => ['bay', 'drive'].includes(category[p.type] ?? ''))
const cages = candidates
  .filter(isBay)
  .map((p) => bayCatalog(p, candidates))
  .filter(Boolean)
const { browser, page, click, button, errors, load } = await pickerBrowser('bay-picker')
const panel = page.locator('.bayPicker')
const tray = (i: number) => page.locator('[data-bay-tray]').nth(i)
const disk = (id: string) => page.locator('[data-bay-drive="' + id + '"]')
const state = () => page.evaluate(() => window.activeBayPicker().units.map((u) => [u.key, u.row.id] as const))
const view = () =>
  page.evaluate(() => [window.activeBayPicker().viewRevision, window.activeBayPicker().viewRequest] as const)
async function action(target: Locator, request: string) {
  const [before] = await view()
  await click(target)
  assert.deepEqual(await view(), [before + 1, request])
}
const memory = (k: string) => page.evaluate((key) => localStorage.getItem(key), k)
const installed = () => page.locator('[data-bay-tray][data-loaded=true]').count()
const enter = async (id: string) => {
  await load()
  await page.evaluate(({ products, id }) => window.bootBay(products, id), { products: candidates, id })
  await panel.waitFor()
  assert.deepEqual(await view(), [0, null])
}
async function snapshot(tag: string) {
  if (!path) return
  await page.evaluate(() => document.fonts.ready)
  await page.waitForFunction(() =>
    [...document.querySelectorAll<HTMLImageElement>('.bayDisk img')].every(
      (i) => i.complete && i.naturalWidth > 0,
    ),
  )
  await panel.screenshot({ path: resolve(path, tag + '.png') })
}
async function fit(width: number) {
  await page.setViewportSize({ width, height: 1070 })
  const bad = await page
    .locator('.bayPicker,.bayPicker header,.bayDisk,.bayTrays,.bayTarget,.bayInterface,.bayActions,.bayFill')
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().right > innerWidth + 1)
        .map((n) => n.getAttribute('class') ?? ''),
    )
  assert.deepEqual(bad, [], width + ' px')
}
try {
  assert.ok(cages.length)
  await fit(1550)
  let previous: { id: string; remembered: Awaited<ReturnType<typeof state>> } | undefined
  for (const c of cages) {
    assert.ok(c != null)
    await enter(c.id)
    if (!previous) await page.evaluate((k) => localStorage.setItem(k, 'protected'), localKey)
    assert.equal(await installed(), 0)
    const first = c.seats.find((s) => s.compatible.length >= 2)
    assert.ok(first)
    const [one, two] = first.compatible
    assert.ok(one && two)
    await action(button('看全部托盘'), 'trays')
    await action(tray(first.index), 'tray')
    await action(disk(one.id), 'tray')
    assert.deepEqual(await state(), [[first.key, one.id]])
    const fillCount = c.seats.filter((s) => s.compatible.some((r) => r.id === one.id)).length
    await action(panel.locator('.bayFill'), 'trays')
    assert.equal(await installed(), fillCount)
    await action(disk(two.id), 'tray')
    assert.equal(await installed(), fillCount)
    assert.equal(required((await state()).find(([k]) => k === first.key))[1], two.id)
    await snapshot(c.id + '-mixed')
    const before = await state()
    await action(button('取出'), 'tray')
    assert.equal(await installed(), fillCount - 1)
    await action(button('撤销上次试装'), 'trays')
    assert.deepEqual(await state(), before)
    const second =
      c.seats.find((s) => s.key !== first.key && !s.compatible.some((r) => r.id === one.id)) ||
      required(c.seats.at(-1))
    await page.evaluate(() => {
      window.hold = window.activeBayPicker().units
    })
    await action(tray(second.index), 'tray')
    assert.ok(await page.evaluate(() => window.activeBayPicker().units === window.hold))
    assert.equal(await page.evaluate(() => window.activeBayPicker().active), second.key)
    const rev = await page.evaluate(() => window.activeBayPicker().focusRevision)
    await action(panel.locator('.bayTarget button').first(), 'tray')
    assert.equal(await page.evaluate(() => window.activeBayPicker().focusRevision), rev + 1)
    const envelope = second.compatible.find((r) => !r.product)
    if (envelope) {
      assert.match(await disk(envelope.id).innerText(), /无实体模型/)
      await action(disk(envelope.id), 'tray')
      await action(panel.locator('.bayFill'), 'trays')
      assert.ok(c != null)
      assert.equal(await installed(), c.seats.length)
      assert.equal(required((await state()).find(([k]) => k === first.key))[1], two.id)
    }
    await click(panel.locator('.bayExcluded summary'))
    for (const { row, reason } of second.excluded)
      assert.ok((await panel.locator('[data-bay-excluded="' + row.id + '"]').innerText()).includes(reason))
    await click(panel.locator('.bayExcluded summary'))
    await click(panel.locator('.bayBus summary'))
    await snapshot(c.id + '-filled')
    for (const w of [1450, 1100, 910, 390, 320]) await fit(w)
    await fit(390)
    await snapshot(c.id + '-mobile')
    await page.setViewportSize({ width: 390, height: 640 })
    const space = page.locator('.workspace')
    await space.evaluate((n) => (n.scrollTop = 280))
    await action(tray(0), 'tray')
    assert.ok(await space.evaluate((n) => n.scrollTop > 0))
    await action(button('查看装盘'), 'trays')
    await page.waitForFunction(() => (document.querySelector('.workspace')?.scrollTop ?? Infinity) < 1)
    await fit(1550)
    const remembered = await state()
    await action(button('查看装盘'), 'trays')
    await action(button('清空托盘'), 'trays')
    assert.equal(await installed(), 0)
    assert.equal(await memory(bayStorageKey(c.id)), null)
    await action(button('撤销上次试装'), 'trays')
    assert.deepEqual(await state(), remembered)
    await enter(c.id)
    assert.deepEqual(await state(), remembered)
    if (previous) {
      await action(tray(0), 'tray')
      await page.evaluate((id) => window.showModel(id), previous.id)
      await page.locator('[data-bay-picker="' + previous.id + '"]').waitFor()
      assert.deepEqual(await state(), previous.remembered)
      assert.ok(c != null)
      await page.evaluate((id) => window.showModel(id), c.id)
      await page.locator('[data-bay-picker="' + c.id + '"]').waitFor()
      assert.deepEqual(await view(), [0, null])
      assert.deepEqual(await state(), remembered)
    }
    previous = { id: c.id, remembered }
    assert.equal(await memory(localKey), 'protected')
    console.log('实测', c.id, '同盘填充', fillCount, '混装', remembered.length, '个托盘')
  }
  await page.evaluate(
    (id) => window.showModel(id),
    required(candidates.find((p) => category[p.type] === 'drive')).id,
  )
  await panel.waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
} finally {
  if (errors.length) console.error(errors)
  await browser.close()
}
