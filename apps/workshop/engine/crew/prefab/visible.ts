import type { Project } from '../../project-types.ts'
import type { GeometryJob, LockedRecipe, Measurements } from '../geometry/types.ts'
import type { ReadOnlyJob } from '../types.ts'
// Isolated per-scope geometry. Reuse the normal CAD, source-box, library,
// collision, connector and ray tools. There is no project write path, no
// model_commit, no exception mechanism and no full-assembly certification.
import type { Library } from '../../library.ts'
import { need, requireValue, hash, sha } from '../../util.ts'
import { scopeFor } from './gate.ts'
import { bindEntries, verifyStock } from '../../stock/bindings.ts'
import { renderSheet } from '../../stock/preview.ts'
import { labels, geometryInstructions } from '../geometry/index.ts'
import { inputs } from '../geometry/contract.ts'
import { annotate, evidence, projection, sourceOf, photo, scan, physical } from '../geometry/evidence.ts'
import { candidates, lock, checkLocks, localKey, paginated } from '../geometry/stock.ts'
import { define } from '../geometry/model.ts'
import { build } from '../geometry/build.ts'
import { inspectAssembly } from '../geometry/metrology.ts'
import { probeSurface } from '../geometry/surface.ts'

export interface VisibleDraft extends LockedRecipe {
  signature: string
  bom: Project['bom']
  stock?: Project['stock']
  zoneNote?: string
  frame?: Measurements['metrics'] & {
    key: string
    asset: string
    seq: number
    count: number
    ids: string[]
    samples?: number
  }
}
type Scope = ReturnType<typeof scopeFor>
const key = (id: string, proof: string) => 'crew/visible/1/' + id + '/' + proof
const fingerprint = (r: VisibleDraft) => hash({ ...r, frame: undefined })
const instructions =
  '禁止重做前置取证。只在 scope.allowed 指定的已配准原片上框取，辅助图供证据对照，不准外推未见的一面或内部。不能整张图贴面。外壳需要独立分件、真实倒角、凹口、通孔和装配间隙。按原图核对端口、标准图纸和朝向。每批立即增量保存，新工序承接已完成工作。'
export const prefabInstructions = {
  annotate:
    instructions +
    geometryInstructions.annotate.split('有同版点位')[0] +
    '用 geometry_annotate 增量写入实体和禁放区。不要 omissions。像素框用原图，正面毫米轴向右向下、Z 居中向外。标记实际可读的丝印，说明高度依据与拆解方向。SSD 插接件单独登记 socket 或 contact，先核实标准。包含键槽和触点的总成不得拆成三角块。不能确认的部分在交接说明列明。',
  stock:
    instructions +
    geometryInstructions.stock +
    ' EDSFF、U.2、M.2、SATA 按本件适用性分别检索实际公共库标准件。不同厚度及键位不可拉伸互换。没有对应版本要指出差异，不得拿相似件代替。',
  model:
    instructions +
    geometryInstructions.model.split('调 geometry_push')[0] +
    ' 调用 geometry_push 复核装配和推送预览帧。可先分组预览，再不传 ids 出全量可见分件，读回 geometry_state 确认结果。此流程没有检入、批准或发布权限。',
}
const palettes: Record<string, (keyof typeof inputs)[]> = {
  annotate: ['geometry_photo', 'geometry_scan', 'geometry_project', 'geometry_annotate'],
  stock: ['geometry_photo', 'geometry_candidates', 'geometry_lock'],
  model: ['geometry_photo', 'geometry_project', 'geometry_surface', 'geometry_define', 'geometry_push'],
}
function load(lib: Library, id: string, scope: Scope) {
  const { doc, digest } = lib.read(id)
  need(
    'kind' in scope &&
      scope.kind === 'visible' &&
      !doc.model &&
      !doc.stock &&
      !doc.bom.parts.length &&
      !doc.approval,
    '预制范围已失效',
  )
  const signature = hash({ digest, proof: scope.proof, allowed: scope.allowed, limits: scope.limits })
  const path = key(id, scope.proof),
    record = lib.cache(path) as VisibleDraft | undefined
  const data: VisibleDraft =
    record?.signature === signature
      ? record
      : { signature, bom: { parts: [], zones: [], exemptions: [] }, zones: [], choices: [], groups: [] }
  doc.bom = data.bom
  if (data.stock) doc.stock = data.stock
  const parts = physical(doc),
    partById = new Map(parts.map((p) => [p.id, p]))
  const decisions = new Map(data.choices.map((d) => [d.item.owner, d]))
  const groups = new Map(data.groups.map((g) => [g.owner, g]))
  for (const p of [...doc.bom.parts, ...doc.bom.zones])
    need(scope.allowed.includes(p.proof), '零件来源不在核准范围 ' + p.id)
  const recipe = { zones: data.zones, groups: data.groups, choices: data.choices }
  const stamp = hash(data)
  return {
    lib,
    id,
    path,
    digest,
    doc,
    scope,
    data,
    recipe,
    draft: data,
    stamp,
    parts,
    partById,
    decisions,
    groups,
  }
}
function assess(v: ReturnType<typeof load>, role: string) {
  const { doc, data, parts, groups, decisions, scope, lib } = v
  const issues: string[] = []
  if (!parts.length) issues.push('等待定位实拍可见的分件')
  if (parts.length) evidence(doc, data.zones)
  const missing = parts
    .filter((p) =>
      role === 'stock'
        ? !decisions.has(p.id)
        : role === 'model' && decisions.get(p.id)?.item.mode !== 'library' && !groups.has(p.id),
    )
    .map((p) => p.id)
  if (missing.length) issues.push('待补齐 ' + missing.slice(0, 15).join('、'))
  if (parts.length && role !== 'annotate' && (role === 'model' || !missing.length))
    checkLocks(lib, doc, data.choices)
  const frame = data.frame?.key === fingerprint(data) ? data.frame : null
  const ready = frame?.count === parts.length
  if (role === 'model' && !ready) issues.push('尚未推送全部已定位的可见分件')
  const total = parts.length + Number(role === 'model')
  const done = parts.length - missing.length + Number(role === 'model' && ready)
  return {
    ok: !issues.length,
    issues,
    metrics: {
      role,
      proof: scope.proof,
      partial: true,
      limits: scope.limits,
      missing,
      total,
      done,
      parts: parts.length,
      zones: data.bom.zones.length,
      locked: decisions.size,
      defined: groups.size,
      progress: total ? done / total : 0,
      preview: frame,
      contacts: frame?.contacts || 0,
      rays: frame?.rays || 0,
    },
  }
}
export function prefabResult(lib: Library, id: string, role: string, proof: string) {
  try {
    return assess(load(lib, id, scopeFor(lib, id, proof)), role)
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return { ok: false, issues: [e.message], metrics: { role, partial: true, proof } }
  }
}
export function visiblePositions(lib: Library, id: string, proof: string) {
  const v = load(lib, id, scopeFor(lib, id, proof))
  const found = evidence(v.doc, v.data.zones)
  return { proof, limits: v.scope.limits, bom: v.doc.bom, boxes: found, stamp: v.stamp }
}
async function handle(ctx: ReadOnlyJob, ...[name, q]: GeometryJob) {
  const { lib, id, role, prefab: scope } = ctx
  ctx.valid()
  need(scope, 'Missing prefab scope')
  const v = load(lib, id, scope)
  const { doc, parts, stamp, recipe, data, groups, decisions } = v
  const stable = () => {
    ctx.valid()
    need(load(lib, id, scope).stamp === stamp, '预制配方已更新，请先读回', 409, 'STALE')
  }
  if (name === 'geometry_state') {
    const rows = paginated(doc.bom.parts, q)
    return {
      ...assess(v, role),
      stamp,
      count: rows.count,
      identity: doc.identity,
      zones: doc.bom.zones,
      allowed: scope.allowed,
      parts: rows.page.map((p) => ({
        ...p,
        lock: decisions.get(p.id)?.item,
        defined: groups.has(p.id),
        ...(q.recipe ? { recipe: groups.get(p.id) } : {}),
      })),
    }
  }
  if ('source' in q && q.source) need(scope.allowed.includes(q.source), '只可使用已核准的原图')
  if (name === 'geometry_photo') return photo(lib, doc, q)
  if (name === 'geometry_scan') return scan(lib, doc, q, ctx.signal)
  if (name === 'geometry_project') {
    const s = sourceOf(doc, q.source)
    return { side: doc.align[s.id]?.side, boxes: q.boxes.map((b) => projection(doc, s, b)) }
  }
  if (name === 'geometry_candidates') return candidates(lib, doc, q)
  if (name === 'geometry_surface') return probeSurface(v, q, ctx.signal)
  need('expected' in q && q.expected === stamp, '请先读回最新预制 stamp', 409, 'STALE')
  let extra = {}
  if (name === 'geometry_annotate') {
    need(!q.omissions?.length, '分件不能变更整机缺件说明')
    for (const p of [...q.parts, ...q.zones]) {
      need(scope.allowed.includes(p.source), '定位原图超出已复核范围 ' + p.id)
      if ('physical' in p && p.physical) {
        const s = sourceOf(doc, p.source)
        need(['front', 'back', 'bare'].includes(s.view) && p.level !== 'unknown', '不得代建未见件 ' + p.id)
        if (doc.category === 'ssd' && ['ic', 'passive', 'die'].includes(p.kind) && s.view !== 'bare')
          need(/裸板|裸片|拆解|bare pcb/i.test(s.label), '仅能按可见裸板定位内部器件 ' + p.id)
        if (['socket', 'contact'].includes(p.kind)) need(p.side !== 'both', '连接器请核对装配面')
      }
    }
    const patch = annotate(lib, doc, data, q)
    data.bom = patch.bom
    if (q.zoneNote) data.zoneNote = q.zoneNote
    // A revised pose cannot inherit a previous contact gauge or mesh.
    if (hash(data.bom) !== hash(doc.bom)) {
      data.choices = []
      data.groups = []
      delete data.stock
      delete data.frame
    }
  } else if (name === 'geometry_lock') {
    evidence(doc, data.zones)
    const { entries } = lock(lib, doc, data, q)
    bindEntries(lib, doc, entries)
    if (doc.stock) data.stock = doc.stock
    else delete data.stock
    const current = new Map(data.choices.map((d) => [d.item.owner, d]))
    data.groups = data.groups.filter(
      (g) =>
        current.has(g.owner) &&
        v.partById.has(g.owner) &&
        g.pose === localKey(doc, v.partById.get(g.owner)!, current.get(g.owner)!, g.segments),
    )
  } else {
    evidence(doc, data.zones)
    checkLocks(lib, doc, data.choices)
    if (name === 'geometry_define') extra = { changed: define(v, q) }
    else {
      need(name === 'geometry_push', '未知预制动作')
      const selected = parts.filter(
        (p) =>
          (!q.ids || q.ids.includes(p.id)) &&
          (groups.has(p.id) || decisions.get(p.id)?.item.mode === 'library'),
      )
      need(selected.length && (!q.ids || selected.length === q.ids.length), '待补齐指定实体')
      for (const source of new Set(selected.map((p) => p.proof))) {
        const s = sourceOf(doc, source)
        need(sha(lib.get(s.hash)) === s.hash, '原片已变化')
      }
      const bytes = await build(lib, doc, recipe, selected, ctx.signal)
      const checked = await inspectAssembly(lib, doc, recipe, bytes, selected, false)
      const full = parts.length === selected.length
      const locks = full && doc.stock ? await verifyStock(lib, doc, bytes) : null
      const image = await renderSheet(bytes, 'sheet', { assembly: true })
      stable()
      const frame = await requireValue(ctx.frame, 'Missing preview publisher')(
        bytes,
        selected,
        (full ? '可见分件' : '在制分组') + ' · ' + q.label,
      )
      stable()
      need(
        frame && typeof frame === 'object' && 'seq' in frame && typeof frame.seq === 'number',
        'Missing frame sequence',
      )
      data.frame = {
        key: fingerprint(data),
        asset: sha(bytes),
        seq: frame.seq,
        count: selected.length,
        ids: selected.map((p) => p.id),
        ...checked.metrics,
        samples: checked.metrics.samples ?? locks?.samples ?? 0,
      }
      extra = { frame, image, measurement: checked.metrics, full, limitations: scope.limits }
    }
  }
  stable()
  need(Buffer.byteLength(JSON.stringify(data)) <= 16 * 1024 * 1024, '预制记录过大，请按相同截面合并阵列')
  lib.cache(v.path, data)
  const updated = load(lib, id, scope)
  return { ...assess(updated, role), ...extra, stamp: updated.stamp }
}
export function prefabTools(ctx: ReadOnlyJob) {
  need(Object.hasOwn(palettes, ctx.role), '未知预制工位')
  for (const name of ['geometry_state', ...palettes[ctx.role]!] as const) {
    const schema = inputs[name]
    ctx.tool(name, labels[name], schema, (q) => handle(ctx, ...([name, schema.parse(q)] as GeometryJob)))
  }
}
