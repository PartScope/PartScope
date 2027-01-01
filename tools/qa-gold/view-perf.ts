import type { FrameTrace } from '@partscope/renderer/studio/types'
import type { Worker as BrowserWorker } from 'playwright-core'
type Tick = [number, string, ...unknown[]]
type Log = Record<string, { n: number; total: number; worst: number }>
type Light = [string, string, number]
type Frame = {
  t: number
  submit: number
  cpu?: number
  i: number
  m: boolean
  calls: number
  tris: number
  w: number
  h: number
  programs?: number
  visible?: Light[]
  log?: Log
}
type Trace = FrameTrace & { frames: Frame[] }
type Host = typeof globalThis & { __partscopePerf?: Trace }
type Report = {
  ready: number
  frames: Frame[]
  log: Tick[]
  timings: number[][]
  errors: (string | (string | number)[])[]
}
declare global {
  interface Window {
    ticks: Tick[]
  }
}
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
const report: Record<string, Report> = {}
try {
  for (const id of ids.length ? ids : ['waterforce']) {
    const target = path.join(out, tag + '-' + id)
    const page = await browser.newPage({
      locale: 'zh-CN',
      viewport: { width: 1512, height: 940 },
      reducedMotion: 'reduce',
      serviceWorkers: 'block',
    })
    const errors: (string | (string | number)[])[] = [],
      timings: number[][] = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (r) => {
      if (r.status() >= 400 && r.url().includes('127.0.0.1')) errors.push([r.status(), r.url().slice(-98)])
    })
    await page.addInitScript(() => {
      const W = window.Worker
      window.ticks = []
      const note = (action: string, ...args: unknown[]) =>
        window.ticks.push([Math.round(performance.now()), action, ...args])
      const field = (entry: unknown, key: string): unknown =>
        entry && typeof entry === 'object' ? Reflect.get(entry, key) : undefined
      window.Worker = class extends W {
        constructor(...a: ConstructorParameters<typeof W>) {
          super(...a)
          note('start', String(a[0]).split('/').pop())
          this.addEventListener('message', (e: MessageEvent<unknown>) => {
            const op = field(e.data, 'op'),
              value = field(e.data, 'value')
            if (typeof op === 'string' && ['ready', 'frame', 'status', 'presented', 'error'].includes(op))
              note('recv', op, field(value, 'progress') ?? field(value, 'view') ?? field(value, 'serial'))
          })
        }
        postMessage(message: unknown, options?: Transferable[] | StructuredSerializeOptions) {
          const op = field(message, 'op'),
            value = field(message, 'value')
          if (op && op !== 'input')
            note('send', op, field(field(value, 'state'), 'uncovered') ?? field(value, 'key'))
          if (Array.isArray(options)) return super.postMessage(message, options)
          return super.postMessage(message, options)
        }
      }
      document.addEventListener(
        'click',
        (e) =>
          note('click', e.target instanceof Element ? e.target.closest('button')?.textContent : undefined),
        true,
      )
    })
    const start = Date.now()
    await page.goto(root + '#' + id)
    const btn = (name: string) => page.getByRole('button', { name, exact: true }).first()
    await btn('内部结构').waitFor({ timeout: 25000 })
    await page.locator('.packageLoading').first().waitFor({ state: 'hidden', timeout: 35000 })
    const ready = Date.now() - start
    const worker: Pick<BrowserWorker, 'evaluate'> =
      page.workers().find((w) => w.url().includes('preview-worker')) || page
    await worker.evaluate(() => {
      const host: Host = globalThis
      host.__partscopePerf = {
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
          const frame = this.frames.at(-1)
          if (!frame) throw Error('Missing preview frame')
          frame.cpu = Math.round(performance.timeOrigin + performance.now() - frame.t)
        },
      }
    })
    const shot = async (n: number) => {
      const a = Date.now()
      await page.screenshot({ type: 'jpeg', quality: 86, path: target + '-' + n + '.jpg', timeout: 12000 })
      timings.push([n, a - start, Date.now() - a])
    }
    if (process.env.PS_DETAIL)
      await worker.evaluate(() => {
        const gl = WebGL2RenderingContext.prototype,
          log: Log = {}
        const host: Host = globalThis
        const t = host.__partscopePerf
        if (!t) throw Error('Preview capture is not initialized')
        for (const key of [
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
        ] as const) {
          const original = gl[key]
          const measured = function (this: WebGL2RenderingContext, ...args: unknown[]) {
            const at = performance.now(),
              o: unknown = Reflect.apply(original, this, args)
            const info = (log[key] ??= { n: 0, total: 0, worst: 0 })
            info.n++
            const elapsed = performance.now() - at
            info.worst = Math.max(info.worst, elapsed)
            info.total += elapsed
            return o
          }
          Object.defineProperty(gl, key, { value: measured, configurable: true, writable: true })
        }
        const capture = t.capture
        t.capture = function (...args) {
          capture.apply(this, args)
          const f = t.frames.at(-1)
          if (!f || !t.renderer || !t.scene) throw Error('Missing scene data for captured frame')
          f.programs = t.renderer.info.programs?.length ?? 0
          const visible: Light[] = []
          t.scene.traverseVisible((o) => {
            if ('isLight' in o && o.isLight && 'intensity' in o && typeof o.intensity === 'number')
              visible.push([o.type, o.name, o.intensity])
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
    const frames = await worker.evaluate(() => {
      const host: Host = globalThis
      if (!host.__partscopePerf) throw Error('Preview capture is not initialized')
      return host.__partscopePerf.frames
    })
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
