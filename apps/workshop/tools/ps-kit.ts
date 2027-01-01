import type { Material, Texture, TypedArray, GLTF, Extension, Node as GltfNode } from '@gltf-transform/core'
import type { Finish } from '../engine/crew/four/optics.ts'
import type { Triple, Pair } from '@partscope/fit/types'
import type { Dimensions, StationProduct } from './ps/station.ts'
import { vector, at as value } from '../engine/coordinates.ts'
interface PartInput {
  id: string
  name?: string
  label?: string
  kind?: string
  grade?: string
  level?: string
  side?: string
  detail?: string
  description?: string
  explode?: number[]
  explodeWindow?: unknown
  center?: number[]
  size?: number[]
  parent?: string
  hotspot?: boolean
  evidenceKind?: string
}
type PartRecord = Omit<PartInput, 'explodeWindow'> & {
  label: string
  kind: string
  grade: string
  level: string
  side: string
  detail: string
  explode: Triple
  explodeWindow?: Pair
}
interface Baseline {
  id: string
  category: string
  dimensions: Dimensions
  components?: PartInput[]
  identity?: { name: string; sku: string; manufacturer: string }
  model?: string | null
  explodeSpace?: string
  skill?: { explodeSpace?: string }
}
interface Stock {
  key: string
  license: string
  title: string
  credit: string
  url: string
  revision: string
}
type Style = Finish & {
  opacity?: number
  doubleSided?: boolean
  printKey?: number
  alphaMode?: ReturnType<Material['getAlphaMode']>
  alphaCutoff?: number
}
type Shapes = [Mesh, Matrix4][]
// PartScope script API. Design-space lengths are millimetres. glTF always uses metres.
import type { BufferGeometry } from 'three'
import fs from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Document, getBounds, Logger, Mesh } from '@gltf-transform/core'
import {
  copyToDocument,
  createDefaultPropertyResolver,
  dedup,
  unpartition,
  prune,
} from '@gltf-transform/functions'
import { Matrix4, Vector3, Euler, PlaneGeometry } from 'three'
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import sharp from 'sharp'
import { readGLB } from '../engine/stock/shape.ts'
import { surfaceUV } from './ps/surface.ts'
export { surfaceUV, flatCaps } from './ps/surface.ts'
import { componentIO } from './ps/precision.ts'
import { materials } from '../engine/crew/geometry/finish.ts'
import { optics } from '../engine/crew/four/optics.ts'
import { finishTangents } from '../engine/crew/four/assembly.ts'
import { readJSON, writeJSON, save } from './ps/common.ts'
import { validExplodeWindow } from '../lib/motion-space.ts'
const round = (values: number[]) => vector(values.map((n) => +n.toFixed(5)))
const at = (rot: number[], c: number[]) =>
  new Matrix4()
    .makeRotationFromEuler(new Euler(...vector(rot.map((a) => (a * Math.PI) / 180)), 'XYZ'))
    .setPosition(...vector(c))
const dimensions = (b: Dimensions) => [b.width, b.height, b.depth]
const asMM = (b: ReturnType<typeof getBounds>) => ({
  center: vector(b.min.map((v, i) => 500 * (v + value(b.max, i)))),
  size: vector(b.min.map((v, i) => 1000 * (value(b.max, i) - v))),
})
const exists = (f: string) => fs.existsSync(f)
const vec = (v: unknown): v is Triple => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
function partExtras(n: GltfNode, record: PartRecord) {
  const { id, grade, explode, explodeWindow } = record
  if (explodeWindow !== undefined && !validExplodeWindow(explodeWindow))
    throw Error('爆炸时间窗应满足 0 ≤ 起点 < 终点 ≤ 1 · ' + id)
  const extras: ReturnType<GltfNode['getExtras']> = { ...n.getExtras(), partscopeId: id, grade, explode }
  if (explodeWindow) extras.explodeWindow = explodeWindow
  else delete extras.explodeWindow
  return extras
}
const preset: Record<string, Style> = {
  epoxy: { color: '#353538', metalness: 0.01, roughness: 0.59, texture: 'polymer', grain: 0.44 },
  mirror: { color: '#c7c6c4', metalness: 0.99, roughness: 0.072 },
  cnc: { color: '#898c93', metalness: 0.91, roughness: 0.31, texture: 'milled', grain: 0.15 },
  brushed: {
    color: '#c1c0bf',
    metalness: 0.94,
    roughness: 0.29,
    texture: 'brushed',
    grain: 0.23,
    anisotropy: 0.42,
  },
  smoke: { color: '#17191c', metalness: 0, roughness: 0.055, coat: 1, coatRough: 0.042, ior: 1.51 },
  solder: { color: '#cac8c3', metalness: 0.89, roughness: 0.31, texture: 'matte', grain: 0.11 },
  pcb: {
    color: '#21272a',
    metalness: 0.025,
    roughness: 0.46,
    texture: 'polymer',
    grain: 0.18,
    coat: 0.25,
    coatRough: 0.42,
  },
}
export async function openProduct(
  url: string | URL,
  {
    empty = false,
    baseline = 'input/baseline.json',
    base: input,
  }: { empty?: boolean; baseline?: string; base?: Baseline } = {},
) {
  const dir = dirname(
    url instanceof URL || String(url).startsWith('file:') ? fileURLToPath(url) : resolve(url),
  )
  const meta = resolve(dir, baseline),
    base = input || readJSON<Baseline>(meta)
  const seed =
    empty || !base.model ? null : await readGLB(fs.readFileSync(resolve(dirname(meta), base.model)))
  const doc = seed?.doc || new Document(),
    scene = seed?.scene || doc.createScene('Product'),
    root = doc.getRoot()
  doc.setLogger(new Logger(Logger.Verbosity.ERROR))
  root.setDefaultScene(scene)
  const buffer = root.listBuffers()[0] || doc.createBuffer()
  const parts = new Map<string, PartRecord>(),
    owners = new Map<string, GltfNode>(),
    materialCache = new Map<string, Promise<Material>>()
  const stockCache = new Map<string, { r: Stock; shapes: Shapes }>(),
    stockUsage = new Map<string, Stock & { ids: string[] }>(),
    mapCache = new Map<string | Buffer, Texture>()
  // Frozen workshop snapshots use drawing coordinates. Normalize inherited
  // releases at import so a stock piece and a newly drawn one share a space.
  const defs = new Map<string, PartInput>(
    base.components?.map((c) => [
      c.id,
      base.explodeSpace === 'world' || base.skill?.explodeSpace === 'world' || !vec(c.explode)
        ? c
        : { ...c, explode: [c.explode[0], -c.explode[1], c.explode[2]] },
    ]) || [],
  )
  const finishSurface = materials(doc),
    xyz = (x: number, y: number, z = 0): [number, number, number] => [
      x - base.dimensions.width / 2,
      base.dimensions.height / 2 - y,
      z,
    ]
  const node = (id: string | GltfNode) => {
    const key = typeof id === 'string' ? id : id.getExtras().partscopeId
    return typeof key === 'string' ? owners.get(key) : undefined
  }
  const parent = (id: string | GltfNode) => {
    const obj = node(id)
    if (!obj) throw Error('找不到分件 ' + id)
    return obj
  }
  const register = (n: GltfNode, c: PartInput) => {
    const label = c.name || c.label || c.id
    const grade =
      c.grade ||
      (c.level === 'verified'
        ? 'verified'
        : c.level === 'observed' || c.level === 'corroborated'
          ? 'observed'
          : 'inferred')
    const { explodeWindow } = c
    if (explodeWindow !== undefined && (!Array.isArray(explodeWindow) || !validExplodeWindow(explodeWindow)))
      throw Error('爆炸时间窗应满足 0 ≤ 起点 < 终点 ≤ 1 · ' + c.id)
    const explode = c.explode || [0, 0, 0]
    if (!vec(explode)) throw Error('爆炸向量错误 ' + c.id)
    const record: PartRecord = {
      ...c,
      explodeWindow,
      label,
      kind: c.kind || 'part',
      grade,
      level: grade,
      side: c.side || 'front',
      detail: c.detail || c.description || '',
      explode,
    }
    n.setName(c.id).setExtras(partExtras(n, record))
    parts.set(c.id, record)
    owners.set(c.id, n)
    return n
  }
  for (const n of root.listNodes()) {
    const id = n.getExtras().partscopeId
    if (typeof id === 'string' && id) {
      if (owners.has(id)) throw Error('重复分件 ' + id)
      register(n, defs.get(id) || { id })
    }
  }
  function part(c: PartInput) {
    if (!c?.id) throw Error('分件缺少 id')
    let n = owners.get(c.id)
    if (!n) {
      n = doc.createNode(c.id)
      scene.addChild(n)
    }
    return register(n, { ...parts.get(c.id), ...c })
  }
  function remove(id: string | string[]): boolean | void {
    if (Array.isArray(id)) return id.forEach(remove)
    const n = owners.get(id)
    if (!n) return false
    const family: GltfNode[] = []
    n.traverse((q) => family.push(q))
    for (const q of family.reverse()) {
      const name = q.getExtras().partscopeId
      if (typeof name === 'string' && name) {
        owners.delete(name)
        parts.delete(name)
      }
      q.dispose()
    }
    return true
  }
  async function material(name: string, style: Style = {}) {
    const f = { ...preset[name], ...style },
      cacheKey = JSON.stringify([name, f])
    const cached = materialCache.get(cacheKey)
    if (cached) return cached
    const pending = (async () => {
      const m = await finishSurface({ material: name }, { finish: f })
      m.setName(name)
      if (f.opacity != null)
        m.setBaseColorFactor([...vector(m.getBaseColorFactor()), f.opacity]).setAlphaMode('BLEND')
      if (f.doubleSided) m.setDoubleSided(true)
      return optics(doc, m, f)
    })()
    materialCache.set(cacheKey, pending)
    return pending
  }
  const acc = (a: import('three').TypedArray, type: GLTF.AccessorType) => {
    if (a instanceof Int32Array || a instanceof Uint8ClampedArray)
      throw Error('Unsupported glTF attribute storage')
    const raw: TypedArray = a.slice()
    return doc.createAccessor().setType(type).setBuffer(buffer).setArray(raw)
  }
  const relative = (obj: GltfNode, world: Matrix4) =>
    new Matrix4().fromArray(obj.getWorldMatrix()).invert().multiply(world).toArray()
  function add(obj: GltfNode, mesh: Mesh, world: Matrix4, name?: string) {
    const child = doc
      .createNode(name || obj.getName() + ' / ' + (obj.listChildren().length + 1))
      .setMesh(mesh)
      .setMatrix(relative(obj, world))
    obj.addChild(child)
    return child
  }
  function mesh(id: string | GltfNode, geo: BufferGeometry, mat: Material, options: { name?: string } = {}) {
    const obj = parent(id)
    if (!geo?.isBufferGeometry || !mat?.getNormalTexture)
      throw Error(obj.getName() + ' 需要 Three.BufferGeometry 及 await p.material 的结果')
    const attrs = geo.getAttribute('position')
    if (!attrs || attrs.count < 3) throw Error('空网格 ' + obj.getName())
    const usesTexture = !!(
      mat.getNormalTexture() ||
      mat.getBaseColorTexture() ||
      mat.getEmissiveTexture() ||
      mat.getMetallicRoughnessTexture()
    )
    // Mesh-local coordinates avoid precision loss when instancing small contacts far from the board centre.
    const g = geo.clone()
    g.computeBoundingBox()
    if (!g.boundingBox) throw Error('Missing geometry bounds')
    const c = g.boundingBox.getCenter(new Vector3())
    if (!c.toArray().every(Number.isFinite)) throw Error('无效坐标 ' + obj.getName())
    g.translate(-c.x, -c.y, -c.z)
    if (!g.getAttribute('normal')) g.computeVertexNormals()
    if (!usesTexture) g.deleteAttribute('uv')
    if (usesTexture && !g.getAttribute('uv')) surfaceUV(g)
    const geo2 = g.index ? g : mergeVertices(g, 0.000001)
    geo2.scale(0.001, 0.001, 0.001)
    geo2.normalizeNormals()
    if (mat.getNormalTexture() || mat.getExtension('KHR_materials_anisotropy')) finishTangents(geo2)
    const prim = doc.createPrimitive().setMaterial(mat)
    for (const [k, a, t] of [
      ['POSITION', 'position', 'VEC3'],
      ['NORMAL', 'normal', 'VEC3'],
      ['TEXCOORD_0', 'uv', 'VEC2'],
      ['TANGENT', 'tangent', 'VEC4'],
    ] as const) {
      const attr = geo2.getAttribute(a)
      if (!attr) continue
      prim.setAttribute(k, acc(attr.array, t))
    }
    if (!geo2.index) throw Error('Missing mesh indices')
    prim.setIndices(acc(geo2.index.array, 'SCALAR'))
    const raw = doc.createMesh().addPrimitive(prim)
    const child = add(
      obj,
      raw,
      new Matrix4().makeTranslation(...c.multiplyScalar(0.001).toArray()),
      options.name,
    )
    g.dispose()
    if (g !== geo2) geo2.dispose()
    return child
  }
  async function stock(id: string | GltfNode, path: string, center: Triple, rot: Triple = [0, 0, 0]) {
    const obj = parent(id),
      file = resolve(dir, path)
    if (!stockCache.has(file)) {
      const sidecar = file.replace(/\.glb$/i, '.json')
      if (!exists(sidecar)) throw Error('缺导出件的同名库记录，请用 ps-stock export ' + file)
      const r = readJSON<Stock>(sidecar)
      if (!r.key || !r.license) throw Error('非库件导出记录 ' + file)
      const loaded = await readGLB(fs.readFileSync(file))
      const resolver = createDefaultPropertyResolver(doc, loaded.doc)
      for (const ext of loaded.root.listExtensionsUsed())
        if (!root.listExtensionsUsed().some((s) => s.extensionName === ext.extensionName))
          doc
            .createExtension(ext.constructor as new (doc: Document) => Extension)
            .setRequired(ext.isRequired())
      const source = loaded.root.listMeshes(),
        copies = copyToDocument(doc, loaded.doc, source, resolver)
      const shapes: Shapes = [],
        center = vector(asMM(getBounds(loaded.scene)).center.map((v) => -v / 1000))
      loaded.scene.traverse((n) => {
        const mesh = n.getMesh()
        if (!mesh) return
        const copy = copies.get(mesh)
        if (!(copy instanceof Mesh)) throw Error('Missing stock mesh')
        shapes.push([
          copy,
          new Matrix4().makeTranslation(...center).multiply(new Matrix4().fromArray(n.getWorldMatrix())),
        ])
      })
      stockCache.set(file, { r, shapes })
    }
    const stored = stockCache.get(file)
    if (!stored) throw Error('Missing stock ' + file)
    const { r, shapes } = stored,
      m = at(
        rot,
        center.map((v) => v / 1000),
      )
    const { key, title, credit, url, license, revision } = r
    const usage = stockUsage.get(key) ?? { key, title, credit, url, license, revision, ids: [] }
    usage.ids.push(obj.getName())
    stockUsage.set(key, usage)
    return shapes.map(([geometry, pose]) => add(obj, geometry, m.clone().multiply(pose), key))
  }
  async function decal(
    id: string | GltfNode,
    file: string | Buffer,
    c: Triple,
    size: Pair,
    rot: Triple = [0, 0, 0],
    opt: Style = {},
  ) {
    const key = Buffer.isBuffer(file) ? file : resolve(dir, file)
    if (!mapCache.has(key)) {
      const png = await sharp(key).png().toBuffer()
      mapCache.set(key, doc.createTexture('print').setImage(new Uint8Array(png)).setMimeType('image/png'))
    }
    const m = await material('print', {
      color: '#ffffff',
      metalness: 0,
      roughness: 0.52,
      ...opt,
      printKey: [...mapCache.keys()].indexOf(key),
    })
    const texture = mapCache.get(key)
    if (!texture) throw Error('Missing decal texture')
    m.setBaseColorTexture(texture).setAlphaMode(opt.alphaMode || 'BLEND')
    if (opt.alphaCutoff != null) m.setAlphaCutoff(opt.alphaCutoff)
    if ((opt.emission ?? 0) > 0) m.setEmissiveTexture(texture)
    const g = new PlaneGeometry(...size),
      uv = g.getAttribute('uv')
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i))
    g.applyMatrix4(at(rot, c))
    const child = mesh(id, g, m)
    g.dispose()
    return child
  }
  async function finish(config: Partial<StationProduct> = {}) {
    const { id, category, identity } = base,
      dims = config.dimensions || base.dimensions
    if (!vec(dimensions(dims)) || dimensions(dims).some((v) => v <= 0)) throw Error('请填写三轴毫米尺寸')
    if (!parts.size) throw Error('空产品')
    const sceneBox = asMM(getBounds(scene))
    if (!vec(sceneBox.center)) throw Error('没有有效几何')
    const move = sceneBox.center.map((n) => -0.001 * n)
    for (const n of scene.listChildren())
      n.setTranslation(vector(n.getTranslation().map((v, i) => v + value(move, i))))
    const components: (PartRecord & { center: Triple; size: Triple })[] = []
    for (const [key, meta] of parts) {
      const n = parent(key),
        box = asMM(getBounds(n))
      if (!vec(box.center)) throw Error('没有几何的分件 ' + key)
      const center = round([box.center[0] + dims.width / 2, dims.height / 2 - box.center[1], box.center[2]])
      n.setExtras(partExtras(n, meta))
      components.push({ ...meta, center, size: round(box.size), level: meta.grade })
    }
    await doc.transform(
      prune({ keepLeaves: false, keepAttributes: true, keepSolidTextures: true }),
      dedup(),
      unpartition(),
    )
    const glb = Buffer.from(await componentIO().writeBinary(doc))
    const product = {
      id,
      category,
      name: identity?.name,
      sku: identity?.sku,
      brand: identity?.manufacturer,
      explodeSpace: 'world',
      ...config,
      dimensions: dims,
      components,
      stock: [...stockUsage.values()],
      model: 'product.glb',
      measured: round(sceneBox.size),
      centerShift: round(move.map((v) => v * 1000)),
    }
    save(resolve(dir, 'product.glb'), glb)
    writeJSON(resolve(dir, 'product.json'), product)
    return product
  }
  return { doc, root, scene, base, parts, node, part, remove, xyz, mesh, material, stock, decal, finish, dir }
}
