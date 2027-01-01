import type {
  MeasuredPart,
  MeasuredFace,
  MeasuredAssembly,
  ProbeLine,
  ProbeHit,
  ProbeReport,
} from '../../production/types.ts'
import type { AssemblyRecipe } from './types.ts'
import type { Project, BomPart, StockLock, Vector } from '../../project-types.ts'
import type { Mesh, Texture } from '@gltf-transform/core'
import type { Library } from '../../library.ts'
import sharp from 'sharp'
import { Matrix4, Vector3, Quaternion } from 'three'
import { need, requireValue, hash, sha } from '../../util.ts'
import { assessModel, inspectModel } from '../../glb.ts'
import { verifyStock, placements } from '../../stock/bindings.ts'
import { readGLB } from '../../stock/shape.ts'
import { plugins } from '../../production/extensions.ts'
import { execute, verifyProbe } from '../../production/gauges.ts'
import { verifyEdge } from '../../production/dram/gauge.ts'
import { transformOf, worldGeometry } from '../../production/assembly.ts'
import { checkFit } from '../../samples/clearance.ts'
import { bounds, rectCorners, project } from '../../../lib/spatial.ts'
import { boundBoard } from './evidence.ts'

const stamp = (arr: ArrayBufferView) => sha(Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength))
function signature(mesh: Mesh, count?: number) {
  return hash(
    mesh
      .listPrimitives()
      .slice(0, count)
      .map((p) => {
        const mat = requireValue(p.getMaterial(), 'Missing material')
        return {
          attributes: p
            .listSemantics()
            .sort()
            .map((name) => [name, stamp(p.getAttribute(name)!.getArray()!)]),
          indices: p.getIndices() ? stamp(p.getIndices()!.getArray()!) : null,
          alpha: mat.getAlphaMode(),
          color: mat.getBaseColorFactor(),
          metal: mat.getMetallicFactor(),
          rough: mat.getRoughnessFactor(),
          normal: mat.getNormalScale(),
          maps: [
            mat.getBaseColorTexture(),
            mat.getNormalTexture(),
            mat.getMetallicRoughnessTexture(),
            mat.getOcclusionTexture(),
            mat.getEmissiveTexture(),
          ].map((tex) => (tex ? stamp(tex.getImage()!) : null)),
        }
      }),
  )
}
interface ReferenceStandard {
  id: string
  version: string
  footprint?: string
  size: number[]
  pins?: number | string | null
  pitch?: number | null
  mechanical?: boolean
  make?: unknown
  validate?: (bytes: Buffer) => Promise<
    | {
        contacts?: number | null
        rays?: number
        pitch?: number | null
        mechanical?: boolean
        checks?: unknown
        deviations?: unknown[]
      }
    | undefined
  >
}
async function standard(q: StockLock, bytes: Buffer) {
  if (!q.revision?.startsWith('PartScope/standard/1 ')) return null
  const cem = q.footprint === 'PCIe-CEM-5.0-X16-164P-1.00-32GT-Edge'
  const profile: ReferenceStandard | undefined = cem
    ? {
        id: 'pcie-x16',
        pins: 164,
        pitch: 1,
        size: [84.3, 7, 1.57],
        version: '1.0.0',
        validate: plugins.graphics.validatePcieX16,
      }
    : Object.values(plugins)
        .flatMap<ReferenceStandard>((m) => m.standards || [])
        .find((p) => p.footprint === q.footprint && p.version === q.key.split('@').at(-1))
  need(
    profile?.validate && q.key === 'local.standard-' + profile.id + '@' + profile.version,
    '原机械量规版本不可用 ' + q.key,
  )
  if (!cem) {
    const { make: _make, validate: _validate, ...meta } = profile
    need('PartScope/standard/1 ' + hash(meta) === q.revision, '标准件原始资料或版本已变化 ' + q.key)
  }
  const result = requireValue(await profile.validate(bytes), 'Missing validation report')
  need(
    profile.pins === q.pins &&
      profile.pitch === q.pitch &&
      profile.size.every((v, i) => Math.abs(v - q.size[i]!) < 0.025),
    '标准量规尺寸与锁定版本不一致',
  )
  need(!result.deviations?.length, '尚有未消解的机械偏差 ' + q.key)
  if (profile.mechanical)
    need(
      result.mechanical && result.contacts === null && result.checks != null && (result.rays ?? -1) >= 0,
      '机械量规证据不完整 ' + q.key,
    )
  else need(result.contacts === q.pins, '量规未覆盖该接口所有触点 ' + q.key)
  return {
    id: profile.id,
    validation: hash(result),
    contacts: result.contacts,
    rays: result.rays ?? 0,
    checks: result.checks,
    pitch: result.pitch,
    mechanical: !!profile.mechanical,
  }
}
function assertPose(id: string, actual: Matrix4, target: Matrix4) {
  const delta = actual.elements.map((v, i) => Math.abs(v - target.elements[i]!))
  if (delta.every((d) => d < 1e-4)) return
  const xyz = new Vector3(),
    xyz0 = new Vector3(),
    s = new Vector3(),
    s0 = new Vector3(),
    q = new Quaternion(),
    q0 = new Quaternion()
  actual.decompose(xyz, q, s)
  target.decompose(xyz0, q0, s0)
  const millimetres = xyz
    .sub(xyz0)
    .multiplyScalar(1000)
    .toArray()
    .map((x) => +x.toFixed(8))
  const scale = s
    .sub(s0)
    .toArray()
    .map((x) => +x.toFixed(9))
  const angle = +((q.angleTo(q0) * 180) / Math.PI).toFixed(8)
  const error = Math.max(...delta)
  need(
    false,
    '导出时改变了姿态、位置或比例 ' +
      id +
      '。位置差 XYZ [' +
      millimetres +
      '] mm，转角差 ' +
      angle +
      '°，比例差 [' +
      scale +
      ']，最大矩阵差 ' +
      error.toExponential(5) +
      '，须小于 1e-8。请按原件核查单位、局部坐标、翻转方向及微小旋转是否在导出时被截断。',
    422,
    'ASSEMBLY_POSE',
    { id, millimetres, angle, scale, maxDelta: error },
  )
}
async function extract(lib: Library, doc: Project, bytes: Buffer, parts: BomPart[]) {
  const { scene } = await readGLB(bytes)
  const nodes = scene.listChildren()
  const rows = new Map(placements(lib, doc).map((v) => [v.owner, v]))
  const items = new Map((doc.stock?.locks || []).map((v) => [v.key, v]))
  const known = new Map<Mesh, string>(),
    registered = new Map<
      string,
      { fingerprint: string; primitives: number; gauge: Awaited<ReturnType<typeof standard>> }
    >(),
    ranges = new Map<Texture, [number, number]>()
  const { width, height, depth } = doc.identity
  const model: MeasuredAssembly = { size: [width, height, depth], bores: [], places: [] }
  const fingerprints: { id: string; mesh: string; matrix: number[]; key?: string }[] = []
  need(parts.length === nodes.length, '输出含缺失或多余的实体')
  for (const [i, p] of parts.entries()) {
    const node = nodes[i]!,
      row = rows.get(p.id),
      item = row && items.get(row.key),
      x = node.getExtras(),
      mesh = node.getMesh()
    need(
      node.getName() === p.id && x.partscopeId === p.id && mesh && !node.listChildren().length,
      '导出层级与实体不对应 ' + p.id,
    )
    const actual = new Matrix4().fromArray(node.getWorldMatrix())
    const target = transformOf(doc.identity, row || p)
    assertPose(p.id, actual, target)
    if (!known.has(mesh)) known.set(mesh, signature(mesh))
    if (row) {
      need(
        item && x.stockModel === item.model && x.stockVersion === item.key,
        '导出模型的公共件引用发生变化 ' + p.id,
      )
      if (!registered.has(item.key)) {
        const src = lib.get(item.model),
          other = await readGLB(src)
        const original = requireValue(other.scene.listChildren()[0]?.getMesh(), 'Missing stock mesh')
        registered.set(item.key, {
          fingerprint: signature(original),
          primitives: original.listPrimitives().length,
          gauge: await standard(item, src),
        })
      }
      const locked = registered.get(item.key)!
      const marked = mesh.listPrimitives().slice(locked.primitives)
      need(
        ((!x.printed && !marked.length) ||
          (x.printed === true &&
            marked.length &&
            marked.every((q) => {
              const material = q.getMaterial()
              return (
                material &&
                material.getName() === 'verified-print' &&
                material.getBaseColorTexture() &&
                material.getAlphaMode() === 'MASK'
              )
            }))) &&
          locked.fingerprint === (x.printed ? signature(mesh, locked.primitives) : known.get(mesh)),
        '公共件几何或材质已变更 ' + p.id,
      )
    }
    fingerprints.push({ id: p.id, mesh: known.get(mesh)!, matrix: actual.toArray(), key: row?.key })
    const primitives: MeasuredFace[] = []
    for (const prim of mesh.listPrimitives()) {
      const face = worldGeometry(prim, actual)
      const map = prim.getMaterial()!.getMetallicRoughnessTexture()
      if (map) {
        if (!ranges.has(map)) {
          const stats = await sharp(requireValue(map.getImage(), 'Missing texture'))
            .toColourspace('srgb')
            .removeAlpha()
            .stats()
          const blue = requireValue(stats.channels[2], '金属度贴图缺少蓝色通道')
          ranges.set(map, [blue.min / 255, blue.max / 255])
        }
        const [lo, hi] = ranges.get(map)!
        face.maxMetal = face.metal * hi
        face.metal *= lo
      }
      primitives.push(face)
    }
    model.places.push({ id: p.id, primitives })
  }
  return { model, fingerprints, registered }
}
// Pick the largest non-degenerate triangle and cast a witness ray in
// assembly millimetres. This supplements (never replaces) pin coverage.
function surface(g: MeasuredPart, size: Vector): ProbeLine {
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3()
  let max = 0,
    axis: Vector3 | undefined,
    center: Vector3 | undefined
  for (const { position: p, index } of g.primitives) {
    const point = (v: Vector3, j: number) =>
      v.set(p[j * 3]! * 1e3 + size[0] / 2, size[1] / 2 - p[j * 3 + 1]! * 1e3, p[j * 3 + 2]! * 1e3)
    for (let i = 0; i < index.length; i += 3) {
      point(a, index[i]!)
      point(b, index[i + 1]!)
      point(c, index[i + 2]!)
      const n = b.clone().sub(a).cross(c.clone().sub(a)),
        t = n.lengthSq()
      if (t > max) {
        max = t
        axis = n.normalize()
        center = a
          .clone()
          .add(b)
          .add(c)
          .multiplyScalar(1 / 3)
      }
    }
  }
  need(max > 1e-16 && axis && center, '实体没有可测表面 ' + g.id)
  return {
    expect: 'surface',
    at: center.clone().addScaledVector(axis, 0.2).toArray(),
    to: center.clone().addScaledVector(axis, -0.2).toArray(),
  }
}
// Two rays approaching a single conductive feature from different origins
// must not count as two contacts. Compare the actual surface intersections,
// not merely the declared pin numbers or the origins of the probes.
function distinct(label: string, lines: ProbeLine[], hits: ProbeHit[], pitch: number | null) {
  const centres: number[][] = []
  const gap = Math.max(0.015, Math.min(0.32, (pitch || 0.2) * 0.22))
  const voxels = new Map<string, Vector3[]>()
  for (let i = 0; i < lines.length; i++) {
    const shot = lines[i]!
    if (shot.expect !== 'conductor') continue
    const hit = hits[i]!
    need(hit.depth != null, 'Missing conductor depth')
    const start = new Vector3(...shot.at)
    const position = new Vector3(...shot.to).sub(start).normalize().multiplyScalar(hit.depth).add(start)
    const [x, y, z] = position.toArray().map((v) => Math.floor(v / gap)) as Vector
    for (let a = x - 1; a <= x + 1; a++)
      for (let b = y - 1; b <= y + 1; b++)
        for (let c = z - 1; c <= z + 1; c++) {
          const near = voxels.get([a, b, c].join('/'))
          if (near)
            need(!near.some((q) => q.distanceTo(position) < gap), '多条针位射线重复落在同一位置 ' + label)
        }
    const cell = [x, y, z].join('/')
    if (!voxels.has(cell)) voxels.set(cell, [])
    voxels.get(cell)!.push(position)
    centres.push(position.toArray().map((v) => Number(v.toFixed(5))))
  }
  return centres
}
const memoryEdges = new Set(['d5-udimm', 'd4-udimm', 'd5-sodimm'])
// Standard validation of a detached two-sided edge uses a calibration PCB.
// Re-run its independent gauge over the complete customer's assembly as
// well. This catches the wrong board generation, reversed orientation,
// blocked notches, off-centre gold fingers and material above a contact.
interface AssemblyTest {
  id: string
  body: ProbeReport
  gauge?: Awaited<ReturnType<typeof standard>>
  checks: { method: string; lines: ProbeLine[]; report: ProbeReport; centres?: number[][] }[]
  rays: number
  contacts: number
  mounted?: ReturnType<typeof verifyEdge>
}
function mountedMemory(
  doc: Project,
  recipe: AssemblyRecipe,
  parts: BomPart[],
  model: Awaited<ReturnType<typeof extract>>['model'],
  tests: AssemblyTest[],
) {
  const edges = tests.filter((t) => t.gauge && memoryEdges.has(t.gauge.id))
  if (!edges.length) return 0
  need(edges.length === 1, '同一条内存的正反触点须来自同一件校验过的插入边')
  const edge = edges[0]!,
    type = edge.gauge!.id
  const bodies = parts.filter((p) => p.kind === 'base' && Math.abs(p.w - model.size[0]) < 0.1)
  need(bodies.length === 1, '内存卡边量规需要一块完整的同版基板')
  const base = bodies[0]!
  const choices = new Map(recipe.choices.map((d) => [d.item.owner, d]))
  const e = requireValue(
    parts.find((p) => p.id === edge.id),
    '缺少内存插入边',
  )
  need(
    e.side === 'front' && (e.angle + (choices.get(e.id)!.item.turn || 0)) % 360 === 0,
    '内存卡边必须按一脚侧正面装配',
  )
  need(Math.abs(base.z - e.z) < 0.025, '卡边和内存基板不共用厚度基准')
  const g = {
    id: edge.id,
    type,
    owner: edge.id,
    contacts: edge.contacts,
    pitch: choices.get(edge.id)!.pitch ?? null,
  }
  const p = {
    size: model.size,
    thickness: base.d,
    base: base.id,
    zones: doc.bom.zones,
    gauges: [g],
    families: recipe.choices
      .filter((d) => d.footprint)
      .map((d) => ({ id: d.item.owner, footprint: d.footprint! })),
    parts: parts.map((p) => ({
      ...p,
      family: p.id,
      z: p.z - base.z,
      angle: (p.angle + (choices.get(p.id)!.item.turn || 0)) % 360,
    })),
    ...(model.size[1] > 31.27 ? { assemblyDatum: 'envelope' } : {}),
  }
  const mounted = verifyEdge(execute(model, -base.z), g, p, -base.z)
  need(
    !mounted.deviations.length &&
      mounted.pins.length === edge.contacts &&
      mounted.keys.length &&
      new Set(mounted.pins.map((p) => p.number)).size === edge.contacts,
    '内存金手指、防呆口或针位编号不完整',
  )
  edge.mounted = mounted
  edge.rays += mounted.rays
  return mounted.rays
}
function probes(
  lib: Library,
  doc: Project,
  recipe: AssemblyRecipe,
  parts: BomPart[],
  model: Awaited<ReturnType<typeof extract>>['model'],
  registered: Awaited<ReturnType<typeof extract>>['registered'],
  full: boolean,
) {
  const refs = new Map(boundBoard(lib, doc)?.parts.map((r) => [r.ref, r]) || [])
  const choices = new Map(recipe.choices.map((v) => [v.item.owner, v]))
  const tests: AssemblyTest[] = []
  let contacts = 0,
    rays = 0
  for (const [i, p] of parts.entries()) {
    const owner = model.places[i]!,
      d = choices.get(p.id)!,
      it = d.item
    const ref = refs.get(p.ref)
    const certificate = it.key ? registered.get(it.key)?.gauge : undefined
    const section = { ...model, places: [owner] }
    const run = (lines: ProbeLine[], all = false) =>
      verifyProbe(execute(all ? model : section, 0), {
        type: 'probe',
        id: p.id,
        owner: p.id,
        contacts: d.contacts || 0,
        pitch: d.pitch || null,
        lines,
      })
    const body = run([surface(owner, model.size)])
    const targets = it.probes || []
    const n = d.contacts || it.pins || 0
    const pins = ref?.pins || []
    const checks: AssemblyTest['checks'] = []
    if (pins.length && n) {
      need(pins.length === n, '焊盘和触点数量不同 ' + p.id)
      const sign = p.side === 'back' ? -1 : 1
      const rows = pins.map<ProbeLine>((pin, j) => {
        const [x, y] = project(doc.align[doc.board.source]!.H, [pin.x, pin.y])
        return {
          expect: 'conductor',
          number: pin.num || j + 1,
          at: [x, y, p.z - sign * (p.d / 2 + 0.06)],
          to: [x, y, p.z + sign * (p.d / 2 + 0.06)],
        }
      })
      checks.push({ method: 'board-pad', lines: rows, report: run(rows) })
    }
    if (targets.length) checks.push({ method: 'assembly', lines: targets, report: run(targets, true) })
    for (const check of checks)
      check.centres = distinct(p.id, check.lines, check.report.hits, d.pitch ?? null)
    const covered =
      certificate?.contacts ||
      Math.max(0, ...checks.map((q) => q.report.hits.filter((h) => h.expect === 'conductor').length))
    if (certificate && n) need(covered === n, '针数或实测触点覆盖不全 ' + p.id)
    const total = (certificate?.rays || 0) + body.rays + checks.reduce((sum, q) => sum + q.report.rays, 0)
    contacts += covered
    rays += total
    tests.push({ id: p.id, body, gauge: certificate, checks, rays: total, contacts: covered })
  }
  if (full && doc.category === 'ram') rays += mountedMemory(doc, recipe, parts, model, tests)
  return { tests, contacts, rays }
}
export async function inspectAssembly(
  lib: Library,
  doc: Project,
  recipe: AssemblyRecipe,
  bytes: Buffer,
  parts: BomPart[],
  full: boolean,
) {
  const meta = await inspectModel(bytes)
  const bom = { ...doc.bom, parts }
  const report = assessModel({ ...doc, bom }, meta)
  const errors = report.errors.filter((v) => full || !['dimensions', 'center'].includes(v.code))
  need(
    !errors.length,
    errors
      .slice(0, 6)
      .map((v) => v.message)
      .join(' / '),
    422,
    'ASSEMBLY',
  )
  const { model, fingerprints, registered } = await extract(lib, doc, bytes, parts)
  const fit = checkFit(model, {
    ...bom,
    parts: parts.map((p) => {
      const { w, h } = bounds(rectCorners(p))
      return { ...p, w, h, angle: 0 }
    }),
  })
  const warnings = [...meta.messages]
  if (fit.intersections.length)
    warnings.push(
      '实体穿插警示 ' +
        fit.intersections
          .slice(0, 6)
          .map((q) => q.slice(0, 2).join(' × '))
          .join('、'),
    )
  const blocked = fit.passages.filter((q) => q.failed.length)
  if (blocked.length)
    warnings.push(
      '安装孔通道警示 ' + blocked.map((q) => q.zone + ' · ' + q.failed.map((f) => f[0]).join(',')).join('、'),
    )
  let contactReport: ReturnType<typeof probes>
  try {
    contactReport = probes(lib, doc, recipe, parts, model, registered, full)
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    need(false, e.message, 422, 'STOCK_GAUGE')
  }
  const { tests, contacts, rays } = contactReport
  const card = tests.find((t) => t.mounted)?.mounted
  const stock = full && doc.stock ? await verifyStock(lib, doc, bytes) : null
  const members = new Set(parts.map((p) => p.id))
  const groups = recipe.groups.filter((g) => members.has(g.owner))
  const pieces = groups.flatMap((g) => g.segments)
  const libraryIds = new Set(recipe.choices.filter((q) => q.item.mode === 'library').map((q) => q.item.owner))
  const overprints = groups.filter((g) => libraryIds.has(g.owner)).length
  const metrics = {
    sourceBoxes: parts.length,
    verifiedTriangles: meta.triangles,
    vertices: meta.vertices,
    images: meta.images,
    textures: meta.images,
    printed: pieces.filter((s) => s.type === 'text').length,
    bores: fit.passages.length,
    collisions: fit.intersections.length,
    candidates: fit.candidates,
    parts: parts.length,
    library: parts.length - groups.length + overprints,
    custom: groups.length - overprints,
    overprints,
    segments: pieces.length,
    contacts,
    rays,
    samples: stock?.samples || 0,
    ...(card
      ? {
          mounted: {
            type: card.type,
            contacts: card.contacts,
            pitch: card.pitch,
            rays: card.rays,
            keys: card.keys,
          },
        }
      : {}),
  }
  return {
    metrics,
    fit,
    tests,
    stock,
    fingerprints,
    asset: sha(bytes),
    inspection: hash(meta),
    messages: warnings,
  }
}
