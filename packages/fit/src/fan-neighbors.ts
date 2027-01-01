import { map3, dot3 as dot, cross3 as cross } from './axes.ts'
import type { FanInfo, FanContactKind, FanPairTable, Triple, HardwareProduct, RigFields } from './types.ts'
import type { Vector3, Quaternion } from 'three'
import { fanVariant } from './fan-bank.ts'
// Input center is the world-space centre of the bore pattern halfway
// through the rigid frame, i.e. placement.plan(...).plan.fan[i].center.
// into points from the common clamping surface into the two fans.
// All lengths are mm. This file has no renderer or Node dependencies.
const isHash = (h: unknown): h is string => typeof h === 'string' && /^[a-f0-9]{64}$/.test(h)
const list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : [])
const sorted = (v?: string[]) => [...list(v)].sort()
const ids = (groups?: { id: string; ids: string[] }[]) => list(groups).map((o) => [o?.id, sorted(o?.ids)])
export function fanPairPose(v?: FanInfo) {
  if (!v || typeof v !== 'object') return
  return JSON.stringify([
    v.diameter,
    v.pitch,
    v.pattern,
    v.thickness,
    v.nominal,
    v.center,
    v.inlet,
    v.reverse,
    v.holes,
    ...(v.mountPatterns ? [v.mountPatterns] : []),
    v.guard?.depth,
    sorted(v.guard?.ids),
    sorted(v.padIds),
    sorted(v.fitHidden),
    sorted(v.removableKeys),
    v.modules?.default,
    ids(v.modules?.options),
    list(v.rotors).map((r) => [sorted(r?.ids), r?.center, r?.axis]),
  ])
}

type Rotation = [number, number, number, number]
export interface FanInstance {
  product?: HardwareProduct
  info?: FanInfo
  geometrySha256?: string
  center?: Triple | Vector3
  rot?: Rotation | Quaternion
  bare?: boolean
  removedKeys?: string[]
}
interface PairPosition {
  key: string
  variant: number
  code: number
}
interface PairCollision extends PairPosition {
  state: 'collision'
  witness: number
  kind: FanContactKind
  parts: string[]
  overlap: number
  remove?: string[][]
  removeOptions?: string[][][]
  afterRemoval?: FanContactKind | 'clear'
}
type PairResult = PairCollision | (PairPosition & { state: 'clear' }) | { state: 'unknown'; reason: string }
const isFan = (v?: RigFields | FanInfo): v is FanInfo =>
  !!v && typeof v.diameter === 'number' && typeof v.thickness === 'number'
const readVec = (v?: Triple | Vector3): Triple | undefined => (Array.isArray(v) ? v : v && [v.x, v.y, v.z])
const readQuat = (v?: Rotation | Quaternion): Rotation | undefined =>
  Array.isArray(v) ? v : v && [v.x, v.y, v.z, v.w]
const valid = (v: unknown, n: number): v is number[] =>
  Array.isArray(v) && v.length === n && v.every(Number.isFinite)
const unit = (v: unknown, n: number): v is number[] => valid(v, n) && Math.abs(Math.hypot(...v) - 1) < 1e-6
const add = (a: Triple, b: Triple, s = 1) => map3(a, (v, i) => v + s * b[i])
const turn = (q: Rotation, v: Triple) => {
  const t = cross([q[0], q[1], q[2]], v)
  return add(add(v, t, 2 * q[3]), cross([q[0], q[1], q[2]], t), 2)
}
const X: [number, number, number] = [1, 0, 0],
  Z: [number, number, number] = [0, 0, 1]
const unknown = (reason: string) => ({ state: 'unknown' as const, reason })
const own = (o: object, k: string) => o && Object.hasOwn(o, k)
function unitEntry(table: FanPairTable, d: FanInstance, normal: Triple) {
  const { product: p, info } = d || {},
    id = p?.id
  if (!p || !id || !own(table.models, id)) return
  const m = table.models[id],
    bundle = p._bundle
  const sha = d.geometrySha256 ?? bundle?.geometrySha256
  if (
    !isHash(sha) ||
    sha !== m?.geometrySha256 ||
    (bundle?.geometrySha256 !== undefined && sha !== bundle.geometrySha256)
  )
    return
  const f = p.rig?.info || info
  if (!isFan(f) || fanPairPose(f) !== m.pose) return
  if (![120, 140].includes(f.diameter) || !Number.isFinite(f.thickness) || f.thickness <= 0) return
  const canStrip = !!(f.nominal && f.nominal < f.thickness),
    bare = !!(canStrip && d.bare)
  if (info && fanPairPose(info) !== m.pose && fanPairPose(info) !== fanPairPose(fanVariant(f, bare))) return
  const center = readVec(d.center),
    q = readQuat(d.rot)
  if (!valid(center, 3) || !unit(q, 4)) return
  const dx = turn(q, X),
    dz = turn(q, Z),
    inlet = turn(q, f.inlet || Z)
  if (Math.abs(dot(dz, normal)) < 1 - 1e-8 || Math.abs(dot(inlet, normal)) < 1 - 1e-8) return
  const guard = bare ? 0 : f.guard?.depth || 0,
    depth = fanVariant(f, bare).thickness
  const height = (depth - guard) / 2 + (dot(inlet, normal) < 0 ? guard : 0)
  if (!(height > 0 && height < depth)) return
  const keys = list(f.removableKeys),
    removed = d.removedKeys ?? []
  if (!Array.isArray(removed) || removed.some((k) => !keys.includes(k))) return
  return { id, diameter: f.diameter, bare, dx, dz, surface: add(center, normal, -height), keys, removed }
}
// 0…3 encode local +X as +pitch, +lateral, -pitch, -lateral.
// Bit 2 is set if the model's +Z faces the clamping surface.
// The local Y follows by the right-hand rule. Neither drawing a label nor
// changing an RGB finish can invalidate a rigid measurement.
function poseIndex(m: { dx: Triple; dz: Triple }, x: Triple, y: Triple, z: Triple) {
  const q = [x, y, map3(x, (n) => -n), map3(y, (n) => -n)].findIndex((v) => dot(v, m.dx) > 1 - 1e-8)
  return q < 0 ? -1 : q + (dot(m.dz, z) < 0 ? 4 : 0)
}
export function adjacentFanCheck(
  table: FanPairTable,
  first: FanInstance,
  second: FanInstance,
  into: Triple | Vector3,
): PairResult {
  if (table?.version !== 1 || !table.models || !table.pairs || !Array.isArray(table.evidence))
    return unknown('table')
  const z = readVec(into)
  if (!unit(z, 3)) return unknown('normal')
  let a = unitEntry(table, first, z),
    b = unitEntry(table, second, z)
  if (!a || !b) return unknown('model-or-pose')
  if (a.diameter !== b.diameter) return unknown('diameter')
  const reversed = a.id > b.id
  if (reversed) [a, b] = [b, a]
  const diff = add(b.surface, a.surface, -1),
    height = dot(diff, z),
    flat = add(diff, z, -height)
  if (Math.abs(height) > 0.005) return unknown('mount-plane')
  const len = Math.hypot(...flat)
  if (Math.abs(len - a.diameter) > 0.005) return unknown('spacing')
  const x = map3(flat, (n) => n / len),
    y = cross(z, x),
    qa = poseIndex(a, x, y, z),
    qb = poseIndex(b, x, y, z)
  if (qa < 0 || qb < 0) return unknown('angle')
  const key = a.id + '|' + b.id,
    variant = (a.bare ? 1 : 0) + (b.bare ? 2 : 0),
    code = qa * 8 + qb
  const matrix = own(table.pairs, key) ? table.pairs[key]?.[variant] : undefined
  if (matrix === 0) return { state: 'clear', key, variant, code }
  if (!Array.isArray(matrix)) return unknown('pair')
  // Two hex digits are read at a time, avoiding precision loss from uint64
  // bit fields in plain JS, including for the top bit (pose pair 7 / 7).
  const hit: number[] = []
  for (const entry of matrix) {
    if (!Array.isArray(entry) || entry.length !== 2 || !/^[0-9a-f]{16}$/.test(entry[0]))
      return unknown('encoding')
    if (parseInt(entry[0][15 - (code >> 2)]!, 16) & (1 << (code & 3))) hit.push(entry[1])
  }
  if (hit.length !== 1) return unknown('coverage')
  if (hit[0] === 0) return { state: 'clear', key, variant, code }
  const witness = hit[0]!
  const sample = Number.isSafeInteger(witness) && table.evidence[witness]
  if (!Array.isArray(sample) || !sample.length) return unknown('witness')
  const active: { parts: string[]; kind: FanContactKind; overlap: number; keys: string[] }[] = []
  for (const item of sample) {
    if (!Array.isArray(item) || item.length !== 4) return unknown('witness')
    const [left, right, kind, overlap] = item
    if (
      ![left, right].every((k) => typeof k === 'string' && k) ||
      !Number.isFinite(overlap) ||
      overlap <= 0 ||
      !['rigid', 'key', 'wire', 'pad'].includes(kind)
    )
      return unknown('witness')
    if (a.removed.includes(left) || b.removed.includes(right)) continue
    const keys = [a.keys.includes(left) ? left : '', b.keys.includes(right) ? right : '']
    if ((kind === 'key') !== keys.some(Boolean)) return unknown('witness')
    active.push({
      parts: reversed ? [right, left] : [left, right],
      kind,
      overlap,
      keys: reversed ? keys.reverse() : keys,
    })
  }
  if (!active.length) return { state: 'clear', key, variant, code }
  const { parts, kind, overlap } = active[0]!
  const result: PairCollision = { state: 'collision', key, variant, code, witness, kind, parts, overlap }
  if (kind === 'key') {
    // Every conflicting removable key is a vertex of an edge. The smallest
    // cover is offered as an explicit choice. No item is removed by default.
    const conflicts = active.filter((q) => q.kind === 'key').map((q) => q.keys)
    const options = [
      ...new Set(conflicts.flatMap(([l, r]) => [l && '0' + l, r && '1' + r].filter((v): v is string => !!v))),
    ]
    if (!options.length || options.length > 10) return unknown('keys')
    let min = Infinity,
      sets: string[][][] = []
    for (let mask = 1; mask < 1 << options.length; mask++) {
      const take = options.filter((_, i) => mask & (1 << i))
      if (take.length > min || !conflicts.every(([l, r]) => take.includes('0' + l) || take.includes('1' + r)))
        continue
      if (take.length < min) {
        min = take.length
        sets = []
      }
      sets.push(
        [0, 1].map((side) =>
          take
            .filter((k) => k[0] === String(side))
            .map((k) => k.slice(1))
            .sort(),
        ),
      )
    }
    if (!sets.length) return unknown('keys')
    result.remove = sets[0]
    if (sets.length > 1) result.removeOptions = sets
    result.afterRemoval = active.find((q) => q.kind !== 'key')?.kind || 'clear'
  }
  return result
}
