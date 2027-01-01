import { required } from './assertions.ts'
// Real packages, temporary registry and throwaway Chrome profile. No production
// pointer changes. A second tab remains open throughout the upgrade and rollback.
import type { Page, Locator } from 'playwright-core'
import { chromium } from 'playwright-core'
import { mkdtemp, mkdir, rm, stat, readFile, writeFile } from 'node:fs/promises'
import { createWriteStream } from 'node:fs'
import { tmpdir } from 'node:os'
import { pipeline } from 'node:stream/promises'
import { join, resolve } from 'node:path'
import assert from 'node:assert/strict'
import { createApp } from '../apps/api/src/app.ts'
import { ModelStore, projectRoot, copyFolder, archive, inspect } from '@partscope/store'
import { seal } from '@partscope/publisher'

const dir = await mkdtemp(join(tmpdir(), 'ps-browser-'))
const out = resolve(process.env.PS_QA || 'storage/checks/manager')
await mkdir(out, { recursive: true })
const source = new ModelStore(),
  store = new ModelStore(join(dir, 'installed'))
const app = await createApp({ store })
const url = (await app.listen({ host: '127.0.0.1', port: 0 })) + '/'
const browser = await chromium.launch({
  channel: process.env.PS_CHROME || 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11'],
})
const ctx = await browser.newContext({
  locale: 'zh-CN',
  viewport: { width: 1460, height: 960 },
  acceptDownloads: true,
  reducedMotion: 'reduce',
})
const manage = await ctx.newPage(),
  viewer = await ctx.newPage()
const id = 'formd-t1-reference'
const errors: (string | (string | number)[])[] = []
const click = (page: Page | Locator, name: string) =>
  page.getByRole('button', { name, exact: true }).first().click()
const shot = async (page: Page, name: string) => page.screenshot({ path: join(out, name + '.png') })
const canvas = (who: string, version: string) =>
  viewer
    .locator('.app[data-version="' + version + '"] [data-product="' + who + '"][data-stage="ready"] canvas')
    .first()
for (const page of [manage, viewer]) {
  page.setDefaultTimeout(15500)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text().slice(0, 200))
  })
}
async function upload(path: string, activate: boolean) {
  await manage.locator('input[type=file]').setInputFiles(path)
  await click(manage.locator('dialog'), activate ? '安装并启用' : '仅安装')
  await manage.locator('dialog').waitFor({ state: 'detached' })
}
async function version(v: string) {
  await manage
    .locator('.mp-versions button')
    .filter({ hasText: 'v' + v })
    .click()
  await click(manage, '切换到 v' + v)
  await click(manage.locator('dialog'), '切换版本')
  await manage.locator('dialog').waitFor({ state: 'detached' })
  await viewer.bringToFront()
  await canvas(id, v).waitFor()
}
const mark = join(projectRoot, 'apps/web/dist/index.html')
let nav = 0
viewer.on('request', (r) => {
  if (r.resourceType() === 'document') nav++
})
try {
  const stamp = (await stat(mark)).mtimeMs
  const v1 = source.files(id)
  const file = join(dir, 'original.psmodel')
  await pipeline(await source.download(v1.id, v1.version), createWriteStream(file))
  const draft = join(dir, 'draft')
  await mkdir(draft)
  await copyFolder(source.location(v1), draft)
  const data: { note?: string } = JSON.parse(await readFile(join(draft, v1.entries.catalog), 'utf8'))
  data.note = 'Browser acceptance fixture'
  await writeFile(join(draft, v1.entries.catalog), JSON.stringify(data))
  const next = '9.8.7'
  const v2 = await seal(draft, next)
  const newer = join(dir, 'upgrade.psmodel')
  await pipeline(archive(draft, v2.files, v2), createWriteStream(newer))
  await manage.goto(url + '#packages')
  await manage.locator('.mp-empty').getByText(/拖入/).waitFor()
  await upload(file, true)
  await manage.locator('.mp-row[data-id="' + id + '"]').waitFor()
  assert.equal(store.inventory().items.length, 1)
  await viewer.goto(url + '#' + id)
  await canvas(id, v1.version).waitFor()
  console.log('new installation into an empty library')
  await upload(newer, false)
  assert.equal(store.files(id).version, v1.version)
  await manage
    .locator('.mp-versions button')
    .filter({ hasText: 'v' + next })
    .waitFor()
  await shot(manage, 'staged')
  await version(next)
  console.log('second tab observed upgrade without reload')
  await version(v1.version)
  assert.equal(nav, 1)
  console.log('restored selected version without reload')
  const download = manage.waitForEvent('download')
  await manage.locator('.mp-actions a[download]').click()
  const result = await download
  assert.ok(result.suggestedFilename().endsWith('.psmodel'))
  const saved = join(dir, 'download.psmodel')
  await result.saveAs(saved)
  const peer = new ModelStore(join(dir, 'peer'))
  try {
    await peer.install(saved)
    assert.equal(peer.files(id).version, v1.version)
    await inspect(peer.location(peer.files(id)))
  } finally {
    peer.close()
  }
  console.log('exported and verified on a second registry')
  await store.install(source.location(source.files('fan')))
  await click(manage.locator('.mp-actions'), '停用')
  await viewer.bringToFront()
  await canvas('fan', source.files('fan').version).waitFor()
  assert.equal(nav, 1)
  await click(manage.locator('.mp-actions'), '启用')
  await manage.locator('.mp-hero a').waitFor()
  await click(manage.locator('.mp-actions'), '卸载')
  await click(manage.locator('dialog'), '卸载')
  await manage.locator('dialog').waitFor({ state: 'detached' })
  await click(manage.locator('.mp-actions'), '恢复并启用')
  await manage.locator('.mp-hero a').waitFor()
  assert.equal(store.files(id).version, v1.version)
  await manage.bringToFront()
  await manage.locator('.mp-hero a').click()
  await manage.locator('[data-stage=ready] canvas').first().waitFor()
  await click(manage, '模型包管理')
  await manage.locator('.mp-row[data-id="' + id + '"]').waitFor()
  await manage.getByRole('textbox', { name: '搜索模型包' }).fill('FormD')
  await manage.getByLabel('硬件品类').selectOption('chassis')
  assert.equal(await manage.locator('.mp-row').count(), 1)
  await manage.setViewportSize({ width: 390, height: 844 })
  // The selected desktop inspector stays open when the viewport narrows.
  await manage.getByRole('button', { name: '返回列表', exact: true }).click()
  await manage.locator('.mp-row').click()
  await manage.locator('.mp-actions').waitFor()
  await shot(manage, 'manager-mobile')
  assert(await manage.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal((await stat(mark)).mtimeMs, stamp)
  assert.deepEqual(errors, [])
  console.log('disable, fallback, enable, remove, restore, navigation, search, mobile passed')
  // Unknown to every map in the compiled client. Only content in the
  // temporary package is changed, including its own self-references.
  const alt = 'qa-chassis-unknown'
  const original = (meta: typeof v1) => [
    meta.entries.catalog,
    meta.entries.viewer,
    meta.entries.assembly,
    'manifest.json',
  ]
  for (const path of original(v1)) {
    const dest = join(draft, required(path))
    const data: { name?: string } = JSON.parse((await readFile(dest, 'utf8')).replaceAll(id, alt))
    if ('name' in data) data.name = 'QA Chassis'
    await writeFile(dest, JSON.stringify(data))
  }
  const unknown = await seal(draft, '1.0.0')
  const unlisted = join(dir, 'new-case.psmodel')
  await pipeline(archive(draft, unknown.files, unknown), createWriteStream(unlisted))
  await manage.setViewportSize({ width: 1460, height: 960 })
  await manage.goto(url + '#packages')
  await manage.getByRole('textbox', { name: '搜索模型包' }).fill('')
  await upload(unlisted, true)
  await manage.locator('.mp-row[data-id="' + alt + '"]').click()
  await manage.locator('.mp-hero a').click()
  await manage
    .locator('[data-product="' + alt + '"][data-stage=ready] canvas')
    .first()
    .waitFor()
  const link = manage.locator('.caseEntry')
  assert.equal(await link.getAttribute('href'), '#build/case/' + alt)
  await shot(manage, 'new-chassis')
  await link.click()
  await manage.locator('.rig[data-ready="true"]').waitFor({ timeout: 35000 })
  const chosen = (who: string) => JSON.parse(localStorage.getItem('ps:build:v1') || '{}').chassis === who
  assert.equal(await manage.evaluate(chosen, alt), false)
  await click(manage, '保存此方案')
  await manage.waitForFunction(chosen, alt)
  assert.match(required(await manage.locator('.rig').getAttribute('data-installed')), /chassis/)
  await shot(manage, 'new-installation')
  assert.equal((await stat(mark)).mtimeMs, stamp)
  assert.deepEqual(errors, [])
  console.log('previously unknown package ID installed in gallery and configurator without rebuild')
} catch (e) {
  await shot(manage, 'error-manager')
  await shot(viewer, 'error-viewer')
  console.error(
    'manager',
    manage.url(),
    (await manage.locator('body').innerText()).slice(0, 340),
    'viewer',
    viewer.url(),
    'errors',
    errors,
  )
  throw e
} finally {
  await browser.close()
  await app.close()
  source.close()
  store.close()
  await rm(dir, { recursive: true, force: true })
}
