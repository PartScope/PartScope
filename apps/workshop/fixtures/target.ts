import type { BomPart, XY } from '../engine/project-types.ts'
import { at } from '../pcb/coordinates.ts'
// An original, deterministic metrology specimen. It is deliberately not a commercial PCB.
export const W = 88,
  H = 54,
  D = 10.4
export const REV = 'A2'
export const holes: [number, number][] = [
  [5, 5],
  [83, 5],
  [83, 49],
  [5, 49],
]
export const control: XY[] = [...holes, [44, 27], [12, 27]]
export const surfaces = { front: -2.3, back: -3.9 }
export const palette = {
  mask: 0x104854,
  gold: 0xe6b55c,
  tin: 0xc8d0d1,
  ceramic: 0xad8050,
  resin: 0x262830,
  aluminium: 0xcd7945,
  plastic: 0x202730,
  copper: 0xa0603e,
  label: 0xf1f1df,
  ink: 0x146473,
  layer: 0x554b37,
}
type FixturePart = Omit<BomPart, 'ref' | 'material' | 'role' | 'proof' | 'marking' | 'physical'> & {
  ref?: string
  material: keyof typeof palette
}
type Pad = [number, number, number, number, number, string]
interface Footprint {
  id: string
  kind: string
  x: number
  y: number
  layer: string
  group: Pad[]
}
export const list: FixturePart[] = []
function part(
  id: string,
  name: string,
  kind: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  material: keyof typeof palette,
  description: string,
  extra: Partial<FixturePart> = {},
) {
  const p = {
    id,
    name,
    kind,
    x,
    y,
    z,
    w,
    h,
    d,
    angle: 0,
    material,
    description,
    side: 'front',
    parent: 'PCB',
    level: 'verified',
    hotspot: true,
    explode: [0, 0, 0],
    detail: 'PS-04 自定义校验图 · ' + id,
    ...extra,
  }
  list.push(p)
  return p
}
part('PCB', '四孔基板', 'base', 44, 27, -3.1, 88, 54, 1.6, 'mask', '检查四个通孔、金属环、板厚与正反面。', {
  parent: '',
  side: 'both',
})
part(
  'U1',
  '正面校验芯片',
  'ic',
  44,
  27,
  -1.55,
  16,
  16,
  1.5,
  'resin',
  '用于检查引脚位置、中心坐标和遮挡移除。',
  { ref: 'U1', explode: [0, 0, 9] },
)
part(
  'HS1',
  '梳齿散热片',
  'spreader',
  44,
  27,
  2.2,
  21,
  21,
  6,
  'aluminium',
  '移开散热片，核对 U1 的焊脚和装配面。',
  { parent: 'U1', explode: [0, 0, 17] },
)
part('U2', '背面校验芯片', 'ic', 44, 27, -4.55, 9, 7, 1.3, 'resin', '核对背面镜像、器件中心与最低点。', {
  side: 'back',
  ref: 'U2',
  explode: [0, 0, -9],
})
part('J1', '排针座', 'socket', 76, 27, 0.8, 10, 23, 6.2, 'plastic', '核对两排触针间距与插接方向。', {
  ref: 'J1',
  explode: [8, 0, 6],
})
part(
  'J2',
  '测试端子',
  'socket',
  12,
  27,
  -0.55,
  7,
  20,
  3.5,
  'plastic',
  '测量左侧端子的中心点，保留一处独立基准。',
  { ref: 'J2', explode: [-8, 0, 6] },
)
for (const [i, x] of [25, 63].entries())
  for (let j = 0; j < 6; j++) {
    const id = 'C' + (6 * i + j + 1)
    part(
      id,
      '校验电容 ' + id,
      'passive',
      x,
      17 + 4 * j,
      -1.76,
      2.6,
      1.4,
      1.08,
      'ceramic',
      '端部金属化焊端与陶瓷本体。',
      { ref: id, hotspot: false, explode: [0, 0, 3] },
    )
  }
const footprints: Footprint[] = []
export const routes: { net: string; a: XY; b: XY; layer: string; width: number }[] = [],
  vias: { x: number; y: number; net: string }[] = []
const nets = ['GND', 'VREF', 'DATA_0', 'DATA_1', 'DATA_2', 'DATA_3', 'CLK_P', 'CLK_N']
const netId = (name: string) => nets.indexOf(name) + 1
const segment = (net: string, a: XY, b: XY, layer = 'F.Cu', width = 0.22) =>
  routes.push({ net, a, b, layer, width })
function pads(id: string, group: Pad[], kind: string) {
  const p = list.find((p) => p.id === id)
  if (!p) throw Error('Unknown fixture part ' + id)
  const { x, y, side } = p
  footprints.push({ id, kind, x, y, layer: side === 'back' ? 'B.Cu' : 'F.Cu', group })
}
const u1: Pad[] = [],
  u2: Pad[] = [],
  j1: Pad[] = [],
  j2: Pad[] = []
for (let i = 0; i < 16; i++) {
  const offset = (i - 7.5) * 0.86
  for (let k = 0; k < 4; k++) {
    const t = (i + 2 * k) % 8
    const [x, y] = at<XY>(
      [
        [-7.55, offset],
        [offset, -7.55],
        [7.55, offset],
        [offset, 7.55],
      ],
      k,
    )
    u1.push([i + 1 + k * 16, x, y, k % 2 ? 0.46 : 1.12, k % 2 ? 1.12 : 0.46, at(nets, t)])
  }
}
for (let i = 0; i < 8; i++) {
  const y = (i - 3.5) * 2.1
  const net = at(nets, i),
    q = at(nets, (i + 4) % 8)
  j2.push([i + 1, 0, y, 1.38, 1.38, net])
  j1.push([i + 1, -2, y, 1.2, 1.2, q], [i + 9, 2, y, 1.2, 1.2, 'GND'])
  const yi = 27 + (i + 0.5) * 0.86,
    yy = 27 + y,
    yl = 27 + (i - 7.5) * 0.86
  // Two trace groups fan out without inventing a line for every network.
  const route = (a: XY[], net: string) => a.slice(1).forEach((p, k) => segment(net, at(a, k), p))
  route(
    [
      [12, yy],
      [17, yy],
      [17 + Math.abs(yl - yy), yl],
      [36.45, yl],
    ],
    net,
  )
  route(
    [
      [51.55, yi],
      [55, yi],
      [55 + Math.abs(yy - yi), yy],
      [74, yy],
    ],
    q,
  )
  u2.push([i + 1, -4, (i - 3.5) * 0.75, 1, 0.43, net], [i + 9, 4, (i - 3.5) * 0.75, 1, 0.43, q])
}
for (let i = 0; i < 4; i++) {
  // Upper edge U1.25–28 carries DATA_0–3. Get its XY directly from
  // the same footprint used for the model and the KiCad document.
  const pad = u1.find(([num]) => num === 25 + i)
  if (!pad) throw Error('Missing calibration pad ' + (25 + i))
  const y = 15 - i * 1.7,
    net = pad[5],
    x = 44 + pad[1]
  segment(net, [x, 19.45], [x, y])
  vias.push({ x, y, net })
  const end: [number, number] = [40, 27 + (i + 2 - 3.5) * 0.75],
    corner: XY = [x, end[1]]
  segment(net, [x, y], corner, 'B.Cu')
  segment(net, corner, end, 'B.Cu')
}
pads('U1', u1, 'Q64')
pads('U2', u2, 'S16')
pads('J1', j1, 'P16')
pads('J2', j2, 'P8')
for (const p of list.filter((p) => p.kind === 'passive'))
  pads(
    p.id,
    [
      [1, -1, 0, 0.78, 1.34, 'VREF'],
      [2, 1, 0, 0.78, 1.34, 'GND'],
    ],
    'C26',
  )
export const spec =
  'PS-04 / ' +
  REV +
  '\n外形尺寸 = 88 × 54 × 10.4 mm\n接口 = J1 + J2\n' +
  '参考系由正面左上角定义。对照用人工校验夹具。不是工作电路，不能制板。\n' +
  list.map((p) => [p.id, p.name, p.x, p.y, p.z, p.w, p.h, p.d, p.side].join(' ')).join('\n')
export function pcbText() {
  const net = (n: string) => '(net ' + netId(n) + ' "' + n + '")'
  const pt = (p: XY) => p.join(' ')
  const fp = footprints
    .map(
      (p) =>
        '(footprint "' +
        p.kind +
        '" (layer "' +
        p.layer +
        '") (at ' +
        p.x +
        ' ' +
        p.y +
        ') (property "Reference" "' +
        p.id +
        '") (property "Value" "' +
        p.kind +
        '")\n ' +
        p.group
          .map(
            ([id, x, y, w, h, n]) =>
              '(pad "' +
              id +
              '" smd rect (at ' +
              x +
              ' ' +
              y +
              ') (size ' +
              w +
              ' ' +
              h +
              ') (layers "' +
              p.layer +
              '") ' +
              net(n) +
              ')',
          )
          .join('\n ') +
        '\n)',
    )
    .join('\n')
  return (
    '(kicad_pcb (version 20240108) (generator "PartScope_Calibration")\n' +
    nets.map(net).join('\n') +
    '\n' +
    '(gr_rect (start 0 0) (end 88 54) (layer "Edge.Cuts"))\n' +
    holes
      .map(
        ([x, y]: [number, number]) =>
          '(gr_circle (center ' + x + ' ' + y + ') (end ' + (x + 1.55) + ' ' + y + ') (layer "Edge.Cuts"))',
      )
      .join('\n') +
    '\n' +
    fp +
    '\n' +
    routes
      .map(
        (r) =>
          '(segment (start ' +
          pt(r.a) +
          ') (end ' +
          pt(r.b) +
          ') (width ' +
          r.width +
          ') (layer "' +
          r.layer +
          '") (net ' +
          netId(r.net) +
          '))',
      )
      .join('\n') +
    '\n' +
    vias
      .map(
        (v) =>
          '(via (at ' +
          v.x +
          ' ' +
          v.y +
          ') (size 0.82) (drill 0.4) (layers "F.Cu" "B.Cu") (net ' +
          netId(v.net) +
          '))',
      )
      .join('\n') +
    '\n)'
  )
}
export const pins = footprints
export function padsFor(id: string) {
  const footprint = pins.find((p) => p.id === id)
  if (!footprint) throw Error('Missing fixture footprint ' + id)
  return footprint.group
}
