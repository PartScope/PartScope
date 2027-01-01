import { at } from '../../coordinates.ts'
import type { Rect } from '../../../lib/spatial.ts'
import type { describe } from './state.ts'
import type { Library } from '../../library.ts'
import { prefabBlueprint, prefabDraft } from '../prefab/geometry.ts'
import { need, requireValue, round, hash } from '../../util.ts'
import { project, bounds, rectCorners, inCircle, overlap, dist } from '../../../lib/spatial.ts'
export type PixelBox = [number, number, number, number]
export interface Plane {
  pxToMM: number[]
  mmToPX: number[]
  maxCheck: number
  points: { name: string; px: number[] }[]
}
export interface Board {
  edgeX: number
  pcbWidth: number
  bottom: number
  left: number
  right: number
  top: number
  z: number
  thickness: number
  keyX: number
  seatZ: number
}
export interface MapBasis {
  frame: Board
  fit: Plane
  source: { width: number; height: number; hash: string; id: string }
}
export type Keepout = Rect & {
  id: string
  category: string
  kind: string
  shape: string
  z: number
  d: number
  proof: string
  sourceHash: string
  level: string
  sourceBox: PixelBox
  datum?: string
  observed?: number[]
  r?: number
  annulus?: { inner: number; outer: number } | null
}
export type LayoutBasis = ReturnType<typeof annotationBasis>
export const mm = (x: number) => round(x, 5)
export const locate = (frame: Board, fit: Plane, p: number[]): [number, number] => {
  const [u, v] = project(fit.pxToMM, p)
  return [frame.edgeX + frame.pcbWidth / 2 - u, frame.bottom - v]
}
export const sample = (
  frame: Pick<Board, 'edgeX' | 'pcbWidth' | 'bottom'>,
  fit: Pick<Plane, 'mmToPX'>,
  p: number[],
) => {
  const [x, y] = p
  need(x !== undefined && y !== undefined, 'Missing layout point')
  return project(fit.mmToPX, [frame.edgeX + frame.pcbWidth / 2 - x, frame.bottom - y])
}
export function sourceBox(points: number[][]): PixelBox {
  const b = bounds(points)
  return [round(b.x, 3), round(b.y, 3), round(b.w, 3), round(b.h, 3)]
}
export function boardFrame(lib: Library, id: string, fit: { mechanics: string }) {
  const current = requireValue(prefabDraft(lib, id), '请先完成目标外观的板边预制')
  const bp = prefabBlueprint(lib, id, current.proof)
  need(
    !bp.changed &&
      bp.partial &&
      bp.edge?.profile === 'd5-udimm' &&
      bp.edge.flip &&
      bp.edge.banks.join() === '69,75' &&
      bp.edge.pins === 288 &&
      bp.edge.mechanics === fit.mechanics,
    '金色预制版次、机械凭据或触点方向已改变',
  )
  const base = requireValue(
    bp.parts.find((p) => p.id === 'EDGE_PCB'),
    '缺少已预制的露边',
  )
  const edges = ['EDGE_LEFT', 'EDGE_RIGHT'].map((k) =>
    requireValue(
      bp.parts.find((p) => p.id === k),
      '缺少实测板耳 ' + k,
    ),
  )
  const { x, z, w, d } = base,
    bottom = bp.edge.bottom
  const measured = edges.map((p) => mm(p.y - p.h / 2))
  const top = mm((at(measured, 0) + at(measured, 1)) / 2)
  need(
    Math.abs(w - 133.35) < 0.001 &&
      Math.abs(d - 1.23) < 0.002 &&
      Math.abs(x - bp.size[0] / 2) < 0.81 &&
      Math.abs(bp.edge.key - (x - 1.425)) < 0.01 &&
      Math.abs(top + 31.25 - bottom) < 0.25 &&
      edges.every((p) => Math.abs(p.z - z) < 0.002 && Math.abs(p.d - d) < 0.002),
    '金色板框与银色机械基准不符，不能强行缩放或移位',
  )
  return {
    prefab: bp.digest,
    size: bp.size,
    pcbWidth: w,
    pcbHeight: mm(bottom - top),
    top,
    left: mm(x - w / 2),
    right: mm(x + w / 2),
    bottom,
    edgeX: x,
    z,
    thickness: d,
    keyX: bp.edge.key,
    seatZ: mm(z - d / 2),
    face: 'back',
    banks: [69, 75],
    rimBottom: mm(base.y - base.h / 2),
    topEvidence: {
      method: 'visible-ear-mean',
      values: measured,
      proof: edges.map((p) => p.proof),
      level: 'inferred',
      limit: '取两端实测板耳的上界均值。散热器遮住的内轮廓未知，不能推定额外孔位或器件。',
    },
    edgeStock: bp.edge.stock,
    orientation:
      '金色正视左上为原点，X 向右，Y 向下。银色板观测面朝背侧，绕 Y 轴旋转 180°。Z 以基板中面为基准。',
  }
}
export function keepouts(
  frame: Board,
  source: { id: string; hash: string; transform: Pick<Plane, 'mmToPX' | 'points'> },
) {
  const { transform: fit } = source
  const { left, right, edgeX, bottom, z, thickness: d, pcbWidth: w, keyX } = frame
  const zones: Keepout[] = []
  function add(id: string, category: string, x: number, y: number, w: number, h: number, point?: string) {
    const circle = category === 'hole'
    const box = { x: mm(x), y: mm(y), w: mm(w), h: mm(h), angle: 0 }
    const raw = rectCorners(box).map((p) => sample(frame, fit, p))
    const supporting = point
      ? requireValue(
          fit.points.find((k) => k.name === point),
          '缺少基板独立定位点 ' + point,
        )
      : null
    zones.push({
      id,
      category,
      kind: circle ? 'bore' : 'keepout',
      shape: circle ? 'circle' : 'rect',
      ...box,
      z,
      d,
      proof: source.id,
      sourceHash: source.hash,
      level: 'inferred',
      sourceBox: sourceBox(raw),
      ...(supporting ? { datum: supporting.name, observed: supporting.px } : {}),
      ...(circle ? { r: 0.75, annulus: null } : {}),
    })
  }
  for (const [sign, side, opposite] of [
    [-1, 'LEFT', 'right'],
    [1, 'RIGHT', 'left'],
  ] as const) {
    add('HOLE_' + side, 'hole', edgeX + sign * (w / 2 - 1.75), bottom - 2.25, 1.5, 1.5, 'hole-' + opposite)
    for (const [tag, y] of [
      ['UPPER', 16.1],
      ['LOWER', 9.5],
    ] as const) {
      add(
        'LATCH_' + side + '_' + tag,
        'latch',
        edgeX + sign * (w / 2 - 1.05),
        bottom - y,
        2.1,
        3.0,
        tag.toLowerCase() + '-' + opposite,
      )
    }
  }
  // Reserved width at the flared opening, not a rectangular cut template.
  add('KEY', 'key', keyX, bottom - 3.85 / 2, 1.9, 3.85)
  add('CONTACT', 'contact', (left + right) / 2, bottom - 1.325, w, 2.65)
  return zones
}
export interface Obstacle {
  id: string
  shape: string
  x: number
  y: number
  w?: number
  h?: number
  angle?: number
  r?: number
}
export function interference(parts: (Rect & { id: string })[], zones: Obstacle[]) {
  const issues: string[] = []
  for (let i = 0; i < parts.length; i++) {
    const a = at(parts, i)
    for (const z of zones)
      if (
        z.shape === 'circle'
          ? inCircle(a, { ...z, r: requireValue(z.r, 'Missing hole radius') })
          : overlap(
              a,
              {
                ...z,
                w: requireValue(z.w, 'Missing zone width'),
                h: requireValue(z.h, 'Missing zone height'),
              },
              0.0001,
            )
      )
        issues.push(a.id + ' 进入禁放区 ' + z.id)
    for (let j = 0; j < i; j++) {
      const b = at(parts, j)
      if (dist([a.x, a.y], [b.x, b.y]) > Math.hypot(a.w, a.h) / 2 + Math.hypot(b.w, b.h) / 2) continue
      if (overlap(a, b, 0.02)) issues.push(a.id + ' 与 ' + b.id + ' 实测外形重叠，需回原图核实上表面与焊盘')
    }
  }
  return issues
}
export function annotationBasis(lib: Library, id: string, metrics: ReturnType<typeof describe>) {
  need(metrics.phase === 'ready' && metrics.verification?.digest, '两份参考原件尚未通过独立机械复测')
  const source = requireValue(
    metrics.available.find((v) => v.role === 'layout'),
    '没有经过核准的银色裸板实拍',
  )
  const fit = source.transform
  need(
    source.level === 'inferred' &&
      fit?.usage === 'layout' &&
      fit?.face === 'pin1' &&
      fit?.banks.join() === '75,69',
    '裸板像素坐标和实际方向已变化',
  )
  const frame = boardFrame(lib, id, fit),
    zones = keepouts(frame, { ...source, transform: fit })
  const proof = hash({
    reference: metrics.proof,
    source,
    zones,
    frame,
    version: 'PartScope/donor-annotation/1',
  })
  return { source, fit, frame, zones, proof, registration: metrics.proof, limits: metrics.limits }
}
