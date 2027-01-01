import { bodyMesh, positionData, triangle, sample, material, stockBuffer } from '../mesh.ts'
import type { SolidInput, SolidBody } from '../types.ts'
import type { Vector } from '../../project-types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// K5.01.FL05ED9401 reviewed by 3DNews, article 1151570. Coordinates
// are millimetres in the registered 42 mm assembly, x right, y down.
// Only the four grooves on the outside and the channels visible in the
// detached plate are modelled. The rear interface pad was not exposed.
import { Shape, Path, ExtrudeGeometry } from 'three'
import sharp from 'sharp'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'
import { readGLB, io } from '../../stock/shape.ts'
const graphite: SurfaceStyle = [[0.146, 0.147, 0.159], 0.814, 0.357],
  edge: SurfaceStyle = [[0.22, 0.215, 0.225], 0.895, 0.281]
const opal: SurfaceStyle = [[0.738, 0.814, 0.888], 0.024, 0.329]
const L = 3.125,
  R = 130.225,
  H = 35.9,
  M = (R + L) / 2
const plate = (shape: Shape, z: number, d: number, r: number) => {
  shape.closePath()
  return new ExtrudeGeometry(shape, {
    depth: d - r * 2,
    curveSegments: 15,
    steps: 1,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: r,
    bevelThickness: r,
  }).translate(0, 0, z + r)
}

// White stripe ends traced on the assembled rear view, in original
// pixels. The left edge and the light-window edge clip these motifs.
const stripes = [
  [149, 449, 149, 469, 216, 534, 235, 534],
  [974, 407, 1037, 472, 1058, 472, 994, 407],
  [870, 408, 992, 531, 1012, 531, 890, 408],
  [149, 397, 149, 416, 209, 477, 229, 477],
  [149, 345, 149, 365, 317, 534, 338, 534],
  [149, 294, 149, 314, 245, 411, 266, 411],
  [149, 242, 149, 263, 233, 347, 253, 347],
  [149, 190, 149, 211, 349, 411, 370, 411],
  [149, 138, 149, 158, 271, 281, 291, 281],
  [149, 87, 149, 107, 519, 475, 540, 475],
  [175, 80, 439, 345, 460, 345, 195, 80],
  [226, 80, 556, 409, 578, 409, 247, 80],
  [278, 80, 476, 278, 497, 278, 298, 80],
  [330, 80, 727, 474, 748, 474, 350, 80],
  [382, 80, 647, 344, 668, 344, 402, 80],
  [484, 80, 749, 344, 770, 344, 505, 80],
  [536, 80, 803, 344, 824, 344, 557, 80],
  [588, 80, 788, 278, 809, 278, 609, 80],
  [640, 80, 840, 278, 860, 278, 660, 80],
]
async function finish(args: SolidInput, result: SolidBody) {
  const { ctx, lib, f, p } = args,
    face = p.dram?.face
  const q = face && f.evidence[face.evidence],
    src = q && ctx.origin.get(q.source)
  need(
    p.artwork &&
      face &&
      src?.hash === face.hash &&
      q?.box &&
      q.box.join() === face.box.join() &&
      q.box.join() === '819,206,469,189' &&
      src.width === 1920 &&
      src.height === 640,
    '需登记本批次带壳图的未遮挡标志',
  )
  const [left, top, w, h] = q.box
  const image = await sharp(lib.get(src.hash))
    .extract({ left, top, width: w, height: h })
    .removeAlpha()
    .toColourspace('srgb')
    .raw()
    .toBuffer()
  // Separate only the two inks. The brushed metal receives the studio's
  // environment. No lighting, shadows, logos from the publisher or photo
  // background are transferred to that face.
  const scale = 1.75,
    width = 2870,
    height = 812
  const logo = Buffer.alloc(w * h * 4)
  for (let j = 0; j < w * h; j++) {
    const [r, g, b] = triangle(image, j * 3),
      ink = Math.min(r, g, b)
    if (r - g > 17 && r - b > 16) {
      logo.set([148, 19, 14, Math.min(255, Math.max(0, (r - g - 16) * 4.2))], j * 4)
    } else if (ink > 157) logo.set([238, 238, 235, Math.min(255, (ink - 157) * 3.6)], j * 4)
  }
  const shape = stripes.map((a) => '<polygon points="' + a.join(' ') + '"/>').join('')
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="148 72 1640 464" preserveAspectRatio="none"><g fill="#eeede9">' +
    shape +
    '</g></svg>'
  const ink = await sharp(logo, { raw: { width: w, height: h, channels: 4 } })
    .resize(Math.round(w * scale), Math.round(h * scale))
    .png()
    .toBuffer()
  const art = await sharp(Buffer.from(svg))
    .composite([{ input: ink, left: Math.round((left - 148) * scale), top: Math.round((top - 72) * scale) }])
    .ensureAlpha()
    .raw()
    .toBuffer()
  const rgb = Buffer.alloc(width * height * 3),
    orm = Buffer.alloc(rgb.length),
    normals = Buffer.alloc(rgb.length)
  // Horizontal rolling marks: low-amplitude height variation with a long
  // correlation length in X. It modulates roughness independently of ink.
  let state = 3023236
  const noise = () => {
    state = (1664525 * state + 1013904223) >>> 0
    return state / 4294967296 - 0.5
  }
  for (let y = 0; y < height; y++) {
    const row = noise()
    let drift = noise(),
      t = noise()
    for (let x = 0; x < width; x++) {
      if (!(x % 37)) t = noise()
      drift += (t - drift) * 0.075
      const j = x + y * width,
        k = j * 3,
        a = sample(art, j * 4 + 3) / 255
      const grain = Math.round((row * 0.38 + drift + noise() * 0.092) * 16)
      for (let c = 0; c < 3; c++)
        rgb[k + c] = Math.round(((c === 2 ? 108 : 100) + grain) * (1 - a) + sample(art, 4 * j + c) * a)
      orm[k] = 255
      orm[k + 1] = Math.round((92 + grain * 1.92) * (1 - a) + 102 * a)
      orm[k + 2] = Math.round(208 * (1 - a) + 20 * a)
      normals[k] = 128
      normals[k + 1] = Math.round(128 + grain * (1 - a))
      normals[k + 2] = 255 - Math.round((grain * grain) / 256)
    }
  }
  const { doc, scene } = await readGLB(result.bytes)
  const layer = bodyMesh(scene)
    .listPrimitives()
    .find((a) => a.getMaterial()?.getName() === 'brushed graphite')
  need(layer, 'Missing brushed surface')
  const pos = positionData(layer)
  const uv = new Float32Array((pos.length / 3) * 2)
  for (let i = 0; i < pos.length / 3; i++) {
    uv[i * 2] = 0.5 + (sample(pos, i * 3) * 1000) / (R - L)
    uv[i * 2 + 1] = 0.5 - (sample(pos, i * 3 + 1) * 1000) / H
  }
  layer.setAttribute(
    'TEXCOORD_0',
    doc.createAccessor().setBuffer(stockBuffer(doc)).setType('VEC2').setArray(uv),
  )
  const texture = async (data: Buffer, name: string, palette?: boolean) =>
    doc
      .createTexture(name)
      .setMimeType('image/png')
      .setImage(
        await sharp(data, { raw: { width, height, channels: 3 } })
          .png(palette ? { palette: true, colours: 160 } : {})
          .toBuffer(),
      )
  const metal = material(layer).setBaseColorFactor([1, 1, 1, 1]).setRoughnessFactor(1).setMetallicFactor(1)
  metal.setBaseColorTexture(await texture(rgb, 'two-colour screen', true))
  metal.setMetallicRoughnessTexture(await texture(orm, 'brush roughness'))
  metal.setNormalTexture(await texture(normals, 'horizontal brushing')).setNormalScale(0.51)
  return { ...result, bytes: Buffer.from(await io().writeBinary(doc)) }
}
export async function krrbSolid(args: SolidInput) {
  const { f, p, ctx } = args
  need(
    f.scope === 'product' &&
      ctx.plan.sku === 'K5.01.FL05ED9401' &&
      ctx.plan.size.join() === '133.35,42' &&
      ctx.plan.assemblyDatum === 'envelope',
    '此热件和导光件只适用于 KRRB 实拍样本',
  )
  need(
    !p.print &&
      !p.mask &&
      !p.band &&
      !p.dot &&
      !p.substrate &&
      !p.dram?.lands &&
      !p.dram?.corner &&
      !p.dram?.face?.quad &&
      p.dram?.tilt == null,
    '导光件和散热片不使用板框、阻焊或贴片参数',
  )
  if (p.design === 'd5-krrb-shell' || p.design === 'd5-krrb-back') {
    need(f.material === 'aluminium' && f.kind === 'spreader' && f.group === 'chassis', '实拍外壳为铝片')
    return finish(args, await shell(p.design === 'd5-krrb-back'))
  }
  need(!p.artwork && !p.dram, '透光件和热垫没有产品印刷')
  if (p.design === 'd5-krrb-guide') {
    need(f.material === 'plastic' && f.kind === 'guard', '导光件为注塑件')
    return windowRail()
  }
  need(f.kind === 'spreader' && f.material === 'rubber', '仅支持实拍可见的热垫轮廓')
  return interfacePad(p.design === 'd5-krrb-vrm-tim')
}
function path(x: number, y: number) {
  const s = new Shape()
  s.moveTo(x, -y)
  return {
    s,
    l: (a: number, b: number) => s.lineTo(a, -b),
    b: (a: number, b: number, c: number, d: number, e: number, f: number) =>
      s.bezierCurveTo(a, -b, c, -d, e, -f),
  }
}
function outline(r: number) {
  const q = path(L + r, 0.44)
  q.b(L + r, r + 0.1, L + r + 0.08, r, L + 0.46, r)
  q.l(45.3, r)
  q.l(48.49, 3.32 + r)
  q.b(48.64, 3.49 + r, 48.83, 3.61 + r, 49.11, 3.63 + r)
  q.l(98.84, 6.9 + r)
  q.b(99.21, 6.93 + r, 99.43, 6.84 + r, 99.68, 6.66 + r)
  q.l(109.43, r)
  q.l(R - 0.46, r)
  q.b(R - r - 0.08, r, R - r, r + 0.1, R - r, 0.44)
  q.l(R - r, H - 0.48)
  q.b(R - r, H - r - 0.1, R - r - 0.1, H - r, R - 0.46, H - r)
  q.l(L + 0.46, H - r)
  q.b(L + r + 0.1, H - r, L + r, H - r - 0.1, L + r, H - 0.48)
  return q.s
}
function slot(a: number, b: number, x: number, y: number, r: number) {
  const ang = Math.atan2(b - y, x - a),
    h = new Path()
  h.absarc(a, -b, r, ang + Math.PI / 2, ang + Math.PI * 1.5, false)
  h.absarc(x, -y, r, ang - Math.PI / 2, ang + Math.PI / 2, false)
  h.closePath()
  return h
}
export function shell(back = false) {
  const { add, write } = solids()
  const deck = outline(0.061)
  const cuts: [number, number, number, number][] = [
    [28.26, 2.99, 58.96, 33.38],
    [94.2, 21.11, 122.06, 2.96],
    [102.81, 27.15, 127.8, 10.78],
    [112.86, 32.38, 127.8, 22.54],
  ]
  for (const [x, y, u, v] of cuts) deck.holes.push(slot(x, y, u, v, 0.372))
  // Each slot is physically cut to a depth of 0.34 mm. The material below
  // the four lips is darker and never carries screen printing.
  const face = plate(deck, 0.628, 0.372, 0.061)
  const pick = ([j, k, l]: Vector, v: ArrayLike<number>, n: ArrayLike<number>) =>
    sample(n, j * 3 + 2) + sample(n, k * 3 + 2) + sample(n, l * 3 + 2) > 2.921
  const top = face.clone()
  add('diamond cut', face, edge, (...a) => !pick(...a))
  add('brushed graphite', top, graphite, pick)
  add('groove bed', plate(outline(0.058), -0.715, 1.375, 0.058), [[0.082, 0.086, 0.092], 0.715, 0.431])
  const rear = outline(0.053)
  // DSCF3231: each interrupted rib stops at the oblique window.
  if (!back)
    for (const [y, x, t] of [
      [1.94, 3.58, 46.3],
      [1.94, 107.34, 129.72],
      [5.03, 3.58, 64.36],
      [5.03, 103.35, 129.72],
      [6.74, 3.58, 88.25],
      [6.74, 101.52, 129.72],
      [11.29, 3.58, 129.72],
    ] as const) {
      rear.holes.push(slot(x, y, t, y, 0.151))
    }
  add(back ? 'unobserved underside' : 'inner machining', plate(rear, -1, 0.32, 0.053), graphite)
  return write()
}
export async function windowRail() {
  const { add, rect, write } = solids()
  // The base is above the raw board. Side cheeks and small locating feet
  // remain on either side of it rather than cutting into the substrate.
  rect('opal diffuser', M, 5.34, 0, 127.12, 10.68, 4.37, 0.284, opal)
  for (const s of [-1, 1]) {
    for (const x of [4.84, 128.51])
      rect('opal diffuser', x, 10.826, s * 1.697, 3.27, 1.127, 0.861, 0.106, opal)
    // The trapezoid on the clear part fits the cut-out in its own face.
    const h = (x: number, y: number): [number, number] => [s > 0 ? x : 2 * M - x, y]
    const q = path(...h(46.25, 0.228))
    q.l(...h(49.66, 3.2))
    q.l(...h(98.72, 6.427))
    q.l(...h(108.23, 0.228))
    add('opal diffuser', plate(q.s, s > 0 ? 2.126 : -4.15, 2.024, 0.114), opal)
  }
  return write()
}
export function interfacePad(vrm: boolean) {
  const { add, write, rect } = solids()
  if (vrm) {
    // The detached grey pad is tilted with respect to the plate. Preserve
    // that outline. Do not infer internal recess depths from contact stains.
    const q = path(56.99, 14.87)
    q.l(63.98, 13.53)
    q.l(70.32, 13.59)
    q.l(75.27, 13.07)
    q.l(76.48, 28.47)
    q.l(58.29, 29.9)
    const rubber: SurfaceStyle = [[0.624, 0.66, 0.688], 0.016, 0.705]
    add('thermal interface', plate(q.s, 0.5, 0.495, 0.064), rubber)
    // A compliant contact envelope at each of the four visible footprints
    // stamped into the sheet in DSCF3231. Seat against the measured outer
    // package rather than leaving an air gap above the PMIC. The height
    // difference only compensates the solid models' exposed dimensions.
    for (const [x, y, w, h, z] of [
      [69.294, 19.391, 3.06, 4.04, 0],
      [64.302, 17.326, 3.25, 2.76, 0.37],
      [64.281, 21.404, 3.25, 2.76, 0.37],
      [73.946, 17.985, 2.63, 2.11, 0.29],
    ] as const) {
      rect('thermal interface', x, y, (z + 0.508) / 2, w, h, 0.508 - z, 0.105, rubber)
    }
  } else {
    const q = path(5.78, 19.61)
    q.l(46.33, 19.43)
    q.b(46.83, 19.42, 46.95, 19.72, 46.95, 20.15)
    q.l(46.95, 25.47)
    q.b(46.95, 28.38, 49.34, 30.68, 52.44, 30.68)
    q.l(79.0, 30.68)
    q.b(81.63, 30.68, 83.96, 28.32, 83.96, 25.47)
    q.l(83.96, 20.11)
    q.b(83.96, 19.7, 84.18, 19.48, 84.61, 19.47)
    q.l(124.49, 18.83)
    q.b(125.04, 18.83, 125.23, 19.04, 125.23, 19.63)
    q.l(125.23, 33.15)
    q.b(125.23, 33.8, 125.02, 33.9, 124.42, 33.9)
    q.l(5.78, 34.38)
    add('thermal interface', plate(q.s, 0, 0.775, 0.066), [[0.82, 0.813, 0.745], 0.005, 0.7])
  }
  return write()
}
