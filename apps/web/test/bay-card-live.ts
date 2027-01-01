import { required } from './check.ts'
// Optional integration test with installed reference models. No network or listening port.
// PS_BAY_QA captures screenshots. PS_BAY_MODEL_TEXT is the card's optional locale dictionary.
import assert from 'node:assert/strict'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atlasBrowser } from './atlas-browser.ts'
import { localKey } from '@partscope/fit/selection'
import { bayStorageKey, bayCatalog } from '../src/features/atlas/bay-picker.ts'
import rawProducts from '../src/platform/catalog-node.ts'
import { indexable } from '../src/platform/products.ts'
const products = indexable(rawProducts)

const id = 'adt-r27c-bk3'
const d7 = 'solidigm-d7-ps1010-e1s'
const cm9 = 'kioxia-cm9-r-e3s'
const card = products.find((p) => p.id === id)
assert.ok(card != null)
const catalog = bayCatalog(card, products)
assert.equal(catalog?.seats.length, 1, 'Install the reference card and drives before running this test')
const [slot] = catalog.seats
assert.ok(slot)
assert.equal(slot.key, 'cn1')
const cases = slot.compatible.map((r) => r.id)
assert.ok(cases.includes(d7) && cases.includes(cm9))
const qa = process.env.PS_BAY_QA
const text = process.env.PS_BAY_MODEL_TEXT

const files = new Map([
  ['/model-text.json', text ? readFileSync(text) : '{}'],
  ['/catalog.json', JSON.stringify([card, ...products.filter((p) => p.type === 4)])],
])
declare global {
  interface Window {
    picker: NonNullable<ReturnType<typeof import('../src/features/atlas/BayPicker.tsx').useBayPicker>>
    measure(): Promise<{ center: number[]; datum: number[]; clearance: number }>
  }
}
let intercept: import('./atlas-browser.ts').Intercept | null
const { origin, browser, page, errors } = await atlasBrowser('bay-card', files, (name, route) =>
  intercept?.(name, route),
)
const stage = page.locator('.stage')
const panel = page.locator('.bayPicker')
const disk = (id: string) => page.locator('[data-bay-drive="' + id + '"]')
const ready = (id: string) => page.locator('.stage[data-bay-drives="' + id + '"][data-ready=true]').waitFor()
const shot = async (name: string) => {
  if (qa) {
    mkdirSync(qa, { recursive: true })
    await page.screenshot({ path: join(qa, name + '.png') })
  }
}
function deferred() {
  let resume: (() => void) | undefined
  const promise = new Promise<void>((done) => {
    resume = done
  })
  return { promise, resolve: required(resume) }
}
const value = (key: string) => page.evaluate((k) => localStorage.getItem(k), key)
const stored = () => value(bayStorageKey(id))
try {
  // The inspector is interactive before the stage finishes fetching its metadata.
  const { promise: hold, resolve: resume } = deferred()
  intercept = async (name: string) => {
    assert.ok(card != null)
    if ('.' + name === card.viewerUrl) await hold
  }
  await page.goto(origin + '/?lang=zh-CN')
  await panel.locator('.bayOverview').click()
  intercept = null
  resume()
  await ready('')
  await page.locator('.stage[data-view=trays]').waitFor()
  await page.evaluate((k) => localStorage.setItem(k, 'protected'), localKey)
  assert.equal(await panel.locator('[data-bay-tray]').count(), 1)
  assert.equal(await panel.locator('.bayFill').count(), 0)
  await panel.locator('[data-bay-tray]').press('Enter')
  await page.locator('.stage[data-selected=cn1]').waitFor()
  for (const id of cases) {
    await disk(id).click()
    await ready(id)
    assert.equal(await stage.getAttribute('data-view'), 'trays')
    const displaced = required(await stage.getAttribute('data-bay-displaced')).split(' ')
    assert.ok(displaced.includes(id === cm9 ? 'e1-pillars' : 'e3-shoes'))
    assert.equal(displaced.includes('lid'), id !== cm9)
    assert.equal(await panel.locator('.bayDisk[aria-pressed=true]').count(), 1)
    assert.deepEqual(JSON.parse(required(await stored())), [{ tray: 'cn1', drive: id }])
    const check = await page.evaluate(() => window.measure())
    console.log(id, JSON.stringify(check))
    for (const key of ['center', 'datum'] as const)
      check[key].forEach((x, i) => assert.ok(Math.abs(x - required(required(slot.tray.dock)[i])) < 0.001))
    if ([d7, '9550-pro', cm9].includes(id))
      assert.ok(Math.abs(check.clearance - (id === cm9 ? 5.99 : -0.62)) < 0.03)
    // A worker reports attachment before the GPU completes its next frame.
    await page.waitForTimeout(1900)
    await shot(id)
    const rect = await stage.boundingBox()
    assert.ok(rect != null)
    await page.mouse.click(rect.x + rect.width * 0.48, rect.y + rect.height * 0.46)
    await page.locator('.stage[data-selected=cn1]').waitFor()
    await panel.locator('.bayOverview').click()
    await page.locator('.stage[data-view=trays]').waitFor()
  }
  await panel.locator('.bayTarget button').first().click()
  await page.locator('.stage[data-selected=cn1]').waitFor()
  await panel.locator('.bayOverview').click()
  await page.locator('.stage[data-view=trays]').waitFor()
  await page.locator('.pin:visible').filter({ hasText: 'CN1' }).first().click()
  await page.locator('.stage[data-selected=cn1]').waitFor()
  await panel.locator('.bayTarget button').last().click()
  await ready('')
  assert.equal(await stage.getAttribute('data-bay-displaced'), '')
  assert.equal(await stored(), null)

  // A late response for a cancelled SKU must not replace a newer selection.
  const { promise: request, resolve: seen } = deferred()
  const { promise: delay, resolve: unblock } = deferred()
  intercept = async (name: string) => {
    if (name.includes('/' + d7 + '/') && name.endsWith('.glb')) {
      seen()
      await delay
    }
  }
  await disk(d7).click()
  await Promise.race([
    request,
    page.waitForTimeout(6000).then(() => {
      throw Error('no deferred request')
    }),
  ])
  await disk(cm9).click()
  await ready(cm9)
  unblock()
  intercept = null
  await page.waitForTimeout(400)
  assert.equal(await stage.getAttribute('data-bay-drives'), cm9)
  await page.reload()
  await ready(cm9)
  assert.equal(await stage.getAttribute('data-view'), 'normal')
  await page.waitForTimeout(450)
  await shot('covered')
  assert.equal(await disk(cm9).getAttribute('aria-pressed'), 'true')

  // A failed request must restore the stock retainers and permit retry.
  intercept = async (name: string, route) => {
    if (name.includes('/' + d7 + '/') && name.endsWith('.glb')) {
      await route.fulfill({ status: 503 })
      return true
    }
  }
  await disk(d7).click()
  await page.locator('.bayProgress button').waitFor()
  assert.equal(await stage.getAttribute('data-bay-displaced'), '')
  intercept = null
  await page.locator('.bayProgress button').click()
  await ready(d7)
  if (text) {
    await page.goto(origin + '/?lang=en')
    await ready(d7)
    for (const id of [cm9, d7]) {
      await disk(id).click()
      await ready(id)
      assert.doesNotMatch(required(await panel.textContent()), /[\u3400-\u9fff]/u)
      assert.doesNotMatch(
        await panel.evaluate((n) =>
          Array.from(n.querySelectorAll<HTMLElement>('button,[aria-label]'), (b) =>
            [b.title, b.ariaLabel, b.ariaDescription].join(' '),
          ).join(' '),
        ),
        /[\u3400-\u9fff]/u,
      )
    }
    await page.waitForTimeout(450)
    await shot('english')
  }
  await page.setViewportSize({ width: 360, height: 830 })
  await panel.scrollIntoViewIfNeeded()
  const clipped = await panel
    .locator('header,.bayTarget,.bayDisk,.bayActions,.bayInterface')
    .evaluateAll((nodes) =>
      nodes
        .filter((n) => n.scrollWidth > n.clientWidth + 1 || n.getBoundingClientRect().right > innerWidth + 1)
        .map((n) => n.getAttribute('class') ?? ''),
    )
  assert.deepEqual(clipped, [])
  await shot('mobile')
  assert.equal(await value(localKey), 'protected')
  assert.deepEqual(errors, [])
  console.log('Card preview, geometry, restore, cancellation, retry, mobile and isolation passed')
} catch (error) {
  console.error(
    await stage
      .evaluate((n) => [n.dataset, n.querySelector<HTMLElement>('.stageError')?.innerText], undefined, {
        timeout: 800,
      })
      .catch(() => null),
  )
  await shot('failure')
  throw error
} finally {
  await browser.close()
}
