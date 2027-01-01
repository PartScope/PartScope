import type { XY, Vector } from '../../project-types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
import type { GaugeReader, GaugeSpec, GaugePlan } from '../types.ts'
// Full-size 20-position DisplayPort, front visual envelope. The mounting
// pattern under the sealed end module is unknown. Use no unverified pins
// behind the contact carrier. Axes follow a bracket on the left of a GPU.
import { Shape, Path, ExtrudeGeometry } from 'three'
import { io, readGLB } from '../../stock/shape.ts'
import { weld } from '@gltf-transform/functions'
import { solids } from '../solids.ts'
export const dpFit = { mouth: [16.1, 4.76], tongue: [12, 0.78], cut: 2.1, spacing: 1, offset: 0.5 }
export const dpSize: [number, number, number] = [12.63, 16.9, 6.85]
function path(q: XY[], outer: true): Shape
function path(q: XY[], outer?: false): Path
function path(q: XY[], outer = false) {
  const s = outer ? new Shape() : new Path()
  for (const [i, [y, z]] of q.entries()) s[i ? 'lineTo' : 'moveTo'](z, -y)
  s.closePath()
  return s
}
export async function dpBody() {
  const f = solids()
  const tin: SurfaceStyle = [[0.304, 0.318, 0.344], 0.923, 0.335],
    black: SurfaceStyle = [[0.008, 0.01, 0.012], 0.044, 0.465],
    blue: SurfaceStyle = [[0.052, 0.061, 0.076], 0.04, 0.456]
  const sleeve = path(
    [
      [-8.45, -2.79],
      [8.45, -2.79],
      [8.45, 0.51],
      [6.2, 2.79],
      [-8.45, 2.79],
    ],
    true,
  )
  sleeve.holes.push(
    path([
      [-8.05, -2.38],
      [8.05, -2.38],
      [8.05, 0.28],
      [5.95, 2.38],
      [-8.05, 2.38],
    ]),
  )
  const body = new ExtrudeGeometry(sleeve, {
    depth: 10.02,
    bevelEnabled: true,
    steps: 1,
    curveSegments: 3,
    bevelSize: 0.035,
    bevelOffset: -0.035,
    bevelThickness: 0.035,
    bevelSegments: 3,
  })
  f.add('nickel', body.rotateY(-Math.PI / 2).translate(10.055, 0, 0), tin)
  f.rect('LCP guides', 11.36, 0, 0, 2.54, 16.7, 6.52, 0.214, black)
  f.rect('LCP guides', 9.85, 0, 0, 0.48, 15.82, 4.49, 0.105, black)
  f.rect('LCP blade', 5.58, -0.46, 0, 8.24, 12, 0.78, 0.077, blue)
  for (const sign of [-1, 1]) {
    f.rect('folded tab', 6.43, -0.45, 3.1 * sign, 8.74, 14.35, 0.65, 0.082, tin)
    for (const d of [-1, 1]) {
      f.rect('nickel', 2.73, d * 2.88, sign * 2.272, 2.02, 1.16, 0.216, 0.032, tin)
      f.rect('polymer', 3.07, d * 2.88, sign * 2.17, 0.83, 0.68, 0.012, 0.005, black)
      for (const u of [-1, 1])
        f.rect('steel', 6.68, d * 2.88 + u * 0.63, sign * 2.246, 4.74, 0.25, 0.268, 0.031, tin)
    }
  }
  for (let j = 0; j < 20; j++) {
    const sign = j % 2 ? -1 : 1,
      y = 4.75 - 0.5 * j - 0.46
    f.rect('hard contact', 5.62, y, 0.431 * sign, 7.76, 0.28, 0.082, 0.032, [
      [0.77, 0.484, 0.153],
      0.96,
      0.254,
    ])
    f.rect('tin terminal', 9.55, y, 0.434 * sign, 0.1, 0.28, 0.088, 0.018, tin)
  }
  const m = await f.write(),
    { doc } = await readGLB(m.bytes)
  await doc.transform(weld())
  return { ...m, bytes: Buffer.from(await io().writeBinary(doc)) }
}
export function dpGauge(io: GaugeReader, g: GaugeSpec, plan: GaugePlan) {
  const p = plan.parts.find((p) => p.id === g.owner)
  const start = io.total()
  function error(q: unknown, v: string): asserts q {
    if (!q) throw Error('DisplayPort · ' + v)
  }
  error(p?.side === 'front' && g.contacts === 20 && g.pitch === 0.5, '触片与安装面')
  const a = (Number(p.angle || 0) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const local = (x: number, y: number, z: number): Vector => [
    p.x + c * (x - 6.315) - s * y,
    p.y + s * (x - 6.315) + c * y,
    (p.z ?? 0) + z,
  ]
  const cast = (a: Vector, b: Vector) => io.segment(local(...a), local(...b))
  for (let n = 0; n < 20; n++) {
    const y = 4.29 - n * 0.5,
      d = n % 2 ? -1 : 1
    const q = cast([-0.16, y, d * 0.432], [3.4, y, d * 0.432])
    error(q?.id === p.id && q.gold && Math.abs(q.depth - 1.9) < 0.026, '第 ' + (n + 1) + ' 个触片的端部')
    for (const x of [2.23, 5.11, 8.96]) {
      const hit = cast([x, y, d * 0.72], [x, y, 0])
      error(hit?.id === p.id && hit.gold && Math.abs(hit.depth - 0.248) < 0.016, '金接触区')
      for (const sign of [-1, 1]) {
        const neg = cast([x, y + 0.19 * sign, d * 0.72], [x, y + 0.19 * sign, 0])
        error(neg?.id === p.id && !neg.metal && Math.abs(neg.depth - 0.33) < 0.01, '触片间距不符')
      }
    }
  }
  for (const [y, z] of [
    [0, 2.48],
    [0, -2.48],
    [8.22, 0],
    [-8.22, 0],
    [6.99, 1.53],
  ] as const) {
    const hit = cast([-0.12, y, z], [1, y, z])
    error(hit?.id === p.id && hit.metal && hit.depth <= 0.15, '屏蔽壳、开口或防呆斜角缺失')
  }
  for (const [y, z] of [
    [0, 2.27],
    [0, -2.27],
    [7.96, 0],
    [-7.96, 0],
    [6.89, 1.29],
    [-7.77, 1.94],
  ] as const) {
    error(!cast([-0.12, y, z], [1.34, y, z]), '入口通道不畅')
  }
  for (const y of [-6.28, 5.39]) {
    const hit = cast([-0.11, y, 0], [2, y, 0])
    error(hit?.id === p.id && !hit.metal && Math.abs(hit.depth - 1.57) < 0.015, '舌片宽度')
  }
  return {
    id: g.id,
    type: g.type,
    owner: p.id,
    contacts: 20,
    pitch: 0.5,
    rays: io.total() - start,
    keys: 1,
    checks: { rows: 2, offset: 0.5, mouth: [16.1, 4.76] },
  }
}
