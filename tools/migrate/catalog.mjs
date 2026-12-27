// One-shot import from a pre-packages release. The app never imports this module.
import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve, join, basename } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { initialRules } from './fit-rules.mjs'
import { ModelStore } from '@partscope/store'
import { publishDelivery } from '@partscope/publisher'
import { categories, requireValid } from '@partscope/contract'
// One-time import only. An unlisted product never reaches the delivery writer.
const plan = JSON.parse(await readFile(new URL('./selection.json', import.meta.url), 'utf8'))
const selected = new Map(plan.models.map((x) => [x.id, x]))
const { values: o } = parseArgs({
  options: {
    web: { type: 'string' },
    origin: { type: 'string' },
    id: { type: 'string' },
    root: { type: 'string' },
    version: { type: 'string' },
  },
})
if (!o.web) throw Error('用 --web 指定旧前端，--origin 可指定运行中的本机工坊')
const web = resolve(o.web),
  src = join(web, 'src')
const json = async (path) => JSON.parse(await readFile(join(src, path), 'utf8'))
const mod = (path) => import(pathToFileURL(join(src, path)).href)
const { default: products } = await mod('data.js')
const { asset } = await mod('preview.js')
const { inventory } = await mod('builder/inventory.js')
const { requiredStock } = await mod('parts/stock-list.js')
const { atlas } = await mod('unify/lib/rgb-atlas.js')
const credits = JSON.parse(await readFile(publicFile('./assets/credits.json'), 'utf8'))
const files = await json('builder/models.json'),
  verified = await json('verified.json'),
  chips = await json('chip-layout.json')
const orig = globalThis.fetch
if (o.origin) {
  const origin = new URL(o.origin)
  requireValid(
    origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname),
    '需使用本机工坊',
  )
  globalThis.fetch = (path, options = {}) => {
    const u = new URL(path, origin)
    requireValid(u.origin === origin.origin && u.pathname.startsWith('/api/'), '不支持外站取证地址')
    return orig(u, { ...options, redirect: 'error', signal: options.signal || AbortSignal.timeout(45000) })
  }
  const { refreshAssemblies } = await mod('assembly-catalog.js')
  await refreshAssemblies(new AbortController().signal)
}
const index = inventory(products)
async function api(url) {
  const response = await fetch(url)
  if (!response.ok) throw Error('工坊读取失败 ' + response.status + ' ' + url.slice(0, 95))
  return response
}
const appJson = async (path) => await (await api(path)).json()
function publicFile(url) {
  requireValid(/^\.\/assets\/[A-Za-z0-9_./?-]+/.test(url) && !url.includes('..'), '旧站目录无效 · ' + url)
  return resolve(web, 'public', url.split('?')[0])
}
const version = o.version || '1.0.0'
const store = new ModelStore(o.root)
const installed = new Set(
  store
    .inventory()
    .items.filter((a) => a.releases.some((r) => r.version === version))
    .map((a) => a.id),
)
async function pack(old, order, delivery) {
  const product = JSON.parse(JSON.stringify(old))
  const { id, type } = product,
    cat = categories[type]
  const sample = product.modelUrl?.startsWith('/api/')
  const approved = selected.get(id),
    scope = approved.scope
  if (scope === 'public' && product.cn) product.cn = product.cn.replace(/\s*·\s*本机样品$/, '')
  const adapter = sample ? 'assembly' : product.scripted ? 'workbench' : product.data ? 'glb' : 'recipe'
  requireValid(approved.category === cat && approved.adapter === adapter, '交付包来源与迁移记录不一致')
  const { name, info } = index.lookup.get(id)
  const rig = {
    name,
    info: initialRules[id] ? { ...info, rules: initialRules[id] } : info,
    example: plan.examples.find((a) => a.chassis === id),
  }
  const remap = new Map()
  const uncovered = {}
  let counter = 0
  async function add(url, location) {
    if (remap.has(url)) return remap.get(url)
    let out
    if (url.startsWith('/api/')) {
      const response = await api(url)
      const type = (response.headers.get('content-type') || '').split(';')[0]
      const ext = {
        'image/webp': '.webp',
        'image/png': '.png',
        'image/jpeg': '.jpg',
        'model/gltf-binary': '.glb',
        'application/json': '.json',
        'application/octet-stream': '.bin',
      }[type]
      requireValid(ext, '未知附件类型 · ' + type)
      const to = location?.endsWith('/') ? location + ++counter + ext : location || 'media/' + ++counter + ext
      out = await delivery.add(to, Buffer.from(await response.arrayBuffer()))
    } else {
      const path = publicFile(url)
      out = await delivery.copy(location || 'media/' + ++counter + '-' + basename(path), path)
    }
    remap.set(url, out)
    return out
  }
  async function rewrite(value, privateCopy = false) {
    if (typeof value === 'string') {
      if (value.startsWith('./assets/') || value.startsWith('/api/'))
        return add(value, privateCopy ? 'private/assets/' : undefined)
      return value
    }
    if (!value || typeof value !== 'object') return value
    if (value.localRef && o.origin) {
      const { sheet, index } = value.localRef
      const key = sheet + '-' + index
      if (!uncovered[key])
        uncovered[key] = await add(
          '/api/crew/' + id + '/ink?sheet=' + sheet + '&image=' + index,
          'private/ink/',
        )
    }
    for (const key of Object.keys(value)) value[key] = await rewrite(value[key], privateCopy)
    return value
  }
  const studio = {}
  if (product.optics) {
    const ref = product.optics
    const data = await appJson('/api/optics/' + ref.id + '?rev=' + ref.rev)
    for (const photo of data.sources.filter((s) => s.detail)) {
      const raw = await api(photo.image.split('/image?')[0] + '/original')
      const frame = Buffer.from(await raw.arrayBuffer())
      const { default: sharp } = await import('sharp')
      const meta = await sharp(frame, { limitInputPixels: 150000000 }).metadata()
      requireValid(meta.width === photo.width && meta.height === photo.height, '显微原片尺寸不一致')
      photo.detail = await delivery.add('private/windows/' + photo.id + '.bin', frame)
    }
    studio.optics = await rewrite(ref, true)
    studio.opticsUrl = await delivery.json('private/study.json', await rewrite(data, true))
    delete product.optics
  }
  if (product.trayChecks)
    for (const [other, value] of Object.entries(product.trayChecks)) {
      const ref = products.find((q) => q.id === other)
      if (value.source === ref?.modelUrl) value.source = 'partscope:' + other + '@' + version
      else delete product.trayChecks[other]
    }
  const resource = asset(old)
  const cover = (await add(resource, 'cover.webp')).slice(5)
  const model =
    old.assembly?.print?.url ||
    old.modelUrl ||
    (old.data ? './assets/' + id + '.glb?v=' + old.data.assetId : null)
  let fit, viewer, geometry
  const alternate = files[id]
  const light =
    product.fitUrl ||
    (alternate?.source === model && alternate?.assetId === old.data?.assetId ? alternate.src : null)
  if (light) fit = (await add(light, 'geometry/fit.glb.gz')).slice(5)
  if (model) geometry = (await add(model, 'geometry/model.glb')).slice(5)
  if (sample) {
    const a = product.assembly
    for (const sheet of a.print?.sheets || []) {
      sheet.facesByUrl = {}
      for (const face of ['before', 'after'])
        sheet.facesByUrl[face] = await add(
          '/api/factory/' + id + '/sheet?hash=' + a.print.model + '&index=' + sheet.index + '&face=' + face,
          'printing/',
        )
    }
    const detail = await appJson('/api/factory/' + id + '?rev=' + a.rev)
    viewer = (await delivery.json('viewer.json', await rewrite(detail))).slice(5)
  } else if (old.viewerUrl) {
    const view = JSON.parse(await readFile(publicFile(old.viewerUrl), 'utf8'))
    viewer = (await delivery.json('viewer.json', await rewrite(view))).slice(5)
  }
  for (const field of ['modelUrl', 'cover', 'portrait', 'viewerUrl', 'fitUrl']) delete product[field]
  const profile = 'boards/' + id + '.board.json'
  if (!product.profile && existsSync(join(src, profile))) product.profile = await json(profile)
  if (verified[id]) product.verification = verified[id]
  if (atlas[id]) product.lightDefinition = atlas[id]
  if (chips[id]) product.chipLayout = chips[id]
  if (adapter === 'recipe') {
    const inputs = {},
      stock = {},
      textures = {}
    for (const key of ['kind', 'size', 'fan', 'rotorViews'])
      if (Object.hasOwn(product, key)) {
        inputs[key] = product[key]
        delete product[key]
      }
    for (const key of requiredStock(old))
      stock[key] = await delivery.copy('stock/' + key + '.json', join(src, 'parts/library', key + '.json'))
    if (old.fan && !Object.keys(stock).length)
      inputs.castingUrl = await add('./assets/form-fan-' + old.fan.shape + '.json', 'geometry/casting.json')
    if (old.kind === 'gpu') {
      const book = await json('parts/ink/' + id + '.json')
      const key = book.product + '-ink-' + book.image.slice(0, 14)
      textures[key] = await add('./assets/' + key + '.webp', 'textures/ink.webp')
      inputs.inkBook = book
    }
    const recipe = { engine: 'partscope/recipe@1', id, category: cat, inputs, stock, textures }
    geometry = (await delivery.json('geometry/recipe.json', await rewrite(recipe))).slice(5)
  }
  await rewrite(product)
  if (Object.keys(uncovered).length) studio.ink = uncovered
  if (Object.keys(studio).length) await delivery.json('private/studio.json', studio)
  const shots = Object.fromEntries(
    Object.entries(credits).filter(([key]) => [id, id + 'Back', id + 'IO'].includes(key)),
  )
  const source = {
    workflow: approved.workflow,
    shots,
    links: [...(product.url ? [product.url] : []), ...(product.evidence || [])],
    notes: product.note || product.scopeNote || '',
    revision: product.data?.assetId || old.modelUrl?.split('?')[0]?.split('/').at(-2) || 'legacy',
    adapter,
  }
  for (const suffix of ['NOTICE', 'KICAD-LICENSE']) {
    const file = publicFile('./assets/' + id + '-' + suffix + '.txt')
    if (existsSync(file)) await delivery.copy('licenses/' + suffix + '.txt', file)
  }
  return {
    product,
    scope,
    order,
    version,
    adapter,
    geometry,
    cover,
    viewer,
    fit,
    rig: await rewrite(JSON.parse(JSON.stringify(rig))),
    sources: source,
  }
}
if (o.id && !selected.has(o.id)) throw Error('不在本次确认的迁移名单中')
let count = 0,
  errors = 0
for (const [order, p] of products.entries()) {
  if (!selected.has(p.id) || (o.id && o.id !== p.id) || installed.has(p.id)) continue
  try {
    await publishDelivery(store, (out) => pack(p, order, out))
    console.log(++count, p.id)
  } catch (error) {
    errors++
    console.error(
      'FAILED',
      p.id,
      error.message.slice(0, 180),
      error.stack.split('\n').slice(1, 3).join(' ').slice(0, 236),
    )
  }
}
console.log(
  'inventory',
  store.inventory().items.length,
  'public',
  store.catalog('static').products.length,
  'failures',
  errors,
)
store.close()
if (errors) process.exitCode = 1
