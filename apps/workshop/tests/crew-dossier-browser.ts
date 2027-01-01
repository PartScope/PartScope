import { taskFor } from '../engine/crew/plan.ts'
import { sampleOrder } from './crew-fixtures.ts'
// Exercise both pre-model outcomes independently of an accepted model.
// Nothing is written into a real order or exported as a product.
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright-core'
import { unzipSync } from 'fflate'
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { pinCheckpoint, readCheckpoint } from '../engine/crew/checkpoint.ts'
import { exportStage } from '../engine/crew/stage-download.ts'
import { temporary, demo } from './support.ts'
const tmp = temporary(),
  s = await demo()
const lib = new Library(tmp.dir)
const br = await chromium.launch({ channel: 'chrome' })
try {
  new Orders(lib)
  const ctx = await br.newContext({
    locale: 'zh-CN',
    offline: true,
    acceptDownloads: true,
    viewport: { width: 1180, height: 760 },
  })
  const page = await ctx.newPage(),
    errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  for (const hasEvidence of [false, true]) {
    const id = hasEvidence ? s.id : '',
      job = sampleOrder(id, {
        workflow: 3,
        key: 'dossier-' + (hasEvidence ? 'one' : 'two'),
        tasks: {
          identify: {
            ...taskFor('identify'),
            state: 'blocked',
            issues: ['测试用待确认事项'],
            role: 'identify',
          },
        },
        feedback: [],
        query: 'PS-04 isolated test',
      })
    if (hasEvidence) {
      const { doc } = s.lib.read(id)
      doc.model = null
      for (const src of doc.sources.filter((q) => q.format === 'image' && q.role === 'drawing')) {
        src.role = 'photo'
        src.display ??= src.hash
        for (const digest of new Set([src.hash, src.display])) lib.put(s.lib.get(digest))
      }
      lib.commit(doc, 0, 'test-only evidence')
    }
    const header = pinCheckpoint(lib, job),
      data = readCheckpoint(lib, job)
    assert.equal(data.asset, null)
    const files = unzipSync(await exportStage(lib, data, header.token))
    const path = join(tmp.dir, job.key + '.html')
    assert.ok(files['index.html'] != null)
    writeFileSync(path, files['index.html'])
    await page.goto(pathToFileURL(path).href)
    assert.equal(await page.locator('#save,canvas').count(), 0)
    if (hasEvidence) {
      const gallery = page.locator('.proof-photos')
      assert(await gallery.isVisible())
      await gallery.locator('button').last().click()
      assert(
        await gallery.locator('figure:not([hidden]) img').evaluate(async (img) => {
          if (!(img instanceof HTMLImageElement)) throw Error('Expected gallery image')
          await img.decode()
          return !!img.naturalWidth
        }),
      )
    } else {
      assert(await page.locator('#state').isVisible())
      assert.equal(await page.locator('.proof-photos').count(), 0)
    }
    await page.locator('[data-section=pending]').click()
    assert.match(await page.locator('[data-panel=pending]').innerText(), /测试用待确认事项/)
    const download = page.waitForEvent('download')
    await page.locator('#json').click()
    assert.equal((await download).suggestedFilename(), (id || 'work') + '.json')
    console.log('no GLB ·', hasEvidence ? 'reference viewer' : 'manifest only', 'ok')
  }
  assert.deepEqual(errors, [])
} finally {
  await br.close()
  s.dispose()
  lib.close()
  tmp.dispose()
}
