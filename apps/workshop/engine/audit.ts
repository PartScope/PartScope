import { z } from 'zod'
import type { Project, Source, Alignment, BoardMap, Identity } from './project-types.ts'
import type { Library } from './library.ts'
import { fullFace } from './crew/evidence/frame.ts'
import { readingIssues } from './crew/evidence/reading-proof.ts'
import { distributionIssues } from './production/flow.ts'
import { stockProblems } from './stock/bindings.ts'
import { profileIssue } from './profile.ts'
import { hash, normalize, exactKey, round } from './util.ts'
import { policy, recipes, recipeFor, rolesFor } from '../rules/contract.ts'
import { placementChecks } from './assembly.ts'
import { assessModel } from './glb.ts'
import { objects } from './library.ts'
import { reconcile } from '../lib/reconciliation.ts'

export const ruleDigest = hash({ policy, recipes, checkVersion: 5 })
export function contentDigest(doc: Project) {
  const { comparisons: _comparisons, approval: _approval, links: _links, cover: _cover, ...design } = doc
  return hash({ design, ruleDigest })
}
export const reviewDigest = (doc: Project) =>
  hash({ content: contentDigest(doc), comparisons: doc.comparisons })
export function alignmentProblems(a: Alignment | undefined, dims: Pick<Identity, 'width' | 'height'>) {
  const notes: string[] = []
  if (!a) return ['缺少定位点']
  if (a.rms != null && a.rms > policy.maxRmsMM)
    notes.push('基准点 RMS ' + round(a.rms, 3) + ' mm，超过 ' + policy.maxRmsMM + ' mm')
  if (a.maxCheck == null) notes.push('缺少未参与拟合的独立检查点')
  else if (a.maxCheck > policy.maxCheckMM)
    notes.push('独立检查点偏差 ' + round(a.maxCheck, 3) + ' mm，超过 ' + policy.maxCheckMM + ' mm')
  if (a.mirrored !== a.expected) notes.push('正反面方向相反，检查左右镜像')
  if (a.coverage != null && a.coverage < 0.15) notes.push('定位点太集中，请在更远的两个角取点')
  if (a.width !== dims.width || a.height !== dims.height) notes.push('基准尺寸修改后需要重新配准')
  return notes
}
export function compatible(
  identity: Pick<Identity, 'boardNo' | 'revision'>,
  s: Pick<Source, 'boardNo' | 'revision'>,
) {
  return (
    !!identity.boardNo &&
    !!identity.revision &&
    !!s.boardNo &&
    !!s.revision &&
    exactKey(identity.boardNo) === exactKey(s.boardNo) &&
    exactKey(identity.revision) === exactKey(s.revision)
  )
}
interface Issue {
  stage: string
  code: string
  message: string
  target: string
  ids: string[]
}
const views: Record<string, string> = policy.views,
  partNames: Record<string, string> = policy.parts
const point = z.tuple([z.number(), z.number(), z.number()])
const inspection = z.object({
  version: z.string(),
  vertices: z.number(),
  triangles: z.number(),
  images: z.number(),
  normalMissing: z.number(),
  noPBR: z.number(),
  center: point,
  size: point,
  validator: z.string(),
  messages: z.string().array(),
  materials: z.array(
    z.object({
      name: z.string(),
      metal: z.number(),
      rough: z.number(),
      normal: z.boolean(),
      ao: z.boolean(),
      base: z.boolean(),
      pbr: z.boolean(),
      unlit: z.boolean(),
    }),
  ),
  meshNodes: z.array(
    z.object({
      index: z.number(),
      min: point,
      max: point,
      chain: z.array(z.object({ name: z.string(), idx: z.number() })),
    }),
  ),
})
export function audit(lib: Library, doc: Project) {
  const d = doc.identity,
    recipe = recipeFor(doc.category),
    issues: Issue[] = [],
    warnings: Issue[] = []
  const add = (stage: string, code: string, message: string, target = '', ids: string[] = []) => {
    issues.push({ stage, code, message, target, ids })
  }
  if ('unknown' in recipe && recipe.unknown) add('identity', 'category', recipe.inspect, 'category')
  const warn = (stage: string, code: string, message: string, target = '', ids: string[] = []) =>
    warnings.push({ stage, code, message, target, ids })
  if (doc.factory?.coverage === 'front-envelope')
    add('sources', 'front-only', '正面外形预览缺少同批次背面照片，补齐双面配准后才能签核。')
  const sources = new Map(doc.sources.filter((s) => !s.quarantine).map((s) => [s.id, s]))
  for (const s of doc.sources)
    if (s.quarantine) warn('sources', 'quarantine', s.label + ' 已隔离。' + s.quarantine, s.id)
  const source = (id: string) => sources.get(id)
  const refs = doc.sources.filter((s) => s.format === 'image' && !s.quarantine)
  const missing = objects(doc).filter((k) => !lib.present(k))
  const mm = d.width > 0 && d.height > 0 && d.depth > 0
  const identity = (['manufacturer', 'name', 'sku', 'variant'] as const).filter((k) => !d[k])
  if (identity.length) add('identity', 'id', '补充厂商、型号、SKU 或版本范围')
  if (!d.revision && !d.scopeNote) add('identity', 'revision', '写明硬件修订或暂未确认的原因')
  if (!mm) add('identity', 'size', '录入长、宽、厚三项毫米尺寸')
  if (!d.basis || !source(d.basis) || !d.dimensionNote)
    add('identity', 'scale', '指定外形尺寸的来源与图纸页码或测量位置')
  if (missing.length) add('sources', 'missing', '有 ' + missing.length + ' 个本地文件缺失，请从备份恢复')
  if (
    !doc.sources.some(
      (s) =>
        !s.quarantine &&
        ['spec', 'drawing', 'manual', 'teardown', 'other'].includes(s.role) &&
        s.extracted &&
        (s.chars ?? 0) > 0,
    )
  )
    add('sources', 'document', '导入可提取正文的规格、尺寸图或产品手册')
  const expected = [...new Set(Object.keys(policy.comparisons).map(rolesFor))]
  const usableRefs = refs.filter((s) => Math.max(s.width ?? 0, s.height ?? 0) >= policy.viewMinPx)
  if (!usableRefs.length)
    add('sources', 'photo', '至少补充一张实物参考原图，长边至少 ' + policy.viewMinPx + ' px', 'front')
  for (const view of expected) {
    if (!usableRefs.some((s) => s.view === view))
      warn(
        'sources',
        'photo',
        '缺少' + views[view] + '原图，长边至少 ' + policy.viewMinPx + ' px（已降级为警示，不阻断建模）',
        view,
      )
  }
  let board: BoardMap | null = null
  if (doc.board.mode === 'bound') {
    const s = source(doc.board.source)
    if (!s?.board || !compatible(d, s)) add('board', 'edition', '点位图与项目板号或硬件修订不匹配')
    else {
      if (!doc.board.note || !source(doc.board.proof) || s.id === doc.board.proof)
        add('board', 'match', '用另一份资料核对接口、孔位和版次')
      try {
        board = lib.board(s)
      } catch {
        add('board', 'file', '无法读取点位数据，请恢复原件')
      }
      if (s.board.counts.conflicting) add('board', 'conflict', '点位图存在多网冲突，需先复核文件')
      if (!doc.align[s.id]) add('align', 'boardScale', '用独立检查点标定点位图的物理尺度', s.id)
    }
  } else if (doc.board.mode !== 'absent' || doc.board.note.trim().length < 4)
    add('board', 'unconfirmed', '核对点位版本，或注明缺失原因并按外观参考继续')
  else warn('board', 'no_board', '没有绑定同版点位图。无法声明真实布线。')
  const accepted = doc.facts.filter((x) => x.status === 'accepted'),
    keys = new Map<string, string>()
  for (const f of accepted) {
    const s = source(f.source)
    if (!s) add('facts', 'source', '字段「' + f.field + '」缺少原件', f.id)
    if (s?.board && (doc.board.mode !== 'bound' || doc.board.source !== s.id))
      add('facts', 'board_unbound', '点位取值尚未绑定同一版次', f.id)
    if (f.level === 'unknown') add('facts', 'unknown', '未知项不能核实为规格', f.id)
    if (f.level === 'inferred') warn('facts', 'inferred', f.field + ' 按推定展示', f.id)
    if (f.level === 'verified' && !['maker', 'measurement', 'fixture'].includes(s?.owner ?? ''))
      add('facts', 'proof', f.field + ' 缺少原厂或实测依据', f.id)
    if (
      f.level === 'corroborated' &&
      !accepted.some(
        (g) =>
          g !== f &&
          normalize(g.field) === normalize(f.field) &&
          exactKey(g.value) === exactKey(f.value) &&
          g.batch === f.batch &&
          g.source !== f.source &&
          source(g.source)?.origin &&
          s?.origin &&
          normalize(source(g.source)?.origin) !== normalize(s.origin) &&
          source(g.source)?.hash !== s?.hash,
      )
    )
      add('facts', 'cross', f.field + ' 还需另一个独立来源印证', f.id)
    const key = normalize(f.field) + '|' + exactKey(f.batch)
    if (keys.has(key) && keys.get(key) !== exactKey(f.value))
      add('facts', 'conflict', '同一范围的「' + f.field + '」取值不同，请选择或区分批次', f.id)
    keys.set(key, exactKey(f.value))
  }
  const unresolved = doc.facts.filter(
    (f) =>
      f.status === 'candidate' &&
      keys.has(normalize(f.field) + '|' + exactKey(f.batch)) &&
      keys.get(normalize(f.field) + '|' + exactKey(f.batch)) !== exactKey(f.value),
  )
  if (unresolved[0])
    add(
      'facts',
      'openConflict',
      unresolved.length + ' 条候选与已采纳数值冲突，请留下取舍理由',
      unresolved[0].id,
    )
  for (const field of recipe.facts)
    if (!accepted.some((f) => normalize(f.field) === normalize(field) && (!f.batch || f.batch === d.batch)))
      add('facts', 'required', '待核对「' + field + '」', field)
  const alignedFaces = ['front', 'back'].filter((face) =>
    Object.entries(doc.align).some(([key, a]) => a.side === face && source(key)?.format === 'image'),
  )
  if (!alignedFaces.length) add('align', 'missing', '至少标定一张正面或背面原图', 'front')
  else
    for (const face of ['front', 'back'])
      if (!alignedFaces.includes(face))
        warn(
          'align',
          'missing',
          face === 'front' ? '缺少正面原图标定（按单面/推定继续）' : '缺少背面原图标定（按单面/推定继续）',
          face,
        )
  if (doc.entryPolicy && !doc.sandbox && ['ram', 'board', 'gpu'].includes(doc.category)) {
    for (const face of alignedFaces) {
      const ref = refs.find((s) => doc.align[s.id]?.side === face)
      if (ref && !fullFace(doc, face))
        warn(
          'align',
          'partial_face',
          (face === 'front' ? '正面' : '背面') + '只完成局部校准，未见区域按推定处理',
          ref.id,
        )
    }
  }
  for (const reason of readingIssues(lib, doc)) add('facts', 'reading', reason)
  for (const [key, a] of Object.entries(doc.align)) {
    const s = source(key)
    if (!s || s.hash !== a.hash) {
      add('align', 'reference', '配准使用的原件已变化', key)
      continue
    }
    for (const why of alignmentProblems(a, d)) add('align', 'calibration', s.label + ' · ' + why, key)
  }
  const physical = doc.bom.parts.filter((p) => p.physical)
  for (const kind of recipe.parts)
    if (!physical.some((p) => p.kind === kind)) {
      const gap = doc.exceptions[kind]
      if (!gap?.reason || !source(gap.proof) || ['base', 'ic', 'rotor'].includes(kind))
        add('bom', 'role', '补充「' + partNames[kind] + '」实体或注明本版不适用的依据', kind)
      else warn('bom', 'role_omitted', partNames[kind] + ' · ' + gap.reason, kind)
    }
  if (!doc.bom.zones.length && !doc.zoneNote)
    add('bom', 'keepout_missing', '定义安装孔、插拔或扫掠禁区，或说明无需禁区的原因')
  if (!physical.some((p) => p.hotspot)) add('bom', 'hotspot', '至少设置一个可交互的实体')
  if (!physical.some((p) => p.explode.some((n) => n !== 0)))
    add('bom', 'assembly', '给可移开的部件设置分解向量')
  const checks = placementChecks(doc, board)
  const ledger = board ? reconcile(doc, board, policy.maxCenterErrorMM) : null
  if (ledger) {
    const pending = ledger.states.filter((x) => x.status === 'open' || x.error)
    if (pending.length)
      add(
        'bom',
        'unaccounted',
        pending.length +
          ' 个点位待核对 · ' +
          pending
            .slice(0, 4)
            .map((x) => x.ref)
            .join('、') +
          (pending.length > 4 ? ' 等' : ''),
        'inventory',
      )
  }
  for (const v of checks.errors) add('bom', v.code, v.message, v.ids?.[0], v.ids)
  for (const v of checks.warnings) warn('bom', v.code, v.message, v.ids?.[0], v.ids)
  if (doc.stock) {
    for (const msg of stockProblems(lib, doc)) add('bom', 'stock_stale', msg, 'stock')
    const local = doc.stock.locks.filter((q) => ['private', 'needs-review'].includes(q.license))
    if (local.length && !doc.sandbox)
      add('model', 'stock_license', local.length + ' 个模型授权仅限本地，请核实分发权或换用其他版本', 'stock')
    if (doc.model?.stock?.digest !== doc.stock.digest)
      add('model', 'stock_rebuild', '锁定清单已更新，需检入实际包含公共器件的模型', 'stock')
  } else if (doc.model?.stock)
    add('model', 'stock_rebuild', '原模型含已解除的器件版本，请检入更新后的 GLB', 'stock')
  let mapped: Record<string, number> | null = null
  if (!doc.model) add('model', 'glb', '选择静态 GLB 进行节点、尺寸、材质核对')
  else {
    try {
      const result = assessModel(doc, inspection.parse(lib.data(doc.model.data)))
      for (const v of result.errors) add('model', v.code, v.message, v.ids?.[0], v.ids)
      for (const v of result.warnings) warn('model', v.code, v.message)
      mapped = result.mapped
    } catch {
      add('model', 'file', '模型检测数据缺失或损坏，请重新导入 GLB')
    }
  }
  for (const reason of distributionIssues(lib, doc)) add('model', 'production_proof', reason, 'production')
  const profile = profileIssue(lib, doc)
  if (profile) add('model', 'profile', profile, 'profile')
  const content = contentDigest(doc)
  const availableViews = Object.entries(policy.comparisons).filter(([view]) =>
    usableRefs.some((s) => s.view === rolesFor(view)),
  )
  const reviewViews = availableViews.length ? availableViews : [['front', policy.comparisons.front]]
  for (const [view, title] of Object.entries(policy.comparisons)) {
    const c = doc.comparisons[view]
    const requiredView = reviewViews.some(([k]) => k === view)
    if (!c) {
      if (requiredView) add('review', 'comparison', '还未验收' + title, view)
      else warn('review', 'comparison_skipped', '缺少' + title + '原图，跳过该视角对照', view)
    } else if (c.digest !== content || !source(c.source) || !lib.present(c.image))
      add('review', 'stale', title + ' 对照已过期，需重新验收', view)
  }
  const stamp = reviewDigest(doc)
  if (!doc.approval || doc.approval.digest !== stamp)
    add('release', 'review', doc.approval ? '资料或验收已变，需重新签核' : '完成逐项对照后签核版本')
  if (doc.sandbox) warn('release', 'test', '校验样本只能生成带演练标记的样本包')
  const stages = policy.stages.map(([id, label, help]) => {
    const items = issues.filter((i) => i.stage === id)
    return {
      id,
      label,
      help,
      count: items.length,
      first: items[0]?.message || '',
      warnings: warnings.filter((i) => i.stage === id).length,
    }
  })
  return {
    stages,
    issues,
    warnings,
    content,
    stamp,
    ruleDigest,
    next: issues[0]?.stage || 'release',
    ready: !issues.length,
    canSign: !issues.some((i) => i.stage !== 'release'),
    mapped,
    inventory: ledger?.counts,
    metrics: {
      checks: checks.checks,
      parts: checks.physical,
      accepted: accepted.length,
      refs: refs.length,
      missing: missing.length,
    },
  }
}
