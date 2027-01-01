// The master mesh is always a single centred, right-handed, Z-up glTF in metres.
// Footprint and seating datums are expressed in mm relative to its centre.
import type { Node, Texture, TypedArray } from '@gltf-transform/core'
import type { Vector, PhysicalBox } from '../project-types.ts'
import { axes, at, vector, mapVector } from '../coordinates.ts'
import { Document, NodeIO, Logger, getBounds, Primitive, Extension } from '@gltf-transform/core'
import { ALL_EXTENSIONS } from '@gltf-transform/extensions'
import { copyToDocument, prune, transformPrimitive, unpartition } from '@gltf-transform/functions'
import { Matrix4, Vector3, Matrix3 } from 'three'
import { inspectModel, readHeader } from '../glb.ts'
import { need, round } from '../util.ts'
type ExtensionClass = typeof Extension & (new (doc: Document) => Extension)
function concrete(type: typeof Extension | undefined): type is ExtensionClass {
  return !!type && type.prototype instanceof Extension
}
const logger = new Logger(Logger.Verbosity.ERROR)
export const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS).setLogger(logger)
export const mm = (v: Vector) => mapVector(v, (n) => round(n * 1000, 6))
export const centered = (bb: PhysicalBox) => mapVector(bb.min, (n, i) => (n + bb.max[i]) * 0.5)
export const span = (bb: PhysicalBox) => mapVector(bb.min, (n, i) => bb.max[i] - n)
export const names: Record<string, SurfaceStyle> & { dark: SurfaceStyle } = {
  dark: [[0.017, 0.018, 0.021], 0.06, 0.43],
  polymer: [[0.012, 0.013, 0.016], 0.04, 0.51],
  white: [[0.69, 0.685, 0.65], 0.05, 0.45],
  charcoal: [[0.033, 0.034, 0.038], 0.06, 0.56],
  ceramic: [[0.462, 0.349, 0.224], 0.06, 0.42],
  body: [[0.191, 0.1, 0.052], 0.1, 0.53],
  ferrite: [[0.061, 0.064, 0.071], 0.22, 0.61],
  pin: [[0.79, 0.747, 0.693], 0.91, 0.272],
  nickel: [[0.54, 0.552, 0.573], 0.84, 0.335],
  gold: [[0.84, 0.536, 0.193], 0.89, 0.239],
  mark: [[0.4, 0.392, 0.376], 0.12, 0.61],
  copper: [[0.6, 0.221, 0.082], 0.78, 0.33],
  shield: [[0.106, 0.114, 0.133], 0.78, 0.365],
}
export type SurfaceStyle = [number[], number, number]
export class StockMesh {
  readonly groups: Map<string, { key: string; p: number[]; n: number[]; i: number[]; style: SurfaceStyle }>
  readonly bounds: PhysicalBox
  constructor() {
    this.groups = new Map()
    this.bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] }
  }
  add(
    key: string,
    pos: ArrayLike<number>,
    normals: ArrayLike<number>,
    triangles: Iterable<number>,
    style = names[key],
  ) {
    const { min, max } = this.bounds
    let g = this.groups.get(key)
    if (!g) {
      g = { key, p: [], n: [], i: [], style: style || names.dark }
      this.groups.set(key, g)
    }
    const seen = new Map<number, number>()
    for (const idx of triangles) {
      let local = seen.get(idx)
      if (local === undefined) {
        local = g.p.length / 3
        seen.set(idx, local)
        const i = idx * 3
        const normal = vector(normals, i)
        const d = Math.hypot(...normal)
        need(Number.isFinite(d) && d > 0.000001, '网格缺少有效法线')
        for (const c of axes) {
          const x = at(pos, i + c)
          need(Number.isFinite(x) && Math.abs(x) <= 10000, '模型坐标超出制作范围')
          min[c] = Math.min(min[c], x)
          max[c] = Math.max(max[c], x)
          g.p.push(x)
          g.n.push(normal[c] / d)
        }
      }
      g.i.push(local)
    }
  }
  async write() {
    const box = this.bounds
    const mid = centered(box)
    need(
      span(box).every((n) => n > 0.001 && n < 1100),
      '器件外形必须为 0.001 到 1100 mm 的实体',
    )
    const d = new Document().setLogger(logger),
      buffer = d.createBuffer(),
      mesh = d.createMesh('package')
    const node = d.createNode('body').setMesh(mesh)
    d.getRoot().setDefaultScene(d.createScene().addChild(node))
    const acc = (arr: TypedArray, type: 'VEC3' | 'SCALAR') =>
      d.createAccessor().setBuffer(buffer).setType(type).setArray(arr)
    for (const { key, p, n, i, style } of this.groups.values()) {
      if (!i.length) continue
      const [rgb, metal, rough] = style
      const m = d
        .createMaterial(key)
        .setBaseColorFactor([...vector(rgb), 1])
        .setMetallicFactor(metal)
        .setRoughnessFactor(rough)
      const pos = Float32Array.from(p, (v, j) => (v - at(mid, j % 3)) * 0.001)
      const tri = p.length / 3 < 65535 ? Uint16Array.from(i) : Uint32Array.from(i)
      const prim = d
        .createPrimitive()
        .setMaterial(m)
        .setAttribute('POSITION', acc(pos, 'VEC3'))
        .setAttribute('NORMAL', acc(Float32Array.from(n), 'VEC3'))
        .setIndices(acc(tri, 'SCALAR'))
      mesh.addPrimitive(prim)
    }
    return {
      bytes: Buffer.from(await io().writeBinary(d)),
      datum: mapVector(mid, (v) => round(-v, 5)),
      size: mapVector(span(box), (v) => round(v, 5)),
    }
  }
}
// Flatten a single local GLB (or an authored root node) while retaining the embedded
// texture graph. Authoring object names and extras do not leave the project.
export async function readGLB(bytes: Buffer) {
  const { desc: g } = readHeader(bytes)
  const known = new Set(ALL_EXTENSIONS.map((e) => e.EXTENSION_NAME))
  need(!(g.extensionsUsed || []).some((k) => !known.has(k)), '含有本库不支持的 glTF 扩展')
  need(
    !g.meshes?.some((m) => m.primitives.some((p) => p.targets || (p.mode ?? 4) !== 4)),
    '模型库仅接收静态三角网格',
  )
  const reader = io()
  const doc = await reader.readBinary(bytes)
  const root = doc.getRoot(),
    scene = root.getDefaultScene() || root.listScenes()[0]
  need(scene, 'GLB 没有可读场景')
  return { doc, root, scene }
}
export async function normalizeGLB(
  bytes: Buffer,
  { part = '', datum, check = true }: { part?: string; datum?: number[]; check?: boolean } = {},
) {
  if (check) await inspectModel(bytes)
  const { doc, scene } = await readGLB(bytes)
  const active: Node[] = []
  scene.traverse((n) => {
    if (part && (n.getExtras().partscopeId || n.getName()) === part) active.push(n)
  })
  if (part) need(active.length === 1, '所选零件不唯一，无法提取')
  const source = part ? at(active, 0) : scene
  const ref = part ? new Matrix4().fromArray(at(active, 0).getWorldMatrix()).invert() : new Matrix4()
  const dst = new Document().setLogger(logger),
    slot = dst.createMesh('package'),
    unit = dst.createNode('body').setMesh(slot)
  const draw = dst.createScene().addChild(unit)
  dst.getRoot().setDefaultScene(draw)
  for (const ext of doc.getRoot().listExtensionsUsed()) {
    const type = ALL_EXTENSIONS.find((E) => E.EXTENSION_NAME === ext.extensionName)
    need(concrete(type), '含有本库不支持的 glTF 扩展')
    dst.createExtension(type).setRequired(ext.isRequired())
  }
  let count = 0
  source.traverse((node) => {
    const m = node.getMesh()
    if (!m) return
    const frame = ref.clone().multiply(new Matrix4().fromArray(node.getWorldMatrix()))
    need(frame.determinant() > 1e-13, '请在输出 GLB 前应用镜像与缩放，修正面朝向')
    for (const old of m.listPrimitives()) {
      need(old.getAttribute('NORMAL') && old.getMaterial(), '每个面需要法线和 PBR 材质')
      const vertices = old.getIndices() || old.getAttribute('POSITION')
      need(vertices, 'Missing mesh coordinates')
      count += vertices.getCount() / 3
      need(count <= 650000, '单件模型超过 65 万三角面，请先清理隐藏实体')
      const next = copyToDocument(dst, doc, [old]).get(old)
      need(next instanceof Primitive, 'Missing primitive')
      transformPrimitive(next, frame.toArray())
      slot.addPrimitive(next)
    }
  })
  need(count > 0, '选中节点下没有实体')
  const bounds = getBounds(draw),
    center = centered(bounds)
  const size = mm(span(bounds))
  need(
    size.every((n) => n >= 0.005 && n <= 1100),
    '尺寸或单位异常。GLB 使用米，最大边为 1100 mm',
  )
  const transform = new Matrix4().makeTranslation(...mapVector(center, (v) => -v))
  for (const prim of slot.listPrimitives()) transformPrimitive(prim, transform.toArray())
  for (const obj of dst
    .getGraph()
    .listEdges()
    .map((edge) => edge.getChild())) {
    obj.setName?.('')
    obj.setExtras?.({})
  }
  unit.setName('body')
  await dst.transform(prune({ keepAttributes: true }), unpartition())
  const result = Buffer.from(await io().writeBinary(dst))
  return { bytes: result, size, datum: datum || mm(mapVector(center, (v) => -v)) }
}
export async function meshInfo(bytes: Buffer) {
  const { root, scene } = await readGLB(bytes)
  const bb = getBounds(scene),
    size = mm(span(bb)),
    center = mm(centered(bb))
  need(
    center.every((v) => Math.abs(v) < 0.0009),
    '库模型的局部坐标未居中',
  )
  need(
    size.every((v) => v >= 0.005 && v < 1100),
    '库模型外形超出合理范围',
  )
  const nodes = scene.listChildren()
  const mesh = nodes[0]?.getMesh()
  need(nodes.length === 1 && mesh && !nodes[0]?.listChildren().length, '模型库需要单一几何根节点')
  let triangles = 0
  for (const p of mesh.listPrimitives()) {
    need(p.getMaterial() && p.getAttribute('NORMAL'), '网格法线或材质不完整')
    const vertices = p.getIndices() || p.getAttribute('POSITION')
    need(vertices, 'Missing mesh coordinates')
    triangles += vertices.getCount() / 3
  }
  return { size, triangles, materials: root.listMaterials().length, images: root.listTextures().length }
}
export async function arrays(
  bytes: Buffer,
  { assembly = false, only }: { assembly?: boolean; only?: Iterable<string> } = {},
) {
  const { scene } = await readGLB(bytes)
  // The recipe writer already transforms vertices and normals into the same
  // assembly frame. Library entries are normalized to a single body.
  const bodies: Node[] = []
  // A part with multiple solids has a transform-only parent. Follow its
  // children in world coordinates so the review image includes every mesh.
  // Pick complete, named assemblies before decoding textures. All primitives of
  // one multi-solid part must survive (or disappear) together in strip views.
  const include = only ? new Set(only) : null,
    owners = new Map<Node, string>()
  for (const root of scene.listChildren()) {
    const id = root.getExtras().partscopeId
    const owner = (typeof id === 'string' && id) || root.getName()
    if (include && !include.has(owner)) continue
    root.traverse((node) => {
      if (node.getMesh() && (assembly || !bodies.length)) {
        bodies.push(node)
        owners.set(node, owner)
      }
    })
  }
  const images = new Map<Texture, { data: Buffer; width: number; height: number }>()
  const groups: MeshGroup[] = []
  for (const node of bodies)
    for (const prim of node.getMesh()?.listPrimitives() || []) {
      const m = prim.getMaterial(),
        pos = prim.getAttribute('POSITION')
      const coords = pos?.getArray(),
        normal = prim.getAttribute('NORMAL')?.getArray(),
        owner = owners.get(node)
      need(m && pos && coords && normal && owner !== undefined, 'Missing mesh data')
      let paint: MeshGroup['paint']
      if (assembly) {
        const texture = m.getBaseColorTexture(),
          info = m.getBaseColorTextureInfo()
        const uv = prim.getAttribute('TEXCOORD_0')?.getArray()
        if (texture && uv && !images.has(texture)) {
          const sharp = (await import('sharp')).default
          const image = texture.getImage()
          need(image, 'Missing texture data')
          const {
            data,
            info: { width, height },
          } = await sharp(image)
            .ensureAlpha()
            .toColourspace('srgb')
            .raw()
            .toBuffer({ resolveWithObject: true })
          images.set(texture, { data, width, height })
        }
        const mode = m.getAlphaMode()
        paint = {
          map: texture && uv ? images.get(texture) : null,
          uv,
          wrapX: info?.getWrapS(),
          wrapY: info?.getWrapT(),
          cut: mode === 'MASK' ? m.getAlphaCutoff() : 0,
          alpha: mode === 'OPAQUE' ? 1 : m.getBaseColorFactor()[3],
          mode,
        }
      }
      const positions = Float64Array.from(coords, (v) => v * 1000),
        normals = normal.slice()
      if (assembly) {
        const mtx = new Matrix4().fromArray(node.getWorldMatrix())
        const n = new Matrix3().getNormalMatrix(mtx),
          v = new Vector3()
        mtx.elements[12] *= 1e3
        mtx.elements[13] *= 1e3
        mtx.elements[14] *= 1e3
        if (!mtx.equals(new Matrix4()))
          for (let i = 0; i < positions.length; i += 3) {
            v.fromArray(positions, i).applyMatrix4(mtx).toArray(positions, i)
            v.fromArray(normals, i).applyMatrix3(n).normalize().toArray(normals, i)
          }
      }
      const style: SurfaceStyle = [
        m.getBaseColorFactor().slice(0, 3),
        m.getMetallicFactor(),
        m.getRoughnessFactor(),
      ]
      groups.push({
        owner,
        paint,
        key: m.getName(),
        style,
        p: positions,
        n: normals,
        i: prim.getIndices()?.getArray() || Uint32Array.from({ length: pos.getCount() }, (_, i) => i),
      })
    }
  if (assembly) groups.sort((a, b) => Number(a.paint?.mode === 'BLEND') - Number(b.paint?.mode === 'BLEND'))
  return groups
}
export interface MeshGroup {
  owner: string
  key: string
  style: SurfaceStyle
  p: Float64Array
  n: TypedArray
  i: TypedArray
  paint?: {
    map?: { data: Buffer; width: number; height: number } | null
    uv?: TypedArray | null
    wrapX?: number
    wrapY?: number
    cut: number
    alpha: number
    mode: 'MASK' | 'OPAQUE' | 'BLEND'
  }
}
