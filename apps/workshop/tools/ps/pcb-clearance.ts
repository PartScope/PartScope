// Physical screw clearance in GLB millimetres. An empty drill in the PCB
// alone says nothing about the population on either face.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Vector3, Box3, Ray, DoubleSide } from 'three'
import type { FixtureMesh, FixturePart } from './fixture.ts'
import type { Pair, Triple } from '@partscope/fit/types'
interface PCBHole {
  id: string
  xy: Pair
  bore: number
  radius: number
  above: number
  below: number
  allow?: string[]
}
type HoleReview = PCBHole & {
  front: string[]
  back: string[]
  through: string[]
  rim?: number
  open?: boolean
}
interface PCBSpec {
  owner: string
  source: string
  holes: PCBHole[]
  shift?: Triple
  front: number
  back: number
  films?: string[]
}
import { createHash } from 'node:crypto'
import { fixture, meshTree } from './fixture.ts'

const finite = Number.isFinite
const vector = (a: unknown, n: number) => Array.isArray(a) && a.length === n && a.every(finite)
function need(ok: unknown, msg: string): asserts ok {
  if (!ok) throw Error(msg)
}
const sha = (data: string | Buffer) => createHash('sha256').update(data).digest('hex')
const eps = 0.005
// Clip to the axial slab before projecting. A tall tilted triangle can be
// outside the footprint at the PCB even when its bounding box overlaps.
function clip(points: Vector3[], z: number, side: number) {
  const out: Vector3[] = []
  let a = points.at(-1)
  if (!a) return out
  for (const b of points) {
    const inside = (b.z - z) * side >= 0
    if (inside !== (a.z - z) * side >= 0) out.push(a.clone().lerp(b, (z - a.z) / (b.z - a.z)))
    if (inside) out.push(b)
    a = b
  }
  return out
}
export function inCylinder(points: Vector3[], x: number, y: number, r: number, lo: number, hi: number) {
  const poly = clip(clip(points, lo, 1), hi, -1)
  let positive = false,
    negative = false
  let a = poly.at(-1)
  if (!a) return false
  for (const b of poly) {
    const dx = b.x - a.x,
      dy = b.y - a.y,
      px = x - a.x,
      py = y - a.y
    const cross = dx * py - dy * px
    if (cross > 1e-10) positive = true
    if (cross < -1e-10) negative = true
    const t = Math.min(1, Math.max(0, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
    if ((px - dx * t) ** 2 + (py - dy * t) ** 2 < r * r) return true
    a = b
  }
  // The bore can lie wholly inside a triangle, with all edges outside it.
  return poly.length >= 3 && positive !== negative
}
function tree(mesh: FixtureMesh) {
  return meshTree(mesh.g, 16)
}
function overlap(part: FixturePart, x: number, y: number, r: number, lo: number, hi: number) {
  const bounds = new Box3(new Vector3(x - r, y - r, lo), new Vector3(x + r, y + r, hi))
  if (!part.bounds.intersectsBox(bounds)) return false
  const tri: [Vector3, Vector3, Vector3] = [new Vector3(), new Vector3(), new Vector3()]
  for (const m of part.meshes) {
    if (!m.bounds.intersectsBox(bounds)) continue
    const local = bounds.clone().applyMatrix4(m.inv)
    if (
      tree(m).shapecast({
        intersectsBounds: (b: Box3) => local.intersectsBox(b),
        intersectsTriangle: (t) => {
          tri[0].copy(t.a).applyMatrix4(m.m)
          tri[1].copy(t.b).applyMatrix4(m.m)
          tri[2].copy(t.c).applyMatrix4(m.m)
          return inCylinder(tri, x, y, r, lo, hi)
        },
      })
    )
      return true
  }
  return false
}
function stockAt(board: FixturePart, x: number, y: number, top: number, bottom: number) {
  const ray = new Ray(new Vector3(x, y, top + 0.1), new Vector3(0, 0, -1))
  for (const m of board.meshes) {
    if (!ray.intersectsBox(m.bounds)) continue
    const hits = tree(m).raycast(ray.clone().applyMatrix4(m.inv), DoubleSide)
    if (hits.some((h) => h.point.applyMatrix4(m.m).z >= bottom - 0.1)) return true
  }
  return false
}
export async function auditPCB(bytes: Buffer, spec: PCBSpec) {
  const { owner, source, holes, shift = [0, 0, 0], front, back } = spec
  need(typeof source === 'string' && source.trim().length > 0, '未注明实拍与标注依据')
  need(
    vector(shift, 3) && finite(front) && finite(back) && front > back && front - back <= 10,
    '板面坐标无效',
  )
  need(Array.isArray(holes) && holes.length > 0 && holes.length <= 512, '请逐一标注板上安装孔')
  const parts = await fixture(
    bytes,
    shift.map((n) => -n),
  )
  const owners = new Map(parts.map((p) => [p.id, p]))
  const board = owners.get(owner)
  need(board, '未找到 PCB 实体 ' + owner)
  const films = spec.films ?? []
  need(
    Array.isArray(films) &&
      films.every((id) => {
        const p = owners.get(id)
        return p && id !== owner && p.bounds.max.z - p.bounds.min.z < 0.08
      }),
    '丝印必须是独立的薄膜网格',
  )
  const used = new Set<string>(),
    centers = new Set<string>(),
    rows: HoleReview[] = [],
    issues: string[] = []
  for (const h of holes) {
    const { id, xy, bore, radius, above, below, allow = [] } = h
    need(
      typeof id === 'string' && id.trim() && !used.has(id) && vector(xy, 2) && !centers.has(xy.join()),
      '重复或无效的安装孔 ' + id,
    )
    centers.add(xy.join())
    used.add(id)
    need(
      [bore, radius, above, below].every((n) => finite(n) && n > eps && n <= 100) && radius > bore,
      '孔径、外环或探测深度无效 ' + id,
    )
    need(
      Array.isArray(allow) &&
        allow.every((k) => k !== owner && owners.has(k)) &&
        allow.length < owners.size - 1,
      '固定件清单无效 ' + id,
    )
    const [x, y] = xy
    const row: HoleReview = { id, xy, bore, radius, above, below, allow, front: [], back: [], through: [] }
    // Leave a tolerance for edge tessellation and plated bevels. Check the
    // actual material around the bore to reject an off-board registration.
    const blocked = overlap(board, x, y, bore * 0.94, back + eps, front - eps)
    const ring = bore + Math.min(0.35, (radius - bore) * 0.7)
    let rim = 0
    for (let i = 0; i < 16; i++) {
      const t = (i * Math.PI) / 8
      if (stockAt(board, x + Math.cos(t) * ring, y + Math.sin(t) * ring, front, back)) rim++
    }
    row.rim = rim
    row.open = !blocked
    if (blocked || rim < 16)
      issues.push(id + ' · PCB ' + (blocked ? '孔内有实体' : '缺孔壁或标注偏移 ' + rim + '/16'))
    for (const p of parts) {
      if (p === board || allow.includes(p.id) || films.includes(p.id)) continue
      if (overlap(p, x, y, bore - eps, back + eps, front - eps)) row.through.push(p.id)
      if (overlap(p, x, y, radius - eps, front - eps, front + above - eps)) row.front.push(p.id)
      if (overlap(p, x, y, radius - eps, back - below + eps, back + eps)) row.back.push(p.id)
    }
    for (const [key, label] of [
      ['through', '孔内'],
      ['front', '正面'],
      ['back', '背面'],
    ] as const)
      if (row[key].length) issues.push(id + ' · ' + label + ' ' + row[key].join('、'))
    rows.push(row)
  }
  return {
    source,
    owner,
    front,
    back,
    shift,
    films,
    model: sha(bytes),
    annotations: sha(JSON.stringify(spec)),
    parts: parts.length,
    rows,
    issues,
    ok: !issues.length,
  }
}

// The station sidecar is private. Always evaluate the exact bytes to be
// published, including when a tool calls release without using ps-publish.
export async function inspectPCB(dir: string, p: { category: string }, bytes: Buffer) {
  const path = resolve(dir, 'pcb-keepouts.json')
  if (!existsSync(path)) {
    if (['board', 'gpu', 'aic'].includes(p.category))
      throw Error('缺少 pcb-keepouts.json。请先配准安装孔并检查双面禁区。')
    return
  }
  return auditPCB(bytes, JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')))
}
