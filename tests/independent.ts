import { build } from 'vite'
import type { probe } from './panel-lighting.ts'
import type { Browser } from 'playwright-core'
import { sample } from './fixture.ts'
import { createApp } from '../apps/api/src/app.ts'
import { ModelStore } from '@partscope/store'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// No existing product code, private worker, or source catalog is needed.
const root = await mkdtemp(join(tmpdir(), 'ps-empty-'))
const store = new ModelStore(join(root, 'library'))
const app = await createApp({ store })
let browser: Browser | undefined
try {
  const base = await app.listen({ host: '127.0.0.1', port: 0 })
  browser = await chromium.launch({
    channel: process.env.PS_CHROME || 'chrome',
    args:
      process.platform === 'win32' ? ['--enable-gpu', '--use-angle=d3d11'] : ['--enable-unsafe-swiftshader'],
  })
  const page = await browser.newPage({ locale: 'zh-CN' })
  const errors: (string | (string | number)[])[] = []
  page.on('console', (e) => {
    if (/shader error|GL_INVALID|WebGL.*CONTEXT_LOST/i.test(e.text())) errors.push(e.text())
  })
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()])
  })
  const fixture = await build({
    configFile: false,
    logLevel: 'error',
    publicDir: false,
    build: {
      write: false,
      lib: { entry: join(import.meta.dirname, 'panel-lighting.ts'), name: 'StudioTest', formats: ['iife'] },
    },
  })
  const bundle = Array.isArray(fixture) ? fixture[0] : fixture
  assert.ok(bundle && 'output' in bundle)
  const script = bundle.output.find((item) => item.type === 'chunk')
  assert.ok(script)
  const lights = await page.evaluate<ReturnType<typeof probe>>(script.code + '\nStudioTest.probe()')
  assert.equal(lights.length, 2)
  for (const result of lights) {
    const debug = JSON.stringify(result)
    assert.ok(result.clear > 12 && result.luminous > 100, debug)
    for (const exposed of [result.shifted, result.pane, result.aperture])
      assert.ok(Math.abs(result.clear - exposed) <= 2, debug)
    for (const dark of [result.blocked, result.closed, result.restored]) assert.ok(dark <= 2, debug)
  }
  await page.goto(base + '/')
  await page.getByText('安装模型包', { exact: true }).first().waitFor()
  const toggle = page.locator('button.psLang:visible').first()
  await toggle.click()
  await page.getByRole('heading', { name: 'Model packages', exact: true }).waitFor()
  await page.getByText('Install model pack', { exact: true }).first().waitFor()
  await page.reload()
  await page.locator('html[lang="en"]').waitFor()
  await page.getByRole('heading', { name: 'Model packages', exact: true }).waitFor()
  await toggle.click()
  await page.locator('html[lang="zh-CN"]').waitFor()
  const model = await sample(root, { id: 'independent-fixture' })
  await store.install(model)
  await page
    .locator('[data-product="independent-fixture"][data-stage="ready"] canvas')
    .first()
    .waitFor({ timeout: 18000 })
  assert.ok(
    await page
      .locator('body')
      .innerText()
      .then((v) => v.includes('Fixture 1.0.0')),
  )
  const canvas = page.locator('[data-product="independent-fixture"][data-stage="ready"] canvas').first()
  const identity = await canvas.elementHandle()
  const url = page.url()
  await toggle.click()
  await page.locator('html[lang="en"]').waitFor()
  await page.getByText('Hardware atlas', { exact: true }).first().waitFor()
  assert.equal(page.url(), url)
  // One inspector controls the active lens, focus and light without replacing the canvas.
  const camera = page.getByRole('button', { name: 'Camera & studio', exact: true })
  const initial = await camera.getAttribute('data-focal')
  const panel = page.getByRole('dialog', { name: 'Camera & studio' })
  await camera.click()
  const focal = panel.getByRole('slider', { name: 'Focal length' })
  assert.equal(await focal.inputValue(), initial)
  await panel.getByRole('button', { name: '85 mm', exact: true }).click()
  assert.equal(await camera.getAttribute('data-focal'), '85')
  assert.equal(await focal.inputValue(), '85')
  const aperture = panel.getByRole('slider', { name: 'Depth of field' })
  const focus = panel.getByRole('slider', { name: 'Focus', exact: true })
  if (await aperture.isVisible()) {
    await aperture.press('Home')
    assert.equal(await aperture.getAttribute('aria-valuetext'), 'Sharp')
    assert.ok(await focus.isDisabled())
    await aperture.press('End')
    assert.equal(await aperture.getAttribute('aria-valuetext'), 'f/1.4')
    await focus.press('ArrowLeft')
    assert.equal(await focus.inputValue(), '-1')
    await panel.getByRole('button', { name: 'Restore autofocus' }).click()
    assert.equal(await focus.inputValue(), '0')
    assert.ok(await panel.getByRole('slider', { name: 'Haze' }).isVisible())
  } else {
    assert.ok(await panel.getByText('Depth of field and volumetric haze require HDR support.').isVisible())
  }
  const resolution = panel.getByRole('combobox', { name: 'Resolution', exact: true })
  const upscale = panel.getByRole('combobox', { name: 'Upscaling', exact: true })
  await resolution.selectOption('720')
  const size = panel.locator('.photoPixels')
  const output = await size.getAttribute('data-output')
  assert.ok(output)
  await page.waitForFunction(
    ({ node, output }) => node instanceof HTMLCanvasElement && node.width + 'x' + node.height === output,
    { node: identity, output },
  )
  assert.equal(await size.getAttribute('data-render'), output)
  if (await upscale.isEnabled()) {
    await upscale.selectOption('quality')
    const input = await size.getAttribute('data-render')
    assert.equal(
      input,
      output
        .split('x')
        .map((side) => Math.round(Number(side) / 1.5))
        .join('x'),
    )
    assert.equal(await size.getAttribute('data-output'), output)
    const sharpness = panel.getByRole('slider', { name: 'Sharpness' })
    await sharpness.press('Home')
    assert.equal(await sharpness.inputValue(), '0')
    await panel.getByRole('button', { name: 'Reset Sharpness' }).click()
    assert.equal(await sharpness.inputValue(), '65')
  }
  await panel.getByRole('button', { name: 'Standard', exact: true }).click()
  assert.equal(await aperture.count(), 0)
  await panel.getByRole('button', { name: 'Reset camera, lighting and resolution' }).click()
  assert.equal(await camera.getAttribute('data-focal'), initial)
  assert.equal(await resolution.inputValue(), 'auto')
  assert.equal(await upscale.inputValue(), 'off')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  assert.ok(await camera.evaluate((button) => document.activeElement === button))
  assert.equal(await canvas.evaluate((element, initial) => element === initial, identity), true)
  await toggle.click()
  await page.getByText('硬件图鉴', { exact: true }).first().waitFor()
  assert.deepEqual(errors, [])
  console.log('Empty library → new generic GLB → WebGL with no source catalog')
} finally {
  await browser?.close()
  await app.close()
  store.close()
  await rm(root, { recursive: true, force: true })
}
