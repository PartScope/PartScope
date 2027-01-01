import type { AssemblyWarn, MeshObject } from './assembly.ts'
import type { Shape } from './optics.ts'
import type { Project, Zone, BomPart, XY } from '../../project-types.ts'
import { Vector3 } from 'three'
import polygon from 'polygon-clipping'

// Dimensions and hole axes are in front-view millimetres. Keep the bore
// depth: the outer seat of a counterbore must not cut through the part.
const round = (n: number) => Math.round(n * 1e6) / 1e6
function outline(w: number, h: number, r: number): XY[] {
  if (!r)
    return [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, h / 2],
      [-w / 2, h / 2],
    ]
  const points: XY[] = []
  for (let i = 0; i < 4; i++) {
    const x = (i === 0 || i === 3 ? 1 : -1) * (w / 2 - r),
      y = (i < 2 ? 1 : -1) * (h / 2 - r)
    for (let j = 0; j <= 4; j++) {
      const t = (Math.PI * (i + j / 4)) / 2
      points.push([x + r * Math.cos(t), y + r * Math.sin(t)])
    }
  }
  return points
}
export function gaps(doc: Project, p: BomPart) {
  return (doc.bom.zones || []).filter(
    (z): z is Extract<Zone, { w: number }> =>
      z.kind === 'keepout' &&
      z.allowed?.includes(p.id) &&
      z.w > 0 &&
      z.h > 0 &&
      Math.abs(z.z - p.z) * 2 + p.d <= z.d + 0.0001 &&
      /防呆|键槽|卡扣槽|板边开口|边缘开槽|缺口|key[-_ ]?(gap|slot)|notch/i.test([z.name, z.id].join(' ')),
  )
}
function point(p: BomPart, x: number, y: number): [number, number] {
  const t = (p.angle * Math.PI) / 180,
    c = Math.cos(t),
    s = Math.sin(t)
  return [(x - p.x) * c + (y - p.y) * s, ((y - p.y) * c - (x - p.x) * s) * (p.side === 'back' ? -1 : 1)]
}
// Only a bare, symmetric pair of plated contact layers can be flipped
// here. Test the actual triangle intervals against a measured key in the
// same board datum. Never apply this to an asymmetric plug or a socket.
export function contactFit(doc: Project, p: BomPart, nodes: MeshObject[]) {
  const span = p.w > p.h ? 'x' : 'y',
    along = span === 'x' ? 0 : 1
  const intervals: XY[] = [],
    v = new Vector3()
  let top = -Infinity,
    bottom = Infinity,
    inner = Infinity
  for (const { mesh, matrix } of nodes)
    for (const prim of mesh.listPrimitives()) {
      const xyz = prim.getAttribute('POSITION')?.getArray()
      if (!xyz) continue
      const idx = prim.getIndices()?.getArray()
      const values: number[] = []
      for (let i = 0; i < xyz.length; i += 3) {
        v.fromArray(xyz, i).applyMatrix4(matrix).multiplyScalar(1000)
        top = Math.max(top, v.z)
        bottom = Math.min(bottom, v.z)
        inner = Math.min(inner, Math.abs(v.z))
        values.push(along ? -v.y : v.x)
      }
      for (let j = 0; j < (idx?.length || values.length); j += 3) {
        const a = values[idx?.[j] ?? j],
          b = values[idx?.[j + 1] ?? j + 1],
          c = values[idx?.[j + 2] ?? j + 2]
        intervals.push([Math.min(a!, b!, c!), Math.max(a!, b!, c!)])
      }
    }
  if (Math.abs(top + bottom) > 0.001 || Math.abs(top * 2 - p.d) > 0.02 || inner < 0.4 * p.d || inner >= top)
    return
  const keys = gaps(doc, p).map((z): XY => [point(p, z.x, z.y)[along], (along ? z.h : z.w) / 2])
  const open = (sign: number) =>
    keys.every(([x, r]) =>
      intervals.every(([a, b]: [number, number]) => a >= sign * x + r || b <= sign * x - r),
    )
  return { thickness: round(inner * 2), reverse: !open(1) && open(-1), blocked: !open(1) && !open(-1) }
}
function notch(p: BomPart, z: Extract<Zone, { w: number }>) {
  const [u, v] = point(p, z.x, z.y),
    a = ((((z.angle || 0) - p.angle) * Math.PI) / 180) * (p.side === 'back' ? -1 : 1)
  const r = /半圆|圆顶|semicircle/i.test(z.reason) ? Math.min(z.w, z.h) * 0.49 : 0
  // Extend only beyond the measured open end, so the leading edge of
  // a half-round key is not accidentally closed by the second arc.
  const dx = Math.abs(u) + z.w / 2 >= p.w / 2 - 0.05 ? r + 0.06 : 0
  const dy = Math.abs(v) + z.h / 2 >= p.h / 2 - 0.05 ? r + 0.06 : 0
  return outline(z.w + dx, z.h + dy, r).map(([a0, b]): [number, number] => {
    const x = a0 + (Math.sign(u) * dx) / 2,
      y = b + (Math.sign(v) * dy) / 2
    return [u + x * Math.cos(a) - y * Math.sin(a), v + x * Math.sin(a) + y * Math.cos(a)]
  })
}
function bores(doc: Project, p: BomPart, warn: AssemblyWarn) {
  const holes: { lo: number; hi: number; xy: XY; r: number; id: string }[] = [],
    sign = p.side === 'back' ? -1 : 1
  for (const z of doc.bom.zones || []) {
    if (z.kind !== 'bore' || !(z.r > 0) || (z.allowed?.length && !z.allowed.includes(p.id))) continue
    const [u, v] = point(p, z.x, z.y)
    const dz = (z.z - p.z) * sign
    const lo = round(Math.max(-p.d / 2, dz - z.d / 2)),
      hi = round(Math.min(p.d / 2, dz + z.d / 2))
    const room = Math.min(p.w / 2 - Math.abs(u), p.h / 2 - Math.abs(v))
    if (hi - lo < 0.0001 || room <= -z.r) continue
    if (room <= z.r + 0.0001) {
      warn('edge_hole', '孔 ' + z.id + ' 跨越轮廓边缘，需提供缺口截面', p.id)
      continue
    }
    holes.push({ lo, hi, xy: [u, v], r: z.r, id: z.id })
  }
  return holes
}
export async function contours(doc: Project, p: BomPart, warn: AssemblyWarn): Promise<Shape[]> {
  const { w, h, d, kind } = p
  const substrate = ['base', 'guard', 'spreader'].includes(kind)
  const holes = substrate ? bores(doc, p, warn) : []
  if (kind === 'fastener') return [{ type: 'cylinder' }]
  // A thin contact is only the recorded visible envelope. No generated
  // socket cavity, pin count, screw thread, silkscreen or internal chips.
  if (!holes.length && !p.outline && ((!substrate && Math.min(w, h, d) < 0.55) || Math.min(w, h) < 0.2))
    return [{ type: 'box' }]
  const radius = Math.min(0.8, 0.06 * w, 0.06 * h, 0.3 * d)
  let exterior = p.outline || outline(w, h, radius)
  const open = gaps(doc, p)
  if (open.length) {
    try {
      const result = polygon.difference([exterior], ...open.map((z) => [notch(p, z)]))
      if (result.length === 1 && result[0]!.length === 1) exterior = result[0]![0]!.slice(0, -1)
      else warn('edge_profile', '侧面开槽导致分体或内孔，需要补实测截面', p.id)
    } catch {
      warn('edge_profile', '开槽轮廓暂不可用，已保留原始板框', p.id)
    }
  }
  const edges = [...new Set([round(-d / 2), round(d / 2), ...holes.flatMap((q) => [q.lo, q.hi])])].sort(
    (a, b) => a - b,
  )
  const layers: Shape[] = []
  for (let i = 1; i < edges.length; i++) {
    const a = edges[i - 1]!,
      b = edges[i]!,
      mid = (a + b) / 2
    if (b - a < 0.0001) continue
    const active = holes.filter((z) => z.lo < mid && z.hi > mid).sort((x, y) => y.r - x.r)
    const cuts: { kind: 'round'; r: number; xy: XY }[] = []
    for (const hole of active) {
      const { r, xy } = hole
      const prior = cuts.find((q) => Math.hypot(q.xy[0] - xy[0], q.xy[1] - xy[1]) < r + q.r + 0.0001)
      if (!prior) cuts.push({ kind: 'round', r, xy })
      else if (Math.hypot(prior.xy[0] - xy[0], prior.xy[1] - xy[1]) + r > prior.r + 0.0001)
        warn('overlapping_holes', '孔 ' + hole.id + ' 与相邻孔重叠，保留已测较大的孔', p.id)
    }
    layers.push({ type: 'plate', size: [w, h, b - a], at: [0, 0, mid], outline: exterior, holes: cuts })
  }
  return layers
}
