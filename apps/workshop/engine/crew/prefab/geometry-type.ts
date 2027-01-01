import type { XY } from '../../project-types.ts'
// One photo-derived wordmark is one private-use glyph. All paths come
// from a bounded binary ink contour; there is no caller-provided font,
// script, filesystem path or embedded source photograph.
import { GlobalFonts } from '@napi-rs/canvas'
import { need, sha } from '../../util.ts'

const align = (n: number) => (n + 3) & ~3
const sum = (bytes: Buffer) => {
  let x = 0
  for (let j = 0; j < bytes.length; j += 4) x = (x + bytes.readUInt32BE(j)) >>> 0
  return x
}
const words = (...ns: number[]) => {
  const out = Buffer.alloc(ns.length * 2)
  ns.forEach((q, i) => out.writeUInt16BE(q & 65535, i * 2))
  return out
}
function names(family: string) {
  const items: [number, string][] = [
    [1, family],
    [2, 'Regular'],
    [3, family + ' regular'],
    [4, family],
    [5, 'Version 1.00'],
    [6, family.replaceAll(' ', '')],
  ]
  const data: Buffer[] = [],
    start = 6 + 12 * items.length
  let offset = 0
  const records = items.map(([id, text]) => {
    const b = Buffer.from(text, 'utf16le').swap16(),
      r = words(3, 1, 1033, id, b.length, offset)
    data.push(b)
    offset += b.length
    return r
  })
  return Buffer.concat([words(0, items.length, start), ...records, ...data])
}
const U = 0xe000,
  H = 1024,
  W = 4096,
  scale = 65536
function glyf(contours: XY[][], width: number, height: number) {
  const points: XY[] = [],
    ends: number[] = []
  for (const c of contours) {
    const q = c.map(([x, y]): [number, number] => [
      Math.round((W * x) / width),
      Math.round(H * (1 - y / height)),
    ])
    const distinct = q.filter(([x, y], i) => !i || q[i - 1]![0] !== x || q[i - 1]![1] !== y)
    if (distinct.length < 3) continue
    points.push(...distinct)
    ends.push(points.length - 1)
  }
  need(
    ends.length > 0 && ends.length <= 1024 && points.length < 25000,
    '字形轮廓为空或过于复杂，请缩小至单行字标',
  )
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1])
  const bounds: [number, number, number, number] = [
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs),
    Math.max(...ys),
  ]
  need(bounds[0] >= 0 && bounds[1] >= 0 && bounds[2] <= W && bounds[3] <= H, '字形超出局部字框')
  const delta = (xs: number[]) => words(...xs.map((x, i) => x - (xs[i - 1] || 0)))
  const data = Buffer.concat([
    words(ends.length, ...bounds, ...ends, 0),
    Buffer.alloc(points.length, 1),
    delta(xs),
    delta(ys),
  ])
  return { data, bounds, total: points.length, count: ends.length }
}
export function wordFont(contours: XY[][], width: number, height: number) {
  const glyph = glyf(contours, width, height)
  const {
    data,
    bounds: [left, bottom, right, top],
    total,
    count,
  } = glyph
  const family = 'PS Print ' + sha(data).slice(0, 18)
  const head = Buffer.alloc(54)
  head.writeUInt32BE(scale, 0)
  head.writeUInt32BE(scale, 4)
  head.writeUInt32BE(0x5f0f3cf5, 12)
  words(3, H).copy(head, 16)
  words(left, bottom, right, top, 0, 8, 2, 1, 0).copy(head, 36)
  const hhea = words(1, 0, H, 0, 0, W, left, W - right, right, 1, 0, 0, 0, 0, 0, 0, 0, 2)
  const maxp = words(1, 0, 2, total, count, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0)
  const os = Buffer.alloc(78)
  words(0, W, 400, 5, 0, 640, 640, 0, 80, 640, 640, 0, 340, 48, 310, 0).copy(os)
  os.writeUInt32BE(1 << 28, 46)
  os.write('PSCP', 58, 'ascii')
  words(64, U, U, H, 0, 0, H, 0).copy(os, 62)
  const post = Buffer.alloc(32)
  post.writeUInt32BE(3 * scale)
  // cmap format 4 maps U+E000 to the only printable glyph.
  const cmap = words(0, 1, 3, 1, 0, 12, 4, 32, 0, 4, 4, 1, 0, U, 65535, 0, U, 65535, 1 - U, 1, 0, 0)
  const loca = Buffer.alloc(12)
  loca.writeUInt32BE(data.length, 8)
  const table: Record<string, Buffer> = {
    'OS/2': os,
    cmap,
    glyf: data,
    head,
    hhea,
    hmtx: words(W, 0, W, left),
    loca,
    maxp,
    name: names(family),
    post,
  }
  const tags = Object.keys(table).sort(),
    records = Buffer.alloc(tags.length * 16)
  const dirs = words(1, 0, tags.length, 128, 3, 32)
  let at = dirs.length + records.length,
    adjust: number | undefined
  const parts = [dirs, records]
  tags.forEach((tag, index) => {
    const bytes = table[tag]!,
      buffer = Buffer.alloc(align(bytes.length))
    bytes.copy(buffer)
    const i = index * 16
    records.write(tag, i, 4, 'ascii')
    records.writeUInt32BE(sum(buffer), i + 4)
    records.writeUInt32BE(at, i + 8)
    records.writeUInt32BE(bytes.length, i + 12)
    if (tag === 'head') adjust = at + 8
    at += buffer.length
    parts.push(buffer)
  })
  const font = Buffer.concat(parts)
  need(adjust !== undefined, 'Missing TrueType header')
  font.writeUInt32BE((0xb1b0afba - sum(font)) >>> 0, adjust)
  need(sum(font) === 0xb1b0afba, 'TrueType 校验和异常')
  return { font, family, sha256: sha(font), points: total, contours: count }
}
export function drawWord(
  ctx: import('@napi-rs/canvas').SKRSContext2D,
  word: ReturnType<typeof wordFont>,
  rect: [number, number, number, number],
  color: string,
) {
  const token = GlobalFonts.register(word.font, word.family)
  need(token, '字标轮廓未能形成可用的 TrueType 字形')
  const [x, y, w, h] = rect
  ctx.save()
  try {
    ctx.translate(x, y)
    ctx.scale(w / W, h / H)
    ctx.fillStyle = color
    ctx.font = 'normal ' + H + 'px "' + word.family + '"'
    ctx.textAlign = 'left'
    ctx.textBaseline = 'alphabetic'
    const text = String.fromCodePoint(U)
    const m = ctx.measureText(text)
    need(Math.abs(m.width - W) < 2 && m.actualBoundingBoxAscent > 0, '字标字体未正确载入，拒绝使用回退字体')
    ctx.fillText(text, 0, H)
  } finally {
    ctx.restore()
    GlobalFonts.remove(token)
  }
}
