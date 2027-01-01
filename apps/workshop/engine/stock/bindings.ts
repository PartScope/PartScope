import type { Project, BomPart, ProjectChange, StockPlacement, StockLock, Vector } from '../project-types.ts'
// Locked instances live in project revisions, never in the replaceable model cache.
// XYZ are glTF bounding box centres in work-order mm, clockwise around front +Z.
// A back-side package is flipped around local X before its clockwise turn.
import type { Library } from '../library.ts'
import { z } from 'zod'
import { at, vector } from '../coordinates.ts'
import { Matrix4, Vector3, Quaternion } from 'three'
import { hash, need, requireValue, num, oneOf, round, text } from '../util.ts'
import { storedModel, compatibleSize } from './registry.ts'
import { arrays } from './shape.ts'
import { readHeader } from '../glb.ts'
const stamp = ({ id, x, y, z, w, h, d, angle, side, physical, ref, parent }: BomPart) =>
  hash({ id, x, y, z, w, h, d, angle, side, physical, ref, parent })
const coord = (v: number | undefined) => round(num(v, '模型坐标'), 6)
const coords = (q: Partial<StockPlacement>): Vector => [coord(q.x), coord(q.y), coord(q.z)]
const wrap = (a: number) => round(((a % 360) + 360) % 360, 5)
const rot = (q: Pick<StockPlacement, 'angle' | 'side' | 'flip'>): [number, number, number] => {
  const a = (q.angle * Math.PI) / 180
  return [Math.cos(a), Math.sin(a), (q.flip ?? q.side === 'back') ? -1 : 1]
}
function checkRef(doc: Project, lib: Library, part: BomPart, r: StockLock) {
  if (!part.ref || doc.board.mode !== 'bound') return
  const source = doc.sources.find((s) => s.id === doc.board.source)
  need(source?.board && !source.quarantine, '请先核对点位图')
  const pt = lib.board(source).parts.find((v) => v.ref === part.ref)
  need(pt && !pt.dnp, '找不到实体位号，或此位置禁止装配')
  need(pt.side === part.side, '装配面与点位不符')
  if (r.pins && pt.pins?.length) need(pt.pins.length === r.pins, '针数与点位图不符')
}
function lock(r: StockLock) {
  const {
    key,
    footprint,
    license,
    size,
    datum,
    model,
    original,
    credit,
    url,
    source,
    revision,
    origin,
    pins,
    pitch,
  } = r
  return {
    key,
    footprint,
    license,
    size,
    datum,
    model,
    original,
    credit,
    url,
    source,
    revision,
    origin,
    pins,
    pitch,
  }
}
const placementRows = z.array(
  z
    .object({
      owner: z.string(),
      instance: z.string().optional(),
      key: z.string(),
      x: z.number(),
      y: z.number(),
      z: z.number(),
      angle: z.number(),
      side: z.string(),
      flip: z.boolean().optional(),
      note: z.string().default(''),
    })
    .transform((row) => ({ ...row, instance: row.instance ?? row.owner })),
)
export function placements(
  lib: Pick<Library, 'data'>,
  doc: { stock?: { placements: string } },
): StockPlacement[] {
  return doc.stock ? placementRows.parse(lib.data(doc.stock.placements)) : []
}
export function bindEntries(lib: Library, doc: Project, input: ProjectChange['entries']) {
  need(Array.isArray(input) && input.length <= 30000, '清单需为实例数组，最多 30000 项')
  if (!input.length) {
    delete doc.stock
    return
  }
  const parts = new Map(doc.bom.parts.filter((p) => p.physical).map((p) => [p.id, p]))
  const locks = new Map<string, StockLock>(),
    owners = new Map<string, { id: string; pose: string }>(),
    ids = new Set<string>(),
    locations = new Set<string>()
  const rows = input
    .map((entry) => {
      const { owner, key } = entry
      const p = requireValue(parts.get(owner), '没有对应实体 ' + owner)
      const instance = text(entry.instance || owner, '模型实例编号', 112, true)
      need(
        /^[A-Za-z0-9_#.\-+]+$/.test(instance) && !ids.has(instance),
        '实例编号不可重复或包含路径 ' + instance,
      )
      ids.add(instance)
      need(typeof key === 'string' && key.length < 190, '缺少模型版本')
      let r = locks.get(key)
      if (!r) {
        r = lock(storedModel(lib, key))
        locks.set(key, r)
      }
      if (!owners.has(owner)) owners.set(owner, { id: owner, pose: stamp(p) })
      checkRef(doc, lib, p, r)
      const side = oneOf(entry.side || p.side, ['front', 'back'], '安装面')
      need(side === p.side, '安装面与宿主不符 ' + owner)
      need(entry.flip === undefined || typeof entry.flip === 'boolean', '局部 X 轴翻转标记必须为布尔值')
      const angle = wrap(num(entry.angle ?? p.angle, '朝向'))
      const [x, y, z] = coords(entry)
      const position = [side, x, y, z].join('/')
      need(!locations.has(position), '存在中心重合的器件 ' + owner)
      locations.add(position)
      const [cx, sx] = rot(p),
        da = ((angle - p.angle) * Math.PI) / 180
      const w = Math.abs(Math.cos(da)),
        h = Math.abs(Math.sin(da))
      const dx = (x - p.x) * cx + (y - p.y) * sx,
        dy = (y - p.y) * cx - (x - p.x) * sx
      need(r.size.length === 3, '缺少模型尺寸')
      const [rw, rh, rd] = vector(r.size)
      need(
        Math.abs(dx) * 2 + w * rw + h * rh <= p.w + 0.1 &&
          Math.abs(dy) * 2 + h * rw + w * rh <= p.h + 0.1 &&
          Math.abs(z - p.z) * 2 + rd <= p.d + 0.1,
        '所选封装超出零件包络 ' + owner,
        422,
        'STOCK_FIT',
      )
      return {
        owner,
        instance,
        key,
        x,
        y,
        z,
        side,
        angle,
        ...(entry.flip !== undefined ? { flip: entry.flip } : {}),
        note: text(entry.note, '装配依据', 300, true),
      }
    })
    .sort((a, b) => a.instance.localeCompare(b.instance, 'en'))
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id, 'en')
  const refs = {
    format: 'PartScope/stock-lock/1',
    placements: lib.putJSON(rows),
    count: rows.length,
    owners: [...owners.values()].sort(byId),
    locks: [...locks.values()].sort((a, b) => a.key.localeCompare(b.key, 'en')),
  }
  doc.stock = { ...refs, digest: hash(refs) }
}
export function bindOne(lib: Library, doc: Project, p: ProjectChange) {
  const part = requireValue(
    doc.bom.parts.find((q) => q.id === p.owner && q.physical),
    '请指定存在的实体',
  )
  const entries = placements(lib, doc)
  need(
    !entries.some((e) => e.owner === part.id),
    '此零件已经有关联。请先在工坊核对原版本。',
    409,
    'ALREADY_BOUND',
  )
  const q = storedModel(lib, requireValue(p.key, '缺少模型版本'))
  const turn = oneOf(p.turn ?? 0, [0, 90, 180, 270], '旋转角')
  need(compatibleSize(part, q, turn).ok, '模型尺寸和零件不匹配，不自动缩放或更改零件位置', 422, 'STOCK_FIT')
  bindEntries(lib, doc, [
    ...entries,
    {
      owner: part.id,
      instance: part.id,
      key: q.key,
      x: part.x,
      y: part.y,
      z: part.z,
      side: part.side,
      angle: part.angle + turn,
      note: p.note,
    },
  ])
}
export function unbind(lib: Library, doc: Project, p: ProjectChange) {
  const rows = placements(lib, doc)
  const keep = rows.filter((q) => q.owner !== p.owner)
  need(keep.length !== rows.length, '尚未关联模型')
  bindEntries(lib, doc, keep)
}
export function stockProblems(lib: Library, doc: Project) {
  if (!doc.stock) return []
  const { digest, ...refs } = doc.stock
  const list: string[] = []
  if (hash(refs) !== digest) return ['公共模型锁定清单校验失败']
  const parts = new Map(doc.bom.parts.filter((p) => p.physical).map((p) => [p.id, p]))
  for (const o of refs.owners) {
    const p = parts.get(o.id)
    if (!p || stamp(p) !== o.pose) list.push(o.id + ' 的尺寸、位置或装配面已更改')
  }
  for (const item of refs.locks) {
    try {
      const r = storedModel(lib, item.key, false)
      if (hash(lock(r)) !== hash(item)) list.push(item.key + ' 与锁定记录不同')
    } catch {
      list.push(item.key + ' 库记录缺失或损坏')
    }
  }
  return list
}
// Sample triangles from every material of every instance. This is an independent
// geometric witness, not a check on the filenames or a comparison of two AABBs.
export async function verifyStock(lib: Library, doc: Project, bytes: Buffer) {
  const problems = stockProblems(lib, doc)
  need(!problems.length, problems[0] || '模型锁定失效', 409, 'STALE')
  need(doc.stock, '公共件锁定信息缺失')
  const expected = new Map<string, Map<string, { x: number; y: number; z: number; instance: string }>>(),
    sets = new Map<string, Vector[]>()
  const rows = placements(lib, doc)
  const { width, height } = doc.identity
  for (const item of doc.stock.locks) {
    const groups = await arrays(lib.get(item.model))
    const samples: Vector[] = []
    for (const g of groups) {
      const n = g.i.length / 3,
        take = Math.min(16, n)
      for (let j = 0; j < take; j++) {
        const face = Math.floor(((n - 1) * j) / Math.max(1, take - 1)) * 3
        for (let k = 0; k < 3; k++) {
          const a = at(g.i, face + k) * 3
          samples.push(vector(g.p, a))
        }
      }
    }
    sets.set(item.key, samples)
  }
  const cell = (x: number, y: number, z: number) =>
    [Math.round(x * 100), Math.round(y * 100), Math.round(z * 100)].join('/')
  let samples = 0
  for (const q of rows) {
    let group = expected.get(q.owner)
    if (!group) {
      group = new Map()
      expected.set(q.owner, group)
    }
    const [c, s, b] = rot(q)
    for (const [u, v, w] of requireValue(sets.get(q.key), '公共模型版本缺失')) {
      const x = q.x - width / 2 + u * c + v * b * s,
        y = height / 2 - q.y - u * s + v * b * c,
        z = q.z + b * w
      const k = cell(x, y, z)
      if (!group.has(k)) {
        group.set(k, { x, y, z, instance: q.instance })
        samples++
      }
    }
  }
  const { desc: g, bin } = readHeader(bytes)
  const owners = new Set(doc.bom.parts.filter((v) => v.physical).map((p) => p.id))
  const v = new Vector3()
  const seen = new Map<string, Map<string, Vector>>()
  function walk(idx: number, world: Matrix4, scope = '') {
    const node = requireValue(g.nodes?.[idx], 'Missing node'),
      tag = node.extras?.partscopeId
    const name = typeof tag === 'string' && tag ? tag : (node.name ?? '')
    const owner = owners.has(name) ? name : scope
    const local = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
          new Vector3(...(node.translation || [0, 0, 0])),
          new Quaternion(...(node.rotation || [0, 0, 0, 1])),
          new Vector3(...(node.scale || [1, 1, 1])),
        )
    const xf = world.clone().multiply(local)
    const group = expected.get(owner)
    if (group && node.mesh != null) {
      let points = seen.get(owner)
      if (!points) {
        points = new Map()
        seen.set(owner, points)
      }
      for (const prim of requireValue(g.meshes?.[node.mesh], 'Missing mesh').primitives) {
        need(prim.attributes.POSITION != null, 'Missing position')
        const a = requireValue(g.accessors?.[prim.attributes.POSITION], 'Missing accessor')
        need(a.bufferView != null, 'Missing position buffer')
        const view = requireValue(g.bufferViews?.[a.bufferView], 'Missing buffer view')
        const start = bin + (view.byteOffset || 0) + (a.byteOffset || 0),
          stride = view.byteStride || 12
        for (let j = 0; j < a.count; j++) {
          const m = start + j * stride
          v.set(bytes.readFloatLE(m), bytes.readFloatLE(m + 4), bytes.readFloatLE(m + 8))
            .applyMatrix4(xf)
            .multiplyScalar(1000)
          const k = cell(v.x, v.y, v.z)
          if (!points.has(k)) points.set(k, [v.x, v.y, v.z])
        }
      }
    }
    for (const i of node.children || []) walk(i, xf, owner)
  }
  for (const i of requireValue(g.scenes?.[g.scene ?? 0]?.nodes, 'Missing scene roots')) walk(i, new Matrix4())
  const failures = new Set<string>()
  for (const [owner, group] of expected) {
    const points = seen.get(owner)
    need(points, '模型未包含公共件宿主 ' + owner, 422, 'STOCK_MISSING')
    for (const [k, q] of group) {
      if (points.has(k)) continue
      const close = (dx: number, dy: number, dz: number) => {
        const p = points.get(cell(q.x + dx, q.y + dy, q.z + dz))
        return !!p && Math.hypot(p[0] - q.x, p[1] - q.y, p[2] - q.z) < 0.014
      }
      if (
        ![-0.01, 0, 0.01].some((x) =>
          [-0.01, 0, 0.01].some((y) => [-0.01, 0, 0.01].some((z) => close(x, y, z))),
        )
      )
        failures.add(q.instance)
    }
  }
  need(
    !failures.size,
    '公共件实际几何与锁定版本或位置不一致 ' + [...failures].slice(0, 6).join('、'),
    422,
    'STOCK_MISMATCH',
  )
  return { digest: doc.stock.digest, samples, instances: rows.length, method: 'material-vertices/1' }
}
