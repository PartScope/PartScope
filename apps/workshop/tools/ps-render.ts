import type { Crop, Reference, StationProduct } from './ps/station.ts'
import { at } from '../engine/coordinates.ts'
interface Opt {
  view?: string
  out?: string
  angle?: string
  focus?: string
  reference?: string
  module?: string
  dark?: boolean
  quiet?: boolean
}
interface Panel {
  title: string
  meta: string
  source: string
  crop?: Crop
  ref?: boolean
}
const defaults: Record<string, string> = { port: 'left', inside: 'top', macro: 'hero' }
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync, existsSync, mkdirSync, copyFileSync, statSync } from 'node:fs'
import sharp from 'sharp'
import { createCanvas } from '@napi-rs/canvas'
import { studioRender } from '../engine/crew/four/studio.ts'
import { args, readJSON, writeJSON, run, output } from './ps/common.ts'

const direction = (v: unknown): v is [number, number, number] =>
  Array.isArray(v) && v.length === 3 && v.every(Number.isFinite) && v.some(Boolean)
const angles = new Set([
  'top',
  'bottom',
  'hero',
  'left',
  'north',
  'front',
  'side',
  'inboard',
  'low',
  'rim',
  'rear',
])
const views = ['top', 'bottom', 'port', 'hero', 'inside', 'macro']
const labels = ['正面', '背面', '接口面', '装配', '内部', '局部']
const list = <T>(q: T | T[] | undefined): T[] => (q == null ? [] : Array.isArray(q) ? q : [q])
const imagePath = (dir: string, name: string) => resolve(dir, name + '.jpg')
export function lens(
  product: Pick<StationProduct, 'components' | 'views' | 'modules'>,
  name: string,
  opt: Opt = {},
) {
  const cfg = product.views || {},
    all = product.components.map((c) => c.id)
  const value = (key: string): unknown => (Object.hasOwn(cfg, key) ? Reflect.get(cfg, key) : undefined)
  const findFocus = (key: string): string[] => {
    const field = value(key)
    if (field == null) return []
    if (typeof field === 'string') return [field]
    if (Array.isArray(field) && field.every((id: unknown): id is string => typeof id === 'string'))
      return field
    throw Error('Invalid view focus ' + key)
  }
  const omit = name === 'inside' ? list(cfg.hide) : name === 'macro' ? list(cfg.macroHide) : []
  const focus = opt.focus
    ? opt.focus.split(',')
    : name === 'macro'
      ? list(cfg.focus)
      : findFocus(name + 'Focus')
  // Interchangeable components occupy the same seat. A detail shot can
  // request a different insert without showing two assembled at once.
  const options = product.modules?.options || []
  if (opt.module && !options.some((o) => o.id === opt.module)) throw Error('没有该选配分件 ' + opt.module)
  const choice =
    options.find((o) => o.id === opt.module) || options.find((o) => o.ids.some((id) => focus.includes(id)))
  const hidden = choice ? options.filter((o) => o !== choice).flatMap((o) => o.ids) : list(cfg.defaultHidden)
  const remove = [...new Set([...hidden, ...omit])]
  const angle = opt.angle || value(name) || defaults[name] || name
  const only =
    name === 'macro' && cfg.isolate ? focus : remove.length ? all.filter((s) => !remove.includes(s)) : []
  const custom = direction(angle)
  if (!custom && (typeof angle !== 'string' || !angles.has(angle))) throw Error('机位无效 ' + angle)
  if (name === 'macro' && !focus.length) throw Error('请用 views.focus 或 --focus 指定特写分件')
  if (remove.length && !only.length) throw Error('必须至少保留一件可见实体')
  for (const id of [...focus, ...remove])
    if (!all.includes(id)) throw Error('机位 ' + name + ' 引用了不存在的分件 ' + id)
  const up = value(name + 'Up') ?? (name === 'hero' && !opt.angle ? cfg.camera?.normal?.up : undefined)
  if (up !== undefined && !direction(up)) throw Error('机位朝上方向无效 ' + name)
  return {
    width: 1600,
    height: 1120,
    only,
    focus,
    ...(up ? { up } : {}),
    angle: custom ? 'hero' : angle,
    custom: custom ? angle : undefined,
    lights: !opt.dark,
    exposure: cfg.exposure || 0,
    yaw: cfg.yaw || 0,
  }
}
function label(width: number, text: string, sub: string) {
  const c = createCanvas(width, 42),
    g = c.getContext('2d')
  g.fillStyle = '#121b25'
  g.fillRect(0, 0, width, 42)
  g.fillStyle = '#56dbc7'
  g.font = 'bold 17px "Segoe UI", "Microsoft YaHei", sans-serif'
  g.fillText(text, 16, 27, width - 24)
  if (sub) {
    g.fillStyle = '#b0c1d6'
    g.font = '16px "Microsoft YaHei",sans-serif'
    g.textAlign = 'right'
    g.fillText(sub, width - 13, 26, width * 0.73)
  }
  return c.toBuffer('image/png')
}
async function panel(file: string, width: number, height: number, crop?: Crop, ref?: boolean) {
  let src = sharp(file)
  if (crop) {
    const [left, top, w, h] = crop
    src = src.extract({ left, top, width: w, height: h })
  }
  return src
    .resize(width, height, { fit: 'contain', background: ref ? '#212932' : '#192735' })
    .flatten({ background: '#202934' })
    .png()
    .toBuffer()
}
async function compose(
  file: string,
  items: Panel[],
  cols: number,
  rows: number,
  width: number,
  height: number,
) {
  const gap = 6,
    w = cols * (width + gap) + gap,
    h = rows * (height + gap) + gap,
    blocks: { left: number; top: number; input: Buffer }[] = []
  if (Math.max(w, h) > 1600) throw Error('拼图过大')
  for (let i = 0; i < items.length; i++) {
    const { title, meta, source, crop, ref } = at(items, i)
    const left = gap + (i % cols) * (width + gap),
      top = gap + Math.floor(i / cols) * (height + gap)
    blocks.push(
      { left, top, input: label(width, title, meta) },
      { left, top: top + 42, input: await panel(source, width, height - 42, crop, ref) },
    )
  }
  await sharp({ create: { width: w, height: h, channels: 3, background: '#080f17' } })
    .composite(blocks)
    .jpeg({ quality: 89, chromaSubsampling: '4:4:4', mozjpeg: true })
    .toFile(file)
}
export async function renderProduct(file: string, opt: Opt = {}) {
  const product = readJSON<StationProduct>(file),
    dir = dirname(resolve(file)),
    out = opt.out ? resolve(opt.out) : resolve(dir, 'proof'),
    input = resolve(dir, product.model)
  const data = readFileSync(input),
    info = statSync(input)
  const requested = opt.view ? [opt.view] : views
  if (opt.view && !views.includes(opt.view) && !angles.has(opt.view)) throw Error('未知视角 ' + opt.view)
  const refs: Reference[] = list(product.views?.references).map((r) =>
    typeof r === 'string' ? { path: r, view: 'top' } : r,
  )
  if (opt.reference) refs.unshift({ path: resolve(opt.reference), view: 'top', label: '实物参考' })
  for (const r of refs)
    if (!views.includes(r.view) || !existsSync(resolve(dir, r.path)))
      throw Error('请检查对照图的视角或路径 ' + JSON.stringify(r))
  const work = opt.view ? resolve(out, 'detail') : out
  mkdirSync(work, { recursive: true })
  if (!opt.view && existsSync(imagePath(out, 'sheet')) && !existsSync(resolve(out, 'round1'))) {
    const old = resolve(out, 'round1')
    mkdirSync(old)
    for (const f of ['sheet.jpg', 'compare.jpg', 'render.json'])
      if (existsSync(resolve(out, f))) copyFileSync(resolve(out, f), resolve(old, f))
  }
  const shots: (Omit<Awaited<ReturnType<typeof studioRender>>, 'image'> & {
    name: string
    angle: string | number[]
    focus: string[]
    lights: boolean
    visible: number
  })[] = []
  for (const name of requested) {
    const cfg = lens(product, name, opt)
    const { image, ...camera } = await studioRender(data, cfg)
    const where = imagePath(work, name)
    await sharp(image).jpeg({ quality: 94, chromaSubsampling: '4:4:4' }).toFile(where)
    shots.push({
      name,
      angle: cfg.custom || cfg.angle,
      focus: cfg.focus,
      lights: cfg.lights,
      ...camera,
      visible: cfg.only.length || product.components.length,
    })
    if (!opt.quiet) console.error(name, where, camera.sizeMM)
  }
  if (opt.view) return { view: imagePath(work, opt.view), shots }
  const sheet = imagePath(out, 'sheet')
  const items = views.map((v, i) => ({
    title: String(i + 1).padStart(2, '0') + '   ' + at(labels, i),
    meta: v.toUpperCase(),
    source: imagePath(work, v),
  }))
  await compose(sheet, items, 2, 3, 728, 522)
  const pairs: Panel[] = []
  for (const r of refs.slice(0, 5)) {
    const i = views.indexOf(r.view)
    pairs.push(
      {
        title: '实物',
        meta: r.label || at(labels, i),
        source: resolve(dir, r.path),
        crop: r.crop,
        ref: true,
      },
      { ...at(items, i), title: '模型  /  ' + at(labels, i), crop: r.renderCrop },
    )
  }
  const compare = pairs.length ? imagePath(out, 'compare') : null
  if (compare)
    await compose(
      compare,
      pairs,
      2,
      pairs.length / 2,
      790,
      Math.min(675, Math.floor(1594 / (pairs.length / 2)) - 6),
    )
  const meta = {
    id: product.id,
    at: new Date().toISOString(),
    inputBytes: info.size,
    inputTime: info.mtimeMs,
    shots,
    references: refs.slice(0, 5),
  }
  writeJSON(resolve(out, 'render.json'), meta)
  return { sheet, compare, views: shots.length, hdr: shots.every((s) => s.hdr && s.ibl) }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await run(async () => {
    const [[file], opt] = args('out angle view focus reference module', 'dark quiet')
    if (!file || opt.help)
      return console.log(
        'ps-render product.json [--out DIR] [--view top|bottom|port|hero|inside|macro --angle hero --focus id1,id2] [--module id] [--reference photo.png] [--dark]',
      )
    output(await renderProduct(file, opt))
  })
