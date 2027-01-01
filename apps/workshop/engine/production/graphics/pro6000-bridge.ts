import { sample } from '../mesh.ts'
import type { XY, Vector } from '../../project-types.ts'
import type { GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// Workstation sample, not an inferred manufacturer part number. The
// four rows of solder land centres are observed independently on each
// board. The two rails face into the sockets on the edge PCB. No hidden
// pin mapping, contacts underneath the carrier or signal nets are drawn.
import { ExtrudeGeometry, Shape } from 'three'
import { weld } from '@gltf-transform/functions'
import { solids } from '../solids.ts'
import { io, readGLB } from '../../stock/shape.ts'
const resin: SurfaceStyle = [[0.015, 0.019, 0.027], 0.041, 0.489],
  lid: SurfaceStyle = [[0.029, 0.034, 0.043], 0.043, 0.463]
const gold: SurfaceStyle = [[0.808, 0.545, 0.201], 0.937, 0.246],
  alloy: SurfaceStyle = [[0.53, 0.561, 0.591], 0.915, 0.338]
const survey = 'c38bf957553bce25973043ee0dd3fcb8115587944202332f477706711694f749'
const blank =
  'https://www.techpowerup.com/336219/nvidia-rtx-pro-6000-blackwell-workstation-edition-pcb-layout-leaked-by-insider'
const gn =
  'https://gamersnexus.net/gpus/nvidia-rtx-pro-6000-blackwell-benchmarks-tear-down-thermals-gaming-llm-acoustic-tests'
const rows = [-1.74, -0.785, 0.785, 1.74],
  centres = [-1.2625, 1.2625]
const peg = 0.58,
  pitch = 0.635
interface Bridge {
  id: string
  main: boolean
  sign: number
  title: string
  footprint: string
  width: number
  height: number
  depth: number
  pilots: XY[]
}
const parts: Bridge[] = [
  {
    id: 'j3-main-4x30',
    main: true,
    sign: -1,
    title: 'J3 · 主板背面双片板间座',
    footprint: 'MEZZ-4X30-0635-2B-MAIN-REAR',
    width: 23.83,
    height: 4.91,
    depth: 2.79,
    pilots: [
      [-10.62, -1.34],
      [10.59, -0.04],
    ],
  },
  {
    id: 'j3-pcie-4x30',
    main: false,
    sign: 1,
    title: 'J3 · PCIe 子板双槽板间座',
    footprint: 'MEZZ-4X30-0635-2S-PCIE-FRONT',
    width: 23.99,
    height: 4.96,
    depth: 2.31,
    pilots: [
      [-10.75, 0.2],
      [10.45, 0.89],
    ],
  },
]
const profile = (list: XY[]) => {
  const s = new Shape()
  list.forEach(([x, y]: [number, number], i) => s[i ? 'lineTo' : 'moveTo'](x, y))
  s.closePath()
  return s
}
const sweep = (s: Shape, d: number, r: number) =>
  new ExtrudeGeometry(s, {
    depth: d - 2 * r,
    steps: 1,
    curveSegments: 3,
    bevelEnabled: true,
    bevelThickness: r,
    bevelSize: r,
    bevelOffset: -r,
    bevelSegments: 2,
  })
async function body({ width, height, depth, main, sign, pilots }: Bridge) {
  const f = solids()
  // Positive t is always the distance away from the mounting surface.
  const block = (
    name: string,
    x: number,
    y: number,
    w: number,
    h: number,
    a: number,
    b: number,
    r = 0.04,
    style = resin,
  ) => f.rect(name, x, y, sign * 0.5 * (a + b), w, h, b - a, r, style)
  const stamp = (name: string, x: number, w: number, pts: XY[], r: number, style: SurfaceStyle) => {
    const s = profile(pts.map(([y, t]): [number, number] => [-sign * t, -y]))
    const geom = sweep(s, w, r)
      .rotateY(Math.PI / 2)
      .translate(x - w / 2 + r, 0, 0)
    f.add(name, geom, style)
  }
  // The chamfered end lands and two asymmetrical alignment pegs are
  // visible in the original photo. Do not make them interchangeable.
  const frame = (t0: number, t1: number, w: number, h: number, r: number) => {
    const a = w / 2,
      b = h / 2
    const s = profile([
      [-a, b - 0.15],
      [-a + 0.15, b],
      [a - 0.15, b],
      [a, b - 0.15],
      [a, -b + 0.81],
      [a - 0.81, -b],
      [-a + 0.81, -b],
      [-a, -b + 0.81],
    ])
    const geom = sweep(s, t1 - t0, r)
    f.add('LCP base', geom.translate(0, 0, Math.min(sign * t0, sign * t1) + r), resin)
  }
  frame(0.123, main ? 1.378 : 0.725, width, height, 0.047)
  for (const [x, y] of pilots)
    f.circle('locator', x, y, sign * (0.139 - peg) * 0.5, 0.913, 0.139 + peg, resin)
  if (main) {
    frame(1.335, 1.462, width - 0.42, height - 0.294, 0.038)
    for (const a of centres) {
      block('LCP blades', 0, a, 19.89, 0.604, 1.432, depth, 0.115, lid)
    }
    for (const d of [-1, 1]) {
      block('LCP end stops', d * 10.66, 0, 1.48, 3.49, 1.434, 1.553, 0.049)
      block('LCP end stops', d * 11.373, -0.19, 0.32, 3.72, 1.437, 1.552, 0.047, lid)
    }
  } else {
    frame(0.686, 1.028, width - 0.352, height - 0.292, 0.04)
    block('LCP separator', 0, 0, 21.33, 1.013, 0.991, 2.266, 0.066, lid)
    for (const d of [-1, 1]) {
      block('LCP socket wall', 0, 2.171 * d, 20.28, 0.487, 0.998, depth, 0.059, lid)
      block('LCP socket end', d * 10.425, 0, 0.561, 4.062, 1.003, 2.256, 0.067)
      block('LCP socket end', d * 11.021, -0.132, 0.683, 3.47, 1.009, 1.966, 0.046, lid)
      block('LCP retention', d * 11.42, -0.154, 0.292, 3.27, 1.005, 1.734, 0.046)
    }
  }
  for (let i = 0; i < 30; i++) {
    const x = (i - 14.5) * pitch
    for (const [j, y] of rows.entries()) {
      // Physical solder tail only. No through-body net from solder tail
      // to mating face is posited.
      stamp(
        'Sn termination',
        x,
        0.321,
        [
          [y - 0.209, 0],
          [y + 0.209, 0],
          [y + 0.209, 0.073],
          [y + 0.171, 0.128],
          [y + 0.123, 0.157],
          [y - 0.131, 0.157],
          [y - 0.209, 0.086],
        ],
        0.008,
        alloy,
      )
      const a = sample(centres, j >> 1),
        d = j % 2 ? 1 : -1
      const pts: XY[] = main
        ? [
            [0.296, 1.458],
            [0.347, 1.458],
            [0.403, 1.713],
            [0.403, 2.544],
            [0.382, 2.662],
            [0.314, 2.742],
            [0.248, 2.747],
            [0.236, 2.689],
            [0.286, 2.64],
            [0.305, 2.53],
            [0.305, 1.722],
          ]
        : [
            [0.619, 1.011],
            [0.685, 1.011],
            [0.686, 1.396],
            [0.601, 1.704],
            [0.495, 1.87],
            [0.514, 2.004],
            [0.638, 2.195],
            [0.611, 2.24],
            [0.53, 2.191],
            [0.417, 2.022],
            [0.411, 1.853],
            [0.53, 1.621],
            [0.59, 1.378],
          ]
      stamp(
        main ? 'hard gold blade' : 'hard gold spring',
        x,
        0.286,
        pts.map(([u, t]: [number, number]) => [a + u * d, t]),
        0.009,
        gold,
      )
    }
  }
  const out = await f.write(),
    { doc } = await readGLB(out.bytes)
  await doc.transform(weld())
  return { ...out, bytes: Buffer.from(await io().writeBinary(doc)) }
}
function gauge(spec: Bridge, io: GaugeReader, g: GaugeSpec, plan: GaugePlan) {
  const { sign, depth, main, pilots } = spec
  function error(v: unknown, note: string): asserts v {
    if (!v) throw Error('J3 · ' + spec.id + ' · ' + note)
  }
  const p = plan.parts.find((p) => p.id === g.owner)
  error(p?.side === 'front' && g.contacts === 120 && g.pitch === 0.635, '引脚组、节距或安装基准不符')
  const q = (Number(p.angle || 0) * Math.PI) / 180,
    c = Math.cos(q),
    s = Math.sin(q)
  const start = io.total(),
    z = (p.z ?? 0) - sign * 0.5 * (depth - peg)
  const local = (x: number, y: number, t: number): Vector => [
    p.x + c * x - s * y,
    p.y + s * x + c * y,
    z + sign * t,
  ]
  const view = (x: number, y: number, a: number, b: number) => io.segment(local(x, y, a), local(x, y, b))
  for (const [x, y] of pilots) {
    const hit = view(x, y, -0.84, 0)
    error(hit?.id === p.id && !hit.metal && Math.abs(hit.depth - 0.26) < 0.015, '定位销伸入段')
    for (const a of [-1, 1]) error(!view(x + a * 0.534, y, -0.71, -0.024), '定位销直径')
  }
  for (let j = 0; j < 4; j++)
    for (let i = 0; i < 30; i++) {
      const x = (i - 14.5) * 0.635,
        y = sample([-1.74, -0.785, 0.785, 1.74], j)
      let hit = view(x, y, -0.133, 0.092)
      error(
        hit?.id === p.id && hit.metal && !hit.gold && Math.abs(hit.depth - 0.133) < 0.009,
        '焊脚 ' + [i, j],
      )
      error(!view(x + 0.253, y, -0.133, 0.092), '焊脚间隙 ' + [i, j])
      const a = j < 2 ? -1.2625 : 1.2625,
        side = j % 2 ? 1 : -1
      const cast = (u: number, t: number, near: number, far: number) =>
        io.segment(local(u, a + side * near, t), local(u, a + side * far, t))
      const t = main ? 2.103 : 1.925,
        near = main ? 0.625 : 0.18,
        far = main ? 0.312 : 0.555
      hit = cast(x, t, near, far)
      error(
        hit?.id === p.id && hit.gold && Math.abs(hit.depth - (main ? 0.222 : 0.234)) < 0.012,
        '插合触面 ' + [i, j],
      )
      error(!cast(x + 0.243, t, near, far), '弹片间隙 ' + [i, j])
      if (!main) error(!view(x, a, 2.54, 1.103), '插合通道受阻 ' + i)
    }
  for (const s of [-1, 1]) {
    error(!view(11.655 * s, 2.224, -0.17, 1.3), '斜角方向')
    const hit = view(11.655 * s, -2.224, -0.17, 1.3)
    error(hit?.id === p.id && !hit.metal, '直角方向')
  }
  return {
    id: g.id,
    type: g.type,
    owner: p.id,
    contacts: 120,
    pitch: 0.635,
    rays: io.total() - start,
    keys: 2,
    checks: { bank: main ? 'blade' : 'socket', rows: 4, columns: 30, pilots: 2, survey },
  }
}
export const bridgeStandards = parts.map((q) => ({
  id: q.id,
  title: q.title,
  footprint: q.footprint,
  version: '1.0.0',
  group: 'connector',
  mount: 'smd',
  pins: 120,
  pitch,
  size: [q.width, q.height, Number((q.depth + peg).toFixed(3))],
  fit: {
    rows,
    columns: 30,
    survey,
    face: q.main ? 'back' : 'front',
    normal: q.sign,
    pilots: q.pilots,
    pilotClearance: 1.13,
    depth: q.depth,
    datum: q.sign * (q.depth - peg) * 0.5,
  },
  sources: [
    { title: 'TechPowerUp 转载同款空板 · 两组独立 4 × 30 焊区', url: blank },
    { title: 'GamersNexus 实卡拆解 · PCIe 子板与主板对接面', url: gn },
  ],
  note: '按工作站版实物双面焊区估测 0.635 mm 节距。两侧各 120 处焊位，插合触面、外壳高度和定位销仅供形体配准。不指定品牌、型号、弹片压缩量及隐藏的针脚映射。',
  make: () => body(q),
  gauge: (io: GaugeReader, g: GaugeSpec, plan: GaugePlan) => gauge(q, io, g, plan),
}))
