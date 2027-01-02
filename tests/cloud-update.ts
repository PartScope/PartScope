// SPDX-License-Identifier: AGPL-3.0-only
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import type { Browser } from 'playwright-core'
import { publicServer } from '../tools/static-server.ts'

// Simulate a rollout under a subdirectory. The first worker deliberately stays in
// control so the previous cache-first navigation bug cannot pass by racing activation.
export async function checkCloudUpdate(browser: Browser, root: string) {
  const prefix = '/upgrade/'
  const files = await publicServer(root, prefix)
  const { generation }: { generation: string } = JSON.parse(
    await readFile(join(root, 'release.json'), 'utf8'),
  )
  const html = await readFile(join(root, 'index.html'), 'utf8')
  assert.match(generation, /^[a-f0-9]{18}$/)
  let live = generation
  const server = createServer((req, res) => {
    const path = req.url?.split('?')[0]
    if (path === prefix + 'release.json')
      return res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ generation: live }))
    if (path === prefix)
      return res
        .writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
        .end(html.replace(generation, live))
    if (path === prefix + 'api/community')
      return res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end('{"topics":[],"receipts":[],"activity":[]}')
    files.emit('request', req, res)
  })
  const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 360, height: 750 } })
  try {
    await new Promise<void>((ok) => server.listen(0, '127.0.0.1', ok))
    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    const url = 'http://127.0.0.1:' + address.port + prefix + '?lang=zh-CN#community'
    const page = await context.newPage()
    const version = page.locator('meta[name="partscope-release"]')
    const prompt = page.locator('.psUpdate')
    await page.goto(url)
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    assert.equal(await version.getAttribute('content'), generation)
    assert.equal(await prompt.count(), 0)
    assert.equal(
      await page.evaluate(async () => !!(await caches.match(new URL('./release.json', location.href)))),
      false,
    )
    await page.getByRole('button', { name: '申请收录', exact: true }).first().click()
    const draft = page.getByRole('textbox', { name: '品牌和型号', exact: true })
    await draft.fill('Unsubmitted draft')
    live = 'a'.repeat(18)
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await prompt.waitFor({ state: 'attached' })
    assert.equal(await prompt.isVisible(), false)
    assert.equal(await draft.inputValue(), 'Unsubmitted draft')
    await page.getByRole('button', { name: '关闭窗口' }).click()
    await page.getByRole('button', { name: '稍后', exact: true }).click()
    assert.equal(await prompt.count(), 0)
    assert.equal(await version.getAttribute('content'), generation)
    await page.reload({ waitUntil: 'domcontentloaded' })
    assert.equal(await version.getAttribute('content'), live)
    assert.equal(page.url(), url)
    await page.locator('h1').first().waitFor()
    live = 'b'.repeat(18)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))
    const refresh = page.getByRole('button', { name: '立即更新', exact: true })
    await refresh.focus()
    await Promise.all([page.waitForEvent('domcontentloaded'), page.keyboard.press('Enter')])
    assert.equal(await version.getAttribute('content'), live)
    assert.equal(page.url(), url)
    assert.equal(await prompt.count(), 0)
    console.log('Verified live update, draft protection, single reload and route preservation')
  } finally {
    await context.close()
    server.close()
  }
}
