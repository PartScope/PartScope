import type { Document, Material, Texture } from '@gltf-transform/core'
import type { Shape } from '../four/optics.ts'
import type { BomPart, Vector } from '../../project-types.ts'
import sharp from 'sharp'
import { Color } from 'three'
import { need, hash, sha } from '../../util.ts'
import { redraw } from '../../production/press.ts'

// sRGB swatches; physical glTF factors below are linear. Microstructure is
// a finish parameter, never an invented placement, trace, marking or logo.
const stock: Record<string, [string, number, number]> = {
  mask: ['#233036', 0.035, 0.46],
  ceramic: ['#af9274', 0, 0.47],
  resin: ['#27282b', 0, 0.62],
  tin: ['#c7c5c1', 0.88, 0.33],
  gold: ['#f6cd76', 1, 0.21],
  copper: ['#dc8865', 0.98, 0.29],
  aluminium: ['#c6c8cc', 0.93, 0.33],
  nickel: ['#b3b3ad', 0.91, 0.29],
  plastic: ['#27282c', 0.022, 0.49],
  rubber: ['#1e2022', 0, 0.79],
  silicon: ['#414356', 0.41, 0.16],
  paper: ['#e8e6de', 0, 0.69],
  glass: ['#c5d5db', 0, 0.12],
  other: ['#52555a', 0.02, 0.53],
}
function rgb(s: string): [number, number, number, number] {
  const { r, g, b } = new Color(s)
  return [r, g, b, 1]
}
function unit(n: number) {
  return Math.max(0, Math.min(255, Math.round(n)))
}
async function roughen(style: string) {
  const w = 128,
    h = 128,
    N = w * h,
    H = new Float32Array(N)
  const normal = Buffer.alloc(N * 3),
    mr = Buffer.alloc(N * 3)
  // Stable periodic lattice: no JS randomness in certified glTF.
  const seed = (x: number, y: number) => {
    let q = Math.imul(x + 1, 0x49ac7d5) ^ Math.imul(y + 1, 0x317ac31)
    q = Math.imul(q ^ (q >>> 16), 0x3a2e1779)
    return (q >>> 0) / 4294967296 - 0.5
  }
  const at = (x: number, y: number) => ((y + h) & 127) * w + ((x + w) & 127)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const a = seed(x, y),
        theta = (2 * Math.PI) / w
      H[at(x, y)] =
        style === 'brushed'
          ? 0.28 * a + seed(Math.floor(x / 32), y) * 0.5 + 0.36 * seed(0, y)
          : style === 'milled'
            ? 0.15 * a + 0.45 * Math.sin(theta * 16 * y)
            : style === 'radial'
              ? 0.11 * a + 0.38 * Math.sin(1.36 * Math.hypot(x - 0.5 * w, y - 0.5 * h))
              : style === 'polymer'
                ? 0.48 * a + 0.48 * seed(Math.floor(x / 3), Math.floor(y / 3))
                : 0.6 * a
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = at(x, y),
        k = i * 3
      const dx = (H[at(x - 1, y)]! - H[at(x + 1, y)]!) * 0.35
      const dy = (H[at(x, y - 1)]! - H[at(x, y + 1)]!) * 0.35
      const z = 1 / Math.sqrt(1 + dx * dx + dy * dy)
      normal[k] = unit(127.5 * (1 + dx * z))
      normal[k + 1] = unit(127.5 * (1 + dy * z))
      normal[k + 2] = unit(127.5 * (1 + z))
      mr[k] = 255
      mr[k + 1] = unit(237 + 29 * H[i]!)
      mr[k + 2] = 255
    }
  const encode = (b: Buffer) =>
    sharp(b, { raw: { channels: 3, width: w, height: h } })
      .png()
      .toBuffer()
  return [await encode(normal), await encode(mr)] as const
}
async function letters(t: NonNullable<Shape['text']>, size: Vector) {
  const length = Math.max(size[0], size[1])
  const width = Math.max(3, Math.round((384 * size[0]) / length))
  const height = Math.max(3, Math.round((384 * size[1]) / length))
  const png = await sharp({ create: { width, height, channels: 4, background: '#00000000' } })
    .png()
    .toBuffer()
  const art = {
    family: 'workshop',
    sha256: sha(png),
    reason: '已对照工单原始照片框和本行丝印',
    span: 1024,
    marks: [
      {
        type: 'legend',
        label: t.label,
        rect: [1, 3, 98, 94],
        ink: t.ink || '#e9e9df',
        family: t.family || 'engraved',
        weight: t.weight || '600',
      },
    ],
  }
  const { bytes } = await redraw(png, art, { transparent: true })
  const stats = await sharp(bytes).stats()
  need((stats.channels[3]?.max ?? 0) > 0, '文字重绘未生成有效字形')
  return bytes
}
export function materials(dst: Document) {
  const finishes = new Map<string, Material>(),
    coats = new Map<string, [Texture, Texture]>()
  const texture = (bytes: Buffer, label: string) => {
    need(dst.getRoot().listTextures().length < 155, '贴图数量超过预算，请合并相同表面工艺')
    return dst.createTexture(label).setImage(new Uint8Array(bytes)).setMimeType('image/png')
  }
  return async (p: Pick<BomPart, 'material'>, s: Pick<Shape, 'material' | 'finish' | 'text' | 'size'>) => {
    const key = s.material || p.material,
      f = s.finish || {},
      t = s.text
    const ref = hash(
      t ? { label: t.label, weight: t.weight, family: t.family, ink: t.ink, size: s.size } : { key, f },
    )
    if (finishes.has(ref)) return finishes.get(ref)!
    let mat: Material
    if (t && s.size) {
      const image = texture(await letters(t, s.size), 'print')
      mat = dst
        .createMaterial('verified-print')
        .setBaseColorFactor([1, 1, 1, 1])
        .setMetallicFactor(0)
        .setRoughnessFactor(0.64)
        .setAlphaMode('MASK')
        .setAlphaCutoff(0.38)
        .setBaseColorTexture(image)
    } else {
      const [swatch, m, r] = stock[key] || stock.other!
      mat = dst
        .createMaterial(key + (f.texture ? '-' + f.texture : ''))
        .setBaseColorFactor(rgb(f.color || swatch))
        .setMetallicFactor(f.metalness ?? m)
        .setRoughnessFactor(f.roughness ?? r)
      if (f.texture) {
        const style = f.texture
        if (!coats.has(style)) {
          const [a, b] = await roughen(style)
          coats.set(style, [texture(a, style + '-normal'), texture(b, style + '-roughness')])
        }
        const [normal, mr] = coats.get(style)!
        mat
          .setNormalTexture(normal)
          .setNormalScale(f.grain ?? 0.16)
          .setMetallicRoughnessTexture(mr)
      }
    }
    finishes.set(ref, mat)
    return mat
  }
}
