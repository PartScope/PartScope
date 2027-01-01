import { at } from '../../coordinates.ts'
import type { installedEdge } from '../prefab/geometry-edge.ts'
import type { measureRims } from '../prefab/geometry-rim.ts'
import type { GeometrySegment, GeometryHole } from '../geometry/contract.ts'
import type { AssemblyChoice, LockedGroup } from '../geometry/types.ts'
import type { BomPart, Vector, XY } from '../../project-types.ts'
import type { Board, Keepout } from './annotation-frame.ts'
// Domain-specific, non-authoring adapter. The public tool accepts no vertex,
// SKU, silk, height, position or material. These are all upstream decisions.
import { need, requireValue, hash, sha } from '../../util.ts'
import { localKey } from '../geometry/build.ts'
import { partSchema } from '../../assembly.ts'

export const donorBoardId = 'DNR_PCB'
export const donorLimits = [
  '授权样板拆解布局仅供推断。仅保留目标外观工序已复核的可见外壳、原字标和板边。',
  '未核实的另一侧、背盖、隐蔽焊球、铜层、线路、器件型号与丝印均留空，不作同型号或同批次认定。',
  '仅限独立分件预览，不能用作目标项目的正式物料、模型或签核。',
]
type ExteriorPart = Pick<
  BomPart,
  | 'id'
  | 'name'
  | 'kind'
  | 'physical'
  | 'material'
  | 'side'
  | 'x'
  | 'y'
  | 'z'
  | 'w'
  | 'h'
  | 'd'
  | 'angle'
  | 'source'
> &
  Partial<Pick<BomPart, 'marking' | 'level' | 'role'>>
type Blueprint = Omit<Parameters<typeof installedEdge>[1], 'parts'> &
  Parameters<typeof measureRims>[1] & {
    parts: ExteriorPart[]
    groups: { owner: string; segments: GeometrySegment[] }[]
    digest: string
    partial: boolean
    changed: boolean
  }
export interface DonorOriginal {
  bp: Blueprint
  bytes: Buffer
  mechanics?: Parameters<typeof installedEdge>[3]
}
interface Seat extends Board {
  face: string
  size: Vector
  pcbHeight: number
  prefab: string
  rimBottom: number
  topEvidence?: { limit: string }
}
interface Placement extends Pick<
  ExteriorPart,
  'id' | 'name' | 'kind' | 'material' | 'side' | 'x' | 'y' | 'z' | 'w' | 'h' | 'd' | 'angle'
> {
  category: string
  level: string
  proof: string
  sourceHash: string
  sourceBox: number[]
  seatZ: number
  zBasis: string
  stockKey: string
  stockModel: string
  detail?: string
  package?: string
}
type LockedModel = { key: string; model: string; size: number[] }
export interface DonorStock {
  frame: Seat
  parts: Placement[]
  zones: Keepout[]
  level: string
  proof: string
  annotation: string
  locks: LockedModel[]
  bytes: Map<string, Buffer>
  missing: string[]
}
type DonorRef = { kind: string; level: string; id: string; hash: string; annotation: string; stock: string }
type Body = Pick<Placement, 'id' | 'angle' | 'w' | 'h' | 'x' | 'y'>
type Rectangle = ReturnType<typeof rectangle>
export type DonorPlan = ReturnType<typeof donorPlan>
const finite = Number.isFinite
const close = (a: number, b: number, e = 0.002) => finite(a) && finite(b) && Math.abs(a - b) < e
const geometry = (a: Placement, b: number) =>
  [a.x, a.y, a.z, a.w, a.h, a.d, a.angle].every(finite) && [a.w, a.h, a.d].every((v) => v > 0 && v < b)
const partsOf = (bp: Blueprint, id: string) =>
  requireValue(
    bp.parts.find((p) => p.id === id),
    '缺少既有外观件 ' + id,
  )
const category = (p: Placement | Keepout) => p.category || ('package' in p && p.package) || p.kind
const rot = (t: number) => (((t + 180) % 360) + 360) % 360
const bodyId = (id: string) => 'DNR_' + id
const edgeId = 'EDGE_PCB'
function proofOf(stock: DonorStock, record: Placement | Keepout, kind = 'donor') {
  return {
    kind,
    level: 'inferred',
    id: record.proof,
    hash: record.sourceHash,
    annotation: stock.annotation,
    stock: stock.proof,
    box: record.sourceBox,
    detail: 'detail' in record ? record.detail : undefined,
    category: category(record),
    record: record.id,
    stockKey: 'stockKey' in record ? record.stockKey : undefined,
    stockModel: 'stockModel' in record ? record.stockModel : undefined,
  }
}
function sides(bp: Blueprint, f: Seat) {
  // Retain each measured inner edge, including any short diagonal at the
  // insertion shoulder. A flat bounding rectangle here would fill the slots.
  return ['EDGE_LEFT', 'EDGE_RIGHT'].map((id, side) => {
    const rim = requireValue(
      bp.rims?.find((q) => q.owner === id),
      '缺少实测板耳 ' + id,
    )
    const { points, join, seam, sign, outer } = rim.geometry
    need(
      sign === (side ? -1 : 1) && close(join, f.rimBottom) && close(outer, side ? f.right : f.left),
      '板耳与样板框架不一致 ' + id,
    )
    const near = (a: number, b: number) => Math.abs(a - b) < 0.00002
    const index = points.findIndex(([x, y]) => near(x, at(seam, 1 - side)) && near(y, join))
    need(index >= 0, '板耳缺少接缝端点 ' + id)
    const n = points.length,
      link = at(points, (index + 1) % n)
    const step = near(link[1], join) ? -1 : 1
    const seq = Array.from({ length: n }, (_, i) => at(points, (index + step * i + n) % n))
    const yMin = Math.min(...seq.map((p) => p[1]))
    need(close(yMin, f.top, 0.4), '板耳与参照上沿相差超过 0.4 mm ' + id)
    const high = seq.filter(([, y]) => y <= yMin + 0.025).sort((a, b) => sign * (b[0] - a[0]))[0]
    need(high, 'Missing upper edge')
    const inner = seq.slice(0, seq.indexOf(high) + 1)
    need(
      inner.length >= 2 &&
        inner.every(
          ([x, y]: [number, number], i) =>
            sign * (x - outer) > 0.1 && (!i || y <= at(inner, i - 1)[1] + 0.001),
        ),
      '板耳内缘存在回折，需先复核可见轮廓 ' + id,
    )
    return inner
  })
}
function plate(bp: Blueprint, f: Seat, ref: DonorRef) {
  const original = partsOf(bp, edgeId)
  const [left, right] = sides(bp, f)
  need(left && right, 'Missing board sides')
  const points = [...left, ...right.reverse()]
  const xx = points.map((p) => p[0]),
    yy = points.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xx), Math.max(...xx), Math.min(...yy), Math.max(...yy)]
  const x = (x0 + x1) / 2,
    y = (y0 + y1) / 2
  need(
    close((at(left, left.length - 1)[1] + at(right, 0)[1]) / 2, f.top, 0.08),
    '基板上沿需由两侧实测肩部共同定位',
  )
  const p = {
    id: donorBoardId,
    name: '参照 · 裸板连接段',
    material: 'mask',
    kind: 'base',
    role: 'donor-board',
    side: 'front',
    angle: 0,
    x,
    y,
    z: f.z,
    w: x1 - x0,
    h: y1 - y0,
    d: original.d,
    physical: true,
    level: 'inferred',
    source: {
      ...ref,
      category: 'board',
      detail: f.topEvidence?.limit || '基板上缘由实拍板耳定位，内部截面为推定。',
    },
    explode: [0, 0, 0] as Vector,
  }
  const color = requireValue(
    bp.groups.find((q) => q.owner === edgeId)?.segments[0],
    'Missing edge shape',
  ).finish
  return {
    p,
    segments: [
      {
        type: 'plate',
        outline: points.map(([u, v]: [number, number]): [number, number] => [u - x, v - y]),
        size: [p.w, p.h, p.d - 0.0002],
        finish: { ...color },
      },
    ] satisfies GeometrySegment[],
  }
}
function openings(bp: Blueprint, f: Seat, stock: DonorStock, ref: DonorRef) {
  const edge = partsOf(bp, edgeId)
  const { segments } = structuredClone(
    requireValue(
      bp.groups.find((g) => g.owner === edgeId),
      '卡边缺少已核轮廓',
    ),
  )
  need(
    segments.length === 1 && segments[0]?.type === 'plate' && !segments[0].holes?.length,
    '不能重复钻孔或叠加不明板边几何',
  )
  const holes = stock.zones.filter(
    (z): z is Keepout & { r: number } =>
      z.kind === 'bore' && z.category === 'hole' && typeof z.r === 'number',
  )
  need(
    holes.length === 2 && holes.some((q) => q.x < edge.x) && holes.some((q) => q.x > edge.x),
    '缺少实测的两侧基板定位孔',
  )
  const circles: GeometryHole[] = []
  const records: ReturnType<typeof proofOf>[] = []
  for (const z of holes) {
    need(
      z.level === 'inferred' &&
        z.shape === 'circle' &&
        z.proof === ref.id &&
        z.sourceHash === ref.hash &&
        z.r > 0.25 &&
        z.r <= 1.3 &&
        close(Math.min(z.x - f.left, f.right - z.x), 1.75, 0.22) &&
        close(f.bottom - z.y, 2.25, 0.22),
      '定位孔与实拍和机械定位不一致 ' + z.id,
    )
    circles.push({ kind: 'round', xy: [z.x - edge.x, z.y - edge.y], r: z.r })
    records.push(proofOf(stock, z))
    if (z.annulus) {
      const { inner, outer } = z.annulus
      need(
        close(inner, z.r, 0.03) && outer > inner + 0.04 && outer <= 1.42,
        '面环尺寸不在独立测量范围 ' + z.id,
      )
      // Only the donor-facing annulus is visible and authorized. No inferred
      // plated barrel or positive-face duplicate is introduced.
      segments.push({
        type: 'cylinder',
        size: [outer * 2, outer * 2, 0.012],
        at: [z.x - edge.x, z.y - edge.y, -edge.d / 2 - 0.0059],
        material: 'nickel',
        holes: [{ kind: 'round', r: z.r }],
      })
    }
  }
  segments[0].holes = circles
  const source = {
    ...ref,
    kind: 'donor-overlay',
    category: 'bore',
    detail: '仅在独立参照帧切除两个实测圆孔，原始预制卡边保留。',
    records,
  }
  return { p: { ...edge, source, level: 'inferred', explode: [0, 0, 0] as Vector }, segments, holes }
}

function rectangle(q: Body) {
  const t = (q.angle * Math.PI) / 180,
    U: [number, number] = [Math.cos(t), Math.sin(t)],
    V: XY = [-U[1], U[0]]
  return {
    q,
    U,
    V,
    radius: (x: number, y: number) =>
      0.5 * (Math.abs(x * U[0] + y * U[1]) * q.w + Math.abs(x * V[0] + y * V[1]) * q.h),
  }
}
function overlaps(a: Rectangle, b: Rectangle) {
  const dx = b.q.x - a.q.x,
    dy = b.q.y - a.q.y
  return [a.U, a.V, b.U, b.V].every(
    ([x, y]: [number, number]) => a.radius(x, y) + b.radius(x, y) - Math.abs(dx * x + dy * y) > 0.001,
  )
}
function touches(a: Rectangle, z: Keepout) {
  if (z.kind !== 'bore') return overlaps(a, rectangle({ ...z, angle: z.angle ?? 0 }))
  const dx = z.x - a.q.x,
    dy = z.y - a.q.y
  const gap = (axis: [number, number], size: number) =>
    Math.max(0, Math.abs(dx * axis[0] + dy * axis[1]) - size / 2)
  return (
    Math.hypot(gap(a.U, a.q.w), gap(a.V, a.q.h)) <
    (z.annulus?.outer || requireValue(z.r, 'Missing zone radius')) - 0.001
  )
}
function validateEnvelope(bp: Blueprint, stock: DonorStock) {
  const f = stock.frame,
    base = partsOf(bp, edgeId),
    edge = partsOf(bp, 'EDGE')
  need(
    !bp.changed &&
      bp.partial &&
      bp.edge?.profile === 'd5-udimm' &&
      bp.edge?.flip &&
      bp.edge.pins === 288 &&
      bp.edge.banks?.join() === '69,75' &&
      f.face === 'back' &&
      bp.digest === f.prefab,
    '当前预制版次、触点方向或参照版本不匹配',
  )
  need(
    f.size?.length === 3 &&
      bp.size.every((v, i) => close(at(f.size, i), v)) &&
      close(f.edgeX, base.x) &&
      close(f.keyX, bp.edge.key) &&
      close(f.bottom, bp.edge.bottom) &&
      close(f.z, base.z) &&
      close(f.seatZ, base.z - base.d / 2) &&
      close(f.rimBottom, base.y - base.h / 2) &&
      close(f.left, base.x - base.w / 2) &&
      close(f.right, base.x + base.w / 2) &&
      close(f.pcbWidth, base.w) &&
      close(f.top + f.pcbHeight, f.bottom, 0.025) &&
      close(edge.x, base.x) &&
      close(edge.z, base.z) &&
      close(edge.d, base.d + 0.04),
    '参照的原点、尺寸或贴装基准与预制锁件不一致',
  )
  need(
    [base, edge].every((q) => q.physical) && !bp.parts.some((p) => p.id.startsWith('DNR_')),
    '原装配存在重名或未实体化接口',
  )
  need(
    stock.zones.length <= 240 && stock.parts?.length > 0 && stock.parts.length + bp.parts.length <= 1700,
    '缺少有效供料或部件数量超限',
  )
  for (const z of stock.zones)
    need(
      z.level === 'inferred' &&
        ['bore', 'keepout'].includes(z.kind) &&
        [z.x, z.y, z.w, z.h, z.angle ?? 0].every(finite) &&
        z.w > 0 &&
        z.h > 0,
      '无效的孔或禁区 ' + z.id,
    )
}
export function donorPlan(bp: Blueprint, stock: DonorStock, gap = 16) {
  validateEnvelope(bp, stock)
  need(finite(gap) && gap >= 8 && gap <= 28, '拆分距离须在 8 到 28 mm')
  const base = partsOf(bp, edgeId),
    f = stock.frame
  const source = stock.parts[0]
  need(
    stock.level === 'inferred' && !stock.missing?.length && stock.locks.length,
    '样板装配需独立完整的推断供料锁',
  )
  need(source?.proof && /^[a-f0-9]{64}$/.test(source.sourceHash), '缺少授权布局原件')
  const ref = {
    kind: 'donor',
    level: 'inferred',
    id: source.proof,
    hash: source.sourceHash,
    annotation: stock.annotation,
    stock: stock.proof,
  }
  const solid = plate(bp, f, ref),
    drill = openings(bp, f, stock, ref)
  const groups: LockedGroup[] = [],
    choices: AssemblyChoice[] = [],
    locks = new Map<string, LockedModel>(),
    models = new Map<string, Buffer>()
  const rows: {
    key: string
    instance: string
    owner: string
    side: string
    angle: number
    x: number
    y: number
    z: number
  }[] = []
  type BodySource = ReturnType<typeof proofOf> & { stockKey: string; stockModel: string }
  const added: (ExteriorPart & {
    explode: Vector
    source: BodySource
    marking: string
    role: string
    level: string
  })[] = []
  const guard = new Set([...bp.parts.map((v) => v.id), donorBoardId])
  const spaces: Rectangle[] = []
  for (const { p, segments } of [solid, drill]) {
    const item = { owner: p.id, mode: 'custom' as const },
      choice = { item, pose: hash(p) }
    choices.push(choice)
    groups.push({
      owner: p.id,
      note: '来自预制外缘与独立样板定位的非签核推断',
      segments,
      pose: localKey({}, p, choice, segments),
    })
  }
  const userLock = new Map(stock.locks.map((q) => [q.key, q]))
  for (const q of stock.parts) {
    const id = bodyId(q.id)
    need(!guard.has(id) && partSchema.shape.id.safeParse(id).success, '参照件编号重复或不合法 ' + id)
    guard.add(id)
    need(
      q.level === 'inferred' &&
        q.proof === ref.id &&
        q.sourceHash === ref.hash &&
        q.side === 'back' &&
        q.zBasis === 'center' &&
        close(q.seatZ, f.seatZ) &&
        Array.isArray(q.sourceBox) &&
        q.sourceBox.length === 4 &&
        q.sourceBox.every(finite) &&
        at(q.sourceBox, 2) > 0 &&
        at(q.sourceBox, 3) > 0,
      '缺少独立原件、背面或定位框 ' + q.id,
    )
    const lock = requireValue(userLock.get(q.stockKey), '缺少公共库锁 ' + q.id)
    need(
      lock.model === q.stockModel &&
        Array.isArray(lock.size) &&
        lock.size.length === 3 &&
        geometry(q, 150) &&
        [q.w, q.h, q.d].every((v, i) => close(v, at(lock.size, i), 0.005)) &&
        close(q.z + q.d / 2, f.seatZ) &&
        q.z - q.d / 2 >= -bp.size[2] / 2 - 0.01,
      '公共件原尺寸、中心或落座高度不一致 ' + q.id,
    )
    if (!locks.has(lock.key)) {
      const bytes = stock.bytes.get(lock.key)
      need(Buffer.isBuffer(bytes) && sha(bytes) === lock.model, '公共件文件缺失或指纹不符 ' + lock.key)
      locks.set(lock.key, lock)
      models.set(lock.model, bytes)
    }
    const box = rectangle(q)
    need(
      q.x >= f.left &&
        q.x <= f.right &&
        q.y >= f.top &&
        q.y <= f.bottom &&
        q.x - box.radius(1, 0) >= f.left - 0.003 &&
        q.x + box.radius(1, 0) <= f.right + 0.003 &&
        q.y - box.radius(0, 1) >= f.top - 0.003 &&
        q.y + box.radius(0, 1) <= f.bottom + 0.003,
      '参照件越过板边或插接净空 ' + q.id,
    )
    for (const zone of stock.zones) need(!touches(box, zone), '参照件侵入保留区 ' + q.id + ' / ' + zone.id)
    for (const other of spaces) need(!overlaps(box, other), '授权布局包络干涉 ' + q.id + ' / ' + other.q.id)
    spaces.push(box)
    const src = { ...proofOf(stock, q), stockKey: q.stockKey, stockModel: q.stockModel }
    const p = {
      id,
      name: '参照 · ' + q.name,
      kind: q.kind,
      role: 'donor-' + category(q),
      physical: true,
      side: 'back',
      level: 'inferred',
      material: q.material,
      x: q.x,
      y: q.y,
      z: q.z,
      w: q.w,
      h: q.h,
      d: q.d,
      angle: q.angle,
      source: src,
      explode: [0, 0, -gap] as Vector,
      marking: '',
    }
    added.push(p)
    // transformOf applies Rx(180) for a back part. Rz(-θ-180)*Rx(180)
    // is exactly Rz(-θ)*Ry(180), with unit scale and no reflection.
    rows.push({
      key: lock.key,
      instance: id,
      owner: id,
      side: 'back',
      angle: rot(q.angle),
      x: q.x,
      y: q.y,
      z: q.z,
    })
    choices.push({ item: { owner: id, key: lock.key, mode: 'library' }, model: lock.model, pose: hash(p) })
  }
  const outer = bp.parts.map((p) => {
    if (p.id === base.id) return drill.p
    const pcb = p.kind === 'base' || p.id === 'EDGE'
    const explode: Vector = pcb ? [0, 0, 0] : p.kind === 'guard' ? [0, -gap * 0.72, gap] : [0, 0, gap * 1.65]
    return { ...p, explode }
  })
  const parts = [...outer, solid.p, ...added]
  return {
    parts,
    added,
    groups,
    choices,
    drill,
    solid,
    raw: [drill.p, solid.p, ...added],
    models,
    locks: [...locks.values()],
    rows,
    ref,
    holes: drill.holes,
    zones: stock.zones,
    frame: f,
    gap,
  }
}
