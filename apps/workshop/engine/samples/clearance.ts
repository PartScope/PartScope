import { at } from '../coordinates.ts'
import type { MeasuredFace } from '../production/types.ts'
import type { BomPart, FitReport, Zone } from '../project-types.ts'
import { checkPassages } from './passages.ts'
import { need } from '../util.ts'
import { surfacesApart } from './surface.ts'
import { projectedApart } from './projection.ts'
import { method } from '../fit-record.ts'
import { policy } from '../../rules/contract.ts'

// Split by original instance and draw range, NOT by an inferred visual zone.
// Each source triangle belongs to exactly one sub-box and all coordinates
// are read back from the exported positions; these are conservative bounds.
type FitBody = Pick<BomPart, 'id' | 'x' | 'y' | 'z' | 'w' | 'h' | 'd'> & { angle?: number }
export type FitZone = Pick<Zone, 'id' | 'kind' | 'x' | 'y' | 'z' | 'r' | 'd'>
type FitPrimitive = Pick<MeasuredFace, 'index' | 'position' | 'spans'>
interface FitGroup {
  id: string
  primitives: FitPrimitive[]
}
export interface FitGeometry {
  size: number[]
  bores: (Zone | { mate?: string[] | null })[]
  places: FitGroup[]
}
export interface Piece<T extends FitPrimitive = FitPrimitive> {
  x: number
  y: number
  z: number
  X: number
  Y: number
  Z: number
  primitive: T
  a: number
  b: number
  left: number
  right: number
  tag: string
}
export function subBounds<T extends FitPrimitive>(group: { primitives: T[] }) {
  const list: Piece<T>[] = []
  for (const primitive of group.primitives) {
    const { position: p, index, spans } = primitive
    let c = 0
    for (const [a, b, left, right, tag] of spans) {
      need(left === c && b > a && right > left && right % 3 === 0 && b * 3 <= p.length, '网格范围不连续')
      let x = Infinity,
        y = x,
        z = x,
        X = -x,
        Y = X,
        Z = X
      for (let v = a * 3; v < b * 3; v += 3) {
        const xx = at(p, v) * 1e3,
          yy = at(p, v + 1) * 1e3,
          zz = at(p, v + 2) * 1e3
        x = Math.min(x, xx)
        X = Math.max(X, xx)
        y = Math.min(y, yy)
        Y = Math.max(Y, yy)
        z = Math.min(z, zz)
        Z = Math.max(Z, zz)
      }
      for (; c < right; c++) need(at(index, c) >= a && at(index, c) < b, '三角面跨越了实例边界')
      list.push({ x, y, z, X, Y, Z, primitive, a, b, left, right, tag })
    }
    need(c === index.length && c, '网格分段有缺失')
  }
  return list.sort((a, b) => a.x - b.x)
}
export function hits(a: Piece[], b: Piece[], t: number) {
  const pairs: [Piece, Piece][] = []
  for (const u of a)
    for (const v of b) {
      if (v.x >= u.X - t) break
      if (u.x >= v.X - t || u.y >= v.Y - t || v.y >= u.Y - t || u.z >= v.Z - t || v.z >= u.Z - t) continue
      pairs.push([u, v])
    }
  return pairs
}
const bounds = (p: FitBody, q: FitBody, t: number) =>
  Math.abs(p.x - q.x) < (p.w + q.w) * 0.5 - t &&
  Math.abs(p.y - q.y) < (p.h + q.h) * 0.5 - t &&
  Math.abs(p.z - q.z) < (p.d + q.d) * 0.5 - t
interface FitOptions<T extends FitBody> {
  detail?: (a: T, b: T, hits: [Piece, Piece][]) => void
}
export function checkFit<T extends FitBody>(
  model: FitGeometry,
  bom: { parts: T[]; zones: FitZone[] },
  { detail }: FitOptions<T> = {},
) {
  const t = policy.maxCollisionMM
  const boxes = new Map(model.places.map((group) => [group.id, subBounds(group)]))
  const separated: FitReport['separated'] = [],
    intersections: FitReport['intersections'] = []
  let tests = 0,
    candidates = 0,
    projected = 0,
    surfaces = 0,
    checked = 0
  for (let i = 0; i < bom.parts.length; ++i) {
    const p = at(bom.parts, i)
    need(!p.angle, '已合批模型的旋转应烘焙到顶点')
    for (let j = i + 1; j < bom.parts.length; ++j) {
      const q = at(bom.parts, j)
      if (!bounds(p, q, t)) continue
      candidates++
      const a = boxes.get(p.id),
        b = boxes.get(q.id)
      need(a && b, 'Missing geometry for fit check')
      const contacts = hits(a, b, t).filter(([a, b]) => {
        checked++
        const apart = projectedApart(a, b, t)
        if (apart) projected++
        if (apart) return false
        if (surfacesApart(a, b)) {
          surfaces++
          return false
        }
        return true
      })
      tests += a.length * b.length
      if (!contacts.length) separated.push([p.id, q.id])
      else {
        intersections.push([p.id, q.id, contacts.length])
        if (detail) detail(p, q, contacts)
      }
    }
  }
  const passages = checkPassages(model, bom, boxes)
  return {
    method,
    tolerance: t,
    passages,
    instances: [...boxes.values()].reduce((a, b) => a + b.length, 0),
    tests,
    checked,
    projected,
    surfaces,
    candidates,
    separated,
    intersections,
  }
}
