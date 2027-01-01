import { handoffIndex } from './handoffs.ts'
import type { JobContext, CrewOptions, JobAssignment, CrewIssue, CrewResult } from './types.ts'
import type { ProjectChange, Project, Source, Revision } from '../project-types.ts'
import { z } from 'zod'
import { need, uid, now } from '../util.ts'
import { newProject, edit } from '../project.ts'
import { inspectModel } from '../glb.ts'
import { renderSheet } from '../stock/preview.ts'
import { toolbox, isolated } from './host.ts'
import { identity, cleanIdentity } from './identify.ts'
import { referenceTools, referenceInstructions } from './evidence/reference.ts'
import { collectTools } from './evidence/acquire.ts'
import { factTools, boardTools } from './evidence/review.ts'
import { registerTools } from './evidence/register.ts'
import { remarkTools } from './remarks.ts'
import { changeScopes, phases } from './plan.ts'
import { snapshot, shapeTools } from './four/tools.ts'
import { preview, saveModel, checkModel, gaps } from './four/render.ts'
import { inspectionTools, brief, guidance } from './four/inspect.ts'
import { projectStandard, synopsis } from './four/standard.ts'
import { compactPlan, methodGuidance, currentPlan } from './four/workbook.ts'

const purpose = {
  collect:
    '确认准确型号、容量、版本。新工单先 crew_identify，再在同一次执行中归档公开原件。用 evidence_capture 或图集工具获取官方资料、正背面大图、拆解和可用点位图，读原文以 evidence_dimensions 记录宽高厚 mm 和出处，evidence_sheet 核对关键参数。缺一面或未找到点位时如实列为缺口，已有可用原图和尺寸就交给下一步。不要花整轮寻找一个字段。',
  layout:
    '保留可用的标注。优先在可用的正面或背面 ref_image 上量测，再以 evidence_register 提交一面有效配准。已有配准直接复用。用 geometry_project、geometry_annotate 把实拍框增量写入，先完整外轮廓、板边、连接器和安装孔，再做主要芯片、被动件和标记。实测以外的厚度请标 inferred。背面、点位缺失时不编造焊件。不要等所有部位齐全再保存，按批次实际写入。',
  build:
    '在当前装配上持续改进。geometry_state 查看已标注零件与绑定。先用 geometry_sets 按类型批量查看剩余，优先几何上影响大、可核实的可见实体。再查询 geometry_candidates 或 model_search，用 model_preview 核实公共件和方向，geometry_lock 写入已核对的件。非标件在 geometry_define 定义局部立体截面、壁厚、开口、倒角、金属塑料分件、可靠的文字层。局部坐标原点为所属标注中心，单位毫米，also 批量用于同型件。优先连接器、PCB、外壳和主体缺件。每批 geometry_push 预览并对照实拍，再补细节。保留正在使用的准确版本和禁区。有安装孔时用 geometry_bores 核对预览的孔内表面。不得虚构内部、丝印、MUX 或布线。退出时系统保存最后一版，请说明覆盖和限制。',
  deliver:
    '独立复核本轮 GLB。调用 crew_preview 读取本次三维渲染，ref_image 打开对应实物，核对尺寸、正反朝向、孔、键位、缺件、连接器、壳体细节及材质。安装孔可用 geometry_bores 定位，请区分螺钉与意外遮挡。前 8 次工具调用之内先调用 review_record 记录已核对的部分，之后用同一工具补全或更正。最后一条记录应完整指明对照图、局部问题、交付限制与建议。summary 写明已经对照的内容，findings 只列待核实项。仅当已看的照片能直接证明具体分件错位、朝向错误、遮挡、漏件等可立即修正的问题时，在 fixes 列出部件编号、原图编号和修改意见。缺证、推定、细微公差不返工。所有修正合并为一次，复查后保留剩余问题。不自行签核或发布，未见区域不算已核。',
}
const caps = { collect: 124, layout: 180, build: 160, deliver: 96 }
const waiting = (doc: Project) =>
  [doc.identity.width, doc.identity.height, doc.identity.depth].some((n) => !(n > 0))
const photo = (s: Source) => s.format === 'image' && !s.quarantine
const warning = (code: string, message: string) => ({ code, message: String(message).slice(0, 560) })
const compact = (s: string) =>
  String(s || '')
    .trim()
    .slice(0, 1450)
const missed = (...issues: string[]) => ({ ok: false, issues, metrics: {} })
function writer(ctx: JobAssignment) {
  const { lib, role, order, valid, serialize } = ctx
  const read = () => {
    valid()
    need(ctx.id, '先登记产品型号')
    return lib.read(ctx.id)
  }
  const change = (op: string, p: ProjectChange = {}, bytes?: Buffer) =>
    serialize(async () => {
      valid()
      need(changeScopes[role]?.includes(op), '本工序不支持修改 ' + op)
      const { rev, doc } = read()
      need(!doc.approval && !doc.sandbox, '已签核工程无法由自动工单改写', 409, 'REVIEWED')
      if (p.rev != null) need(p.rev === rev, '材料在处理过程中已变化', 409, 'STALE')
      const author =
        op === 'fact'
          ? { model: order.model, ver: '工坊规格核对', session: ctx.session, at: now() }
          : undefined
      let out: Revision | (Revision & { message: string; target: string })
      if (op === 'bom') {
        // geometry_annotate already parsed and validated this batch against the open document.
        need(p.bom, '缺少零件清单')
        doc.bom = p.bom
        if (p.zoneNote !== undefined) doc.zoneNote = p.zoneNote
        if (p.exceptions !== undefined) doc.exceptions = p.exceptions
        out = lib.commit(doc, rev, '更新零件标注与禁区')
      } else out = await edit(lib, ctx.id, op, { ...p, rev }, bytes, author)
      ctx.event({ type: 'revision', rev: out.rev, label: out.note })
      return out
    })
  return { read, change }
}
function intake(ctx: JobContext, options: CrewOptions) {
  if (!ctx.id)
    ctx.tool('crew_identify', '确认公开产品型号及厂商产品链接，新建一次工单后继续采集。', identity, (v) => {
      ctx.valid()
      need(!ctx.id, '本单已经建档')
      const info = cleanIdentity(v, ctx.order.query)
      const slug = info.identity.name
        .normalize('NFKC')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 34)
      const id = uid(slug || 'product')
      const out = newProject(ctx.lib, { id, category: info.category, identity: info.identity })
      ctx.attach(id, out.doc.identity.name, info.url, out.rev)
      ctx.id = id
      return { ...snapshot(ctx), production: compactPlan(ctx) }
    })
  collectTools(ctx, options.evidenceRequest)
  factTools(ctx)
  boardTools(ctx)
}
async function reviewTools(ctx: JobContext) {
  const { lib, tool } = ctx
  const { doc } = ctx.read()
  need(doc.model?.hash, '还没有可复核模型')
  const bytes = lib.get(doc.model.hash)
  const meta = await inspectModel(bytes)
  checkModel(doc, meta)
  ctx.metrics = {
    ...doc.model.assembly,
    triangles: meta.triangles,
    size: meta.size,
    parts: doc.model.components?.length || meta.meshNodes.length,
  }
  tool(
    'crew_preview',
    '读取交付模型在工坊中渲染的多角度实拍对照底图和物理尺寸。',
    z.strictObject({}),
    async () => {
      const image = await renderSheet(bytes, 'sheet', { assembly: true })
      ctx.sawModel = true
      return { image, ...ctx.metrics }
    },
  )
  tool(
    'review_record',
    '记录已对照的实物来源 ID、仍未核实的部位与缺件。',
    z.strictObject({
      sources: z.array(z.string().max(100)).max(32),
      findings: z.array(z.string().min(1).max(420)).max(40),
      summary: z.string().min(1).max(900),
      checked: z
        .array(
          z.strictObject({
            key: z.string().max(80),
            view: z.string().max(30),
            source: z.string().max(100),
            observation: z.string().trim().min(4).max(400),
          }),
        )
        .max(60)
        .optional(),
      fixes: z
        .array(
          z.strictObject({
            role: z.enum(['layout', 'build']),
            part: z.string().min(1).max(125),
            source: z.string().max(100),
            issue: z.string().trim().min(1).max(420),
          }),
        )
        .max(8)
        .optional(),
    }),
    (q) => {
      const sources = [
        ...new Set(
          q.sources.filter((id) => ctx.sawPhotos.has(id) && doc.sources.some((s) => s.id === id && photo(s))),
        ),
      ]
      const compared = !!ctx.sawModel && sources.length > 0
      const targets = new Set([...doc.bom.parts, ...(doc.bom.zones || [])].map((p) => p.id))
      // A missing view or an unknown target is an observation, never a blocker.
      const fixes = (q.fixes || []).filter(
        (f) => compared && sources.includes(f.source) && targets.has(f.part),
      )
      const findings = [
        ...new Set([...q.findings, ...(q.fixes || []).filter((f) => !fixes.includes(f)).map((f) => f.issue)]),
      ]
      const views = [...ctx.examined]
      const checked = (q.checked || []).filter(
        (row) => sources.includes(row.source) && ctx.examined.has(row.view),
      )
      ctx.record = {
        ...q,
        findings,
        sources,
        fixes,
        compared,
        views,
        checked,
        studio: ctx.studioViews?.slice(-24),
      }
      return ctx.record
    },
  )
}
function evaluate(ctx: JobContext, message: string, problem?: CrewIssue) {
  const { doc } = ctx.read()
  if (ctx.role === 'deliver') {
    const m = ctx.metrics ?? {},
      report = ctx.record
    if (report) {
      report.studio = ctx.studioViews?.slice(-24)
      report.views = [...ctx.examined]
    }
    const evidence = new Set(['back', 'bare', 'registration', 'size', 'routing', 'facts'])
    const standard = projectStandard(ctx.lib, doc, report)
    need(standard, 'Missing project audit')
    const warnings: CrewIssue[] = [
      ...(m.warnings || []).filter(
        (w) => !evidence.has(w.code || '') && !['craft', 'structure', 'perspective'].includes(w.code || ''),
      ),
      ...gaps(doc),
      ...(report?.findings || []).map((s) => warning('review', s)),
    ]
    for (const r of standard.rows.filter((r) => ['missing', 'mismatch', 'draft'].includes(r.state)))
      warnings.push({
        ...warning('structure', r.label + ' · ' + r.reason),
        role: r.role,
        part: r.checks.find((a) => a.issue)?.id || r.annotated[0] || '',
      })
    if (standard.missingViews)
      warnings.push(
        warning(
          'perspective',
          '未看视角 · ' +
            standard.views
              .filter((v) => !v.seen)
              .map((v) => v.label)
              .join('、'),
        ),
      )
    const rework = report?.fixes || []
    const plan = currentPlan(ctx)
    for (const card of plan.filter((c) => c.stage)) {
      const reasons = card.issues.map((i) => i.message).slice(0, 2)
      warnings.push({
        ...warning('craft', card.label + ' · ' + (reasons.join('，') || '工序记录尚未齐备')),
        role: card.stage,
        task: card.key,
        part: card.owners[0] || '',
      })
    }
    for (const f of rework) warnings.push({ ...warning('review', f.issue), part: f.part, source: f.source })
    if (problem) warnings.push(problem)
    if (!report?.compared) warnings.push(warning('visual', '已校验三维文件，尚缺实物与渲染图的配对复核'))
    const level =
      m.estimated || !Object.keys(doc.align).length || (!m.defined && !m.library && m.level === 'L1')
        ? 'L1'
        : report?.compared && !warnings.length && standard.release === 'manual'
          ? 'L3'
          : 'L2'
    return {
      ok: true,
      metrics: {
        ...m,
        standard: synopsis(standard),
        level,
        warnings,
        report,
        rework,
        compared: !!report?.compared,
      },
      message: compact(report?.summary || message) || '已保留有效的 GLB 和待核实项，等待人工复核',
    }
  }
  const state = snapshot(ctx)
  const issues: string[] = []
  if (waiting(doc)) issues.push('请补齐产品宽、高、厚与尺寸出处')
  if (!state.originals) issues.push('请至少归档一张当前产品的实物参考图')
  if (issues.length) return missed(...issues, problem?.message || '已有内容已保存')
  return {
    ok: true,
    message: message || '已保存本轮可用资料，待核内容随单保留',
    metrics: {
      ...state,
      ...(ctx.nextSteps?.size ? { handoffs: [...ctx.nextSteps.values()] } : {}),
      warnings: [...(state.missing || []), ...(problem ? [problem] : [])],
    },
  }
}
export async function execute(input: JobAssignment, options: CrewOptions = {}): Promise<CrewResult> {
  const ctx: JobContext = Object.assign(
    input,
    writer(input),
    { startImages: new Set<string>(), examined: new Set<string>(), sawPhotos: new Set<string>() },
    toolbox(input),
  )
  const { role, order } = ctx
  need(
    role === 'collect' || role === 'layout' || role === 'build' || role === 'deliver',
    'Unknown production stage',
  )
  ctx.feedback ??= []
  const size = ctx.id ? ctx.lib.read(ctx.id).doc.bom.parts.length : 0
  ctx.callLimit =
    options.maxCalls || caps[role] + (role === 'build' ? Math.min(125, Math.floor(size / 3)) : 0)
  ctx.startImages = new Set(
    ctx.id
      ? ctx
          .read()
          .doc.sources.filter(photo)
          .map((s) => s.id)
      : [],
  )
  remarkTools(ctx)
  ctx.reviewGaps = gaps
  referenceTools(ctx)
  inspectionTools(ctx)
  ctx.tool('crew_status', '查看当前型号、资料、配准、标注与装配进度。', z.strictObject({}), () =>
    snapshot(ctx),
  )
  if (role === 'collect') intake(ctx, options)
  else {
    if (role === 'layout') registerTools(ctx)
    shapeTools(ctx)
    if (role === 'deliver') await reviewTools(ctx)
  }
  const reports = handoffIndex(ctx)
  const current = snapshot(ctx)
  if (role === 'build' || (role === 'layout' && current.parts)) {
    try {
      await preview(ctx, role === 'build' ? '公共件和已有外形 · 初装' : '复用当前标注 · 在制预览')
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      ctx.valid()
      ctx.event({ type: 'note', text: '当前装配需修正 · ' + e.message })
    }
  }
  const inChat = new Set((ctx.inboxStart || []).map((q) => q.id))
  const feedback = (ctx.feedback || []).filter(
    (q) => (!q.id || !inChat.has(q.id)) && !q.chatId && (!ctx.conversation || q.by !== 'user' || q.sentAt),
  )
  const prior = order.tasks[role]?.feedback
  const handover = Object.values(order.tasks)
    .filter((t) => t.state === 'done')
    .map((t) => ({ step: t.role, note: t.message, unresolved: t.metrics?.warnings?.slice(0, 12) }))
  const prompt = JSON.stringify({
    product: order.query,
    step: phases[role]!.label,
    current,
    production: compactPlan(ctx),
    inspection: brief(ctx),
    feedback,
    previous: handover,
    reports,
    prior:
      order.feedback?.some((f) => f.note === prior) || ctx.inboxStart?.some((f) => f.note === prior)
        ? undefined
        : prior,
    preview: ctx.lastFrame
      ? {
          level: ctx.lastFrame.level,
          library: ctx.lastFrame.library,
          estimated: ctx.lastFrame.estimated,
          defined: ctx.lastFrame.defined,
          warnings: ctx.lastFrame.warnings?.slice(0, 10),
        }
      : undefined,
  })
  let message = '',
    problem: CrewIssue | undefined
  try {
    const out = await isolated(
      ctx,
      purpose[role] +
        '\n' +
        methodGuidance +
        '\n' +
        guidance[role] +
        (role === 'collect'
          ? '\n补证工单已有模型时，若从新图或原图新细节得出明确可改进项，在 crew_record 写出图源、crop、reading 或所见，handoff 选择 layout（增改标注）或 build（只补表面）。按需合并，免重复重跑。'
          : '') +
        (['build', 'deliver'].includes(role)
          ? '\n光学和印刷验收用 crew_studio 取网页实景，优先 owner 微距和同机位图源框。先 geometry_push 更新变更。crew_examine 只适合几何核对。'
          : '') +
        '\n本步骤的工具调用总预算为 ' +
        ctx.callLimit +
        ' 次，完成目标即可结束，图片搜索及复核按需取用。\n' +
        referenceInstructions,
      prompt,
      {
        publicSearch: role === 'collect',
        maxSearch: 36,
        maxCalls: ctx.callLimit,
        timeout: role === 'deliver' ? 640000 : role === 'build' && size > 200 ? 1440000 : 1080000,
        ...options,
      },
    )
    message = compact(out.message)
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

    ctx.valid()
    problem = warning('agent', e.message)
    ctx.event({ type: 'note', text: '本轮代理未完成 · ' + problem.message })
  }
  ctx.valid()
  if (!ctx.id) return missed(problem?.message || '未确认型号，暂不能建档')
  if (role === 'build') {
    if (problem) ctx.agentIssue = problem
    const out = await saveModel(ctx)
    if (message) out.message += '。' + message
    return out
  }
  return evaluate(ctx, message, problem)
}
