import { required } from './assertions.ts'
import fs from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { unzipSync } from 'fflate'
import { chromium } from 'playwright-core'
import { sha } from '../engine/util.ts'
import assert from 'node:assert/strict'
assert.ok(process.argv[2] != null)
const dir = resolve(process.argv[2]),
  home = resolve('../qa/verify-combined')
const verify = (lines: string, load: (name: string) => Uint8Array) => {
  for (const row of lines.trim().split('\n')) {
    const [fingerprint, name] = row.split('  ')
    assert.ok(name != null)
    assert.match(name, /^([A-Za-z0-9_-]+\/)?[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/)
    assert.equal(sha(load(name)), fingerprint)
  }
}
verify(fs.readFileSync(join(dir, 'PartScope-checksums.sha256'), 'utf8'), (name) =>
  fs.readFileSync(join(dir, name)),
)
const files = unzipSync(fs.readFileSync(join(dir, 'PartScope-5-stages.zip')))
verify(Buffer.from(required(files['checksums.sha256'])).toString(), (name) => required(files[name]))
for (const [name, bytes] of Object.entries(files)) {
  assert.match(name, /^([A-Za-z0-9_-]+\/)?[A-Za-z0-9_-]+\.[A-Za-z0-9]+$/)
  const out = join(home, name)
  fs.mkdirSync(dirname(out), { recursive: true })
  fs.writeFileSync(out, bytes)
}
const br = await chromium.launch({ channel: 'chrome' })
try {
  const ctx = await br.newContext({
    locale: 'zh-CN',
    offline: true,
    viewport: { width: 1350, height: 970 },
    reducedMotion: 'reduce',
  })
  const page = await ctx.newPage(),
    errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  const entry = pathToFileURL(join(home, 'index.html')).href
  await page.goto(entry)
  for (const width of [1350, 980, 790, 390, 320]) {
    await page.setViewportSize({ width, height: 970 })
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    assert(!/NaN|undefined/.test(await page.locator('body').innerText()))
    if (width === 1350 || width === 390)
      await page.screenshot({ path: resolve('../qa/materials/workshop-audit-' + width + '.png') })
    assert.equal(await page.locator('.product').count(), 5)
    assert.equal(
      await page
        .locator('tfoot td')
        .allTextContents()
        .then((r) => r.slice(1, 8).join('/')),
      '250/52/18/34/28/56/10',
    )
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  const links = await page.locator('a.open').evaluateAll((n) =>
    n.map((a) => {
      if (!(a instanceof HTMLAnchorElement)) throw Error('Expected link')
      return a.href
    }),
  )
  for (const link of links) {
    const id = link.split('/').at(-2)
    await page.goto(link, { timeout: 60000 })
    await page.locator('#scene[data-ready=true]').waitFor({ timeout: 45000 })
    assert.equal(await page.locator('#record').evaluate((n) => JSON.parse(n.textContent).id), id)
    assert.equal(await page.locator('.proof-photos figure').count(), 4)
    console.log(id, 'from bundle ok')
  }
  await page.goto(pathToFileURL(join(dir, 'PartScope-Workflow-Audit.html')).href)
  for (const name of await page
    .locator('a[download]')
    .evaluateAll((list) => list.map((a) => a.getAttribute('href'))))
    assert(fs.existsSync(join(dir, required(name))))
  assert.deepEqual(errors, [])
  console.log(Object.keys(files).length, 'entries, combined offline report and links verified')
} finally {
  await br.close()
}
