import type { JobContext, CrewOptions } from '../types.ts'
import { finish } from './finish.ts'
import { need } from '../../util.ts'
import { isolated } from '../host.ts'
import { donorState, donorResult, donorTools, donorInstructions } from './index.ts'

export async function runDonor(ctx: JobContext, options: CrewOptions = {}) {
  const { order, id, lib, role } = ctx
  const grant = order.donor?.grant
  need(
    order.prefab &&
      order.tasks.prepModel?.state === 'done' &&
      grant?.job === order.key &&
      grant.id === id &&
      lib.head(id)?.rev === grant.rev,
    '外观依据或参照授权已过期',
    409,
    'STALE_SCOPE',
  )
  if (['finishSurvey', 'finishModel', 'finishInspect'].includes(role)) {
    return finish(ctx, options)
  }
  const first = role === 'donorSource'
  if (!first && role !== 'donorRegister') {
    const report = await donorResult(lib, id, grant)
    need(report.ok, '请先完成授权样板配准复核', 409, 'STALE_SCOPE')
    const { runAssembly } = await import('./assembly.ts')
    return runAssembly(ctx, report, options)
  }
  const tools: JobContext = first
    ? {
        ...ctx,
        tool: (name, desc, schema, handler) => {
          if (['donor_sources', 'donor_capture', 'donor_image'].includes(name))
            ctx.tool(name, desc, schema, handler)
        },
      }
    : ctx
  donorTools(tools)
  const check = () => donorState(lib, id, grant)
  const before = check()
  const instruction = first
    ? '你是授权样板取证员。使用 donor_sources 查授权范围，逐张 donor_capture 两套银色原件并用 donor_image 查看。对照两张原图的标识、左右方向、可见性，写清哪一张可用于哪个部位、遮挡和不可采信事项。只做图像取证，不做配准和零件定位。绝不把两种速度或银色样板当作金色实物。'
    : donorInstructions
  const result = await isolated(
    ctx,
    instruction,
    JSON.stringify({ sku: grant.sku, work: role, progress: before, feedback: ctx.feedback }),
    { maxCalls: first ? 18 : 54, timeout: 950000, ...options },
  )
  ctx.valid()
  if (!first) return { ...(await donorResult(lib, id, grant)), message: result.message }
  const state = check(),
    ok = result.calls >= 1 && state.available.length === 2 && state.available.every((x) => x.viewed)
  return { ok, metrics: state, message: result.message, issues: ok ? [] : ['样板原图尚未分别采集和阅读'] }
}
