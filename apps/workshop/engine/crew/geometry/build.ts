import type { BuildRecipe, LockedGroup, AssemblyPart, AssemblyProject } from './types.ts'
import type { GeometrySegment } from './contract.ts'
import type { Document as GltfDocument, Mesh as GltfMesh } from '@gltf-transform/core'
import type { Library } from '../../library.ts'
import { Document, Logger, NodeIO } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { copyToDocument, unpartition } from '@gltf-transform/functions'
import { Box3, Vector3, Ray, BufferGeometry, BufferAttribute } from 'three'
import { computeMikkTSpaceTangents } from 'three/addons/utils/BufferGeometryUtils.js'
import * as MikkTSpace from 'three/addons/libs/mikktspace.module.js'
import { need, requireValue, hash } from '../../util.ts'
import { readGLB } from '../../stock/shape.ts'
import { placements } from '../../stock/bindings.ts'
import { transformOf } from '../../production/assembly.ts'
import { localMatrix, validateSegment, makeSolid } from './solids.ts'
import { materials } from './finish.ts'
import { inputs } from './contract.ts'
// glTF Transform optimizes TRS values close to identity (1e-5). That
// threshold can lose a small rotation or a translation of several microns.
// Retain each omitted non-default component from the actual source node,
// before binary serialization. No transform is inferred from the BOM.
class AssemblyIO extends NodeIO {
  async writeJSON(doc: GltfDocument, options: Parameters<NodeIO['writeJSON']>[1]) {
    const result = await super.writeJSON(doc, options)
    const list = doc.getRoot().listNodes(),
      rows = result.json.nodes || []
    need(list.length === rows.length, '装配导出节点数量变化')
    for (const [i, node] of list.entries()) {
      const q = rows[i]!
      need(q.name === node.getName() && !q.matrix, '装配导出节点次序或变换类型异常')
      const keep = (name: 'translation' | 'rotation' | 'scale', values: number[], defaults: number[]) => {
        if (!q[name] && values.some((v, j) => Math.abs(v - defaults[j]!) > 1e-14))
          Object.assign(q, { [name]: [...values] })
      }
      keep('translation', node.getTranslation(), [0, 0, 0])
      keep('rotation', node.getRotation(), [0, 0, 0, 1])
      keep('scale', node.getScale(), [1, 1, 1])
    }
    return result
  }
}
export async function writeAssembly(doc: GltfDocument) {
  const io = new AssemblyIO().registerExtensions(ALL_EXTENSIONS).setLogger(new Logger(Logger.Verbosity.ERROR))
  return Buffer.from(await io.writeBinary(doc))
}
const limit = 2500000
import { localKey } from './stock.ts'
export { localKey }
export function checkGroup(
  doc: AssemblyProject,
  p: AssemblyPart,
  g: Omit<LockedGroup, 'pose'> & { pose?: string },
  library = false,
) {
  need(p && p.physical, '未装配或缺失的实体 ' + g.owner)
  const { pose: _pose, ...raw } = g
  const parsed = inputs.geometry_define.shape.groups.element.parse(raw)
  need(!parsed.also && p.id === parsed.owner, '配方必须按单个实体归档')
  if (library)
    need(
      g.segments.every((s) => s.type === 'text'),
      '公共件只可追加有原图证据的独立文字，不得替换锁定的几何 ' + p.id,
    )
  else
    need(
      g.segments.some((s) => s.type !== 'text'),
      '文字不得代替真实实体 ' + p.id,
    )
  let maximum = 0
  for (const s of g.segments) maximum += validateSegment(doc, p, s)
  need(maximum <= limit, '单组几何过大，请降低重复数量或精简截面 ' + p.id)
  return maximum
}
function attachPrint(
  p: AssemblyPart,
  shapes: { geometry: BufferGeometry; segment: Pick<GeometrySegment, 'text'> }[],
) {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    hit = new Vector3()
  for (const { segment, geometry: g } of shapes) {
    if (!segment.text) continue
    const pos = g.getAttribute('position')
    const normal = new Vector3().fromBufferAttribute(g.getAttribute('normal'), 0)
    const center = new Box3().setFromBufferAttribute(pos as BufferAttribute).getCenter(new Vector3())
    const check = [center]
    for (let i = 0; i < 4; i++) check.push(new Vector3().fromBufferAttribute(pos, i).lerp(center, 0.13))
    for (const origin of check) {
      const ray = new Ray(origin, normal.clone().negate())
      let depth = Infinity
      for (const item of shapes) {
        if (item.segment.text) continue
        const f = item.geometry,
          points = f.getAttribute('position'),
          idx = f.index?.array
        for (let j = 0; j < (idx?.length || points.count); j += 3) {
          a.fromBufferAttribute(points, idx ? idx[j]! : j)
          b.fromBufferAttribute(points, idx ? idx[j + 1]! : j + 1)
          c.fromBufferAttribute(points, idx ? idx[j + 2]! : j + 2)
          if (ray.intersectTriangle(a, b, c, true, hit)) depth = Math.min(depth, hit.distanceTo(origin))
        }
      }
      need(depth >= 0.001 && depth <= 0.025, '文字未平贴实体表面，净距应在 0.001~0.025 mm ' + p.id)
    }
  }
}
function backing(mesh: GltfMesh) {
  return mesh.listPrimitives().map((prim) => {
    const geometry = new BufferGeometry()
    const pos = requireValue(prim.getAttribute('POSITION')?.getArray(), 'Missing positions')
    geometry.setAttribute(
      'position',
      new BufferAttribute(
        Float32Array.from(pos, (n) => n * 1000),
        3,
      ),
    )
    const index = prim.getIndices()?.getArray()
    if (index)
      geometry.setIndex(
        new BufferAttribute(
          index instanceof Uint32Array || index instanceof Uint16Array || index instanceof Uint8Array
            ? index
            : Uint32Array.from(index),
          1,
        ),
      )
    return { segment: {}, geometry }
  })
}
type Backing = { size: number[]; surfaces: ReturnType<typeof backing>; mesh: GltfMesh }
async function customMesh(
  dst: GltfDocument,
  buffer: import('@gltf-transform/core').Buffer,
  p: AssemblyPart,
  g: LockedGroup,
  doc: AssemblyProject,
  finish: ReturnType<typeof materials>,
  budget: { vertices: number },
  body?: Backing,
) {
  const shapes: { geometry: BufferGeometry; segment: GeometrySegment }[] = []
  try {
    for (const s of g.segments) {
      const shape = makeSolid(doc, p, s),
        count = s.repeat?.count || 1
      if (s.finish?.texture) {
        await MikkTSpace.ready
        computeMikkTSpaceTangents(shape, MikkTSpace)
      }
      budget.vertices += shape.getAttribute('position').count * count
      need(budget.vertices <= limit, '组装顶点数超出限额，请拆分工件')
      for (let j = 0; j < count; j++) {
        const o = j === count - 1 ? shape : shape.clone()
        o.applyMatrix4(localMatrix(s, j))
        o.computeBoundingBox()
        const low = o.boundingBox!.min,
          high = o.boundingBox!.max
        const size = body?.size || [p.w, p.h, p.d]
        need(
          size.every(
            (v, k) => low.getComponent(k) >= -v / 2 - 0.031 && high.getComponent(k) <= v / 2 + 0.031,
          ),
          '局部几何超出实测包络 ' + p.id + ' · ' + s.type + ' #' + (j + 1),
        )
        shapes.push({ geometry: o, segment: s })
      }
    }
    attachPrint(p, body ? [...shapes, ...body.surfaces] : shapes)
    const byMaterial = new Map<Awaited<ReturnType<typeof finish>>, BufferGeometry[]>(),
      mesh = dst.createMesh(body ? 'marked-stock' : 'solid')
    // Share the original accessors and materials without mutating the
    // underlying package or any other instance carrying the same part.
    if (body) for (const original of body.mesh.listPrimitives()) mesh.addPrimitive(original.clone())
    for (const item of shapes) {
      const m = await finish(p, item.segment)
      if (!byMaterial.has(m)) byMaterial.set(m, [])
      byMaterial.get(m)!.push(item.geometry)
    }
    for (const [material, geometries] of byMaterial) {
      const N = geometries.reduce((a, g) => a + g.getAttribute('position').count, 0)
      const T = geometries.reduce((a, g) => a + (g.index?.count || g.getAttribute('position').count), 0)
      const XYZ = new Float32Array(3 * N),
        normal = new Float32Array(3 * N),
        uv = new Float32Array(2 * N)
      const tangent = material.getNormalTexture() ? new Float32Array(4 * N) : null
      const index = N < 65535 ? new Uint16Array(T) : new Uint32Array(T)
      let offset = 0,
        tri = 0
      for (const geo of geometries) {
        const a = geo.getAttribute('position'),
          q = geo.index?.array
        for (let j = 0; j < a.array.length; j++) XYZ[offset * 3 + j] = a.array[j]! * 0.001
        normal.set(geo.getAttribute('normal').array, offset * 3)
        if (tangent) tangent.set(geo.getAttribute('tangent').array, offset * 4)
        uv.set(geo.getAttribute('uv').array, offset * 2)
        for (let i = 0; i < (q?.length || a.count); i++) index[tri++] = offset + (q ? q[i]! : i)
        offset += a.count
      }
      const acc = (
        array: Float32Array<ArrayBuffer> | Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>,
        type: 'VEC2' | 'VEC3' | 'VEC4' | 'SCALAR',
      ) => dst.createAccessor().setBuffer(buffer).setType(type).setArray(array)
      const prim = dst
        .createPrimitive()
        .setMaterial(material)
        .setAttribute('POSITION', acc(XYZ, 'VEC3'))
        .setAttribute('NORMAL', acc(normal, 'VEC3'))
        .setAttribute('TEXCOORD_0', acc(uv, 'VEC2'))
        .setIndices(acc(index, 'SCALAR'))
      if (tangent) prim.setAttribute('TANGENT', acc(tangent, 'VEC4'))
      mesh.addPrimitive(prim)
    }
    return mesh
  } finally {
    for (const s of shapes) s.geometry.dispose()
  }
}
async function publicMesh(dst: GltfDocument, bytes: Buffer) {
  const { doc, scene } = await readGLB(bytes)
  const nodes = scene.listChildren()
  need(
    nodes.length === 1 && nodes[0]!.getMesh() && !nodes[0]!.listChildren().length,
    '公共件未按独立实体标准化',
  )
  for (const extension of doc.getRoot().listExtensionsUsed())
    dst
      .createExtension(
        extension.constructor as new (doc: GltfDocument) => import('@gltf-transform/core').Extension,
      )
      .setRequired(extension.isRequired())
  const mesh = nodes[0]!.getMesh()!
  const result = copyToDocument(dst, doc, [mesh]).get(mesh)
  need(result?.propertyType === 'Mesh', 'Missing normalized mesh')
  return result as GltfMesh
}
export async function build(
  lib: Pick<Library, 'data' | 'get'> | { data?: never; get?: never },
  doc: AssemblyProject,
  recipe: BuildRecipe,
  parts: AssemblyPart[],
  signal?: AbortSignal,
) {
  const dst = new Document().setLogger(new Logger(Logger.Verbosity.ERROR))
  const scene = dst.createScene('PartScope')
  dst.getRoot().setDefaultScene(scene)
  const buffer = dst.createBuffer(),
    finish = materials(dst)
  need(!doc.stock || lib.data, 'Missing stock placement source')
  const rows = new Map(lib.data ? placements(lib, doc).map((r) => [r.owner, r] as const) : [])
  const items = new Map((doc.stock?.locks || []).map((x) => [x.key, x]))
  const groups = new Map(recipe.groups.map((q) => [q.owner, q]))
  const choices = new Map(recipe.choices.map((v) => [v.item.owner, v]))
  const budget = { vertices: 0, size: 0 },
    meshes = new Map<string, GltfMesh>(),
    supports = new Map<string, Backing>()
  for (const p of parts) {
    signal?.throwIfAborted()
    const row = rows.get(p.id),
      choice = requireValue(choices.get(p.id), '缺少锁 ' + p.id)
    let code: string,
      extras: Record<string, string | boolean> = { partscopeId: p.id }
    if (row) {
      const el = requireValue(items.get(row.key), '公共件版本不存在 ' + p.id)
      need(choice.item.mode === 'library' && choice.model === el.model, '绑定版本变化 ' + p.id)
      extras = { ...extras, stockVersion: row.key, stockModel: el.model }
      code = el.model
      if (!meshes.has(code)) {
        need(lib.get, 'Missing stock mesh source')
        const bytes = lib.get(el.model)
        budget.size += bytes.length
        need(budget.size < 94 * 1024 * 1024, '装配引用的网格或图像过大')
        meshes.set(code, await publicMesh(dst, bytes))
      }
      const print = groups.get(p.id)
      if (print) {
        need(print.pose === localKey(doc, p, choice, print.segments), '公共件丝印依据已变化 ' + p.id)
        checkGroup(doc, p, print, true)
        const base = meshes.get(code)!
        if (!supports.has(code)) supports.set(code, { size: el.size, mesh: base, surfaces: backing(base) })
        const support = supports.get(code)
        code = hash([el.model, print.segments])
        if (!meshes.has(code))
          meshes.set(code, await customMesh(dst, buffer, p, print, doc, finish, budget, support))
        extras.printed = true
      }
    } else {
      const g = requireValue(groups.get(p.id), '待补齐分件 ' + p.id)
      need(
        choice.item.mode === 'custom' && g.pose === localKey(doc, p, choice, g.segments),
        '实体已变化，请复核配方 ' + p.id,
      )
      checkGroup(doc, p, g)
      const absolute = g.segments.some((s) => s.holes?.some((h) => h.kind === 'zone'))
      code = hash([p.kind, p.material, p.w, p.h, p.d, g.segments, absolute ? p.id : ''])
      if (!meshes.has(code)) meshes.set(code, await customMesh(dst, buffer, p, g, doc, finish, budget))
    }
    const n = dst.createNode(p.id).setMesh(meshes.get(code)!).setExtras(extras)
    scene.addChild(n.setMatrix(transformOf(doc.identity, row || p).toArray()))
  }
  need(scene.listChildren().length, '没有可用的实体组，请先定义已核实分件')
  await dst.transform(unpartition())
  const bytes = await writeAssembly(dst)
  need(bytes.length < 96 * 1024 * 1024, '成品 GLB 超过容量')
  return bytes
}
