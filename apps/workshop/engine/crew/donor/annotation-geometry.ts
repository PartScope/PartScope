import { at } from '../../coordinates.ts'
import type { Rect } from '../../../lib/spatial.ts'
import type { MapBasis, PixelBox } from './annotation-frame.ts'
import { z } from 'zod'
import { need, round } from '../../util.ts'
import { rectCorners, dist } from '../../../lib/spatial.ts'
import { locate, sample, mm, sourceBox } from './annotation-frame.ts'

// The operator may select a broad exterior family, never numbers, brands,
// marking text, contact counts, polarity, or a Z inferred from this photo.
const classes: Record<string, [string, string, string, [string, ...string[]], number, number]> = {
  dram: ['存储区大封装', 'ic', 'resin', ['bga', 'unknown'], 6, 14],
  pmic: ['电源区方封装', 'power', 'resin', ['unknown', 'qfn', 'bga'], 2, 7],
  ic: ['小型深色封装', 'ic', 'resin', ['unknown', 'qfn', 'sop', 'bga'], 1, 8],
  led: ['带透镜的白色发光封装', 'other', 'plastic', ['led'], 0.45, 6.8],
  passive: ['双端贴片', 'passive', 'other', ['chip', 'unknown'], 0.12, 3.5],
  inductor: ['电源区模压方块', 'power', 'other', ['inductor', 'unknown'], 1.3, 5.5],
  capacitor: ['瓷色双端贴片', 'passive', 'ceramic', ['chip', 'unknown'], 0.12, 3.5],
  resistor: ['深色双端贴片', 'passive', 'other', ['chip', 'unknown'], 0.12, 3.5],
  pad: ['表面焊盘', 'contact', 'tin', ['land'], 0.1, 3.2],
  testpoint: ['圆形裸露金属', 'contact', 'gold', ['land'], 0.14, 2.5],
}
export const categories = Object.keys(classes)
export const componentID = z.string().regex(/^[a-zA-Z][a-zA-Z_0-9-]{0,23}$/)
export const category = z.enum(categories)
const coord = z.number().nonnegative().max(20000)
const point = z.tuple([coord, coord])
const box = z.tuple([coord, coord, coord, coord])
export const mark = z.strictObject({
  id: componentID.describe('只用通用位号，不能填型号、品牌或芯片标记'),
  category,
  package: z.enum([...new Set(Object.values(classes).flatMap((t) => t[3]))]).optional(),
  sourceBox: box
    .optional()
    .describe('沿 PCB 轴排列的件用包住本体的原片 [左,上,宽,高]，支持小数；不要把阴影或旁边器件算入'),
  quad: z
    .tuple([point, point, point, point])
    .optional()
    .describe('斜装件用实拍可见四角，沿长边顺时针；与 sourceBox 二选一'),
})
const norm = (a: number) => ((((a + 270) % 180) + 180) % 180) - 90
const pixels = (basis: MapBasis, body: Rect) =>
  rectCorners(body).map((p) => sample(basis.frame, basis.fit, p))
function regular(basis: MapBasis, [l, t, w, h]: PixelBox) {
  const { fit, frame } = basis
  const center = [l + w / 2, t + h / 2]
  const [x, y] = locate(frame, fit, center)
  const deriv = (dx: number, dy: number): [number, number] => {
    const a = sample(frame, fit, [x - dx / 2, y - dy / 2]),
      b = sample(frame, fit, [x + dx / 2, y + dy / 2])
    return [Math.abs(b[0] - a[0]), Math.abs(b[1] - a[1])]
  }
  const [a, b] = deriv(1, 0),
    [c, d] = deriv(0, 1),
    det = a * d - b * c
  need(det > 1, '当前角度不能用水平原片包围框定位，请量四角')
  const body = { x, y, w: (w * d - h * c) / det, h: (h * a - w * b) / det, angle: 0 }
  need(body.w > 0 && body.h > 0, '原片框边比不可信，请检查框宽、高，斜装件需四角定位')
  return body
}
function rotated({ fit, frame }: MapBasis, quad: number[][]) {
  const q = quad.map((p) => locate(frame, fit, p))
  // Reflection of the observation plane reverses winding. Fit both opposed
  // edges and recover the original support without stretching one corner.
  const [a, b, c, d] = q
  need(a && b && c && d, 'Missing corners')
  const dx = a[0] - b[0] + d[0] - c[0],
    dy = a[1] - b[1] + d[1] - c[1]
  const angle = Math.atan2(dy, dx),
    u = Math.cos(angle),
    v = Math.sin(angle)
  const w = (dx * u + dy * v) / 2,
    h = ((c[1] - b[1] + d[1] - a[1]) * u - (c[0] - b[0] + d[0] - a[0]) * v) / 2
  need(h > 0 && w > 0, '四角应从同一边开始按顺时针输入')
  const x = (a[0] + b[0] + c[0] + d[0]) / 4,
    y = (a[1] + b[1] + c[1] + d[1]) / 4
  const body = { x, y, w, h, angle: (angle * 180) / Math.PI }
  const expected = rectCorners(body)
  need(
    [b, a, d, c].every((pt, i) => dist(pt, at(expected, i)) <= Math.min(0.42, 0.08 + 0.17 * Math.min(w, h))),
    '四角无法构成矩形实装件，请检查次序和坐标',
  )
  return { ...body, angle: norm(body.angle) }
}
export function mappedPart(basis: MapBasis, input: unknown) {
  const { source, fit, frame } = basis
  const p = mark.parse(input)
  const { id, category: k } = p
  need(
    !/^(EDGE|KEY|LATCH|HOLE|CONTACT|LEDGER|__|prototype$|constructor$|toString$)/i.test(id) &&
      /^[a-zA-Z]{1,9}[-_]?[0-9]{1,4}$/.test(id),
    '需通用位号如 D1、U2、P17，不接受器件型号或保留字 ' + id,
  )
  need(!!p.quad !== !!p.sourceBox, '每个器件用 sourceBox 或 quad 其中一种 ' + id)
  const spec = classes[k]
  need(spec, 'Unknown package category')
  const [name, kind, material, families, min, max] = spec
  const pkg = p.package || families[0]
  need(families.includes(pkg), '与外形类别不符的封装 ' + id + '，允许 ' + families.join('/'))
  const native = p.quad ? sourceBox(p.quad) : p.sourceBox
  need(native, 'Missing source box')
  const [l, t, w, h] = native
  need(
    l + w <= source.width && t + h <= source.height && Math.min(w, h) >= 1.25,
    '器件窗口超出原片或小于像素分辨率 ' + id,
  )
  let body = p.quad ? rotated(basis, p.quad) : regular(basis, native)
  const circle = k === 'testpoint'
  if (circle) {
    need(
      Math.abs(body.w - body.h) < Math.max(0.18, Math.min(body.w, body.h) * 0.34),
      '测试点应为近圆形 ' + id,
    )
    const avg = (body.w + body.h) / 2
    body = { ...body, angle: 0, w: avg, h: avg }
  }
  const size: [number, number] = [body.w, body.h],
    minor = Math.min(...size),
    major = Math.max(...size)
  need(
    minor >= min && major <= max,
    '外形与所选类别尺寸不符 ' + id + '，量得 ' + size.map((n) => round(n, 2)).join(' × ') + ' mm',
  )
  if (['dram', 'pmic', 'inductor'].includes(k)) need(major / minor < 1.7, '方形器件长宽失配 ' + id)
  if (k === 'led')
    need(major > 1.6 && major / minor < 7, '只标可见带透镜封装，勿把单个亮点归作发光器件 ' + id)
  const corners = rectCorners(body)
  need(
    corners.every(([x, y]) => x >= frame.left && x <= frame.right && y >= frame.top && y <= frame.bottom),
    '零件超出板边 ' + id + '，请核实可见本体与镜头投影',
  )
  const raw = pixels(basis, body)
  const px = Math.max(body.w / dist(at(raw, 0), at(raw, 1)), body.h / dist(at(raw, 1), at(raw, 2)))
  need(Number.isFinite(px) && px < 0.5, '当前原件分辨率不足')
  const modelError = Math.max(...sourceBox(raw).map((n, i) => Math.abs(n - at(native, i))))
  need(modelError <= Math.max(2, (0.04 * major) / px), '量测窗口与重新投影后的外形不符 ' + id)
  // One native pixel per side plus the largest independent registration
  // residual. Extrapolation above the upper control row increases XY risk.
  const excess = Math.max(0, frame.bottom - body.y - 16.1)
  const xy = round(fit.maxCheck + px * (1.1 + modelError / 2) + excess * 0.008, 4)
  return {
    id,
    name,
    kind,
    category: k,
    package: pkg,
    side: 'back',
    shape: circle ? 'circle' : 'rect',
    material,
    x: mm(body.x),
    y: mm(body.y),
    z: frame.seatZ,
    w: mm(body.w),
    h: mm(body.h),
    d: null,
    angle: mm(body.angle),
    proof: source.id,
    sourceHash: source.hash,
    sourceBox: [round(l, 3), round(t, 3), round(w, 3), round(h, 3)] as PixelBox,
    sourcePolygon: (p.quad || raw).map((q) => q.map((v) => round(v, 3))),
    level: 'inferred',
    zBasis: 'seat',
    uncertainty: { xy, z: null, height: null },
    detail: name + '采用授权银色样板可见外形，未核定目标实物身份、朝向极性和高度。',
  }
}

export type MappedPart = ReturnType<typeof mappedPart>
export type Mark = z.output<typeof mark>
