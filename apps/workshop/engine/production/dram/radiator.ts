import { bodyMesh, attribute, positionData, sample, material, stockBuffer, checked } from '../mesh.ts'
import type { SolidInput, Pattern, SolidBody } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// PCGH sample F5-6000J2636H24GX2-TZ5NRW. All exterior points in mm,
// orthorectified relative to the 44 mm envelope, X right and Y down.
// The spreader is really two removable blades, not a printed board face.
import { Shape, ExtrudeGeometry, SphereGeometry, CircleGeometry, PlaneGeometry } from 'three'
import sharp from 'sharp'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { need, requireValue } from '../../util.ts'
import { io, readGLB } from '../../stock/shape.ts'
import { solids } from '../solids.ts'

const pearl: SurfaceStyle = [[0.808, 0.799, 0.77], 0.365, 0.311],
  cut: SurfaceStyle = [[0.557, 0.526, 0.472], 0.932, 0.212]
const anodized: SurfaceStyle = [[0.019, 0.019, 0.023], 0.682, 0.356],
  opal: SurfaceStyle = [[0.719, 0.796, 0.862], 0.028, 0.345]
const pad: SurfaceStyle = [[0.49, 0.474, 0.421], 0.828, 0.278],
  tin: SurfaceStyle = [[0.51, 0.507, 0.48], 0.828, 0.291]
function profile(x: number, y: number) {
  const s = new Shape()
  s.moveTo(x, -y)
  return {
    s,
    line: (a: number, b: number) => s.lineTo(a, -b),
    bend: (a: number, b: number, c: number, d: number, e: number, f: number) =>
      s.bezierCurveTo(a, -b, c, -d, e, -f),
  }
}
function chamfer(path: Shape, z: number, d: number, r: number) {
  path.closePath()
  return new ExtrudeGeometry(path, {
    depth: d - 2 * r,
    curveSegments: 24,
    steps: 1,
    bevelEnabled: true,
    bevelSegments: 4,
    bevelSize: r,
    bevelThickness: r,
  }).translate(0, 0, z + r)
}
function blade() {
  const { add, rect, write } = solids()
  const L = 2.36,
    R = 130.99,
    T = 0.095,
    B = 38.905
  function outline() {
    const p = profile(L, 7.04)
    p.bend(L, 6.79, L + 0.16, 6.65, L + 0.39, 6.65)
    p.line(65.1, 6.65)
    p.bend(73.9, 6.65, 82.96, T, 89.24, T)
    p.line(R - 0.39, T)
    p.bend(R - 0.12, T, R, 0.28, R, 0.56)
    return p
  }
  const rim = outline()
  rim.line(R, B - 0.4)
  rim.bend(R, B - 0.1, R - 0.11, B, R - 0.42, B)
  rim.line(L + 0.41, B)
  rim.bend(L + 0.11, B, L, B - 0.13, L, B - 0.43)
  add('diamond cut', chamfer(rim.s, 0, 1.03, 0.095), cut)
  // Split the outward face at both bright milled grooves. The steps and
  // troughs retain a recess at grazing incidence as well as a metallic rim.
  const top = profile(L + 0.02, 7.04)
  top.bend(L + 0.02, 6.79, L + 0.16, 6.655, L + 0.39, 6.655)
  top.line(65.1, 6.655)
  top.bend(73.9, 6.655, 82.96, 0.119, 89.24, 0.119)
  top.line(113.54, 0.119)
  top.line(83.1, 11.12)
  top.bend(79.7, 12.39, 76, 13.14, 71.82, 13.14)
  top.line(L + 0.02, 13.14)
  add('white anodized', chamfer(top.s, 1.024, 0.663, 0.11), pearl)
  const lip = profile(L + 0.025, 13.96)
  lip.line(71.82, 13.96)
  lip.bend(76, 13.96, 79.85, 13.25, 83.32, 11.96)
  lip.line(116.21, 0.12)
  lip.line(R - 0.38, 0.12)
  lip.bend(R - 0.11, 0.12, R - 0.02, 0.28, R - 0.02, 0.56)
  lip.line(R - 0.02, 14.872)
  lip.line(L + 0.025, 14.872)
  add('white anodized', chamfer(lip.s, 1.025, 0.616, 0.105), pearl)
  const base = profile(L + 0.02, 31.23)
  base.line(R - 0.02, 31.23)
  base.line(R - 0.02, 32.02)
  base.line(61.55, 32.02)
  base.bend(57.93, 32.02, 55.9, 32.47, 52.82, 33.52)
  base.line(37.26, 38.88)
  base.line(L + 0.42, 38.88)
  base.bend(L + 0.12, 38.88, L + 0.02, 38.77, L + 0.02, 38.49)
  add('white anodized', chamfer(base.s, 1.023, 0.652, 0.105), pearl)
  const peak = profile(39.67, 38.88)
  peak.line(53.35, 34.26)
  peak.bend(56.2, 33.28, 58.35, 32.94, 61.66, 32.94)
  peak.line(R - 0.02, 32.94)
  peak.line(R - 0.02, 38.48)
  peak.bend(R - 0.02, 38.74, R - 0.12, 38.88, R - 0.42, 38.88)
  add('white anodized', chamfer(peak.s, 1.025, 0.612, 0.104), pearl)
  rect('black fascia', 66.675, 23.04, 1.356, 128.736, 16.084, 0.655, 0.074, anodized)
  return write()
}
async function guide({ print, lib, f, ctx }: Omit<SolidInput, 'p'> & { print: Pattern | null }) {
  const { add, write } = solids()
  // The crown is low near the centre. The two higher ends are seen
  // through opposite windows; the rear extrusion mirrors the front.
  const p = profile(3.4, 12.42)
  p.line(3.4, 5.27)
  p.bend(3.4, 4.2, 3.88, 3.76, 4.86, 3.76)
  p.line(24.43, 3.76)
  p.line(25.04, 4.15)
  p.line(50.62, 4.15)
  p.bend(54.74, 4.15, 57.9, 4.84, 61.08, 4.84)
  p.line(72.27, 4.84)
  p.bend(75.45, 4.84, 78.61, 4.15, 82.73, 4.15)
  p.line(108.31, 4.15)
  p.line(108.92, 3.76)
  p.line(128.49, 3.76)
  p.bend(129.47, 3.76, 129.95, 4.2, 129.95, 5.27)
  p.line(129.95, 12.42)
  add('opal diffuser', chamfer(p.s, -2.135, 4.27, 0.147), opal)
  if (!print) return write()
  // The sample shows the mark on the top of the diffuser. Project only
  // the dark ink, so the unprinted part continues to receive LED light.
  const face = print.dram?.face,
    q = face && f.evidence[face.evidence],
    source = q && ctx.origin.get(q.source)
  need(
    face &&
      source?.hash === face.hash &&
      q?.box &&
      q.box.every((v, i) => v === face.box[i]) &&
      q.box.join() === '1342,1986,83,278',
    '顶部标志需要与校正框匹配的本批次点亮原照',
  )
  const [left, top, width, height] = q.box
  const roi = await sharp(lib.get(source.hash))
    .autoOrient()
    .extract({ left, top, width, height })
    .png()
    .toBuffer()
  const lum = await sharp(roi).rotate(90).removeAlpha().extractChannel('green').raw().toBuffer()
  const mask = Buffer.alloc(278 * 83 * 4)
  for (let j = 0; j < 278 * 83; j++) {
    mask.fill(20, j * 4, j * 4 + 3)
    mask[j * 4 + 3] = Math.max(0, Math.min(255, (147 - sample(lum, j)) * 4.4))
  }
  const mark = await sharp(mask, { raw: { width: 278, height: 83, channels: 4 } })
    .png()
    .toBuffer()
  add('guide ink', new PlaneGeometry(10.55, 1.78).rotateX(-Math.PI / 2).translate(66.675, -4.678, 0), [
    [1, 1, 1],
    0.025,
    0.57,
  ])
  const result = await write(),
    { doc, scene } = await readGLB(result.bytes)
  const layer = bodyMesh(scene)
    .listPrimitives()
    .find((q) => q.getMaterial()?.getName() === 'guide ink')
  need(layer, 'Missing printed surface')
  const pos = positionData(layer),
    uv = new Float32Array((pos.length / 3) * 2)
  for (let i = 0; i < pos.length / 3; i++) {
    const u = 0.5 + (sample(pos, i * 3) * 1000) / 10.55,
      v = 0.5 + (sample(pos, i * 3 + 2) * 1000) / 1.78
    uv[2 * i] = u
    uv[2 * i + 1] = (28 - 17 * u + 46 * v) / 83
  }
  const texture = doc.createTexture('original diffuser print').setMimeType('image/png').setImage(mark)
  material(layer).setBaseColorTexture(texture).setAlphaMode('MASK').setAlphaCutoff(0.4)
  layer.setAttribute(
    'TEXCOORD_0',
    doc.createAccessor().setBuffer(stockBuffer(doc)).setType('VEC2').setArray(uv),
  )
  return { ...result, bytes: Buffer.from(await io().writeBinary(doc)) }
}
// Four visible solder terminations. The emitting surface is a separate
// convex lens facing the diffuser, never the whole plastic carrier.
export function sideEmitter(tilt?: number) {
  need(tilt != null && Number.isFinite(tilt) && Math.abs(tilt) <= 90, '侧发光器件需要实测平面角度')
  const { add, write } = solids()
  const angle = (-tilt * Math.PI) / 180
  function box(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r: number,
    style: SurfaceStyle,
  ) {
    add(name, new RoundedBoxGeometry(w, h, d, 2, r).translate(x, -y, z).rotateZ(angle), style)
  }
  box('ceramic carrier', 0, 0.03, 0.605, 3.83, 0.54, 0.895, 0.066, [[0.822, 0.808, 0.764], 0.022, 0.459])
  for (const s of [-1, 1]) {
    box('LED cathode finish', s * 1.858, 0.052, 0.491, 0.352, 0.558, 0.79, 0.043, pad)
    box('solder', s * 1.98, 0.1, 0.111, 0.956, 0.994, 0.222, 0.072, tin)
    box('solder', s * 0.431, 0.527, 0.105, 0.416, 0.926, 0.21, 0.072, tin)
    box('leadframe', s * 0.431, 0.39, 0.399, 0.36, 0.462, 0.48, 0.056, pad)
  }
  const dome = new SphereGeometry(1, 48, 18, 0, Math.PI * 2, 0, Math.PI / 2)
  dome.scale(1.158, 1.072, 0.523).translate(0, 0.203, 0.572).rotateZ(angle)
  add('LED aperture', dome, [[0.843, 0.823, 0.645], 0.018, 0.229])
  const face = new CircleGeometry(1, 48).scale(1.158, 0.523, 1).rotateX(Math.PI / 2)
  add('LED aperture', face.translate(0, 0.203, 0.572).rotateZ(angle), [[0.843, 0.823, 0.645], 0.018, 0.229])
  return write()
}
// The macro shows 8 solder menisci per edge on the rear ENE package.
// The 3x4 front device has two broadened side terminals. Their footprints
// under the body remain unknown, so no exposed die pad is invented.
interface Mounted {
  pins?: number
  w: number
  h: number
  d: number
  rows: number
  sides: number
  pitch: number
  toe: number
  kind: 'power' | 'ic'
}
const mounted: Record<string, Mounted> = {
  'd5-ene32': { pins: 32, w: 5, h: 5, d: 0.85, rows: 8, sides: 8, pitch: 0.5, toe: 0.33, kind: 'ic' },
  'd5-apw-package': { w: 3, h: 4, d: 0.75, rows: 7, sides: 9, pitch: 0.4, toe: 0.24, kind: 'power' },
}
function chip(spec: Mounted) {
  const { rect, write } = solids()
  const { w, h, d, rows, sides, pitch, toe } = spec
  rect('charcoal', 0, 0, 0.015, w, h, d - 0.03, 0.042)
  for (const s of [-1, 1]) {
    for (let i = 0; i < rows; i++) {
      const x = (i - (rows - 1) * 0.5) * pitch
      rect('solder', x, (s * (h + toe)) / 2, (0.126 - d) / 2, pitch * 0.54, toe, 0.126, 0.041, tin)
    }
    for (let i = 0; i < sides; i++) {
      let y = (i - (sides - 1) * 0.5) * pitch
      if (sides === 9 && i !== 4) y += Math.sign(y) * 0.085
      rect(
        'solder',
        (s * (w + toe)) / 2,
        y,
        (0.126 - d) / 2,
        toe,
        sides === 9 && i === 4 ? 0.52 : pitch * 0.54,
        0.126,
        0.043,
        tin,
      )
    }
  }
  return write()
}
async function surface(
  { ctx, lib, f, p }: SolidInput,
  result: SolidBody,
  kind: string,
  dims: [number, number],
) {
  if (!p.artwork) return result
  const { face } = p.dram || {}
  const q = face && f.evidence[face.evidence],
    source = q && ctx.origin.get(q.source)
  need(
    face && source?.hash === face.hash && q?.box && q.box.every((v, i) => v === face.box[i]),
    '封装或铭牌原照与记录不符',
  )
  const { imprint } = await import('../patterns.ts')
  const name = kind === 'shell' ? 'black fascia' : 'charcoal'
  const bytes = await imprint(lib, source, q.box, '270', { ...result, size: [...dims, result.size[2]] }, name)
  if (kind !== 'shell') return { ...result, bytes }
  // Keep the physical plate edges, with UV only on the black band. The
  // word mark comes from the unclipped front photo. No replacement font.
  const { doc, scene } = await readGLB(bytes)
  const layer = bodyMesh(scene)
    .listPrimitives()
    .find((q) => q.getMaterial()?.getName() === 'surface artwork')
  need(layer, 'Missing printed surface')
  const pos = positionData(layer),
    uv = attribute(layer, 'TEXCOORD_0')
  for (let i = 0; i < pos.length / 3; i++) {
    const x = 66.675 + sample(pos, i * 3) * 1000,
      y = 19.5 - sample(pos, i * 3 + 1) * 1000
    uv[i * 2] = (x - 85.12) / dims[0]
    uv[i * 2 + 1] = (y - 19.65) / dims[1]
  }
  // Suppress photo noise at the edges of the crop. Otherwise a single
  // bright pixel can make a false ridge across the whole metal band.
  const art = checked(material(layer).getBaseColorTexture())
  const {
    data,
    info: { width, height },
  } = await sharp(checked(art.getImage())).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  for (let i = 0; i < data.length; i += 3) {
    const t = Math.min(
      1,
      Math.max(0, (Math.max(sample(data, i), sample(data, i + 1), sample(data, i + 2)) - 23) / 36),
    )
    for (let c = 0; c < 3; c++)
      data[i + c] = Math.round((c === 2 ? 23 : 21) * (1 - t) + sample(data, i + c) * t)
  }
  art.setImage(
    await sharp(data, { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer(),
  )
  const info = material(layer).getBaseColorTextureInfo()
  checked(info).setWrapS(33071).setWrapT(33071)
  return { ...result, bytes: Buffer.from(await io().writeBinary(doc)) }
}
export async function illuminatedSolid(args: SolidInput) {
  const { f, p } = args
  need(
    !p.print &&
      !p.substrate &&
      !p.dot &&
      !p.mask &&
      !p.band &&
      !p.dram?.face?.quad &&
      !p.dram?.lands &&
      !p.dram?.corner,
    '散热片与灯珠不接受通用贴图、焊盘或板材参数',
  )
  need(!!p.dram?.face === !!p.artwork, '专用印刷需要登记照片原始坐标')
  if (p.design === 'd5-side-led') {
    need(
      !p.artwork && f.kind === 'other' && f.group === 'led' && f.pins === 4 && f.mount === 'smd',
      '灯珠应为四焊端侧发光贴片封装',
    )
    return sideEmitter(p.dram?.tilt)
  }
  need(p.dram?.tilt == null, '倾角只能用于侧发光贴片')
  if (p.design === 'd5-neo-shell' || p.design === 'd5-neo-guide') {
    need(
      f.scope === 'product' && args.ctx.plan.assemblyDatum === 'envelope' && args.ctx.plan.size[1] === 44,
      '这种散热片只适用于 44 mm 的原样品',
    )
    if (p.design === 'd5-neo-guide') {
      need(f.kind === 'guard' && f.material === 'plastic', '此导光件为独立的半透明实体')
      return guide({ print: p.artwork ? p : null, lib: args.lib, f, ctx: args.ctx })
    }
    need(f.kind === 'spreader' && f.material === 'aluminium', '散热片为独立金属件')
    return surface(args, await blade(), 'shell', [39.1, 8.9])
  }
  const m = requireValue(mounted[p.design], '没有该物理外廓')
  need(
    f.pins === m.pins &&
      f.kind === m.kind &&
      f.pitch === m.pitch &&
      f.mount === 'smd' &&
      f.group === 'semiconductor',
    '辅助器件与封装约束不符',
  )
  return surface(args, await chip(m), p.design, [m.w, m.h])
}
