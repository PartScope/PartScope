import {
  bodyMesh,
  attribute,
  indexData,
  positionData,
  makeIndices,
  triangle,
  sample,
  material,
  roundedBox,
  stockBuffer,
  checked,
} from '../mesh.ts'
import type { Evidence, FactoryInstance, SolidBody, SolidInput } from '../types.ts'
import type { XY } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import sharp from 'sharp'
import { Shape, Path } from 'three'
import { project } from '../../../lib/spatial.ts'
import { io, readGLB } from '../../stock/shape.ts'
import { need, requireValue } from '../../util.ts'
import { solids, packageBody } from '../solids.ts'

// Inverse-project only exposed blue or green solder mask and the white silkscreen.
// Occupied footprints, photographed ports, bare metal and drill holes are
// specifically excluded. No front or rear case photo becomes a board face.
export async function finishMask(
  lib: Library,
  ctx: Evidence,
  owner: FactoryInstance,
  model: SolidBody,
  proofs: string[],
  colour = 'blue',
) {
  const green = colour === 'green'
  const [w, h] = model.size
  need(w && h, 'Missing mask dimensions')
  const x0 = owner.x - w / 2,
    y0 = owner.y - h / 2
  const { doc, scene } = await readGLB(model.bytes)
  const mesh = bodyMesh(scene)
  const width = Math.ceil(w * 19),
    height = Math.ceil(h * 19)
  for (const [i, key] of proofs.entries()) {
    const side = i ? 'back' : 'front'
    const src = ctx.origin.get(key),
      fit = src && ctx.align[src.id]
    need(fit?.side === side && src?.format === 'image', '缺少同面电路板影像')
    const { data, info } = await sharp(lib.get(src.hash))
      .removeAlpha()
      .toColourspace('srgb')
      .raw()
      .toBuffer({ resolveWithObject: true })
    need(info.width === src.width && info.height === src.height, '电路板影像尺寸发生变化')
    const { width: W, height: H, channels } = info,
      hide = new Uint8Array(W * H)
    for (const p of ctx.plan.parts.filter((t) => t.proof === key && t.id !== owner.id)) {
      const [x, y, w, h] = p.box
      for (let j = Math.max(0, Math.floor(y) - 2); j < Math.min(H, y + h + 2); j++)
        hide.fill(1, j * W + Math.max(0, Math.floor(x) - 2), j * W + Math.min(W, Math.ceil(x + w) + 2))
    }
    const out = Buffer.alloc(width * height * 3),
      mr = Buffer.alloc(out.length)
    for (let j = 0, k = 0; j < height; j++)
      for (let i = 0; i < width; i++, k += 3) {
        const [x, y] = project(fit.inverse, [x0 + ((i + 0.5) * w) / width, y0 + ((j + 0.5) * h) / height])
        const q = Math.floor(y) * W + Math.floor(x),
          b = q * channels
        const ok = x > 1 && x < W - 1 && y > 1 && y < H - 1 && !hide[q]
        const [r, g, a] = ok ? triangle(data, b) : [0, 0, 0]
        const substrate =
          ok && (green ? g - r > 12 && g - a > 1 && g > 48 && g < 173 : a - r > 70 && a - g > 25)
        const white = ok && r > 185 && a > 203 && g > 195 && Math.abs(r - g) < 26 && Math.abs(a - g) < 36
        const ink = white ? Math.min(1, (r - 185) / 42) : 0
        const lift = substrate ? Math.max(-29, Math.min(18, (g - 104) * 0.65)) : 0
        if (green) {
          out[k] = 60 + ink * 147 + lift
          out[k + 1] = 86 + ink * 129 + lift
          out[k + 2] = 74 + ink * 118 + lift
        } else {
          out[k] = 22 + ink * 166 + lift * 0.28
          out[k + 1] = 92 + ink * 108 + lift
          out[k + 2] = 143 + ink * 73 + lift
        }
        mr[k] = 255
        mr[k + 1] = 87 + ink * 47
        mr[k + 2] = 45 - ink * 27
      }
    const p = requireValue(
      mesh.listPrimitives().find((t) => material(t).getName() === 'mask-' + side),
      '缺少阻焊面',
    )
    const a = positionData(p),
      uv = new Float32Array((a.length / 3) * 2)
    for (let j = 0; j < a.length / 3; j++) {
      uv[j * 2] = (sample(a, j * 3) * 1000) / w + 0.5
      uv[j * 2 + 1] = 0.5 - (sample(a, j * 3 + 1) * 1000) / h
    }
    p.setAttribute(
      'TEXCOORD_0',
      doc.createAccessor().setBuffer(stockBuffer(doc)).setType('VEC2').setArray(uv),
    )
    const map = async (name: string, data: Buffer) =>
      doc
        .createTexture(name)
        .setMimeType('image/png')
        .setImage(
          await sharp(data, { raw: { width, height, channels: 3 } })
            .png({ palette: true, colours: 144 })
            .toBuffer(),
        )
    material(p)
      .setBaseColorFactor([1, 1, 1, 1])
      .setBaseColorTexture(await map(side + ' resist', out))
      .setMetallicFactor(1)
      .setRoughnessFactor(1)
      .setMetallicRoughnessTexture(await map(side + ' response', mr))
  }
  return Buffer.from(await io().writeBinary(doc))
}

// A macro shot may not be axis aligned. Preserve the four optical corners
// as UVs, and bind only the top of the encapsulant to the exact source crop.
export async function markedMemory({ lib, ctx, f, p }: SolidInput) {
  need(p.enterprise?.profile === 'marked-memory', 'Missing photo corners')
  const { evidence, corners } = p.enterprise
  const proof = f.evidence[evidence],
    src = proof && ctx.origin.get(proof.source)
  need(
    f.kind === 'ic' && p.artwork && proof?.box && src?.format === 'image' && src.width && src.height,
    '请提供已核对的封装顶面照片',
  )
  const [left, top, width, height] = proof.box
  need(
    width * height < 0.55 * src.width * src.height &&
      corners.every(([x, y]) => x >= left && x <= left + width && y >= top && y <= top + height),
    '封装四角或剪裁范围有误',
  )
  const shape = await packageBody(f.size, { style: 'fbga' })
  const [L, W] = f.size
  const { doc, scene } = await readGLB(shape.bytes),
    mesh = bodyMesh(scene)
  const orig = mesh.listPrimitives().find((q) => material(q).getName() === 'mould compound')
  need(orig, 'Missing mould surface')
  const cap = orig.clone(),
    buffer = stockBuffer(doc)
  const pos = positionData(orig),
    norm = attribute(orig, 'NORMAL')
  const idx = indexData(orig),
    front: number[] = [],
    rest: number[] = [],
    uv = new Float32Array((pos.length / 3) * 2)
  for (let j = 0; j < pos.length / 3; j++) {
    const x = 0.5 + (sample(pos, 3 * j) * 1000) / L,
      y = 0.5 - (sample(pos, 3 * j + 1) * 1000) / W
    for (const t of [0, 1] as const) {
      const v =
        corners[0][t] * (1 - x) * (1 - y) +
        corners[1][t] * x * (1 - y) +
        corners[2][t] * x * y +
        corners[3][t] * (1 - x) * y
      uv[2 * j + t] = (v - (t ? top : left)) / (t ? height : width)
    }
  }
  for (let k = 0; k < idx.length; k += 3) {
    const [n, m, l] = triangle(idx, k)
    ;(sample(norm, n * 3 + 2) + sample(norm, m * 3 + 2) + sample(norm, l * 3 + 2) > 2.7 ? front : rest).push(
      n,
      m,
      l,
    )
  }
  const png = await sharp(lib.get(src.hash))
    .extract({ left, top, width, height })
    .removeAlpha()
    .png()
    .toBuffer()
  const tex = doc.createTexture('laser code reference').setMimeType('image/png').setImage(png)
  const mat = material(orig)
    .clone()
    .setName('marked encapsulant')
    .setBaseColorFactor([1, 1, 1, 1])
    .setBaseColorTexture(tex)
  const indices = (a: number[]) =>
    doc.createAccessor().setBuffer(buffer).setType('SCALAR').setArray(makeIndices(idx, a))
  const before = checked(orig.getIndices())
  orig.setIndices(indices(rest))
  cap
    .setIndices(indices(front))
    .setAttribute('TEXCOORD_0', doc.createAccessor().setBuffer(buffer).setType('VEC2').setArray(uv))
    .setMaterial(mat)
  mesh.addPrimitive(cap)
  before.dispose()
  shape.bytes = Buffer.from(await io().writeBinary(doc))
  return shape
}

// Trace the registered ink as closed contours. Positive loops become raised
// strokes, negative loops their counters. No font or approximated wordmark.
function loops(bitmap: Buffer, w: number, h: number) {
  const links = new Map<number, number[]>(),
    stride = w + 1
  function add(a: number, b: number) {
    if (!links.has(a)) links.set(a, [])
    checked(links.get(a)).push(b)
  }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = y * w + x,
        k = y * stride + x
      if (!bitmap[j]) continue
      if (y === 0 || !bitmap[j - w]) add(k, k + 1)
      if (x === w - 1 || !bitmap[j + 1]) add(k + 1, k + 1 + stride)
      if (y === h - 1 || !bitmap[j + w]) add(k + 1 + stride, k + stride)
      if (x === 0 || !bitmap[j - 1]) add(k + stride, k)
    }
  const result: { q: XY[]; area: number }[] = []
  while (links.size) {
    const start = checked(links.keys().next().value),
      pts: XY[] = []
    let a = start
    do {
      const candidates = links.get(a)
      need(candidates?.length, '墨迹未封闭')
      const b = checked(candidates.pop())
      if (!candidates.length) links.delete(a)
      pts.push([a % stride, Math.floor(a / stride)])
      a = b
    } while (a !== start)
    if (pts.length < 16) continue
    // Retain submillimetre serifs while removing single-pixel stair steps.
    const q = pts
      .filter((v, i) => i % 3 === 0)
      .map((v, i): [number, number] => {
        const a = checked(pts[(i * 3 + pts.length - 1) % pts.length]),
          b = checked(pts[(i * 3 + 1) % pts.length])
        return [(a[0] + v[0] + b[0]) / 3, (a[1] + v[1] + b[1]) / 3]
      })
    const area = q.reduce((s, [x, y]: [number, number], i) => {
      const b = checked(q[(i + 1) % q.length])
      return s + (x * b[1] - y * b[0]) / 2
    }, 0)
    if (Math.abs(area) > 10) result.push({ q, area })
  }
  return result
}
function encloses(q: XY[], [x, y]: XY) {
  let inside = false
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    const [a, b] = checked(q[i]),
      [c, d] = checked(q[j])
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside
  }
  return inside
}
export async function relief({ lib, ctx, f, p }: SolidInput) {
  need(p.enterprise?.profile === 'printed-relief', 'Missing relief parameters')
  const proof = f.evidence[p.enterprise.evidence],
    src = proof && ctx.origin.get(proof.source)
  need(
    f.scope === 'product' &&
      f.kind === 'label' &&
      src?.format === 'image' &&
      src.width &&
      src.height &&
      proof?.box &&
      p.artwork,
    '浮雕必须来自已核验的产品局部',
  )
  const [left, top, width, height] = roundedBox(proof.box)
  need(width * height <= 1800000 && width * height < 0.65 * src.width * src.height, '请只截取局部压印区域')
  const [base, gradient] = p.enterprise.levels
  const pixels = await sharp(lib.get(src.hash))
    .extract({ left, top, width, height })
    .greyscale()
    .blur(0.8)
    .raw()
    .toBuffer()
  for (let i = 0; i < pixels.length; i++)
    pixels[i] =
      sample(pixels, i) < base + gradient * Math.max(0, Math.floor(i / width) / height - 0.52) ? 1 : 0
  const paths = loops(pixels, width, height),
    strokes = paths.filter((u) => u.area > 0).sort((a, b) => a.area - b.area)
  const all = strokes.flatMap((t) => t.q)
  need(all.length > 12 && all.length < 48000, '墨迹轮廓过于稀疏或复杂')
  const min: XY = [Math.min(...all.map((a) => a[0])), Math.min(...all.map((a) => a[1]))]
  const span: XY = [Math.max(...all.map((a) => a[0])) - min[0], Math.max(...all.map((a) => a[1])) - min[1]]
  need(span[0] / width > 0.85 && span[1] / height > 0.85, '墨迹还未贴合登记区域')
  const [L, W, D] = f.size
  const path = <T extends Path>(q: XY[], obj: T) => {
    q.forEach(([x, y]: [number, number], i) =>
      obj[i ? 'lineTo' : 'moveTo'](((x - min[0]) * L) / span[0], (-(y - min[1]) * W) / span[1]),
    )
    obj.closePath()
    return obj
  }
  const shapes = strokes.map((u) => ({ ...u, shape: path(u.q, new Shape()) }))
  for (const hole of paths.filter((t) => t.area < 0)) {
    const outer = shapes.find((t) => t.area > -hole.area && encloses(t.q, checked(hole.q[0])))
    if (outer) outer.shape.holes.push(path(hole.q, new Path()))
  }
  const s = solids()
  for (const u of shapes)
    s.solid('embossed ink', u.shape, D, 0, [[0.004, 0.004, 0.005], 0.48, 0.27], (ids, p, n) =>
      ids.every((j) => Math.hypot(...triangle(n, j * 3)) > 0.999),
    )
  return s.write()
}
