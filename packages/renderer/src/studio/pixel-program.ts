import type { PixelDisplay, PixelProgram } from './types.ts'
// Logical pixels are ordered from the top left, including when the last
// bank wraps a corner. This module has no WebGL or DOM dependency.
export const palette = [
  '#000000',
  '#f5fbff',
  '#62ffdb',
  '#6bcaff',
  '#8587ff',
  '#d181ff',
  '#ff718b',
  '#ffaa58',
  '#ffdf7b',
  '#99f563',
]
export const programs = ['caption', 'clock', 'wave', 'draw']
const clamp = (v: number | undefined, lo: number, hi: number, d: number) =>
  Number.isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v!))) : d
const text = (value: unknown, fallback = '') =>
  typeof value === 'string'
    ? Array.from(value.replace(/\p{Cc}/gu, ' '))
        .slice(0, 48)
        .join('')
    : fallback
export function displaySpec(value?: unknown): PixelDisplay | undefined {
  if (!value || typeof value !== 'object') return
  const s = value as Partial<PixelDisplay>
  if (typeof s.rows !== 'number' || typeof s.columns !== 'number') return
  if (
    !s ||
    s.version !== 1 ||
    ![s.rows, s.columns].every(Number.isSafeInteger) ||
    s.rows < 1 ||
    s.columns < 1 ||
    s.rows > 256 ||
    s.columns > 512 ||
    s.columns * s.rows > 65536 ||
    !Array.isArray(s.panels) ||
    !s.panels.length ||
    s.panels.length > 16 ||
    !Array.isArray(s.materials) ||
    !s.materials.length ||
    s.materials.length > 16 ||
    !s.materials.every((t) => typeof t === 'string' && t.length > 0)
  )
    return
  if (
    !s.panels.every(
      (p) =>
        Number.isInteger(p?.columns) &&
        p.columns > 0 &&
        typeof p.label === 'string' &&
        typeof p.id === 'string',
    ) ||
    s.panels.reduce((v, p) => v + p.columns, 0) !== s.columns
  )
    return
  return s as PixelDisplay
}
export function screenProgram(spec: PixelDisplay, settings?: Partial<PixelProgram> | null): PixelProgram {
  const count = spec.rows * spec.columns,
    raw = settings?.drawing
  return {
    enabled: settings?.enabled !== false,
    brightness: clamp(settings?.brightness, 0, 100, 82),
    mode: settings?.mode && programs.includes(settings.mode) ? settings.mode : 'caption',
    ink:
      typeof settings?.ink === 'string' && /^#[a-fA-F0-9]{6}$/.test(settings.ink) ? settings.ink : '#f5fbff',
    paused: !!settings?.paused,
    ...(settings?.paused &&
    settings.pausedAt != null &&
    Number.isSafeInteger(settings.pausedAt) &&
    settings.pausedAt > 0 &&
    settings.pausedAt < 8640000000000000
      ? { pausedAt: settings.pausedAt }
      : {}),
    scroll: !!settings?.scroll,
    labels: spec.panels.map((p, i) => text(settings?.labels?.[i], text(p.text, p.label))),
    drawing:
      typeof raw === 'string' && raw.length === count && /^[0-9]+$/.test(raw) ? raw : '0'.repeat(count),
  }
}
// A compact, original 5-by-7 alphabet keeps single-LED strokes centred
// independently of the browser's font metrics. Other scripts use the
// system glyph rasterizer at the actual panel height.
const shapes: Record<string, number[]> = {
  A: [14, 17, 17, 31, 17, 17, 17],
  B: [30, 17, 17, 30, 17, 17, 30],
  C: [15, 16, 16, 16, 16, 16, 15],
  D: [30, 17, 17, 17, 17, 17, 30],
  E: [31, 16, 16, 30, 16, 16, 31],
  F: [31, 16, 16, 30, 16, 16, 16],
  G: [15, 16, 16, 23, 17, 17, 15],
  H: [17, 17, 17, 31, 17, 17, 17],
  I: [31, 4, 4, 4, 4, 4, 31],
  J: [7, 2, 2, 2, 2, 18, 12],
  K: [17, 18, 20, 24, 20, 18, 17],
  L: [16, 16, 16, 16, 16, 16, 31],
  M: [17, 27, 21, 17, 17, 17, 17],
  N: [17, 25, 21, 21, 19, 17, 17],
  O: [14, 17, 17, 17, 17, 17, 14],
  P: [30, 17, 17, 30, 16, 16, 16],
  Q: [14, 17, 17, 17, 21, 18, 13],
  R: [30, 17, 17, 30, 20, 18, 17],
  S: [15, 16, 16, 14, 1, 1, 30],
  T: [31, 4, 4, 4, 4, 4, 4],
  U: [17, 17, 17, 17, 17, 17, 14],
  V: [17, 17, 17, 17, 17, 10, 4],
  W: [17, 17, 17, 17, 21, 27, 17],
  X: [17, 17, 10, 4, 10, 17, 17],
  Y: [17, 17, 10, 4, 4, 4, 4],
  Z: [31, 1, 2, 4, 8, 16, 31],
  0: [14, 17, 17, 17, 17, 17, 14],
  1: [4, 12, 4, 4, 4, 4, 14],
  2: [14, 17, 1, 2, 4, 8, 31],
  3: [30, 1, 1, 14, 1, 1, 30],
  4: [2, 6, 10, 18, 31, 2, 2],
  5: [31, 16, 16, 30, 1, 1, 30],
  6: [14, 16, 16, 30, 17, 17, 14],
  7: [31, 1, 2, 4, 8, 8, 8],
  8: [14, 17, 17, 14, 17, 17, 14],
  9: [14, 17, 17, 15, 1, 1, 14],
  ':': [0, 4, 4, 0, 4, 4, 0],
  '.': [0, 0, 0, 0, 0, 0, 4],
  ' ': [0, 0, 0, 0, 0, 0, 0],
  '-': [0, 0, 0, 31, 0, 0, 0],
  '/': [1, 2, 2, 4, 8, 8, 16],
  '+': [0, 4, 4, 31, 4, 4, 0],
  '?': [14, 17, 1, 2, 4, 0, 4],
  '!': [4, 4, 4, 4, 4, 0, 4],
}
interface Glyph {
  w: number
  h: number
  d: (x: number, y: number) => number
}
const glyphs = new Map<string, Glyph>()
function glyph(letter: string, rows: number): Glyph {
  const shape = shapes[letter.toUpperCase()]
  if (shape) return { w: 5, h: 7, d: (x: number, y: number) => (shape[y]! & (16 >> x) ? 1 : 0) }
  const h = Math.min(rows, 16),
    key = letter + h
  if (glyphs.has(key)) return glyphs.get(key)!
  const canvas =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(h, h)
      : globalThis.document?.createElement('canvas')
  if (!canvas) return glyph('?', rows)
  canvas.width = canvas.height = h
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) return glyph('?', rows)
  ctx.fillStyle = 'white'
  ctx.font = '500 ' + h + 'px "Microsoft YaHei", sans-serif'
  ctx.textAlign = 'center'
  const m = ctx.measureText(letter),
    ascent = m.actualBoundingBoxAscent || h * 0.8
  ctx.fillText(letter, h / 2, (h + ascent - (m.actualBoundingBoxDescent || 0)) / 2, h)
  const pixels = ctx.getImageData(0, 0, h, h).data
  const out = { w: h, h, d: (x: number, y: number) => Math.min(1, pixels[4 * (y * h + x) + 3]! / 160) }
  if (glyphs.size >= 256) glyphs.clear()
  glyphs.set(key, out)
  return out
}
const rgb = (s: string): [number, number, number] => [
  parseInt(s.slice(1, 3), 16),
  parseInt(s.slice(3, 5), 16),
  parseInt(s.slice(5, 7), 16),
]
const colors = palette.map(rgb)
const two = (n: number) => String(n).padStart(2, '0')
export const frameDelay = (p: PixelProgram) =>
  !p?.enabled || !p.brightness || p.paused
    ? 0
    : p.mode === 'clock'
      ? 1000
      : p.mode === 'wave'
        ? 66
        : p.mode === 'caption' && p.scroll
          ? 120
          : 0
export function pixelTime(program: PixelProgram, now = Date.now()) {
  const instant = (program.paused && program.pausedAt) || now
  const interval = frameDelay(program.paused ? { ...program, paused: false } : program)
  return { step: interval ? Math.floor(instant / interval) : 0, date: new Date(instant) }
}
export function paintPixels(
  data: Uint8Array,
  spec: PixelDisplay,
  p: PixelProgram,
  step = 0,
  date = new Date(),
) {
  const { rows: h, columns: w } = spec
  const ink = rgb(p.ink)
  data.fill(0)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  if (!p.enabled || !p.brightness) return
  const pixel = (x: number, y: number, c: number[], a = 1) => {
    const i = 4 * (y * w + x)
    for (let k = 0; k < 3; k++) data[i + k] = Math.round(a * c[k]!)
  }
  if (p.mode === 'draw') {
    for (let n = 0; n < p.drawing.length; n++) pixel(n % w, Math.floor(n / w), colors[+p.drawing[n]!]!)
  } else if (p.mode === 'wave') {
    for (let x = 0; x < w; x++) {
      const phase = (x * 2 * Math.PI) / w
      const y1 =
        (h - 1) *
        (0.5 + 0.31 * Math.sin(phase * 2 - step * 0.092) + 0.09 * Math.sin(phase * 4 + step * 0.121))
      const y2 = (h - 1) * (0.5 + 0.39 * Math.cos(phase * 3 + step * 0.086))
      for (let y = 0; y < h; y++) {
        const a = Math.exp(-1.15 * (y - y1) ** 2),
          b = 0.85 * Math.exp(-1.15 * (y - y2) ** 2)
        pixel(
          x,
          y,
          ink.map((v, k) => Math.min(255, v * a + colors[4]![k]! * b)),
        )
      }
    }
  } else {
    let left = 0
    for (const [index, panel] of spec.panels.entries()) {
      const caption =
        p.mode === 'clock'
          ? index === 0
            ? [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(':')
            : two(date.getMonth() + 1) + '.' + two(date.getDate())
          : (p.labels[index] ?? '')
      const letters = Array.from(caption, (c) => glyph(c, h))
      const width = letters.reduce((n, g) => n + g.w + 1, 0) - 1,
        span = panel.columns
      const period = Math.max(width + 3, span)
      const origin =
        p.scroll && p.mode === 'caption' ? -(step % period) : Math.max(0, Math.floor((span - width) / 2))
      let cursor = origin
      for (const g of letters) {
        const ht = Math.min(g.h, h),
          y0 = Math.floor((h - ht) / 2)
        for (let x = 0; x < g.w; x++) {
          const col = cursor + x < 0 ? cursor + x + period : cursor + x
          if (col < 0 || col >= span) continue
          for (let y = 0; y < ht; y++) pixel(left + col, y0 + y, ink, g.d(x, Math.floor((y * g.h) / ht)))
        }
        cursor += g.w + 1
      }
      left += span
    }
  }
}
