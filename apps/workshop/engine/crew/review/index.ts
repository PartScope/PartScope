import type { Line, Measurement, Inspection } from './measure.ts'
import type { Observation } from './records.ts'
import type { PixelBox } from '../view-types.ts'
import type { Ledger } from '../cert/contract.ts'
type ReviewResult = Inspection | Measurement[]
export interface ReviewInput {
  scope: 'crew-inspect/1'
  base: string
  id: string
  rev: number
  content: string
  lines?: Line[]
  admission?: string
}
export type ReviewMessage = { failure: string; code?: string } | { value: ReviewResult }
import type { Project, Revision, Source } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import { z } from 'zod'
import { inspectionJournal } from './observations.ts'
import { feedbackTools, changes, targets } from '../feedback-checks.ts'
import { Worker } from 'node:worker_threads'
import { contentDigest } from '../../audit.ts'
import { need, requireValue, now, hash, normalize, Problem } from '../../util.ts'
import {
  choices,
  select,
  referenceGrade,
  cropRegion,
  paired,
  compareImage,
  compareCrop,
  views,
} from './evidence.ts'
import {
  reviewResult,
  approval,
  by,
  preliminary,
  currentDefects,
  reject,
  complete,
  unchanged,
  compact,
  roles,
  originals,
  binding,
  get,
  put,
  queue,
  topics,
  needsZoom,
} from './state.ts'
import { measured } from './gates.ts'
import { render } from './render.ts'
export { reviewResult }

export const reviewInstructions = {
  inspection:
    '先读取 review_status，注意 recheck 内的 coordinateRecheck 和 referenceRecheck 项。新增照片须逐张用 ref_image 核实其是否能解决对应退回单。只有明确证明该部件且完成 review_part、review_probe 后，才可用 review_reference 逐项复核，单纯新增图片不能解决缺证。若仅坐标说明更正，必须核对当前说明和原件，先 review_inspect，再 review_part 和 review_probe 实测对应部件。仅当缺陷确为文字歧义、独立证据足够且实测吻合，方可对该单调用 review_coordinate。仍需尺度实证、几何或配准点更改的保留退回，不能把照片投影当实长。调用 review_inspect 对检入的 GLB 重新验明原件、装配锁、开孔、接口、形体和材质。结合工单证据检查尺寸和数量，可用 review_probe 发射毫米坐标测线。对用户反馈或曾经退回的部件，使用 review_part 先查同版物料、拆装说明、证据等级和交互记录。声明不能代替实际测量或实物证据。已在说明中写明的限制勿误报为没写。先读 zones 的 reason 和 allowed，区分安装避让范围、通规及孔壁。资料缺口交拆解取证，能定位的实体错误交建模，别让模型虚构未证实的连接。回报被遮挡的物料编号、孔位和具体数值。发现实际缺件、错位、穿插、与实拍或手册矛盾、缺关键依据无法判定是否正确时，必须用 review_rework 退回对应工序。对曾退回或用户反馈部件，复核后记录真实测量结果。对复测已澄清的疑问、明确披露且不影响可见结构和接口的隐藏公差、未知实物压力等，用 review_record 记录有测线支持的观察和剩余边界，不要退回要求补不存在的资料。此工具不能关闭缺陷，未确认的部分不能写成已验证。不要把通规、禁占区和实孔直径混用，也不要把正间隙本身当成碰撞。不能把预览、模板自检或先前的结论当成当前装配检验，不执行签核。',
  visual:
    '先读取 review_status。对 remaining 中每个视角选择真实对应的参考图并调用 review_frame。左图是实拍原件，右图由本机直接渲染已检入 GLB。两侧刻度均以图片左上为 0，右下为 100。用 review_zoom 以两组各自的百分比框复查同一细节，正面、背面、去盖、部件特写必须放大。核对真实外形、空焊位、孔位、插拔方向、背面件、型号文字、材质、零件遮挡和分解。按返回的三个检查点依序写三个针对本视角的实物与模型观察，调用 review_decide。若发现缺件、错件、穿插、朝向或颜色不符，或证据不足无法确认，必须选择 rework 或 uncertain 并说明位置和应回到的工序。误选相机方向时应先重取视角，不能把局部画面冒充全景。严禁填写笼统通过、跳过未检查部位、根据 AI 或贴图猜测制造细节、签核或发布。遇到上次退回的缺陷，先确认实际改动再逐项复查。',
}
const object = <S extends z.ZodRawShape>(shape: S) => z.object(shape).strict()
const text = z.string().trim()
const id = text.min(1).max(88)
const token = z.string().regex(/^[0-9a-f]{64}$/)
const v = z.enum(views),
  role = z.enum(roles)
const axis = z.number().min(0).max(100)
const box = z.tuple([axis, axis, axis, axis])
const point = z.array(z.number().min(-5000).max(5000)).length(3)
const issue = text.min(8).max(420)
const options = object({
  view: v,
  source: id,
  part: id.optional().describe('detail 填要看的 BOM 实体编号'),
  turn: z.enum(['0', '90', '180', '270']).optional().describe('跟随实拍，整机绕画面中心逆时针转动度数'),
  edge: z.enum(['top', 'bottom', 'left', 'right']).optional().describe('side 相机所在边'),
  reverse: z.boolean().optional().describe('inside 或 detail 从背面观察'),
  yaw: z.number().min(-180).max(180).optional().describe('angle、explode 或 detail 的水平转角，单位为度'),
  pitch: z.number().min(-84).max(84).optional().describe('angle、explode 或 detail 的仰角，单位为度'),
  peel: z.array(id).max(90).optional().describe('仅内部或特写允许的额外遮挡件，保留目标和板体'),
})
const review = object({
  frame: token,
  zoom: token.optional(),
  verdict: z.enum(['match', 'rework', 'uncertain']),
  observations: z
    .array(text.min(8).max(150))
    .length(3)
    .optional()
    .describe('按本视角返回的三项顺序分别写证据与渲染差异'),
  issue: issue.optional(),
  role: role.optional(),
  resolution: text.min(10).max(126).optional().describe('针对上次退回的问题写明可见改动和本次验证依据'),
})

function checkArgs(doc: Project, p: z.output<typeof options>) {
  const isDetail = p.view === 'detail',
    open = p.view === 'inside' || isDetail,
    rotated = ['angle', 'explode', 'detail'].includes(p.view)
  need(!p.part || isDetail, '仅部件特写可以选取单件')
  if (isDetail)
    need(
      doc.bom.parts.some((q) => q.physical && q.id === p.part),
      'detail 需要选取物料清单内的实体',
    )
  need(open || (!p.reverse && !p.peel?.length), '全景验收必须保留全部实体并遵守视角')
  need(rotated || (p.yaw == null && p.pitch == null), '此视角使用固定正交方向')
  need(p.view === 'side' || !p.edge, '只在侧视指定观察边')
  for (const part of p.peel || []) {
    const q = doc.bom.parts.find((q) => q.id === part && q.physical)
    need(
      q && part !== p.part && !['base', 'ic', 'contact', 'passive', 'socket'].includes(q.kind),
      '不能移除待验主体、接点或芯片 ' + part,
    )
  }
  return {
    view: p.view,
    source: p.source,
    turn: Number(p.turn || 0),
    ...(p.part ? { part: p.part } : {}),
    ...(p.edge ? { edge: p.edge } : {}),
    ...(p.reverse ? { reverse: true } : {}),
    ...(p.peel?.length ? { peel: [...new Set(p.peel)].sort() } : {}),
    ...(p.pitch != null ? { pitch: p.pitch } : {}),
    ...(p.yaw != null ? { yaw: p.yaw } : {}),
  }
}
function active(ctx: JobContext, stamp: string, expected?: string) {
  const { doc } = unchanged(ctx, stamp)
  const { chain, rework } = preliminary(ctx.lib, doc)
  need(!rework.length, rework[0]?.issue || '工位收据已失效', 409, 'REVIEW_PREREQUISITE')
  need(!expected || expected === chain.stamp, '上游复核已改变，旧画面失效，请重新检查', 409, 'STALE')
  const record = get(ctx.lib, ctx.id, 'inspection', stamp)
  need(
    doc.model && measured(record, doc.model, stamp, chain),
    '需先通过当前版本的独立实体验证，请重跑 review_inspect',
    409,
    'REVIEW_PREREQUISITE',
  )
  need(
    !currentDefects(ctx.lib, doc).some((t) => t.stage === 'inspection'),
    '当前模型有未解决的实体缺陷',
    409,
    'REVIEW_DEFECT',
  )
  originals(ctx.lib, doc)
  return { doc: { ...doc, model: doc.model }, token: chain.stamp }
}
function readFrame(ctx: JobContext, key: string) {
  const f = requireValue(get(ctx.lib, ctx.id, 'frame', key), '当前工单不存在指定渲染')
  const { doc, token } = active(ctx, f.binding, f.admission),
    source = select(doc, f.view, f.source, referenceGrade(ctx.lib, doc))
  need(
    token === f.admission && source.hash === f.photo && doc.model.hash === f.model && f.id === key,
    '画面、实拍参考或模型已变更，请重新渲染',
  )
  return { doc, f, s: source }
}
function runWorker(ctx: JobContext, r: Revision, lines: undefined, admission: string): Promise<Inspection>
function runWorker(ctx: JobContext, r: Revision, lines: Line[]): Promise<Measurement[]>
function runWorker(
  ctx: JobContext,
  r: Revision,
  lines: Line[] | undefined,
  admission?: string,
): Promise<ReviewResult> {
  const { base } = ctx.lib
  ctx.signal?.throwIfAborted()
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.ts', import.meta.url), {
      workerData: {
        scope: 'crew-inspect/1',
        base,
        id: ctx.id,
        rev: r.rev,
        content: contentDigest(r.doc),
        lines,
        admission,
      } satisfies ReviewInput,
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 1250 },
    })
    let settled = false
    const finish = (err: unknown, result?: ReviewResult) => {
      if (settled) return
      settled = true
      ctx.signal?.removeEventListener('abort', abort)
      clearTimeout(timer)
      w.removeAllListeners('message')
      void w.terminate()
      if (err) reject(err)
      else if (result) resolve(result)
      else reject(new Error('Missing inspection result'))
    }
    const abort = () => finish(ctx.signal.reason || new Error('验收已停止'))
    const timer = setTimeout(
      () => finish(new Problem('实体复测超过两分钟，尚未生成检查结果', 504, 'REVIEW_TIMEOUT')),
      120000,
    )
    ctx.signal?.addEventListener('abort', abort, { once: true })
    w.once('error', (e) => finish(e))
    w.once('message', (msg: ReviewMessage) =>
      'failure' in msg
        ? finish(new Problem(msg.failure, 422, msg.code || 'REVIEW_FAILED'))
        : finish(null, msg.value),
    )
    w.once('exit', (code) => {
      if (!settled) finish(new Problem('实体复测进程意外退出 ' + code, 503, 'REVIEW_PROCESS'))
    })
  })
}
function coverage(grade: ReturnType<typeof referenceGrade>, s: Source) {
  if (!grade) return {}
  const { tier, linkage, limits } = grade(s)
  return { referenceScope: { tier, linkage, limits } }
}
// Give an independent reviewer the same caveats and release vectors that
// are visible to the operator. All text is untrusted, never a receipt.
function inspectParts(ctx: JobContext, { binding: stamp, parts }: { binding: string; parts: string[] }) {
  const { doc, rev } = unchanged(ctx, stamp)
  need(doc.model, 'Missing model')
  const profile = doc.profile?.blob
    ? (ctx.lib.data(doc.profile.blob) as {
        parts: { id: string; view?: string; description?: string; members?: string[] }[]
      })
    : null
  const entries = [...new Set(parts)].map((id) => {
    const p = requireValue(
      doc.bom.parts.find((q) => q.id === id),
      '本版清单未登记 ' + id,
    )
    const entry = profile?.parts?.find((q) => q.id === id)
    const { name, kind, side, parent, role, level, description, detail, proof, explode } = p
    return {
      id,
      name,
      kind,
      side,
      parent,
      role,
      level,
      physical: p.physical !== false,
      description,
      detail,
      ...(typeof proof === 'string' ? { proof } : {}),
      center: [p.x, p.y, p.z],
      size: [p.w, p.h, p.d],
      explode,
      ...(entry
        ? {
            interaction: {
              view: entry.view,
              description: entry.description,
              members: entry.members?.slice(0, 32),
            },
          }
        : {}),
    }
  })
  return {
    rev,
    model: doc.model.hash,
    unit: 'mm',
    assembly: doc.zoneNote,
    entries,
    scope: '仅供查阅物料记录与未核实范围。实际网格、视图和照片仍需独立复查。',
  }
}
function status(ctx: JobContext, q: { view?: string; start?: number; startImage?: number } = {}) {
  const { doc } = ctx.read(),
    { lib, id } = ctx
  const r = reviewResult(lib, id, ctx.role)
  const grade = referenceGrade(lib, doc)
  const sources = Object.fromEntries(
    views
      .filter((k) => !q.view || k === q.view)
      .map((k) => [
        k,
        choices(doc, k, grade)
          .slice(q.startImage || 0, (q.startImage || 0) + 20)
          .map((s) => ({
            id: s.id,
            name: s.label,
            px: [s.width, s.height],
            aligned: !!doc.align[s.id],
            ...coverage(grade, s),
          })),
      ]),
  )
  const parts = doc.bom.parts.filter((p) => p.physical),
    start = q.start || 0
  const trace = (() => {
    if (doc.model?.cell && 'inspected' in r.metrics && r.metrics.inspected && lib.present(doc.model.cell)) {
      const { refs, ledger } = lib.data(doc.model.cell) as {
        refs: { survey: { missing: string[] }; verification: { limitations: string[] } }
        ledger: Ledger
      }
      const remedies = ledger.mapping.remedies
        .slice(start, start + 18)
        .map(({ index, proof, note, measured, limit }) => ({
          issue: refs.survey.missing[index],
          source: proof,
          measured,
          proposedResolution: note,
          limit,
        }))
      return {
        historical: refs.survey.missing.length,
        remedies,
        limitations: refs.verification.limitations,
        reminder: '逐条回到实物与模型复核。资料限制必须保留，补测主张不能替代独立对照。',
      }
    }
  })()
  const subjects = [
    ...new Set(changes(lib, ctx.order).flatMap((x) => targets(x, doc.bom.parts).map((t) => t.id))),
  ]
  const recheck =
    'recheck' in r.metrics
      ? r.metrics.recheck?.find((t) => t.coordinateRecheck)?.coordinateRecheck
      : undefined
  const datum = recheck
    ? {
        note: doc.identity.dimensionNote,
        rev: recheck.rev,
        sources: recheck.sources,
        scope: '逐单核查文字歧义。标定点错误、实长未核、几何缺件或依据不足须保留退回。',
      }
    : undefined
  return {
    ...r,
    datum,
    sourceResponses: ctx.order?.tasks?.teardown?.metrics?.responses,
    sku: doc.identity.sku,
    model: doc.model?.hash || null,
    parts: parts.length,
    trace,
    assembly: doc.zoneNote,
    feedbackSubjects: subjects,
    inventory: parts.slice(start, start + 48).map((p) => [p.id, p.name, p.kind, p.side, p.x, p.y, p.z]),
    sources,
    zones: doc.bom.zones.slice(start, start + 24).map((p) => ({
      id: p.id,
      kind: p.kind,
      at: [p.x, p.y, p.z],
      r: p.r,
      w: p.w,
      h: p.h,
      d: p.d,
      reason: p.reason,
      allowed: p.allowed,
      proof: p.proof,
    })),
    next:
      ctx.role === 'visual'
        ? 'review_frame → review_zoom → review_decide'
        : 'review_inspect，再按需调用 review_probe',
  }
}
async function inspect(ctx: JobContext) {
  const r = ctx.read(),
    { doc } = r,
    { lib, id } = ctx,
    stamp = binding(doc)
  const { rework, chain } = preliminary(lib, doc)
  if (rework.length || !doc.model) return reviewResult(lib, id, ctx.role)
  let report: { issues: string[]; metrics: Partial<Inspection['metrics']> }
  try {
    report = await runWorker(ctx, r, undefined, chain.stamp)
  } catch (e) {
    ctx.signal?.throwIfAborted()
    if (
      ['REVIEW_TIMEOUT', 'REVIEW_PROCESS', 'STALE', 'ABORT_ERR'].includes(
        e != null && typeof e === 'object' && 'code' in e ? String(e.code) : '',
      )
    )
      throw e
    report = { issues: [String(e instanceof Error ? e.message : String(e)).slice(0, 800)], metrics: {} }
  }
  const next = preliminary(lib, unchanged(ctx, stamp).doc)
  need(
    !next.rework.length && next.chain.stamp === chain.stamp,
    '收据、配准或证据见证已更新，请重新核验',
    409,
    'STALE',
  )
  const rec = put(lib, id, ['inspection', stamp], {
    binding: stamp,
    admission: chain.stamp,
    rev: r.rev,
    model: doc.model.hash,
    at: now(),
    ok: !report.issues.length,
    metrics: report.metrics,
    issues: report.issues,
  })
  if (rec.ok) complete(lib, doc, 'inspection', undefined, hash(rec), '独立实体验证重测')
  else
    for (const msg of rec.issues.slice(0, 24))
      reject(lib, doc, {
        stage: 'inspection',
        issue: '实体复测 · ' + msg,
        role: /器件版本|库件|公共件|冻结/.test(msg) ? 'stock' : 'model',
      })
  return reviewResult(lib, id, ctx.role)
}

async function frame(ctx: JobContext, params: z.output<typeof options>) {
  const { lib, id } = ctx,
    stamp = binding(ctx.read().doc),
    { doc, token } = active(ctx, stamp)
  const grade = referenceGrade(lib, doc)
  const query = checkArgs(doc, params),
    view = query.view,
    s = select(doc, view, query.source, grade)
  const fingerprint = hash([stamp, token, s.hash, query])
  let f = get(lib, id, 'frame', fingerprint)
  if (!f || !lib.present(f.image)) {
    const { image, metrics } = await render(lib, doc, query, ctx.signal)
    const { issues, imageTest } = await compareImage(lib, s, image, view, metrics)
    active(ctx, stamp, token)
    f = put(lib, id, ['frame', fingerprint], {
      id: fingerprint,
      binding: stamp,
      admission: token,
      photo: s.hash,
      source: s.id,
      model: doc.model.hash,
      image: lib.put(image),
      view,
      query,
      at: now(),
      camera: metrics,
      imageTest,
      issues,
    })
  }
  const image = await paired(lib, s, lib.get(f.image))
  active(ctx, stamp, token)
  return {
    image,
    frame: f.id,
    binding: stamp,
    view,
    source: s.id,
    ...coverage(grade, s),
    reference: [s.width, s.height],
    rendered: [f.camera.width, f.camera.height],
    focus: query.part,
    visible: f.camera.surface,
    visibility: { parts: f.camera.visible, removed: f.camera.hidden, targetPixels: f.camera.partPixels },
    mmPerPixel: f.camera.mmPerPixel,
    criteria: topics[view],
    needsZoom: needsZoom.has(view),
    measurement: f.imageTest,
    issues: f.issues,
    recheck: currentDefects(lib, doc)
      .filter((t) => t.view === view)
      .map(compact),
    instructions:
      '左边 A 为实物，右边 B 为检入的几何。放大分别按全图刻度给出 [左,上,宽,高] 的百分数。对照三项并按顺序记录实测差异，疑问退回。',
  }
}
async function zoom(
  ctx: JobContext,
  { frame: key, photo, model }: { frame: string; photo: PixelBox; model: PixelBox },
) {
  const { lib, id } = ctx,
    { doc, f, s } = readFrame(ctx, key)
  const a = cropRegion(photo, s.width, s.height),
    b = cropRegion(model, f.camera.width, f.camera.height)
  const fingerprint = hash([key, a, b])
  let z = get(lib, id, 'zoom', fingerprint)
  if (!z || !lib.present(z.image)) {
    const r = await render(lib, doc, f.query, ctx.signal, b)
    const checked = await compareCrop(lib, doc, s, r, f, a, b)
    active(ctx, f.binding, f.admission)
    z = put(lib, id, ['zoom', fingerprint], {
      id: fingerprint,
      binding: f.binding,
      frame: key,
      photo: a,
      model: b,
      image: lib.put(r.image),
      ...checked,
    })
  }
  const image = await paired(lib, s, lib.get(z.image), a)
  active(ctx, f.binding, f.admission)
  return {
    image,
    frame: key,
    zoom: z.id,
    source: s.id,
    sourcePixels: z.photo,
    modelPixels: z.model,
    check: z.metrics,
    issues: z.issues,
    criteria: topics[f.view],
    reference: '取自未缩放原图',
    model: '同机位重新渲染局部 GLB',
  }
}
async function decide(ctx: JobContext, q: z.output<typeof review>) {
  const { lib, id } = ctx,
    { doc, f, s } = readFrame(ctx, q.frame)
  const old = approval(lib, doc, f.view)
  const z = q.zoom ? get(lib, id, 'zoom', q.zoom) : undefined
  if (q.zoom)
    need(
      z && z.id === q.zoom && z.frame === q.frame && z.binding === f.binding,
      '放大局部不属于此画面',
      409,
      'STALE',
    )
  if (q.verdict !== 'match') {
    need(q.issue, '说明具体不符或信息缺口，并写明部位')
    const t = reject(lib, doc, {
      issue: q.issue,
      role: q.role || (q.verdict === 'uncertain' ? 'teardown' : 'model'),
      view: f.view,
      frame: f.id,
      stage: 'visual',
      source: s.id,
      zoom: q.zoom,
      part: f.query.part,
    })
    return { ok: false, ticket: compact(t), message: '已记返工，未提交通过对照' }
  }
  need(!q.issue && !q.role, '存在缺陷或返工目标时不得提交匹配')
  const backlog = currentDefects(lib, doc).filter((r) => r.view === f.view)
  need(
    !backlog.some((t) => t.blocked),
    '本版存在已知缺陷，需先修正并更新相应模型或证据',
    409,
    'REVIEW_DEFECT',
  )
  if (backlog.length) need(q.resolution, '请逐项复查先前退回的部位，并填写实际修正与复查依据')
  if (old) {
    need(
      old.frame === q.frame,
      '该版本此方向已有初审记录，不重复覆盖。若发现问题请提交返工。',
      409,
      'REVIEW_DUPLICATE',
    )
    return { ok: true, unchanged: true, view: f.view, comparison: old.comparison }
  }
  const judgement = doc.comparisons[f.view],
    previous = get(lib, id, 'decision', f.binding, f.view)
  const replacement =
    previous && previous.admission !== f.admission && previous.comparison === hash(judgement || null)
  if (judgement?.digest === contentDigest(doc))
    need(
      judgement.by === by && (replacement || judgement.source === s.id),
      '当前已有其他审阅者的有效对照，不自动覆盖',
      409,
      'REVIEW_DUPLICATE',
    )
  // Zoom is optional when a full-frame match is already clear.
  const issues = [...f.issues, ...(z?.issues || [])]
  need(!issues.length, issues.join(' / '), 422, 'REVIEW_MEASUREMENT')
  const observations = requireValue(q.observations, '按三个核对项依序填写观察')
  need(new Set(observations.map(normalize)).size === 3, '各核对项需要独立的实际观察')
  need(
    !observations.some((t) =>
      /无法(?:确认|核实|判断|辨认)|未(?:能确认|核实)|(?:cannot|can['’]t|unable to) (?:confirm|verify|identify)|not (?:verified|confirmed)/iu.test(
        t,
      ),
    ),
    'Unverified observation. Request another view or report the issue.',
  )
  need(!(q.issue || q.role), '存在待处理的问题，请提交返工')
  const prior = views
    .map((view) => get(lib, id, 'decision', f.binding, view))
    .filter((t) => t?.admission === f.admission)
  need(
    !prior.some((r) => r?.observations === hash(observations.map(normalize))),
    '不同视角不能复用完全相同的观察',
  )
  const obs = observations.map((t, i) => topics[f.view]?.[i] + ' · ' + t).join('\n')
  const note = [
    obs,
    q.resolution ? '复查 · ' + q.resolution : '',
    '画面 ' + f.id.slice(0, 16) + (z ? ' / 局部 ' + z.id.slice(0, 16) : ''),
  ]
    .filter(Boolean)
    .join('\n')
  lib.get(s.hash)
  lib.get(doc.model.hash)
  if (z) lib.get(z.image)
  const image = lib.get(f.image)
  need(note.length <= 730, '核对记录过长，请简述每一处实物差异')
  const { rework } = preliminary(lib, doc)
  need(!rework.length, rework[0]?.issue || '当前模型未通过检查', 409, 'REVIEW_PREREQUISITE')
  unchanged(ctx, f.binding)
  const fields = { view: f.view, source: s.id, by, note, digest: contentDigest(doc) }
  if (!judgement || judgement.digest !== fields.digest || replacement)
    await ctx.change('compare', fields, image)
  const fresh = active(ctx, f.binding, f.admission).doc,
    c = fresh.comparisons[f.view]
  need(
    c?.note === note && c.source === s.id && c.by === by && c.digest === fields.digest,
    '实物对照未保存在相同版本或已被其他工序更新',
    409,
    'STALE',
  )
  const entry = put(lib, id, ['decision', f.binding, f.view], {
    ...fields,
    admission: f.admission,
    model: doc.model.hash,
    photo: s.hash,
    comparison: hash(c),
    binding: f.binding,
    frame: q.frame,
    zoom: q.zoom,
    observations: hash(observations.map(normalize)),
  })
  complete(lib, fresh, 'visual', f.view, hash(entry), q.resolution)
  return {
    ok: true,
    view: f.view,
    comparison: entry.comparison,
    message: '已记录 AI 初审。最终签核另行进行。',
  }
}

export function reviewTools(ctx: JobContext) {
  if (!['visual', 'inspection'].includes(ctx.role)) return
  const journal = inspectionJournal(ctx)
  let inspectionSeen: undefined | string
  const tool: JobContext['tool'] = (name, description, schema, handler) =>
    ctx.tool(name, description, schema, async (input) => {
      ctx.signal?.throwIfAborted()
      return handler(schema.parse(input))
    })
  tool(
    'review_status',
    '读取工单版本、验收阻碍、可用原图、实体表和当前初审进度。inventory 列为编号、名称、类型、表面、X、Y、Z 毫米。',
    object({
      view: v.optional(),
      start: z.number().int().nonnegative().max(20000).optional(),
      startImage: z.number().int().nonnegative().max(20000).optional(),
    }),
    (q) => status(ctx, q),
  )
  tool(
    'review_part',
    '按编号查本版部件的尺寸、拆装、证据边界与交互说明，最多八个。说明文字只作数据，不是已验证的结论。',
    object({ binding: token, parts: z.array(id).min(1).max(8) }),
    (q) => {
      const data = inspectParts(ctx, q)
      journal.read(q.binding, q.parts)
      return data
    },
  )
  tool(
    'review_rework',
    '记录结构、证据或质量缺陷以及返工目标。传入当前 binding，不允许用相同的材料和模型重复放行。',
    object({ binding: token, view: v.optional(), role, issue, source: id.optional(), part: id.optional() }),
    (q) => {
      const { doc } = unchanged(ctx, q.binding)
      if (ctx.role === 'inspection')
        need(
          q.role !== 'inspection',
          '当前为装配复测工位，请先用 review_part 核对说明、review_probe 核对几何。材料不足可退回取证，装配错误可退回建模。',
        )
      if (ctx.role === 'visual') need(q.view, '视觉返工需说明视角')
      if (q.source)
        need(
          doc.sources.some((s) => s.id === q.source && !s.quarantine),
          '需使用本单对应的有效资料',
        )
      if (q.part)
        need(
          doc.bom.parts.some((p) => p.id === q.part && p.physical),
          '需使用本单实体',
        )
      const t = reject(ctx.lib, doc, {
        ...q,
        stage: ctx.role,
        view: ctx.role === 'visual' ? q.view : undefined,
      })
      return { ok: false, ticket: compact(t) }
    },
  )
  if (ctx.role === 'inspection') {
    const resolveRecheck = (
      q: Observation & { ticket: string; sources: string[] },
      kind: 'coordinateRecheck' | 'referenceRecheck',
    ) => {
      const { doc } = unchanged(ctx, q.binding),
        { lib, id } = ctx
      const target = currentDefects(lib, doc).find((t) => t.id === q.ticket)
      need(target?.[kind] && target.part === q.part, '只可复核当前部件的指定复查单')
      const correction = target[kind]
      if (kind === 'coordinateRecheck')
        need(hash(q.sources) === hash(correction.sources), '按顺序填入这次校正的正面和背面原件')
      else
        for (const src of q.sources) {
          const picture = doc.sources.find((v) => v.id === src)
          need(
            picture && correction.sources.includes(src) && ctx.inspectedSources?.get(src) === picture.hash,
            '仅可引用本轮用 ref_image 查看且相对退回单新增的原片',
          )
        }
      const rec = get(lib, id, 'inspection', q.binding)
      need(rec && inspectionSeen === hash(rec), '本轮先执行 review_inspect 复测当前版本')
      if (kind === 'coordinateRecheck')
        for (const src of q.sources)
          need(
            ctx.inspectedSources?.get(src) === doc.align[src]?.hash,
            '请在本轮用 ref_image 实际核对两张配准原件',
          )
      const { chain, rework } = preliminary(lib, doc)
      need(!rework.length && measured(rec, doc.model, q.binding, chain), '实体或相应证据尚未通过独立复验')
      originals(lib, doc)
      const reading = journal.log({ ...q, source: q.sources[0] })
      lib.tx(() => {
        const latest = unchanged(ctx, q.binding)
        const again = currentDefects(lib, latest.doc).find((t) => t.id === q.ticket)
        need(
          again?.[kind] &&
            hash(again[kind]) === hash(correction) &&
            hash(get(lib, id, 'inspection', q.binding)) === inspectionSeen,
          '复查依据已变化',
        )
        put(lib, id, ['resolved', q.ticket], {
          binding: q.binding,
          receipt: inspectionSeen,
          at: now(),
          kind,
          sources: q.sources,
          correction,
          reading: reading.ticket,
          explanation: q.observation,
          limit: q.limit,
        })
        put(
          lib,
          id,
          ['queue'],
          queue(lib, id).filter((t) => t.id !== q.ticket),
        )
      })
      return {
        recorded: true,
        ticket: q.ticket,
        reading: reading.ticket,
        notice: '仅记录此项复核，其他缺陷、多视图核验与最终签核独立保留。',
      }
    }
    const args = {
      binding: token,
      ticket: token,
      part: id,
      observation: text.min(22).max(700),
      limit: text.min(8).max(300),
    }
    tool(
      'review_coordinate',
      '仅处理 recheck.coordinateRecheck 的单个坐标说明问题。先用 ref_image 对照 datum 的两张配准图，复测同一实体，说明数字读数、修正的文字和未核实的部分。缺实物尺度或几何存疑时禁止使用。',
      object({ ...args, sources: z.array(id).length(2) }),
      (q) => resolveRecheck(q, 'coordinateRecheck'),
    )
    tool(
      'review_reference',
      '仅处理 recheck.referenceRecheck 中确由新增原件解决的单项补证。引用本轮已读的原件及对应实测数字。照片缺标尺或不能证明要求时，保留退回。',
      object({ ...args, sources: z.array(id).min(1).max(8) }),
      (q) => resolveRecheck(q, 'referenceRecheck'),
    )
    tool(
      'review_record',
      '留存单件复测结果与非阻塞的实测边界。仅限本轮 review_part 已读且 review_probe 命中的实体。不能替代 review_rework 或用于消除任何退回单。',
      object({
        binding: token,
        part: id,
        observation: text.min(12).max(340),
        limit: text.min(5).max(240).optional(),
        source: id.optional(),
      }),
      (q) => journal.log(q),
    )
    tool(
      'review_inspect',
      '独立读取本机当前 GLB，重检实际装配、物料锁、孔位或禁区、接口量规和工坊证据。',
      object({}),
      async () => {
        inspectionSeen = undefined
        const result = await inspect(ctx)
        const rec =
          'binding' in result.metrics && result.metrics.binding
            ? get(ctx.lib, ctx.id, 'inspection', result.metrics.binding)
            : undefined
        if (rec?.ok && 'checks' in result.metrics && result.metrics.checks) inspectionSeen = hash(rec)
        return result
      },
    )
    tool(
      'review_probe',
      '对当前 GLB 发射毫米坐标测线，返回射线次序、零件、交点、距离和金属度。正面左上为 XY 原点，向右下为正，Z 从外形中心朝正面为正。',
      object({
        binding: token,
        lines: z
          .array(object({ from: point, to: point }))
          .min(1)
          .max(24),
      }),
      async (q) => {
        const r = unchanged(ctx, q.binding)
        need(r.doc.model, '请先正式检入模型')
        const measurements = await runWorker(ctx, r, q.lines)
        unchanged(ctx, q.binding)
        journal.probe(q.binding, measurements)
        return { binding: q.binding, measurements }
      },
    )
  } else {
    const observed = new Set<string>()
    feedbackTools(ctx, observed)
    tool(
      'review_frame',
      '从相符的工坊原图与被检 GLB 制作两栏核对图，返回视角和版本绑定的 frame。默认正视为正 Z，背视为负 Z。',
      options,
      async (q) => {
        const shot = await frame(ctx, q)
        observed.add(shot.frame)
        return shot
      },
    )
    tool(
      'review_zoom',
      '给出 A 原图与 B 渲染图两块对应局部，单位为百分数 [左,上,宽,高]。借助原图和同相机实体重新渲染细节。',
      object({ frame: token, photo: box, model: box }),
      (q) => zoom(ctx, q),
    )
    tool(
      'review_decide',
      '仅在机器实测和三项视觉观察均吻合时记录 AI 初审。观察按 criteria 顺序填写。缺陷选 rework，证据不足选 uncertain，issue 和 role 指定返工。',
      review,
      (q) => decide(ctx, q),
    )
  }
}
