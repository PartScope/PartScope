import type { SurfaceStyle } from '../../stock/shape.ts'
import { bodyMesh, positionData, sample, material, roundedBox, stockBuffer } from '../mesh.ts'
import type { SolidInput } from '../types.ts'
import sharp from 'sharp'
import { Shape } from 'three'
import { io, readGLB } from '../../stock/shape.ts'
import { need } from '../../util.ts'
import { solids } from '../solids.ts'
import { extrusion, rounded } from './chassis.ts'

// Each allowed print window must be a separate attested subrectangle of
// the same label. A model never embeds a full serial number, PSID or QR
// when an omitted strip is merely hidden by a white polygon.
export async function foil({ ctx, f, p, lib }: SolidInput) {
  need(p.enterprise?.profile === 'compliance-foil', 'Missing foil data')
  const { windows, cut } = p.enterprise
  const full = f.evidence[0],
    source = full && ctx.origin.get(full.source)
  need(
    f.kind === 'label' &&
      f.scope === 'product' &&
      p.artwork &&
      full?.box &&
      source?.format === 'image' &&
      source.width &&
      source.height,
    '需提供本机实物标签和允许保留的印刷部位',
  )
  const [x, y, w, h] = full.box,
    [L, W, D] = f.size
  need(
    w * h < 0.3 * source.width * source.height &&
      D > 0.012 &&
      D <= 0.16 &&
      Math.abs(w / h / (L / W) - 1) < 0.085 &&
      cut < Math.min(L, W) / 6,
    '标签尺寸、比例或裁角不符',
  )
  const s = solids(),
    q = new Shape(),
    r = 0.74
  q.moveTo(r, 0)
  q.lineTo(L - cut, 0)
  if (cut) q.lineTo(L, -cut)
  q.lineTo(L, r - W)
  q.quadraticCurveTo(L, -W, L - r, -W)
  q.lineTo(r, -W)
  q.quadraticCurveTo(0, -W, 0, r - W)
  q.lineTo(0, -r)
  q.quadraticCurveTo(0, 0, r, 0)
  q.closePath()
  const paper: SurfaceStyle =
      p.enterprise.stock === 'silver'
        ? [[0.556, 0.568, 0.58], 0.32, 0.465]
        : [[0.552, 0.653, 0.82], 0.06, 0.535],
    ink = 0.003
  s.add('clipped film', extrusion(cut ? q : rounded(0, 0, L, W, r), D - ink, -ink / 2), paper)
  type Window = {
    left: number
    top: number
    dX: number
    dY: number
    tag: string
    crop: { left: number; top: number; width: number; height: number }
  }
  const allowed: Window[] = [],
    raw = lib.get(source.hash),
    meta = await sharp(raw).metadata()
  need(
    (!meta.orientation || meta.orientation === 1) &&
      meta.width === source.width &&
      meta.height === source.height,
    '印刷裁片需要原始分辨率',
  )
  for (const j of windows) {
    const clip = f.evidence[j]
    need(clip?.box && clip.source === full.source, '印刷部位必须来自同一原始标签照片')
    const [a, b, width, height] = roundedBox(clip.box),
      left = ((a - x) * L) / w,
      top = ((b - y) * W) / h,
      dX = (width * L) / w,
      dY = (height * W) / h
    need(
      width >= 10 &&
        height >= 10 &&
        left >= 0.23 &&
        top >= 0.23 &&
        left + dX < L - 0.23 &&
        top + dY < W - 0.23 &&
        L - left - dX + top > cut,
      '可打印区域超出标签实物边界',
    )
    for (const u of allowed)
      need(
        Math.max(left, u.left) >= Math.min(left + dX, u.left + u.dX) ||
          Math.max(top, u.top) >= Math.min(top + dY, u.top + u.dY),
        '印刷裁片之间重叠',
      )
    const tag = 'authorized print ' + j
    s.rect(tag, left + dX / 2, top + dY / 2, (D - ink) / 2, dX, dY, ink, 0.00035, paper)
    allowed.push({ left, top, dX, dY, tag, crop: { left: a, top: b, width, height } })
  }
  need(allowed.reduce((sum, e) => sum + e.dX * e.dY, 0) < 0.82 * L * W, '未给机身唯一识别信息保留足够的空白')
  const body = await s.write(),
    { doc, scene } = await readGLB(body.bytes)
  const mesh = bodyMesh(scene),
    buffer = stockBuffer(doc)
  for (const a of allowed) {
    const layer = mesh.listPrimitives().find((v) => material(v).getName() === a.tag)
    need(layer, 'Missing foil layer')
    const pos = positionData(layer),
      uv = new Float32Array((pos.length / 3) * 2)
    for (let i = 0; i < pos.length / 3; i++) {
      uv[2 * i] = (L / 2 + sample(pos, 3 * i) * 1000 - a.left) / a.dX
      uv[2 * i + 1] = (W / 2 - sample(pos, 3 * i + 1) * 1000 - a.top) / a.dY
    }
    // Estimate the neutral unprinted stock independently in each window.
    // Keep the photographed strokes and apply their attenuation to one
    // continuous paper material so the crop rectangles have no visible edge.
    const data = await sharp(raw).extract(a.crop).removeAlpha().toColourspace('srgb').raw().toBuffer()
    const histogram = new Uint32Array(256)
    for (let k = 0; k < data.length; k += 3) {
      const value = sample(data, k + 1)
      histogram[value] = sample(histogram, value) + 1
    }
    let i = 255,
      n = 0
    while (i > 100 && n < data.length / 15) n += sample(histogram, i--)
    const white = Math.max(i - 7, 92)
    for (let k = 0; k < data.length; k += 3) {
      const ink = Math.min(255, Math.round((255 * Math.max(0, sample(data, k + 1) - 6)) / (white - 6)))
      data[k] = data[k + 1] = data[k + 2] = ink
    }
    const img = await sharp(data, { raw: { width: a.crop.width, height: a.crop.height, channels: 3 } })
      .png()
      .toBuffer()
    const texture = doc.createTexture(a.tag).setImage(img).setMimeType('image/png')
    layer.setAttribute('TEXCOORD_0', doc.createAccessor().setBuffer(buffer).setType('VEC2').setArray(uv))
    material(layer).setBaseColorTexture(texture)
  }
  return { ...body, bytes: Buffer.from(await io().writeBinary(doc)) }
}
