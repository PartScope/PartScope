import type { Node } from '@gltf-transform/core'
import type { Vector, XY } from '../../project-types.ts'
import type { UDIMMTable } from './udimm-table.ts'
import { triangle, sample, checked } from '../mesh.ts'
// Measure the GLB itself. No producer table, triangle names, reported pin
// count or cached standard check is accepted as evidence of a contact.
import { Matrix4, Vector3 } from 'three'
import { readGLB } from '../../stock/shape.ts'
import { hash, requireValue, round } from '../../util.ts'

interface LandFace {
  lo: number
  hi: number
  area: number
  vertices: [Vector, Vector, Vector]
}
interface LandGroup {
  lo: number
  hi: number
  tris: LandFace[]
}
interface RayTriangle {
  edge: boolean
  a: Vector
  ux: number
  uy: number
  vx: number
  vy: number
  area: number
  uz: number
  vz: number
}
type Basis = ReturnType<typeof basis>
type Landed = Awaited<ReturnType<typeof landedMesh>>
export interface UDIMMOptions {
  mode?: string
  face?: string
  version?: string
  envelope?: number[]
  stockAt?: number[]
  offsetZ?: number
  owner?: string
  base?: string
  height?: number
  mechanics?: UDIMMTable
}
function check(ok: unknown, why: string): asserts ok {
  requireValue(ok, why, 422, 'UDIMM_GAUGE')
}
function near(v: number, n: number, eps: number, name: string) {
  check(
    Number.isFinite(v) && Math.abs(v - n) <= eps + 1e-6,
    name + ' 实测 ' + round(v, 6) + ' mm，基准 ' + n + ' ± ' + eps + ' mm',
  )
}
const pair = (a: number[]): a is XY => Array.isArray(a) && a.length === 2 && a.every(Number.isFinite)
function label(n: Node) {
  const id = n.getExtras()?.partscopeId
  return typeof id === 'string' && id ? id : n.getName()
}
// A triangle may bridge the full mating zone while *all its vertices*
// lie outside. Intersect its projected edges with a downward half-strip
// and the actual top-radius clearance. The tolerance inside the aperture
// allows for flat polygon chords and the independent width probes below.
function obstructs(points: Vector[], other: boolean) {
  if (points.every((a) => a[1] >= 3.85)) return false
  const radius = other ? 0.75 : 0.73
  for (let j = 0; j < 3; j++) {
    const [x, y] = checked(points[j]),
      [x1, y1] = checked(points[(j + 1) % 3])
    const u = x1 - x,
      v = y1 - y
    const below = (l: number, r: number, h: number) => {
      if (Math.min(y, y1) >= h || Math.max(x, x1) < l || Math.min(x, x1) > r) return false
      if ((x >= l && x <= r && y < h) || (x1 >= l && x1 <= r && y1 < h)) return true
      if (!u) return false
      for (const t of [(l - x) / u, (r - x) / u]) if (t >= 0 && t <= 1 && y + v * t < h) return true
      return false
    }
    if (other && below(-0.01, 133.36, 2.655)) return true
    if (below(68.1 - radius, 68.1 + radius, 3.1)) return true
    const t = Math.min(1, Math.max(0, ((68.1 - x) * u + (3.1 - y) * v) / (u * u + v * v || 1)))
    if ((x + t * u - 68.1) ** 2 + (y + t * v - 3.1) ** 2 < radius ** 2) return true
  }
  return false
}
export function basis({
  mode = 'insert',
  face = 'pin1',
  version = '1.1.0',
  envelope = [133.35, 31.25],
  stockAt,
  offsetZ = 0,
  owner = 'EDGE',
  base = 'EDGE_PCB',
}: UDIMMOptions = {}) {
  check(version === '1.0.0' || version === '1.1.0', 'UDIMM 金手指的公库版本未登记')
  check(mode === 'insert' || mode === 'exposed', '仅接受独立金手指或带已测露边的工位预制件')
  check(face === 'pin1' || face === 'reverse', '卡边方向应为 pin1 或 reverse')
  check(
    pair(envelope) && envelope[0] >= 133.35 && envelope[0] < 200 && envelope[1] >= 3.9 && envelope[1] < 100,
    '外形尺寸需覆盖整条 DDR5 UDIMM 的露边',
  )
  stockAt ??= [envelope[0] / 2, envelope[1]]
  check(
    pair(stockAt) &&
      Math.min(stockAt[0], envelope[0] - stockAt[0]) >= 66.674 &&
      stockAt[1] >= 3.9 &&
      stockAt[1] <= envelope[1] + 0.0001 &&
      Number.isFinite(offsetZ) &&
      Math.abs(offsetZ) < 100,
    '板中心、机械下缘或中平面有误',
  )
  check(
    typeof owner === 'string' && owner && typeof base === 'string' && base && base !== owner,
    '金手指和基板需要独立实体编号',
  )
  return {
    mode,
    face,
    version,
    envelope,
    stockAt,
    offsetZ,
    owner,
    base,
    reverse: face === 'reverse',
    detached: mode === 'insert',
  }
}

// All positions are measured in mm in the drawing's pin-1 face. Y here
// measures UP from the deepest mating edge. Ry(pi) flips X and Z together.
export async function landedMesh(bytes: Buffer, b: Basis) {
  const { root, scene } = await readGLB(bytes)
  const nodes = scene.listChildren()
  check(
    !root.listAnimations().length &&
      root.listScenes().length === 1 &&
      nodes.length === root.listNodes().length &&
      nodes.every((n) => !n.listChildren().length),
    'DDR5 卡边需要单一场景，工位分件须平铺',
  )
  if (b.detached) check(nodes.length === 1, '独立金手指不能包含基板或其他部件')
  const owner = b.detached ? label(checked(nodes[0])) : b.owner,
    base = b.detached ? null : b.base
  check(
    nodes.filter((n) => label(n) === owner).length === 1 &&
      (!base || nodes.filter((n) => label(n) === base).length === 1),
    '缺少唯一的 ' + owner + (base ? ' 和 ' + base : '') + ' 实体',
  )
  const s = b.detached || !b.reverse ? 1 : -1
  const [cx, y0] = b.stockAt,
    [w, h] = b.envelope
  const dx = b.detached ? 0 : w / 2 - cx,
    dy = b.detached ? 1.425 : y0 - h / 2,
    dz = b.detached ? 0 : -b.offsetZ
  const bins = new Map<number, RayTriangle[]>(),
    lands: [LandFace[], LandFace[]] = [[], []],
    carrier: { min: Vector; max: Vector } = {
      min: [Infinity, Infinity, Infinity],
      max: [-Infinity, -Infinity, -Infinity],
    }
  const p = new Vector3(),
    scratch = new Vector3()
  let rays = 0
  for (const n of nodes) {
    const id = label(n),
      edge = id === owner,
      pcb = id === base
    const mesh = n.getMesh()
    check(mesh && !n.getSkin() && id, '无有效网格或含骨骼变形的装配件')
    const m = new Matrix4().fromArray(n.getWorldMatrix())
    if (edge || pcb) {
      near(m.determinant(), 1, 0.0001, id + ' 空间变换，禁止镜像缩放')
      for (let i = 0; i < 3; i++)
        near(scratch.setFromMatrixColumn(m, i).length(), 1, 0.0001, id + ' 轴向缩放')
    }
    for (const prim of mesh.listPrimitives()) {
      const material = prim.getMaterial(),
        indices = prim.getIndices()?.getArray(),
        position = prim.getAttribute('POSITION')?.getArray()
      check(
        prim.getMode() === 4 &&
          !prim.listTargets().length &&
          position?.length &&
          indices?.length &&
          indices.length % 3 === 0,
        id + ' 缺少有效静态坐标和三角面',
      )
      if (edge || pcb)
        check(
          material?.getAlphaMode() === 'OPAQUE' && material.getBaseColorFactor()[3] === 1,
          id + ' 实物不可透明',
        )
      if (edge) {
        check(material, 'Missing contact material')
        const [r, g, u] = material.getBaseColorFactor()
        check(
          material.getMetallicFactor() >= 0.52 &&
            r > u * 1.45 &&
            g > u * 1.13 &&
            !material.getBaseColorTexture() &&
            !prim.getAttribute('COLOR_0'),
          '接触件须为独立可见镀金金属面',
        )
      }
      const vertices: Vector[] = [],
        count = position.length / 3
      let low = Infinity
      for (let j = 0; j < count; j++) {
        p.fromArray(position, j * 3).applyMatrix4(m)
        const x = 66.675 + s * (p.x * 1000 + dx),
          y = p.y * 1000 + dy,
          z = s * (p.z * 1000 + dz)
        check(Number.isFinite(x + y + z), '卡边顶点无效')
        low = Math.min(low, y)
        const a: [number, number, number] = [x, y, z]
        if (pcb)
          for (const j of [0, 1, 2] as const) {
            carrier.min[j] = Math.min(a[j], carrier.min[j])
            carrier.max[j] = Math.max(a[j], carrier.max[j])
          }
        vertices.push(a)
      }
      if (!edge && !pcb && low >= 3.85) continue
      for (let i = 0; i < indices.length; i += 3) {
        const [j, k, l] = triangle(indices, i)
        const a = vertices[j],
          b1 = vertices[k],
          c = vertices[l]
        check(a && b1 && c, '卡边三角面索引失效')
        if (!edge) {
          check(
            !obstructs([a, b1, c], !pcb),
            pcb
              ? '基板键槽中心与防呆键不符，请复核一脚面与装配方向 ' + id
              : '实体侵入触点插接区或堵塞贯通键槽 ' + id,
          )
          if (!pcb) continue
        }
        const lo = Math.min(a[0], b1[0], c[0]),
          hi = Math.max(a[0], b1[0], c[0])
        check(lo >= -0.02 && hi <= 133.37, '基板或金指超出卡边长度')
        const ux = b1[0] - a[0],
          uy = b1[1] - a[1],
          vx = c[0] - a[0],
          vy = c[1] - a[1]
        const area = ux * vy - uy * vx
        if (edge) {
          const side = Math.sign(a[2])
          check(side && Math.sign(b1[2]) === side && Math.sign(c[2]) === side, '存在贯通两侧的错误金属')
          lands[side > 0 ? 0 : 1].push({ lo, hi, area, vertices: [a, b1, c] })
        }
        if (Math.abs(area) < 1e-11) continue
        const face = { edge, a, ux, uy, vx, vy, area, uz: b1[2] - a[2], vz: c[2] - a[2] }
        for (let bin = Math.floor(lo * 2); bin <= Math.floor(hi * 2); bin++) {
          const bucket = bins.get(bin)
          if (bucket) bucket.push(face)
          else bins.set(bin, [face])
        }
      }
    }
  }
  function ray(x: number, y: number, face = 1, component?: boolean) {
    rays++
    let pick: { z: number; edge: boolean; front: boolean } | undefined
    for (const t of bins.get(Math.floor(x * 2)) || []) {
      if (component != null && component !== t.edge) continue
      const dx = x - t.a[0],
        dy = y - t.a[1]
      const a = (dx * t.vy - dy * t.vx) / t.area,
        b = (t.ux * dy - t.uy * dx) / t.area
      if (a < -1e-8 || b < -1e-8 || a + b > 1.00000001) continue
      const z = t.a[2] + a * t.uz + b * t.vz
      if (!pick || face * (z - pick.z) > 0) pick = { z, edge: t.edge, front: t.area * face > 0 }
    }
    return pick
  }
  return {
    lands,
    carrier,
    ray,
    get rays() {
      return rays
    },
  }
}

function groups(triangles: LandFace[]) {
  const groups: LandGroup[] = []
  triangles.sort((a, b) => a.lo - b.lo)
  for (const tri of triangles) {
    let group = groups.at(-1)
    if (!group || tri.lo > group.hi + 0.00003) {
      group = { lo: tri.lo, hi: tri.hi, tris: [] }
      groups.push(group)
    }
    group.tris.push(tri)
    group.hi = Math.max(group.hi, tri.hi)
  }
  return groups
}
function triangleShell(group: LandGroup, face: number, pin: number) {
  // Verify welded geometric edges, both planar faces and all side walls.
  // A pasted quad or a hidden duplicate cannot count as a gold finger.
  const edges = new Map<string, XY>(),
    vertices = new Map<string, Vector>()
  let area = 0
  for (const t of group.tris) {
    const keys = t.vertices.map((a) => {
      const key = a.map((v) => Math.round(v * 1e5)).join(',')
      vertices.set(key, a)
      return key
    })
    for (let i = 0; i < 3; i++) {
      const a = checked(keys[i]),
        b = checked(keys[(i + 1) % 3]),
        key = a < b ? a + '/' + b : b + '/' + a
      check(a !== b, '退化端子面 ' + pin)
      const row: XY = edges.get(key) || [0, 0]
      row[0]++
      row[1] += a < b ? 1 : -1
      edges.set(key, row)
    }
    if (t.area * face > 1e-10) {
      check(
        t.vertices.every((p) => Math.abs(p[2] * face - 0.635) < 0.0001),
        '触点正向高度或法线错误 ' + pin,
      )
      area += Math.abs(t.area) / 2
    }
  }
  check(
    [...edges.values()].every(([n, b]) => n === 2 && b === 0),
    '端子未闭合或有重叠面 ' + pin,
  )
  return { points: [...vertices.values()], area }
}
function upper(x: number, legacy: boolean) {
  // Independent dimensions at pins 39, 51, 110 and 122. The legacy
  // calibration uses the old centre-to-centre linear transition.
  const span = legacy ? 10.2 : 9.35
  const d = Math.max(40.75 - x, x - 106.2)
  return 0.25 + 0.5 * Math.min(1, Math.max(0, 0.5 + d / span))
}
const across = (x: number) => (x <= 75 ? 3.35 + (x - 1) * 0.85 : 72.2 + (x - 76) * 0.85)
export function measureLands(mesh: Landed, b: Basis) {
  const report: { number: number; face: number; center: number; width: number; length: number }[] = [],
    side = b.reverse ? -1 : 1,
    legacy = b.version === '1.0.0'
  const gaps: number[] = [],
    pitches: number[] = []
  for (const f of [1, -1]) {
    const pads = groups(mesh.lands[f > 0 ? 0 : 1])
    check(pads.length === 144, '卡边每面应有 144 枚互不相连的金指，实测 ' + pads.length)
    let previous: number | undefined
    for (const [j, pad] of pads.entries()) {
      const n = j + 1,
        i = n + (f > 0 ? 0 : 144),
        x = (pad.lo + pad.hi) / 2,
        width = pad.hi - pad.lo
      near(x, across(n), 0.002, '端子中心 ' + i)
      near(width, 0.6, 0.002, '端子宽度 ' + i)
      if (previous != null) {
        near(x - previous, n === 76 ? 5.95 : 0.85, 0.002, '触点中心距 ' + i)
        if (n === 76) gaps.push(x - previous)
        else pitches.push(x - previous)
      }
      previous = x
      const { points, area } = triangleShell(pad, f, i)
      const max = Math.max(...points.map((p) => p[1])),
        min = Math.min(...points.map((p) => p[1]))
      near(max, 2.6, 0.002, '金指顶边 ' + i)
      const offsets: number[] = []
      for (const [l, r] of [
        [pad.lo, 1],
        [pad.hi, -1],
      ] as const) {
        const edge = points.filter((p) => Math.abs(p[0] - l) < 0.00006)
        const y = Math.min(...edge.map((p) => p[1]))
        near(y, upper(l, legacy), 0.002, '槽口导入段退让 ' + i)
        offsets.push(y)
        const chamfer = max - Math.max(...edge.map((p) => p[1]))
        near(chamfer, legacy ? 0.126 : 0.15, 0.002, '金指端部倒角 ' + i)
        const tip = points.filter((p) => Math.abs(p[1] - max) < 0.00005)
        near(Math.min(...tip.map((p) => r * (p[0] - l))), legacy ? 0.126 : 0.15, 0.002, '倒角横向尺寸 ' + i)
        const a = mesh.ray(l + r * 0.05, max - 0.05, f)
        check(!!a?.edge === legacy, '触点存在非本版圆角或倒角 ' + i)
      }
      const expected =
        0.6 * (2.6 - (sample(offsets, 0) + sample(offsets, 1)) / 2) -
        (legacy ? 2 * 0.126 ** 2 * (1 - 2.5 * Math.sin(Math.PI / 10)) : 0.15 ** 2)
      near(area, expected, 0.0003, '导电实面面积 ' + i)
      const y = (max + min) / 2
      for (const [dx, t] of [
        [0, y],
        [0.24, y],
        [-0.24, y],
        [0, max - 0.03],
        [0, Math.max(...offsets) + 0.03],
      ] as const) {
        const hit = mesh.ray(x + dx, t, f)
        check(hit?.edge && hit.front, '端子触面被遮挡或法线错误 ' + i)
        near(hit.z * f, 0.635, 0.0002, '触面高度 ' + i)
      }
      const inside = mesh.ray(x, y, -f, true)
      // With both faces present the opposite-side shot hits the other
      // terminal. Verify the plating seat from all actual support vertices.
      check(inside?.edge && inside.z * f < 0, '反面端子缺失 ' + i)
      const z = points.map((a) => a[2] * f)
      near(Math.min(...z), 0.615, 0.0002, '触点贴合面 ' + i)
      near(Math.max(...z), 0.635, 0.0002, '触点外表面 ' + i)
      for (const [dx, t] of [
        [-0.425, y],
        [0.425, y],
        [0, max + 0.05],
        [0, Math.min(...offsets) - 0.04],
      ] as const)
        check(!mesh.ray(x + dx, t, f)?.edge, '端子相邻区域出现额外金属 ' + i)
      if (!b.detached) {
        const seat = mesh.ray(x, y, f, false)
        check(seat && !seat.edge, '端子悬空 ' + i)
        near(seat.z * f, 0.615, 0.002, '端子与基板贴合 ' + i)
      }
      report.push({
        number: i,
        face: f * side,
        center: round(b.stockAt[0] + side * (x - 66.675), 5),
        width: round(width, 5),
        length: round(max - (sample(offsets, 0) + sample(offsets, 1)) / 2, 5),
      })
    }
  }
  return {
    pins: report,
    cross: round((sample(gaps, 0) + sample(gaps, 1)) / 2, 5),
    pitch: round(pitches.reduce((sum, n) => sum + n, 0) / pitches.length, 5),
  }
}
function boundary(hit: (position: number) => ReturnType<Landed['ray']>, l: number, r: number) {
  const initial = !!hit(l)
  check(initial !== !!hit(r), '装配探针未找到板边或贯通开孔')
  for (let j = 0; j < 16; j++) {
    const mid = (l + r) * 0.5
    if (!!hit(mid) === initial) l = mid
    else r = mid
  }
  return (l + r) * 0.5
}
export function measureCarrier(mesh: Landed, b: Basis) {
  const { min, max } = mesh.carrier
  near(min[0], 0, 0.002, '基板左缘')
  near(max[0], 133.35, 0.002, '基板右缘')
  near(min[1], 0, 0.002, '基板底边')
  near(min[2], -0.615, 0.002, '基板后表面')
  near(max[2], 0.615, 0.002, '基板前表面')
  check(max[1] >= 3.8999 && max[1] <= 7.9501, '预制露边截段不能替代整板')
  const board = (x: number, y: number) => mesh.ray(x, y, 1, false)
  const present = (x: number, y: number) => mesh.ray(x, y)
  const widths: number[] = [],
    centers: number[] = []
  let apex: number | undefined
  for (const y of [0.5, 1.07, 1.7, 2.33, 2.88]) {
    const l = boundary((x) => present(x, y), 67, 68.1),
      r = boundary((x) => present(x, y), 68.1, 69.2)
    near(r - l, 1.5, 0.05, '贯穿槽宽')
    near((l + r) / 2, 68.1, 0.02, '贯穿槽中心')
    widths.push(round(r - l, 4))
    centers.push((l + r) / 2)
  }
  for (const dx of [-0.58, -0.35, 0, 0.35, 0.58]) {
    const depth = boundary((y) => present(68.1 + dx, y), 2.94, Math.min(4.05, max[1] - 0.01))
    near(depth, 3.1 + Math.sqrt(0.75 ** 2 - dx ** 2), 0.012, '键位圆顶')
    if (dx === 0) apex = depth
  }
  for (const x of [
    6, 30, 35.6, 36.08, 38.65, 40.75, 45.42, 45.95, 56, 79, 101, 101.53, 106.2, 109.3, 110.87, 111.4, 127,
  ]) {
    const edge = boundary((y) => board(x, y), -0.25, 1)
    near(edge, upper(x, b.version === '1.0.0') - 0.25, 0.003, 'PCB 导入段 ' + x)
  }
  const mean = (ns: number[]) => ns.reduce((v, n) => v + n, 0) / ns.length
  return {
    height: round(max[1], 5),
    width: round(max[0] - min[0], 5),
    insertion: hash(widths),
    widths,
    measured: { x: round(mean(centers), 4), width: round(mean(widths), 4), depth: round(checked(apex), 4) },
  }
}
