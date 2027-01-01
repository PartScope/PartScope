import { z } from 'zod'
import { required } from './assertions.ts'
import type { Page, Locator, Browser, Response } from 'playwright-core'
// Isolated browser acceptance run. A virtual specimen is the only model that
// can be stamped by this script. It does not accept a live workspace path.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { writeFileSync, readFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { unzipSync } from 'fflate'
import { boot } from '../server.ts'
import { policy } from '../rules/contract.ts'
import { temporary } from './support.ts'
import { sha } from '../engine/util.ts'
import { verifyVersion } from '../engine/publish.ts'
import sharp from 'sharp'
const box = temporary('acceptance')
const report = resolve(process.env.PARTSCOPE_QA_DIR || join(box.dir, 'results'))
mkdirSync(report, { recursive: true })
const server = await boot({ port: 0, dir: join(box.dir, 'private'), loadExamples: true, verbose: true })
let browser: Browser | undefined, page: Page | undefined
const fail: string[] = [],
  shots: { id: string; digest: string; width: number; height: number }[] = [],
  events: string[] = [],
  extra: string[] = []
const snap = async (key: string, p = page) =>
  required(p).screenshot({ path: join(report, key + '.png'), animations: 'disabled' })
function observe(p: Page) {
  p.on('pageerror', (e) => fail.push(e.message.slice(0, 280)))
  p.on('response', (r) => {
    if (r.status() >= 400) fail.push('HTTP ' + r.status() + ' ' + r.url().slice(0, 135))
  })
  p.on('console', (m) => {
    if (m.type() === 'error') fail.push(m.text().slice(0, 280))
  })
  p.on('request', (r) => {
    if (!r.url().startsWith(server.url + '/') && !/^(data:|blob:)/.test(r.url()))
      extra.push(r.url().slice(0, 160))
  })
  p.setDefaultTimeout(28000)
}
const go = async (tab: string, id = 'ps-04') => {
  assert.ok(page != null)
  await page.goto(server.url + '/#' + id + '/' + tab)
  await page.locator('.application .workspace').waitFor()
}
const btn = (name: string, p: Page | Locator | undefined = page) =>
  required(p).getByRole('button', { name, exact: true })
async function slider(range: Locator, pos: number) {
  const b = await range.boundingBox()
  assert.ok(b != null)
  await range.click({ position: { x: b.width * pos, y: b.height / 2 } })
}
async function download(link: Locator) {
  const [item] = await Promise.all([required(page).waitForEvent('download'), link.click()])
  return readFileSync(await item.path())
}
const mark = (msg: string) => {
  events.push(msg)
  console.log('✓', msg)
}
const findText = (p: Page, t: string) => p.getByText(t, { exact: true }).first()
try {
  browser = await chromium.launch({
    channel: process.env.PS_BROWSER || 'chrome',
    args: ['--enable-gpu', '--use-angle=d3d11', '--force_high_performance_gpu'],
  })
  page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1520, height: 900 },
    reducedMotion: 'reduce',
    acceptDownloads: true,
  })
  observe(page)
  await go('model')
  await page.locator('button[aria-label="导出 PNG"]:enabled').waitFor()
  assert.match(required(await page.locator('.lensTag').textContent()), /HDR/)
  await snap('01-model')
  await btn('特写 U2').click()
  await page.locator('.meshList>div.on').waitFor()
  assert.match(required(await page.locator('.mapRibbon b').textContent()), /背面/)
  await btn('隐藏').click()
  await page.locator('.meshList>div.muted').waitFor()
  await btn('显示全部').click()
  await btn('重置视图').click()
  await slider(page.getByLabel('分解程度'), 0.68)
  await page.locator('.views button').filter({ hasText: '分解' }).click()
  const exploded = await download(btn('导出 PNG'))
  const info = await sharp(exploded).metadata()
  assert.ok(info.width >= 850 && info.height >= 360)
  writeFileSync(join(report, '02-exploded.png'), exploded)
  await btn('摄影设置').click()
  await page.getByLabel('浅色影棚').check()
  await page.locator('.studioSurface.paperMode').waitFor()
  await btn('重置').click()
  await btn('摄影设置').click()
  await btn('重置视图').click()
  const canvas = page.locator('canvas.studio3d'),
    bounds = await canvas.boundingBox()
  assert.ok(bounds != null)
  await page.mouse.move(bounds.x + bounds.width * 0.45, bounds.y + bounds.height * 0.4)
  await page.mouse.down()
  await page.mouse.move(bounds.x + bounds.width * 0.55, bounds.y + bounds.height * 0.51, { steps: 10 })
  await page.mouse.up()
  await btn('重置视图').click()
  await canvas.click({ position: { x: bounds.width * 0.5, y: bounds.height * 0.5 } })
  await page.locator('.meshList>div.on').waitFor()
  mark('Real GLB, HDR, drag, ray selection, reverse-side closeup, visibility and exploded PNG')
  await btn('开始逐视角对照').click()
  await page.locator('.compareThumb:enabled').waitFor()
  await page.locator('.compareThumb').click()
  await page.locator('.wipe img').last().waitFor()
  await slider(page.getByLabel('参考与模型分割位置'), 0.35)
  await snap('03-wipe')
  await btn('并排查看').click()
  await page.locator('.wipe.pair').waitFor()
  await snap('04-pair')
  await btn('关闭').click()
  await page.getByPlaceholder('姓名或代号').fill('PS–04 自动演练')
  for (const [k, title] of Object.entries(policy.comparisons)) {
    await page.locator('#check-' + k + '.on').waitFor()
    await page
      .getByPlaceholder('核对结构、比例、材料和动作反馈')
      .fill(title + ' · 夹具回归，仅测试记录与截图保存')
    const [res]: [Response, void] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/ps-04/compare') && r.request().method() === 'POST'),
      btn('通过并保存此视角').click(),
    ])
    const response: unknown = await res.json()
    assert.equal(res.status(), 200, z.object({ error: z.string().optional() }).parse(response).error)
    const digest = required(
      z
        .object({ doc: z.object({ comparisons: z.record(z.string(), z.object({ image: z.string() })) }) })
        .parse(response).doc.comparisons[k],
    ).image
    const bytes = server.lib.get(digest)
    writeFileSync(join(report, 'view-' + k + '.webp'), bytes)
    const metrics = await sharp(bytes).metadata()
    shots.push({ id: k, digest, width: metrics.width, height: metrics.height })
    mark('Rendered and stored ' + k)
  }
  assert.equal(new Set(shots.map((q) => q.digest)).size, 8)
  await findText(page, '8 / 8').waitFor()
  await btn('查看交付检查').click()
  await page.locator('.releaseChecks').waitFor()
  assert.equal(await page.locator('.releaseChecks input').count(), Object.keys(policy.reviews).length)
  assert.ok(await btn('签核演练结果').isDisabled())
  for (const item of await page.locator('.releaseChecks input').all()) await item.check()
  await page.getByPlaceholder('姓名或代号').fill('PS–04 自动演练')
  await page.getByPlaceholder(/记录本版核对范围/).fill('仅自动化验收工具流程。合成样本不代表商品实物验收。')
  await btn('签核演练结果').click()
  await btn('生成版本').click()
  await page.locator('.releaseRow').waitFor()
  await btn('校验').click()
  await page.getByRole('button', { name: /份文件一致/ }).waitFor()
  await snap('05-published')
  const zip = await download(btn('下载 ZIP'))
  const files = unzipSync(zip)
  const manifest = z
    .object({ sandbox: z.boolean(), files: z.record(z.string(), z.object({ sha256: z.string() })) })
    .parse(JSON.parse(Buffer.from(required(files['checksums.json'])).toString()))
  assert.equal(manifest.sandbox, true)
  for (const [k, x] of Object.entries(manifest.files)) assert.equal(sha(required(files[k])), x.sha256)
  assert.equal(verifyVersion(server.lib, 'ps-04', '1.0.0').count, Object.keys(files).length - 1)
  writeFileSync(join(report, 'PS04-demonstration.zip'), zip)
  mark('Local signature, self-contained ZIP, per-file checksums, no product activation')
  const [pub] = await Promise.all([
    page.waitForEvent('popup'),
    page.getByRole('link', { name: /预览/ }).click(),
  ])
  observe(pub)
  await pub.locator('#display canvas').waitFor()
  await pub.locator('#feedback').waitFor({ state: 'hidden' })
  await pub.waitForTimeout(1300)
  await snap('06-viewer', pub)
  await pub.locator('#parts button').filter({ hasText: 'U1' }).click()
  await pub.locator('#now h2').waitFor()
  await pub.locator('#focus').click()
  await pub.locator('#tools .current').filter({ hasText: '特写' }).waitFor()
  await pub.locator('#reset').click()
  await pub.locator('#tools button').filter({ hasText: '分解' }).click()
  assert.equal(await pub.locator('#range').inputValue(), '1')
  await pub.setViewportSize({ width: 390, height: 844 })
  await pub.waitForTimeout(1150)
  await snap('07-viewer-mobile', pub)
  await btn('离线保存', pub).click()
  await btn('可离线查看', pub).waitFor()
  const context = pub.context()
  try {
    await context.setOffline(true)
    await pub.reload({ waitUntil: 'load' })
    await pub.locator('#display canvas').waitFor()
    await pub.locator('#feedback').waitFor({ state: 'hidden' })
    await btn('可离线查看', pub).waitFor()
    await pub.locator('#parts button').filter({ hasText: 'U1' }).click()
    await pub.locator('#now h2').waitFor()
    await snap('13-offline', pub)
    mark('Public model, HDR and UI restored offline from a version-scoped cache')
  } finally {
    await context.setOffline(false)
  }
  await pub.close()
  mark('Viewer boot and selection at a versioned subpath, desktop and mobile')
  await go('board')
  await page.getByPlaceholder('位号、料号或网名').fill('U1')
  await page.getByPlaceholder('位号、料号或网名').press('Enter')
  await page.locator('.cancelFocus').waitFor()
  await snap('08-points')
  await go('board/DATA_0')
  await btn('在三维模型上核对').click()
  const layer = page.locator('.traceOverlay')
  await layer.waitFor()
  await page.locator('button[aria-label="导出 PNG"]:enabled').waitFor()
  assert.match(required(await layer.getAttribute('aria-label')), /DATA_0/)
  await page.getByText(/12 个焊盘.*9 段铜线/).waitFor()
  await page.waitForFunction(() => {
    const c = document.querySelector<HTMLCanvasElement>('.traceOverlay')
    return c && c.width > 550 && c.height > 250
  })
  await snap('12-net')
  const faces = page.getByRole('group', { name: '投影面' })
  await btn('背面', faces).click()
  assert.equal(await btn('背面', faces).getAttribute('aria-pressed'), 'true')
  await btn('关闭网络核对').click()
  await layer.waitFor({ state: 'hidden' })
  mark('Point file to GLB trace overlay, face filtering and exit')
  await go('bom/inventory')
  await page.locator('.ledgerRows').waitFor()
  await page.keyboard.press('Escape')
  const order = unzipSync(await download(btn('导出 Blender 工单')))
  assert.ok(order['partscope.py'])
  assert.equal(
    z
      .object({ parts: z.array(z.unknown()) })
      .parse(JSON.parse(Buffer.from(required(order['work-order.json'])).toString())).parts.length,
    18,
  )
  await go('align')
  await page.locator('canvas').first().waitFor()
  await snap('09-align')
  mark('Point search, designator audit, alignment and Blender work order')
  await go('board', 'rog')
  await page
    .getByRole('button', { name: /导入已取得的文件/ })
    .first()
    .click()
  await page.locator('dialog[open]').waitFor()
  assert.ok(
    await page
      .locator('dialog input')
      .evaluateAll((list) =>
        list.some((x) => x instanceof HTMLInputElement && x.value === '60MB1IB0-MB0A01'),
      ),
  )
  await page.keyboard.press('Escape')
  await btn('新建项目').click()
  await page.getByLabel('完整型号').fill('Workshop local import test')
  await btn('建立项目').click()
  await page.locator('.breadcrumb b').filter({ hasText: 'Workshop local import test' }).waitFor()
  await page.locator('.stepTabs a').nth(1).click()
  await btn('导入资料').click()
  const d = page.locator('dialog[open]')
  await d.locator('input[type=file]').setInputFiles({
    name: 'example.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('型号: Test1\nUSB4: 2 x 40Gbps'),
  })
  await snap('10-intake')
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await go('board')
  await btn('打开检查器').click()
  await page.locator('.inspector').waitFor()
  await btn('收起检查器').click()
  await btn('打开目录').click()
  await page.locator('.rail').waitFor()
  await btn('收起目录').click()
  await snap('11-points-mobile')
  mark('Prefilled archive import, new project, local file choice and responsive drawers')
  assert.deepEqual(fail, [])
  assert.deepEqual(extra, [])
  writeFileSync(
    join(report, 'browser.json'),
    JSON.stringify(
      { shots, events, version: browser.version(), errors: fail, externalRequests: extra, zip: sha(zip) },
      null,
      2,
    ),
  )
  console.log('Browser acceptance complete')
} catch (e) {
  if (page && !page.isClosed()) {
    await snap('failure').catch(() => {})
    console.log(
      'Location',
      page.url(),
      'Alerts',
      await page
        .locator('.toast,.stageStatus,[role=alert]')
        .allTextContents()
        .catch(() => []),
    )
  }
  console.log('Related errors', fail.slice(0, 6))
  throw e
} finally {
  await browser?.close()
  await server.close()
  box.dispose()
}
