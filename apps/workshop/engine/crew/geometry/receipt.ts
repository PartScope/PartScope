import type { LockedRecipe, Measurements } from './types.ts'
import type { Project } from '../../project-types.ts'
import type { Library } from '../../library.ts'
import { hash, need, requireValue, sha } from '../../util.ts'
import { validFit } from '../../fit-record.ts'
import { placementChecks } from '../../assembly.ts'
import { stockProblems } from '../../stock/bindings.ts'
import { boundBoard, physical, evidence, evidenceKey } from './evidence.ts'
import { checkLocks } from './stock.ts'

// No agent-supplied checks, approval flags or exceptions are consumed here.
// The writer can only submit a content hash; project.edit independently
// rebuilds the actual bytes and every test before binding a clearance report.
const schema = 'PartScope/crew-geometry/1'
function authority(doc: Project) {
  return {
    id: doc.id,
    category: doc.category,
    source: evidenceKey(doc),
    identity: hash(doc.identity),
    photo: hash(
      doc.sources
        .filter((s) => !s.quarantine)
        .map((s) => [s.id, s.hash, s.role, s.view, s.owner, s.width, s.height, s.batch]),
    ),
    board: hash(doc.board),
    registration: hash(doc.align),
    bom: hash(doc.bom),
    lock: doc.stock?.digest || null,
    omissions: hash([doc.dispositions || [], doc.exceptions || {}, doc.zoneNote || '']),
  }
}
export function certificate(doc: Project, recipe: LockedRecipe, measured: Measurements) {
  const body = {
    schema,
    authority: authority(doc),
    evidence: evidence(doc, recipe.zones),
    recipe,
    ...measured,
  }
  return { ...body, digest: hash(body) }
}
function evaluate(lib: Library, doc: Project, requireFit: boolean) {
  need(doc.model, '缺少检入模型')
  const link = requireValue(doc.model.geometry, '缺少工坊装配检验凭据')
  const witness = lib.data(link) as ReturnType<typeof certificate>
  const { digest, ...body } = witness
  need(body.schema === schema && digest === hash(body), '几何凭据版本或内容已变化')
  need(hash(body.authority) === hash(authority(doc)), '工单、照片、坐标、规格或物料版本发生变化')
  need(
    body.asset === doc.model.hash && body.inspection === hash(lib.data(doc.model.data)),
    '装配文件或实测信息已变化',
  )
  need(!doc.model.proof || body.authority.source === doc.model.proof, '装配前置核验版本不一致')
  const { metrics, recipe, fit, stock, fingerprints, tests } = body
  need(
    recipe && Array.isArray(recipe.choices) && Array.isArray(recipe.groups) && Array.isArray(recipe.zones),
    '配方缺失',
  )
  const parts = physical(doc),
    n = parts.length
  const byId = new Map(parts.map((p) => [p.id, p]))
  const unique = <T>(items: T[], key: (item: T) => string) => new Set(items.map(key)).size === items.length
  need(
    n &&
      metrics.parts === n &&
      n === recipe.choices.length &&
      n === tests.length &&
      n === fingerprints.length &&
      metrics.sourceBoxes === n &&
      metrics.custom + metrics.library === n &&
      metrics.custom + (metrics.overprints || 0) === recipe.groups.length,
    '物料、几何与实测数量不一致',
  )
  need(
    unique(recipe.groups, (g) => g.owner) &&
      unique(recipe.choices, (d) => d.item.owner) &&
      unique(tests, (t) => t.id) &&
      unique(fingerprints, (r) => r.id),
    '凭据包含重复实体',
  )
  need(
    parts.every(
      (p, i) =>
        p.id === tests[i]!.id &&
        p.id === fingerprints[i]!.id &&
        recipe.choices[i]!.item.owner === p.id &&
        tests[i]!.rays > 0 &&
        tests[i]!.body.hits.length > 0 &&
        tests[i]!.contacts === (recipe.choices[i]!.contacts || recipe.choices[i]!.item.pins || 0),
    ),
    '装配量规未覆盖所有实体或声明的触点',
  )
  need(
    recipe.groups.every((g) => byId.has(g.owner)) &&
      metrics.contacts === tests.reduce((a, t) => a + t.contacts, 0) &&
      metrics.rays === tests.reduce((a, t) => a + t.rays, 0),
    '量规或实体记录不完整',
  )
  need(
    !fit.intersections.length &&
      fit.passages.every((r) => !r.failed.length) &&
      fit.passages.length === doc.bom.zones.filter((z) => z.kind === 'bore').length,
    '实体穿插或开孔受阻',
  )
  need(
    doc.stock
      ? stock?.digest === doc.stock.digest &&
          stock.instances === doc.stock.count &&
          stock.samples > 0 &&
          hash(stock) === hash(doc.model.stock) &&
          metrics.library === doc.stock.count
      : !stock && !metrics.library,
    '公共件版本与几何见证不一致',
  )
  if (requireFit) need(hash(fit) === hash(validFit(doc)), '净空校验失效')
  const faults = stockProblems(lib, doc)
  need(!faults.length, faults[0] || 'Invalid assembly receipt')
  need(hash(body.evidence) === hash(evidence(doc, recipe.zones)), '配准照片、实测坐标或孔位记录不一致')
  need(lib.present(doc.model.hash), '已检入的 GLB 不存在')
  return witness
}
export function geometryDistributionIssues(lib: Library, doc: Project) {
  try {
    evaluate(lib, doc, true)
    return []
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return [e.message]
  }
}
export async function verifyGeometryReceipt(lib: Library, doc: Project) {
  try {
    need(doc.model, '缺少检入模型')
    const current = evaluate(lib, doc, false)
    const { recipe } = current
    need(!doc.factory?.freeze, '已有其他装配锁，不允许改用通用配方')
    const problems = placementChecks({ ...doc, model: null }, boundBoard(lib, doc)).errors.filter(
      (err) => err.code !== 'collision',
    )
    if (problems[0]) need(false, problems[0].message)
    checkLocks(lib, doc, recipe.choices)
    const sources = new Set([
      ...current.evidence.parts.map((p) => p.hash),
      ...current.evidence.zones.map((z) => z.hash),
    ])
    for (const token of sources) lib.get(token)
    const [{ build }, { inspectAssembly }] = await Promise.all([
      import('./build.ts'),
      import('./metrology.ts'),
    ])
    const parts = physical(doc)
    const bytes = await build(lib, doc, recipe, parts)
    need(
      sha(bytes) === doc.model.hash && lib.get(doc.model.hash).equals(bytes),
      '按锁与实物配方重建得到不同的 GLB',
    )
    const observed = await inspectAssembly(lib, doc, recipe, bytes, parts, true)
    const replay = certificate(doc, recipe, observed)
    need(replay.digest === current.digest, '独立复测的射线、开孔、材质或装配结果与收据不符')
    return { ok: true, issues: [], metrics: replay.metrics, fit: replay.fit }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return { ok: false, issues: [e.message], metrics: {} }
  }
}
