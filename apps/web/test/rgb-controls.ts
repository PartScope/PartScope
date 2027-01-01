import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { resolve } from 'node:path'
import { mkdirSync } from 'node:fs'
const base = process.env.HOME_URL || 'http://127.0.0.1:5193/',
  folder = resolve('../qa/rgb/controls')
mkdirSync(folder, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const report: (string | number)[][] = [],
  errors: string[] = []
const page = await browser.newPage({ viewport: { width: 1560, height: 940 }, reducedMotion: 'reduce' })
const stage = page.locator('.stage').first(),
  panel = stage.locator('.rgb-desk')
const btn = (name: string, scope = panel) => scope.getByRole('button', { name, exact: true })
const idle = async (ms = 650) => {
  await page.mouse.move(5, 4)
  await page.waitForTimeout(ms)
}
const open = () => btn('RGB 灯效', stage).click()
const wait = (id: string) => page.locator('.stage[data-product="' + id + '"][data-ready=true]').waitFor()
const go = async (route: string) => {
  await page.goto(base + '#' + route)
  await wait(route.split('/', 1).join(''))
  await idle(730)
}
const shot = async (name: string, ui = false) => {
  await idle()
  const image = await stage.screenshot({
    path: resolve(folder, name + '.png'),
    style: ui
      ? ''
      : '.stageTop,.rgb-desk,.annotations,.viewerNav,.tip,.guide,.axis{visibility:hidden!important}',
  })
  return sharp(image).removeAlpha().raw().toBuffer()
}
function diff(a: Buffer, b: Buffer, label: string) {
  let n = 0
  assert.equal(a.length, b.length)
  for (let i = 0; i < a.length; i += 3)
    if (
      Math.abs(a.readUInt8(i) - b.readUInt8(i)) +
        Math.abs(a.readUInt8(i + 1) - b.readUInt8(i + 1)) +
        Math.abs(a.readUInt8(i + 2) - b.readUInt8(i + 2)) >
      31
    )
      n++
  console.log(label, n)
  report.push([label, n])
  return n
}
page.setDefaultTimeout(14000)
page.on('pageerror', (e) => errors.push(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text().slice(0, 380))
})
try {
  await go('neo48-2636h/7')
  assert.equal(await stage.locator('.tip [data-emitter]').count(), 10)
  for (const id of ['led-f1', 'led-b4']) {
    await stage.locator('.tip [data-emitter="' + id + '"]').click()
    await idle(920)
    await shot(id, true)
  }
  await btn('全部灯珠', stage).click()
  await open()
  assert.equal(await panel.locator('[data-emitter]').count(), 10)
  await btn('应用 #3e80ff').click()
  const blue = await shot('uniform')
  await panel.locator('[data-emitter="led-f1"]').click()
  await btn('应用 #ff3b5a').click()
  const local = await shot('single')
  assert.ok(diff(blue, local, 'LED 1') > 30)
  const chip = btn('第 1 区')
  assert.equal(await chip.getAttribute('data-fixed'), 'true')
  await page.keyboard.press('Escape')
  await panel.waitFor({ state: 'hidden' })
  await page.reload()
  await wait('neo48-2636h')
  await open()
  assert.equal(await chip.getAttribute('data-fixed'), 'true')
  await btn('重置本设备灯效').click()
  await btn('关闭灯效面板').click()
  await go('sl-inf-r120b')
  await open()
  await btn('应用 #ff3b5a').click()
  const red = await shot('fan-full')
  await btn('边框与侧镜').click()
  await btn('应用 #3e80ff').click()
  const frame = await shot('fan-frame')
  assert.ok(diff(red, frame, 'SL outer') > 200)
  await btn('扇叶与中心镜').click()
  await btn('应用 #3e80ff').click()
  const blades = await shot('fan-blades')
  assert.ok(diff(frame, blades, 'SL inner') > 500)
  await btn('光谱').click()
  const a = await shot('spectrum1'),
    b = await shot('spectrum2')
  assert.ok(diff(a, b, 'animation') > 500)
  await btn('暂停').click()
  await idle(910)
  const c = await shot('paused1'),
    d = await shot('paused2')
  assert.ok(diff(c, d, 'pause') < 150)
  await btn('反向').click()
  await btn('播放').click()
  await btn('重置本设备灯效').click()
  await btn('关闭灯效面板').click()
  for (const route of ['nf-a12-pwm', 'p12-max-sample', 'sl-inf-r120b', 'sw4-pro-bl099']) {
    await go(route)
    await btn('慢转', stage).click()
    const a = await shot(route + '-move1'),
      b = await shot(route + '-move2')
    assert.ok(diff(a, b, route + ' spin') > 180)
    await btn('停转', stage).click()
  }
  await go('sw4-pro-bl099/5')
  let last: Buffer<ArrayBuffer> | undefined
  for (const mode of ['M', 'HS', 'UHS']) {
    await btn(mode, stage).click()
    const snapshot = await shot('speed-' + mode)
    if (last) assert.ok(diff(last, snapshot, 'switch ' + mode) > 100)
    last = snapshot
  }
  await go('neo48-2636h')
  await open()
  for (const [width, height] of [
    [1366, 768],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height })
    await idle(500)
    await panel.screenshot({ path: resolve(folder, 'ui-' + width + '.png') })
    const check = await panel.evaluate((p) => ({
      overflow: p.scrollWidth - p.clientWidth,
      doc: document.documentElement.scrollWidth - innerWidth,
    }))
    console.log('panel', width, check)
    assert.ok(check.overflow < 3 && check.doc <= 1)
    await btn('应用 #ff3b5a').click()
    await btn('重置本设备灯效').click()
  }
  assert.deepEqual(errors, [])
} catch (e) {
  await page.screenshot({ path: resolve(folder, 'error.png') })
  console.log(errors.slice(-4), report)
  throw e
} finally {
  await browser.close()
}
