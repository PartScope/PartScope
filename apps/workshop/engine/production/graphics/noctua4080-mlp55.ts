import { checked } from '../mesh.ts'
import type { XY } from '../../project-types.ts'
import type { Solids } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// PowerPAK MLP55-31L. Datum is the top-readable part on an upright PCB.
// Working from DWG 6025 (bottom view) requires an X mirror before placement.
// Pin 33 in section 2 is the small GL land. DWG 66944 is a PCB land pattern:
// its stencil numbers are not a second electrical pin assignment.
import { Shape, Path, ExtrudeGeometry } from 'three'
import { weld } from '@gltf-transform/functions'
import { solids } from '../solids.ts'
import { readGLB, io } from '../../stock/shape.ts'
const source = 'https://www.vishay.com/docs/76585/sic639.pdf'
const tin: SurfaceStyle = [[0.654, 0.626, 0.571], 0.92, 0.273]
const mould: SurfaceStyle = [[0.026, 0.024, 0.027], 0.024, 0.654]
function loop(points: XY[]) {
  const shape = new Shape()
  const [x, y] = checked(points[0])
  shape.moveTo(x, -y)
  for (const [x, y] of points.slice(1)) shape.lineTo(x, -y)
  return (shape.closePath(), shape)
}
function sidePin(n: number, u: number, v: number, facing: string) {
  // A two-step sheared lead end. The lower electrode is 0.25 wide and the
  // portion flush with the side wall is 0.20 wide, per b and b1 in DWG 6025.
  const side = facing === 'W' || facing === 'E'
  const xy = (s: number, t: number): [number, number] => [
    u + (side ? (facing === 'W' ? t : -t) : s),
    v + (side ? s : facing === 'S' ? -t : t),
  ]
  return { n, x: u, y: v, facing, side, xy }
}
function terminals() {
  return [
    ...Array.from({ length: 8 }, (_, i) => sidePin(i + 1, 0, 0.75 + 0.5 * i, 'W')),
    ...[0.75, 1.25, 1.75, 2.75, 3.25, 3.75, 4.25].map((x, i) => sidePin(i + 9, x, 5, 'S')),
    ...Array.from({ length: 8 }, (_, i) => sidePin(i + 16, 5, 4.25 - 0.5 * i, 'E')),
    ...Array.from({ length: 8 }, (_, i) => sidePin(i + 24, 4.25 - 0.5 * i, 0, 'N')),
  ]
}
const lands = terminals().map(({ n, x, y, facing }) => [n, x, y, facing])
// Exposed pads in the manufacturer's top-transparent reference. The
// rounded corners have no nominal radius so the supplied profile uses a
// small radius within the printed contour. Metal is continuous on the combs.
function contour(f: Solids, tag: string, points: XY[]) {
  const path = loop(points)
  const g = new ExtrudeGeometry(path, {
    depth: 0.181,
    bevelEnabled: true,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    bevelSegments: 2,
    curveSegments: 8,
    steps: 1,
  })
  f.add(tag, g.translate(0, 0, 0.008), tin)
}
function roundedPad(f: Solids, x: number, y: number, w: number, h: number, r = 0.056) {
  const s = new Shape()
  s.moveTo(x + r, -y)
  s.lineTo(x + w - r, -y)
  s.quadraticCurveTo(x + w, -y, x + w, -y - r)
  s.lineTo(x + w, -y - h + r)
  s.quadraticCurveTo(x + w, -y - h, x + w - r, -y - h)
  s.lineTo(x + r, -y - h)
  s.quadraticCurveTo(x, -y - h, x, -y - h + r)
  s.lineTo(x, -y - r)
  s.quadraticCurveTo(x, -y, x + r, -y)
  s.closePath()
  f.solid('tin thermal pad', s, 0.197, 0.0985, tin)
}
export async function mlp55() {
  const f = solids()
  const body = loop([
    [0.032, 0],
    [4.968, 0],
    [5, 0.032],
    [5, 4.968],
    [4.968, 5],
    [0.032, 5],
    [0, 4.968],
    [0, 0.032],
  ])
  const index = new Path()
  index.absarc(0.531, -0.482, 0.165, 0, Math.PI * 2, true)
  body.holes.push(index)
  const g = new ExtrudeGeometry(body, {
    depth: 0.527,
    bevelEnabled: true,
    bevelThickness: 0.012,
    bevelSize: 0.012,
    bevelSegments: 3,
    curveSegments: 15,
    steps: 1,
  })
  // Preserve the 5 mm nominal envelope while micro-bevelling the mould only.
  const a = g.getAttribute('position')
  for (let i = 0; i < a.count; i++)
    a.setXY(i, ((a.getX(i) + 0.012) * 5) / 5.024, ((a.getY(i) - 0.012) * 5) / 5.024)
  f.add('mould compound', g.translate(0, 0, 0.211), mould)
  f.rect('mould compound', 2.5, 2.5, 0.116, 4.969, 4.969, 0.174, 0.009, mould)
  f.circle('mould compound', 0.541, 0.492, 0.465, 0.326, 0.526, [[0.058, 0.051, 0.048], 0.039, 0.547])
  for (const p of terminals()) {
    const { n, xy } = p
    const shared = n >= 9 && n <= 26
    const d = shared ? (n >= 16 && n <= 23 ? 0.143 : n >= 24 ? 0.195 : 0.398) : 0.4
    const points: [number, number][] = [
      [-0.096, 0],
      [0.096, 0],
      [0.096, 0.055],
      [0.121, 0.093],
      [0.121, d - 0.067],
      [0.106, d - 0.03],
      [0.067, d],
      [0, d + 0.004],
      [-0.067, d],
      [-0.106, d - 0.03],
      [-0.121, d - 0.067],
      [-0.121, 0.093],
      [-0.096, 0.055],
    ]
    f.solid('tin terminal', loop(points.map(([s, t]: [number, number]) => xy(s, t))), 0.2, 0.1, tin)
  }
  // 32, 33, 34 and 35 are exposed contacts in addition to 31 edge pins.
  roundedPad(f, 0.8, 0.8, 1.03, 1.32, 0.062)
  roundedPad(f, 2.45, 0.8, 0.3, 0.45, 0.014)
  roundedPad(f, 0.8, 2.62, 1.03, 1.98, 0.063)
  contour(f, 'tin thermal pad', [
    [2.288, 1.74],
    [2.368, 1.658],
    [3.027, 1.658],
    [3.108, 1.58],
    [3.108, 0.89],
    [3.188, 0.808],
    [4.114, 0.808],
    [4.192, 0.89],
    [4.192, 4.511],
    [4.11, 4.592],
    [2.37, 4.592],
    [2.288, 4.51],
  ])
  // Comb shoulders are raised above the exposed surface. The fine
  // individual fingers remain distinguishable at the cut edge.
  roundedPad(f, 4.6, 0.626, 0.252, 3.748, 0.055)
  roundedPad(f, 3.15, 0.2, 1.225, 0.2, 0.042)
  for (const p of terminals().filter((p) => p.n >= 9 && p.n <= 15)) {
    const x = p.x,
      u = Math.max(p.n < 12 ? 0.855 : 2.345, Math.min(p.n < 12 ? 1.775 : 4.145, x))
    const w = Math.abs(x - u) + 0.212
    f.rect('tin common output', (x + u) / 2, 4.6, 0.101, w, 0.238, 0.19, 0.022, tin)
  }
  // A narrow heel links each edge land to the rail without adding pins.
  for (const p of terminals().filter((p) => p.n >= 16 && p.n <= 26)) {
    const [x, y] = p.xy(0, p.n < 24 ? 0.153 : 0.199)
    f.rect('tin common output', x, y, 0.101, p.side ? 0.157 : 0.186, p.side ? 0.186 : 0.157, 0.19, 0.018, tin)
  }
  const result = await f.write(),
    { doc } = await readGLB(result.bytes)
  await doc.transform(weld())
  return { ...result, bytes: Buffer.from(await io().writeBinary(doc)) }
}
export const mlp55Standard = {
  id: 'vishay-mlp55-31l',
  group: 'semiconductor',
  mount: 'smd',
  title: 'Vishay PowerPAK MLP55-31L · 5 × 5 × 0.75 mm',
  footprint: 'Vishay_PowerPAK_MLP55_31L',
  mpn: ['SiC639', 'SiC639A'],
  size: [5, 5, 0.75],
  pins: 31,
  pitch: 0.5,
  sources: [
    { title: 'SiC639 · 顶视、底视与引脚定义', url: source, page: 2 },
    { title: 'PowerPAK MLP55-31L · DWG 6025', url: source, page: 15 },
    { title: 'PowerPAK MLP55-31L · K1–K13', url: source, page: 16 },
    { title: 'MLP55-31L · 推荐焊盘', url: source, page: 17 },
  ],
  fit: {
    lands,
    exposed: 4,
    pin1: [0.54, 0.49],
    body: [5, 5, 0.75],
    termination: [0.25, 0.2, 0.4],
    omitted: [2.25, 5],
    seating: 0,
  },
  note: '外周引脚 1–31，底面另有 32–35 四块裸露接点。9–15 之间含一个空位，底面轮廓按顶视翻转，焊端切口和小圆角为外观近似。省略不可见的内部键合。',
  make: mlp55,
}
