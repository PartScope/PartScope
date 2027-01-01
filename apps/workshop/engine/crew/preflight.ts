import type { CrewFix, JobContext } from './types.ts'
import { surveyIndex, type SurveyData } from './view-types.ts'
import type { LiveState, Project } from '../project-types.ts'
interface Finding {
  from: string
  owner: string
  work: string
  issue: string
  part?: string | null
  view?: string
  stage?: string
  ticket?: string
  source?: string
  kind?: string
  index?: number
  detail?: CrewFix['detail']
  asset?: string
}
type Probe = Pick<Finding, 'owner' | 'issue' | 'part' | 'from' | 'detail'> & { kind: string }
type Mechanical = Partial<ReturnType<typeof import('./cert/preflight.ts').observations>['summary']> & {
  unavailable?: string
}
interface ReplayResult {
  ok: boolean
  issues: string[]
  metrics?: { rework?: CrewFix[]; hash?: string; readOnly?: boolean; code?: unknown }
  probes?: { items: Probe[]; summary: Mechanical }
}
export interface PreflightRecord {
  job?: string
  asset: string
  frame?: number
  at: string
  byKind?: Record<string, number>
  mechanical?: Mechanical
  items: Probe[]
}
export interface PriorReceipt {
  job: string
  id: string
  items: CrewFix[]
  probes?: PreflightRecord
}
interface PreflightOptions {
  site: string
  panel: boolean
  monitor: () => Promise<unknown>
  checklist: ReturnType<typeof checklistFor>
  inspect?: (ctx: JobContext, site: string) => Promise<ReplayResult>
}
// One modelling turn can inspect the complete hand-off and replay the
// actual receiver. The exposed tools have no edit, commit or approval path.
import { z } from 'zod'
import { hash, need, now } from '../util.ts'
import { toolbox } from './host.ts'
import { currentDefects } from './review/state.ts'
import { phases } from './plan.ts'
import { preflightPanel } from './panel/transfer.ts'
import { previewCard } from './cert/preflight.ts'

const prompt =
  '你负责本次整机交件。先读 cell-input.json 的 checklist 和 rework，或调用 workshop_checklist 查看全部工位的同轮退回单及上次机检，按原片逐项对照。根据 byKind、byRole 核对同组细项，翻到 next 为空。probe 是可先排查的实物几何线索，不是检入结论。资料缺口单列，不能把照片上不同对象的中心强行移到一起。在最终静态包与完整预览帧写出后，调用 workshop_preflight。它在宿主上对当前包执行只读检入预演，返回机器可检的项目，不能代替独立实物复查。若有本工位可修的问题，在本会话修正并重新导出后再测。若没有新增依据且剩余问题需补图或跨工位改动，准确交接，不重复盲试。'
export function checklistFor(ctx: JobContext, doc: Project) {
  const { lib, id, role, order: o } = ctx
  const t = o.tasks[role],
    items: Finding[] = [],
    seen = new Set<string>()
  need(t, 'Unknown workflow step')
  const previous =
    t.priorReceipt && lib.present(t.priorReceipt) ? (lib.data(t.priorReceipt) as PriorReceipt) : null
  const receiver = t.metrics?.rework || (previous?.id === id && previous.job === o.key ? previous.items : [])
  const record = surveyIndex(lib, id)
  const missing =
    record?.digest && lib.present(record.digest)
      ? (lib.data(record.digest) as Pick<SurveyData, 'missing'>)?.missing || []
      : []
  const add = (
    from: string,
    owner: string,
    issue: string,
    part?: string | null,
    extra: Omit<Finding, 'owner' | 'issue' | 'work' | 'from' | 'part'> = {},
  ) => {
    if (!issue || typeof issue !== 'string') return
    const old = issue.match(/^待交接的实物缺口 (\d+) · (.+)$/s)
    const original = old && missing[Number(old[1])]
    if (old && original && old[2] && original.startsWith(old[2])) {
      issue = original
      extra = { ...extra, kind: 'observation', index: Number(old[1]) }
    }
    if (!part && items.some((v) => v.owner === owner && v.issue === issue)) return
    const unique = hash([owner, issue, part || null])
    if (seen.has(unique)) return
    seen.add(unique)
    items.push({ from, owner, work: phases[owner]?.label || owner, issue, part, ...extra })
  }
  for (const q of currentDefects(lib, doc)) {
    add('review', q.role, q.issue, q.part, { view: q.view, stage: q.stage, ticket: q.id, source: q.source })
  }
  for (const q of receiver) add('receiver', q.role, q.issue, q.part, { kind: q.kind, detail: q.detail })
  const probes =
    t.metrics?.preflight ?? (previous?.id === id && previous.job === o.key ? previous.probes : null)
  for (const q of probes?.items || [])
    add('probe', q.owner, q.issue, q.part, { kind: q.kind, asset: probes?.asset })
  for (const q of t.issues || [])
    if (
      !receiver.some((i) => i.issue === q || i.issue?.startsWith(q)) &&
      !items.some((i) => i.issue === q || i.issue.startsWith(q))
    )
      add('receiver', role, q)
  // Returning a pack may involve several owners in the same batch. Keep
  // all their observations available to the integrator, even when the
  // owner of an upstream step has already made the requested correction.
  const batch = t.returnBatch
  if (batch)
    for (const q of o.feedback)
      if (q.at === batch.at && q.by === batch.by)
        add('return', q.role, q.note, q.part, {
          source: q.source,
          ticket: q.ticket,
          view: q.view,
          kind: q.kind,
        })
  for (const [i, v] of missing.entries())
    add('observation', 'annotate', v, null, { index: i, kind: 'observation' })
  const byRole: Record<string, number> = {}
  for (const q of items) byRole[q.owner] = (byRole[q.owner] || 0) + 1
  const head = lib.head(id)
  need(head, 'Missing project revision')
  return { id, role, rev: head.rev, byRole, total: items.length, items }
}
const page = z.strictObject({ offset: z.number().int().min(0).max(25000).optional() })
function windowOf<T extends { items: unknown[] }>(data: T, offset = 0) {
  const end = Math.min(data.items.length, offset + 20)
  return { ...data, offset, items: data.items.slice(offset, end), next: end < data.items.length ? end : null }
}
type Frame = Pick<LiveState, 'job' | 'seq'> & { model: { hash?: string } }
const summarize = (result: ReplayResult, frame?: Frame) => {
  const issues: CrewFix[] = result.metrics?.rework?.length
    ? result.metrics.rework
    : result.issues.map((issue) => ({ role: 'model', issue }))
  const items: Probe[] = issues.map(({ role, part, issue, kind = 'receipt', detail }) => ({
    owner: role,
    part,
    issue,
    kind,
    detail,
    from: 'receiver',
  }))
  items.push(...(result.probes?.items || []))
  // Show actionable geometry before a long run of individual evidence gaps.
  items.sort((a, b) => Number(b.owner === 'model') - Number(a.owner === 'model'))
  const byRole: Record<string, number> = {},
    byKind: Record<string, number> = {}
  for (const q of items) {
    byRole[q.owner] = (byRole[q.owner] || 0) + 1
    byKind[q.kind] = (byKind[q.kind] || 0) + 1
  }
  return {
    at: now(),
    readOnly: true,
    ok: result.ok,
    job: frame?.job,
    frame: frame?.seq,
    asset: frame?.model?.hash,
    total: items.length,
    byRole,
    byKind,
    receiverIssues: issues.length,
    mechanical: result.probes?.summary,
    items,
    scope: result.ok
      ? '已通过检入预演，仍需正式检入与独立验收'
      : '检入未通过。receiver 是正式预演，probe 仅为本帧独立几何排查，未执行的检查仍待复核',
  }
}
export function preflightTools(
  ctx: JobContext,
  { site, panel, monitor, checklist, inspect }: PreflightOptions,
) {
  const { lib, id, session, signal, event, valid } = ctx
  const { tool, catalog } = toolbox(ctx)
  const assertSession = () => {
    signal?.throwIfAborted()
    valid()
    need(
      ctx.role === 'model' &&
        ctx.order?.id === id &&
        ctx.order.tasks.model?.session === session &&
        ctx.order.tasks.model.state === 'running',
      '模型工位已交接，请在当前会话复测',
      409,
    )
    need(lib.head(id)?.rev === checklist.rev, '工程已更新，需重新载入依据', 409)
  }
  const snapshot = () => {
    const v = lib.cache(`render/live/2/${id}`)
    return v && { job: v.job, seq: v.seq, model: { hash: v.model?.hash } }
  }
  let last: ReturnType<typeof summarize> | undefined
  tool(
    'workshop_checklist',
    '查看本轮全部退回、交接和上次机检，按 next 翻页。此清单不改变检验记录。',
    page,
    ({ offset }) => {
      assertSession()
      return windowOf(checklist, offset)
    },
  )
  tool(
    'workshop_preflight',
    '对自己刚导出的装配执行与主库一致的只读检入预演。无需传入路径。首次 offset=0，按 next 读取剩余意见；修正重新导出后再次 offset=0。',
    page,
    async ({ offset = 0 }) => {
      assertSession()
      if (offset) {
        const active = snapshot()
        need(
          last &&
            active?.seq === last.frame &&
            active?.model?.hash === last.asset &&
            active?.job === last.job,
          '请先检查当前装配',
        )
        return windowOf(last, offset)
      }
      await monitor()
      assertSession()
      const frame = snapshot()
      const replay = inspect || (panel ? preflightPanel : previewCard)
      const result = await replay(ctx, site)
      assertSession()
      const current = snapshot()
      need(
        frame?.job === current?.job &&
          frame?.seq === current?.seq &&
          frame?.model?.hash === current?.model?.hash,
        '预览已变化，请重测最新帧',
      )
      last = summarize(result, frame)
      event({
        type: 'note',
        text:
          '交件预检 · ' +
          (last.frame ? '第 ' + last.frame + ' 帧 · ' : '') +
          (result.ok ? '通过静态检入预演，待正式复核' : '发现 ' + last.total + ' 项，已返回当前建模会话'),
      })
      return windowOf(last)
    },
  )
  const observations = (): PreflightRecord | undefined => {
    if (!last) return
    const frame = snapshot()
    if (
      !last.asset ||
      frame?.model?.hash !== last.asset ||
      frame?.seq !== last.frame ||
      frame?.job !== last.job
    )
      return
    return {
      asset: last.asset,
      frame: last.frame,
      at: last.at,
      byKind: last.byKind,
      mechanical: last.mechanical,
      items: last.items.filter((v) => v.from === 'probe'),
    }
  }
  return { catalog, prompt, observations }
}
