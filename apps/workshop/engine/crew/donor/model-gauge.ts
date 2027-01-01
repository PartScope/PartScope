import type { Vector, XY } from '../../project-types.ts'
import type { DonorPlan, DonorOriginal } from './model-plan.ts'
// Physical remeasurement uses the binary GLB, not the placement rows.
// Axial rays in board coordinates can cross either face of a triangle.
import type { Mesh, Node } from '@gltf-transform/core'
import type { Transmission, IOR } from '@gltf-transform/extensions'
import { at, axes } from '../../coordinates.ts'
import { Matrix4, Vector3 } from 'three'
import { hash, need, requireValue, round, sha } from '../../util.ts'
import { readGLB } from '../../stock/shape.ts'
import { installedEdge } from '../prefab/geometry-edge.ts'
import { measureRims } from '../prefab/geometry-rim.ts'
import { donorBoardId } from './model-plan.ts'

type Body = DonorPlan['added'][number]
type Measured = ReturnType<typeof dataFor>
type Contact = { x: number; y: number; area: number }
const digest = (a: ArrayBufferView | null | undefined) =>
  a ? sha(Buffer.from(a.buffer, a.byteOffset, a.byteLength)) : null
const near = (a: number, b: number, e = 0.004) => Number.isFinite(a) && Math.abs(a - b) <= e
const boardNodes = new Set([donorBoardId, 'EDGE_PCB', 'EDGE_LEFT', 'EDGE_RIGHT'])
const columns = [-1, 0, 1]
function meshKey(mesh: Mesh | null) {
  need(mesh, 'Missing stock mesh')
  return hash(
    mesh.listPrimitives().map((p) => {
      const m = p.getMaterial(),
        tex = m?.getBaseColorTexture()
      return [
        p
          .listSemantics()
          .sort()
          .map((n) => [n, digest(p.getAttribute(n)?.getArray())]),
        digest(p.getIndices()?.getArray()),
        m?.getBaseColorFactor(),
        m?.getMetallicFactor(),
        m?.getRoughnessFactor(),
        digest(tex?.getImage()),
        digest(m?.getNormalTexture()?.getImage()),
        digest(m?.getMetallicRoughnessTexture()?.getImage()),
        m?.getExtension<Transmission>('KHR_materials_transmission')?.getTransmissionFactor(),
        m?.getExtension<IOR>('KHR_materials_ior')?.getIOR(),
      ]
    }),
  )
}
export function dataFor(node: Node | undefined, [w, h]: Vector | XY) {
  need(node, 'Missing mesh node')
  const id = node.getName(),
    matrix = new Matrix4().fromArray(node.getWorldMatrix()),
    mesh = node.getMesh()
  need(
    mesh &&
      node.listChildren().length === 0 &&
      near(matrix.determinant(), 1, 1e-7) &&
      node.getScale().every((n) => near(n, 1, 1e-9)),
    '只能使用不缩放的独立实体 ' + id,
  )
  const points: { a: Float64Array; index: ArrayLike<number> | null | undefined; n: number }[] = []
  const low: Vector = [Infinity, Infinity, Infinity],
    high: Vector = [-Infinity, -Infinity, -Infinity]
  const t = new Vector3()
  let count = 0
  for (const s of mesh.listPrimitives()) {
    const source = requireValue(s.getAttribute('POSITION')?.getArray(), 'Missing mesh positions'),
      index = s.getIndices()?.getArray()
    const a = new Float64Array(source.length)
    for (let i = 0; i < source.length; i += 3) {
      t.fromArray(source, i).applyMatrix4(matrix)
      a[i] = t.x * 1000 + w / 2
      a[i + 1] = h / 2 - t.y * 1000
      a[i + 2] = t.z * 1000
      for (const j of axes) {
        low[j] = Math.min(low[j], at(a, i + j))
        high[j] = Math.max(high[j], at(a, i + j))
      }
    }
    const n = index?.length || a.length / 3
    need(n > 0 && n % 3 === 0, '三角形不完整 ' + id)
    count += n / 3
    points.push({ a, index, n })
  }
  return { node, id, matrix, points, low, high, count }
}
function ray(item: Measured, x: number, y: number): XY | undefined {
  if (x < item.low[0] || x > item.high[0] || y < item.low[1] || y > item.high[1]) return
  let lo = Infinity,
    hi = -Infinity
  for (const { a, index, n } of item.points)
    for (let k = 0; k < n; k += 3) {
      const i = (index ? at(index, k) : k) * 3,
        j = (index ? at(index, k + 1) : k + 1) * 3,
        l = (index ? at(index, k + 2) : k + 2) * 3
      const X = x - at(a, i),
        Y = y - at(a, i + 1),
        u = at(a, j) - at(a, i),
        v = at(a, j + 1) - at(a, i + 1),
        p = at(a, l) - at(a, i),
        q = at(a, l + 1) - at(a, i + 1),
        det = u * q - p * v
      if (Math.abs(det) < 1e-11) continue
      const b = (X * q - Y * p) / det,
        c = (Y * u - X * v) / det
      if (b < -1e-8 || c < -1e-8 || b + c > 1.00000001) continue
      const z = at(a, i + 2) + b * (at(a, j + 2) - at(a, i + 2)) + c * (at(a, l + 2) - at(a, i + 2))
      if (z < lo) lo = z
      if (z > hi) hi = z
    }
  if (lo <= hi) return [lo, hi]
}
// Discover actual contact facets on the mounting side. A uniform grid can
// miss the narrow metal bands of a long MLCC or a leadless resistor.
function seatedTips(q: Measured, p: Body, c: number, s: number) {
  const ends: [Contact | null, Contact | null] = [null, null]
  for (const { a, index, n } of q.points)
    for (let k = 0; k < n; k += 3) {
      const i = (index ? at(index, k) : k) * 3,
        j = (index ? at(index, k + 1) : k + 1) * 3,
        l = (index ? at(index, k + 2) : k + 2) * 3
      if ([i, j, l].some((t) => !near(at(a, t + 2), q.high[2], 0.001))) continue
      const x = (at(a, i) + at(a, j) + at(a, l)) / 3,
        y = (at(a, i + 1) + at(a, j + 1) + at(a, l + 1)) / 3
      const dx = x - p.x,
        dy = y - p.y
      const along = p.w >= p.h ? (c * dx + s * dy) / p.w : (c * dy - s * dx) / p.h
      if (Math.abs(along) < 0.21) continue
      const slot = along < 0 ? 0 : 1
      const area = Math.abs(
        (at(a, j) - at(a, i)) * (at(a, l + 1) - at(a, i + 1)) -
          (at(a, j + 1) - at(a, i + 1)) * (at(a, l) - at(a, i)),
      )
      if (area > 1e-9 && (!ends[slot] || area > ends[slot].area)) ends[slot] = { x, y, area }
    }
  return ends.filter((v) => v !== null)
}
export function match(node: Node | undefined, origin: Node | undefined) {
  need(node, 'Missing assembly node')
  need(
    !!origin &&
      meshKey(node.getMesh()) === meshKey(origin.getMesh()) &&
      node.getWorldMatrix().every((v, i) => near(v, at(origin.getWorldMatrix(), i), 1e-9)),
    '外观复用节点被改写 ' + node.getName(),
  )
}
function mounted(p: Body, q: Measured, part: string, base: DonorPlan['frame']) {
  const a = (p.angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  // Row-major view of Rz(-a)Ry(pi), stored in column-major glTF order.
  const expect = [
    -c,
    s,
    0,
    0,
    s,
    c,
    0,
    0,
    0,
    0,
    -1,
    0,
    (p.x - base.size[0] / 2) * 0.001,
    (base.size[1] / 2 - p.y) * 0.001,
    p.z * 0.001,
    1,
  ]
  const extras = q.node.getExtras()
  need(
    q.matrix.elements.every((v, i) => near(v, at(expect, i), 1e-8)),
    '参照落位或朝向变化 ' + p.id,
  )
  need(
    extras.stockVersion === p.source.stockKey &&
      extras.stockModel === p.source.stockModel &&
      part === meshKey(q.node.getMesh()),
    '公共件网格、材质或库版本变化 ' + p.id,
  )
  need(near(q.high[2], base.seatZ) && near(q.low[2], base.seatZ - p.d), '背面封装未在实际贴装面落座 ' + p.id)
}
export async function gaugeDonor(
  bytes: Buffer,
  original: DonorOriginal,
  plan: DonorPlan,
  signal?: AbortSignal,
) {
  const { bp, mechanics } = original,
    { frame: f, holes, added, parts } = plan
  const { scene } = await readGLB(bytes)
  const { scene: earlier } = await readGLB(original.bytes)
  const known = new Map(earlier.listChildren().map((n) => [n.getName(), n]))
  const nodes = scene.listChildren()
  const lookup = new Map(nodes.map((n) => [n.getName(), dataFor(n, bp.size)]))
  need(lookup.size === nodes.length && lookup.size === parts.length, '输出节点清单与原始分件不一致')
  let triangles = 0
  for (const p of parts) {
    const q = requireValue(lookup.get(p.id), '缺少完整实体 ' + p.id)
    const props = q.node.getExtras()
    need(props.partscopeId === p.id, '标识不一致 ' + p.id)
    if (p.source?.kind?.startsWith('donor')) {
      need(
        hash(props.source) === hash(p.source) &&
          p.source.level === 'inferred' &&
          !('marking' in p && p.marking),
        '来源或推断范围不一致 ' + p.id,
      )
    } else match(q.node, known.get(p.id))
    triangles += q.count
  }
  need(triangles < 2500000, '装配三角形超出预览安全限额')
  const keys = new Map<string, string>()
  for (const [code, asset] of plan.models) {
    signal?.throwIfAborted()
    const raw = (await readGLB(asset)).scene.listChildren(),
      node = raw[0]
    need(
      node &&
        raw.length === 1 &&
        !node.listChildren().length &&
        node.getMesh() &&
        node.getMatrix().every((v, i) => near(v, i % 5 === 0 ? 1 : 0, 1e-9)),
      '公共件原点或根变换异常',
    )
    keys.set(code, meshKey(node.getMesh()))
  }
  const all = [...lookup.values()],
    boards = all.filter((q) => boardNodes.has(q.id))
  let rays = 0
  function cast(items: Measured[], x: number, y: number) {
    rays++
    return items.flatMap((q) => {
      const z = ray(q, x, y)
      return z ? [{ id: q.id, z }] : []
    })
  }
  const probes: { id: string; at: XY; radius: number; rays: number }[] = []
  for (const z of holes) {
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12,
        dx = Math.cos(a),
        dy = Math.sin(a)
      for (const r of i ? [0.91 * z.r] : [0, 0.91 * z.r]) {
        const blocked = cast(all, z.x + r * dx, z.y + r * dy)
        need(!blocked.length, '固定孔被遮挡 ' + z.id + ' / ' + blocked.map((q) => q.id).join(', '))
      }
      const ring = cast(boards, z.x + (z.r + 0.045) * dx, z.y + (z.r + 0.045) * dy)
      need(
        ring.length === 1 && ring[0]?.id === 'EDGE_PCB' && near(ring[0].z[1], f.z + f.thickness / 2),
        '固定孔外缘未落在板边 ' + z.id,
      )
    }
    probes.push({ id: z.id, at: [z.x, z.y], radius: z.r, rays: 49 })
  }
  const start = rays,
    joins: string[] = []
  for (const row of requireValue(bp.rims, 'Missing checked board rims')) {
    const { join, sign, points, seam } = row.geometry
    const index = points.findIndex(
      ([x, y]) => near(y, join, 0.00001) && near(x, seam[sign > 0 ? 1 : 0], 0.00001),
    )
    const step = near(at(points, (index + 1) % points.length)[1], join, 0.00001) ? -1 : 1
    const n = points.length
    for (let i = 0; i < n; i++) {
      const a = at(points, (index + step * i + n) % n),
        b = at(points, (index + step * (i + 1) + n) % n)
      if (b[1] >= a[1] - 0.001) break
      for (const ratio of [0.17, 0.5, 0.83]) {
        const x = a[0] + ratio * (b[0] - a[0]),
          y = a[1] + ratio * (b[1] - a[1])
        for (const d of [-1, 1]) {
          const r = cast(boards, x + sign * d * 0.007, y)
          const owner = d < 0 ? row.owner : donorBoardId
          need(
            r.length === 1 &&
              r[0]?.id === owner &&
              near(r[0].z[0], f.seatZ) &&
              near(r[0].z[1], f.z + f.thickness / 2),
            '板耳与参照板内缘存在错位 ' + owner + ' @ ' + [round(x, 4), round(y, 4)],
          )
        }
      }
      if (near(b[1], f.top, 0.05)) break
    }
    joins.push(row.owner)
  }
  for (const ratio of [0.12, 0.28, 0.51, 0.68, 0.86]) {
    const x = f.left + f.pcbWidth * ratio
    for (const d of [-1, 1]) {
      const r = cast(boards, x, f.rimBottom + 0.008 * d)
      need(
        r.length === 1 && r[0]?.id === (d < 0 ? donorBoardId : 'EDGE_PCB') && near(r[0].z[0], f.seatZ),
        '下沿与板体接缝未闭合',
      )
    }
  }
  const seamRays = rays - start
  const placements: {
    id: string
    key: string
    sha: string
    center: Vector
    angle: number
    seatZ: number
    rays: number
    foot: number
    seat: number
    tips: number
    gap: number
  }[] = []
  for (const p of added) {
    signal?.throwIfAborted()
    const q = requireValue(lookup.get(p.id), 'Missing body'),
      source = p.source
    mounted(p, q, requireValue(keys.get(source.stockModel), 'Missing stock model'), f)
    const angle = (p.angle * Math.PI) / 180,
      c = Math.cos(angle),
      s = Math.sin(angle)
    let foot = 0,
      seat = 0,
      clearance = 0
    const before = rays
    const ends = seatedTips(q, p, c, s)
    const samples: { x: number; y: number; area?: number }[] = [...ends]
    for (const i of columns)
      for (const j of columns) {
        const u = p.w * 0.39 * i,
          v = p.h * 0.33 * j
        samples.push({ x: p.x + c * u - s * v, y: p.y + s * u + c * v })
      }
    let tips = 0
    for (const { x, y, area } of samples) {
      const item = cast([q], x, y)[0]
      if (!item) continue
      foot++
      const hit = cast(boards, x, y)
      need(
        hit.length && hit.every((b) => near(b.z[0], f.seatZ)),
        '封装部分悬空或覆盖开孔 ' + p.id + ' @ ' + [round(x, 4), round(y, 4)],
      )
      const distance = at(hit, 0).z[0] - item.z[1]
      need(distance >= -0.002, '封装穿入基板 ' + p.id)
      if (distance <= 0.006) {
        seat++
        if (area) tips++
      } else clearance = Math.max(clearance, distance)
    }
    need(foot > 0 && seat > 0, '未测得公共件足面到基板接触 ' + p.id)
    if (['resistor', 'capacitor', 'passive'].includes(source.category))
      need(tips === 2, '双端件的两侧焊端均须实测落座 ' + p.id)
    placements.push({
      id: p.id,
      key: source.stockKey,
      sha: source.stockModel,
      center: [p.x, p.y, p.z],
      angle: p.angle,
      seatZ: round(q.high[2], 6),
      rays: rays - before,
      foot,
      seat,
      tips,
      gap: round(clearance, 5),
    })
  }
  const edge = await installedEdge(
    bytes,
    bp,
    requireValue(
      bp.parts.find((p) => p.id === 'EDGE'),
      'Missing edge',
    ),
    mechanics,
  )
  // The original ears' opposite-face visibility checks are not substituted
  // for seating probes. These additional tests apply to the full assembly.
  const rims = await measureRims(bytes, bp, bp.parts)
  need(
    edge.contacts === 288 && 'physical' in edge && edge.physical?.key?.measured && rims.length === 2,
    '卡边或板耳量规未完成',
  )
  rays += edge.rays + rims.reduce((n, q) => n + q.rays, 0)
  return {
    schema: 'PartScope/donor-model-gauge/1',
    original: sha(original.bytes),
    asset: sha(bytes),
    parts: parts.length,
    triangles,
    rays,
    seamRays,
    joins,
    probes,
    placements,
    contacts: edge.contacts,
    banks: edge.observer,
    edge: hash(edge),
    rim: hash(rims),
    modelShapes: hash([...keys]),
  }
}
