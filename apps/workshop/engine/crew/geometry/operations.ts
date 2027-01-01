import type { GeometryJob } from './types.ts'
import type { ProjectChange } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import { need } from '../../util.ts'
import { checkpoint, checkStamp, save, result, summarize, recordFault } from './state.ts'
import { sourceOf, projection, photo, scan, annotate, evidence, sites, disposition } from './evidence.ts'
import { candidates, lock, checkLocks } from './stock.ts'
export async function dispatch(ctx: JobContext, ...[name, q]: GeometryJob) {
  const { lib, id, role } = ctx,
    v = checkpoint(lib, id)
  const { doc, draft } = v
  if (name === 'geometry_state') return summarize(v, role, q)
  if (name === 'geometry_photo') return photo(lib, doc, q)
  if (name === 'geometry_scan') return scan(lib, doc, q, ctx.signal)
  if (name === 'geometry_project') {
    const s = sourceOf(doc, q.source)
    return { source: s.id, side: doc.align[s.id]!.side, boxes: q.boxes.map((box) => projection(doc, s, box)) }
  }
  if (name === 'geometry_sites') return sites(lib, doc, q)
  if (name === 'geometry_surface') {
    const { probeSurface } = await import('./surface.ts')
    return probeSurface(v, q, ctx.signal)
  }
  if (name === 'geometry_candidates') return candidates(lib, doc, q)
  need(!doc.approval, '已签核版本不可由自动工序修改')
  need(!doc.factory?.freeze, '已有独立装配锁，请返回原生产工序')
  need(!v.before.length, v.before[0] || 'Measurement check failed')
  checkStamp(ctx, q.expected)
  const mutate = async (op: string, p: ProjectChange) => {
    checkStamp(ctx, q.expected)
    await ctx.change(op, { ...p, rev: v.rev })
    save(ctx, draft)
    const latest = checkpoint(lib, id)
    const { ok, issues, metrics } = result(latest, role)
    return {
      stamp: latest.stamp,
      ok,
      issues: issues.slice(0, 20),
      metrics: { ...metrics, missing: metrics.missing.slice(0, 150) },
    }
  }
  if (name === 'geometry_reconcile') return mutate('reconcile', disposition(lib, doc, q))
  if (name === 'geometry_annotate') return mutate('bom', annotate(lib, doc, draft, q))
  need(!v.bom.length, v.bom[0] || 'Measurement check failed')
  evidence(doc, v.recipe.zones)
  if (name === 'geometry_lock') return mutate('stockBatch', lock(lib, doc, draft, q))
  need(
    !v.rolesMissing.stock.length,
    '请先补齐公共件及非标准件锁定 ' + v.rolesMissing.stock.slice(0, 8).join('、'),
  )
  checkLocks(lib, doc, v.recipe.choices)
  const { modelAction } = await import('./model.ts')
  try {
    const output = await modelAction(ctx, v, ...([name, q] as import('./types.ts').ModelJob))
    if (name === 'geometry_push' && 'full' in output && output.full) recordFault(v, null)
    return output
  } catch (e) {
    if (
      name === 'geometry_push' &&
      !ctx.signal?.aborted &&
      (e != null && typeof e === 'object' && 'code' in e ? e.code : undefined) !== 'STALE'
    )
      recordFault(v, e)
    throw e
  }
}
