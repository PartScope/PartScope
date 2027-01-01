import { required } from './assertions.ts'
import type { IndexedProduct } from '../apps/web/src/platform/products.ts'
import type { Page } from 'playwright-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'

// Exercise package URLs through the same image decoders as the user, after disconnection.
export async function checkMedia(page: Page, url: string, products: readonly IndexedProduct[], dir: string) {
  let layers = 0,
    sheets = 0
  for (const id of ['s990-2tb-bare', 'rocket-2230']) {
    const card = products.find((product) => product.id === id)
    if (!card) continue
    assert.ok(card.assembly?.dies && card.assembly.print?.sheets)
    assert.equal(card.assembly.sku, id === 's990-2tb-bare' ? 'MZ-V9P2T0BW' : 'SB-2130-1TB')
    for (const die of card.assembly.dies) {
      await page.goto(url + '#' + id + '/die/' + die.id)
      const photo = page.locator('.opticalPlate image').first()
      await photo.waitFor()
      const group = page.locator('.microLayers button')
      for (let n = 0; n < (await group.count()); n++) {
        await group.nth(n).click()
        await page.waitForFunction(
          () =>
            document.querySelector('.opticalPlate image') &&
            !document.querySelector('.opticalPlate .lensIssue,.opticalPlate [role="status"]'),
        )
        const src = await photo.getAttribute('href')
        assert.ok(src && src.includes('/models/' + id + '/'))
        const size = await page.evaluate(async (s) => {
          const pic = new Image()
          pic.src = s
          await pic.decode()
          return pic.naturalWidth
        }, src)
        assert.ok(size >= 300, 'Source too small for inspection')
        const nodes = page.locator('.opticalPlate polygon')
        assert.ok((await nodes.count()) > 0)
        await page.locator('.opticalPlate svg').first().press('ArrowRight')
        if (!n) await page.screenshot({ path: join(dir, id + '-' + die.id + '.png') })
        layers++
      }
    }
    for (const sheet of card.assembly.print.sheets) {
      const area: number = card.assembly.areas.findIndex((a) => a.id === sheet.areas[0])
      assert.ok(area >= 0)
      await page.goto(url + '#' + id + '/' + area)
      await page
        .locator('.stage[data-product="' + id + '"][data-ready=true][data-component="' + area + '"]')
        .waitFor()
      await page.locator('.proof-open').click()
      const dialog = page.locator('.proof-sheet')
      await dialog.waitFor()
      const images = dialog.locator('img')
      assert.equal(await images.count(), 2)
      const links = await images.evaluateAll(async (photos) =>
        Promise.all(
          photos.map(async (img) => {
            if (!(img instanceof HTMLImageElement)) throw new Error('Expected an image element')
            await img.decode()
            return img.getAttribute('src')
          }),
        ),
      )
      assert.deepEqual(links.sort(), Object.values(required(sheet.facesByUrl)).sort())
      if (sheet.material === 'mould' && sheet.stock)
        await dialog.locator('canvas[data-ready="true"]').waitFor()
      await dialog.getByRole('button', { name: '两倍放大' }).click()
      if (sheet.areas[0] === 'flash') await page.screenshot({ path: join(dir, id + '-print.png') })
      await dialog.getByRole('button', { name: '关闭丝印对照' }).click()
      sheets++
    }
  }
  console.log('Checked offline microscopy layers', layers, 'and physical markings', sheets)
}
