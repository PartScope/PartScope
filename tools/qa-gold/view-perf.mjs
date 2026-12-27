// Local headless browser, isolated profile. Use the real preview thread and
// keep an event log and a few visible frames for reviewing tab-switch timing.
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
const root = process.env.PS_URL || 'http://127.0.0.1:5293/'
const [tag = 'dev', ...ids] = process.argv.slice(2)
const out = process.env.PS_QA || '../../work/gold/perf'
fs.mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const report = {}
try {
  for (const id of ids.length ? ids : ['waterforce']) {
    const target = path.join(out, tag + '-' + id)
    const page = await browser.newPage({
      locale: 'zh-CN',
      viewport: { width: 1512, height: 940 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    const errors = [],
      timings = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('127.0.0.1')) errors.push([r.status(), r.url().slice(-98)])
    })
    await page.addInitScript(() => {
      const W = window.Worker
      window.ticks = []
      const note = (...args) => ticks.push([Math.round(performance.now()), ...args])
      window.Worker = class extends W {
        constructor(...a) {
          super(...a)
          note('start', String(a[0]).split('/').pop())
          this.addEventListener('message', (e) => {
            const { op, value } = e.data || {}
            if (['ready', 'frame', 'status', 'presented', 'error'].includes(op))
              note('recv', op, value?.progress ?? value?.view ?? value?.serial)
          })
        }
        postMessage(...a) {
          const { op, value } = a[0] || {}
          if (op && op !== 'input') note('send', op, value?.state?.uncovered ?? value?.key)
          return super.postMessage(...a)
        }
      }
      document.addEventListener(
        'click',
        (e) => note('click', e.target?.closest?.('button')?.textContent),
        true,
      )
    })
    const start = Date.now()
    await page.goto(root + '#' + id)
    const btn = (name) => page.getByRole('button', { name, exact: true }).first()
    await btn('内部结构').waitFor({ timeout: 25000 })
    await page.locator('.packageLoading').first().waitFor({ state: 'hidden', timeout: 35000 })
    const ready = Date.now() - start
    const worker = page.workers().find((w) => w.url().includes('preview-worker')) || page
    await worker.evaluate(() => {
      globalThis.__partscopePerf = {
        frames: [],
        capture(start, i, m, r, w, h) {
          this.frames.push({
            t: Math.round(performance.timeOrigin + start),
            submit: Math.round(performance.now() - start),
            i,
            m,
            calls: r.calls,
            tris: r.triangles,
            w,
            h,
          })
        },
        finish() {
          this.frames.at(-1).cpu = Math.round(
            performance.timeOrigin + performance.now() - this.frames.at(-1).t,
          )
        },
      }
    })
    const shot = async (n) => {
      const a = Date.now()
      await page.screenshot({ type: 'jpeg', quality: 86, path: target + '-' + n + '.jpg', timeout: 12000 })
      timings.push([n, a - start, Date.now() - a])
    }
    if (process.env.PS_DETAIL)
      await worker.evaluate(() => {
        const gl = WebGL2RenderingContext.prototype,
          log = {}
        const t = globalThis.__partscopePerf
        for (let key of [
          'useProgram',
          'compileShader',
          'linkProgram',
          'shaderSource',
          'getProgramParameter',
          'getShaderParameter',
          'getUniformLocation',
          'texImage2D',
          'texSubImage2D',
          'bufferData',
          'getParameter',
          'getProgramInfoLog',
          'finish',
          'flush',
        ]) {
          const original = gl[key]
          gl[key] = function (...args) {
            let at = performance.now(),
              o = original.apply(this, args)
            let info = (log[key] ??= { n: 0, total: 0, worst: 0 })
            info.n++
            const elapsed = performance.now() - at
            info.worst = Math.max(info.worst, elapsed)
            info.total += elapsed
            return o
          }
        }
        const capture = t.capture
        t.capture = function (...args) {
          capture.apply(this, args)
          const f = t.frames.at(-1)
          f.programs = t.renderer.info.programs.length
          const visible = []
          t.scene.traverseVisible((o) => {
            if (o.isLight) visible.push([o.type, o.name, o.intensity])
          })
          f.visible = visible
          if (!f.i) {
            f.log = { ...log }
            for (let k in log) delete log[k]
          }
        }
      })
    await page.waitForTimeout(180)
    await shot(0)
    await btn('内部结构').click()
    let at = Date.now()
    for (let n of process.env.PS_DETAIL ? [120, 3000, 8200] : [80, 480, 1500, 4000]) {
      await page.waitForTimeout(Math.max(8, at + n - Date.now()))
      await shot(n)
    }
    const frames = await worker.evaluate(() => globalThis.__partscopePerf.frames)
    for (let f of frames) f.t -= at
    const log = await page.evaluate(() => window.ticks)
    console.log(id, {
      ready,
      timings,
      errors,
      early: frames.slice(0, 2),
      log: log.filter((t) => t[1] === 'click' || t[2] === 'frame').slice(0, 9),
    })
    report[id] = { ready, frames, log, timings, errors }
    fs.writeFileSync(target + '.json', JSON.stringify(report[id], null, 2))
    await page.close()
  }
  if (Object.values(report).some((t) => t.errors.length)) process.exitCode = 1
} finally {
  await browser.close()
}
