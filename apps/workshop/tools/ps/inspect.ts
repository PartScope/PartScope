import { at, vector as xyz } from '../../engine/coordinates.ts'
import type { InspectedModel } from '../../engine/project-types.ts'
import type { Triple } from '@partscope/fit/types'
import type { RenderRecord, StationSlot, StationBoard, StationProduct, StationRig } from './station.ts'
import { isRecord } from '../../../web/src/platform/products.ts'
interface InspectionDetails {
  clearances?: ReturnType<typeof checkTravel>
  pcieSeats?: number
  contacts?: ReturnType<typeof readContactField>[]
  packages?: {
    references: number
    parts: number
    withText: number
    unread: number
    marks: Awaited<ReturnType<typeof auditMarks>>
  }
  routingGuide?: ReturnType<typeof routingGate>
  surface?: ReturnType<typeof surfaceReport>
  pcb?: Awaited<ReturnType<typeof inspectPCB>>
  chassis?: {
    layout: string
    revision: string
    boardHoles: number
    fanMounts: number
    groups: Record<string, number>
    profiles?: { id: string; layout: string }[]
  }
  trial?: Awaited<ReturnType<typeof import('./trial.ts').saveTrial>>
  frame?: number
  preview?: string
  thumbnail?: Pick<
    Awaited<ReturnType<typeof import('../../engine/stock/catalog-art.ts').catalogArt>>,
    'recipe' | 'renderer'
  >
  fit?: Awaited<ReturnType<typeof import('../../engine/stock/fit-asset.ts').buildFitAsset>>['stats']
  microscopy?: Awaited<ReturnType<typeof import('./lens-audit.ts').verifyLensAssets>>
  chassisPairs?: string[]
  coolerPairs?: string[]
  coolerHosts?: { board: string; chassis: string; caseProfile?: string; turns: string[] }[]
}
import { reviewCatalog } from './product-view.ts'
import { fixedSlots, slotDir } from '../../engine/skill-slots.ts'
import { visualGate } from './visual-review.ts'
import { inspectPCB } from './pcb-clearance.ts'
import { readFileSync, existsSync, statSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { readJSON } from './common.ts'
import { readHeader, inspectModel } from '../../engine/glb.ts'
import { safeId } from '../../engine/util.ts'
import { chassisFor } from './chassis.ts'
import { routingGate } from './routing-guide.ts'
import { boardSlotFindings } from './board-slots.ts'
import { bindGpuSeats } from './gpu-seats.ts'
import { checkBoardRegistration, caseProfileId } from '@partscope/contract'
import { auditSurfaces, surfaceReport } from './surface-audit.ts'
import { checkTravel } from './clearance.ts'
import { validExplodeWindow } from '../../lib/motion-space.ts'
import { auditMarks } from './mark-audit.ts'
import { packagePlates } from '../../engine/package-plates.ts'
import { contactMeshes, contactPoses, readContactField } from './contacts.ts'
import { socketPlans, readSocketInputs } from './socket-view.ts'

export const partBox = (meta: InspectedModel, id: string) => {
  const matches = meta.meshNodes.filter((x) => x.chain.some((a) => a.name === id))
  if (!matches.length) return
  const min = xyz(([0, 1, 2] as const).map((i) => Math.min(...matches.map((x) => x.min[i]))))
  const max = xyz(([0, 1, 2] as const).map((i) => Math.max(...matches.map((x) => x.max[i]))))
  return {
    min,
    max,
    size: xyz(max.map((a, i) => a - at(min, i))),
    center: xyz(max.map((a, i) => (a + at(min, i)) / 2)),
  }
}
function proofAt(dir: string, model: string, product: StationProduct, findings: string[]) {
  const path = resolve(dir, 'proof/render.json')
  if (!existsSync(path)) {
    findings.push('待生成六视角与实物对照')
    return
  }
  const r = readJSON<RenderRecord>(path),
    m = statSync(model)
  if (r.inputTime !== m.mtimeMs || r.inputBytes !== m.size || r.id !== product.id)
    findings.push('拼图早于最近模型，请按当前版本重渲')
  if (
    ['top', 'bottom', 'hero', 'port', 'inside', 'macro'].some(
      (k) => !r.shots.some((s) => s.name === k && s.hdr && s.ibl),
    )
  )
    findings.push('六视角缺少网页影棚记录')
  if (
    !r.references?.length ||
    !existsSync(resolve(dir, 'proof/compare.jpg')) ||
    !existsSync(resolve(dir, 'proof/sheet.jpg'))
  )
    findings.push('缺少实物与六视角对照拼图')
  return r
}
const vec = (v: unknown): v is Triple => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
export async function inspect(file: string) {
  const dir = dirname(resolve(file)),
    p = readJSON<StationProduct>(file)
  safeId(p.id)
  if (!p.model || !p.components?.length || !p.dimensions) throw Error('缺少 GLB 或分件与尺寸清单')
  const model = resolve(dir, p.model),
    bytes = readFileSync(model),
    meta = await inspectModel(bytes),
    g = readHeader(bytes).desc
  const errors: string[] = [],
    findings: string[] = [],
    warnings: string[] = []
  const owners = new Set<string>()
  for (const v of g.nodes || [])
    if (v.extras?.partscopeId) {
      const id = v.extras.partscopeId
      if (typeof id !== 'string') {
        errors.push('Invalid part owner')
        continue
      }
      if (owners.has(id)) errors.push('GLB 里有重复的分件 ' + id)
      if (v.extras.preview === 'estimated' || v.extras.estimated) findings.push('仍有轮廓占位 ' + id)
      owners.add(id)
    }
  const d = p.dimensions,
    dims = [d.width, d.height, d.depth]
  if (!vec(dims) || dims.some((v) => v <= 0)) throw Error('应给出三轴实际尺寸（毫米）')
  const actual = [...meta.size]
  if (p.category === 'board' && p.pcbId) {
    const ref = partBox(meta, p.pcbId)
    if (ref) {
      actual[0] = ref.size[0]
      actual[1] = ref.size[1]
    } else findings.push('没有指定的主板基体 ' + p.pcbId)
  }
  for (const [i, n] of actual.entries())
    if (Math.abs(n - at(dims, i)) > at(dims, i) * 0.05)
      findings.push(
        'XYZ'[i] + ' 实测 ' + n.toFixed(2) + ' mm，标称 ' + at(dims, i) + ' mm，检查外形范围及安装件',
      )
  if (meta.center.some((q, i) => Math.abs(q) > at(dims, i) * 0.05))
    findings.push('包络中心偏离原点 ' + meta.center.join(', ') + ' mm')
  if (meta.normalMissing || meta.noPBR)
    errors.push('缺法线 ' + meta.normalMissing + '，缺可受光材质 ' + meta.noPBR)
  const ids = new Set<string>(),
    grades = { verified: 0, observed: 0, inferred: 0 },
    unmapped: number[] = []
  const actualIds = new Set<string>()
  for (const m of meta.meshNodes) {
    const owner = m.chain.findLast((c) => g.nodes?.[c.idx]?.extras?.partscopeId)
    if (!owner) unmapped.push(m.index)
    else actualIds.add(owner.name)
  }
  if (unmapped.length) errors.push(unmapped.length + ' 个网格没有实体 owner')
  const exposed = new Set<string>()
  for (const c of p.components) {
    const id = c.id
    if (!id || ids.has(id) || !actualIds.has(id)) errors.push('分件没有唯一可见实体 ' + id)
    ids.add(id)
    if (!vec(c.center) || !vec(c.size) || !vec(c.explode) || !c.label)
      errors.push('分件缺坐标、尺寸、名称或爆炸向量 ' + id)
    else if (c.explode.some(Boolean)) exposed.add(id)
    if (c.explodeWindow !== undefined && !validExplodeWindow(c.explodeWindow))
      errors.push('分件爆炸时间窗无效 ' + id)
    const grade = c.grade || c.level
    if (grade !== 'observed' && grade !== 'verified' && grade !== 'inferred')
      findings.push('分件缺证据等级 ' + id)
    else grades[grade]++
    if (grade === 'inferred' && !c.detail && !c.description) warnings.push(id + ' 未标推定依据')
  }
  const extra = [...actualIds].filter((id) => !ids.has(id))
  if (extra.length) errors.push('模型有未登记实体 ' + extra.slice(0, 6).join('、'))
  if (!exposed.size && p.components.length > 1) findings.push('未分配拆分方向')
  const hidden = p.views?.hide || []
  if (!hidden.length && !p.views?.insideIsExposed) findings.push('请填写卸甲对象或说明为裸板')
  for (const id of [...hidden, ...(p.views?.focus || [])])
    if (!ids.has(id)) errors.push('视角指向缺失的实体 ' + id)
  if (!p.scopeNote?.trim()) findings.push('缺少实物版本和推定边界')
  const checks = Array.isArray(p.checks) ? p.checks : []
  if (!checks.length) findings.push('缺少品类蓝图逐项核对记录')
  for (const item of checks) {
    if (!item.label || !item.note || !item.ids?.length)
      findings.push('未写清检查项目、实测方法或物理分件 ' + (item.label || ''))
    else for (const id of item.ids) if (!actualIds.has(id)) findings.push(item.label + ' 缺少实体 ' + id)
    if (item.pass === false || item.ok === false) findings.push('复核未通过 ' + item.label)
  }
  const used = new Set(
    meta.meshNodes.flatMap((n) => {
      const mesh = g.nodes?.[n.index]?.mesh
      if (mesh === undefined) throw Error('Missing GLB mesh ' + n.index)
      return at(g.meshes || [], mesh).primitives.flatMap((p) => p.material ?? [])
    }),
  )
  const mats = [...used].map((k) => g.materials?.[k]).filter((m) => m !== undefined)
  const lit = mats.filter((m) => {
    const strength = m.extensions?.KHR_materials_emissive_strength
    return (
      m.emissiveFactor?.some((x) => x > 0) &&
      isRecord(strength) &&
      typeof strength.emissiveStrength === 'number' &&
      strength.emissiveStrength > 0
    )
  })
  const texturedLights = lit.filter((m) => m.emissiveTexture != null).length
  if (p.emitting && !lit.length) findings.push('发光分件未绑定有效的发光通道')
  if (p.emitting && !texturedLights) warnings.push('光源只有几何发光，需核对是否有图案灯膜')
  for (const m of mats)
    for (const x of [m.pbrMetallicRoughness?.metallicFactor, m.pbrMetallicRoughness?.roughnessFactor])
      if (x != null && !(x >= 0 && x <= 1)) errors.push('PBR 参数越界 ' + m.name)
  if (p.stock?.some((s) => !s.license || ['private', 'needs-review'].includes(s.license)))
    findings.push('有标准件需要核对发布权限')
  if (p.category === 'board' && !existsSync(resolve(dir, 'board.json'))) findings.push('缺 BoardUX 通道图')
  if (p.category === 'board') findings.push(...boardSlotFindings(dir, p, ids))
  const evidence = proofAt(dir, model, p, findings)
  const base = {
    id: p.id,
    parts: ids.size,
    mm: meta.size,
    center: meta.center,
    triangles: meta.triangles,
    materials: mats.length,
    textures: meta.images,
    normals: meta.materials.filter((m) => m.normal).length,
    lights: lit.length,
    texturedLights,
    checks: checks.length,
    grades,
    explodable: exposed.size,
    views: evidence?.shots?.length || 0,
    errors: [...new Set(errors)],
    findings: [...new Set(findings)],
    warnings: [...new Set(warnings)],
    ok: !errors.length && !findings.length,
  }
  const result: typeof base & InspectionDetails = base
  if (p.clearances?.length && Array.isArray(p.clearances) && !errors.length) {
    result.clearances = checkTravel(p, meta)
    for (const q of result.clearances)
      if (!q.ok)
        result.findings.push(
          '轴向净空未达到声明值 ' +
            q.low +
            ' / ' +
            q.high +
            ' ' +
            q.axis +
            (!('closed' in q) ? ' · ' + q.note : ' · ' + q.closed + ' → ' + q.open + ' mm'),
        )
  }
  if (existsSync(resolve(dir, 'packages.json'))) {
    const { plates, warnings: alerts } = await packagePlates(dir, p, { materials: g.materials || [] })
    result.packages = {
      references: plates.length,
      parts: new Set(plates.flatMap((q) => q.parts)).size,
      withText: plates.filter((q) => q.lines.length).length,
      unread: plates.filter((q) => q.relationship === 'unresolved').length,
      marks: await auditMarks(dir, bytes, result.findings),
    }
    result.warnings.push(...alerts)
  } else if (p.category === 'ram' || p.category === 'ssd') {
    warnings.push('缺少封装裁图与上模微距对照，颗粒字标待复核')
  }
  const rigFile = resolve(dir, 'rig.json')
  const rig = existsSync(rigFile) ? readJSON<StationRig>(rigFile) : undefined
  const pending = reviewCatalog(dir, p, p.category === 'chassis' ? chassisFor(dir, p).body : rig?.info)
  if (pending.length) warnings.push('图鉴必填规格待补全或待从模型读取 · ' + pending.join('、'))
  if (p.category === 'gpu' && rig?.info) {
    try {
      const count = bindGpuSeats(dir, rig.info, bytes)
      if (count) result.pcieSeats = count
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      result.errors.push(e.message)
    }
  }
  const selected = rig?.example?.caseProfile
  if (selected !== undefined && !caseProfileId.safeParse(selected).success)
    result.errors.push('rig.example.caseProfile · 布局标识无效')
  if (rig?.info?.pegMount !== undefined) {
    if (p.category !== 'board') result.errors.push('rig.info.pegMount · 仅用于主板')
    else {
      const boardFile = resolve(dir, 'board.json')
      const peg = existsSync(boardFile) ? readJSON<StationBoard>(boardFile).targets?.peg : undefined
      result.errors.push(...checkBoardRegistration(rig.info, peg, actualIds))
    }
  }
  if (p.category === 'chassis') {
    const { body, issues } = chassisFor(dir, p)
    const guide = routingGate(dir, p, { body })
    if (guide) {
      result.routingGuide = guide
      result.findings.push(...guide.issues.map((x) => '机箱走线指南 · ' + x))
      result.warnings.push(...guide.warnings.map((x) => '机箱走线指南 · ' + x))
    }
    // An absent file remains a preview-only model. A broken declared layout
    // must never be published as an apparently valid single-layout product.
    if (issues.length && existsSync(resolve(dir, 'chassis.json'))) result.errors.push(...issues)
    else result.warnings.push(...issues)
    if (selected !== undefined && !body?.profiles?.options.some((o) => o.id === selected))
      result.errors.push('rig.example.caseProfile · 未登记的机箱布局')
    if (body)
      result.chassis = {
        layout: body.layout,
        revision: body.revision,
        boardHoles: body.mounts.board.holes.length,
        fanMounts: body.mounts.fans.length,
        groups: Object.fromEntries(Object.entries(body.groups).map(([id, v]) => [id, v.length])),
        ...(body.profiles
          ? {
              profiles: body.profiles.options.map((o) => ({
                id: o.id,
                layout: o.spec?.layout ?? body.layout,
              })),
            }
          : {}),
      }
  }
  let sockets: ReturnType<typeof socketPlans>
  if (p.category === 'board' && !result.errors.length) {
    try {
      const inputs = readSocketInputs(dir)
      sockets = socketPlans(p, inputs)
      if (inputs.arrays.length) {
        const meshes = await contactMeshes(bytes)
        result.contacts = inputs.arrays.map((spec) =>
          readContactField(
            meshes,
            {
              components: p.components,
              dimensions: p.dimensions,
              skill: { explodeSpace: p.explodeSpace || 'world' },
            },
            spec,
            contactPoses(spec, sockets?.explode, sockets?.sockets[spec.owner]?.detail),
          ),
        )
        for (const array of result.contacts)
          for (const q of array.checks)
            if (!q.ok)
              result.findings.push(
                array.owner +
                  ' ' +
                  q.name +
                  ' 可见 ' +
                  q.hits +
                  ' / ' +
                  q.expect +
                  '，首个遮挡分件 ' +
                  Object.keys(q.blockers).join('、'),
              )
      } else if (p.components.some((q) => q.kind === 'socket'))
        result.warnings.push('尚未登记针床单件网格与保护盖，无法比对逐针可见性')
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      result.findings.push('触点可见性检查失败 · ' + e.message)
    }
  }
  // Expose candidate shading defects at preview time, including defects
  // inherited from shared parts. Inspection never rewrites authored geometry.
  try {
    const report = await auditSurfaces(bytes)
    result.surface = surfaceReport(report)
    const suspects = new Set(
      report.details
        .filter(
          (q) =>
            q.inverted > 0 ||
            q.flips + q.abrupt >= 12 ||
            (q.distorted > 0 && q.mm2 > 2 && q.maxAngle > 20 && q.distorted > 0.25 * q.planeTriangles),
        )
        .map((q) => q.owner),
    )
    if (suspects.size)
      result.warnings.push(
        '请以掠射光复查平面、绕序和切线 · ' +
          [...suspects].slice(0, 6).join('、') +
          '。用 ps-surface --part 定位。',
      )
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    result.warnings.push('光学诊断未完成 · ' + e.message)
  }
  try {
    const pcb = await inspectPCB(dir, p, bytes)
    if (pcb) {
      result.pcb = pcb
      result.findings.push(...pcb.issues.map((q) => 'PCB 安装孔禁区 · ' + q))
    }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    result.findings.push('PCB 双面禁区核验失败 · ' + e.message)
  }
  // Evidence found after the first mesh pass must reach the release gate.
  // A missed requested clearance or occluded contact cannot be published
  // as a clean verification solely because the files are structurally valid.
  result.findings.push(
    ...visualGate(
      dir,
      p,
      bytes,
      fixedSlots().some((s: StationSlot) => s.visualReview && slotDir(s) === dir),
    ),
  )
  result.warnings = [...new Set([...result.warnings, ...warnings])]
  result.ok = !result.errors.length && !result.findings.length
  return { dir, p, bytes, meta, result, sockets }
}
