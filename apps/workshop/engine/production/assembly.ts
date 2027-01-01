import { attribute, indexData, checked, sample, material } from './mesh.ts'
import type { MeasuredFace, MeasuredPart, MeasuredAssembly, FactoryPlan } from './types.ts'
import type { Texture } from '@gltf-transform/core'
import type { Project, Identity, BomPart } from '../project-types.ts'
import { Mesh as GltfMesh, type Primitive as GltfPrimitive } from '@gltf-transform/core'
import type { Library } from '../library.ts'
import sharp from 'sharp'
import { Document, Logger } from '@gltf-transform/core'
import { copyToDocument, unpartition } from '@gltf-transform/functions'
import { Matrix4, Quaternion, Vector3, Euler } from 'three'
import { io, readGLB } from '../stock/shape.ts'
import { verifyStock, placements } from '../stock/bindings.ts'
import { hash, need, requireValue, sha } from '../util.ts'
import { assessModel, inspectModel } from '../glb.ts'
import { checkFit } from '../samples/clearance.ts'
import { verifyInterfaces } from './gauges.ts'

// An assembled file contains one shared glTF mesh for each distinct
// library geometry. The only instance operations are translation and
// proper rotation. There is no synthetic fallback path or per-SKU builder.
const stamp = (array: ArrayBufferView) => sha(Buffer.from(array.buffer, array.byteOffset, array.byteLength))
function fingerprint(mesh: GltfMesh) {
  return hash(
    mesh.listPrimitives().map((prim) => {
      const m = requireValue(prim.getMaterial(), 'Missing material')
      return {
        attributes: prim
          .listSemantics()
          .sort()
          .map((name) => [name, stamp(attribute(prim, name))]),
        indices: prim.getIndices() ? hash(Array.from(indexData(prim))) : null,
        color: m.getBaseColorFactor(),
        metal: m.getMetallicFactor(),
        rough: m.getRoughnessFactor(),
        maps: [
          m.getBaseColorTexture(),
          m.getNormalTexture(),
          m.getMetallicRoughnessTexture(),
          m.getOcclusionTexture(),
          m.getEmissiveTexture(),
        ].map((v) => (v ? stamp(checked(v.getImage())) : null)),
      }
    }),
  )
}
export function transformOf(
  identity: Pick<Identity, 'width' | 'height'>,
  at: Pick<BomPart, 'side' | 'angle' | 'x' | 'y' | 'z'>,
) {
  const rotation = new Euler(at.side === 'back' ? Math.PI : 0, 0, (-Math.PI * at.angle) / 180, 'ZXY')
  return new Matrix4().compose(
    new Vector3((at.x - identity.width / 2) * 0.001, (identity.height / 2 - at.y) * 0.001, at.z * 0.001),
    new Quaternion().setFromEuler(rotation),
    new Vector3(1, 1, 1),
  )
}
export async function assemble(
  lib: Library,
  doc: Project,
  plan: FactoryPlan,
  { phase = plan.phases.length - 1 } = {},
) {
  const dst = new Document().setLogger(new Logger(Logger.Verbosity.ERROR))
  const root = dst.getRoot(),
    scene = dst.createScene('PartScope')
  root.setDefaultScene(scene)
  const rows = new Map(placements(lib, doc).map((e) => [e.owner, e]))
  need(doc.stock, '公共件锁定信息缺失')
  const stock = new Map(doc.stock.locks.map((q) => [q.key, q]))
  const meshes = new Map<string, GltfMesh>(),
    signatures = new Map<string, string>()
  for (const p of plan.parts) {
    if (p.phase > phase) continue
    const row = requireValue(rows.get(p.id), '没有绑定库实例 ' + p.id)
    const item = requireValue(stock.get(row.key), '版本未锁定 ' + row.key)
    if (!meshes.has(item.model)) {
      const b = lib.get(item.model)
      const { doc: source, scene: s } = await readGLB(b)
      const base = s.listChildren(),
        node = base[0],
        old = node?.getMesh()
      need(base.length === 1 && node && old && !node.listChildren().length, '模型未标准化 ' + item.key)
      signatures.set(item.model, fingerprint(old))
      for (const ext of source.getRoot().listExtensionsUsed())
        dst
          .createExtension(ext.constructor as new (doc: Document) => import('@gltf-transform/core').Extension)
          .setRequired(ext.isRequired())
      const mesh = copyToDocument(dst, source, [old]).get(old)
      need(mesh instanceof GltfMesh, 'Missing copied stock mesh')
      meshes.set(item.model, mesh)
    }
    const mesh = checked(meshes.get(item.model))
    const node = dst.createNode(p.id).setMesh(mesh).setMatrix(transformOf(doc.identity, row).toArray())
    // Safe linkage only. No local paths, private notes or original images.
    node.setExtras({ partscopeId: p.id, stockVersion: row.key, stockModel: item.model, area: p.area })
    scene.addChild(node)
  }
  need(scene.listChildren().length, '装配阶段没有可见实体')
  await dst.transform(unpartition())
  const data = Buffer.from(await io().writeBinary(dst))
  return { data, signatures }
}
export function worldGeometry(primitive: GltfPrimitive, matrix: Matrix4): MeasuredFace {
  const a = requireValue(primitive.getAttribute('POSITION'), 'Missing position'),
    source = requireValue(a.getArray(), 'Missing position data'),
    position = new Float32Array(source.length)
  const index = primitive.getIndices()?.getArray() || Uint32Array.from({ length: a.getCount() }, (_, i) => i)
  const v = new Vector3()
  for (let i = 0; i < position.length; i += 3)
    v.fromArray(source, i).applyMatrix4(matrix).toArray(position, i)
  need(
    index instanceof Uint32Array || index instanceof Uint16Array || index instanceof Uint8Array,
    'Invalid index type',
  )
  const m = requireValue(primitive.getMaterial(), 'Missing material')
  return {
    position,
    index,
    color: m.getBaseColorFactor(),
    metal: m.getMetallicFactor(),
    spans: [[0, position.length / 3, 0, index.length, m.getName() || 'mesh']],
  }
}
// Read back the serialized asset. Bind the complete topology, normals,
// UVs, image bytes and PBR factors, independently of the preview scene.
export async function readAssembly(
  lib: Library,
  doc: Project,
  data: Buffer,
  signatures: Map<string, string>,
) {
  const { scene } = await readGLB(data)
  const rows = new Map(placements(lib, doc).map((q) => [q.owner, q]))
  need(doc.stock, '公共件锁定信息缺失')
  const stock = new Map(doc.stock.locks.map((x) => [x.key, x]))
  const seen = new Set<string>(),
    verified = new Map<GltfMesh, string>(),
    places: MeasuredPart[] = [],
    ranges = new Map<Texture, [number, number]>()
  const roots = scene.listChildren()
  need(roots.length === rows.size, '导出节点与库件实例总数不同')
  for (const node of roots) {
    const id = node.getName(),
      row = requireValue(rows.get(id), '导出时发现未登记实体 ' + id)
    const item = requireValue(stock.get(row.key), 'Missing stock'),
      mesh = node.getMesh()
    need(!seen.has(id) && !node.listChildren().length && mesh, '缺失或重复实体节点 ' + id)
    seen.add(id)
    const x = node.getExtras()
    need(
      x.partscopeId === id && x.stockVersion === item.key && x.stockModel === item.model,
      '实体版本关联不一致 ' + id,
    )
    if (!verified.has(mesh)) verified.set(mesh, fingerprint(mesh))
    need(
      verified.get(mesh) === signatures.get(item.model),
      '导出的网格、材质或纹理与锁定库件不同 ' + id,
      409,
      'STOCK_MISMATCH',
    )
    const mat = new Matrix4().fromArray(node.getWorldMatrix()),
      want = transformOf(doc.identity, row)
    need(
      mat.elements.every((v, k) => Math.abs(v - sample(want.elements, k)) < 1e-8),
      '装配坐标、方向或比例不符 ' + id,
      409,
      'STOCK_POSE',
    )
    const primitives: MeasuredFace[] = []
    for (const p of mesh.listPrimitives()) {
      const part = worldGeometry(p, mat)
      const map = material(p).getMetallicRoughnessTexture()
      if (map) {
        if (!ranges.has(map)) {
          const { channels } = await sharp(requireValue(map.getImage(), 'Missing texture'))
            .toColourspace('srgb')
            .removeAlpha()
            .stats()
          const blue = requireValue(channels[2], '金属粗糙贴图缺少蓝色通道')
          ranges.set(map, [blue.min / 255, blue.max / 255])
        }
        // glTF multiplies the material factor by the BLUE channel. A factor
        // of one on its own does not turn an entire solder mask into a contact.
        const [min, max] = checked(ranges.get(map))
        part.maxMetal = part.metal * max
        part.metal *= min
      }
      primitives.push(part)
    }
    places.push({ id, primitives })
  }
  return {
    places,
    size: [doc.identity.width, doc.identity.height, doc.identity.depth],
    bores: [],
    unique: verified.size,
  } satisfies MeasuredAssembly & { unique: number }
}
export async function inspect(
  lib: Library,
  doc: Project,
  plan: FactoryPlan,
  offset: number,
  { data, signatures }: Awaited<ReturnType<typeof assemble>>,
) {
  const result = await readAssembly(lib, doc, data, signatures)
  const stock = await verifyStock(lib, doc, data)
  const meta = await inspectModel(data)
  const audit = assessModel(doc, meta)
  need(
    !audit.errors.length,
    audit.errors
      .slice(0, 4)
      .map((x) => x.message)
      .join(' / '),
    422,
    'GEOMETRY',
  )
  const bom = {
    ...doc.bom,
    parts: doc.bom.parts.map((p) =>
      p.angle % 180 === 0 ? { ...p, angle: 0 } : { ...p, w: p.h, h: p.w, angle: 0 },
    ),
  }
  const fit = checkFit(result, bom)
  need(
    !fit.intersections.length,
    '器件穿插 ' +
      fit.intersections
        .slice(0, 6)
        .map((q) => q.slice(0, 2).join(' × '))
        .join('、'),
    422,
    'INTERFERENCE',
  )
  const blocked = fit.passages.filter((z) => z.failed.length)
  need(
    !blocked.length,
    '孔位受阻 ' + blocked.map((x) => x.zone + ' · ' + x.failed.map((y) => y[0]).join(',')).join('、'),
    422,
    'OBSTRUCTION',
  )
  const tests = verifyInterfaces(result, plan, offset)
  const { meshNodes, ...summary } = meta
  return {
    meta,
    summary: { ...summary, nodes: meshNodes.length },
    stock,
    fit,
    tests,
    unique: result.unique,
    fingerprints: hash([...signatures.entries()].sort(([a], [b]) => a.localeCompare(b, 'en'))),
  }
}
