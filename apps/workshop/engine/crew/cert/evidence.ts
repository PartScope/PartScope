import type { Ledger, SurveyPoint, CardIssue } from './contract.ts'
import { z } from 'zod'
import { plusVector, values3 } from './contract.ts'
import type { Project, XY, Vector, InspectedModel, MeshRecord, BomPart } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import { policy } from '../../../rules/contract.ts'
import { need, requireValue, hash, round } from '../../util.ts'
import { partAt, validateBom } from '../../assembly.ts'
import { spec, stop, collected, surveySchema, surveyKey, supplySchema } from './contract.ts'
import { sourceOf, evidenceKey } from '../geometry/evidence.ts'
import { checkedFrame, observed, otherFace, translated } from './frame.ts'

// The authoritative observations and supply list come from the host, not
// from identically named files in the worker's directory.
const link = z.object({ gate: z.string(), digest: z.string() })
export const verificationData = z.looseObject({
  proof: z.string(),
  outcome: z.string(),
  limitations: z.array(z.string()).optional(),
  sources: z.array(z.string()).optional(),
})
export type References = ReturnType<typeof records>
type Observation = ReturnType<typeof observation>
export function records(lib: Library, doc: Project) {
  const gate = evidenceKey(doc),
    item = (k: string) => link.safeParse(lib.cache('crew/' + doc.id + '/' + k)).data
  const s = item('survey'),
    b = item('supplies')
  if (!s?.digest || s.gate !== gate) stop('annotate', '请先按当前照片版本完成正背面实测点位和禁区')
  if (!b?.digest || b.gate !== gate) stop('stock', '请对当前实物版本检索预览并锁定实际使用的公共件')
  const verification = verificationData.safeParse(lib.cache('crew/verification/1/' + doc.id)).data
  if (!verification || verification.proof !== gate || verification.outcome !== 'continue')
    stop('register', '独立证据复核已变化')
  return {
    survey: surveySchema.parse(lib.data(s.digest)),
    supply: supplySchema.parse(lib.data(b.digest)),
    verification,
  }
}
export function activeRecords(lib: Library, doc: Project, refs: References) {
  for (const [k, v] of [
    ['survey', refs.survey],
    ['supplies', refs.supply],
  ] as const) {
    const cached = lib.cache('crew/' + doc.id + '/' + k)
    const r = cached ? link.parse(cached) : undefined
    if (r)
      need(
        r.gate === evidenceKey(doc) && hash(lib.data(r.digest)) === hash(v),
        '当前实测点位或库存核对记录不同于收据 ' + k,
      )
  }
  const w = lib.cache('crew/verification/1/' + doc.id)
  if (w) need(hash(w) === hash(refs.verification), '见证记录已更新，请重新复算')
}
const norm = (s: number[]) => s.map((x) => round(x, 6))
const centre = (doc: Project, node: MeshRecord) => {
  const size = values3((i) => round(node.max[i] - node.min[i], 6))
  const c = values3((i) => (node.max[i] + node.min[i]) / 2)
  const { width, height } = doc.identity
  return {
    x: round(width / 2 + c[0], 6),
    y: round(height / 2 - c[1], 6),
    z: round(c[2], 6),
    w: size[0],
    h: size[1],
    d: size[2],
  }
}
const error = (q: Observation, at: XY | Vector) => Math.hypot(q.mm[0] - at[0], q.mm[1] - at[1])
function observation(doc: Project, q: SurveyPoint) {
  const s = sourceOf(doc, q.source)
  const [u, v] = q.px
  need(u >= 0 && v >= 0 && u < (s.width ?? 0) && v < (s.height ?? 0), '标注偏离原片 ' + q.id)
  const mm = observed(doc.align, q)
  return { ...q, s, mm }
}
function dispatch(
  issues: CardIssue[],
  role: string,
  issue: string,
  part?: string | null,
  kind?: string,
  detail?: CardIssue['detail'],
) {
  issues.push({ role, issue, ...(part && { part }), ...(kind && { kind }), ...(detail && { detail }) })
}
function datum(mark: Observation, target: XY | Vector) {
  return {
    source: mark.source,
    point: mark.id,
    px: mark.px,
    observedMM: norm(mark.mm.slice(0, 2)),
    targetMM: norm(target.slice(0, 2)),
    deltaMM: norm([target[0] - mark.mm[0], target[1] - mark.mm[1]]),
    limitMM: policy.maxCenterErrorMM,
  }
}
function verifyPins(ledger: Ledger, rule: ReturnType<typeof spec>) {
  const seen = new Set(ledger.groups.map((g) => g.id))
  need(ledger.pins.length >= rule.focus, '缺少交互特写预设')
  need(ledger.pins[3]?.owner === 'processor', '核心特写序号 3 与实物不符')
  for (const [i, p] of ledger.pins.entries()) {
    need(seen.has(p.owner) && !p.hide.includes(p.owner), '交互目标未出现在主体或被隐藏 ' + i)
    need(
      p.width > 0 && p.height > 0 && Number.isFinite(p.angles.reduce((a, b) => a + b, 0)),
      '特写缺少尺寸和朝向 ' + i,
    )
  }
  for (const g of ledger.groups) if (g.trace.part != null) need(ledger.pins[g.trace.part], '缺少分区 ' + g.id)
  const n = ledger.id === 'pro6000' ? 32 : 8
  need(new Set(ledger.pins.slice(14, 14 + n).map((p) => p.owner)).size === n, '显存逐颗特写不完整')
  for (const [a, b] of [
    [2, ledger.id === 'pro6000' ? 'pcie-adapter' : 'x16'],
    [6, ledger.id === 'pro6000' ? 'display-card' : 'ports'],
  ] as const) {
    need(ledger.pins[a]?.owner === b, '卡边或输出口特写与实物不对应 ' + a)
  }
}
function resolveMissing(
  doc: Project,
  ledger: Ledger,
  refs: References,
  items: Map<string, string[]>,
  issues: CardIssue[],
) {
  const { survey, verification } = refs,
    claimed = new Set<number>()
  const remedies: (Ledger['mapping']['remedies'][number] & { prior: string })[] = []
  for (const q of ledger.mapping.remedies) {
    const old = survey.missing[q.index]
    need(old && q.issue === hash(old) && !claimed.has(q.index), '历史缺口原文或编号不符 ' + q.index)
    claimed.add(q.index)
    const s = sourceOf(doc, q.proof, false)
    if (q.limit != null) {
      const confirmed = verification.limitations?.[q.limit]
      need(
        confirmed && verification.sources?.includes(s.id) && confirmed === q.note,
        '资料局限需要独立复核原文 ' + q.index,
      )
    } else {
      need(
        q.measured.length && q.measured.every((id) => items.has(id)),
        '缺少对应的实物或禁区测量 ' + q.index,
      )
      need(
        q.measured.some((id) => items.get(id)?.includes(s.id)),
        '补测照片和实际测量不符 ' + q.index,
      )
    }
    remedies.push({ prior: old, ...q })
  }
  for (const [i, old] of survey.missing.entries())
    if (!claimed.has(i))
      dispatch(issues, 'annotate', '待交接的实物缺口 ' + i + ' · ' + old, null, 'observation', { index: i })
  return remedies
}
// Expose the complete readings to the inspector, including disagreements.
// Only resolveReceipt creates an eligible BOM. A socket's solder terminals
// and the free space in front of its mouth are different physical datums.
export function inspectDatums(doc: Project, ledger: Ledger, refs: References, meta: InspectedModel) {
  const { survey, supply, verification } = refs
  const rule = spec(doc.id),
    proof = evidenceKey(doc)
  need(
    ledger.id === doc.id &&
      doc.category === 'gpu' &&
      doc.identity.sku === rule.sku &&
      rule.sku === ledger.sku,
    '型号、批次或工单不匹配',
  )
  need(
    [verification.proof, ledger.proof, survey.proof, supply.proof].every((q) => q === proof) &&
      verification.outcome === 'continue',
    '工单证据或复核已变化',
  )
  if (ledger.survey !== surveyKey(survey)) stop('annotate', '标注及原始照片的点位与独立副本不一致')
  if (ledger.supply !== hash(supply)) stop('stock', '检索、预览与锁定件不属于同一版本')
  const partMap = new Map(survey.parts.map((q) => [q.id, observation(doc, q)])),
    zoneMap = new Map(survey.zones.map((q) => [q.id, observation(doc, q)]))
  need(partMap.size === survey.parts.length && zoneMap.size === survey.zones.length, '点位或禁区编号重复')
  const nodes = new Map(
    meta.meshNodes.map((n) => [requireValue(n.chain.at(-1), 'Missing mesh name').name, n]),
  )
  const groupIds = new Set(ledger.groups.map((g) => g.id))
  need(
    groupIds.size === ledger.groups.length &&
      groupIds.size === nodes.size &&
      nodes.size === meta.meshNodes.length,
    '分件与实物网格总数不一致',
  )
  verifyPins(ledger, rule)
  const frame = checkedFrame(doc.align, ledger, zoneMap, meta)
  for (const marks of [partMap, zoneMap])
    for (const mark of marks.values()) mark.mm = translated(mark.mm, frame.xy)
  type Anchor = Pick<Observation, 'id' | 'side' | 'source' | 'mm' | 'px'> & { owner: string }
  const parts: Omit<BomPart, 'angle' | 'ref' | 'marking' | 'physical'>[] = []
  const issues: CardIssue[] = [],
    items = new Map<string, string[]>(),
    used = new Set<string>()
  const details: (Anchor & { at: Vector })[] = [],
    anchors: Anchor[] = []
  const near = policy.maxCenterErrorMM
  for (const g of ledger.groups) {
    const p = g.trace,
      n = requireValue(nodes.get(g.id), '缺少已登记分件 ' + g.id)
    const bound = centre(doc, n),
      mapping = ledger.mapping.parts[g.id]
    const mark = partMap.get(mapping?.point || g.id)
    if (!mark) {
      dispatch(issues, 'annotate', '缺少配准实物中心 ' + g.id + ' · ' + p.name, g.id, 'missing-centre')
      continue
    }
    need(!used.has(mark.id), '同一照片定位点不能用于两个独立实体 ' + mark.id)
    used.add(mark.id)
    sourceOf(doc, p.proof, false)
    const [u, v] = mark.px
    anchors.push({ owner: g.id, id: mark.id, side: mark.side, source: mark.source, mm: mark.mm, px: mark.px })
    // A measured centre is one source pixel, never a fabricated silhouette
    // back-projected from the render. Only use the larger box when supplied.
    const box = mapping?.box || [u - 0.5, v - 0.5, 1, 1]
    const registered = partAt(doc, mark.s, box)
    const [rx, ry] = translated([registered.x, registered.y], frame.xy)
    const deviation = error(mark, [bound.x, bound.y]),
      boxError = Math.hypot(rx - bound.x, ry - bound.y)
    need(Number.isFinite(deviation) && Number.isFinite(boxError), '实测中心或照片框投影无效 ' + g.id)
    if (deviation > near || boxError > near)
      dispatch(
        issues,
        'model',
        g.id +
          ' 相对 ' +
          mark.id +
          ' 的实测偏移 ' +
          round(deviation, 3) +
          ' mm，原图框偏移 ' +
          round(boxError, 3) +
          ' mm（均已换算整卡原点），请核对实拍分件范围与实体中心',
        g.id,
        'group-datum',
        { ...datum(mark, [bound.x, bound.y]), boxErrorMM: round(boxError, 5), pointDescription: mark.note },
      )
    const detail = [p.detail, '定位 ' + mark.id + ' · ' + mark.note, '补充实拍 ' + p.proof].join('。')
    parts.push({
      id: g.id,
      name: p.name,
      kind: p.kind,
      material: p.material,
      level: p.level,
      side: mark.side,
      ...bound,
      parent: mapping?.parent || '',
      sourceBox: box,
      proof: mark.source,
      detail: detail.slice(0, 400),
      hotspot: p.part !== null,
      description: g.description,
      role: p.part === null ? '' : 'view-' + p.part,
      explode: g.explode,
    })
    items.set(g.id, [mark.source, p.proof])
  }
  for (const [point, q] of Object.entries(ledger.mapping.details)) {
    const mark = requireValue(partMap.get(point), '细节测点未登记 ' + point)
    need(groupIds.has(q.owner) && !used.has(point), '细节测点重复或缺少对应主体 ' + point)
    used.add(point)
    const at = plusVector(q.at, ledger.origin)
    if (error(mark, at) > near)
      dispatch(issues, 'model', point + ' 不符合实测坐标', q.owner, 'detail-datum', datum(mark, at))
    details.push({
      id: point,
      owner: q.owner,
      at,
      side: mark.side,
      source: mark.source,
      mm: mark.mm,
      px: mark.px,
    })
    items.set(point, [mark.source])
  }
  const unused = survey.parts.filter((q) => !used.has(q.id))
  if (unused.length)
    dispatch(
      issues,
      'model',
      '还有 ' +
        unused.length +
        ' 个实测点未与 GLB 实体关联 · ' +
        unused
          .slice(0, 18)
          .map((p) => p.id)
          .join('、'),
      null,
      'unlinked',
      { count: unused.length },
    )
  type DatumZone = Ledger['zones'][number]
  type MappedZone = Omit<DatumZone, 'at' | 'mate' | 'point'> & {
    x: number
    y: number
    z: number
    name: string
    proof: string
    allowed: string[]
  }
  const zones: MappedZone[] = [],
    bores: Pick<DatumZone, 'mate'>[] = [],
    verified = new Set<string>()
  for (const q of ledger.zones) {
    const mark = requireValue(zoneMap.get(q.point), '禁区与已测量的照片位置未对应 ' + q.id)
    need(!verified.has(mark.id), '重用禁区测点 ' + mark.id)
    verified.add(mark.id)
    const [x, y, z] = q.at
    if (error(mark, q.at) > near)
      dispatch(
        issues,
        'model',
        q.id +
          ' 的禁区中心偏离配准点 ' +
          mark.id +
          ' ' +
          round(error(mark, q.at), 3) +
          ' mm（已换算整卡原点），确认原图与禁区量取的是同一中心',
        q.id,
        'zone-datum',
        { ...datum(mark, q.at), pointDescription: mark.note, kind: q.kind, w: q.w, h: q.h },
      )
    if (q.kind === 'bore') {
      need(q.r !== undefined && q.r > 0.11 && q.d >= 1.5, '孔径或孔深不完整 ' + q.id)
      bores.push({ mate: q.mate })
      const alternate = otherFace(mark.id)
      const other = zoneMap.get(alternate)
      if (other && other !== mark) {
        if (error(other, q.at) > near)
          dispatch(
            issues,
            'register',
            '孔位正反面偏差超标 ' + mark.id,
            q.id,
            'bore-datum',
            datum(other, q.at),
          )
        verified.add(other.id)
      }
    } else need(!q.mate, '仅钻孔允许按同轴实测配对')
    zones.push({
      id: q.id,
      name: mark.label,
      kind: q.kind,
      x,
      y,
      z,
      r: q.r,
      w: q.w,
      h: q.h,
      d: q.d,
      angle: q.angle,
      reason: q.reason,
      proof: mark.source,
      allowed: [],
    })
    items.set(q.id, [mark.source])
  }
  const missingZone = survey.zones.filter((q) => !verified.has(q.id))
  if (missingZone.length)
    dispatch(
      issues,
      'model',
      '尚未交接禁区尺寸 ' +
        missingZone
          .map((q) => q.id)
          .slice(0, 24)
          .join('、'),
      null,
      'missing-zone',
      { count: missingZone.length },
    )
  if (bores.length < rule.bores) dispatch(issues, 'annotate', '安装孔登记不足 ' + rule.bores + ' 处')
  const remedies = resolveMissing(doc, ledger, refs, items, issues)
  return { parts, zones, issues, bores, details, anchors, remedies, frame, unused: unused.map((q) => q.id) }
}
export function resolveReceipt(doc: Project, ledger: Ledger, refs: References, meta: InspectedModel) {
  const { supply } = refs
  const { parts, zones, issues, bores, details, anchors, remedies, frame } = inspectDatums(
    doc,
    ledger,
    refs,
    meta,
  )
  collected(issues)
  const bom = validateBom({ parts, zones, exemptions: [] })
  const map = new Map(parts.map((p) => [p.id, p]))
  const entries = ledger.stock.map((row) => {
    const p = requireValue(map.get(row.owner), '库件归属丢失 ' + row.owner)
    const b = supply.bindings.find((q) => q.key === row.key)
    if (!b || b.hash !== row.model) stop('stock', '公共件不存在于实际检索预览的版本清单 ' + row.id)
    const [x, y, z] = row.at
    return {
      owner: p.id,
      key: row.key,
      instance: row.instance,
      x,
      y,
      z,
      side: p.side,
      flip: row.flip,
      angle: row.angle,
      note: b.role,
    }
  })
  return { bom, bores, entries, details, anchors, remedies, frame }
}
