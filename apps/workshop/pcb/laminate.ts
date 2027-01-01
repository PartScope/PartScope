import type { Palette } from './surfaces.ts'
import { at } from './coordinates.ts'
import type { Drawing } from './solids.ts'
import { createCanvas } from '@napi-rs/canvas'
import sharp from 'sharp'
export interface Layers {
  n: number
  h: number
  w: number
  d: number
  k: number
  pix: Buffer
  norm: Buffer
  back: boolean
}
interface BoardAO {
  W: number
  H: number
  thick: number
  k?: number
  modulate?: (args: Layers) => void | Promise<void>
  localAO?: boolean
}
export async function bakeBoardAO(
  { W, H, thick, k = 8, modulate, localAO = false }: BoardAO,
  { units }: Pick<Drawing, 'units'>,
  { textures, swatch }: Palette,
) {
  const n = Math.round(W * k),
    h = Math.round(H * k)
  for (const back of [false, true]) {
    const cv = createCanvas(n, h),
      g = cv.getContext('2d')
    g.fillStyle = 'white'
    g.fillRect(0, 0, n, h)
    g.scale(n / W, h / H)
    for (const p of units) {
      if (p.id === 'PCB' || p.id === 'REAR_PLATE' || p.base.kind === 'guard') continue
      // Use disconnected near-board footprints when available. A single BOM
      // box across several SMT clusters creates a false rectangular shadow.
      if (localAO && p.drawn?.length) {
        for (const part of p.drawn) {
          const [x, y, z] = part.lo,
            [X, Y, Z] = part.hi,
            a = back ? -Z - thick : z,
            w = X - x,
            d = Y - y
          if (a < -0.32 || a > 3.38 || w > 110 || d > 154 || Z - z < 0.092 || w < 0.16 || d < 0.16) continue
          const f = (Math.min(1, (Z - z) / 0.56) * Math.min(1, Math.min(w, d) / 0.434)) / (1 + Math.abs(a))
          for (const [b, v] of [
            [0.94, 0.067],
            [0.491, 0.116],
            [0.193, 0.265],
          ] as const) {
            const r = b * (0.81 + Math.min(0.41, (Z - z) * 0.105))
            g.fillStyle = 'rgba(22,22,22,' + (v * f).toFixed(4) + ')'
            g.beginPath()
            if (part.cmd === 'turn')
              g.ellipse((x + X) / 2, (y + Y) / 2, w / 2 + r, d / 2 + r, 0, 0, Math.PI * 2)
            else g.roundRect(x - r, y - r, w + 2 * r, d + 2 * r, r * 1.23)
            g.fill()
          }
        }
        continue
      }
      const [x, y, z] = p.low,
        [X, Y, Z] = p.high,
        a = back ? -Z - thick : z
      if (a < -0.65 || a > 3.8 || X - x > 110 || Y - y > 170) continue
      for (const [delta, power] of [
        [1.25, 0.046],
        [0.75, 0.072],
        [0.44, 0.094],
        [0.19, 0.18],
      ] as const) {
        g.fillStyle = 'rgba(25,25,25,' + power / (1 + Math.abs(a)) + ')'
        g.beginPath()
        g.roundRect(x - delta, y - delta, X - x + 2 * delta, Y - y + 2 * delta, delta * 1.28)
        g.fill()
      }
    }
    const bytes = g.getImageData(0, 0, n, h).data
    const pix = Buffer.alloc(n * h * 3),
      norm = Buffer.alloc(n * h * 3)
    let seed = 6881
    for (let a = 0; a < n * h; a++) {
      seed = (seed * 16807) % 2147483647
      const v = seed / 2147483647 - 0.5
      pix[a * 3] = at(bytes, a * 4)
      pix[a * 3 + 1] = 224 + v * (modulate ? 11 : 26)
      pix[a * 3 + 2] = 252
      norm[a * 3] = 128 + v * (modulate ? 11 : 24)
      norm[a * 3 + 1] = 128 + ((seed % 29) - 14) * (modulate ? 0.44 : 1)
      norm[a * 3 + 2] = 254
    }
    if (modulate) await modulate({ n, h, w: W, d: H, k, pix, norm, back })
    for (const [suffix, b] of [
      ['-orm', pix],
      ['-normal', norm],
    ] as const) {
      const key = (back ? 'maskB' : 'maskF') + suffix
      const png = await sharp(b, { raw: { width: n, height: h, channels: 3 } })
        .jpeg({ quality: modulate ? 86 : 79, chromaSubsampling: '4:4:4' })
        .toBuffer()
      textures.set(key, png)
      if (suffix === '-orm') {
        const mask = swatch[back ? 'maskB' : 'maskF']
        if (!mask) throw Error('Missing solder mask')
        mask.ao = key
      }
    }
  }
}
