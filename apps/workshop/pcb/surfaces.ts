// One factory instance per board. No project shares geometry, material atlases or stock placements.
import { createCanvas } from '@napi-rs/canvas'
import sharp from 'sharp'
import type { XY, Vector } from '../engine/project-types.ts'
import { xyz } from './coordinates.ts'
export interface LetterOptions {
  ink?: string
  font?: string
  bold?: number
  italic?: boolean
  spread?: number
  large?: boolean
  angle?: number
}
interface Coating {
  detail?: string
  repeat?: number
  strength?: number
  coat?: number
  iris?: number
  ior?: number
  nm?: number
  opacity?: number
  double?: boolean
  illumination?: string
  lit?: Vector
  baseMap?: string
  mask?: number
  nmap?: string
  orm?: string
  ao?: string
  aoStrength?: number
  map?: (p: Vector, n: Vector) => XY
}
interface Swatch extends Coating {
  name: string
  base: number[]
  metal: number
  rough: number
}
export type Palette = ReturnType<typeof surfacePalette>
export function surfacePalette() {
  const swatch: Record<string, Swatch> = {},
    textures = new Map<string, Buffer>()
  const rgb = (h: string) =>
    xyz(
      (h.match(/../g) ?? []).map((x) => {
        const v = parseInt(x, 16) / 255
        return v > 0.04045 ? ((v + 0.055) / 1.055) ** 2.4 : v / 12.92
      }),
    )
  function material(k: string, hex: string, metal: number, rough: number, extra: Coating = {}) {
    const mat = { name: k, base: rgb(hex), metal, rough, ...extra }
    swatch[k] = mat
    return mat
  }
  const grain = (name: string, repeat = 11, strength = 0.36) => ({ detail: name, repeat, strength })
  material('pcb', '181b22', 0.19, 0.46, { ...grain('matte', 12, 0.11), coat: 0.34 })
  material('core', '605138', 0.08, 0.66)
  material('laminate', '302f2c', 0.3, 0.62)
  material('lacquer', '1f2128', 0.32, 0.39, { coat: 0.5 })
  material('track', '33353a', 0.23, 0.42)
  material('metal', '36383c', 0.76, 0.33, grain('satin', 18, 0.22))
  material('alloy', '414247', 0.81, 0.32, grain('satin', 18, 0.33))
  material('ceram', '4d5055', 0.76, 0.39, grain('satin', 18, 0.26))
  material('anodized', '242529', 0.7, 0.36, grain('brushed', 17, 0.3))
  material('basalt', '26272a', 0.71, 0.36, grain('satin', 14, 0.33))
  material('brushed', '515357', 0.81, 0.33, grain('brushed', 19, 0.34))
  material('mill', '868991', 0.84, 0.26, grain('brushed', 21, 0.35))
  material('shimmer', 'a8adb6', 0.83, 0.23, grain('brushed', 23, 0.26))
  material('mirror', 'ced0d1', 0.86, 0.28, grain('brushed', 25, 0.27))
  material('pearl', 'e5e6e8', 0.65, 0.31, grain('brushed', 28, 0.22))
  material('pearlshade', 'a6aaaf', 0.71, 0.42, grain('satin', 21, 0.3))
  material('titan', '555963', 0.85, 0.26)
  material('steel', 'b0b3b4', 0.85, 0.31)
  material('silver', 'dad8ce', 0.92, 0.24)
  material('gunmetal', '393d43', 0.82, 0.31)
  material('blackmetal', '17181b', 0.73, 0.29)
  material('bolt', '16181d', 0.78, 0.37)
  material('tin', 'bfc1bb', 0.81, 0.35)
  material('nickel', '929799', 0.84, 0.28)
  material('copper', 'b87648', 0.86, 0.34)
  material('gold', 'edb85c', 0.9, 0.255)
  material('gold2', 'c29956', 0.87, 0.32)
  material('amberWrap', 'c98229', 0.47, 0.31, { coat: 0.38 })
  material('contact', 'ffe1a0', 0.83, 0.31)
  material('nylon', '17181b', 0.025, 0.52)
  material('resin', '1d1e23', 0.03, 0.58, grain('matte', 9, 0.14))
  material('carbon', '333439', 0.07, 0.55)
  material('hard', '101217', 0.04, 0.48)
  material('shadow', '07080b', 0.025, 0.8)
  material('ceramic', 'bba181', 0.1, 0.52)
  material('coffee', '77634f', 0.11, 0.5)
  material('choke', '484a4f', 0.39, 0.52, grain('matte', 8, 0.15))
  material('ferrite', '393b43', 0.23, 0.57)
  material('rubber', '242428', 0.005, 0.72)
  material('white', 'd9d9d5', 0.04, 0.42)
  material('ivory', 'f0ece2', 0.16, 0.4)
  material('ink', 'aeafb0', 0.1, 0.46)
  material('marker', '727678', 0.35, 0.39)
  material('glass', '171b23', 0.34, 0.17, { coat: 0.88 })
  material('lens', '272931', 0.25, 0.18, { coat: 0.95 })
  material('silicon', '252631', 0.72, 0.17, { coat: 0.35 })
  material('jade', '195146', 0.2, 0.43, { coat: 0.34 })
  material('die', '303147', 0.74, 0.15, { coat: 0.35 })
  material('thermal', '9b9ca0', 0.07, 0.78)
  material('sepia', '473731', 0.23, 0.54)
  material('usbRed', 'a81522', 0.035, 0.46)
  material('usbGreen', '14a676', 0.03, 0.55)
  material('usbPurple', '7768ba', 0.03, 0.46)
  material('olive', '6b7429', 0.16, 0.6)
  material('amber', 'da813c', 0.2, 0.46)
  material('led', 'f7f5e0', 0.2, 0.19, { lit: [2.5, 1.26, 0.43], coat: 0.5 })
  material('rgb1', 'fbe4a5', 0.1, 0.22, { lit: [3.95, 2.44, 0.43], coat: 0.4 })
  material('rgb2', 'faecd1', 0.14, 0.24, { lit: [4.1, 1.43, 0.18], coat: 0.45 })
  material('rgb3', 'fbf5c8', 0.18, 0.19, { lit: [3.18, 3.3, 0.32], coat: 0.45 })
  material('lightpipe', 'e9e3bf', 0.18, 0.27, { lit: [1.2, 1.05, 0.34], coat: 0.5 })
  material('display', 'bdbec2', 0.15, 0.27, { lit: [0.45, 0.51, 0.56] })
  material('displayOff', '53565c', 0.18, 0.26)
  material('biosRed', 'd13032', 0.15, 0.32)
  material('rgbDot', 'f5dba6', 0.19, 0.25)
  material('legend', 'fcfcfa', 0.14, 0.51, { baseMap: 'marks', mask: 0.32 })
  material('legendDark', '34363a', 0.16, 0.45, { baseMap: 'marks', mask: 0.4 })
  material('legendGrey', '96999c', 0.17, 0.5, { baseMap: 'marks', mask: 0.32 })
  function texcoord(m: string, p: Vector, n: Vector) {
    const a = swatch[m]
    if (!a) throw Error('Missing material ' + m)
    if (a.map) return a.map(p, n)
    if (!a.detail) return
    if (!a.repeat) throw Error('Missing detail repeat for ' + m)
    const val = n.map(Math.abs),
      t = val.indexOf(Math.max(...val))
    return [p[t === 0 ? 1 : 0] / a.repeat, p[t === 2 ? 1 : 2] / a.repeat]
  }
  const S = 4096
  const marks = createCanvas(S, S),
    ctx = marks.getContext('2d')
  const glyphs = new Map<string, [XY, XY, XY, XY]>()
  let X = 6,
    Y = 6,
    line = 0
  const findCell = (width: number, height: number): [number, number, number, number] => {
    if (X + width + 6 > S) {
      X = 6
      Y += line + 10
      line = 0
    }
    if (Y + height + 6 > S) throw Error('Text atlas full')
    const l = X,
      t = Y
    line = Math.max(line, height)
    X += width + 10
    return [l, t, width, height]
  }
  function region([x, y, w, h]: [number, number, number, number]): [XY, XY, XY, XY] {
    const l = x / S,
      t = y / S,
      r = (x + w) / S,
      b = (y + h) / S
    return [
      [l, t],
      [r, t],
      [r, b],
      [l, b],
    ]
  }
  function symbol(
    key: string,
    ratio: number,
    draw: (g: typeof ctx, w: number, h: number) => void,
    height = 128,
    m = 'legend',
  ) {
    let uv = glyphs.get(key)
    if (!uv) {
      const h = Math.min(500, height),
        w = Math.ceil(Math.min(1900, h * ratio))
      const rect = findCell(w, h)
      ctx.save()
      ctx.translate(rect[0], rect[1])
      ctx.fillStyle = 'white'
      ctx.strokeStyle = 'white'
      draw(ctx, w, h)
      ctx.restore()
      uv = region(rect)
      glyphs.set(key, uv)
    }
    return { m, uv }
  }
  function letter(text: string, opts: LetterOptions = {}) {
    const { ink = 'legend', font = 'Arial', bold = 600, italic = false, spread = 0, large = false } = opts
    // Skia's CSS parser can treat an intermediate font weight as a font size.
    // Keep atlas writes inside their cells by selecting one of the installed weights.
    const weight = 100 * Math.min(9, Math.max(1, Math.round(bold / 100)))
    const h = large ? 113 : 50
    return symbol(
      text + '|' + font + '|' + weight + '|' + spread + '|' + italic + '|' + h,
      Math.min(28, 0.86 * text.length + 1),
      (g, w, H) => {
        g.font = (italic ? 'italic ' : '') + weight + ' ' + Math.floor(H * 0.98) + 'px "' + font + '"'
        g.textAlign = 'left'
        g.textBaseline = 'middle'
        const width = g.measureText(text).width + Math.max(0, text.length - 1) * spread * H
        g.translate(w * 0.025, H * 0.53)
        g.scale((0.95 * w) / Math.max(1, width), 1.18)
        if (!spread) g.fillText(text, 0, 0)
        else
          for (const c of text) {
            g.fillText(c, 0, 0)
            g.translate(g.measureText(c).width + spread * H, 0)
          }
      },
      h,
      ink,
    )
  }
  async function prep(used: Set<string>) {
    const need = new Set(Array.from(used).map((m) => swatch[m]?.detail))
    const size = 512
    for (const key of ['brushed', 'satin', 'matte']) {
      if (!need.has(key)) continue
      const normal = Buffer.alloc(size * size * 3),
        orm = Buffer.alloc(size * size * 3)
      let state = 519
      const rng = () => (state = (state * 16807) % 2147483647) / 2147483647 - 0.5
      for (let y = 0; y < size; y++) {
        const stripe = key === 'brushed' ? rng() : 0
        for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 3,
            dust = rng(),
            coat = rng()
          const nx = dust * (key === 'brushed' ? 9 : 22),
            ny = coat * 19 + stripe * 24
          normal[i] = 128 + nx
          normal[i + 1] = 128 + ny
          normal[i + 2] = Math.sqrt(127 ** 2 - nx ** 2 - ny ** 2) + 128
          orm[i] = 255
          orm[i + 1] = 235 + (dust * 0.33 + stripe * 0.6 + coat * 0.07) * 37
          orm[i + 2] = 255
        }
      }
      for (const [k, b] of [
        ['n', normal],
        ['r', orm],
      ] as const)
        textures.set(
          key + '-' + k,
          await sharp(b, { raw: { width: size, height: size, channels: 3 } })
            .png({ compressionLevel: 6 })
            .toBuffer(),
        )
    }
    if ([...used].some((k) => swatch[k]?.baseMap === 'marks')) {
      const h = Y + line + 6
      console.log('Marking atlas · ' + glyphs.size + ' items / ' + h + ' px')
      textures.set('marks', await marks.encode('png'))
    }
  }
  return { swatch, textures, material, texcoord, symbol, letter, prep }
}
