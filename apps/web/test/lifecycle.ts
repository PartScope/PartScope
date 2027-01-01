import { chromium } from 'playwright-core'
import { writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const base = process.env.HOME_URL || 'http://127.0.0.1:5193/'
const name = process.argv[2] || 'perf',
  count = Number(process.argv[3] || 3),
  pid = Number(process.argv[4] || 0)
const path = process.argv.slice(5).join('').split(',').filter(Boolean)
if (!path.length)
  path.push(
    'unify-x',
    'live/unify-x',
    'workshop/unify-x/model',
    'gpu',
    'waterforce',
    'z890-xtreme',
    'royal-gold',
    's990-2tb-bare',
    'rocket-2230',
    'fan',
    'edition-20',
  )
const br = await chromium.launch({
  channel: 'chrome',
  args: ['--enable-gpu', '--use-angle=d3d11', '--force_high_performance_gpu'],
})
type GL = WebGLRenderingContext | WebGL2RenderingContext
type Counts = Record<string, number>
interface ContextRecord {
  gl: WeakRef<GL>
  data: Counts
}
interface PerfSample {
  renderer: string | undefined
  active: Counts[]
  contexts: number
  urls: number
  sockets: number
  frames: number
  canvas: number
  resources: { src: string; ms: number; wire: number; size: number }[]
  long: number[]
  fcp: number
}
interface Measurement extends PerfSample {
  i: number
  id: string
  readyMs: number
  heap: number
  back: number
  wire: number
  server: number
  gl: number
  peak: number
  ext: number
  dom: { documents: number; nodes: number; jsEventListeners: number }
}
declare global {
  interface Window {
    checkPerf(): PerfSample
  }
}
const results: Measurement[] = [],
  errors: (string | (string | number)[])[] = [],
  out = { path, count, name, base, results, errors }
const save = () => writeFileSync('../qa/' + name + '.json', JSON.stringify(out, null, 1))
const mb = (x: number) => Math.round(x / 10485.76) / 100
try {
  const p = await br.newPage({ viewport: { width: 1520, height: 920 }, reducedMotion: 'reduce' })
  p.setDefaultTimeout(50000)
  const c = await p.context().newCDPSession(p)
  await c.send('Performance.enable')
  await p.addInitScript(() => {
    performance.setResourceTimingBufferSize(4000)
    let ctxs: ContextRecord[] = [],
      st = new WeakMap<GL, ContextRecord>(),
      sockets = 0,
      urls = 0,
      frames = new Set<number>(),
      long: number[] = []
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) long.push(Math.round(e.duration))
    }).observe({ type: 'longtask', buffered: true })
    const raf = requestAnimationFrame,
      kill = cancelAnimationFrame
    window.requestAnimationFrame = (f) => {
      const id = raf((t) => {
        frames.delete(id)
        f(t)
      })
      frames.add(id)
      return id
    }
    window.cancelAnimationFrame = (id: number) => {
      frames.delete(id)
      kill(id)
    }
    const tag = URL.createObjectURL,
      forget = URL.revokeObjectURL
    URL.createObjectURL = function (...a) {
      urls++
      return tag.apply(URL, a)
    }
    URL.revokeObjectURL = function (...a) {
      urls--
      return forget.apply(URL, a)
    }
    window.EventSource = class extends EventSource {
      openFlag: boolean
      constructor(...a: ConstructorParameters<typeof EventSource>) {
        super(...a)
        sockets++
        this.openFlag = true
      }
      close() {
        if (this.openFlag) {
          sockets--
          this.openFlag = false
        }
        super.close()
      }
    }
    let renderer: string | undefined
    for (const t of [WebGL2RenderingContext, WebGLRenderingContext]) {
      for (const kind of ['Buffer', 'Texture', 'Renderbuffer', 'Program', 'Framebuffer', 'VertexArray'])
        for (const [op, d] of [
          ['create', 1],
          ['delete', -1],
        ] as const) {
          const k = op + kind
          const fn: unknown = Reflect.get(t.prototype, k)
          if (typeof fn !== 'function') continue
          Object.defineProperty(t.prototype, k, {
            configurable: true,
            writable: true,
            value: function (this: GL, ...args: unknown[]) {
              const r: unknown = Reflect.apply(fn, this, args)
              let row = st.get(this)
              if (!row) {
                row = { gl: new WeakRef(this), data: {} }
                ctxs.push(row)
                st.set(this, row)
                if (!renderer) {
                  const e = this.getExtension('WEBGL_debug_renderer_info')
                  renderer = e ? String(this.getParameter(e.UNMASKED_RENDERER_WEBGL)) : 'WebGL'
                }
              }
              if (d === 1 ? r : args[0]) row.data[kind] = (row.data[kind] || 0) + d
              return r
            },
          })
        }
    }
    window.checkPerf = () => {
      ctxs = ctxs.filter((x) => x.gl.deref())
      const active = ctxs.filter((x) => x.gl.deref()?.isContextLost() === false).map((x) => x.data)
      const resources = performance
        .getEntriesByType('resource')
        .filter((e) => e instanceof PerformanceResourceTiming)
        .map((e) => ({
          src: e.name.split(location.origin).at(-1)?.slice(0, 120) ?? '',
          ms: Math.round(e.duration),
          wire: e.transferSize,
          size: e.decodedBodySize,
        }))
      performance.clearResourceTimings()
      return {
        renderer,
        active,
        contexts: ctxs.length,
        urls,
        sockets,
        frames: frames.size,
        canvas: document.querySelectorAll('canvas').length,
        resources,
        long: long.splice(0),
        fcp: Math.round(performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0),
      }
    }
  })
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.log('Error', e.message)
  })
  p.on('console', (e) => {
    if (e.type() === 'error' || /context lost|too many active/i.test(e.text())) {
      errors.push(e.text().slice(0, 180))
      console.log('issue', e.text().slice(0, 120))
    }
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push([r.status(), r.url()])
  })
  const mem = async () => {
    const a = await c.send('Runtime.getHeapUsage')
    return [mb(a.usedSize), mb(a.backingStorageSize || 0)] as const
  }
  let idx = 0
  for (let i = 0; i < count; i++)
    for (const id of path) {
      const first = idx++ === 0,
        hash = '#' + id,
        start = Date.now()
      if (first) await p.goto(base + hash, { waitUntil: 'commit' })
      else
        await p.evaluate((hash) => {
          location.hash = hash
        }, hash)
      const ready = id.startsWith('live/')
        ? '.live-camera[data-ready=true] canvas'
        : id.startsWith('workshop/')
          ? '.ps-native .application canvas'
          : '.stage[data-ready=true][data-product="' + id.split('/')[0] + '"] canvas'
      await p.locator(ready).first().waitFor()
      await p.evaluate(
        () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
      )
      const readyMs = Date.now() - start
      await p.waitForTimeout(id.startsWith('workshop/') ? 2200 : 980)
      const [peak, ext] = await mem()
      await c.send('HeapProfiler.collectGarbage')
      await p.waitForTimeout(180)
      await c.send('HeapProfiler.collectGarbage')
      const [heap, back] = await mem(),
        dom = await c.send('Memory.getDOMCounters'),
        detail = await p.evaluate(() => window.checkPerf())
      const wire = mb(detail.resources.reduce((s, v) => s + v.wire, 0))
      const server =
        pid &&
        mb(
          Number(
            execFileSync('powershell.exe', [
              '-NoProfile',
              '-Command',
              '(Get-Process -Id ' + pid + ').PrivateMemorySize64',
            ]),
          ),
        )
      const gl = detail.active.length
      const rec = { i, id, readyMs, heap, back, wire, server, gl, peak, ext, dom, ...detail }
      results.push(rec)
      console.log(
        i,
        id,
        readyMs,
        heap,
        back,
        'ctx',
        gl + '/' + detail.contexts,
        'net',
        wire,
        'srv',
        server,
        'listener',
        dom.jsEventListeners,
        'raf',
        detail.frames,
        'sse',
        detail.sockets,
      )
      save()
    }
  if (process.env.PS_CHECK === '1') {
    assert.deepEqual(errors, [])
    for (const rec of results) {
      assert.ok(rec.gl <= 1, rec.id + ' background WebGL')
      assert.ok(rec.sockets <= (rec.id.startsWith('live/') ? 1 : 0), rec.id + ' background SSE')
    }
    if (count >= 3)
      for (const id of path) {
        const rows = results.filter((x) => x.id === id),
          start = rows[1],
          end = rows.at(-1)
        assert.ok(start && end)
        assert.ok(end.heap - start.heap < 10 && end.back - start.back < 10, id + ' growing heap')
        assert.ok(end.dom.jsEventListeners - start.dom.jsEventListeners < 30, id + ' listeners')
      }
  }
  assert.ok(results[0])
  console.log('baseline', results[0].renderer, 'errors', errors.length)
} finally {
  save()
  await br.close()
}
