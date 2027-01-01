import type { JobContext, ReadOnlyJob, CrewOptions } from '../types.ts'
import { isolated } from '../host.ts'
import { need } from '../../util.ts'
import { toolsFor } from '../../stock/tools.ts'
import { referenceTools, referenceInstructions } from '../evidence/reference.ts'
import { scopeFor, reviewScope } from './gate.ts'
import { pushPrefab } from './stream.ts'

export async function runPrefab(stage: JobContext, options: CrewOptions = {}) {
  const { id, lib, order, valid, signal } = stage
  if (stage.role === 'prepVerify') return reviewScope(stage, options)
  const role = ({ prepAnnotate: 'annotate', prepStock: 'stock', prepModel: 'model' } as const)[stage.role]
  need(role && order.prefab, 'Missing prefab role or scope')
  const prefab = scopeFor(lib, id, order.prefab.proof)
  const kind = 'kind' in prefab ? prefab.kind : undefined
  const { prefabTools, prefabInstructions, prefabResult } = await (kind === 'visible'
    ? import('./visible.ts')
    : import('./geometry.ts'))
  const { doc, rev } = stage.read()
  // The partial worker has no edit/commit/approval capability. Its only sink
  // is a separate, disposable, evidence-bound geometry stream.
  const ctx: ReadOnlyJob & { workcell: null; change?: never; attach?: never } = {
    ...stage,
    role,
    prefab,
    workcell: null,
    change: undefined,
    attach: undefined,
  }
  ctx.valid = () => {
    valid()
    need(lib.head(id)?.rev === rev, '资料在预制过程中发生变化，保留原帧等待复核', 409, 'STALE_SCOPE')
  }
  ctx.read = () => {
    ctx.valid()
    return lib.read(id)
  }
  ctx.frame = async (bytes, parts, label = '') =>
    stage.serialize(async () => {
      ctx.valid()
      need(role === 'model', '仅分件预制工位可推送')
      return pushPrefab(ctx, bytes, parts, label)
    })
  referenceTools(ctx)
  prefabTools(ctx)
  let stock: ReturnType<typeof toolsFor> | undefined
  if (role === 'stock') {
    const tools = (stock = toolsFor(lib, {
      session: stage.session,
      project: id,
      signal,
      allowRemote: true,
      allowWrite: true,
      allowAdd: true,
      allowCheckin: false,
    }))
    for (const d of stock.declarations) {
      if (/assembly|checkin|release|publish/.test(d.name)) continue
      ctx.add(d, (p) => tools.reply(p))
    }
  }
  const authoritative = doc.facts
    .filter((f) => f.status === 'accepted')
    .map(({ field, value, level, source, id }) => ({ field, value, level, source, id }))
  const report = () => prefabResult(lib, id, role, prefab.proof)
  type Table = typeof import('../../production/dram/udimm-table.ts')
  type Dimensions = Pick<ReturnType<Table['toolingUDIMMTable']>, 'pitch' | 'key' | 'width' | 'thickness'>
  let shared:
    | (Dimensions & {
        drawings: string[]
        proof: string
        udimmReferences: Table['udimmReferences']
        note: string
      })
    | { unavailable: string; proof?: never }
    | undefined
  if (kind === 'module') {
    const { toolingUDIMMTable, udimmReferences } = await import('../../production/dram/udimm-table.ts')
    try {
      const t = toolingUDIMMTable(lib, doc)
      shared = {
        drawings: t.sources.map((s) => s.source),
        pitch: t.pitch,
        key: t.key,
        width: t.width,
        thickness: t.thickness,
        proof: t.digest,
        udimmReferences,
        note: '两张复核图纸仅作为公共件机械基准。prefab_edge 中 drawings 使用此处两个来源编号，方向须按本单实物配准的键槽判断，不能用示意图贴图代替标准触点。',
      }
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      shared = { unavailable: e.message }
    }
  }
  const hasGauge =
    !!shared?.proof ||
    (doc.category === 'ram' &&
      authoritative.filter((q) => q.field.startsWith('板边机械基准')).length >= 10 &&
      authoritative.some((q) => q.field === '接口' && /DDR5.*288/i.test(q.value)))
  const data = {
    product: doc.identity,
    shared,
    scope: prefab,
    spec: authoritative,
    feedback: stage.feedback,
    state: report(),
    attempt: order.tasks[stage.role]?.tries,
  }
  const rule =
    kind === 'visible'
      ? '仅可制作复核范围内的真实可见表面和由标准图纸及实物共同确认的标准接口，按工单预制。外观图不能证明内构，未见面不生成，背面裸板图不证明背盖，不得更改整机交付判定。'
      : (hasGauge
          ? '本单可用两份多点复核的 DDR5 288 针图纸和键位可见原片。外观定位必须一起完成 prefab_edge，并读回左右分组；分件选型须检索实际库版本、预览和绑定匹配的标准触点。若无法通过，保留现场并报告具体原因。'
          : '') +
        '你只负责实证范围内的分件。整机缺证项继续保留。禁止补全被遮部位、贴片、背壳、灯珠和内部板图。保留玻璃状导光条的真实分面形状，切勿用光源臆造真实灯位。以锚点、卡边、镀层、局部曲面和真实工艺为先。按现有原件核对受光形状和细节。接口两面必须用经核准的同版公件、核对观察面和左右触点数。轮廓、反光、朝向不确定请记录限制。仅可填写已实际核对内容。'
  const large = kind === 'visible' && doc.category === 'board'
  const maxCalls = large ? { annotate: 142, stock: 192, model: 228 }[role] : role === 'model' ? 145 : 84
  const batch =
    '本轮工具上限 ' +
    maxCalls +
    '。先读 geometry_state，只补尚缺项。按相同封装合并检索和预览，每一组立即保存验证，通过的项不重查。标准件不得拿相似尺寸冒用。若同类选型连续失败，给出准确器件和量规缺口。'
  let out: { model: string; message: string; calls: number }
  try {
    out = await isolated(
      ctx,
      [referenceInstructions, rule, prefabInstructions[role], batch].join('\n'),
      JSON.stringify(data),
      { effort: 'high', timeout: role === 'model' ? 1800000 : 1000000, maxCalls, ...options },
    )
  } catch (caughtReason) {
    const err = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    if (ctx.signal?.aborted) throw err
    const saved = await report()
    if (
      !large ||
      !('done' in saved.metrics && saved.metrics.done) ||
      saved.ok ||
      !/工具请求过多|调用次数|超时/.test(err.message)
    )
      throw err
    return {
      ...saved,
      message: String(err.message).slice(0, 320),
      issues: saved.ok ? [] : [...saved.issues, String(err.message).slice(0, 174)],
    }
  } finally {
    await stock?.drain()
  }
  ctx.valid()
  const r = await report()
  need(r && typeof r.ok === 'boolean' && Array.isArray(r.issues), '预制工位缺少结果')
  if (hasGauge && role === 'annotate' && r.ok) {
    const pending = prefabResult(lib, id, 'stock', prefab.proof)
    if (
      !(
        'missing' in pending.metrics &&
        Array.isArray(pending.metrics.missing) &&
        pending.metrics.missing.includes('EDGE')
      ) &&
      !('locked' in pending.metrics && pending.metrics.locked)
    )
      return {
        ...r,
        ok: false,
        issues: ['已有两份 DDR5 机械表与核准正面，请基于当前资料完成板边定位并检查方向。'],
      }
  }
  if (!out.calls) return { ...r, ok: false, issues: ['本轮未实际调用预制工具', ...r.issues] }
  return { ...r, message: out.message }
}
