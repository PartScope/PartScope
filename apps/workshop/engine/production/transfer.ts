import { sample, checked } from './mesh.ts'
import type { XY } from '../project-types.ts'
import type { Library } from '../library.ts'
import { z } from 'zod'
import { readFileSync, writeFileSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import sharp from 'sharp'
import { sha, hash, need, requireValue, safeURL, safeId } from '../util.ts'
import { addSource } from './intake.ts'
import { object, ident, sha256 } from './contract.ts'
import { artType, redraw } from './press.ts'

// Existing geometry generated in mm has no label planes in a locked GLB.
// Attach transparent, independently auditable transfers to those surfaces.
// Pixel input is NEVER the observed component itself. Only approved glyphs,
// vector marks and measured transforms are in the published atlas.
const read = (p: string): unknown => JSON.parse(readFileSync(p, 'utf8').replace(/^\uFEFF/, ''))
const plane = z.enum(['front', 'back'])
const measure = z.number().min(0.02).max(860)
const distance = z.tuple([measure, measure])
const proof = object({
  source: ident,
  box: z.tuple([
    z.number().nonnegative(),
    z.number().nonnegative(),
    z.number().positive(),
    z.number().positive(),
  ]),
})
const target = object({
  index: z.number().int().nonnegative().max(4095),
  kind: ident,
  ref: z.string().max(80),
  at: distance,
  size: distance,
  side: plane,
  angle: z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]),
  art: ident,
  proof: z.array(proof).min(1).max(8),
  quality: z.string().min(3).max(123),
  detail: z.string().max(350).optional(),
  ncc: z.number().min(-1).max(1).optional(),
  margin: z.number().optional(),
})
const mark = target.pick({ at: true, size: true, side: true, angle: true, art: true, proof: true })
const master = object({ area: z.enum(['die', 'face', 'board']), marks: artType.shape.marks })
export const transfers = object({
  format: z.literal('PartScope/transfer/1'),
  project: ident,
  product: ident,
  sku: z.string().max(140),
  layoutSHA256: sha256,
  art: z.record(ident, master),
  placements: z.array(target).min(1).max(900),
  boardMarks: z.array(mark).max(120),
})
export const evidence = object({
  format: z.literal('PartScope/transfer-sources/1'),
  project: ident,
  product: ident,
  sku: z.string().max(140),
  layoutSHA256: sha256,
  components: z
    .array(
      z
        .array(z.union([z.string().max(100), z.number(), z.null()]))
        .min(5)
        .max(16),
    )
    .min(1)
    .max(4096),
  sources: z.record(
    ident,
    object({
      sha256,
      px: z.tuple([z.number().int().positive(), z.number().int().positive()]),
      article: z.string().max(1200),
      url: z.string().max(1200),
    }),
  ),
})
const entry = object({
  key: ident,
  w: z.number(),
  h: z.number(),
  x: z.number(),
  y: z.number(),
  old: z.number(),
  area: master.shape.area,
  letters: z.array(z.string()),
  count: z.number().int(),
})
export const inkAtlas = object({
  format: z.literal('PartScope/ink-atlas/1'),
  product: ident,
  sku: z.string(),
  layout: sha256,
  image: sha256,
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  table: z.array(entry),
  placements: z.array(
    z.tuple([
      z.union([z.number(), ident]),
      measure,
      measure,
      measure,
      measure,
      z.union([z.literal(0), z.literal(1)]),
      target.shape.angle,
      ident,
      ident,
    ]),
  ),
})
type AtlasEntry = z.output<typeof entry>
type TransferCard =
  z.output<typeof target> | (z.output<typeof mark> & { index?: never; kind?: never; ref?: never })
function current(lib: Library, id: string, rev: number) {
  lib.compare(safeId(id), rev)
  const { doc } = lib.read(id),
    o = requireValue(doc.optics, '请先登记样品的实拍研究资料')
  need(o.sku === lib.read(o.product).doc.identity.sku && !doc.approval, '型号已变动或档案已签核')
  return { doc, o }
}
export async function transferSources(lib: Library, file: string, id: string, rev: number) {
  const pack = evidence.parse(read(file))
  const { doc, o } = current(lib, id, rev)
  need(
    pack.project === id &&
      pack.product === o.product &&
      o.sku === pack.sku &&
      hash(pack.components) === pack.layoutSHA256,
    '印刷面坐标与产品不匹配',
  )
  const root = realpathSync(dirname(file))
  const items = Object.entries(pack.sources)
  need(items.length >= 1 && items.length <= 40, '资料数量不合适')
  for (const [name, t] of items) {
    const paths = realpathSync(join(root, t.sha256 + '.jpg'))
    need(dirname(paths) === root && statSync(paths).size < 32e6, '请将来源图片按原始散列放入资料包')
    const url = safeURL(t.url)
    safeURL(t.article)
    const s = await addSource(
      lib,
      doc,
      {
        label: name,
        origin: new URL(url).hostname,
        url,
        owner: 'review',
        role: 'photo',
        view: 'detail',
        note: '局部丝印位置、字形与对应外观核对。图像高光不参与排印。',
        sha256: t.sha256,
        batch: doc.identity.batch,
      },
      { name: name + '.jpg', bytes: readFileSync(paths) },
    )
    need(s.width === t.px[0] && s.height === t.px[1], '原图像素数有变动 ' + name)
  }
  const setup = lib.putJSON(pack)
  if (o.transferSources !== setup) {
    o.transferSources = setup
    delete o.transfer
    rev = lib.commit(doc, rev, '登记板面尺寸、点位及印刷显微照片').rev
  }
  return { project: id, rev, setup, parts: pack.components.length, sources: items.length }
}
export function transferCatalog(lib: Library, id: string, rev: number) {
  const { doc, o } = current(lib, id, rev)
  const input = evidence.parse(lib.data(requireValue(o.transferSources, '本档案尚未登记印刷面的原始资料')))
  need(input.project === id && o.sku === input.sku && o.product === input.product, '印刷面原件和产品不符')
  for (const item of Object.values(input.sources)) {
    const src = doc.sources.find(
      (s) =>
        s.hash === item.sha256 && s.batch === doc.identity.batch && s.format === 'image' && !s.quarantine,
    )
    need(src && src.width === item.px[0] && src.height === item.px[1], '某一印刷面原件缺失或已隔离')
  }
  return { ...input, rev, receipt: o.transfer?.stamp }
}
export function checkPosition(source: z.output<typeof evidence>, plan: unknown) {
  const order = transfers.parse(plan)
  const { layoutSHA256, product, sku, project, art, placements, boardMarks } = order
  need(
    product === source.product &&
      project === source.project &&
      sku === source.sku &&
      layoutSHA256 === source.layoutSHA256,
    '对应的 PCB 型号或修订有变化',
  )
  const spots = new Set<number | string>(),
    used = new Set<string>()
  const cards: TransferCard[] = [...placements, ...boardMarks]
  for (const p of cards) {
    const item = Object.hasOwn(art, p.art) && art[p.art],
      key = p.index ?? p.art
    need(
      item &&
        item.marks.length &&
        item.marks.every(
          (m) =>
            ['legend', 'path', 'stamp', 'line', 'circle', 'box'].includes(m.type) && m.scope !== 'ambiguous',
        ),
      '丝印需可辨认且有可排印字形 ' + p.art,
    )
    need(!spots.has(key), '该元件有重复印刷层 ' + key)
    spots.add(key)
    used.add(p.art)
    if (p.index === undefined) need(item.area === 'board', '板面标志必须使用独立字层')
    else {
      const c = source.components[p.index]
      need(
        c && c[0] === p.kind && c.slice(1, 5).every((v, i) => v === [...p.at, ...p.size][i]),
        '目标器件与实物坐标不符 ' + key,
      )
      const back = c[5] === 1
      need(p.side === (back ? 'back' : 'front') && (!p.ref || c.includes(p.ref)), '料号或印刷面不符 ' + key)
      need(item.area === (c[0] === 'gpu' ? 'die' : 'face'), '不得将硅片文字铺到金属框或基板')
    }
    for (const f of p.proof) {
      const a = Object.hasOwn(source.sources, f.source) ? source.sources[f.source] : undefined,
        [x, y, w, h] = f.box
      need(a?.px && x + w <= a.px[0] && y + h <= a.px[1], '丝印原片或取样框无效 ' + key)
    }
  }
  need(used.size === Object.keys(art).length && used.size <= 72, '存在未对应实物的图案或超出单板排印上限')
  return order
}

function pack(records: AtlasEntry[]): [number, number] {
  // Non-rotating skyline. Respect reading directions, use a mip gutter,
  // and avoid a separate texture object for each of the repeated cans.
  const width = 4096,
    heights = new Uint16Array(width / 4),
    pad = 14
  const sequence = [...records].sort((a, b) => b.h - a.h || b.w - a.w)
  for (const rec of sequence) {
    const cols = Math.ceil((rec.w + 2 * pad) / 4)
    let best = Infinity,
      pos = 0
    for (let i = 0; i <= heights.length - cols; i++) {
      let v = 0
      for (let n = i; n < i + cols; n++) {
        v = Math.max(v, sample(heights, n))
        if (v >= best) break
      }
      if (v < best) {
        best = v
        pos = i
      }
    }
    rec.x = pos * 4 + pad
    rec.y = best + pad
    need(best + rec.h + 2 * pad <= 4096, '字样总面积超出本版图集容量，请拆分受检板面')
    heights.fill(best + rec.h + 2 * pad, pos, pos + cols)
  }
  return [width, 4 * Math.ceil(Math.max(...heights) / 4)]
}
const dieSizes: Record<string, XY> = {
  gpu: [16.16, 25.42],
  waterforce: [24.44, 30.47],
  pro6000: [24.44, 30.47],
  noctua4080: [24.45, 15.48],
}
export async function generateTransfers(
  lib: Library,
  id: string,
  rev: number,
  plan: unknown,
  {
    write = false,
    expected,
    proof = false,
    directory,
  }: { write?: boolean; expected?: string; proof?: boolean; directory?: string } = {},
) {
  const source = transferCatalog(lib, id, rev)
  const order = checkPosition(source, plan)
  const cards: TransferCard[] = [...order.placements, ...order.boardMarks]
  const table: AtlasEntry[] = [],
    rendered: Buffer[] = []
  let lines = 0
  for (const [key, art] of Object.entries(order.art)) {
    const copies = cards.filter((p) => p.art === key)
    const spot = requireValue(copies[0], 'Missing placement')
    let [a, b] = art.area === 'die' ? requireValue(dieSizes[source.product], '请先核对裸片尺寸') : spot.size
    if (spot.angle % 180) [a, b] = [b, a]
    const old = Math.max(...copies.flatMap((p) => p.proof.flatMap((t) => t.box.slice(-2))))
    const span =
      16 *
      Math.ceil(
        Math.max(
          spot.kind === 'gpu' ? 1872 : spot.kind === 'ddr' ? 1632 : spot.kind === 'can' ? 600 : 392,
          Math.min(1250, Math.max(a, b) * 79),
          old * 1.18,
        ) / 16,
      )
    need(span > old && span <= 2376, '原片需更大版面，请分区重绘 ' + key)
    const ratio = 160 / Math.max(a, b)
    const blank = await sharp({
      create: {
        width: Math.max(1, Math.round(a * ratio)),
        height: Math.max(1, Math.round(b * ratio)),
        channels: 4,
        background: '#00000000',
      },
    })
      .png()
      .toBuffer()
    const { bytes } = await redraw(
      blank,
      {
        family: key,
        sha256: sha(blank),
        marks: art.marks,
        reason: '依据本批照片单独排印，保留基材反射。',
        span: Math.max(768, span),
      },
      { transparent: true },
    )
    const png = await sharp(bytes).resize(span, span, { fit: 'inside', kernel: 'lanczos3' }).png().toBuffer()
    const { width: w, height: h, hasAlpha } = await sharp(png).metadata()
    need(hasAlpha && Math.max(w, h) > old, '未保留独立字层')
    const item = {
      key,
      w,
      h,
      old,
      area: art.area,
      letters: art.marks
        .filter((t) => t.type === 'legend')
        .map((t) => requireValue(t.label, 'Missing label')),
      count: copies.length,
      x: 0,
      y: 0,
    }
    lines += item.letters.length * copies.length
    table.push(item)
    rendered.push(png)
  }
  const [width, height] = pack(table)
  const page = await sharp({ create: { width, height, channels: 4, background: '#00000000' } })
    .composite(table.map(({ x, y }, i) => ({ input: checked(rendered[i]), left: x, top: y })))
    .webp({ lossless: true, effort: 4 })
    .toBuffer()
  const image = sha(page)
  const coordinates: z.output<typeof inkAtlas> = {
    format: 'PartScope/ink-atlas/1',
    product: source.product,
    sku: source.sku,
    layout: source.layoutSHA256,
    image,
    width,
    height,
    table,
    placements: cards.map(({ index, at, size, side, angle, art, kind }) => [
      index ?? art,
      ...at,
      ...size,
      side === 'back' ? 1 : 0,
      angle,
      art,
      kind || 'board',
    ]),
  }
  const tableBytes = Buffer.from(JSON.stringify(coordinates))
  const orderBytes = Buffer.from(JSON.stringify(order))
  const receipt = { order: sha(orderBytes), image, table: sha(tableBytes) }
  const { o, doc } = current(lib, id, rev)
  const stamp = hash({
    input: hash(lib.data(requireValue(o.transferSources, 'Missing transfer sources'))),
    ...receipt,
  })
  const same = o.transfer?.stamp === stamp
  if (write) {
    need(expected === stamp, '本次预览与印刷指纹不一致', 409, 'MISMATCH')
    if (!same) {
      lib.put(page)
      lib.put(tableBytes)
      lib.put(orderBytes)
      o.transfer = { ...receipt, stamp, placements: cards.length, artworks: table.length, lines }
      rev = lib.commit(doc, rev, '核对 ' + cards.length + ' 个印刷面与其定位原片，登记独立字层').rev
    }
  }
  if (directory) {
    mkdirSync(directory, { recursive: true })
    writeFileSync(join(directory, 'film.webp'), page)
    writeFileSync(join(directory, 'lookup.json'), tableBytes)
  }
  const png = proof
    ? await sharp(page)
        .resize(1920, 1920, { fit: 'inside' })
        .flatten({ background: '#515256' })
        .png()
        .toBuffer()
    : null
  if (directory && png) writeFileSync(join(directory, 'sheet.png'), png)
  return {
    info: {
      project: id,
      rev,
      stamp,
      unchanged: same,
      image,
      width,
      height,
      placements: cards.length,
      lines,
      artworks: table.length,
      bytes: page.length,
    },
    png,
  }
}
export function exportTransfers(lib: Library, id: string, rev: number, dir: string) {
  const { o } = current(lib, id, rev)
  const { stamp, table, image, order } = requireValue(o.transfer, '请先检入图集')
  const catalog = transferCatalog(lib, id, rev)
  checkPosition(catalog, lib.data(order))
  need(
    stamp ===
      hash({
        input: hash(lib.data(requireValue(o.transferSources, 'Missing transfer sources'))),
        image,
        table,
        order,
      }),
    '丝印凭证与资料不符',
  )
  const film = lib.get(image),
    lookup = lib.get(table),
    data = inkAtlas.parse(JSON.parse(lookup.toString('utf8')))
  need(
    sha(film) === image &&
      sha(lookup) === table &&
      data.image === image &&
      data.product === o.product &&
      data.sku === o.sku,
    '图集或版面与目标档案不匹配',
  )
  mkdirSync(dir, { recursive: true })
  const name = safeId(o.product) + '-ink-' + image.slice(0, 14)
  writeFileSync(join(dir, name + '.webp'), film)
  writeFileSync(join(dir, o.product + '.json'), lookup)
  return { project: id, rev, name, ...o.transfer }
}
export async function transferCLI(
  lib: Library,
  [cmd, path, id]: string[],
  opts: { rev?: number | string; out?: string; expected?: string; checkin?: boolean },
) {
  need(path, 'Missing transfer file')
  const rev = Number(opts.rev)
  if (cmd === 'ink-sources') return transferSources(lib, path, requireValue(id, 'Missing transfer id'), rev)
  if (cmd === 'ink-export') return exportTransfers(lib, path, rev, requireValue(opts.out, '需要指定导出目录'))
  const plan = transfers.parse(read(path))
  return (
    await generateTransfers(lib, plan.project, rev, plan, {
      expected: opts.expected,
      write: !!opts.checkin,
      directory: opts.out,
      proof: true,
    })
  ).info
}
