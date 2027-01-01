import { at } from '../coordinates.ts'
import type { RecipeSettings } from '@partscope/renderer/recipes/types'
import type { FitGeometry, Piece, FitZone } from './clearance.ts'
import type { FitReport } from '../project-types.ts'
// Transform the same feature centres the source builder used to drill the
// body. Allow 0.11 mm radially for the plated lip and tessellation. Values
// are inspection gauges on this mesh, not tolerances for real production.
import { round, need } from '../util.ts'
interface DrilledModel {
  bores: RecipeSettings['bores']
  size2d: number[]
  size: number[]
  center: { x: number; y: number; z: number }
}
export function gauges(model: DrilledModel, proof = '') {
  const {
    bores = [],
    size2d: [W, H],
    size,
    center,
  } = model
  need(W != null && H != null, 'Missing model dimensions')
  const [width, height, depth] = size.map((n) => round(n))
  need(width != null && height != null && depth != null, 'Missing model dimensions')
  return bores.map(({ x, y, r, hole, name, lo, hi }, i) => {
    let z = 0,
      d = depth
    if (lo != null || hi != null) {
      need(lo != null && hi != null && Number.isFinite(lo) && Number.isFinite(hi) && hi > lo, '孔深范围无效')
      z = round((lo + hi) / 2 - center.z)
      d = round(hi - lo)
    }
    const rCheck = round((hole ?? r) - 0.11)
    return {
      id: 'drill-' + (i + 1),
      name: '孔位净空 ' + (name || i + 1),
      kind: 'bore',
      proof,
      x: round(width / 2 + x - W / 2 - center.x),
      y: round(height / 2 + y - H / 2 + center.y),
      r: rCheck,
      z,
      d,
    }
  })
}
function edge(x: number, y: number, u: number, v: number, rr: number) {
  const a = u - x,
    b = v - y,
    s = a * a + b * b
  const f = s ? Math.min(1, Math.max(0, -(x * a + y * b) / s)) : 0
  return (x + f * a) ** 2 + (y + f * b) ** 2 <= rr
}
// No discrete angular samples. Edge distances catch slender intrusions and
// overlapping collinear triangles, orientation catches full enclosure.
// An instance touching the height interval is projected in full. This only
// overestimates its extent and rejects a questionable fit conservatively.
export function obstructs(piece: Piece, x: number, y: number, z: number, r: number, d: number) {
  if (
    piece.x > x + r ||
    piece.X < x - r ||
    piece.y > y + r ||
    piece.Y < y - r ||
    piece.z > z + d / 2 ||
    piece.Z < z - d / 2
  )
    return false
  const { index, position: p } = piece.primitive,
    rr = r * r
  for (let k = piece.left; k < piece.right; k += 3) {
    const a = 3 * at(index, k),
      b = 3 * at(index, k + 1),
      c = 3 * at(index, k + 2)
    const ax = at(p, a) * 1e3 - x,
      bx = at(p, b) * 1e3 - x,
      cx = at(p, c) * 1e3 - x
    if (Math.min(ax, bx, cx) > r || Math.max(ax, bx, cx) < -r) continue
    const ay = at(p, a + 1) * 1e3 - y,
      by = at(p, b + 1) * 1e3 - y,
      cy = at(p, c + 1) * 1e3 - y
    if (Math.min(ay, by, cy) > r || Math.max(ay, by, cy) < -r) continue
    if (edge(ax, ay, bx, by, rr) || edge(bx, by, cx, cy, rr) || edge(cx, cy, ax, ay, rr)) return true
    const u = ax * by - ay * bx,
      v = bx * cy - by * cx,
      w = cx * ay - cy * ax
    if ((u > 0 && v > 0 && w > 0) || (u < 0 && v < 0 && w < 0)) return true
  }
  return false
}
// A shaft is an intended mate, only if this exact source mesh is entirely
// inside the gauge, concentric, and long enough to span the substrate.
// The outer radius bound on the vertices also bounds each triangle.
export function verifyMate(b: Piece, x: number, y: number, z: number, r: number, d: number) {
  if (
    Math.hypot((b.x + b.X) / 2 - x, (b.y + b.Y) / 2 - y) > 0.008 ||
    b.z > z - d / 2 + 0.004 ||
    b.Z < z + d / 2 - 0.004
  )
    return false
  let max = 0
  const p = b.primitive.position
  for (let i = b.a * 3; i < b.b * 3; i += 3)
    max = Math.max(max, Math.hypot(at(p, i) * 1000 - x, at(p, i + 1) * 1000 - y))
  return max > 0 && max < r ? round(max) : false
}
export function checkPassages(model: FitGeometry, bom: { zones: FitZone[] }, boxes: Map<string, Piece[]>) {
  const [w, h] = model.size.map((n) => round(n))
  need(w != null && h != null, 'Missing model dimensions')
  const passages: NonNullable<FitReport['passages']> = []
  for (const q of bom.zones) {
    if (q.kind !== 'bore') continue
    need(q.r != null, 'Missing bore radius')
    const failed: [string, string][] = []
    const x = q.x - w / 2,
      y = h / 2 - q.y
    const bore = model.bores[passages.length]
    const mate = bore && 'mate' in bore ? bore.mate : null
    let shaft: (typeof passages)[number]['shaft']
    for (const [id, list] of boxes)
      for (const b of list) {
        if (!obstructs(b, x, y, q.z, q.r, q.d)) continue
        if (mate && mate[0] === id && mate[1] === b.tag && !shaft) {
          const radius = verifyMate(b, x, y, q.z, q.r, q.d)
          if (radius) {
            shaft = { id, shape: b.tag, radius }
            continue
          }
        }
        failed.push([id, b.tag])
      }
    if (mate && !shaft) failed.push([at(mate, 0), '缺少合规的 ' + at(mate, 1)])
    passages.push({ zone: q.id, failed, ...(shaft ? { shaft } : {}) })
  }
  return passages
}
