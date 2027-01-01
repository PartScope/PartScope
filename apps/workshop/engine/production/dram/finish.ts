import { bodyMesh, positionData, triangle, sample, material, stockBuffer, checked } from '../mesh.ts'
import type { Evidence, SolidBody, Pattern } from '../types.ts'
import type { CardShape } from './card.ts'
import type { Library } from '../../library.ts'
import sharp from 'sharp'
import { io, readGLB } from '../../stock/shape.ts'
import { project } from '../../../lib/spatial.ts'
import { need, requireValue } from '../../util.ts'

// Green DIMM photographs often have a large white reflection from one
// softbox. Estimate the illumination field only from exposed green mask.
// Normalize local contrast so the studio light does not travel with the
// object, retaining visible traces and via apertures in the albedo.
function greenField(data: Buffer, W: number, H: number, C: number, blocked: Uint8Array) {
  const w = Math.ceil(W / 24),
    h = Math.ceil(H / 24)
  const totals = new Float64Array(w * h),
    count = new Uint32Array(w * h)
  for (let j = 0; j < W * H; j++) {
    if (blocked[j]) continue
    const i = j * C,
      r = sample(data, i),
      g = sample(data, i + 1),
      b = sample(data, i + 2)
    if (g < 45 || g > 232 || g - r < 2 || g - b < 0) continue
    const k = Math.floor((j % W) / 24) + Math.floor(j / W / 24) * w
    totals[k] = sample(totals, k) + r * 0.28 + g * 0.55 + b * 0.17
    count[k] = sample(count, k) + 1
  }
  const field = new Float64Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let t = 0,
        n = 0
      for (let v = Math.max(y - 2, 0); v <= Math.min(h - 1, y + 2); v++)
        for (let u = Math.max(x - 2, 0); u <= Math.min(w - 1, x + 2); u++) {
          const m = (3 - Math.abs(u - x)) * (3 - Math.abs(v - y))
          t += m * sample(totals, u + v * w)
          n += m * sample(count, u + v * w)
        }
      field[x + y * w] = n ? t / n : 95
    }
  return (a: number, b: number) => {
    const x = Math.min(w - 1.01, Math.max(0, a / 24 - 0.5)),
      y = Math.min(h - 1.01, Math.max(0, b / 24 - 0.5))
    const u = x % 1,
      v = y % 1,
      i = Math.floor(x) + w * Math.floor(y)
    return (
      (1 - v) * ((1 - u) * sample(field, i) + u * sample(field, i + 1)) +
      v * ((1 - u) * sample(field, i + w) + u * sample(field, i + w + 1))
    )
  }
}

// Recover silk, solder-mask openings and via highlights only where the
// board is actually visible. The contact strip has separate solid lands.
// Never map the populated module across its printed circuit board.
export async function coat(
  lib: Library,
  ctx: Evidence,
  board: SolidBody,
  spec: CardShape,
  mask: NonNullable<Pattern['mask']> = 'black',
) {
  const { plan } = ctx,
    w = spec.W,
    h = spec.H,
    dy = plan.size[1] - h
  const { doc, scene } = await readGLB(board.bytes)
  const shape = bodyMesh(scene),
    scale = { black: [32, 35, 42], green: [36, 92, 58], blue: [23, 46, 89] }[mask]
  for (const [side, key] of [
    ['front', plan.frontPhoto],
    ['back', plan.backPhoto],
  ] as const) {
    const source = checked((key && ctx.origin.get(key)) || undefined)
    const matrix = checked(ctx.align[source.id]).inverse
    const {
      data,
      info: { width: W, height: H, channels: C },
    } = await sharp(lib.get(source.hash))
      .autoOrient()
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
    need(W === source.width && H === source.height, '内存原片像素与标定数据不符')
    const prim = requireValue(
      shape.listPrimitives().find((t) => t.getMaterial()?.getName() === 'mask-' + side),
      '找不到预期的阻焊表面',
    )
    const pos = positionData(prim),
      uv = new Float32Array((pos.length / 3) * 2)
    for (let j = 0; j < pos.length / 3; j++) {
      uv[2 * j] = 0.5 + (sample(pos, j * 3) * 1000) / w
      uv[2 * j + 1] = 0.5 - (sample(pos, j * 3 + 1) * 1000) / h
    }
    prim.setAttribute(
      'TEXCOORD_0',
      doc.createAccessor().setBuffer(stockBuffer(doc)).setType('VEC2').setArray(uv),
    )
    // Mask coordinates are the original source pixels, not inferred boxes.
    const blocked = new Uint8Array(W * H)
    for (const q of plan.parts) {
      if (q.id === plan.base || q.side !== side || q.proof !== key) continue
      const [x, y, a, b] = q.box
      for (let j = Math.max(0, Math.floor(y) - 1); j <= Math.min(H - 1, Math.ceil(y + b)); j++)
        blocked.fill(1, j * W + Math.max(0, Math.floor(x) - 1), j * W + Math.min(W, Math.ceil(x + a) + 1))
    }
    const p0 = project(matrix, [0, dy]),
      p1 = project(matrix, [w, dy])
    const width = Math.max(720, Math.min(4096, Math.round(Math.hypot(p1[0] - p0[0], p1[1] - p0[1])))),
      height = Math.round((width * h) / w)
    const base = Buffer.alloc(width * height * 3),
      orm = Buffer.alloc(base.length)
    const incident = mask === 'green' ? greenField(data, W, H, C, blocked) : null
    for (let y = 0, i = 0; y < height; y++)
      for (let x = 0; x < width; x++, i += 3) {
        const u = ((x + 0.5) / width) * w,
          v = ((y + 0.5) / height) * h,
          [a, b] = project(matrix, [u, v + dy])
        const j = Math.floor(b) * W + Math.floor(a)
        const onBoard =
          a > 1 && a < W - 1 && b > 1 && b < H - 1 && !blocked[j] && u > 0.12 && u < w - 0.12 && v > 0.12
        let value = 0
        if (v >= h - spec.top - 0.043) {
          // Unmasked lead-in. Copper silhouettes are not sampled from a photo.
          const face = mask === 'green' ? [94, 81, 44] : [111, 57, 37]
          for (let k = 0; k < 3; k++) base[i + k] = sample(face, k)
        } else if (onBoard && incident) {
          const r = sample(data, j * C),
            g = sample(data, j * C + 1),
            blue = sample(data, j * C + 2),
            l = r * 0.28 + g * 0.55 + blue * 0.17
          const local = incident(a, b),
            f = l / Math.max(36, local)
          const weight = Math.max(0.37, Math.min(1.23, 1 + (f - 1) * 1.45))
          const exposed = r > g + 10 && g > blue + 7
          const tint = exposed ? [162, 138, 79] : scale
          for (let k = 0; k < 3; k++) base[i + k] = Math.round(sample(tint, k) * weight)
          value = exposed ? 0.8 : Math.min(0.35, Math.abs(f - 1) * 0.85)
        } else if (onBoard) {
          const pix = triangle(data, j * C)
          const l = sample(pix, 0) * 0.28 + sample(pix, 1) * 0.55 + sample(pix, 2) * 0.17
          const lift = Math.max(-0.09, Math.min(0.09, (l - 45) / 196))
          const color = Math.max(...pix) - Math.min(...pix)
          const edge = v < 1.5 || v > h - 4 || u < 2.5 || u > w - 2.5
          value = Math.min(1, Math.max(0, (l - 60) * 0.0062))
          if (edge && l > 151 && color < 35) value = 0
          for (let k = 0; k < 3; k++)
            base[i + k] = Math.round(
              sample(scale, k) * (1 + lift) + (sample(pix, k) - sample(scale, k)) * value * 0.91,
            )
        } else for (let k = 0; k < 3; k++) base[i + k] = sample(scale, k)
        orm[i] = 255
        orm[i + 1] = Math.round(106 + value * 33)
        orm[i + 2] = Math.round(36 + value * 79)
      }
    const texture = async (raw: Buffer, title: string) =>
      doc
        .createTexture(side + ' ' + title)
        .setImage(
          await sharp(raw, { raw: { width, height, channels: 3 } })
            .png({ palette: true, colours: 192 })
            .toBuffer(),
        )
        .setMimeType('image/png')
    material(prim)
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(await texture(base, 'resist and ink'))
      .setRoughnessFactor(1)
      .setMetallicFactor(1)
      .setMetallicRoughnessTexture(await texture(orm, 'surface finish'))
  }
  return { ...board, bytes: Buffer.from(await io().writeBinary(doc)) }
}
