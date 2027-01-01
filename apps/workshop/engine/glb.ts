import type { GLTF } from '@gltf-transform/core'
import type { InspectedModel, MeshRecord, Vector } from './project-types.ts'
import validator from 'gltf-validator'
import { measuredBody } from './mounted.ts'
import { Matrix4, Vector3, Quaternion, Box3 } from 'three'
import { at, axes, mapVector } from './coordinates.ts'
import { need, round } from './util.ts'
import { policy } from '../rules/contract.ts'
import { bounds, rectCorners } from '../lib/spatial.ts'

export const modelReader = 'glb-static/1.0'
export function readHeader(bytes: Buffer) {
  need(bytes.length > 36 && bytes.length <= policy.maxAssetMiB * 1024 ** 2, 'GLB 为空或超出单个模型上限')
  need(
    bytes.readUInt32LE(0) === 0x46546c67 &&
      bytes.readUInt32LE(4) === 2 &&
      bytes.readUInt32LE(8) === bytes.length,
    '请输入完整的 glTF 2.0 二进制 GLB',
  )
  const len = bytes.readUInt32LE(12),
    bin = 28 + len
  need(
    len <= 16 * 1024 ** 2 &&
      bytes.readUInt32LE(16) === 0x4e4f534a &&
      bin <= bytes.length &&
      bytes.readUInt32LE(24 + len) === 0x004e4942,
    'GLB 必须包含 JSON 与一个内嵌二进制数据段',
  )
  const desc: GLTF.IGLTF = JSON.parse(bytes.toString('utf8', 20, 20 + len))
  need(
    desc.asset?.version === '2.0' &&
      desc.buffers?.length === 1 &&
      desc.buffers[0] &&
      !desc.buffers[0].uri &&
      !desc.images?.some((i) => i.uri),
    '在线资源与外部纹理不能用于自包含交付。请嵌入 GLB。',
  )
  need(
    !desc.extensionsUsed?.some((n) =>
      [
        'KHR_draco_mesh_compression',
        'EXT_meshopt_compression',
        'EXT_mesh_gpu_instancing',
        'KHR_texture_basisu',
        'EXT_texture_webp',
      ].includes(n),
    ),
    '请使用未压缩几何的校验版 GLB 并将实例实体化，纹理使用 PNG 或 JPEG',
  )
  need(
    !desc.animations?.length && !desc.skins?.length && !desc.accessors?.some((a) => a.sparse),
    '验收使用静态网格。请应用变换、蒙皮和稀疏访问器。',
  )
  need(
    (desc.nodes?.length || 0) <= 60000 && (desc.images || []).length <= 180,
    '模型节点或纹理数量超出检查上限',
  )
  need(
    !desc.nodes?.some(
      (a) =>
        a.extras?.partscopeGuide || a.extras?.partscopeProxy || /^PS[._-](GUIDE|PROXY)/i.test(a.name || ''),
    ),
    '模型包含制作参考框，请只导出实体，排除 PS.GUIDE',
  )
  return { desc, bin }
}
export async function inspectModel(bytes: Buffer): Promise<InspectedModel> {
  const { desc: g, bin } = readHeader(bytes)
  const report = await validator.validateBytes(new Uint8Array(bytes), { uri: 'candidate.glb', maxIssues: 55 })
  need(
    report.issues.numErrors === 0,
    'glTF 校验失败。' +
      report.issues.messages
        .filter((m) => m.severity === 0)
        .slice(0, 3)
        .map((m) => m.code + ' ' + m.pointer)
        .join(' / '),
  )
  const materialList = (g.materials || []).map((m) => {
    const p = m.pbrMetallicRoughness
    return {
      name: m.name || '',
      pbr: !!p || !!m.normalTexture,
      metal: p?.metallicFactor ?? 1,
      rough: p?.roughnessFactor ?? 1,
      normal: !!m.normalTexture,
      ao: !!m.occlusionTexture,
      base: !!p?.baseColorTexture,
      unlit: !!m.extensions?.KHR_materials_unlit,
    }
  })
  const meshNodes: MeshRecord[] = [],
    active = new Set<number>()
  let triangles = 0,
    vertices = 0,
    normalMissing = 0,
    noPBR = 0
  const whole = new Box3()
  const sample = new Vector3(),
    mats = new Set<number>()
  function walk(idx: number, outer: Matrix4, ancestor: MeshRecord['chain'], depth: number) {
    const node = g.nodes?.[idx]
    need(depth < 90 && !active.has(idx) && node, '场景树不可用或存在循环')
    active.add(idx)
    const local = node.matrix
      ? new Matrix4().fromArray(node.matrix)
      : new Matrix4().compose(
          new Vector3(...(node.translation || [0, 0, 0])),
          new Quaternion(...(node.rotation || [0, 0, 0, 1])),
          new Vector3(...(node.scale || [1, 1, 1])),
        )
    const world = outer.clone().multiply(local)
    const label = node.extras?.partscopeId || node.name || ''
    const chain = label ? [...ancestor, { name: String(label), idx }] : ancestor
    if (node.mesh != null) {
      const mesh = g.meshes?.[node.mesh],
        box = new Box3()
      need(mesh, 'Missing mesh')
      for (const p of mesh.primitives) {
        need((p.mode ?? 4) === 4 && !p.targets, '请提交三角面静态网格')
        const position = p.attributes.POSITION
        const a = position == null ? undefined : g.accessors?.[position]
        need(a?.type === 'VEC3' && a.componentType === 5126, 'POSITION 须使用 XYZ 浮点坐标')
        const view = a.bufferView == null ? undefined : g.bufferViews?.[a.bufferView]
        need(view, 'Missing geometry buffer')
        const start = bin + (view.byteOffset || 0) + (a.byteOffset || 0),
          stride = view.byteStride || 12
        vertices += a.count
        need(vertices < 18000000, '用于校验的网格顶点过多，请按实际部件分件')
        const indices = p.indices != null ? g.accessors?.[p.indices] : a
        need(indices, 'Missing triangle indices')
        triangles += indices.count / 3
        if (p.attributes.NORMAL == null) normalMissing++
        const surface = p.material == null ? undefined : materialList[p.material]
        if (!surface?.pbr || surface.unlit) noPBR++
        if (p.material != null) mats.add(p.material)
        for (let i = 0; i < a.count; i++) {
          const j = start + stride * i
          sample
            .set(bytes.readFloatLE(j), bytes.readFloatLE(j + 4), bytes.readFloatLE(j + 8))
            .applyMatrix4(world)
            .multiplyScalar(1000)
          box.expandByPoint(sample)
        }
      }
      if (!box.isEmpty()) {
        meshNodes.push({
          index: idx,
          chain,
          min: mapVector(box.min.toArray(), (v) => round(v)),
          max: mapVector(box.max.toArray(), (v) => round(v)),
        })
        whole.union(box)
      }
    }
    for (const child of node.children || []) walk(child, world, chain, depth + 1)
    active.delete(idx)
  }
  for (const idx of g.scenes?.[g.scene ?? 0]?.nodes || []) walk(idx, new Matrix4(), [], 0)
  need(meshNodes.length && triangles > 0 && !whole.isEmpty(), '默认场景没有可见实体')
  const size = mapVector(whole.getSize(new Vector3()).toArray(), (v) => round(v)),
    center = mapVector(whole.getCenter(new Vector3()).toArray(), (v) => round(v))
  need(
    size.every((v) => v > 0 && Number.isFinite(v) && v < 10000000),
    '整体包围盒没有厚度或单位不明确',
  )
  return {
    version: modelReader,
    meshNodes,
    size,
    center,
    vertices,
    triangles: Math.round(triangles),
    normalMissing,
    noPBR,
    materials: [...mats].map((i) => at(materialList, i)),
    images: g.images?.length || 0,
    validator: validator.version(),
    messages: report.issues.messages
      .filter((m) => m.severity === 1)
      .slice(0, 12)
      .map((m) => m.code + ' ' + (m.pointer || '')),
  }
}
export function assessModel(doc: import('./mounted.ts').AssemblyInput, meta: InspectedModel) {
  const { width, height, depth } = doc.identity,
    errors: { code: string; message: string; ids: string[] }[] = [],
    warnings: { code: string; message: string }[] = []
  const claims = new Map(doc.bom.parts.filter((p) => p.physical).map((p) => [p.id, p]))
  const boundsByPart = new Map<string, Box3>(),
    nodes = new Map<string, number>()
  let unmapped = 0
  const error = (code: string, message: string, ids: string[] = []) => {
    if (errors.length < 120) errors.push({ code, message, ids })
  }
  if (meta.normalMissing) error('normal', meta.normalMissing + ' 个网格缺少法线')
  if (meta.noPBR) error('material', meta.noPBR + ' 个网格缺少可受光的金属度与粗糙度材质')
  const body = measuredBody(doc, meta, error)
  const differs = (actual: Vector, expected: Vector) =>
    axes.some((i) => Math.abs(actual[i] - expected[i]) > Math.max(1, expected[i] * policy.maxScaleRatio))
  if (differs(body.size, [width, height, depth]))
    error('dimensions', '整体外形与标称尺寸不符，GLB 应使用米制单位。实测 ' + meta.size.join(' × ') + ' mm')
  if (body.center.some((v) => Math.abs(v) > policy.maxBoundsErrorMM))
    error(
      'center',
      body === meta
        ? '模型没有以外形中心为原点'
        : '装机态 PCB 与配准基准偏差超过 ' + policy.maxBoundsErrorMM + ' mm',
    )
  if (meta.messages.length)
    warnings.push({ code: 'validator', message: 'glTF 校验器提示 ' + meta.messages.slice(0, 3).join('、') })
  for (const q of meta.meshNodes) {
    const anchor = q.chain.filter((a) => claims.has(a.name)).at(-1)
    if (!anchor) {
      unmapped++
      continue
    }
    const key = anchor.name
    if (nodes.has(key) && nodes.get(key) !== anchor.idx)
      error('duplicate_node', key + ' 对应多个同名节点', [key])
    nodes.set(key, anchor.idx)
    const box = boundsByPart.get(key) || new Box3()
    box.expandByPoint(new Vector3(...q.min))
    box.expandByPoint(new Vector3(...q.max))
    boundsByPart.set(key, box)
  }
  if (unmapped) error('unmapped', unmapped + ' 个几何节点没有关联清单中的独立零件或父件')
  const mapped: Record<string, number> = Object.create(null)
  for (const p of claims.values()) {
    const box = boundsByPart.get(p.id),
      index = nodes.get(p.id)
    if (!box || index == null) {
      error('missing_node', p.id + ' 没有对应的 GLB 实体，请检查节点名或 extras.partscopeId', [p.id])
      continue
    }
    const c = box.getCenter(new Vector3()),
      sz = box.getSize(new Vector3())
    const err = Math.hypot(c.x + width / 2 - p.x, height / 2 - c.y - p.y, c.z - p.z)
    if (err > policy.maxCenterErrorMM)
      error('node_center', p.id + ' 中心与清单偏差 ' + round(err, 2) + ' mm', [p.id])
    const size = bounds(rectCorners(p))
    if (differs(sz.toArray(), [size.w, size.h, p.d]))
      error(
        'node_bounds',
        p.id +
          ' 外形与清单不同，实测 ' +
          sz
            .toArray()
            .map((v) => round(v, 2))
            .join(' × ') +
          ' mm',
        [p.id],
      )
    if (sz.x < 0.001 || sz.y < 0.001 || sz.z < 0.001) error('sheet', p.id + ' 没有实体厚度', [p.id])
    mapped[p.id] = index
  }
  return { errors, warnings, mapped }
}
