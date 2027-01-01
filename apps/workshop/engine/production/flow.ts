import type { Inventory, Evidence, M2Check } from './types.ts'
import { z } from 'zod'
const witnessSchema = z.object({
  plan: z.string(),
  source: z.string(),
  lock: z.string(),
  model: z.string(),
  versions: z.string(),
  fit: z.string(),
  stock: z.object({ samples: z.number(), instances: z.number() }),
  tests: z.array(
    z.object({
      deviations: z.array(z.object({ id: z.string(), overlap: z.number(), note: z.string() })).optional(),
    }),
  ),
})
const inventorySchema = z.looseObject({
  rows: z.array(
    z.looseObject({
      family: z.string(),
      matches: z.array(z.looseObject({ key: z.string(), sha256: z.string() })),
    }),
  ),
})
import type { Project, XY } from '../project-types.ts'
import type { Library } from '../library.ts'
import { need, hash, now, round } from '../util.ts'
import { protocol, labels, phases, planType, bindingList } from './contract.ts'
import { checkEvidence } from './evidence.ts'
import { resolveParts, place, searchParts } from './resolve.ts'
import { stockProblems } from '../stock/bindings.ts'
import { validFit } from '../fit-record.ts'

// Assembly recipes are content-addressed separately from the agent chat.
// Only the original archive, the reference board and the frozen parts
// participate. The search cache by itself is never treated as evidence.
export function inputs(lib: Library, doc: Project, { blobs = true } = {}) {
  const f = doc.factory
  need(f?.protocol === protocol, '请先提交本批次的原图、尺寸资料与实例清单', 422, 'NO_PLAN')
  const checked = checkEvidence(lib, doc, lib.data(f.plan), { blobs })
  need(checked.sourceStamp === f.sourceStamp, '原件身份或取证范围变化，需重审清单', 409, 'SOURCE_CHANGED')
  return checked
}
const context = (lib: Library, id: string, rev: number) => {
  lib.compare(id, rev)
  const { doc } = lib.read(id)
  need(!doc.approval, '已签核版本请先在新修订中解除签核。保留原交付。', 409, 'REVIEWED')
  return doc
}
export const report = (ctx: Evidence, lookup: Inventory) => {
  const fixtures = Object.values(ctx.align)
  return {
    count: ctx.parts.size,
    sources: ctx.origin.size,
    gauges: ctx.plan.gauges.length,
    maxError: round(Math.max(...ctx.residuals.map((p) => p.center)), 4),
    microscopy: ctx.plan.microscopy.length,
    registrations: fixtures.map((a) => ({
      side: a.side,
      source: a.hash,
      rms: round(a.rms, 4),
      check: round(a.maxCheck, 4),
      points: a.points.length,
    })),
    missing: lookup.missing,
    families: ctx.family.size,
    unobserved: ctx.plan.missing.length,
  }
}
const unchanged = (d: Project) =>
  hash({
    identity: d.identity,
    bom: d.bom,
    stock: d.stock?.digest,
    align: d.align,
    model: d.model?.hash || '',
  })
export function state(lib: Library, doc: Project) {
  const f = doc.factory
  if (!f)
    return {
      stage: 0,
      legacy: !!doc.recipe,
      issues: doc.recipe ? ['旧配方只保留作比对，需用实物资料重新建模'] : [],
    }
  const issues: string[] = []
  try {
    inputs(lib, doc, { blobs: false })
    if (f.freeze) {
      if (
        f.freeze.lock !== doc.stock?.digest ||
        f.freeze.catalog !== hash(doc.bom) ||
        f.basis !== unchanged(doc)
      )
        issues.push('尺寸、配准、实体、模型或版本绑定已修改')
      issues.push(...stockProblems(lib, doc))
    }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    issues.push(e.message)
  }
  const ready = !!f.receipt && !issues.length
  return {
    stage: issues.length ? 0 : ready ? 7 : f.freeze ? 5 : f.report.missing ? 3 : 4,
    ready,
    issues,
    plan: f.plan,
    report: f.report,
    freeze: f.freeze,
    receipt: ready ? f.receipt : undefined,
  }
}
export function status(lib: Library, id: string, { include = true } = {}) {
  const { doc, rev } = lib.read(id),
    s = state(lib, doc)
  const steps = phases.map((key, i) => ({
    key,
    label: labels[i],
    state: i < s.stage ? 'done' : i === s.stage ? 'active' : 'next',
  }))
  const f = doc.factory
  return {
    id,
    rev,
    sku: doc.identity.sku,
    variant: doc.identity.batch,
    category: doc.category,
    steps,
    protocol,
    ...s,
    ...(f && include
      ? {
          inventory: inventorySchema.parse(lib.data(f.inventory)),
          locked: f.selections ? bindingList.parse(lib.data(f.selections)) : [],
          missing: planType.parse(lib.data(f.plan)).missing,
        }
      : {}),
    // Read-only summary deliberately excludes all origin URLs and local paths.
    sources: include
      ? doc.sources
          .filter((s) => !s.quarantine && !s.productionLog && s.role !== 'other')
          .map((s) => ({
            hash: s.hash,
            format: s.format,
            owner: s.owner,
            view: s.view,
            role: s.role,
            width: s.width,
            height: s.height,
            pages: s.pages,
            matching: s.batch === doc.identity.batch,
          }))
      : undefined,
  }
}
export function diagnose(lib: Library, id: string, input: unknown) {
  const { doc } = lib.read(id)
  const ctx = checkEvidence(lib, doc, input)
  const inventory = searchParts(lib, ctx)
  return { inventory, report: report(ctx, inventory) }
}
export function propose(lib: Library, id: string, rev: number, input: unknown) {
  const doc = context(lib, id, rev)
  // Replacing a published, manually assembled or unrelated project would
  // mix batches. Such a product can be trialled in an independent project.
  need(
    !doc.recipe &&
      ((!doc.stock && !doc.model && !doc.bom.parts.length) ||
        (doc.factory && doc.factory.basis === unchanged(doc))),
    '当前工程包含历史模型或独立手工编辑。请使用独立工程验证本配方',
    409,
    'PRESERVE',
  )
  const ctx = checkEvidence(lib, doc, input)
  const index = searchParts(lib, ctx)
  doc.factory = {
    protocol,
    ...(ctx.plan.coverage ? { coverage: ctx.plan.coverage } : {}),
    plan: lib.putJSON(ctx.plan),
    sourceStamp: ctx.sourceStamp,
    inventory: lib.putJSON(index),
    report: report(ctx, index),
    baseline: unchanged(doc),
    created: now(),
  }
  doc.comparisons = {}
  doc.approval = null
  lib.commit(
    doc,
    rev,
    ctx.plan.coverage
      ? '核对正面标定与外壳尺寸，仅预览可见装配'
      : '核对原件与正反面标定，按封装和料号检索公共库',
  )
  return status(lib, id)
}
export function refresh(lib: Library, id: string, rev: number) {
  const doc = context(lib, id, rev),
    f = doc.factory
  const ctx = inputs(lib, doc)
  need(f && !f.freeze, '当前清单已锁定。更换件请重新提交清单', 409, 'LOCKED')
  const index = searchParts(lib, ctx)
  f.inventory = lib.putJSON(index)
  f.report = report(ctx, index)
  lib.commit(doc, rev, '刷新精确型号及封装检索结果')
  return status(lib, id)
}
export function freeze(lib: Library, id: string, rev: number, selection: unknown) {
  const doc = context(lib, id, rev),
    f = doc.factory
  const ctx = inputs(lib, doc)
  need(
    f && !f.freeze && f.baseline === unchanged(doc),
    '冻结前工程已发生变化，请复核原件和清单',
    409,
    'PRESERVE',
  )
  const matches = inventorySchema.parse(lib.data(f.inventory))
  const choices = resolveParts(lib, ctx, matches, selection)
  const lock = place(lib, doc, ctx, choices)
  f.selections = lib.putJSON([...choices.values()].map((x) => x.entry))
  doc.model = null
  f.freeze = lock
  f.basis = unchanged(doc)
  doc.comparisons = {}
  lib.commit(doc, rev, '冻结公共库版本和实物点位，' + lock.instances + ' 个独立实例')
  return status(lib, id)
}
export function verifyLock(lib: Library, doc: Project) {
  const ctx = inputs(lib, doc)
  const f = doc.factory
  need(
    f?.freeze && f.selections && f.basis === unchanged(doc),
    '缺少有效的装配锁，或工程已变化',
    409,
    'UNLOCKED',
  )
  const choices = resolveParts(lib, ctx, inventorySchema.parse(lib.data(f.inventory)), lib.data(f.selections))
  const scratch = structuredClone(doc)
  const lock = place(lib, scratch, ctx, choices)
  need(
    hash(lock) === hash(f.freeze) && unchanged(scratch) === f.basis,
    '无法从原件与公共件复现当前清单',
    409,
    'UNREPRODUCIBLE',
  )
  const faults = stockProblems(lib, doc)
  need(!faults.length, faults[0] ?? 'Stock changed', 409, 'LIBRARY_CHANGED')
  return ctx
}
// Summary for the contact inspector. Surface counts and extents come from
// independent ray tests on the checked-in GLB, never from the product name.
type FaceReading = { count: number; depth: XY; visible: XY; start: XY; width: XY }
function contactFaces(type: string, pins: M2Check['pins']) {
  if (!['m2-m', 'm2-bm'].includes(type) || !pins?.length) return {}
  const faces: Partial<Record<'front' | 'back', FaceReading>> = {}
  for (const face of [1, -1]) {
    const bank = pins.filter((p) => p.face === face)
    if (!bank.length || !bank.every((p) => Number.isFinite(p.depth))) return {}
    const span = (k: keyof M2Check['pins'][number]): [number, number] => [
      Math.min(...bank.map((t) => t[k])),
      Math.max(...bank.map((t) => t[k])),
    ]
    faces[face > 0 ? 'front' : 'back'] = {
      count: bank.length,
      depth: span('depth'),
      visible: span('visibleLength'),
      start: span('leading'),
      width: span('width'),
    }
  }
  const front = pins.find((t) => t.face === 1),
    back = pins.find((t) => t.face === -1)
  if (!front || !back) return {}
  const stagger = Number(Math.abs(front.y - back.y).toFixed(4))
  return { faces, stagger }
}
type Inspection = Awaited<ReturnType<typeof import('./assembly.ts').inspect>> & {
  offset: number
  data: Buffer
}
export function record(lib: Library, doc: Project, output: Inspection) {
  need(doc.factory, 'Missing factory record')
  doc.factory.receipt = makeReceipt(lib, doc, output)
}
export function makeReceipt(
  lib: Library,
  doc: Project,
  { data, offset, tests, unique, fingerprints, stock, fit }: Inspection,
) {
  const f = doc.factory
  need(f?.freeze && doc.model, 'Missing frozen assembly')
  const checks = {
    offset,
    tests,
    fingerprints,
    unique,
    stock,
    fit: hash(fit),
    model: doc.model.hash,
    plan: f.plan,
    source: f.sourceStamp,
    lock: f.freeze.lock,
    versions: f.selections,
  }
  f.basis = unchanged(doc)
  return {
    date: now(),
    asset: doc.model.hash,
    witness: lib.putJSON(checks),
    instances: stock.instances,
    vertices: stock.samples,
    unique,
    candidates: fit.candidates,
    bores: fit.passages.length,
    contacts: tests.reduce((a, b) => a + (b.contacts ?? 0), 0),
    bytes: data.length,
    deviations: tests.flatMap((t) => ('deviations' in t ? t.deviations || [] : [])),
    gauges: tests.map((t) => {
      const { id, type, contacts, rays, pitch } = t
      const keys = 'keys' in t ? t.keys : undefined,
        edge = 'edge' in t ? t.edge : undefined
      const bevel = 'bevel' in t ? t.bevel : undefined,
        thickness = 'thickness' in t ? t.thickness : undefined
      const radius = 'radius' in t ? t.radius : undefined,
        land = 'land' in t ? t.land : undefined
      return {
        id,
        type,
        contacts,
        rays,
        keys,
        edge,
        bevel,
        thickness,
        radius,
        land,
        pitch,
        ...('land' in t ? contactFaces(type, t.pins) : {}),
      }
    }),
  }
}
import { panelDistributionIssues } from '../crew/panel/receipt.ts'
import { certIssues } from '../crew/cert/index.ts'
import { geometryDistributionIssues } from '../crew/geometry/receipt.ts'
export function distributionIssues(lib: Library, doc: Project) {
  if (doc.model?.panel) return panelDistributionIssues(lib, doc)
  if (doc.model?.cell) return certIssues(lib, doc)
  if (doc.model?.geometry) return geometryDistributionIssues(lib, doc)
  if (doc.sandbox) return []
  // Existing signed motherboards remain subject to their original stock,
  // boardview, clearance and independent review rules.
  if (doc.category === 'board' && !doc.factory) return []
  if (!doc.factory)
    return doc.model
      ? ['尚未用原始照片和公共库完成装配，旧模型仅作本机参考']
      : ['需先导入取证清单并锁定公共模型']
  const s = state(lib, doc),
    f = doc.factory
  if (!s.ready || !f.receipt || !doc.model)
    return s.issues.length ? s.issues : ['尚未经过公共库装配和接口量规']
  try {
    const r = witnessSchema.parse(lib.data(f.receipt.witness))
    need(
      r.plan === f.plan &&
        r.source === f.sourceStamp &&
        r.lock === doc.stock?.digest &&
        r.model === doc.model?.hash &&
        r.versions === f.selections &&
        f.receipt.asset === doc.model.hash &&
        r.fit === hash(validFit(doc)) &&
        r.stock.samples === doc.model.stock?.samples,
      '版本或几何证明已失效',
    )
    need(
      r.stock.instances === doc.bom.parts.filter((p) => p.physical).length &&
        r.tests.length === f.report.gauges,
      '实体验证或接口覆盖不完整',
    )
    const plan = planType.parse(lib.data(f.plan))
    const discrepancies = r.tests.flatMap((t) => t.deviations || [])
    return [
      ...plan.missing.filter((q) => q.area).map((q) => q.name + ' 缺少实物资料'),
      ...discrepancies.map((q) => q.id + ' 超出元件区域 ' + q.overlap + ' mm。' + q.note),
    ]
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return [e.message]
  }
}
