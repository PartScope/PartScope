import type { ModelContext, Grant } from './types.ts'
import type { Project, Component } from '../../project-types.ts'
// Authorized layout inference. The only persisted records are an isolated
// preview step via ctx.frame and a grant-bound verification cache. No model,
// approval, registration, source, BOM or binding is written to the project.
import type { Library } from '../../library.ts'
import { z } from 'zod'
import { need, requireValue, hash, sha, now } from '../../util.ts'
import { fromBOM } from '../../live.ts'
import { scopeFor } from '../prefab/gate.ts'
import { prefabSnapshot, prefabPath } from '../prefab/stream.ts'
import { prefabDraft, prefabBlueprint, prefabResult, replayPrefab } from '../prefab/geometry.ts'
import { current, loadState, checkedGrant } from './state.ts'
import { verifiedStock, donorStockState } from './stock.ts'
import { donorLimits } from './model-plan.ts'
import { composeDonor, donorPicture } from './model-compose.ts'

const schema = 'PartScope/donor-model/1'
const storageKey = (id: string, grant: Grant) => 'crew/donor/model/1/' + id + '/' + grant.proof
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const required = ['back', 'front', 'explode'] as const
const display = { back: '背面裸板', front: '正面外观', explode: '分离装配' }
const validGap = z.number().min(8).max(28)
const list = (m: { limits: string[] }) => [...new Set([...(m.limits || []), ...donorLimits])]
const mismatch = (ok: boolean, what: string) =>
  requireValue(ok, what + ' 已发生变化，需重新读取当前工位', 409, 'STALE')
function signature(lib: Library, id: string, grant: Grant, stock: ReturnType<typeof donorStockState>) {
  const v = loadState(lib, id, grant)
  const cached = requireValue(prefabDraft(lib, id), '缺少已经复核的预制卡边')
  const scope = scopeFor(lib, id, cached.proof)
  const bp = prefabBlueprint(lib, id, scope.proof)
  const result = prefabResult(lib, id, 'model', scope.proof)
  need(
    !bp.changed && result.ok && 'preview' in result.metrics && result.metrics.preview?.asset,
    '外观工序待更新 ' + result.issues.join('。'),
  )
  need(
    'registration' in stock &&
      stock.registration === v.proof &&
      v.verified &&
      stock.frame?.prefab === bp.digest &&
      stock.level === 'inferred' &&
      stock.annotation &&
      stock.proof &&
      stock.parts?.length &&
      !stock.missing?.length &&
      stock.total === stock.locked,
    '参照授权、定位或公共件锁未完整复验',
  )
  const layout = requireValue(
    Object.values(v.records).find((s) => s.role === 'layout'),
    '没有经授权的裸板布局原件',
  )
  need(
    stock.parts.every((p) => p.proof === layout.id && p.sourceHash === layout.hash) &&
      stock.zones.every((p) => p.proof === layout.id && p.sourceHash === layout.hash),
    '样板与机械对照来源越界',
  )
  const base = {
    schema,
    id,
    grant: grant.proof,
    revision: grant.rev,
    target: grant.digest,
    registration: v.proof,
    annotation: stock.annotation,
    stock: stock.proof,
    prefab: scope.proof,
    blueprint: bp.digest,
    exterior: result.metrics.preview.asset,
    source: layout.id,
    sourceHash: layout.hash,
    level: 'inferred',
    placements: hash(stock.parts),
    keepouts: hash(stock.zones),
    bindings: hash(stock.locks),
  }
  return { ...base, stamp: hash(base) }
}
type ModelInputs = 'stock' | 'annotation' | 'donor' | 'seenDonor'
type ModelRequest = Omit<ModelContext, ModelInputs> & Partial<Pick<ModelContext, ModelInputs>>
function context(ctx: ModelRequest) {
  const { role, lib, id, stock, annotation, order } = ctx
  need(role === 'donorModel' && ctx.session && order?.donor?.grant, '仅限授权的样板装配工位')
  current(ctx)
  need(stock, 'Missing authorized donor stock')
  const basis = signature(lib, id, order.donor.grant, stock)
  mismatch(
    basis.prefab === ctx.prefab?.proof &&
      basis.registration === ctx.donor?.proof &&
      basis.annotation === annotation?.proof &&
      order.prefab?.proof === basis.prefab,
    '当前参照装配依据',
  )
  return basis
}
type Snapshot = Awaited<ReturnType<typeof compile>>
type Step = { seq: number; hash: string }
function checkSnapshot(
  lib: Library,
  id: string,
  basis: ReturnType<typeof signature>,
  a: Snapshot,
  step: Step,
) {
  const s = requireValue(prefabSnapshot(lib, id, step.seq), '参照帧已被移除，请重新推送')
  const model = s.model
  mismatch(
    s.proof === basis.prefab &&
      s.rev === basis.revision &&
      s.digest === basis.target &&
      s.steps.some((q) => q.seq === step.seq && q.hash === step.hash) &&
      model.hash === sha(a.bytes) &&
      model.hash === step.hash &&
      model.bytes === a.bytes.length &&
      model.triangles === a.receipt.triangles,
    '参照分件帧',
  )
  const record = (p: Component) => [p.id, p.center, p.size, p.explode, p.kind, p.material, p.side, p.marking]
  need(
    hash(model.components.map(record)) === hash(fromBOM(a.parts).map(record)),
    '分离预览的节点、尺寸、姿态或材质记录不符',
  )
  for (const p of model.components) if (p.id.startsWith('DNR_')) need(!p.marking, '样板不得转用未核实的印字')
  // prefabPath re-hashes the on-disk frame before returning its local path.
  prefabPath(lib, id, model.hash)
}
async function compile(
  lib: Library,
  id: string,
  grant: Grant,
  gap: number,
  signal: AbortSignal | undefined,
  expected: string,
) {
  const stock = await verifiedStock(lib, id, grant)
  signal?.throwIfAborted()
  const basis = signature(lib, id, grant, stock)
  if (expected) mismatch(basis.stamp === expected, '供料指纹')
  const raw = await replayPrefab(lib, id, basis.prefab, signal)
  mismatch(raw.bp.digest === basis.blueprint && sha(raw.bytes) === basis.exterior, '原件配方')
  const a = await composeDonor(raw, stock, gap, signal)
  signal?.throwIfAborted()
  const preview = hash([basis.stamp, gap, a.receipt])
  const fresh = donorStockState(lib, id, grant)
  mismatch(signature(lib, id, grant, fresh).stamp === basis.stamp, '装配期间选型')
  return {
    ...a,
    basis,
    gap,
    preview,
    limits: list(stock),
    unresolved: stock.unresolved || [],
    locked: stock.locks.length,
  }
}
function summarize(a: Snapshot) {
  const r = a.receipt,
    b = a.basis
  return {
    schema,
    role: 'donorModel',
    level: 'inferred',
    scope: 'inferred-layout-only',
    partial: true,
    grant: b.grant,
    registration: b.registration,
    annotation: b.annotation,
    stock: b.stock,
    prefab: b.prefab,
    source: b.source,
    sourceHash: b.sourceHash,
    hash: r.asset,
    parts: r.parts,
    zones: r.probes.length,
    contacts: r.contacts,
    rays: r.rays,
    seamRays: r.seamRays,
    banks: r.banks,
    triangles: r.triangles,
    bytes: r.bytes,
    locked: a.locked,
    sampled: r.placements.length,
    holes: r.probes.length,
    unresolved: a.unresolved.length,
    limits: a.limits,
    checks: r.proof,
    preview: a.preview,
  }
}
const savedFrame = z.strictObject({
  schema: z.string(),
  id: z.string(),
  grant: digest,
  stamp: digest,
  gap: validGap,
  preview: digest,
  reviewed: z.array(z.string()),
  at: z.string(),
  session: z.string(),
  review: z.string(),
  step: z.strictObject({ seq: z.number().int(), hash: digest }),
  receipt: z.looseObject({ asset: digest, proof: digest }),
  proof: digest,
})
function cachedRecord(lib: Library, id: string, grant: Grant) {
  const record = requireValue(
    savedFrame.safeParse(lib.cache(storageKey(id, grant))).data,
    '尚未推送已复核的独立参照帧',
  )
  const { proof, ...data } = record
  need(
    record.schema === schema &&
      record.id === id &&
      record.grant === grant.proof &&
      proof === hash(data) &&
      record.step?.hash &&
      record.reviewed?.join() === required.join() &&
      Number.isInteger(record.step?.seq) &&
      record.step.seq > 0,
    '独立参照帧的摘要、版本或三视图凭据不匹配',
  )
  return record
}
export async function donorModelFrame(lib: Library, id: string, authorization: unknown) {
  const grant = checkedGrant(authorization)
  loadState(lib, id, grant)
  const record = cachedRecord(lib, id, grant)
  const a = await compile(lib, id, grant, validGap.parse(record.gap), undefined, record.stamp)
  need(
    record.preview === a.preview && hash(record.receipt) === hash(a.receipt),
    '参照模型字节或实体复测结果已变化',
  )
  checkSnapshot(lib, id, a.basis, a, record.step)
  mismatch(record.proof === cachedRecord(lib, id, grant).proof, '参照工位凭据')
  return { ...a, metrics: { ...summarize(a), proof: record.proof, seq: record.step.seq, progress: 1 } }
}
export type ModelFrame = Awaited<ReturnType<typeof donorModelFrame>>
const blocked = (e: unknown) => ({
  ok: false as const,
  issues: [e instanceof Error ? e.message : String(e)],
  metrics: { schema, role: 'donorModel', partial: true, level: 'inferred', progress: 0, limits: donorLimits },
})
export async function donorModelResult(lib: Library, id: string, grant: unknown) {
  try {
    const { metrics } = await donorModelFrame(lib, id, grant)
    return { ok: true as const, issues: [], metrics }
  } catch (e) {
    return blocked(e)
  }
}
export async function verifyDonorModel(lib: Library, doc: Pick<Project, 'id'>, authorization: unknown) {
  try {
    const grant = checkedGrant(authorization)
    need(
      doc?.id === grant?.id && hash(lib.read(doc.id).doc) === hash(doc),
      '本次参照只能对原授权工程版本重放',
    )
    return await donorModelResult(lib, doc.id, grant)
  } catch (e) {
    return blocked(e)
  }
}
export const donorModelInstructions = [
  '只编译授权样板布局参照。禁止重新录入位置、套背壳、替换公共件、补看不清的丝印或向目标工单提交正式模型。',
  '先 donor_model_state 读取 stamp、分件、来源和局限，再用 donor_image 看 layout 原件。按同一个 stamp 与相同 gap 先后调用 donor_model_preview 的 back、front、explode 三个 view。逐一核对背面双孔、背面顺序与实拍、正面板耳和触点、外壳与导光件分离。只有首次预览需要传 gap，默认 16 mm。',
  '三视角一致、量规通过后，以返回的 stamp 和 preview 调 donor_model_push，附 review 写清已核对的可见结构、样板推断和剩余不确定性。若遇冲突请报告具体位号，退回供料或定位，不得自行移动、缩放或删件。不得声称金色内部实证或正式签核。',
].join('\n')
export function donorModelTools(ctx: ModelRequest) {
  const { lib, id, signal, order } = ctx
  const grant = order?.donor?.grant
  context(ctx)
  need(grant, 'No donor grant')
  let stage: Snapshot | null = null,
    active = false
  const seen = new Set<string>()
  const latest = () => {
    const basis = context(ctx)
    mismatch(
      signature(lib, id, grant, donorStockState(lib, id, grant)).stamp === basis.stamp,
      '参照库存或标注',
    )
    return basis
  }
  const exclusive = async <T>(fn: () => Promise<T>) => {
    need(!active, '请逐次查看各视角，待上一幅复验完成后再操作', 409, 'BUSY')
    active = true
    try {
      return await fn()
    } finally {
      active = false
    }
  }
  const views = () => required.filter((k) => !seen.has(k))
  ctx.tool(
    'donor_model_state',
    '检查授权、实测基准、布局来源、选型及预览进度。通过 offset 逐页读取位号。',
    z.strictObject({
      offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(80).default(40),
    }),
    ({ offset = 0, limit = 40 }) => {
      const basis = latest(),
        s = ctx.stock
      need(s, 'Missing authorized donor stock')
      const items = s.parts.slice(offset, offset + limit).map((p) => ({
        id: p.id,
        category: p.category,
        xy: [p.x, p.y],
        side: p.side,
        size: [p.w, p.h, p.d],
        seatZ: p.seatZ,
        angle: p.angle,
        key: p.stockKey,
        proof: p.proof,
        box: p.sourceBox,
        level: p.level,
      }))
      return {
        stamp: basis.stamp,
        source: basis.source,
        frame: s.frame,
        limits: list(s),
        parts: s.parts.length,
        items,
        offset,
        zones: s.zones.length,
        locks: s.locks.length,
        unresolved: s.unresolved?.length || 0,
        preview: stage?.preview,
        remaining: views(),
        gap: stage?.gap ?? 16,
      }
    },
  )
  ctx.tool(
    'donor_model_preview',
    '实测公共件按锁定坐标装配，量规复核后预览背面、正面或分离视图。gap 只影响爆炸显示，不改变实物。',
    z.strictObject({
      stamp: digest,
      view: z.enum(required),
      gap: validGap.optional(),
    }),
    (q) =>
      exclusive(async () => {
        mismatch(q.stamp === latest().stamp, '预览输入')
        const gap = q.gap ?? stage?.gap ?? 16
        if (!stage || stage.gap !== gap) {
          stage = null
          seen.clear()
          stage = await compile(lib, id, grant, gap, signal, q.stamp)
        }
        const image = await donorPicture(stage, q.view)
        mismatch(q.stamp === latest().stamp, '预览依据')
        seen.add(q.view)
        return { ...summarize(stage), stamp: q.stamp, gap, view: display[q.view], remaining: views(), image }
      }),
  )
  ctx.tool(
    'donor_model_push',
    '追加本次已看过的三视图对应的完整授权参照帧。不会写目标工单或签核。',
    z.strictObject({
      stamp: digest,
      preview: digest,
      review: z.string().trim().min(15).max(480),
    }),
    (q) =>
      exclusive(async () => {
        const basis = latest()
        mismatch(q.stamp === basis.stamp, '推送输入')
        need(
          stage && q.preview === stage.preview && !views().length,
          '先在本次工位核对全部三种视角并提供当前预览指纹',
        )
        // Push once, through the dispatcher's own serialized frame method.
        const approved = stage
        const frame = await ctx.frame(
          stage.bytes,
          stage.parts,
          '裸板布局推断 · ' + stage.receipt.placements.length + ' 个实拍位置 · 非目标实证',
        )
        const data = {
          schema,
          id,
          grant: grant.proof,
          stamp: basis.stamp,
          gap: stage.gap,
          preview: stage.preview,
          reviewed: required,
          at: now(),
          session: ctx.session,
          review: q.review,
          step: { seq: frame.seq, hash: frame.hash },
          receipt: stage.receipt,
        }
        const record = { ...data, proof: hash(data) }
        await ctx.serialize(async () => {
          const save = () => {
            mismatch(basis.stamp === latest().stamp, '发布时参照依据')
            checkSnapshot(lib, id, basis, approved, record.step)
            lib.cache(storageKey(id, grant), record)
          }
          return lib.db.isTransaction ? save() : lib.tx(save)
        })
        const result = { ...summarize(stage), proof: record.proof, seq: frame.seq, progress: 1 }
        stage = null
        seen.clear()
        return result
      }),
  )
}
