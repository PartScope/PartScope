// Run against a studio build. Reuse the job link the queue actually offers.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { names } from '@partscope/fit/inventory'
import { localKey } from '@partscope/fit/selection'
const base = process.env.PS_URL || 'http://127.0.0.1:5230/'
const id = names.t1,
  crew = '#workshop/crew/'
const br = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
try {
  const p = await br.newPage({ viewport: { width: 1480, height: 868 }, reducedMotion: 'reduce' })
  const errors: string[] = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.status() + ' ' + r.url())
  })
  p.setDefaultTimeout(15000)
  const button = (name: string) => p.getByRole('button', { name, exact: true }).first()
  const row = p.locator('.sd-queue a[aria-current=page]').filter({ hasText: 'T1 Reference' })
  const catalog = async () => {
    await button('硬件图鉴').click()
    await p.waitForURL(base + '#' + id)
    await p.locator('.caseEntry').waitFor()
  }
  await p.goto(base + crew + id)
  await row.waitFor()
  const job = await row.getAttribute('href')
  assert.ok(job != null)
  assert.match(job, /#workshop\/crew\/skill-[a-f0-9]+$/)
  await row.click()
  await p.waitForURL(new URL(job, base).href)
  await p.reload()
  await row.waitFor()
  await catalog()
  await button('自动建模队列').click()
  await row.waitFor()
  assert.equal(p.url(), base + crew + id)
  await p.goto(base + '#live/' + id + '/trial')
  await button('整机试装').waitFor()
  await button('自动建模队列').click()
  await row.waitFor()
  assert.equal(p.url(), base + crew + id)
  await catalog()
  assert.equal(await p.evaluate((k) => localStorage.getItem(k), localKey), null)
  assert.deepEqual(errors, [])
  console.log({ base, id, byProduct: true, byJob: true, fromCatalog: true, fromTrial: true, errors })
} finally {
  await br.close()
}
