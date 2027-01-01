import type {
  QueueRow,
  Ticket,
  Phases,
  Phase,
  Step,
  Reply,
  StartFeedback,
  CrewAction,
  Catalog,
} from './crewTypes.ts'
import { $t, msgText, getLocale } from '@partscope/i18n'
import { useEffect, useRef, useState } from 'react'
import {
  Pin,
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  Boxes,
  Check,
  ChevronDown,
  ChevronRight,
  CircleAlert,
  FileSearch,
  Layers3,
  LoaderCircle,
  MessagesSquare,
  MessageSquareText,
  Pause,
  Play,
  Radio,
  RotateCw,
  ScanLine,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Workflow,
  X,
} from 'lucide-react'
import { SeatPicker } from './SeatPicker'
import { SkillDesk, activeSlot } from './SkillDesk'
import { Chat } from './CrewChat'
import { Inspection } from './Inspection'
import { AssemblyEvidence } from './AssemblyEvidence'
import { StageButton, StageHistory } from './Checkpoint'
import { Repair } from './Repair'
import { Steps, Delivery } from './CrewSteps'
import { Structure } from './CrewStructure'
import {
  currentTasks,
  fourStep,
  hasPreview,
  needsReview,
  queueProgress,
  steps,
  tier,
} from './crewWorkflow.ts'
import { get, post } from './api'
import { useVisible } from './visibility'
import { Button, Spinner } from './common'
const single = import.meta.env.MODE !== 'studio'
export const crewLink = (key?: string) => (single ? '#crew' : '#workshop/crew') + (key ? '/' + key : '')
const project = (id: string, stage: string) => (single ? '#' : '#workshop/') + id + '/' + stage
const status: Record<string, string> = {
  sample: '参照待复核',
  queued: '已排队',
  running: '进行中',
  done: '已完成',
  blocked: '有阻塞',
  review: '待你复核',
  paused: '已暂停',
  cancelled: '已取消',
  signed: '已签核',
}
const tools: Record<string, string> = {
  workshop_checklist: '查看完整退回清单',
  workshop_preflight: '装配预检',
  evidence_frame_note: '校正配准说明',
  prefab_review_image: '核对已配准图',
  prefab_review_submit: '提交分件复核',
  prefab_photo: '检查外观细节',
  prefab_scan: '提取轮廓',
  prefab_state: '核实预制清单',
  prefab_edge: '量取板边与键槽',
  prefab_annotate: '定位外观分件',
  prefab_project: '核算实物尺寸',
  prefab_lock: '锁定库件',
  prefab_define: '生成分件',
  prefab_push: '更新分件预览',
  evidence_gallery: '查看实物图集',
  evidence_sheet: '逐条核对规格表',
  evidence_dimensions: '记录外形尺寸',
  evidence_reading: '交叉读取图纸',
  evidence_nominate: '登记候选规格',
  evidence_resolve: '核对候选值',
  ref_envelope: '原图多视角测厚',
  ref_measure: '量取原图特征点',
  model_lookup: '读取库件档案',
  geometry_profile: '核对接口拓扑',
  crew_read_basis: '回查规格及原文',
  crew_read_image: '核验配准图和独立点',
  crew_recheck: '记录复核意见',
  ref_overview: '查看档案',
  ref_image: '查看原图',
  ref_links: '查找原始资料',
  ref_facts: '核对规格记录',
  ref_alignment: '读取控制点',
  ref_board: '读取点位',
  ref_text: '核对正文',
  evidence_capture: '收录资料',
  evidence_explore: '查找可用原件',
  evidence_status: '核对资料缺口',
  evidence_board_absent: '记录未匹配原因',
  evidence_register: '检查图像配准',
  model_search: '检索公共件',
  model_preview: '查看公共件',
  model_add: '登记新公共件',
  geometry_push: '生成预览帧',
  geometry_commit: '检验实体',
  review_decide: '提交比对记录',
}
const captions: Record<string, string> = {
  ...Object.fromEntries(steps.map((t) => [t.role, t.page])),
  donorSource: 'sources',
  donorRegister: 'align',
  donorAnnotate: 'bom',
  donorStock: 'stock',
  donorModel: 'model',
  donorInspect: 'review',
  prepVerify: 'align',
  prepAnnotate: 'align',
  prepStock: 'stock',
  prepModel: 'model',
  identify: 'identity',
  official: 'sources',
  teardown: 'sources',
  boardview: 'board',
  facts: 'facts',
  register: 'align',
  verify: 'align',
  annotate: 'bom',
  stock: 'stock',
  model: 'model',
  inspection: 'review',
  visual: 'review',
  handoff: 'release',
}
const viewLabels: Record<string, string> = {
  identity: '型号',
  sources: '证据库',
  facts: '规格',
  board: '点位图',
  align: '配准',
  bom: '零件',
  stock: '器件库',
  model: '模型',
  review: '验收',
  release: '签核',
}
const headings: Record<string, string> = {
  finishSurvey: '金色合装 · 推定版',
  donorSource: '授权样板 · 可见布局',
  prepVerify: '可见分件 · 独立预制',
  identify: '取证与校准',
  annotate: '制作与装配',
  inspection: '检验与交付',
}
const display = (t: string | undefined) =>
  String(t || '')
    .replace(/\[([^\]\n]+)\]\([^\n)]*\)/g, '$1')
    .replace(/(?:\*\*|`)/g, '')
    .replace(/[a-z]+_\w+/g, (k) => tools[k] || k)
type InputIssue = { path: (string | number)[]; code: string; message: string; maximum?: number }
const isIssue = (v: unknown): v is InputIssue =>
  !!v &&
  typeof v === 'object' &&
  'path' in v &&
  Array.isArray(v.path) &&
  v.path.every((part: unknown) => typeof part === 'number' || typeof part === 'string') &&
  'code' in v &&
  typeof v.code === 'string' &&
  'message' in v &&
  typeof v.message === 'string' &&
  (!('maximum' in v) || typeof v.maximum === 'number')
const readable = (t: string | undefined) => {
  let message = display(t)
  const start = message.indexOf('[')
  if (start >= 0 && message.includes('"code"'))
    try {
      const err: unknown = JSON.parse(message.slice(start))
      if (Array.isArray(err) && err.length && err.every(isIssue))
        message =
          message.slice(0, start) +
          err
            .map(
              (v) =>
                v.path.join('.') + ' ' + (v.code === 'too_big' ? '超过 ' + v.maximum + ' 字符' : v.message),
            )
            .join('，')
    } catch {
      message = message.slice(0, start) + '记录格式需要修正'
    }
  return message
}
type Capacity = { count: number; max?: number; fixed?: number }
function reasonFor(p: QueueRow | Ticket, phases: Phases, usage: Capacity) {
  const tasks = 'tasks' in p ? currentTasks(p) : []
  const blockers = 'blockers' in p ? p.blockers : undefined
  const nextTry = 'nextTry' in p ? p.nextTry : undefined
  if (p.pending) return '已指定 ' + p.reserved + ' 号工位，等待上一件保存'
  if (p.draining) return '保存本工序后交回工位，保留进度'
  if (p.state === 'blocked' && p.halt && p.delivery)
    return p.halt.reason + ' · ' + p.delivery.scope + '可查看'
  if (p.state === 'sample') return p.last
  if (!fourStep(p) && p.donor && p.state === 'blocked') {
    const stop =
      blockers?.find((t) => phases[t.role]?.donor) ||
      tasks.find((t) => phases[t.role]?.donor && t.state === 'blocked')
    if (stop)
      return (
        (phases[stop.role]?.label || stop.role) +
        ' · ' +
        readable('issues' in stop ? stop.issues[0] : stop.issue)
      )
  }
  if (!fourStep(p) && p.donor && p.state === 'paused' && p.pauseReason?.includes('交接'))
    return '银色裸板已配准，等待下一工位'
  if (p.state === 'paused') return p.pauseReason || p.last || '手动暂停，已保留当前工序'
  const running = 'running' in p ? p.running : tasks.filter((t) => t.state === 'running').map((t) => t.role)
  if (running.length) return running.map((k) => phases[k]?.label || k).join('、')
  if (['queued', 'running'].includes(p.state)) {
    if (!p.seat && usage.fixed) return '等待固定工位空出'
    if (p.seat) {
      const next = p.ready?.map((k) => phases[k]?.label).filter(Boolean)
      if (next?.length) return '工序交接 · ' + next.join('、')
      const wait = nextTry || Math.min(...tasks.map((t) => t.after ?? 0).filter((t) => t > Date.now()))
      return Number.isFinite(wait) && wait > Date.now()
        ? '保留工位 · ' + clock(wait) + ' 后重试'
        : '保留工位 · 核对工序结果'
    }
  }
  const blocked = blockers?.[0] || tasks.find((t) => t.state === 'blocked')
  if (blocked)
    return (
      (phases[blocked.role]?.label || '核验') +
      ' · ' +
      readable('issues' in blocked ? blocked.issues[0] : blocked.issue)
    )
  if (!['queued', 'running'].includes(p.state)) return readable(p.last)
  const after = nextTry || Math.min(...tasks.map((t) => t.after ?? 0).filter((t) => t > Date.now()))
  if (after > Date.now() && Number.isFinite(after)) return '已保留进度，' + clock(after) + ' 后重试'
  if (usage.max && usage.count >= usage.max) return '并发已满，等待空出工位'
  return p.ready?.length
    ? '等待分配工位 · ' +
        p.ready
          .map((k) => phases[k]?.label)
          .filter(Boolean)
          .join('、')
    : '正在检查前序结果'
}
const queueFilter: Record<string, [string, (q: QueueRow) => boolean]> = {
  all: ['全部', () => true],
  preview: ['可查看模型', (q) => !!(tier(q) || q.delivery?.hash)],
  review: ['待人工复检', needsReview],
  seated: ['固定工位', (q) => !!q.reserved || (!!q.seat && !q.draining)],
  pinned: ['已指定', (q) => !!q.reserved],
  waiting: ['等候补位', (q) => !q.seat && !q.pending && ['queued', 'running'].includes(q.state)],
  working: ['工位执行中', (q) => q.running.length > 0],
  priority: ['EDSFF', (q) => q.renewal?.priority === 1],
  optane: ['傲腾 U.2', (q) => q.renewal?.priority === 2],
  boards: ['主板返工', (q) => q.renewal?.form === 'board'],
  old: ['全部返工', (q) => !!q.renewal],
  blocked: ['待补证或返修', (q) => q.state === 'blocked' || !!q.blockers?.length],
  published: ['已上图鉴', (q) => !!q.atlas],
}
const clock = (t: number | string | undefined) =>
  t ? new Date(t).toLocaleTimeString(getLocale(), { hour12: false }) : ''
function ErrorBar({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="cw-error">
      <CircleAlert />
      {$t(error)}
    </div>
  ) : null
}
function Stage({
  info,
  role,
  task,
  ticket,
  phases,
  jump,
  feedback,
}: {
  info: Phase
  role: string
  task: Step
  ticket: Ticket
  phases: Phases
  jump: Reply | null
  feedback: StartFeedback
}) {
  const [opened, open] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (jump?.role !== role) return
    open(true)
    toggle.current?.focus({ preventScroll: true })
    const id = requestAnimationFrame(() => toggle.current?.scrollIntoView({ block: 'nearest' }))
    return () => cancelAnimationFrame(id)
  }, [jump, role])
  const active = task.state === 'running',
    problem = task.state === 'blocked'
  const m = task.metrics || {}
  const reason = readable(task.issues?.[0])
  const deps = (info.deps || [])
    .filter((r) => ticket.tasks[r]?.state !== 'done')
    .map((r) => phases[r]?.label)
    .filter(Boolean)
  const wait =
    ticket.state === 'paused'
      ? '此工单已暂停'
      : (task.after ?? 0) > Date.now()
        ? clock(task.after) + ' 后重试'
        : deps.length
          ? '等待' + deps.join('、')
          : reason || info.work
  const desc = active
    ? display(task.activity) || info.work
    : problem
      ? reason
      : task.state === 'done'
        ? m.inherited
          ? '沿用已登记资料'
          : m.parts
            ? m.parts + ' 个实体记录'
            : info.work
        : wait
  const page = captions[role]
  return (
    <>
      {headings[role] && <h4>{$t(headings[role])}</h4>}
      <article className="cw-step" data-state={task.state} data-role={role}>
        <button type="button" ref={toggle} aria-expanded={opened} onClick={() => open(!opened)}>
          <i>
            {active ? (
              <LoaderCircle className="cw-spin" />
            ) : problem ? (
              <CircleAlert />
            ) : task.state === 'done' ? (
              <Check />
            ) : null}
          </i>
          <b>{$t(info.label)}</b>
          <span title={$t(desc)}>{$t(desc)}</span>
          <small>
            {active
              ? msgText('workshop.actions', task.calls)
              : problem
                ? msgText('workshop.blocking')
                : task.state === 'done'
                  ? m.inherited
                    ? msgText('workshop.carryOn')
                    : msgText('workshop.completed2')
                  : msgText('workshop.pendingProcessing')}
          </small>
          <ChevronDown />
        </button>
        {opened && (
          <div className="cw-stepBody">
            {task.thread && (
              <code>
                {$t(ticket.model)}　·　{$t(task.thread)}　{msgText('builder.slot')} {$t(task.attempts)}{' '}
                {msgText('workshop.wheel')}
              </code>
            )}
            {task.message && <p>{$t(display(task.message))}</p>}
            {task.issues?.map((v, i) => (
              <p className="cw-issue" key={i}>
                {$t(readable(v))}
              </p>
            ))}
            {m.limits?.map((v, i) => (
              <p key={i}>{$t(readable(v))}</p>
            ))}
            {task.lastError && task.state !== 'done' && <p>{$t(readable(task.lastError))}</p>}
            {!task.message && !task.issues?.length && <p>{$t(info.work)}</p>}
            {ticket.id && page && (
              <a href={project(ticket.id, page)}>
                {msgText('atlas.view')}
                {$t(viewLabels[page])}
                <ArrowUpRight />
              </a>
            )}
            {fourStep(ticket) && !['cancelled', 'signed'].includes(ticket.state) && (
              <button type="button" className="wf-return" onClick={() => feedback(role)}>
                <MessageSquareText />
                {msgText('workshop.provideFeedbackForThisStep')}
              </button>
            )}
          </div>
        )}
      </article>
    </>
  )
}
function Reference({ p }: { p: Ticket }) {
  if (!p.donor) return null
  const data = p.donor.evidence
  return (
    <details className="cc-reference">
      <summary>
        <Layers3 />
        {msgText('workshop.authorizationReferenceSilverBareBoard')}
        <span>
          {$t(data?.registrations || 0)} {msgText('workshop.2Aligned')}
        </span>
      </summary>
      <p>{$t(p.donor.scope)}</p>
      {data?.available?.map((s) => (
        <div key={s.id}>
          <a
            className="cc-refimg"
            href={'/api/crew/' + p.key + '/donor-image?source=' + s.id + '&hash=' + s.hash}
            target="_blank"
            rel="noreferrer"
          >
            <img
              src={'/api/crew/' + p.key + '/donor-image?source=' + s.id + '&hash=' + s.hash}
              alt={s.sku}
              loading="lazy"
            />
          </a>
          <div>
            <strong>
              {s.role === 'layout'
                ? msgText('workshop.8200DisassembleAndLayoutTheCover')
                : msgText('workshop.8000MotherboardEdgeContour')}
            </strong>
            <small>
              {$t(s.width)} × {$t(s.height)}
              {$t(s.transform && msgText('workshop.calibrationSuffix'))}
            </small>
            <a href={s.page.url} target="_blank" rel="noreferrer">
              {msgText('workshop.reviewOriginalText')}
              <ArrowUpRight />
            </a>
          </div>
        </div>
      ))}
    </details>
  )
}
function Detail({
  ticket: p,
  phases,
  action,
  busy,
  usage,
  refresh,
}: {
  ticket: Ticket
  phases: Phases
  action: CrewAction
  busy: boolean
  usage: Capacity
  refresh: () => void
}) {
  const [side, show] = useState(false),
    [armed, arm] = useState(false)
  const [jump, setJump] = useState<Reply | null>(null),
    [replyTo, setReplyTo] = useState<Reply | null>(null)
  const four = fourStep(p)
  const active = ['queued', 'running'].includes(p.state)
  const live = !single && p.id ? '#live/' + p.id : null
  const tasks = currentTasks(p)
  const standard = four ? tasks : tasks.filter((t) => !phases[t.role]?.partial)
  const special = four ? [] : tasks.filter((t) => phases[t.role]?.partial)
  const done = standard.filter((x) => x.state === 'done').length
  const running = tasks.filter((t) => t.state === 'running')
  const notice =
    p.state === 'review'
      ? p.standard?.open
        ? '预览已保存，尚有 ' + p.standard.open + ' 项结构需要补齐或核实。'
        : p.standard?.release === 'unverified'
          ? '实物依据或拆件视角待补。'
          : p.review?.compared
            ? '已对照实拍，等待你复核交付。'
            : p.delivery?.hash
              ? '模型已保存，仍需核对实拍。'
              : '资料已保存，等待确认。'
      : p.state === 'signed'
        ? '已完成签核。'
        : running.length
          ? readable(p.last)
          : reasonFor(p, phases, usage)
  const log = [...p.events].reverse().slice(0, 78)
  const open = p.state === 'blocked' || p.state === 'paused'
  const holdGold =
    !four &&
    !!p.donor &&
    p.tasks.donorRegister?.state === 'done' &&
    !tasks.some((t) => phases[t.role]?.donor && t.state === 'blocked')
  const work = running
    .map((t) => phases[t.role]?.label)
    .filter(Boolean)
    .join('、')
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') show(false)
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  const feedback = (role: string, note?: string) => {
    show(false)
    setReplyTo({ role, note })
  }
  const repair = open && !holdGold && (
    <Repair
      ticket={p}
      phases={phases}
      readable={readable}
      project={project}
      action={action}
      busy={busy}
      feedback={feedback}
    />
  )
  const fold = hasPreview(p) && four && tasks.some((t) => t.state === 'blocked')
  const inspect = (role: string) => {
    setJump({ role })
    show(true)
  }
  return (
    <div className="cc-desk" data-open={side} data-flow={four ? '4' : 'legacy'}>
      <section className="cc-room" aria-label={msgText('workshop.chatWithAgent')}>
        <header className="cc-head">
          <div className="cc-name">
            <h2 title={$t(p.name)}>
              {p.seat && (
                <span className="cc-slot" title={msgText('workshop.fixedAcrossProcesses')}>
                  {$t(p.seat.slot)} {msgText('workshop.workspace')}
                </span>
              )}
              {$t(p.name)}
            </h2>
            <div className="cw-line">
              <small data-status={p.state}>
                <i />
                {$t(
                  work || (p.state === 'running' ? msgText('workshop.waitingForWorkspace') : status[p.state]),
                )}
              </small>
              <span>{$t(p.model)}</span>
              {p.rev > 0 && <span>r{$t(p.rev)}</span>}
            </div>
          </div>
          <div className="cw-actions">
            {p.id && (
              <a
                href={project(p.id, 'bom')}
                title={msgText('workshop.openTheStudioSComponentLabeling')}
                className="cc-wide"
              >
                <ScanLine />
                {msgText('workshop.componentLabeling')}
              </a>
            )}
            {!single && p.atlas && (
              <a
                href={'#' + p.id}
                title={msgText('workshop.inAtlasRSeeStepsForIndependent', p.atlas.revision)}
              >
                <ArrowUpRight />
                {msgText('workshop.checkAtlas')}
              </a>
            )}
            {!hasPreview(p) && <StageButton {...{ p, action, busy }} />}
            {live && (
              <a className="cw-primary" href={live} aria-label={msgText('shell.livePreview')}>
                <Radio />
                <span>{msgText('shell.livePreview')}</span>
              </a>
            )}
            {p.state === 'review' && (
              <a
                href={project(p.id, 'review')}
                className="wf-inspect"
                aria-label={msgText('workshop.acceptanceComparison')}
                title={msgText('workshop.acceptanceComparison')}
              >
                <ShieldCheck />
                <span>{msgText('workshop.acceptanceComparison')}</span>
              </a>
            )}
            <button
              type="button"
              onClick={() => {
                setJump(null)
                show(!side)
              }}
              aria-expanded={side}
              title={msgText('workshop.processProgressAndExecutionRecords')}
              className="cc-show"
            >
              <SlidersHorizontal />
              {msgText('workshop.processStep')}
              {four && <span>{$t(done)}/4</span>}
            </button>
          </div>
        </header>
        {four && <Steps p={p} phases={phases} jump={inspect} />}
        {four && p.standard && <Structure p={p} feedback={feedback} project={project} />}
        <Delivery p={p} project={project} />
        {!four && <Inspection key={p.key} {...{ p, phases, live, project }} />}
        {!four && <AssemblyEvidence key={'assembly-' + p.key} {...{ p, live, project }} />}
        <Chat
          p={p}
          replyTo={replyTo}
          phases={phases}
          busy={busy}
          action={action}
          live={live}
          refresh={refresh}
          notice={
            <>
              {repair && fold
                ? $t(
                    <details
                      className="wf-repair"
                      onToggle={(e) => {
                        if (e.currentTarget.open) e.currentTarget.scrollIntoView({ block: 'nearest' })
                      }}
                    >
                      <summary>
                        <ChevronRight />
                        <b>{msgText('workshop.addCluesOrRetry')}</b>
                        <span>
                          {$t(
                            tasks
                              .filter((t) => t.state === 'blocked')
                              .map((t) => phases[t.role]?.label)
                              .filter(Boolean)
                              .join('、'),
                          )}
                        </span>
                      </summary>
                      {$t(repair)}
                    </details>,
                  )
                : $t(repair)}
              {!four && p.donor && <Reference p={p} />}
            </>
          }
          activity={
            <div className="cc-current" data-state={p.state}>
              {running.length > 0 ? (
                <LoaderCircle className="cw-spin" />
              ) : open ? (
                <CircleAlert />
              ) : (
                <Activity />
              )}
              <span title={$t(notice)}>
                {$t(open && !four && p.donor ? reasonFor(p, phases, usage) : notice)}
              </span>
              {active ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => action('pause')}
                  title={msgText('workshop.pauseCurrentWorkOrder')}
                >
                  <Pause />
                  {msgText('shell.pause')}
                </button>
              ) : open ? (
                <button disabled={busy} onClick={() => action('resume')}>
                  <Play />
                  {p.state === 'blocked' ? msgText('workshop.reverify') : msgText('shell.resume')}
                </button>
              ) : null}
            </div>
          }
        />
      </section>
      {side && (
        <>
          <button
            className="cc-shade"
            aria-label={msgText('workshop.collapseProcessDrawer')}
            onClick={() => show(false)}
          />
          <aside className="cc-side" aria-label={msgText('workshop.assemblyProcess')}>
            <header>
              <h3>{msgText('workshop.workOrderDetails')}</h3>
              <button
                type="button"
                onClick={() => show(false)}
                aria-label={msgText('workshop.collapseProcess')}
              >
                <X />
              </button>
            </header>
            <div className="cc-information">
              <div className="cw-actions">
                {p.id && (
                  <>
                    <a href={project(p.id, 'sources')}>
                      <FileSearch />
                      {msgText('workshop.evidenceLibrary')}
                    </a>
                    <a href={project(p.id, 'bom')}>
                      <ScanLine />
                      {msgText('workshop.componentLabeling')}
                    </a>
                    <a href={project(p.id, 'model')}>
                      <Box />
                      {msgText('workshop.model')}
                    </a>
                  </>
                )}
                {p.state === 'review' && (
                  <a href={project(p.id, 'release')}>
                    <ShieldCheck />
                    {msgText('workshop.signOff')}
                  </a>
                )}
                {active ? (
                  <button disabled={busy} onClick={() => action('pause')}>
                    <Pause />
                    {msgText('shell.pause')}
                  </button>
                ) : (
                  open && (
                    <button disabled={busy} onClick={() => action('resume')}>
                      <Play />
                      {p.state === 'blocked'
                        ? msgText('workshop.reVerifyEntireOrder')
                        : msgText('workshop.continueMaking')}
                    </button>
                  )
                )}
                {p.state === 'paused' && (
                  <button disabled={busy} onClick={() => (armed ? action('cancel') : arm(true))}>
                    <Square />
                    {armed ? msgText('workshop.confirmCancel') : msgText('workshop.cancelTask')}
                  </button>
                )}
              </div>
              <StageHistory p={p} />
              <div className="cw-steps">
                {(!open || holdGold) && (
                  <Repair
                    ticket={p}
                    phases={phases}
                    readable={readable}
                    project={project}
                    action={action}
                    busy={busy}
                    feedback={feedback}
                  />
                )}
                {[...special, ...standard].map((t) => {
                  const info = phases[t.role]
                  return (
                    info && (
                      <Stage
                        key={t.role}
                        phases={phases}
                        task={t}
                        role={t.role}
                        info={info}
                        ticket={p}
                        jump={jump}
                        feedback={feedback}
                      />
                    )
                  )
                })}
              </div>
              <details className="cc-records">
                <summary>
                  {msgText('workshop.executionLog')} {$t(p.workers ?? running.length)}{' '}
                  {msgText('workshop.oneThreadRunning')}
                </summary>
                {log.map((e) => (
                  <div key={e.seq}>
                    <time>{$t(clock(e.at))}</time>
                    {$t(readable(e.note))}
                  </div>
                ))}
              </details>
              <details className="cc-records">
                <summary>{msgText('workshop.operationAndUsage')}</summary>
                <p>
                  {$t(p.model)} {msgText('workshop.chatgptLogin')}
                  <br />
                  {msgText('workshop.workspaceHasStarted')} {$t(tasks.reduce((x, t) => x + t.attempts, 0))}{' '}
                  {msgText('workshop.wheelCumulativeOutput')} {(p.usage.output || 0).toLocaleString()}{' '}
                  {msgText('workshop.tokensDialogInputAndCacheAreAdditional')}
                </p>
              </details>
            </div>
          </aside>
        </>
      )}
    </div>
  )
}
export default function Crew({
  selected,
  notifyProjects,
  back,
}: {
  selected: string
  notifyProjects: (id?: string) => void
  back: () => void
}) {
  const [catalog, list] = useState<Catalog | null>(null),
    [ticket, detail] = useState<Ticket | null>(null),
    [query, edit] = useState(''),
    [err, warn] = useState(''),
    [busy, lock] = useState(false),
    [stamp, update] = useState(0)
  const input = useRef<HTMLInputElement>(null),
    active = useVisible(),
    selection = useRef(selected)
  selection.current = selected
  const [nav, toggle] = useState(false)
  const [filter, filterBy] = useState('all'),
    [term, find] = useState('')
  const [draft, newItem] = useState(false)
  const [loadIssue, loadFailed] = useState('')
  const retry = () => {
    warn('')
    loadFailed('')
    update((n) => n + 1)
  }
  useEffect(() => {
    toggle(false)
  }, [selected])

  useEffect(() => {
    if (!active) return
    let received = false
    let pending = false,
      last = '',
      seq = 0
    const ctl = new AbortController(),
      events = new EventSource('/api/crew/events')
    async function refresh() {
      const i = ++seq
      try {
        const batch = await get<Catalog>('crew?desk=1', ctl.signal)
        if (batch.skillOnly && batch.team) {
          if (ctl.signal.aborted || i !== seq) return
          received = true
          loadFailed('')
          list(batch)
          detail(null)
          warn('')
          notifyProjects?.(activeSlot(batch.team, selection.current)?.id)
          return
        }
        const to = selection.current || last || batch.orders[0]?.key
        const data = to ? await get<Ticket>('crew/' + to, ctl.signal) : null
        if (ctl.signal.aborted || i !== seq) return
        received = true
        loadFailed('')
        list(batch)
        detail(data)
        warn((v) => (v.startsWith('正在重新') ? '' : v))
        if (to) last = to
        notifyProjects?.(data?.id)
      } catch (caughtReason) {
        const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
        if (!ctl.signal.aborted && i === seq) {
          if (!received) loadFailed(e.message)
          else warn(e.message)
        }
      }
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    events.onmessage = () => {
      if (!pending) {
        pending = true
        timer = setTimeout(() => {
          pending = false
          refresh()
        }, 360)
      }
    }
    events.onerror = () => warn('正在重新连接工坊，已保存的任务会保留。')
    events.onopen = () => warn((v) => (v.startsWith('正在重新') ? '' : v))
    refresh()
    return () => {
      ctl.abort()
      events.close()
      clearTimeout(timer)
    }
  }, [selected, stamp, active])
  async function send(op: string, p: object = {}) {
    if (busy || (op && !ticket)) return false
    lock(true)
    warn('')
    try {
      const result = await post<{ key: string }>(
        'crew' + (op && ticket ? '/' + ticket.key + '/' + op : ''),
        p,
      )
      if (!op) {
        filterBy('all')
        find('')
        location.hash = crewLink(result.key)
        edit('')
        newItem(false)
        toggle(false)
      }
      update((n) => n + 1)
      return true
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      warn(e.message)
      return false
    } finally {
      lock(false)
    }
  }
  const rows = [...(catalog?.orders || [])].sort(
    (a, b) =>
      (a.reserved || (!a.draining && a.seat?.slot) || 99) -
        (b.reserved || (!b.draining && b.seat?.slot) || 99) ||
      Number(['running', 'queued'].includes(b.state)) - Number(['running', 'queued'].includes(a.state)) ||
      (['running', 'queued'].includes(a.state)
        ? (a.renewal?.priority || 0) - (b.renewal?.priority || 0) || a.created.localeCompare(b.created)
        : b.created.localeCompare(a.created)) ||
      a.key.localeCompare(b.key),
  )
  const subset = rows.filter(queueFilter[filter]?.[1] ?? (() => true)).filter((row) =>
    term
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .every((t) => (row.name + ' ' + row.id + ' ' + (row.renewal?.form || '')).toLowerCase().includes(t)),
  )
  const used = rows.reduce((v, r) => v + (r.workers ?? r.running.length), 0)
  const usage = { count: used, max: catalog?.capacity, fixed: catalog?.seatCapacity }
  if (!catalog)
    return (
      <div className="fatal">
        {loadIssue ? (
          <>
            <CircleAlert />
            <h2>{msgText('workshop.modelingQueueLoadFailed')}</h2>
            <p role="alert">{$t(loadIssue)}</p>
            <Button kind="primary" icon={RotateCw} onClick={retry}>
              {msgText('atlas.reload')}
            </Button>
          </>
        ) : (
          <Spinner>{msgText('workshop.readingModelingQueue')}</Spinner>
        )}
        <Button kind="plain" icon={ArrowLeft} onClick={back}>
          {msgText('workshop.projectDirectory')}
        </Button>
      </div>
    )
  if (catalog.skillOnly && catalog.team)
    return (
      <SkillDesk
        team={catalog.team}
        back={back}
        error={loadIssue || err}
        retry={retry}
        selected={selected}
        link={crewLink}
        project={project}
        single={single}
      />
    )
  return (
    <div className="crew cc-layout" data-nav={nav} data-new={draft || !rows.length}>
      <header className="cw-top">
        <button
          className="cc-navButton"
          aria-label={msgText('workshop.openWorkOrderList')}
          onClick={() => toggle(!nav)}
        >
          <Workflow />
          {msgText('workshop.workOrder')}
        </button>
        <button type="button" className="cw-back" onClick={back}>
          <ArrowLeft />
          {msgText('workshop.projectDirectory')}
        </button>
        <div className="cw-main">
          <h1>{msgText('workshop.autoModeling')}</h1>
          <button
            className="cc-new"
            onClick={() => {
              newItem(!draft)
              requestAnimationFrame(() => input.current?.focus())
            }}
          >
            {draft ? <X /> : <Boxes />}
            {draft ? msgText('workshop.cancel') : msgText('workshop.new')}
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (query.trim()) send('', { query: query.trim() })
            }}
          >
            <Search />
            <input
              type="text"
              name="product"
              aria-label={msgText('workshop.productName')}
              ref={input}
              minLength={2}
              maxLength={210}
              value={query}
              onChange={(e) => edit(e.target.value)}
              placeholder={msgText('workshop.enterProductNameSuchAsRogCrosshair')}
              autoComplete="off"
            />
            <button className="cw-primary" disabled={busy || query.trim().length < 2}>
              {msgText('workshop.startBuilding')}
              <ArrowRight />
            </button>
          </form>
        </div>
        <div className="cw-meter">
          <SeatPicker {...{ catalog, rows, used }} refresh={() => update((n) => n + 1)} />
          <small>{msgText('workshop.useCurrentChatgptQuotaDeliverableApprovedBy')}</small>
        </div>
      </header>
      <ErrorBar error={loadIssue || err} />
      <div className="cw-grid">
        {nav && (
          <button
            className="cc-navShade"
            aria-label={msgText('workshop.closeWorkOrderList')}
            onClick={() => toggle(false)}
          />
        )}
        <nav className="cw-list" aria-label={msgText('workshop.modelingWorkOrder')}>
          <h3>
            <MessagesSquare />
            {msgText('workshop.taskChat')}{' '}
            <SeatPicker {...{ catalog, rows, used }} compact refresh={() => update((n) => n + 1)} />
            <span>{subset.length === rows.length ? rows.length : subset.length + ' / ' + rows.length}</span>
          </h3>
          <div className="cc-find">
            <label>
              <Search />
              <input
                type="search"
                aria-label={msgText('workshop.searchWorkOrder')}
                value={term}
                onChange={(e) => find(e.target.value)}
                placeholder={msgText('workshop.searchModelOrNumber')}
              />
            </label>
            <select
              aria-label={msgText('workshop.filterModelingWorkOrders')}
              value={filter}
              onChange={(e) => filterBy(e.target.value)}
            >
              {Object.entries(queueFilter).map(([k, [label, match]]) => (
                <option key={k} value={k}>
                  {$t(label)} · {rows.filter(match).length}
                </option>
              ))}
            </select>
          </div>
          {!!rows.length && !subset.length && (
            <button
              className="cc-clear"
              onClick={() => {
                find('')
                filterBy('all')
              }}
            >
              {msgText('workshop.noMatchingWorkOrderClearFilters')}
            </button>
          )}
          {subset.map((row) => (
            <a
              onClick={() => toggle(false)}
              href={crewLink(row.key)}
              key={row.key}
              aria-current={row.key === (selected || ticket?.key) ? 'page' : undefined}
            >
              <b>
                {row.reserved ? (
                  <span
                    className="cc-slot"
                    title={
                      row.pending
                        ? msgText('workshop.pendingHandover')
                        : msgText('workshop.specifiedRetainWorkspaceDuringEvidenceSupplementation')
                    }
                    aria-label={msgText('workshop.assignedToStation', row.reserved)}
                  >
                    {$t(String(row.reserved).padStart(2, '0'))}
                    <Pin size={10} strokeWidth={2} />
                  </span>
                ) : (
                  row.seat &&
                  !row.draining && (
                    <span
                      className="cc-slot"
                      title={msgText('workshop.reservedSince', clock(row.seat.since))}
                      aria-label={msgText('phrases.workspace', row.seat.slot)}
                    >
                      {$t(String(row.seat.slot).padStart(2, '0'))}
                    </span>
                  )
                )}
                {$t(row.name)}
              </b>
              <div className="cw-line">
                <small data-status={row.state}>
                  <i />
                  {['running', 'queued'].includes(row.state) && !row.running.length
                    ? row.pending
                      ? msgText('workshop.waitingForHandover')
                      : row.seat
                        ? msgText('workshop.keepChinese')
                        : msgText('workshop.toBeFilled')
                    : $t(status[row.state])}
                </small>
                {queueProgress(row) && <span>{$t(queueProgress(row))}</span>}
                {tier(row) ? (
                  <span className="cc-available" title={$t(row.delivery?.scope)}>
                    {$t(tier(row))} ·{' '}
                    {needsReview(row)
                      ? msgText('workshop.pendingReview4')
                      : msgText('workshop.previewAvailable')}
                  </span>
                ) : row.atlas ? (
                  <span
                    className="cc-available"
                    title={msgText('workshop.photoReconstructionR2', row.atlas.revision)}
                  >
                    {msgText('workshop.published')}
                  </span>
                ) : (
                  row.delivery && (
                    <span className="cc-available">
                      {row.delivery.hash
                        ? msgText('workshop.stagedModel')
                        : msgText('workshop.existingRecords')}
                    </span>
                  )
                )}
              </div>
              {row.standard?.open && row.state === 'review' ? (
                <small className="wf-missing" title={$t(row.standard.priority.join('、'))}>
                  {msgText('workshop.structurePendingReview')} {$t(row.standard.open)}{' '}
                  {msgText('workshop.item2')} {$t(row.standard.priority.slice(0, 2).join('、'))}
                </small>
              ) : (
                <small title={$t(reasonFor(row, catalog.phases, usage))}>
                  {$t(reasonFor(row, catalog.phases, usage))}
                </small>
              )}
            </a>
          ))}
          {!rows.length && <p>{msgText('workshop.enterANameAndTheWorkOrder')}</p>}
        </nav>
        {ticket && (!selected || ticket.key === selected) ? (
          <Detail
            refresh={() => update((n) => n + 1)}
            key={ticket.key}
            usage={usage}
            ticket={ticket}
            phases={catalog.phases}
            action={send}
            busy={busy}
          />
        ) : (
          <div className="cw-empty">
            <Boxes />
            <h2>
              {catalog && !rows.length
                ? msgText('workshop.startWithAProductName')
                : msgText('workshop.readingWorkOrder')}
            </h2>
            {catalog && !rows.length && (
              <>
                <p>{msgText('workshop.theStudioCollectsDataAndDimensionsAligns')}</p>
                <button className="cw-primary" onClick={() => input.current?.focus()}>
                  {msgText('workshop.enterProductName')}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
