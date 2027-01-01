import type { IndexedProduct } from '../apps/web/src/platform/products.ts'
import type { Page, Locator } from 'playwright-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'

// This test also runs inside the public build with the network disabled.
// Only tap controls available to the visitor. No renderer hooks.
const expected = [
  ['cpu', '2.0.2', 19, 2, 3, 4, 74],
  ['epyc-9996', '1.0.2', 30, 10, 10, 30, 268],
  ['xeon-698x', '1.0.2', 30, 4, 4, 12, 82],
] as const
const button = (parent: Locator, name: string) => parent.getByRole('button', { name, exact: true }).first()
export async function checkCPUViews(
  page: Page,
  base: string,
  products: readonly IndexedProduct[],
  dir: string,
  { required = false, inspectRegions = false, shots = false } = {},
) {
  const report: {
    id: string
    version: string
    parts: number
    lenses: number
    layers: number
    zones: number
  }[] = []
  for (const [id, version, count, visible, dieCount, layerCount, zoneCount] of expected) {
    const product = products.find((p) => p.id === id)
    if (!required && !product) continue
    assert.ok(product?.assembly?.dies, id)
    const { assembly } = product
    assert.equal(product._bundle.version, version, id)
    const lenses = product.assembly.dies
    assert.equal(lenses.length, dieCount)
    assert.equal(product.parts.length, count)
    const stage = page.locator('.stage[data-product="' + id + '"][data-stage="ready"]')
    const ready = async () => {
      await stage.locator('canvas').first().waitFor({ timeout: 25000 })
      await page.mouse.move(0, 0)
    }
    const snap = async (label: string, el: Locator | null = stage) => {
      if (!shots) return
      await page.mouse.move(0, 0)
      await page.waitForTimeout(450)
      const path = join(dir, id + '-' + label + '.png')
      if (el) await el.screenshot({ path })
      else await page.screenshot({ path })
    }
    const view = async (name: string) => {
      await button(stage, name).click()
      await page.mouse.move(0, 0)
    }
    await page.goto(base + '#' + id)
    await ready()
    assert.equal(await stage.getAttribute('data-version'), version)
    await snap('normal')
    await snap('full', null)
    const summary = await page.locator('a.microEntry').evaluateAll((list) =>
      list.map((a) => {
        if (!(a instanceof HTMLAnchorElement)) throw new Error('Expected a lens link')
        return a.hash
      }),
    )
    assert.ok(dieCount != null)
    if (dieCount > 3) {
      assert.equal(summary.length, 2)
      assert.ok(summary.some((h) => h.includes('io')) && summary.some((h) => /lens-(?:ccd|compute)/.test(h)))
      await page.locator('.lensListToggle').click()
      assert.equal(await page.locator('a.microEntry').count(), dieCount)
      await page.locator('.lensListToggle').click()
    }
    await view('背面')
    await snap('back')
    await view('爆炸视图')
    const slider = stage.locator('.spreadLayers input')
    await slider.waitFor()
    assert.equal(await slider.inputValue(), '100')
    await snap('explode')
    await slider.press('Home')
    assert.equal(await slider.inputValue(), '0')
    for (let i = 0; i < 5; i++) await button(stage, '展开一档').click()
    assert.equal(await slider.inputValue(), '50')
    await snap('half')
    await slider.press('End')
    assert.equal(await slider.inputValue(), '100')
    await view('内部结构')
    await stage.locator('.chipLayers').waitFor()
    await page.waitForFunction(
      (n) => document.querySelectorAll('.stage .pin:not([hidden])').length === n,
      visible,
      { timeout: 6000 },
    )
    await snap('inside')
    const picker = stage.locator('.chipPicker select')
    const options = await picker.locator('option:not(:disabled)').evaluateAll((list) =>
      list.map((o) => {
        if (!(o instanceof HTMLOptionElement)) throw new Error('Expected a die option')
        return +o.value
      }),
    )
    assert.equal(options.length, dieCount)
    let zones = 0,
      layers = 0
    for (const lens of lenses) {
      const part = assembly.areas.findIndex((a) => a.id === lens.area)
      assert.ok(options.includes(part), lens.id)
      if (await picker.isVisible()) await picker.selectOption(String(part))
      else await stage.locator('.chipChoices button').nth(options.indexOf(part)).click()
      await stage.locator('.tip a.microInline').first().waitFor()
      assert.equal(await stage.getAttribute('data-component'), String(part))
      assert.equal(
        await stage.locator('.quickLens span').textContent(),
        lens.kind === 'architecture' ? '架构图' : '显微图',
      )
      if (lens.area === 'sram') await snap('under-cache')
      await stage.locator('.quickLens').click()
      const dlg = page.locator('.dieScope[open]')
      await dlg.locator('.microLayers').waitFor()
      assert.equal(new URL(page.url()).hash, '#' + id + '/die/' + lens.id)
      assert.equal(await dlg.locator('.lensChoose').inputValue(), lens.id)
      const layerButtons = dlg.locator('.microLayers button')
      const n = await layerButtons.count()
      assert.ok(n > 0)
      for (let i = 0; i < n; i++) {
        await layerButtons.nth(i).click()
        await page.waitForFunction(
          () =>
            document.querySelector('.opticalPlate image') &&
            !document.querySelector('.opticalPlate [role=status],.opticalPlate .lensIssue'),
          null,
          { timeout: 15000 },
        )
        assert.equal(await layerButtons.nth(i).getAttribute('aria-pressed'), 'true')
        const zoneButtons = dlg.locator('nav[aria-label="芯片功能区"] button')
        const polygons = dlg.locator('polygon[data-point]')
        const size = await polygons.count()
        assert.ok(size > 0)
        assert.equal(await zoneButtons.count(), size)
        assert.ok(
          await dlg
            .locator('.opticalPlate image')
            .first()
            .evaluate(
              (img) =>
                img instanceof SVGGraphicsElement && img.getBBox().width > 0 && img.getBBox().height > 0,
            ),
        )
        const heading = await dlg.locator('.microCanvas footer b').innerText()
        if (lens.relationship === 'comparison') assert.match(heading, /同代参考/)
        if (lens.kind === 'architecture') assert.match(heading, /架构示意/)
        if (!layers || lens.area === 'sram') await snap('lens-' + lens.area, dlg)
        const indices = inspectRegions ? Array.from({ length: size }, (_, k) => k) : [size - 1]
        for (const k of indices) {
          await zoneButtons.nth(k).click()
          assert.equal(
            await polygons
              .nth(k)
              .getAttribute('class')
              .then((s) => s?.includes('selected')),
            true,
          )
          assert.equal(
            await dlg.locator('article h2').textContent(),
            await polygons.nth(k).locator('title').textContent(),
          )
        }
        await dlg.locator('.fitRegion').click()
        await dlg.locator('.scopeTools button').last().click()
        zones += size
        layers++
      }
      await dlg.locator('.returnLens').click()
      await ready()
      assert.equal(await stage.getAttribute('data-component'), String(part))
      await view('芯粒总览')
    }
    assert.equal(zones, zoneCount, id)
    assert.equal(layers, layerCount, id)
    report.push({ id, version, parts: count, lenses: dieCount, layers, zones })
    console.log('CPU', id, version, count, 'parts', dieCount, 'dies', layers, 'layers', zones, 'regions')
  }
  return report
}
