import { required } from './check.ts'
import type { HardwareProduct, BuildConfig, Triple } from '@partscope/fit/types'
// Offline pre-release integration check. No catalogue, package or service is
// modified. The optional open jig is a test gauge, never a product.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { Document, NodeIO } from '@gltf-transform/core'
import { BoxGeometry } from 'three'
import { chromium } from 'playwright-core'
import sharp from 'sharp'
import { build } from 'vite'
import { projectRoot, readInstalled } from '@partscope/store'
import { decode, encode } from '@partscope/fit/selection'
import { projectProduct } from '../../workshop/tools/ps/product-view.ts'
import products from '../src/platform/data.ts'

const jig = process.argv.includes('--jig')
const out = resolve(process.env.PS_BAY_QA || join(projectRoot, '../qa/bay-fit'))
const web = join(projectRoot, 'apps/web')
import type { StationProduct } from '../../workshop/tools/ps/station.ts'
type StorageDevice = { role: string; at: Triple; trays?: string[] }
type Download = { configuration: BuildConfig; storageBanks: unknown[]; items: { role: string }[] }
const assets = new Map<string, string | Uint8Array>()
const file = (name: string, data: Uint8Array | string) => {
  assets.set('/' + name, data)
  return '/' + name
}
const read = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))
const origin = 'https://bay-check.invalid'
const e1 = 'solidigm-d7-ps1010-e1s'
async function station(folder: string) {
  const dir = join(projectRoot, 'apps/workshop/products', folder)
  const p = read<StationProduct>(join(dir, 'product.json')),
    id = p.id
  const model = { id, dimensions: p.dimensions, components: p.components, skill: {} }
  const bytes = readFileSync(join(dir, p.model))
  const modelUrl = file(id + '.glb', bytes)
  const path = join(dir, 'proof/hero.jpg')
  const cover = existsSync(path) ? file(id + '.jpg', readFileSync(path)) : undefined
  const projected = await projectProduct({
    dir,
    p,
    model,
    modelUrl,
    cover,
    trial: true,
    version: 'test',
    save: (_: string, bytes: Uint8Array) => file('local/' + assets.size, bytes),
  })
  const rig = existsSync(join(dir, 'rig.json'))
    ? read<HardwareProduct['rig']>(join(dir, 'rig.json'))
    : undefined
  const fitUrl = file(id + '.glb.gz', gzipSync(bytes, { level: 1 }))
  return { ...projected, ...(rig ? { rig } : {}), fitUrl }
}
async function testJig() {
  const doc = new Document(),
    buffer = doc.createBuffer(),
    scene = doc.createScene(),
    components: { id: string; center: number[]; size: number[] }[] = []
  doc.getRoot().setDefaultScene(scene)
  const mat = doc.createMaterial().setBaseColorFactor([0.19, 0.25, 0.3, 1]).setMetallicFactor(0.85)
  const attr = (
    values: Parameters<import('@gltf-transform/core').Accessor['setArray']>[0],
    type: 'SCALAR' | 'VEC3',
  ) => doc.createAccessor().setType(type).setArray(values).setBuffer(buffer)
  for (const s of [-1, 1]) {
    const id = s > 0 ? 'right' : 'left',
      g = new BoxGeometry(0.263, 0.009, 0.001)
    assert.ok(g.index != null)
    const prim = doc
      .createPrimitive()
      .setMaterial(mat)
      .setIndices(attr(new Uint32Array(g.index.array), 'SCALAR'))
    for (const key of ['position', 'normal'])
      prim.setAttribute(key.toUpperCase(), attr(new Float32Array(required(g.attributes[key]).array), 'VEC3'))
    scene.addChild(
      doc
        .createNode(id)
        .setExtras({ partscopeId: id })
        .setTranslation([0, -0.0379, s * 0.0739])
        .setMesh(doc.createMesh().addPrimitive(prim)),
    )
    components.push({ id, center: [0, -37.9, s * 73.9], size: [263, 9, 1] })
  }
  const modelUrl = file('jig.glb', Buffer.from(await new NodeIO().writeBinary(doc)))
  const bays = [1, 2].map((i) => ({
    id: 'odd' + i,
    stack: 'front',
    order: i,
    external: true,
    formats: ['5.25'],
    label: '试具 ' + i,
    maxWidth: 146.8,
    maxDepth: 260,
    pitch: 42.4,
    aperture: 42.4,
    bridge: 'open',
    placements: {
      '5.25': { owner: 'left', at: [131.5, i === 1 ? 21.2 : -21.2, 0], along: [0, 0, -1], normal: [0, 1, 0] },
    },
  }))
  return {
    id: 'test-gauge',
    name: '双位开口试具',
    type: 7,
    trial: true,
    brand: '测试专用',
    modelUrl,
    data: { id: 'test-gauge', components, dimensions: { width: 263, height: 84.8, depth: 148.8 } },
    chassis: {
      layout: 'direct',
      formats: [],
      center: [0, 0, 0],
      size: [263, 84.8, 148.8],
      groups: { sideBracket: [], open: [], frame: [] },
      power: [],
      fanSizes: [],
      mounts: {
        board: { at: [0, 0, 0], holes: [[0, 0, 0]] },
        gpu: { at: [0, 0, 0], slots: 0 },
        psu: {},
        fans: [],
      },
      storage: { version: 1, bays, note: '双位试具仅检查盘笼装配，非零售机箱。' },
    },
  }
}
const host = jig ? await testJig() : await station('38-silverstone-flp02')
const single = await station('39-icydock-mb218e5p-b'),
  double = await station('40-chenbro-sk62801-tri')
assert.ok('chassis' in host && host.chassis?.storage?.bays)
const catalog = [
  host,
  single,
  double,
  ...products.filter((p) =>
    [
      e1,
      'p5800x',
      'optane-905p',
      'kioxia-cm9-r-e3s',
      'p5801x',
      'mpg-z890i-edge-ti-wifi',
      'geforce-rtx-5070-fe',
      'pro6000',
      'fsp-hydro-ti-pro-1000w',
      'g360-atmos-ii-pro-gold',
    ].includes(p.id),
  ),
]
file('catalog.json', JSON.stringify(catalog))
file('assets/studio.hdr', readFileSync(join(web, 'public/assets/studio.hdr')))
const entry = join(web, 'bay-harness.js').replaceAll('\\', '/')
const code = [
  'import React from "react"',
  'import {createRoot} from "react-dom/client"',
  'import "./src/styles.css"',
  'import Builder from "./src/features/builder/Builder.tsx"',
  'localStorage.setItem("partscope.rig.studio.v1",JSON.stringify({quality:"compact"}))',
  'const route={id:"list",tab:location.hash.split("/").at(-1)}',
  'const products=await fetch("/catalog.json").then(r=>r.json())',
  'createRoot(document.getElementById("root")).render(React.createElement(Builder,{products,route,notify:()=>{}}))',
].join('\n')
const compiled = await build({
  configFile: false,
  root: web,
  publicDir: false,
  logLevel: 'error',
  worker: { format: 'es' },
  plugins: [
    {
      name: 'bay-test-page',
      resolveId(id: string) {
        if (id === entry) return entry
      },
      load(id: string) {
        if (id === entry) return code
      },
    },
  ],
  build: { write: false, target: 'esnext', minify: false, rolldownOptions: { input: entry } },
})
let links = ''
const buildResult = Array.isArray(compiled) ? compiled[0] : compiled
if (!buildResult || !('output' in buildResult)) throw Error('Expected a non-watch Vite build')
const { output } = buildResult
for (const a of output) {
  const path = file(a.fileName, a.type === 'chunk' ? a.code : a.source)
  if (a.type === 'chunk' && a.isEntry) links += '<script type="module" src="' + path + '"></script>'
  if (a.fileName.endsWith('.css')) links += '<link rel="stylesheet" href="' + path + '"/>'
}
file(
  '',
  '<!doctype html><meta charset="utf-8">' + links + '<div id="root" style="height:100vh;display:flex"></div>',
)
const types: Record<string, string> = {
  js: 'text/javascript',
  css: 'text/css',
  json: 'application/json',
  webp: 'image/webp',
  jpg: 'image/jpeg',
  woff2: 'font/woff2',
  glb: 'model/gltf-binary',
}
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-gpu', '--use-angle=d3d11'] })
const app = await browser.newContext({
  viewport: { width: 1440, height: 870 },
  reducedMotion: 'reduce',
  acceptDownloads: true,
})
const errors: (string | undefined)[] = [],
  views: (Awaited<ReturnType<typeof readRig>> & { name: string })[] = [],
  tiles: { input: Buffer<ArrayBuffer>; left: number; top: number }[] = [],
  requests = new Set<string>()
await app.route('**/*', async (route) => {
  const url = new URL(route.request().url()),
    name = url.pathname
  if (origin !== url.origin) return route.abort()
  requests.add(name)
  if (name === '/favicon.ico') return route.fulfill({ status: 204 })
  const data = name.startsWith('/models/') ? readInstalled('.' + name) : assets.get(name)
  if (!data) {
    errors.push('missing ' + name)
    return route.fulfill({ status: 404 })
  }
  const contentType =
    name === '/' ? 'text/html' : types[name.split('.').at(-1) ?? ''] || 'application/octet-stream'
  return route.fulfill({ contentType, body: typeof data === 'string' ? data : Buffer.from(data) })
})
const page = await app.newPage()
page.setDefaultTimeout(18000)
page.on('pageerror', (e) => {
  console.error(e.stack)
  errors.push(e.stack)
})
page.on('console', (m) => {
  if (m.type() === 'error' || m.text().includes('PartScope · 无法')) errors.push(m.text())
})
const click = (s: string) => page.locator(s).first().click()
const select = (k: string) => click('[data-component="' + k + '"]')
const config = () => required(decode(page.url().split('/').at(-1)))
const readRig = () =>
  page.locator('.rig').evaluate((el) => {
    const { installed: devices, hidden, failed, panels } = el.dataset
    const canvas = el.querySelector('canvas')
    if (devices == null || hidden == null || !canvas) throw Error('Missing rig information')
    const storage: StorageDevice[] = JSON.parse(el.dataset.storage || '[]')
    const motors: Record<string, number> = JSON.parse(el.dataset.drives || '{}')
    return { devices, storage, motors, failed, hidden, panels, thread: canvas.dataset.thread }
  })
async function yellowHandle() {
  // Locate a visible handle stripe in the camera image. The actual click
  // still goes through the WebGL ray test and the worker's instance map.
  const canvas = page.locator('.rig canvas')
  const {
    data,
    info: { width, height },
  } = await sharp(await canvas.screenshot())
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  const yellow: { x: number; y: number }[] = []
  for (let x = Math.ceil(width * 0.6); x < width * 0.92; x++)
    for (let y = Math.ceil(height * 0.43); y < height * 0.78; y++) {
      const offset = (width * y + x) * 3
      const r = data.readUInt8(offset),
        g = data.readUInt8(offset + 1),
        b = data.readUInt8(offset + 2)
      if (r > 100 && g > 70 && g > b + 16 && r > b + 30 && g < r * 1.1) yellow.push({ x, y })
    }
  assert.ok(yellow.length > 20, 'Expected a lit tray handle in the open fixture')
  const pt = required(yellow[Math.floor(yellow.length * 0.115)])
  const col = yellow.filter((p) => p.x === pt.x)
  await canvas.click({ position: required(col[Math.floor(col.length / 2)]) })
}
const wait = async (name: string, bays: number, disks: number, snap = false) => {
  await page.waitForFunction(
    ({ a, b }) => {
      const rig = document.querySelector<HTMLElement>('.rig'),
        s: StorageDevice[] = JSON.parse(rig?.dataset.storage || '[]')
      return (
        rig?.querySelector('[role=alert]') ||
        (rig?.dataset.ready === 'true' &&
          (rig.dataset.failed ||
            (s.filter((m) => m.role === 'bay').length === a &&
              s.filter((m) => ['drive', 'second'].includes(m.role)).length === b)))
      )
    },
    { a: bays, b: disks },
    { timeout: 90000 },
  )
  const r = await readRig()
  assert.equal(r.failed, '', JSON.stringify(errors))
  assert.equal(await page.locator('.rig [role=alert]').count(), 0)
  views.push({ name, ...r })
  console.log(name, r.devices, r.storage.length)
  if (snap) {
    await page.waitForTimeout(420)
    const view = await page.screenshot({ type: 'jpeg', quality: 86 })
    tiles.push({
      input: await sharp(view).resize(790, 477).jpeg({ quality: 89 }).toBuffer(),
      left: (tiles.length % 2) * 794,
      top: Math.floor(tiles.length / 2) * 481,
    })
  }
  return r
}
try {
  await page.goto(origin + '/' + encode({ chassis: host.id }))
  await wait('empty', 0, 0)
  await select('bay')
  await click('[data-choice="' + double.id + '"]')
  if (!jig) {
    assert.equal(await page.locator('[data-target]').count(), 3)
    assert.equal(await page.locator('[data-target]:enabled').count(), 0)
    assert.match(await page.locator('[data-target="case/odd1"]').innerText(), /190.*250\.7/)
    assert.match(await page.locator('[data-target="case/odd3"]').innerText(), /连续 2/)
    await wait('reject deep stack', 0, 0, true)
    await click('[aria-label="返回光驱扩展"]')
    await click('[data-choice="' + single.id + '"]')
  } else assert.ok(await page.locator('[data-target="case/odd2"]').isDisabled())
  await click('[data-target="case/odd1"]')
  const ready = await wait('carrier', 1, 0, true)
  assert.equal(ready.motors.bay, jig ? 1 : 2)
  assert.equal(required(required(config().adapters)[0]).id, jig ? double.id : single.id)
  if (jig) {
    await yellowHandle()
    await page.locator('.diskLead').filter({ hasText: 'HDD_0' }).waitFor()
    await click('[aria-label="返回盘位"]')
    await click('[data-bay="rack/a1/5"]')
    assert.ok(await page.locator('[data-option="p5800x"]').isDisabled())
    assert.ok(await page.locator('[data-option="sata-870-evo-1t"]').isEnabled())
    await click('[data-option="sata-870-evo-1t"]')
    await click('[data-bay="rack/a1/1"]')
    await click('[data-option="p5800x"]')
  } else {
    await click('.xSelected .diskLink')
    await click('[data-bay="rack/a1/1"]')
    assert.ok(await page.locator('[data-option="p5801x"]').isDisabled())
    assert.ok(await page.locator('[data-option="kioxia-cm9-r-e3s"]').isDisabled())
    await click('[aria-label="返回盘位"]')
    await click('.diskBatch')
    await click('[data-option="' + e1 + '"]')
    await page.getByText('全选 8 个', { exact: true }).click()
    await click('.diskConfirm button')
  }
  const disks = jig ? 1 : 8
  const selected = await wait('populated', 1, disks, true)
  assert.equal(selected.storage.length, 1 + disks)
  assert.deepEqual(
    required(selected.storage.find((s) => s.role === 'bay')).trays?.sort(),
    required(config().disks)
      .map((d) => d.key)
      .sort(),
  )
  assert.equal(required(config().disks).length, jig ? 2 : 8)
  if (jig) {
    await yellowHandle()
    await page.locator('.diskLead').filter({ hasText: 'P5800X' }).waitFor()
    await click('[aria-label="返回盘位"]')
  }
  if (!jig) assert.ok(selected.hidden.includes('blank-1') && !selected.hidden.includes('odd-clip'))
  await click('[title="分解或合拢各个零件"]')
  await page.locator('[data-panels="explode"]').waitFor()
  await wait('exploded', 1, disks, true)
  await click('[title="分解或合拢各个零件"]')
  await page.locator('[data-panels="open"]').waitFor()
  await select('bay')
  await click('[data-device="a1"]')
  if (!jig) {
    await click('[data-target="case/odd2"]')
    const moved = await wait('move', 1, disks)
    assert.ok(moved.hidden != null)
    assert.ok(
      !moved.hidden.includes('blank-1') &&
        moved.hidden.includes('blank-2') &&
        moved.hidden.includes('odd-clip'),
    )
    assert.ok(Math.abs(required(selected.storage[1]).at[1] - required(moved.storage[1]).at[1] - 41.3) < 0.001)
    await click('[data-device="a1"]')
  }
  const fixed = config()
  await click('.xDevices .diskRemove')
  await wait('removed', 0, 0)
  assert.ok(required(config().disks).every((d) => d.slot === 'pending'))
  await click('[title="撤销上一步"]')
  await wait('undo', 1, disks)
  assert.deepEqual(config(), fixed)
  const save = page.waitForEvent('download')
  await click('[title="导出清单"]')
  const download = read<Download>(await (await save).path())
  assert.deepEqual(download.configuration, fixed)
  assert.equal(download.storageBanks.length, jig ? 2 : 4)
  assert.equal(download.items.filter((r) => r.role === '扩展盘').length, jig ? 2 : 8)
  await page.reload()
  await wait('restored', 1, disks)
  assert.deepEqual(config(), fixed)
  assert.ok(requests.has('/' + (jig ? double : single).id + '.glb.gz'))
  if (jig) {
    const all = Array.from({ length: 8 }, (_, i) => ({
      key: 'd' + (i + 1),
      slot: 'rack/a1/' + (i + 1),
      id: i < 4 ? 'p5800x' : 'sata-870-evo-1t',
    }))
    assert.ok(fixed != null)
    await page.goto(origin + '/?loaded' + encode({ chassis: host.id, adapters: fixed.adapters, disks: all }))
    await wait('full mixed banks', 1, 4)
    await select('bay')
    await click('.xSelected .diskLink')
    await click('[title="分解或合拢各个零件"]')
    await page.locator('[data-panels="explode"]').waitFor()
    const mixed = await wait('eight trays', 1, 4, true)
    assert.deepEqual(
      required(mixed.storage.find((s) => s.role === 'bay')).trays?.sort(),
      all.map((d) => d.key),
    )
  } else {
    const short = 'geforce-rtx-5070-fe'
    const kit = {
      ...fixed,
      board: 'mpg-z890i-edge-ti-wifi',
      psu: 'fsp-hydro-ti-pro-1000w',
      drive: 'p5800x',
      driveSlot: 'case/combo1',
      gpu: short,
    }
    await page.goto(origin + '/?cards' + encode(kit))
    const base = await wait('full assembly', 1, 9)
    for (const role of ['gpu', 'psu', 'board', 'drive'])
      assert.ok(base.devices.split(' ').includes(role), role)
    assert.ok(base.hidden != null)
    assert.ok(!base.hidden.includes('combo-high'))
    await select('gpu')
    await click('[data-option="pro6000"]')
    const conflict = await wait('occupied cage', 1, 9)
    assert.ok(conflict.devices != null)
    assert.ok(!conflict.devices.split(' ').includes('gpu') && !conflict.hidden.includes('combo-high'))
    assert.equal(config().driveSlot, 'case/combo1')
    assert.match(await page.locator('.fitWarning').innerText(), /前组合盘架.*已占用/)
    await select('drive')
    await page.locator('[aria-label="系统盘安装位置"]').selectOption('case/ssd1')
    const cleared = await wait('relocated disk', 1, 9)
    assert.ok(cleared.devices != null)
    assert.ok(
      cleared.devices.split(' ').includes('gpu') &&
        cleared.hidden.includes('combo-high') &&
        cleared.hidden.includes('combo-low'),
    )
    assert.equal(config().driveSlot, 'case/ssd1')
    await select('gpu')
    assert.match(await page.locator('.fitWarning').innerText(), /拆下前组合盘架/)
    await click('[data-option="' + short + '"]')
    const restored = await wait('restored cage', 1, 9)
    assert.ok(restored.devices != null)
    assert.ok(restored.devices.split(' ').includes('gpu') && !restored.hidden.includes('combo-high'))
    assert.equal(config().driveSlot, 'case/ssd1')
  }
  assert.deepEqual(errors, [])
  const prefix = join(out, jig ? 'jig' : 'chassis')
  writeFileSync(
    prefix + '.json',
    JSON.stringify({ views, requests: [...requests], errors, download }, null, 2),
  )
  await sharp({ create: { width: 1584, height: 958, channels: 3, background: '#0e1014' } })
    .composite(tiles)
    .jpeg({ quality: 89 })
    .toFile(prefix + '.jpg')
  console.log(prefix, views.map((q) => q.name).join(' / '))
} catch (e) {
  console.error({
    errors,
    requests: [...requests].slice(-12),
    last: views.at(-1),
    body: (await page.locator('body').innerText()).slice(-640),
  })
  throw e
} finally {
  await browser.close()
}
