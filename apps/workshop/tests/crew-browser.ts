import type { AstraChat } from '../engine/astra.ts'
import { z } from 'zod'
import { required } from './assertions.ts'
import type { Browser } from 'playwright-core'
import type { Feedback, JobAssignment } from '../engine/crew/types.ts'
// Smoke test a fully disposable browser and local data set. A stub runner
// records the actual screenshot and never opens an AI account or signs.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { boot } from '../server.ts'
import { Orders } from '../engine/crew/store.ts'
import {
  confirmStart,
  startPictures,
  readAttachments,
  attachments,
  messageRow,
} from '../engine/crew/inbox.ts'
import { demo } from './support.ts'
const test = await demo()
const temporaryUI = process.argv.includes('--source')
const dir = temporaryUI ? resolve(test.dir, 'shots') : resolve('../qa/materials')
mkdirSync(dir, { recursive: true })
const calls: { role: string; feedback: Feedback[]; images: Uint8Array[] }[] = [],
  errors: string[] = []
const replies: { body: { preview?: unknown }; images?: Uint8Array[] }[] = []
const dialogue: AstraChat = async ({ mode, prompt, images }) => {
  assert.equal(mode, 'dialogue')
  replies.push({ body: z.object({ preview: z.unknown() }).parse(JSON.parse(prompt)), images })
  return '临时工单对话已记录意见。'
}
const held = async (ctx: JobAssignment) => {
  calls.push({ role: ctx.role, feedback: ctx.feedback, images: startPictures(ctx) })
  confirmStart(ctx)
  if (ctx.role !== 'model') return { ok: true, issues: [], message: '临时流程检查' }
  return { ok: false, issues: ['临时测试，保留当前工序'], metrics: { retryable: false } }
}
const { doc, id, lib } = test
const initial = lib.commit({ ...doc, sandbox: false }, required(lib.head(id)).rev, '只在本次临时库内演练工单')
const store = new Orders(lib)
const ticket = store.enqueue({ id, query: 'PS04 · 阻塞检查' })
ticket.state = 'blocked'
for (const t of Object.values(ticket.tasks)) {
  t.state = 'done'
  t.attempts = 1
  t.session = t.role + '-test'
  if (t.role === 'annotate') {
    t.state = 'blocked'
    t.metrics = { code: 'STALE_CELL' }
    t.issues = ['生产依据发生变化，需先重新建立独立副本']
  }
  if (['stock', 'model', 'inspection', 'visual', 'handoff'].includes(t.role)) t.state = 'queued'
}
store.save(ticket, true)
let browser: Browser | undefined, app: Awaited<ReturnType<typeof boot>> | undefined
const original = process.env.PS_PORTAL_DIR
try {
  if (temporaryUI) {
    // Build an isolated copy in this disposable library when the installed
    // portal is in use. Keep both the public build and original data untouched.
    const { build } = await import('vite')
    const station = resolve('../web'),
      outDir = resolve(test.dir, 'portal')
    await build({
      root: station,
      mode: 'studio',
      configFile: false,
      publicDir: false,
      envFile: false,
      logLevel: 'error',
      resolve: {
        dedupe: ['react', 'react-dom', 'three', 'lucide-react'],
        alias: { '@partscope/workshop': resolve('ui/Embedded.tsx') },
      },
      build: { outDir, emptyOutDir: false, reportCompressedSize: false },
    })
    for (const name of [
      'manifest.webmanifest',
      'mark.svg',
      'icon192.png',
      'icon512.png',
      'assets/studio.hdr',
    ]) {
      copyFileSync(resolve(station, 'public', name), resolve(outDir, name))
    }
    writeFileSync(resolve(outDir, 'sw.js'), '// Disposable test window only')
    process.env.PS_PORTAL_DIR = outDir
  }
  app = await boot({
    dir: test.dir,
    port: 0,
    loadExamples: false,
    portal: true,
    crewOptions: { execute: held, dialogue, views: false },
  })
  browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport: { width: 1440, height: 960 },
    reducedMotion: 'reduce',
  })
  const shot = async (name: string) => {
    const image = await page.screenshot({ path: resolve(dir, name + '.png') })
    if (temporaryUI && process.argv.includes('--inspect'))
      console.log(
        'SCREEN ' + name + ' ' + (await page.screenshot({ type: 'jpeg', quality: 74 })).toString('base64'),
      )
    return image
  }
  const posts: { path: string; type: string | undefined }[] = []
  page.on('request', (req) => {
    if (req.method() !== 'POST') return
    const path = new URL(req.url()).pathname
    if (!path.endsWith('/chat') && !path.endsWith('/feedback')) return
    posts.push({ path, type: req.headers()['content-type'] })
  })
  const hit = async (el: string) => page.locator(el).first().click()
  page.setDefaultTimeout(13000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text().slice(0, 135))
  })
  await page.goto(app.url + '/#workshop/crew/' + ticket.key)
  await page.getByText('同步副本并重试').waitFor()
  await shot('repair-before')
  await page.getByText('同步副本并重试').click()
  await page.getByText('重试此工序', { exact: true }).waitFor()
  assert.deepEqual(
    calls.map((q) => q.role),
    ['verify', 'annotate', 'stock', 'model'],
  )
  await page.goto(app.url + '/#live/' + id)
  await page.locator('.live-camera[data-ready=true]').waitFor()
  await hit('.live-view-pills button:has-text("正面")')
  await page.waitForTimeout(460)
  const c = await page.locator('.live-camera canvas').first().boundingBox()
  assert.ok(c != null)
  await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2)
  // A pick now opens the part close-up. Use the finder as an explicit
  // fallback if a mechanical through-hole happens to lie under the pointer.
  if (!(await page.locator('.lp-picked').count())) {
    await hit('.lp-open')
    await hit('.lp-list button')
  }
  const selected = await page.locator('.lp-picked').getAttribute('data-part')
  await hit('.live-issue')
  await page.locator('.ir-field img[src]').waitFor()
  await page.locator('.ir-field').click({ position: { x: 118, y: 106 } })
  await page.locator('.ir-dialog select').selectOption('model')
  const requestNote = '请核对标记处的螺丝孔和保护间隙。'
  await page.locator('.ir-dialog textarea').fill(requestNote)
  assert.match(required(await page.locator('.ir-intent').textContent()), /重开/)
  await shot('feedback-form')
  await page.setViewportSize({ width: 390, height: 840 })
  await page.locator('.ir-dialog textarea').waitFor()
  await shot('feedback-form-mobile')
  assert(await page.locator('.ir-dialog').evaluate((d) => d.clientWidth >= d.scrollWidth - 1))
  await page.setViewportSize({ width: 320, height: 685 })
  assert(await page.locator('.ir-dialog').evaluate((d) => d.clientWidth >= d.scrollWidth - 1))
  assert(
    (await page.locator('.ir-dialog .ir-ok').evaluate((b) => parseFloat(getComputedStyle(b).fontSize))) >= 12,
  )
  await page.setViewportSize({ width: 1440, height: 960 })
  await hit('.ir-ok')
  await page.locator('.ir-receipt,.ir-dialog [role=alert]').first().waitFor()
  assert.equal(
    await page.locator('.ir-dialog [role=alert]').count(),
    0,
    await page.locator('.ir-body').innerText(),
  )
  assert.equal(await page.locator('.ir-receipt').getAttribute('data-delivery'), 'queued')
  assert.match(await page.locator('.ir-receipt').innerText(), /等待工位接收/)
  assert.equal(posts.length, 1)
  assert.ok(posts[0] != null)
  assert.equal(posts[0].path, '/api/crew/' + ticket.key + '/chat')
  assert.equal(posts[0].type, 'application/octet-stream')
  await hit('.ir-receipt a')
  await page.locator('.cc-questionText').first().click()
  const posted = page.locator('.cc-mine').filter({ hasText: requestNote })
  await posted.locator('.cw-attachment img').waitFor()
  await posted.locator('.cw-attachment img').evaluate((img) => {
    if (!(img instanceof HTMLImageElement)) throw Error('Expected message image')
    return img.decode()
  })
  await posted.locator('.cw-attachment i').waitFor()
  await page.getByText('临时工单对话已记录意见。', { exact: true }).waitFor()
  const messages = lib.db.prepare('SELECT * FROM crew_messages WHERE job=?').all(ticket.key)
  assert.equal(messages.length, 1)
  const m = messageRow(required(messages[0])),
    frame = required(required(attachments(m.media)[0]).context)
  assert.ok(frame.pose && frame.part && frame.point)
  const [image] = readAttachments(lib, m)
  assert.ok(image != null)
  assert.ok(image.length > 70)
  assert.ok(m != null)
  assert.equal(m.route, 'model')
  assert.equal(m.mode, 'edit')
  assert.equal(m.target, 'model')
  assert.ok(m.nonce != null)
  assert.match(m.nonce, /^[0-9a-f-]{32,36}$/)
  assert.equal(m.delivery, 'sent')
  assert.equal(m.note, requestNote)
  assert.equal(required(required(calls.at(-1)).feedback[0]).id, m.id)
  assert.deepEqual(required(calls.at(-1)).images, [image])
  assert.deepEqual(required(replies[0]).images, [image])
  assert.deepEqual(required(replies[0]).body.preview, frame)
  assert.deepEqual(required(required(calls.at(-1)).feedback[0]).frame, frame)
  assert.equal(frame.id, id)
  assert.ok(doc.model != null)
  assert.equal(frame.hash, doc.model.hash)
  assert.equal(frame.pose.view, 'detail')
  assert.equal(frame.part.id, selected)
  assert.equal(frame.point.length, 2)
  assert.deepEqual(initial.digest, required(lib.head(id)).digest)
  await shot('feedback-after')
  const orderEdit = '请修改后窗挡板开孔和天线座的间距。'
  await page.getByLabel('消息意图').selectOption('edit')
  assert.equal(await page.getByLabel('收件工位').inputValue(), 'model')
  await page.locator('.cc-intent[data-reopen=true]').waitFor()
  await page.getByLabel('给建模 Agent 发消息', { exact: true }).fill(orderEdit)
  const before = calls.length
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  const mine = page.locator('.cc-mine').filter({ hasText: orderEdit })
  await mine.locator('.cc-receipt[data-status=sent]').waitFor()
  assert.equal(calls.length, before + 1)
  assert.equal(required(calls.at(-1)).role, 'model')
  assert.equal(required(required(calls.at(-1)).feedback[0]).note, orderEdit)
  assert.equal(posts.length, 2)
  assert.equal(
    required(
      lib.db
        .prepare("SELECT count(*) n FROM crew_messages WHERE job=? AND delivery='confirm'")
        .get(ticket.key),
    ).n,
    0,
  )
  await page.getByLabel('消息意图').selectOption('ask')
  await page.getByLabel('给建模 Agent 发消息', { exact: true }).fill('仅讨论这块板的返工原因')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await page.locator('.cc-mine').filter({ hasText: '仅讨论这块板的返工原因' }).waitFor()
  assert.equal(calls.length, before + 1)
  assert.equal(
    required(
      lib.db
        .prepare("SELECT count(*) n FROM crew_messages WHERE job=? AND mode='ask' AND route=''")
        .get(ticket.key),
    ).n,
    1,
  )
  console.log(
    'checked UI',
    frame.pose.view,
    frame.part.label,
    frame.point,
    image.length,
    calls.map((q) => q.role),
  )
  assert.deepEqual(errors, [])
} finally {
  if (browser) await browser.close()
  await app?.close()
  if (original === undefined) delete process.env.PS_PORTAL_DIR
  else process.env.PS_PORTAL_DIR = original
  test.dispose()
}
