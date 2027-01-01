import type { z } from 'zod'
import { printInput, type FilmLayer } from '../engine/crew/four/optics.ts'
type Line = z.input<typeof printInput>['lines'][number]
interface InkSpec {
  source: string
  span?: number
  mode?: 'text' | 'alpha' | 'original-alpha' | 'luminance' | 'negative'
  low?: number
  high?: number
  tint?: string
  crop?: [number, number, number, number]
  lines?: (Omit<Line, 'text' | 'weight'> & {
    type?: string
    scope?: string
    label?: string
    text?: string
    weight?: string | number
    space?: number
  })[]
}
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { filmPixels } from '../engine/crew/four/optics.ts'
import { args, readJSON, save, writeJSON, output, run } from './ps/common.ts'

// Source frames set the physical aspect ratio. Glyph strokes are rendered
// by the existing OpenType press and never sampled from the photo.
export async function ink(spec: InkSpec, dir = process.cwd()) {
  const { source, span = 2048, mode = 'text', low = 55, high = 186, tint } = spec
  if (!source) throw Error('请填入有字样或图案的实拍来源 source')
  const bytes = readFileSync(resolve(dir, source))
  const { width, height } = await sharp(bytes).metadata()
  const crop: NonNullable<InkSpec['crop']> = spec.crop || [0, 0, width, height]
  if (crop.length !== 4 || !crop.every(Number.isInteger) || crop[2] <= 0 || crop[3] <= 0)
    throw Error('crop 必须是 [x,y,w,h] 像素框')
  if (!Number.isInteger(span) || span < 768 || span > 4096) throw Error('重绘长边应在 768 至 4096 之间')
  if (!['text', 'alpha', 'original-alpha', 'luminance', 'negative'].includes(mode) || !(low < high))
    throw Error('请检查图层模式和阈值')
  if (tint && !/^#[0-9a-f]{6}$/i.test(tint)) throw Error('tint 应为 #RRGGBB')
  const lines = (spec.lines || []).map(({ label, text, weight, tracking, space, ...q }) => {
    const value = label || text
    if ((q.type && q.type !== 'legend') || !value?.trim?.() || q.scope === 'ambiguous')
      throw Error('仅能重绘已辨读的字符，未读字段请留空')
    return {
      text: value,
      weight: printInput.shape.lines.element.shape.weight.parse(String(weight || 500)),
      tracking: tracking ?? space ?? 0,
      ...q,
    }
  })
  if (mode === 'text' && !lines.length) throw Error('未提供可读的字样')
  const frame = { source: 'ref', crop, span }
  const film: FilmLayer =
    mode === 'text' ? { ...frame, kind: 'print', lines } : { ...frame, kind: 'art', mode, low, high, tint }
  const layer = await filmPixels(
    { get: () => bytes },
    { sources: [{ id: 'ref', hash: 'ref', format: 'image', width, height }] },
    film,
    [crop[2], crop[3]],
  )
  const meta = await sharp(layer).metadata()
  const stats = await sharp(layer).stats()
  if (!meta.hasAlpha || !stats.channels.at(-1)?.max) throw Error('没有可见的透明字层')
  return {
    bytes: layer,
    meta: { source, crop, mode, lines, size: [meta.width, meta.height], alpha: meta.hasAlpha },
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  await run(async () => {
    const [[file], o] = args('out')
    if (o.help || !file)
      return console.log(
        'ps-ink spec.json --out text.png  ·  source, crop [x,y,w,h], span, lines [{label,rect:[x%,y%,w%,h%]}]  ·  图形 mode: alpha | original-alpha | luminance | negative',
      )
    if (!o.out?.toLowerCase().endsWith('.png')) throw Error('缺少 --out 名称.png')
    const { bytes, meta } = await ink(readJSON(file), dirname(resolve(file)))
    save(o.out, bytes)
    writeJSON(o.out + '.json', meta)
    output({ ...meta, file: o.out })
  })
