// Evidence for a mould compound / marking variant is attached to a particular
// frame. Keep raw filenames local. Only the declared, decoded images can be served.
import type { GLTF } from '@gltf-transform/core'
import { z } from 'zod'
import type { Library } from './library.ts'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import { resolve, relative, isAbsolute, sep } from 'node:path'
import sharp from 'sharp'
import { need, uid, safeId } from './util.ts'
const plain = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 1500) : '')
const validURL = (url: unknown) => (typeof url === 'string' && /^https?:\/\//i.test(url) ? url : undefined)
const issue = (list: string[], id: string, msg: string) => list.push(id + ' · ' + msg)
const fields = ['raw', 'restored', 'ink', 'proof', 'installedInk', 'side'] as const
const lineEntry = z.object({
  text: z.string().optional(),
  family: z.string().optional(),
  weight: z.union([z.number(), z.string()]).optional(),
  rect: z.array(z.number()).optional(),
})
const lineList = z.array(z.union([z.string(), lineEntry])).catch([])
const filename = z.string().optional().catch(undefined)
const packageEntry = z.object({
  id: z.string().optional(),
  parts: z.array(z.string()).catch([]),
  label: z.string().optional(),
  grade: z.string().optional(),
  relationship: z.string().catch('unresolved'),
  note: z.string().optional(),
  installedNote: z.string().optional(),
  source: z
    .object({
      title: z.string().optional(),
      url: z.string().optional(),
      owner: z.string().optional(),
      origin: z.string().optional(),
      crop: z.array(z.number()).optional().catch(undefined),
      redistributable: z.boolean().optional(),
    })
    .nullish(),
  lines: lineList,
  installedLines: lineList,
  raw: filename,
  restored: filename,
  ink: filename,
  proof: filename,
  installedInk: filename,
  side: filename,
})
type Picture = { url: string; width: number; height: number; alpha: boolean }
type PlateProduct = { id: string; components: { id: string }[] }
type PlateOptions = {
  put?: (data: Buffer, i: number) => string | Promise<string>
  materials?: GLTF.IMaterial[]
  include?: (entry: z.output<typeof packageEntry>, field: (typeof fields)[number]) => boolean
}
function lines(items: z.output<typeof lineList>) {
  return items
    .slice(0, 32)
    .map((item) => {
      const v = typeof item === 'string' ? { text: item } : item
      return {
        text: plain(v.text),
        family: plain(v.family),
        weight: String(v.weight || ''),
        rect: v.rect?.slice(0, 4),
      }
    })
    .filter((v) => v.text)
}
export interface PackagePlate {
  id: string
  parts: string[]
  label: string
  grade?: string
  relationship: string
  source: { title: string; url?: string; crop?: number[]; owner?: string; origin?: string }
  lines: ReturnType<typeof lines>
  installedLines: ReturnType<typeof lines>
  note: string
  installedNote: string
  sample: boolean
  images: Partial<Record<(typeof fields)[number], Picture>>
}
export function localMedia(dir: string, filename: string) {
  need(typeof filename === 'string' && filename.length > 0 && !isAbsolute(filename), '请使用相对文件名')
  const path = realpathSync(resolve(dir, filename)),
    sub = relative(realpathSync(dir), path)
  need(sub && sub !== '..' && !sub.startsWith('..' + sep) && !isAbsolute(sub), '图片必须在工件目录内')
  return path
}
export async function packagePlates(
  dir: string,
  p: PlateProduct,
  { put, materials = [], include }: PlateOptions = {},
) {
  const path = resolve(dir, 'packages.json'),
    warnings: string[] = [],
    plates: PackagePlate[] = [],
    pictures = new Map<string, Picture>(),
    used = new Set<string>()
  if (!existsSync(path)) return { plates, warnings }
  const ids = new Set(p.components.map((q) => q.id))
  async function file(name: string) {
    if (!put || !name) return
    const key = localMedia(dir, name)
    if (!pictures.has(key)) {
      const src = sharp(key, { limitInputPixels: 64000000, failOn: 'error' }),
        m = await src.metadata()
      need(
        ['png', 'jpeg', 'webp', 'avif'].includes(m.format) &&
          m.width &&
          m.height &&
          (!m.pages || m.pages === 1),
        '需要单帧常规图片',
      )
      const data = await src
        .rotate()
        .resize({ width: 4096, height: 4096, fit: 'inside', withoutEnlargement: true })
        .webp({ lossless: !!m.hasAlpha, quality: 96, effort: 3 })
        .toBuffer()
      const url = await put(data, pictures.size)
      pictures.set(key, { url, width: m.width, height: m.height, alpha: m.hasAlpha })
    }
    return pictures.get(key)
  }
  let raw: unknown
  try {
    raw = JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    return { plates, warnings: ['封装对照清单无法读取，保留当前帧'] }
  }
  const list = z.object({ packages: z.array(z.unknown()) }).safeParse(raw).data
  if (!list) return { plates, warnings: ['封装对照清单缺少 packages 数组'] }
  for (const item of list.packages) {
    const q = packageEntry.safeParse(item).data
    if (!q) {
      warnings.push('封装对照清单参数无效')
      continue
    }
    const id = plain(q?.id)
    if (!id || used.has(id)) {
      warnings.push('封装编号缺失或重复 ' + id)
      continue
    }
    used.add(id)
    const parts = q.parts.filter((k) => ids.has(k))
    if (!parts.length) {
      issue(warnings, id, '没有可定位的模型分件')
      continue
    }
    const relationship = ['same-device', 'same-package', 'comparison', 'unresolved'].includes(q.relationship)
      ? q.relationship
      : 'unresolved'
    const source = {
      title: plain(q.source?.title),
      url: validURL(q.source?.url),
      crop:
        q.source?.crop?.length === 4 && q.source.crop.every?.(Number.isFinite) ? q.source.crop : undefined,
    }
    if (q.source?.owner === 'measurement') {
      const origin = plain(q.source.origin)
      need(
        origin && !/(?:[a-z]:[\\/]|file:|\\\\|^\/)/i.test(origin),
        '请用工程名称和测量方法描述丝印来源，勿导出本机路径',
      )
      Object.assign(source, { owner: 'measurement', origin })
    }
    const plate: PackagePlate = {
      id,
      parts,
      label: plain(q.label) || id,
      grade: q.grade,
      relationship,
      source,
      lines: lines(q.lines),
      installedLines: lines(q.installedLines),
      note: plain(q.note),
      installedNote: plain(q.installedNote),
      sample: materials.some((m) => m.extras?.partscopeMarkId === id && m.extras?.partscopeMark === 'sample'),
      images: {},
    }
    if (relationship === 'unresolved') {
      if (!plate.note) issue(warnings, id, '请说明未辨认的部分')
    } else {
      if (!source.crop || !source.title) issue(warnings, id, '待补原片来源与裁框')
      if (!q.raw || !q.restored || !q.proof) issue(warnings, id, '缺少原片、去光底材或上模微距')
      if (plate.lines.length && (!q.ink || plate.lines.some((l) => !l.family)))
        issue(warnings, id, '有可读文字，待补字层或字族')
    }
    for (const k of fields)
      if (q[k] && (!include || include(q, k))) {
        try {
          const image = await file(q[k])
          if (image) {
            plate.images[k] = image
            if ((k === 'ink' || k === 'installedInk') && !image.alpha) issue(warnings, id, '字层缺透明通道')
          }
        } catch {
          issue(warnings, id, '无法读取图片 ' + k)
        }
      }
    plates.push(plate)
  }
  return { plates, warnings }
}
export async function previewPlates(lib: Library, dir: string, p: PlateProduct, materials: GLTF.IMaterial[]) {
  if (!dir || !existsSync(resolve(dir, 'packages.json'))) return { plates: [], warnings: [] }
  const key = uid('ink'),
    images: string[] = []
  const result = await packagePlates(dir, p, {
    materials,
    put: (data: Uint8Array, i: number) => {
      images.push(lib.put(data))
      return '/api/crew/' + p.id + '/ink?sheet=' + key + '&image=' + i
    },
  })
  if (images.length) lib.cache('ink/' + p.id + '/' + key, { images })
  return result
}
export function plateBytes(lib: Library, id: string, params: URLSearchParams) {
  const key = safeId(params.get('sheet')),
    index = Number(params.get('image'))
  need(/^ink-[\da-f]{14}$/.test(key) && Number.isSafeInteger(index) && index >= 0, '未找到该版图片', 404)
  const data = z
    .object({ images: z.array(z.string()) })
    .safeParse(lib.cache('ink/' + safeId(id) + '/' + key)).data
  const digest = data?.images[index]
  need(digest, '找不到该版封装原片', 404)
  return lib.get(digest)
}
