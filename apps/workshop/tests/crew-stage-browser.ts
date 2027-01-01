import { required } from './assertions.ts'
import { z } from 'zod'
import fs from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const [dir, ...items] = process.argv.slice(2)
const out = resolve('../qa/checkpoints')
fs.mkdirSync(out, { recursive: true })
const br = await chromium.launch({ channel: 'chrome' })
try {
  for (const id of items) {
    assert.ok(dir != null)
    const files = unzipSync(fs.readFileSync(resolve(dir, id + '-stage.zip')))
    assert.equal(files['checksums.sha256'], undefined)
    assert.equal(Buffer.from(required(files['model.glb'])).toString('ascii', 0, 4), 'glTF')
    const filename = join(out, id + '.html'),
      info = z
        .object({
          asset: z.object({ components: z.array(z.object({ id: z.string() })), rev: z.number() }),
          pending: z.array(z.object({ part: z.string().nullish() })),
          sources: z.array(z.unknown()),
          facts: z.array(z.unknown()),
          level: z.string(),
        })
        .parse(JSON.parse(Buffer.from(required(files['record.json'])).toString()))
    assert.ok(files['index.html'] != null)
    fs.writeFileSync(filename, files['index.html'])
    const ctx = await br.newContext({
        locale: 'zh-CN',
        offline: true,
        acceptDownloads: true,
        viewport: { width: 1430, height: 860 },
        reducedMotion: 'reduce',
      }),
      page = await ctx.newPage(),
      errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text().slice(0, 150))
    })
    page.setDefaultTimeout(30000)
    try {
      await page.goto(pathToFileURL(filename).href, { timeout: 60000 })
      await page.locator('#scene[data-ready=true]').waitFor({ timeout: 50000 })
      await page.waitForTimeout(800)
      await page.screenshot({ path: resolve('../qa/materials/stage-' + id + '.png') })
      assert(files['references.csv'])
      await page.locator('[data-panel=overview] [data-gallery]').click()
      const photos = page.locator('[data-photo]')
      assert((await photos.count()) >= 1)
      for (let i = 0; i < (await photos.count()); i++) {
        await photos.nth(i).click()
        assert(
          await page.locator('[data-pic="' + i + '"] img').evaluate(async (el) => {
            if (!(el instanceof HTMLImageElement)) throw Error('Expected source image')
            await el.decode()
            return el.naturalWidth >= 200 && el.getBoundingClientRect().height > 85
          }),
        )
      }
      if (id === 'edition-20') await page.screenshot({ path: resolve('../qa/materials/stage-photo.png') })
      await page.locator('#return-model').click()
      await page.locator('[data-section=parts]').click()
      const items = page.locator('.inventory .part')
      assert.equal(await items.count(), info.asset.components.length)
      assert.equal(await page.locator('.inventory .part:enabled').count(), info.asset.components.length)
      await page.locator('#find-part').fill(required(info.asset.components.at(-1)).id)
      await items.last().click()
      assert.equal(
        await page.locator('#scene').getAttribute('data-part'),
        required(info.asset.components.at(-1)).id,
      )
      await page.locator('#isolate').click()
      assert.equal(await page.locator('#scene').getAttribute('data-mode'), 'assembly')
      await page.locator('#reset').click()
      await page.locator('[data-pose=back]').click()
      await page.locator('[data-scale=".8"]').click()
      await page.locator('[data-section=pending]').click()
      assert.equal(await page.locator('.finding').count(), info.pending.length)
      const known = new Set(info.asset.components.map((q) => q.id))
      const targets = info.pending.map((q) => q.part).filter((id) => id && known.has(id))
      assert.deepEqual(
        await page.locator('[data-locate]').evaluateAll((els) => els.map((el) => el.dataset.locate)),
        targets,
      )
      if (targets.length) {
        const locate = page.locator('[data-locate]').first()
        await locate.click()
        assert.equal(await page.locator('#scene').getAttribute('data-part'), targets[0])
        assert.equal(await page.locator('#scene').getAttribute('data-mode'), 'part')
        await page.waitForTimeout(320)
        if (['edition-20', 'tachyon-ice'].includes(id))
          await page.screenshot({ path: resolve('../qa/materials/inspect-' + id + '.png') })
        await page.locator('#isolate').click()
        assert.equal(await page.locator('#scene').getAttribute('data-mode'), 'assembly')
        await page.locator('[data-pose=side]').click()
        await page.waitForTimeout(290)
        if (id === 'edition-20')
          await page.screenshot({ path: resolve('../qa/materials/inside-' + id + '.png') })
        await page.locator('#unfocus').click()
        assert.equal(await page.locator('#scene').getAttribute('data-part'), null)
        assert.equal(await locate.getAttribute('aria-pressed'), 'false')
        await page.locator('[data-locate]').last().click()
        assert.equal(await page.locator('#scene').getAttribute('data-part'), targets.at(-1))
        await page.locator('#reset').click()
        assert.equal(await page.locator('#scene').getAttribute('data-part'), null)
      }
      await page.locator('[data-section=sources]').click()
      assert.equal(await page.locator('.source').count(), info.sources.length)
      await page.locator('[data-section=facts]').click()
      assert.equal(await page.locator('.fact').count(), info.facts.length)
      await page.locator('[data-section=overview]').click()
      const saving = page.waitForEvent('download', { timeout: 40000 })
      await page.locator('#save').click()
      const file = await (await saving).path()
      assert.deepEqual(fs.readFileSync(file), Buffer.from(required(files['model.glb'])))
      await page.setViewportSize({ width: 390, height: 843 })
      await page.locator('#reset').click()
      await page.waitForTimeout(450)
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      await page.screenshot({ path: resolve('../qa/materials/stage-' + id + '-mobile.png') })
      if (targets.length) {
        await page.locator('[data-section=pending]').click()
        await page.locator('[data-locate]').first().click()
        await page.waitForTimeout(390)
        assert(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              (document.querySelector('#focus')?.getBoundingClientRect().right ?? Infinity) <= innerWidth,
          ),
        )
        if (id === 'tachyon-ice')
          await page.screenshot({ path: resolve('../qa/materials/inspect-mobile.png') })
        await page.locator('#reset').click()
      }
      assert.deepEqual(errors, [])
      console.log('ok', id, info.asset.rev, info.asset.components.length, info.level, 'verified offline')
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      console.error(
        id,
        await page
          .locator('#state')
          .innerText()
          .catch(() => ''),
        e.message.slice(0, 330),
        errors.slice(0, 4),
      )
      process.exitCode = 1
    } finally {
      await ctx.close()
    }
  }
} finally {
  await br.close()
}
