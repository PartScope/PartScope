import { required } from './check.ts'
import type { Locator } from 'playwright-core'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const br = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu'] })
try {
  const errors: string[] = []
  const page = await br.newPage({ viewport: { width: 1560, height: 980 }, reducedMotion: 'reduce' })
  page.on('pageerror', (e) => errors.push(e.message))
  const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
  const stage = page.locator('.stage[data-ready=true]'),
    map = page.locator('.fabric')
  const heat = async (pci: number, sata: number) => {
    const actual = await stage
      .locator('.laneDrawing')
      .evaluate((el) => [
        el.querySelectorAll('[data-lane]').length,
        el.querySelectorAll('[data-sata]').length,
      ])
    assert.deepEqual(actual, [pci, sata])
  }
  const sel = (k: string) => stage.locator('[data-connector="' + k + '"]')
  const mode = (el: Locator, i: number, k: string) =>
    el.locator('select[aria-label="SLIM' + i + '"]').selectOption(k)
  const wire = async (i: number, pci: number, sata: number) => {
    const w = map.locator('[data-path="slim' + i + '"]')
    assert.equal(await w.locator('[data-line]').count(), pci)
    assert.equal(await w.locator('[data-sata]').count(), sata)
  }
  await page.goto(new URL('#romed4id-2t/2', base).href)
  await stage.waitFor()
  await heat(68, 0)
  assert.equal(await stage.locator('.slimPorts button').count(), 6)
  assert.equal(await stage.locator('.routeTag[data-anchor^=slim]').count(), 6)
  await stage.getByRole('button', { name: '追踪 SLIM4 ×8' }).click()
  await heat(8, 0)
  assert.equal(await sel('slim4').getAttribute('aria-pressed'), 'true')
  for (let i = 1; i <= 6; i++) {
    await sel('slim' + i).click()
    await heat(8, 0)
    assert.equal(await stage.locator('.laneBundle[data-key=slim' + i + '] [data-lane]').count(), 8)
    assert.equal(await stage.locator('.routeControl .controlField').count(), i <= 2 ? 1 : 0)
  }
  await sel('slim').click()
  await heat(48, 0)
  await mode(stage, 1, 'sata')
  await heat(40, 8)
  await stage.locator('.mapBtn').click()
  await map.waitFor()
  await wire(1, 0, 8)
  assert.equal(await map.locator('.countBar i').count(), 60)
  assert.equal(await map.locator('.netEnd.picked').count(), 6)
  await mode(map, 2, 'sata')
  await wire(2, 0, 8)
  await mode(map, 1, 'off')
  await wire(1, 0, 0)
  assert.equal(await map.locator('.countBar i').count(), 52)
  await map.locator('[data-node=slim2] .netChoose').click()
  await map.getByRole('button', { name: '在主板上追踪' }).click()
  await heat(0, 8)
  await sel('slim').click()
  await heat(32, 8)
  await sel('slim1').click()
  await heat(0, 0)
  await mode(stage, 1, 'pcie')
  await heat(8, 0)
  await stage.locator('.expansionBack').click()
  await heat(60, 8)
  await page.goto(new URL('#romed4id-2t/180', base).href)
  await page.reload()
  await stage.waitFor()
  await heat(48, 0)
  for (const width of [1366, 960, 390, 320]) {
    await page.setViewportSize({ width, height: width > 800 ? 768 : 780 })
    await page.waitForTimeout(440)
    const b = await stage.locator('.routeTag[data-anchor^=slim] rect').evaluateAll((a) =>
      a.map((e) => {
        const r = e.getBoundingClientRect()
        return [r.left, r.top, r.right, r.bottom] as const
      }),
    )
    assert.equal(b.length, 6)
    for (const [i, rect] of b.entries()) {
      assert.ok(rect[0] > 0 && rect[2] <= width && rect[3] > rect[1], width + ' tag ' + i)
      if (i) assert.ok(required(b[i - 1])[3] < rect[1], width + ' overlap ' + i)
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width)
  }
  assert.deepEqual(errors, [])
  console.log(
    'SlimSAS live · 6 connectors / full board & SATA modes / independent selection / four viewport sizes',
    base,
  )
} finally {
  await br.close()
}
