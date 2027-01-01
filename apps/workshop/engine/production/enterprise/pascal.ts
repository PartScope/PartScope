import { checked } from '../mesh.ts'
import type { Evidence, FactoryFamily, Pattern, SolidBody, SolidInput } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
import type { Library } from '../../library.ts'
// A clipped nickel package is different from a bare square overmould.
// Empty areas below the laminate are intentional. No hidden BGA array is
// populated from an unrelated Samsung packaging drawing.
import { Shape } from 'three'
import sharp from 'sharp'
import { readGLB, io } from '../../stock/shape.ts'
import { need } from '../../util.ts'
import { solids, packageBody } from '../solids.ts'
import { extrusion } from './chassis.ts'

async function print(
  lib: Library,
  ctx: Evidence,
  f: FactoryFamily,
  p: Pattern,
  surface: string,
  base: SolidBody,
) {
  const photo = f.evidence[0]
  need(
    p.artwork && photo?.box && ctx.origin.get(photo.source)?.format === 'image',
    '有刷刻的封装需要指向实物局部',
  )
  const { imprint } = await import('../patterns.ts')
  const bytes = await imprint(lib, ctx.origin.get(photo.source), photo.box, '0', base, surface)
  return { ...base, bytes }
}
async function nickel({ ctx, f, p, lib }: SolidInput) {
  const [w, h, d] = f.size
  need(
    f.kind === 'ic' &&
      f.group === 'semiconductor' &&
      f.scope === 'common' &&
      f.mpn === 'S4LV008' &&
      Math.abs(w - h) < 0.05 &&
      w >= 13.4 &&
      w <= 14.5 &&
      d >= 1 &&
      d <= 1.32,
    'Pascal 封装实测范围或标签不符',
  )
  const s = solids()
  const plating: SurfaceStyle = [[0.544, 0.5, 0.453], 0.78, 0.39]
  const substrate: SurfaceStyle = [[0.011, 0.013, 0.016], 0.117, 0.53]
  s.rect('laminate', 0, 0, -d / 2 + 0.101, w, h, 0.202, 0.033, substrate)
  s.rect('mould compound', 0, 0, -d / 2 + 0.278, w - 0.67, h - 0.67, 0.152, 0.039)
  // From the top macro the plate is 95–97% of the dark carrier. Three
  // shallow clipped corners, with a larger diagonal adjacent to pin 1.
  const x = w * 0.478,
    y = h * 0.478,
    cut = w * 0.073,
    b = 0.061,
    r = 0.216
  const q = new Shape()
  q.moveTo(-x, cut - y)
  q.lineTo(-x, y - r)
  q.quadraticCurveTo(-x, y, r - x, y)
  q.lineTo(x - r, y)
  q.quadraticCurveTo(x, y, x, y - r)
  q.lineTo(x, r - y)
  q.quadraticCurveTo(x, -y, x - r, -y)
  q.lineTo(cut - x, -y)
  q.closePath()
  s.add('stamped lid', extrusion(q, d - 0.35, 0.175, b, 9), plating)
  return print(lib, ctx, f, p, 'stamped lid', await s.write())
}

async function negativeLabel({ ctx, f, p, lib }: SolidInput) {
  const [w, h, d] = f.size
  need(
    f.kind === 'label' && f.scope === 'product' && w < 79 && h < 21 && d <= 0.12 && d > 0.021,
    '仅支持单面 M.2 产品标贴',
  )
  const base = await packageBody(f.size, { style: 'foil' })
  const painted = await print(lib, ctx, f, p, 'coated foil', base)
  const { doc } = await readGLB(painted.bytes)
  const tex = doc.getRoot().listTextures()[0]
  need(tex && f.evidence[0]?.box && p.enterprise?.profile === 'masked-stock', 'Missing label data')
  const [x, y, W, H] = f.evidence[0].box
  need(W < 1800 && H < 500, '请选择标贴本身')
  // Keep only the approved bands of the paper stock. The data strips
  // (PSID, serial, EUI and machine-readable marks) never enter the GLB.
  const layers: { left: number; top: number; input: Buffer<ArrayBuffer> }[] = []
  let total = 0
  for (const n of p.enterprise.windows) {
    const e = f.evidence[n]
    need(e?.source === f.evidence[0].source && e?.box, '印刷窗口缺少实物框定')
    const [a, b, width, height] = e.box,
      left = a - x,
      top = b - y
    need(
      [left, top, width, height].every(Number.isInteger) &&
        left > 0 &&
        top > 0 &&
        left + width < W &&
        top + height < H,
      '窗口不能超出本件标签',
    )
    total += width * height
    layers.push({
      left,
      top,
      input: await sharp(checked(tex.getImage())).extract({ left, top, width, height }).png().toBuffer(),
    })
  }
  need(total > 500 && total < 0.62 * W * H, '产品标贴需要为设备唯一信息留出未采集区')
  const art = await sharp({ create: { width: W, height: H, channels: 3, background: '#202431' } })
    .composite(layers)
    .removeAlpha()
    .png()
    .toBuffer()
  tex.setImage(art).setMimeType('image/png')
  return { ...base, bytes: Buffer.from(await io().writeBinary(doc)) }
}

async function flank({ f, p, lib, ctx }: SolidInput) {
  const [w, h, d] = f.size
  need(
    f.kind === 'power' &&
      f.pins === 10 &&
      f.pitch === 0.5 &&
      f.scope === 'common' &&
      w === 3 &&
      h === 3 &&
      d < 1.1 &&
      d > 0.52,
    '仅限图示方形十处电极封装外观',
  )
  const s = solids()
  s.rect('mould compound', 0, 0, 0.021, w, h - 0.06, d - 0.042, 0.059)
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++) {
      s.rect('tin terminal', (i - 2) * 0.5, side * 1.38, -d / 2 + 0.076, 0.22, 0.24, 0.152, 0.009, [
        [0.641, 0.611, 0.572],
        0.84,
        0.337,
      ])
    }
  return print(lib, ctx, f, p, 'mould compound', await s.write())
}

async function miniature({ ctx, f, p, lib }: SolidInput) {
  const s = solids()
  need(f.mount === 'smd' && f.scope === 'common' && f.kind === 'other', '微型器件仅限贴片外形')
  if (p.enterprise?.profile === 'mini-three') {
    need(!p.artwork && f.pins === 3 && f.size.join(',') === '1.3,1.05,0.51', '仅支持图示三端封装')
    s.rect('mould compound', 0, 0, 0.028, 0.712, 1.05, 0.454, 0.037)
    for (const [side, y] of [
      [-1, -0.396],
      [-1, 0.396],
      [1, 0],
    ] as const) {
      s.rect('tin terminal', 0.405 * side, y, -0.116, 0.178, 0.178, 0.181, 0.019, [
        [0.636, 0.61, 0.589],
        0.82,
        0.345,
      ])
      s.rect('tin terminal', 0.531 * side, y, -0.209, 0.238, 0.18, 0.092, 0.023, [
        [0.636, 0.61, 0.589],
        0.82,
        0.345,
      ])
    }
    return s.write()
  }
  need(f.size.join(',') === '1.62,1.22,0.51', '金属小封装尺寸错误')
  s.rect('ceramic base', 0, 0, -0.083, 1.62, 1.22, 0.344, 0.045, [[0.085, 0.065, 0.055], 0.07, 0.576])
  s.rect('stamped lid', 0, 0, 0.17, 1.57, 1.169, 0.17, 0.075, [[0.61, 0.588, 0.555], 0.73, 0.352])
  return print(lib, ctx, f, p, 'stamped lid', await s.write())
}

export function m2Detail(input: SolidInput) {
  switch (input.p.enterprise?.profile) {
    case 'pascal-nickel':
      return nickel(input)
    case 'masked-stock':
      return negativeLabel(input)
    case 'ten-end-square':
      return flank(input)
    case 'cap-16':
    case 'mini-three':
      return miniature(input)
    default:
      need(false, '未知的 M.2 工艺')
  }
}
