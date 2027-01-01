import type { Finish, SurfaceMaterial, materialBook } from './shading.ts'
import { at } from '../coordinates.ts'
import * as T from 'three'
import { need } from '../util.ts'

type Range = T.BufferGeometry['groups'][number] | null
interface Draw {
  o: T.Mesh
  material: SurfaceMaterial
  range: Range
}
interface LocalMesh {
  pos: number[]
  norm: number[]
  st: number[]
  idx: Uint32Array
}
interface SubPart {
  kind: string
  index: number
  back?: boolean
  label?: string
}
interface Group {
  id: string
  parent: string
  sub: SubPart | null
  hotspot: number
  meta: { dx?: number; dy?: number; lift?: number }
  sets: Map<Finish, Draw[]>
}
export interface Place extends Omit<Group, 'sets'> {
  primitives: ReturnType<typeof primitive>[]
  box: T.Box3
  decals?: string[]
  step?: number
}
function subPart(value: unknown): value is SubPart {
  return (
    !!value &&
    typeof value === 'object' &&
    'kind' in value &&
    typeof value.kind === 'string' &&
    'index' in value &&
    typeof value.index === 'number'
  )
}
const virtual = (node: T.Object3D): boolean =>
  node.userData?.inspectOnly != null || node.userData?.diagram || node.userData?.showFor != null
const flat = (o: T.Mesh) => (Array.isArray(o.material) ? o.material : [o.material])
const uvFor = (m: SurfaceMaterial) =>
  m.map || m.normalMap || m.emissiveMap || m.metalnessMap || m.roughnessMap || m.alphaMap
const max16 = 65535
// Normalize each indexed corner once in its own part. Positions are still
// in mm, in the same frame as the product until the whole assembly is known.
function primitive(key: Finish, list: Draw[]) {
  const geomKey = new Map<T.BufferGeometry, Map<Range, LocalMesh>>()
  let count = 0,
    corners = 0
  for (const { o, range } of list) {
    const g = o.geometry
    let local = geomKey.get(g)
    if (!local) {
      local = new Map()
      geomKey.set(g, local)
    }
    if (!local.has(range)) {
      const src = g.attributes.position,
        nrm = g.attributes.normal,
        uv = g.attributes.uv
      need(src?.itemSize === 3 && nrm, '实体应有位置与法线')
      const start = range?.start ?? 0,
        len = range?.count ?? g.index?.count ?? src.count
      need(len > 0 && len % 3 === 0, '网格必须由完整三角面组成')
      const merge = !g.index && len >= 100
      const m = new Map<string | number, number>(),
        reindex = new Uint32Array(len),
        offsets = new Uint32Array(src.count)
      const pos: number[] = [],
        norm: number[] = [],
        st: number[] = []
      for (let i = 0; i < len; i++) {
        const idx = g.index ? g.index.getX(start + i) : start + i
        if (at(offsets, idx)) {
          reindex[i] = at(offsets, idx) - 1
          continue
        }
        const x = src.getX(idx),
          y = src.getY(idx),
          z = src.getZ(idx)
        const nx = nrm.getX(idx),
          ny = nrm.getY(idx),
          nz = nrm.getZ(idx)
        const u = uv ? uv.getX(idx) : 0,
          v = uv ? uv.getY(idx) : 0
        const value = merge
          ? [x, y, z, nx, ny, nz, ...(key.tex ? [u, v] : [])].map((t) => Math.round(t * 1e5)).join(',')
          : idx
        if (!m.has(value)) {
          m.set(value, pos.length / 3)
          pos.push(x, y, z)
          norm.push(nx, ny, nz)
          if (key.tex) st.push(u, v)
        }
        const vertex = m.get(value)
        need(vertex != null, 'Missing vertex')
        reindex[i] = vertex
        offsets[idx] = vertex + 1
      }
      local.set(range, { pos, norm, st, idx: reindex })
    }
    const data = local.get(range)
    need(data, 'Missing draw range')
    count += (data.pos.length / 3) * (o instanceof T.InstancedMesh ? o.count : 1)
    corners += data.idx.length * (o instanceof T.InstancedMesh ? o.count : 1)
  }
  const position = new Float32Array(count * 3),
    normal = new Float32Array(count * 3),
    uv = key.tex ? new Float32Array(count * 2) : null
  const index = count <= max16 ? new Uint16Array(corners) : new Uint32Array(corners)
  const matrix = new T.Matrix4(),
    inset = new T.Matrix4(),
    nmat = new T.Matrix3(),
    p = new T.Vector3(),
    n = p.clone()
  const spans: [number, number, number, number, string][] = [],
    extents = new T.Box3(),
    flatPoint = new T.Vector2()
  let c = 0,
    v = 0
  for (const { o, range, material } of list) {
    const data = geomKey.get(o.geometry)?.get(range)
    need(data, 'Missing draw range')
    const { pos, norm, st, idx } = data
    const map = uvFor(material)
    if (map) map.updateMatrix()
    for (let j = 0; j < (o instanceof T.InstancedMesh ? o.count : 1); j++) {
      if (o instanceof T.InstancedMesh) {
        o.getMatrixAt(j, inset)
        matrix.multiplyMatrices(o.matrixWorld, inset)
      } else matrix.copy(o.matrixWorld)
      nmat.getNormalMatrix(matrix)
      const inverse = matrix.determinant() < 0 !== (material.side === T.BackSide)
      const start = v
      for (let i = 0; i < pos.length; i += 3, v++) {
        p.fromArray(pos, i).applyMatrix4(matrix)
        need(Number.isFinite(p.x + p.y + p.z), '模型坐标异常')
        extents.expandByPoint(p)
        p.toArray(position, v * 3)
        n.fromArray(norm, i).applyMatrix3(nmat)
        if (!Number.isFinite(n.lengthSq()) || n.lengthSq() < 1e-20) n.set(0, 0, 1)
        else n.normalize()
        if (material.side === T.BackSide) n.negate()
        n.toArray(normal, v * 3)
        if (uv) {
          need(map, 'Missing texture map')
          flatPoint.fromArray(st, (i / 3) * 2).applyMatrix3(map.matrix)
          uv[v * 2] = flatPoint.x
          uv[v * 2 + 1] = map.flipY ? 1 - flatPoint.y : flatPoint.y
        }
      }
      spans.push([start, v, c, c + idx.length, o.name || material.name || ''])
      for (let i = 0; i < idx.length; i += 3) {
        index[c++] = at(idx, i) + start
        index[c++] = at(idx, i + (inverse ? 2 : 1)) + start
        index[c++] = at(idx, i + (inverse ? 1 : 2)) + start
      }
    }
  }
  need(c === corners && v === count, '索引与顶点数不一致')
  return { key, position, normal, uv, index, box: extents, spans }
}

export function geometrySets(
  build: { group: T.Object3D; parts: T.Object3D[]; pins: { p: T.Object3D }[] },
  materials: ReturnType<typeof materialBook>,
) {
  const whole = new T.Box3(),
    groups = new Map<string, Group>()
  const { group, parts, pins } = build
  group.updateMatrixWorld(true)
  const inputOf = (node: T.Object3D, parent: T.Object3D, sub: SubPart | null, hotspot: number): Group => {
    const id = sub ? node.name : parent.name
    const row = groups.get(id) ?? {
      id,
      parent: parent.name,
      sub,
      hotspot,
      meta: parent.userData,
      sets: new Map<Finish, Draw[]>(),
    }
    groups.set(id, row)
    return row
  }
  const collect = (node: T.Object3D, parent: T.Object3D, owner: Group) => {
    if (virtual(node) || !node.visible) return
    const detail: unknown = node.userData?.samplePart
    if (detail) {
      need(subPart(detail), 'Invalid sample part')
      owner = inputOf(node, parent, detail, owner.hotspot)
    }
    if (node instanceof T.Mesh) {
      const multi = Array.isArray(node.material),
        elements: Range[] = multi ? node.geometry.groups : [null]
      for (const range of elements) {
        const m = flat(node)[range?.materialIndex || 0]
        if (!m?.visible || m.opacity < 0.005) continue
        const key = materials.describe(m)
        const draws = owner.sets.get(key) ?? []
        owner.sets.set(key, draws)
        draws.push({ o: node, material: m, range })
      }
    }
    for (const child of node.children) collect(child, parent, owner)
  }
  for (const node of parts) {
    if (!node.visible || virtual(node)) continue
    const hot =
      typeof node.userData.target === 'number'
        ? node.userData.target
        : pins.findIndex((pin) => pin.p === node)
    collect(node, node, inputOf(node, node, null, hot))
  }
  const places: Place[] = []
  for (const g of groups.values()) {
    if (!g.sets.size) continue
    const box = new T.Box3()
    const primitives: Place['primitives'] = []
    for (const [key, records] of g.sets) {
      const r = primitive(key, records)
      box.union(r.box)
      primitives.push(r)
    }
    whole.union(box)
    const { sets: _sets, ...item } = g
    places.push({ ...item, box, primitives })
  }
  // A screen-printed legend belongs to the part below it. Do not report a
  // separate zero-thickness physical assembly or silently thicken a decal.
  for (let i = places.length - 1; i >= 0; i--) {
    const a = at(places, i)
    if (
      a.box
        .getSize(new T.Vector3())
        .toArray()
        .every((v) => v >= 0.001)
    )
      continue
    const pool = places.filter(
      (item) =>
        item !== a &&
        item.box
          .getSize(new T.Vector3())
          .toArray()
          .every((v) => v >= 0.001),
    )
    let fallback = pool.filter((item) => item.parent === a.parent)
    if (!fallback.length) fallback = pool.filter((item) => !item.sub)
    const mid = a.box.getCenter(new T.Vector3())
    const nearest = fallback.sort((a, b) => a.box.distanceToPoint(mid) - b.box.distanceToPoint(mid))[0]
    need(nearest, '印字没有附着实体')
    nearest.primitives.push(...a.primitives)
    nearest.box.union(a.box)
    ;(nearest.decals ??= []).push(a.id)
    places.splice(i, 1)
  }
  const center = whole.getCenter(new T.Vector3())
  for (const g of places) {
    g.box.translate(center.clone().negate())
    for (const prim of g.primitives) {
      const a = prim.position
      prim.box.translate(center.clone().negate()).min.multiplyScalar(0.001)
      prim.box.max.multiplyScalar(0.001)
      for (let i = 0; i < a.length; i += 3) {
        a[i] = (at(a, i) - center.x) * 0.001
        a[i + 1] = (at(a, i + 1) - center.y) * 0.001
        a[i + 2] = (at(a, i + 2) - center.z) * 0.001
      }
    }
  }
  return { places, center, size: whole.getSize(new T.Vector3()).toArray() }
}
