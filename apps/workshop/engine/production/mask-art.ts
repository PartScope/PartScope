import { bodyMesh, positionData, sample, material, stockBuffer, checked } from './mesh.ts'
import type { Evidence, SolidBody } from './types.ts'
import type { Library } from '../library.ts'
import sharp from 'sharp'
import { io, readGLB } from '../stock/shape.ts'
import { need } from '../util.ts'
import { exposeM2 } from './m2-laminate.ts'
import { project } from '../../lib/spatial.ts'

// Recover just the exposed finish of a registered carrier. Occupied component
// footprints, edge contacts, stickers and holes are excluded before projecting
// the artwork. No full-board photograph is mapped onto the assembled object.
export async function solderMask(lib: Library, ctx: Evidence, model: SolidBody) {
  const { plan } = ctx,
    [w, h] = plan.size
  const { doc, scene } = await readGLB(model.bytes)
  const mesh = bodyMesh(scene)
  for (const [side, key] of [
    ['front', plan.frontPhoto],
    ['back', plan.backPhoto],
  ] as const) {
    const source = key && ctx.origin.get(key)
    need(source, 'Missing board photo')
    const H = checked(ctx.align[source.id]).inverse
    const raw = await sharp(lib.get(source.hash))
      .autoOrient()
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
    const { width: W, height: T } = raw.info
    const p = mesh.listPrimitives().find((t) => t.getMaterial()?.getName() === 'mask-' + side)
    need(p && W === source.width && T === source.height, '找不到有效的板面或标定已过期')
    if (plan.gauges?.some((g) => ['m2-m', 'm2-bm'].includes(g.type))) exposeM2(doc, mesh, p, w, side)
    const points = positionData(p),
      uv = new Float32Array((points.length / 3) * 2)
    for (let i = 0; i < points.length / 3; i++) {
      uv[i * 2] = 0.5 + (sample(points, 3 * i) * 1000) / w
      uv[2 * i + 1] = 0.5 - (sample(points, 3 * i + 1) * 1000) / h
    }
    p.setAttribute(
      'TEXCOORD_0',
      doc.createAccessor().setBuffer(stockBuffer(doc)).setType('VEC2').setArray(uv),
    )
    const ids = plan.parts.filter((q) => q.id !== plan.base && q.side === side && q.proof === key)
    const boxes = ids.map((q) => q.box)
    const a = project(H, [0, 0]),
      b = project(H, [w, 0])
    const ppm = Math.max(8, Math.min(4096 / Math.max(w, h), Math.hypot(b[0] - a[0], b[1] - a[1]) / w))
    const width = Math.round(ppm * w),
      height = Math.round(ppm * h)
    const tmp = Buffer.alloc(width * height * 3),
      channels = raw.info.channels,
      hidden = new Uint8Array(W * T)
    for (const [x, y, l, m] of boxes) {
      const u = Math.max(0, Math.floor(x) - 2),
        v = Math.min(W, Math.ceil(x + l) + 2)
      for (let j = Math.max(0, Math.floor(y) - 2); j < Math.min(T, Math.ceil(y + m) + 2); j++)
        hidden.fill(1, j * W + u, j * W + v)
    }
    const specular = Buffer.alloc(tmp.length)
    for (let j = 0, i = 0; j < height; j++)
      for (let k = 0; k < width; k++, i += 3) {
        const x = ((k + 0.5) * w) / width,
          y = ((j + 0.5) * h) / height
        const [u, v] = project(H, [x, y]),
          index = Math.floor(v) * W + Math.floor(u)
        // The contacts have separate geometry. This is also the exclusion
        // envelope for the rear pads, whose visible length differs from the front.
        const usable =
          u > 0 &&
          u < W &&
          v > 0 &&
          v < T &&
          !hidden[index] &&
          x > 0.08 &&
          x < w - 2.91 &&
          y > 0.084 &&
          y < h - 0.084 &&
          Math.hypot(side === 'front' ? x : Math.max(0, x - 1), y - h / 2) > (side === 'front' ? 2.88 : 3.12)
        let val = 0
        if (usable) {
          const q = index * channels,
            d = raw.data
          const lum = sample(d, q) * 0.28 + sample(d, q + 1) * 0.55 + sample(d, q + 2) * 0.17
          val = Math.min(1, Math.max(0, (lum - 70) * 0.0071))
          // Suppress directional reflections in the measured solder-mask albedo.
          const lift = Math.max(-14, Math.min(18, (lum - 42) * 0.56))
          tmp[i] = 31 + lift + val * 156
          tmp[i + 1] = 35 + lift + val * 157
          tmp[i + 2] = 42 + lift + val * 155
        } else {
          tmp[i] = 31
          tmp[i + 1] = 35
          tmp[i + 2] = 42
        }
        specular[i] = 255
        specular[i + 1] = 83 + val * 57
        specular[i + 2] = 43 - val * 32
      }
    const texture = async (data: Buffer, label: string) => {
      const png = await sharp(data, { raw: { width, height, channels: 3 } })
        .png({ palette: true, colours: 184 })
        .toBuffer()
      return doc.createTexture(label).setMimeType('image/png').setImage(png)
    }
    const m = material(p)
    m.setBaseColorFactor([1, 1, 1, 1]).setBaseColorTexture(
      await texture(tmp, side + ' solder mask and silkscreen'),
    )
    m.setRoughnessFactor(1)
      .setMetallicFactor(1)
      .setMetallicRoughnessTexture(await texture(specular, side + ' mask response'))
  }
  return Buffer.from(await io().writeBinary(doc))
}
