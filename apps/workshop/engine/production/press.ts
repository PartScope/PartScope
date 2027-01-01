import { sample } from './mesh.ts'
import type { SKRSContext2D } from '@napi-rs/canvas'
import { GlobalFonts, createCanvas, Path2D, loadImage } from '@napi-rs/canvas'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { z } from 'zod'
import { need } from '../util.ts'
import { stamp } from './marks.ts'
import { object, ident } from './contract.ts'

GlobalFonts.registerFromPath(
  fileURLToPath(new URL('../../lib/type/Inter.woff2', import.meta.url)),
  'PartScope Inter',
)
const ink = z.string().regex(/^#[0-9a-fA-F]{6}$/)
const point = z.number().min(-5).max(105)
const frame = z.tuple([point, point, z.number().positive().max(110), z.number().positive().max(110)])
const angle = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]).default(0)
const mark = object({
  type: z.enum(['legend', 'line', 'circle', 'box', 'trace', 'path', 'stamp', 'obscure']),
  emblem: ident.optional(),
  rect: frame,
  ink: ink.optional(),
  turn: angle,
  label: z.string().trim().min(1).max(96).optional(),
  stroke: z.number().min(0).max(40).default(0),
  weight: z.enum(['400', '500', '600', '700', '800', '900']).default('600'),
  space: z.number().min(-0.18).max(1).default(0),
  family: z.enum(['engraved', 'sans', 'condensed', 'bold-italic', 'impact']).default('engraved'),
  radius: z.number().min(0).max(50).default(0),
  // Vector paths use a 100 x 100 local coordinate system. No SVG/XML, links,
  // external font references, scripts or raster data in the input.
  path: z
    .string()
    .regex(/^[MLHVQTCSAZmlhvqtcsaz0-9 .,+-]+$/)
    .max(12000)
    .optional(),
  threshold: z.number().int().min(1).max(254).optional(),
  inverse: z.boolean().optional(),
  scope: z.enum(['legible', 'symbol', 'ambiguous']).default('legible'),
})
export const artType = object({
  family: ident,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  map: z.number().int().min(0).max(15).default(0),
  // Normalised centre, width and height followed by clockwise rotation.
  // Some upstream UV islands keep the obliquity of the calibrated macro.
  window: z
    .tuple([
      point,
      point,
      z.number().positive().max(150),
      z.number().positive().max(150),
      z.number().min(-180).max(180),
    ])
    .optional(),
  mirrorX: z.boolean().optional(),
  orientation: angle,
  side: z.enum(['front', 'back']).default('front'),
  proof: z.number().int().min(0).max(12).default(0),
  wrap: z.enum(['mould', 'lid']).optional(),
  stock: ink.optional(),
  foil: ink.optional(),
  ink: ink.default('#aaaaa5'),
  span: z.number().int().min(768).max(4096).default(1536),
  corroboration: z
    .array(
      object({
        url: z
          .string()
          .url()
          .regex(/^https:\/\//)
          .max(600),
        use: z.string().min(5).max(240),
      }),
    )
    .max(8)
    .optional(),
  reason: z.string().trim().min(8).max(520),
  marks: z.array(mark).max(210),
})

// License notices for these fonts are shipped alongside the font files.
export type ArtSheet = z.output<typeof artType>
type Mark = z.output<typeof mark>
const typefaces = [
  ['PartScopeImpact10.ttf', 'PartScope Impact 10'],
  ['PartScopeImpact22.ttf', 'PartScope Impact 22'],
  ['IBMPlexMono-Medium.ttf', 'PartScope Mono Medium'],
  ['IBMPlexMono-Regular.ttf', 'PartScope Mono'],
  ['BarlowCondensed-SemiBold.ttf', 'PartScope Label'],
  ['BarlowCondensed-Regular.ttf', 'PartScope Label Regular'],
  ['Barlow-BlackItalic.ttf', 'PartScope Slanted'],
] as const
for (const [file, family] of typefaces) {
  const face = fileURLToPath(new URL('../../lib/type/' + file, import.meta.url))
  need(GlobalFonts.registerFromPath(face, family) && GlobalFonts.has(family), '未能加载字体 ' + file)
}
// Direct TTF / OpenType typesetting. Bounds include left and right bearings.
// Measure a complete line before fitting it, never trace individual pixels.
function legend(ctx: SKRSContext2D, m: Mark, w: number, h: number) {
  const text = m.label
  need(text && m.scope === 'legible', '未辨认的文字不能参与排印')
  if (m.family === 'impact') need(/^R(10|22)$/.test(text), '该点阵字仅用于可核实的电感丝印')
  const family =
    m.family === 'impact'
      ? 'PartScope Impact ' + text.slice(1)
      : m.family === 'engraved'
        ? m.weight === '400'
          ? 'PartScope Mono'
          : 'PartScope Mono Medium'
        : m.family === 'condensed'
          ? m.weight === '400'
            ? 'PartScope Label Regular'
            : 'PartScope Label'
          : m.family === 'bold-italic'
            ? 'PartScope Slanted'
            : 'PartScope Inter'
  ctx.font = (m.family === 'sans' ? m.weight : 'normal') + ' 220px "' + family + '"'
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  if (m.space) ctx.letterSpacing = m.space * 220 + 'px'
  const met = ctx.measureText(text)
  const left = met.actualBoundingBoxLeft,
    up = met.actualBoundingBoxAscent
  const width = met.actualBoundingBoxRight + left,
    height = up + met.actualBoundingBoxDescent
  need(width > 0 && height > 0, '无有效字形')
  ctx.scale(w / width, h / height)
  ctx.fillText(text, left, up)
}

function percent([x, y, w, h]: Mark['rect'], width = 1, height = 1): Mark['rect'] {
  return [x * 0.01 * width, y * 0.01 * height, w * 0.01 * width, h * 0.01 * height]
}

// A contour copies only a light/dark boundary of an observed symbol.
// It never predicts uncertain text or tries to recover a masked identifier.
async function trace(
  c: SKRSContext2D,
  oriented: Buffer,
  rect: [number, number, number, number],
  w: number,
  h: number,
  ink: string,
  m: Mark,
) {
  const [x, y, a, b] = percent(rect)
  const meta = await sharp(oriented).metadata()
  const left = Math.round(x * meta.width),
    top = Math.round(y * meta.height)
  const width = Math.min(meta.width - left, Math.round(a * meta.width)),
    height = Math.min(meta.height - top, Math.round(b * meta.height))
  need(left >= 0 && top >= 0 && width >= 1 && height >= 1 && !m.turn, '描边区域超出原始证据')
  if (m.type === 'obscure') {
    // Keep the actual printed region and aggregate its ink coverage.
    // No synthetic serial, machine-readable payload or guessed glyph.
    need(m.scope === 'symbol', '只能对样本追溯区域做去标识化')
    const nx = Math.max(4, Math.min(32, Math.ceil(width / 9))),
      ny = Math.max(2, Math.min(16, Math.ceil(height / 8)))
    const coverage = await sharp(oriented)
      .extract({ left, top, width, height })
      .removeAlpha()
      .greyscale()
      .resize(nx, ny, { fit: 'fill', kernel: 'linear' })
      .raw()
      .toBuffer()
    for (let j = 0; j < ny; j++)
      for (let i = 0; i < nx; i++) {
        c.globalAlpha = Math.max(0, Math.min(0.9, (218 - sample(coverage, j * nx + i)) / 192))
        c.fillRect((i * w) / nx, (j * h) / ny, (w / nx) * 0.93, h / ny)
      }
    return
  }
  const target = Math.max(3, Math.ceil(w))
  const { data, info } = await sharp(oriented)
    .extract({ left, top, width, height })
    .removeAlpha()
    .greyscale()
    .resize(target, Math.max(3, Math.ceil(h)), { fit: 'fill', kernel: 'lanczos3' })
    .raw()
    .toBuffer({ resolveWithObject: true })
  const layer = createCanvas(info.width, info.height),
    ctx = layer.getContext('2d')
  const alpha = ctx.createImageData(info.width, info.height)
  const rgb = parseInt(ink.slice(1), 16)
  for (let i = 0; i < data.length; i++) {
    const intensity = (m.inverse ? -1 : 1) * (sample(data, i) - (m.threshold ?? 116))
    alpha.data[i * 4] = rgb >> 16
    alpha.data[i * 4 + 1] = (rgb >> 8) & 255
    alpha.data[i * 4 + 2] = rgb & 255
    alpha.data[i * 4 + 3] = Math.max(0, Math.min(255, 127 + intensity * 24))
  }
  ctx.putImageData(alpha, 0, 0)
  c.drawImage(layer, 0, 0, w, h)
}
export async function redraw(png: Buffer, spec: unknown, { transparent = false } = {}) {
  const art = artType.parse(spec)
  if (transparent)
    need(
      !art.stock && !art.wrap && !art.marks.some((q) => ['trace', 'obscure'].includes(q.type)),
      '独立字层只使用已确认的图样和字体',
    )
  // Author in the natural view of the assembled face. Reflect the UV
  // source before rotating it for reading, then invert in reverse order.
  const base = art.mirrorX ? await sharp(png).flop().png().toBuffer() : png
  const oriented = await sharp(base).rotate(art.orientation).png().toBuffer()
  const { width: w, height: h } = await sharp(oriented).metadata()
  const scale = art.span / Math.max(w, h)
  need(scale > 1 || Math.max(w, h) >= 4096, '重绘目标尺寸不应小于原尺寸')
  const W = Math.round(w * scale),
    H = Math.round(h * scale),
    factor = art.span > 2350 ? 1.5 : 2
  const width = Math.round(W * factor),
    height = Math.round(H * factor)
  const surface = createCanvas(width, height),
    ctx = surface.getContext('2d')
  if (art.stock) {
    ctx.fillStyle = art.stock
    ctx.fillRect(0, 0, width, height)
  } else if (!transparent) {
    const under = await sharp(oriented)
      .resize(width, height, { fit: 'fill', kernel: 'lanczos3' })
      .png()
      .toBuffer()
    ctx.drawImage(await loadImage(under), 0, 0)
  }
  need(art.marks.length || (art.wrap && art.stock), '没有可读印字时只允许保留已确认材质的素面封装')
  let workW = width,
    workH = height
  if (art.window) {
    const [cx, cy, w, h, degrees] = art.window
    need(
      art.stock && !art.marks.some((m) => ['trace', 'obscure'].includes(m.type)),
      '斜置的印刷窗需要独立重绘字形或高清图案',
    )
    ctx.translate((width * cx) / 100, (height * cy) / 100)
    ctx.rotate((degrees * Math.PI) / 180)
    workW = (w * width) / 100
    workH = (h * height) / 100
    ctx.translate(-workW * 0.5, -workH * 0.5)
  }
  for (const m of art.marks) {
    need(m.scope !== 'ambiguous', '字样未核实，请查找清晰原片。缺失字段应留空。')
    const [x, y, a, b] = percent(m.rect, workW, workH)
    const r = (m.turn * Math.PI) / 180,
      swap = m.turn % 180 === 90
    const U = swap ? b : a,
      V = swap ? a : b
    ctx.save()
    ctx.translate(x + a / 2, y + b / 2)
    ctx.rotate(r)
    ctx.translate(-U / 2, -V / 2)
    ctx.fillStyle = ctx.strokeStyle = m.ink || art.ink
    if (m.type === 'legend') legend(ctx, m, U, V)
    else if (m.type === 'stamp') await stamp(ctx, m.emblem, U, V, m.ink || art.ink)
    else if (m.type === 'trace' || m.type === 'obscure')
      await trace(ctx, oriented, m.rect, U, V, m.ink || art.ink, m)
    else if (m.type === 'path') {
      need(m.path, '缺少矢量笔画')
      ctx.scale(U / 100, V / 100)
      ctx.lineJoin = ctx.lineCap = 'round'
      const g = new Path2D(m.path)
      if (m.stroke) {
        ctx.lineWidth = m.stroke
        ctx.stroke(g)
      } else ctx.fill(g, 'evenodd')
    } else if (m.type === 'line') {
      ctx.lineWidth = m.stroke || 2
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(U, V)
      ctx.stroke()
    } else if (m.type === 'circle') {
      ctx.beginPath()
      ctx.ellipse(U / 2, V / 2, U / 2, V / 2, 0, 0, Math.PI * 2)
      ctx.fill()
    } else if (m.type === 'box') {
      ctx.beginPath()
      ctx.roundRect(0, 0, U, V, (Math.min(U, V) * m.radius) / 100)
      ctx.fill()
    }
    ctx.restore()
  }
  const film = sharp(surface.toBuffer('image/png'))
    .rotate((360 - art.orientation) % 360)
    .resize(art.span, art.span, { fit: 'inside', kernel: 'lanczos3' })
  const rendered = await (transparent ? film : film.removeAlpha()).png().toBuffer()
  const bytes = art.mirrorX ? await sharp(rendered).flop().png().toBuffer() : rendered
  surface.width = surface.height = 1
  return { bytes, art, from: [w, h], to: [W, H] }
}

export async function upsample(png: Buffer, { max = 4096, goal = 2 } = {}) {
  const { width, height } = await sharp(png).metadata()
  const n = Math.max(width, height),
    span = Math.min(max, Math.ceil(n * goal))
  if (n >= span) return png
  return sharp(png)
    .resize(span, span, { fit: 'inside', kernel: 'lanczos3' })
    .sharpen({ sigma: 0.84, m1: 0.41, m2: 0.78, x1: 2, y2: 7, y3: 8 })
    .png()
    .toBuffer()
}
