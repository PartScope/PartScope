import type { FrameTrace } from '@partscope/renderer/studio/types'
import type { Mesh, Object3D } from 'three'
import type { Worker } from 'playwright-core'
type Frame = {
  t: number
  pre: number
  cpu: number
  total?: number
  index: number
  interactive: boolean
  calls: number
  tris: number
  w: number
  h: number
}
type Trace = FrameTrace & { frameStart?: number; frames: Frame[] }
type Host = typeof globalThis & { __partscopePerf?: Trace }
type Role = {
  count: number
  triangles: number
  materials: Set<number>
  geometries: Set<number>
  heavy: [number, string?][]
}
type Phase = 'rest' | 'drag' | 'settle' | 'spinup' | 'spin' | 'both' | 'stop' | 'idle'
type Summary = ReturnType<typeof summarize> & { long: number[]; input: number[] }
declare global {
  var __loadMarks: [number, string, string, number][]
  var __long: number[]
  var __clicks: number[]
}
// Exercise the actual installation worker using the same local renderer as the app.
// node tools/qa-gold/rig-perf.ts <tag> [mesh|tower|flp|...]
import { chromium } from 'playwright-core'
import fs from 'node:fs'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
const [tag = 'sample', ...list] = process.argv.slice(2)
const cases = {
  mesh: {
    board: 'mpg-z890i-edge-ti-wifi',
    cpu: 'core-ultra-5-225f',
    memory: 'rog-ddr5-rgb-6000-48gb-24gbx2-20-a513a2c71bed46',
    drive: 's990-2tb-bare',
    gpu: 'pro6000',
    cooler: 'g360-atmos-ii-pro-gold',
    psu: 'fsp-hydro-ti-pro-1000w',
    chassis: 'masterframe-400-mesh-gold',
    second: 's990-2tb-bare',
    secondSlot: 'M2_4',
    pumpTurn: 3,
    fans: [
      ['bottom-120-a', 'sl-inf-r120b', 1],
      ['bottom-120-b', 'sl-inf-r120b', 1],
      ['bottom-120-c', 'sl-inf-r120b', 1],
    ],
  },
  flp: {
    board: 'unify-x',
    cpu: 'ryzen-9-9950x3d2-dual-edition',
    memory: 'kvr56u46bs8-16',
    drive: 's990-2tb-bare',
    gpu: 'waterforce',
    cooler: 'v8-ace-3dhp',
    psu: 'fsp-hydro-ti-pro-1000w',
    chassis: 'silverstone-flp02',
    count: 1,
    driveSlot: 'M2_1',
    psuMount: 'lower',
    coolerTurn: 0,
    adapters: [['a1', 'icydock-mb218e5p-b', 'case/odd3']],
    disks: [
      ['d1', '9550-pro', 'rack/a1/1'],
      ['d2', '9550-pro', 'rack/a1/2'],
      ['d3', '9550-pro', 'rack/a1/3'],
      ['d4', '9550-pro', 'rack/a1/4'],
    ],
  },
  tower: {
    board: 'rog-crosshair-x670e-gene',
    cpu: 'cpu',
    memory: 'kvr56u46bs8-16',
    drive: 's990-2tb-bare',
    gpu: 'waterforce',
    cooler: 'v8-ace-3dhp',
    psu: 'fsp-hydro-ti-pro-1000w',
    chassis: 'masterframe-400-mesh-gold',
    omitCard: false,
    psuMount: '3a',
    hideWires: true,
    coolerTurn: 0,
    rotors: [
      ['cooler', 'front', 'v8-ace-3dhp', 'masterfan-a120-gold', 1],
      ['cooler', 'rear', 'v8-ace-3dhp', 'masterfan-a120-gold', 1],
    ],
  },
  test: {
    board: 'unify-x',
    cpu: 'ryzen-9-9950x3d2-dual-edition',
    memory: 'kvr56u46bs8-16',
    drive: 's990-2tb-bare',
    gpu: 'waterforce',
    cooler: 'v8-ace-3dhp',
    psu: 'fsp-hydro-ti-pro-1000w',
    chassis: 'silverstone-flp02',
    count: 1,
    driveSlot: 'M2_1',
    psuMount: 'lower',
    coolerTurn: 0,
    adapters: [['a1', 'icydock-mb218e5p-b', 'case/odd3']],
  },
}
const origin = process.env.PS_URL || 'http://127.0.0.1:5230/'
const dest = process.env.PS_QA || '../../work/gold/perf'
fs.mkdirSync(dest, { recursive: true })
const viewport = {
  width: Number(process.env.PS_WIDTH || 2560),
  height: Number(process.env.PS_HEIGHT || 1400),
}
const deviceScaleFactor = Number(process.env.PS_DPR || 2)
const browser = await chromium.launch({
  channel: process.env.PS_BROWSER || 'chrome',
  headless: true,
  args: ['--enable-gpu', '--use-angle=d3d11'],
})
const duration = Number(process.env.PS_DUR || 4000)
function begin() {
  const host: Host = globalThis
  host.__partscopePerf = {
    frames: [],
    capture(start, index, interactive, render, w, h) {
      const t = index ? start : this.frameStart || start
      this.frames.push({
        t,
        pre: start - t,
        cpu: performance.now() - t,
        index,
        interactive,
        calls: render.calls,
        tris: render.triangles,
        w,
        h,
      })
    },
    finish() {
      const item = this.frames.at(-1)
      if (!item) throw Error('Missing captured frame')
      item.total = performance.now() - item.t
    },
  }
}
function describe() {
  const host: Host = globalThis
  const { scene, renderer } = host.__partscopePerf || {}
  if (!scene || !renderer) throw Error('No rendered frame')
  const gl = renderer.getContext(),
    ext = gl.getExtension('WEBGL_debug_renderer_info')
  const gpu: unknown = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)
  const roles: Record<string, Role> = {}
  const isMesh = (o: Object3D): o is Mesh => 'isMesh' in o && o.isMesh === true
  let nodes = 0
  scene.traverseVisible((o) => {
    nodes++
    if (!isMesh(o)) return
    let root: Object3D = o
    while (root.parent && !root.userData.role) root = root.parent
    const name = (typeof root.userData.role === 'string' && root.userData.role) || 'other'
    const item: Role = (roles[name] ??= {
      count: 0,
      triangles: 0,
      materials: new Set<number>(),
      geometries: new Set<number>(),
      heavy: [],
    })
    item.count++
    const count = 'count' in o && typeof o.count === 'number' ? o.count : 1
    const n = ((o.geometry.index?.count || o.geometry.getAttribute('position').count) * (count || 1)) / 3
    item.triangles += Math.round(n)
    for (const m of [o.material].flat()) item.materials.add(m.id)
    item.geometries.add(o.geometry.id)
    if (n > 7000)
      item.heavy.push([
        Math.round(n),
        o.name || (typeof o.userData.partscopeId === 'string' && o.userData.partscopeId) || o.parent?.name,
      ])
  })
  return {
    roles: Object.fromEntries(
      Object.entries(roles).map(([key, r]) => [
        key,
        {
          ...r,
          materials: r.materials.size,
          geometries: r.geometries.size,
          heavy: r.heavy.sort((a, b) => b[0] - a[0]).slice(0, 8),
        },
      ]),
    ),
    nodes,
    gpu,
    mem: renderer.info.memory,
    programs: renderer.info.programs?.length ?? 0,
    gl: gl.getContextAttributes(),
  }
}
const n = (x: number) => Math.round(x * 100) / 100
function summarize(series: Frame[]) {
  const f = series.length > 10 ? series.slice(2) : series
  const first = series[0],
    last = series.at(-1),
    start = f[0]
  const delta: number[] = []
  let previous: Frame | undefined
  for (const frame of f) {
    if (previous) delta.push(frame.t - previous.t)
    previous = frame
  }
  function dist(data: number[]) {
    const s = data.filter(Number.isFinite).sort((a, b) => a - b)
    return [0.5, 0.95, 1].map((k) => n(s[Math.max(0, Math.ceil(s.length * k) - 1)] || 0))
  }
  return {
    count: series.length,
    firstMs: n(series[0]?.total || 0),
    allFps:
      series.length > 1 && first && last
        ? n((1000 * series.length) / (last.t + (last.total ?? last.cpu) - first.t))
        : 0,
    peak: n(Math.max(0, ...series.map((a) => a.total || a.cpu))),
    fps: delta.length && start && last ? n((1000 * delta.length) / (last.t - start.t)) : 0,
    interval: dist(delta),
    cpu: dist(f.map((x) => x.total || x.cpu)),
    pre: dist(f.map((x) => x.pre)),
    draws: dist(f.map((x) => x.calls)),
    tris: dist(f.map((x) => x.tris)),
    buffer: [f.at(-1)?.w, f.at(-1)?.h],
  }
}
const scenario = (id: string): id is keyof typeof cases => Object.hasOwn(cases, id)
async function run(id: keyof typeof cases) {
  const page = await browser.newPage({
    locale: 'zh-CN',
    viewport,
    deviceScaleFactor,
    serviceWorkers: 'block',
  })
  const quality = process.env.PS_QUALITY === 'compact' ? 'compact' : 'studio'
  if (quality === 'compact')
    await page.addInitScript(
      (q) => localStorage.setItem('partscope.rig.studio.v1', JSON.stringify({ quality: q })),
      quality,
    )
  const errors: (string | (string | number)[])[] = []
  page.on('pageerror', (err) => errors.push(String(err)))
  page.on('console', (m) => {
    if ((m.type() === 'error' || /GL_INVALID|GL_ERROR|context lost/i.test(m.text())) && errors.length < 12)
      errors.push(m.text().slice(0, 900))
  })
  page.on('response', (r) => {
    if (r.status() >= 400 && r.url().startsWith(origin)) errors.push([r.status(), r.url().slice(-86)])
  })
  page.setDefaultTimeout(90000)
  function trackLoading() {
    globalThis.__loadMarks = []
    globalThis.__partscopeLoad = (id: string, step, bytes = 0) =>
      globalThis.__loadMarks.push([Math.round(performance.now()), id, step, bytes])
  }
  await page.addInitScript(trackLoading)
  page.on('worker', (w) => {
    if (/render-worker/.test(w.url())) w.evaluate(trackLoading).catch(() => {})
  })
  await page.addInitScript(() => {
    globalThis.__long = []
    new PerformanceObserver((list) =>
      globalThis.__long.push(...list.getEntries().map((e) => e.duration)),
    ).observe({ type: 'longtask', buffered: true })
    globalThis.__clicks = []
    window.addEventListener(
      'pointerdown',
      (e) => {
        const t = e.timeStamp
        requestAnimationFrame(() =>
          requestAnimationFrame(() => globalThis.__clicks.push(performance.now() - t)),
        )
      },
      true,
    )
  })
  const started = performance.now()
  await page.goto(origin + '#build/list/' + encodeURIComponent(JSON.stringify(cases[id])))
  const rig = page.locator('.rig').first()
  await rig.waitFor()
  const shown = performance.now() - started
  await page.locator('.rig[data-ready=true]').waitFor()
  const ready = performance.now() - started,
    wait = (t: number) => page.waitForTimeout(t)
  const workers = page.workers()
  const stage: Pick<Worker, 'evaluate'> = workers.find((w) => /render-worker/.test(w.url())) || page
  const load = await stage.evaluate(() => {
    globalThis.__partscopeLoad = undefined
    return globalThis.__loadMarks || []
  })
  await stage.evaluate(begin)
  const canvas = page.locator('canvas.rig,.rig canvas').first()
  const box = await canvas.boundingBox()
  console.log(
    id,
    'ready',
    n(ready),
    'ms',
    box,
    workers.map((w) => w.url().split('/').at(-1)),
  )
  const baseReport = {
    id,
    tag,
    quality,
    viewport,
    deviceScaleFactor,
    shown,
    ready,
    load,
    box,
    config: cases[id],
    errors,
    lag: [],
  }
  const report: typeof baseReport &
    Partial<Record<Phase, Summary>> & {
      info?: ReturnType<typeof describe>
      final?: Record<string, string>
    } = baseReport
  if (process.env.PS_LOAD_ONLY) {
    fs.writeFileSync(path.join(dest, tag + '-' + id + '.json'), JSON.stringify({ report }, null, 1))
    await page.close()
    return
  }
  if (!box) throw Error('No visible rig canvas')
  const phases: Partial<Record<Phase, Frame[]>> = {}
  const collect = async (name: Phase) => {
    const frames = await stage.evaluate(() => {
      const host: Host = globalThis
      if (!host.__partscopePerf) throw Error('Frame capture is not initialized')
      return host.__partscopePerf.frames.splice(0)
    })
    const main = await page.evaluate(() => ({
      long: globalThis.__long.splice(0),
      input: globalThis.__clicks.splice(0),
    }))
    const data = summarize(frames)
    report[name] = { ...data, ...main }
    phases[name] = frames
    console.log(
      name,
      data.fps,
      'fps',
      'first',
      data.firstMs,
      'peak',
      data.peak,
      data.interval,
      'cpu',
      data.cpu,
      'calls',
      data.draws[0],
      'tri',
      data.tris[0],
      data.buffer.join('x'),
    )
  }
  await wait(2500)
  if (process.env.PS_SNAP)
    await page.screenshot({ path: path.join(dest, tag + '-' + id + '-start.jpg'), quality: 92 })
  const toggle = page.getByRole('button', { name: /风扇慢转|停止慢转/ }).first()
  const orbit = async () => {
    const x = box.x + box.width * 0.56,
      y = box.y + box.height * 0.56
    await page.mouse.move(x, y)
    await page.mouse.down()
    const t = performance.now()
    let step: number
    do {
      step = (performance.now() - t) / duration
      await page.mouse.move(
        x + box.width * 0.21 * Math.sin(step * 6.28),
        y + box.height * 0.087 * Math.sin(step * 12.56),
      )
      await wait(10)
    } while (step < 1)
    await page.mouse.up()
  }
  await collect('rest')
  await orbit()
  await collect('drag')
  await wait(1900)
  report.info = await stage.evaluate(describe)
  console.log(report.info.gpu, report.info.nodes, report.info.mem)
  await collect('settle')
  await toggle.click({ timeout: 9000 })
  await wait(920)
  await collect('spinup')
  await wait(duration)
  await collect('spin')
  await orbit()
  await collect('both')
  if (process.env.PS_SNAP)
    await page.screenshot({ path: path.join(dest, tag + '-' + id + '-motion.jpg'), quality: 92 })
  await toggle.click({ timeout: 9000 })
  await wait(2200)
  await collect('stop')
  await wait(850)
  await collect('idle')
  report.final = await rig.evaluate((el) =>
    Object.fromEntries(Object.entries(el.dataset).map(([k, v]) => [k, (v ?? '').slice(0, 1200)])),
  )
  if (process.env.PS_SNAP)
    await page.screenshot({ path: path.join(dest, tag + '-' + id + '-end.jpg'), quality: 92 })
  fs.writeFileSync(path.join(dest, tag + '-' + id + '.json'), JSON.stringify({ report, phases }, null, 1))
  if (errors.length) console.warn('issues', JSON.stringify(errors.slice(0, 2)))
  await page.close()
}
try {
  for (const id of list.length ? list : ['mesh', 'flp']) {
    if (!scenario(id)) throw Error('Unknown rig case ' + id)
    await run(id)
  }
} finally {
  await browser.close()
}
