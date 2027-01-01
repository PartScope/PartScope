import { checked } from './mesh.ts'
import type { Source } from '../project-types.ts'
// Independent, local-only optical studies for catalog cards produced before
// the assembly contract. This association cannot certify the parent model.
import type { Library } from '../library.ts'
import sharp from 'sharp'
import { z } from 'zod'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { dirname, resolve, basename } from 'node:path'
import { object, ident, microType, sha256 } from './contract.ts'
import { design } from '../project.ts'
import { addSource } from './intake.ts'
import { safeId, need, requireValue, hash, safeURL } from '../util.ts'

const source = object({
  id: ident,
  file: z.string().min(1).max(190),
  hash: sha256,
  note: z.string().min(4).max(600),
  role: z.enum(['die', 'datasheet', 'identification', 'report', 'detail', 'drawing']),
  url: z.string().max(1400),
  download: z.string().max(1400).optional().nullable(),
})
const bundle = object({
  format: z.literal('PartScope/microscopy/1'),
  product: ident,
  project: ident,
  sku: z.string().min(1).max(170),
  parts: z.record(ident, z.number().int().nonnegative().max(4500)),
  sources: z.array(source).min(1).max(120),
  microscopy: z.array(microType).min(1).max(35),
})
type Micrograph = z.output<typeof microType>
export interface OpticalStudy {
  product: string
  sku: string
  stamp: string
  parts: Record<string, number>
  dies: ReturnType<typeof card>[]
  microscopy: Micrograph[]
  refs: Pick<z.output<typeof source>, 'id' | 'note' | 'hash' | 'role'>[]
  surfaces?: import('./relief.ts').ReliefMap[]
}
function unique<T extends { id: string }>(items: T[]) {
  const m = new Map(items.map((t) => [t.id, t]))
  need(m.size === items.length, '不能使用重复的显微资料或区域编号')
  return m
}
export const kindOf = (d: Pick<Micrograph, 'layers'>) =>
  d.layers.some((l) => !l.kind || l.kind === 'die')
    ? 'die'
    : d.layers.some((l) => l.kind === 'package')
      ? 'package'
      : 'architecture'
function inside([x, y, w, h]: [number, number, number, number], s: Source) {
  need(
    s.width && s.height && x + w <= s.width + 0.01 && y + h <= s.height + 0.01,
    '像素范围超出显微原片 ' + s.label,
  )
}
export function validateLayers(
  layers: Micrograph['layers'],
  origin: ReadonlyMap<string, Source>,
  src: ReadonlyMap<string, { role: string }>,
) {
  unique(layers)
  for (const l of layers) {
    const s = origin.get(l.source),
      role = src.get(l.source)?.role
    const expected = {
      package: ['detail', 'identification', 'report'],
      architecture: ['drawing', 'datasheet', 'report'],
      die: ['die'],
    }[l.kind || 'die']
    need(
      role && expected.includes(role) && s?.format === 'image',
      '显微照片、封装微距、架构说明必须分别标明，不能相互代替 ' + l.id,
    )
    inside(l.crop, s)
    unique(l.regions)
    for (const r of l.regions) {
      need(origin.has(r.source), '显微区域没有资料依据 ' + r.id)
      const area = r.points.reduce((a, [x, y], i, q) => {
        const [u, v] = checked(q[(i + 1) % q.length])
        return a + x * v - y * u
      }, 0)
      need(Math.abs(area) > 1e-6, '显微区域面积无效 ' + r.id)
      if (r.correspondence)
        need(
          layers.some((b) => b !== l && b.regions.some((z) => z.id === r.correspondence)),
          '显微区域缺少对应目标 ' + r.id,
        )
    }
  }
}
const card = (die: Micrograph, parts: Record<string, number>) => ({
  id: die.id,
  name: die.name,
  subtitle: die.subtitle,
  area: die.area,
  part: checked(parts[die.area]),
  kind: kindOf(die),
})
export async function readStudy(lib: Library, path?: string, rev = 0) {
  need(path, 'Missing optics manifest')
  const r = bundle.parse(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')))
  const id = safeId(r.project),
    product = safeId(r.product)
  need(id.startsWith('optics-') && product !== id, '请在独立研究档案中登记')
  lib.compare(id, rev)
  const original = lib.read(product).doc
  need(original.identity.sku === r.sku, '显微资料与商品 SKU 不一致')
  const stamp = hash(r)
  if (rev) {
    const prior = lib.read(id, rev).doc
    need(prior.optics?.product === product && prior.optics.sku === r.sku, '不能覆盖其它工程或替换已有型号')
    if (prior.optics.stamp === stamp) return { id, product, rev, unchanged: true }
  }
  const src = unique(r.sources),
    origin = new Map<string, Source>()
  unique(r.microscopy)
  const doc = design({
    id,
    category: original.category,
    identity: {
      ...original.identity,
      name: checked(r.microscopy[0]).name + ' · 研究档案',
      batch: '显微参考 · ' + product,
    },
  })
  const root = realpathSync(dirname(path))
  for (const el of r.sources) {
    const item = el.file
    need(item === basename(item) && !/[\\/:]/.test(item) && item !== '.' && item !== '..', '原图名称无效')
    const file = realpathSync(resolve(root, item))
    need(dirname(file) === root && statSync(file).size <= 64 * 1024 * 1024, '原图须在工单目录内并小于 64 MiB')
    const url = safeURL(el.url)
    const s = await addSource(
      lib,
      doc,
      {
        label: el.id,
        origin: new URL(url).hostname,
        url,
        owner: 'review',
        role: 'photo',
        view: 'detail',
        note: el.note,
        sha256: el.hash,
        batch: doc.identity.batch,
      },
      { name: item, bytes: readFileSync(file) },
      { microscope: el.role === 'die' || el.role === 'drawing' },
    )
    origin.set(el.id, s)
  }
  for (const d of r.microscopy) {
    const s = origin.get(d.proof.source)
    need(s && Object.hasOwn(r.parts, d.area), '裸片资料或实物对应关系不完整')
    if (d.proof.box) inside(d.proof.box, s)
    validateLayers(d.layers, origin, src)
  }
  doc.optics = {
    product,
    sku: r.sku,
    stamp,
    parts: r.parts,
    dies: r.microscopy.map((q) => card(q, r.parts)),
    microscopy: r.microscopy,
    refs: r.sources.map(({ id, note, hash, role }) => ({ id, note, hash, role })),
  }
  const out = lib.commit(doc, rev, '登记显微照片、功能分区及证据局限')
  return {
    id,
    rev: out.rev,
    product,
    dies: doc.optics.dies,
    regions: r.microscopy.reduce((n, d) => n + d.layers.reduce((a, l) => a + l.regions.length, 0), 0),
  }
}
export function studies(lib: Library, project: string | undefined, rev: string | null) {
  if (!project) {
    type Surface = Pick<import('./relief.ts').ReliefMap, 'side' | 'domainMm' | 'coverage' | 'check'> & {
      url: string
    }
    const list: {
      id: string
      rev: number
      product: string
      sku: string
      dies: OpticalStudy['dies']
      surfaces: Surface[]
    }[] = []
    for (const { id } of lib.db
      .prepare("SELECT DISTINCT id FROM revisions WHERE id LIKE 'optics-%'")
      .iterate()) {
      need(typeof id === 'string', 'Invalid study id')
      const { doc, rev } = lib.read(id)
      if (!doc.optics) continue
      const { product, sku, dies } = doc.optics
      if (lib.read(product).doc.identity.sku === sku)
        list.push({
          id,
          rev,
          product,
          sku,
          dies,
          surfaces: (doc.optics.surfaces || []).map(({ side, model, domainMm, coverage, check }) => ({
            side,
            domainMm,
            coverage,
            check,
            url: '/api/relief/' + id + '/' + side + '?rev=' + rev + '&hash=' + model,
          })),
        })
    }
    return list
  }
  const { doc, rev: at } = lib.read(safeId(project))
  const x = requireValue(doc.optics, '研究档案不存在', 404)
  need(
    Number(rev) === at && lib.read(x.product).doc.identity.sku === x.sku,
    '参考修订或 SKU 已变更',
    409,
    'STALE',
  )
  const sources = x.refs.map((q) => {
    const s = requireValue(
      doc.sources.find((i) => i.hash === q.hash && i.display && !i.quarantine),
      '参考图像缺失',
    )
    return {
      ...q,
      url: s.url,
      width: s.width,
      height: s.height,
      ...(s.overview
        ? { overview: s.overview, detail: '/api/optics/' + doc.id + '/' + s.id + '?rev=' + at }
        : {}),
      image: '/api/projects/' + doc.id + '/source/' + s.id + '/image?hash=' + s.display,
    }
  })
  return { id: doc.id, rev: at, product: x.product, sku: x.sku, microscopy: x.microscopy, sources }
}

// Read just the requested working area of a microscope source. The detail
// image never becomes an installation asset, and is not retained globally.
let pending = 0
export async function opticalWindow(lib: Library, id: string, ref: string, params: URLSearchParams) {
  const { doc, rev } = lib.read(safeId(id))
  need(doc.optics && Number(params.get('rev')) === rev, '显微资料已更新，请重新打开', 409, 'STALE')
  const s = doc.sources.find((q) => q.id === ref && q.overview && !q.quarantine)
  need(
    s && s.width && s.height && doc.optics.refs.some((a) => a.hash === s.hash) && s.format === 'image',
    '原始视野不可用',
    404,
  )
  const value = (k: string) => (params.has(k) ? Number(params.get(k)) : NaN)
  const left = value('x'),
    top = value('y'),
    width = value('w'),
    height = value('h')
  need(
    [left, top, width, height].every(Number.isSafeInteger) &&
      left >= 0 &&
      top >= 0 &&
      width > 0 &&
      height > 0 &&
      left + width <= s.width &&
      top + height <= s.height,
    '显微范围超出原片',
  )
  need(pending < 2, '正在读取上一幅显微照片', 429)
  pending++
  try {
    return await sharp(lib.get(s.hash), { limitInputPixels: 150000000, failOn: 'error' })
      .extract({ left, top, width, height })
      .resize(3072, 2560, { fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 97, chromaSubsampling: '4:4:4' })
      .toBuffer()
  } finally {
    pending--
  }
}
