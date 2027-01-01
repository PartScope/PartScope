import type { Response } from 'playwright-core'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const base = process.env.HOME_URL || 'http://127.0.0.1:5211/'
const br = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11', '--force_high_performance_gpu'],
})
try {
  const p = await br.newPage({ viewport: { width: 1372, height: 892 }, reducedMotion: 'reduce' })
  const errs: string[] = []
  p.on('pageerror', (e) => {
    errs.push(e.message)
    console.log(e.message)
  })
  p.on('console', (e) => {
    if (e.type() === 'error') console.log(e.text().slice(0, 120))
  })
  p.setDefaultTimeout(16000)
  const status = () => p.locator('.live-camera').getAttribute('data-model')
  const select = (n: number) =>
    p
      .locator('.live-frames button')
      .nth(n - 1)
      .click()
  const snapshot = async (n: string) => {
    await p.waitForTimeout(680)
    await p.screenshot({ path: '../qa/preview-' + n + '.png' })
  }
  await p.goto(base + '#live/unify-x')
  await p.waitForSelector('.live-camera[data-ready="true"]')
  const before = await status(),
    canvas = await p.locator('.live-camera canvas').elementHandle()
  await p.getByRole('button', { name: '正面', exact: true }).click()
  await p.getByRole('button', { name: '放大', exact: true }).click()
  await select(3)
  await p.waitForFunction(
    (hash) =>
      document.querySelector<HTMLElement>('.live-camera')?.dataset.model != null &&
      document.querySelector<HTMLElement>('.live-camera')?.dataset.model !== hash,
    before,
  )
  await snapshot('slots')
  assert.equal(
    await p.getByRole('button', { name: '正面', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  await p.getByRole('button', { name: '最新', exact: true }).click()
  await p.waitForFunction(
    (hash) =>
      document.querySelector<HTMLElement>('.live-camera')?.dataset.model != null &&
      document.querySelector<HTMLElement>('.live-camera')?.dataset.model === hash,
    before,
  )
  await snapshot('done')
  if (!process.argv.includes('dry')) {
    const seen = new Set<string>(),
      at = Date.now()
    const listen = async (r: Response) => {
      if (r.url().includes('/frame?hash=')) seen.add(r.url().slice(-64))
    }
    p.on('response', listen)
    const job = await p.locator('.live-view').getAttribute('data-job')
    const dir = realpathSync('../qa/factory')
    const ping: { base: string } = await (await p.request.get(base + 'api/ping')).json()
    assert.equal(
      ping.base,
      createHash('sha256').update(dir).digest('hex').slice(0, 18),
      'This test writes only to the isolated QA library',
    )
    const build = promisify(execFile)(
      process.execPath,
      ['--disable-warning=ExperimentalWarning', '--max-old-space-size=7348', 'make.mjs'],
      { cwd: '../bench/unify', windowsHide: true, env: { ...process.env, PARTSCOPE_LIBRARY: dir } },
    )
    await p.waitForFunction(
      (j) =>
        document.querySelector<HTMLElement>('.live-view')?.dataset.job != null &&
        document.querySelector<HTMLElement>('.live-view')?.dataset.job !== j,
      job,
    )
    const r = await build
    await p.locator('.live-view[data-seq="10"][data-phase="ready"]').waitFor({ timeout: 40000 })
    const complete: { id: string; steps: { hash: string }[]; model: { hash: string } } = await (
      await p.request.get(base + 'api/live/unify-x')
    ).json()
    assert.equal(complete.steps.length, 10)
    assert.equal(complete.model.hash, complete.steps.at(-1)?.hash)
    await p.waitForFunction(
      (hash) =>
        document.querySelector<HTMLElement>('.live-camera')?.dataset.model != null &&
        document.querySelector<HTMLElement>('.live-camera')?.dataset.model === hash,
      complete.id + '|' + complete.model.hash,
    )
    console.log(
      'LIVE',
      Date.now() - at,
      'ms, fetched',
      seen.size,
      'distinct meshes, build',
      r.stdout.trim().split('\n').at(-1),
    )
    assert.ok(seen.size > 1)
  }
  assert.ok(await p.evaluate((c) => document.querySelector('.live-camera canvas') === c, canvas))
  assert.equal(
    await p.getByRole('button', { name: '正面', exact: true }).getAttribute('aria-pressed'),
    'true',
  )
  assert.deepEqual(errs, [])
  console.log('preview across intermediate frames passed')
} finally {
  await br.close()
}
