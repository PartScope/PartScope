import type { Layers } from './laminate.ts'
import type { Palette } from './surfaces.ts'
import { at } from './coordinates.ts'
import type { Drawing } from './solids.ts'
import { createCanvas } from '@napi-rs/canvas'
import sharp from 'sharp'

// Derive outlines from placed physical components. Reference images show hairline
// paint around groups of passives. Never fill an empty patch with a footprint.
type PrintLayers = Layers & {
  relief: ArrayLike<number>
  holes: [number, number, number, number?][]
  notes: [string, number, number, number?, number?][]
}
export async function screenPrint(
  { units, swatch, textures }: Pick<Drawing, 'units'> & Pick<Palette, 'swatch' | 'textures'>,
  { n, h, w, d, pix, norm, back, relief, holes, notes }: PrintLayers,
) {
  const cv = createCanvas(n, h),
    g = cv.getContext('2d')
  g.scale(n / w, h / d)
  g.lineWidth = 0.1
  g.strokeStyle = '#fff'
  g.lineJoin = 'round'
  function rect(x: number, y: number, width: number, height: number, r = 0.085) {
    g.beginPath()
    g.roundRect(x, y, width, height, r)
    g.stroke()
  }
  const occupied: [number, number, number, number][] = []
  for (const p of units) {
    if (!p.drawn || p.id === 'PCB' || p.base.kind === 'guard') continue
    for (const a of p.drawn) {
      const [x, y, z] = a.lo,
        [X, Y, Z] = a.hi,
        b = X - x,
        c = Y - y,
        t = Z - z
      if (back ? Z > -1.66 || Z < -2.21 : z > 0.388 || z < 0) continue
      if (b < 27 && c < 36 && (b > 0.19 || c > 0.19))
        occupied.push([x - 0.215, y - 0.215, X + 0.215, Y + 0.215])
      if (a.cmd === 'stock' && /^kicad\.[cr]-/.test(a.m)) {
        // End caps and soldering lands need a clear border even for 0402.
        const marginX = b > c ? 0.245 : 0.148,
          marginY = b > c ? 0.148 : 0.245
        g.globalAlpha = 0.79
        rect(x - marginX, y - marginY, b + marginX * 2, c + marginY * 2, 0.038)
      }
      if (
        (a.m === 'resin' || a.m === 'ceramic' || a.m === 'ferrite') &&
        b > 2.08 &&
        c > 1.38 &&
        b < 22 &&
        c < 23 &&
        t > 0.331
      ) {
        g.globalAlpha = 0.908
        const f = Math.min(0.84, 0.15 * Math.min(b, c))
        rect(x - f, y - f, b + f * 2, c + f * 2, 0.168)
      }
    }
  }
  g.globalAlpha = 1
  g.fillStyle = '#f1f1f1'
  g.font = '1.15px Arial'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  for (const [label, x, y, angle = 0, width = 15] of notes) {
    const len = Math.min(g.measureText(label).width, width) * 0.5
    const u = angle ? 0.676 : len,
      v = angle ? len : 0.676
    // Reference labels may fall under a substitute footprint. Leave that
    // label off if neither side of the observed anchor is clear.
    const offsets: [number, number][] = [
      [0, 0],
      [0, -0.81],
      [0, 0.81],
      [1.15, 0],
      [-1.15, 0],
      [0, -1.573],
      [0, 1.573],
    ]
    const fit = offsets.find(
      ([a, b]: [number, number]) =>
        !occupied.some(
          ([x0, y0, x1, y1]: [number, number, number, number]) =>
            x + a + u > x0 && x + a - u < x1 && y + b + v > y0 && y + b - v < y1,
        ),
    )
    if (!fit) continue
    const X = x + fit[0],
      Y = y + fit[1]
    occupied.push([X - u, Y - v, X + u, Y + v])
    g.save()
    g.translate(X, Y)
    g.rotate((angle * Math.PI) / 180)
    g.fillText(label, 0, 0, width)
    g.restore()
  }
  g.globalCompositeOperation = 'destination-out'
  g.fillStyle = '#fff'
  for (const [x, y, r] of holes) {
    g.beginPath()
    g.arc(x, y, r, 0, Math.PI * 2)
    g.fill()
  }
  const mask = g.getImageData(0, 0, n, h).data,
    base = Buffer.alloc(n * h * 3)
  for (let i = 0; i < n * h; i++) {
    const t = at(mask, 4 * i + 3) / 255,
      k = 3 * i
    const varnish = at(relief, 4 * i) * 0.034
    const a = (29 + varnish) * (1 - t) + 158 * t
    base[k] = Math.round(a)
    base[k + 1] = Math.round(a + 1)
    base[k + 2] = Math.round(a + 7 - 4 * t)
    if (!t) continue
    pix[k + 2] = Math.round(at(pix, k + 2) * (1 - t * 0.8))
    pix[k + 1] = Math.min(255, Math.round(at(pix, k + 1) + t * 26))
    if (i > n && i < n * (h - 1)) {
      const u = (at(mask, 4 * i + 7) - at(mask, 4 * i - 1)) * 0.084
      const v = (at(mask, 4 * i + 4 * n + 3) - at(mask, 4 * i - 4 * n + 3)) * 0.084
      const x = at(norm, k) - 128 - u,
        y = at(norm, k + 1) - 128 - v
      norm[k] = 128 + x
      norm[k + 1] = 128 + y
      norm[k + 2] = 128 + Math.sqrt(Math.max(0, 127 * 127 - x * x - y * y))
    }
  }
  const key = back ? 'maskB' : 'maskF'
  const pic = key + '-base'
  textures.set(
    pic,
    await sharp(base, { raw: { width: n, height: h, channels: 3 } })
      .jpeg({ quality: 95, chromaSubsampling: '4:4:4' })
      .toBuffer(),
  )
  const material = swatch[key]
  if (!material) throw Error('Missing solder mask ' + key)
  Object.assign(material, { baseMap: pic, base: [1, 1, 1] })
}
