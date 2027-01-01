import type {
  Phases,
  ChatItem,
  FeedbackResult,
  Ticket,
  Reply,
  TimelineItem,
  MessagePage,
  CrewAction,
  DifferenceRequest,
} from './crewTypes.ts'
import { $t, msgText, getLocale } from '@partscope/i18n'
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Box,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  FileImage,
  ImagePlus,
  LoaderCircle,
  MessagesSquare,
  RotateCw,
  Square,
  Workflow,
  X,
} from 'lucide-react'
import { get, post } from './api'
import { fourStep, preferredRole, recipients } from './crewWorkflow.ts'
import { createPortal } from 'react-dom'
import { mergeAlerts, failureStatus } from './MessageStatus.ts'
const ChangeViewer = React.lazy(() => import('./ChangeViewer'))
const supported = /^image\/(png|jpeg|webp)$/
const clock = (at: string) =>
  new Date(at).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit', hour12: false })
const stamp = (at: string) => new Date(at).toLocaleString(getLocale(), { hour12: false })
const label = (phases: Phases, r: string | undefined) => (r && phases[r]?.label) || '工坊助手'
type Draft = { note: string; images: File[] }
type Photo = { src: string; point?: [number, number] }
type Preview = (image: Photo) => void
type HistoryPage = {
  events: TimelineItem[]
  chat: ChatItem[]
  eventsBefore?: number
  messagesBefore?: number
}
type ThreadEntry = Pick<TimelineItem, 'id' | 'at' | 'kind' | 'text' | 'detail' | 'legacyRole'> & {
  seq?: number
  role?: string
  by?: string
  m?: ChatItem
  guide?: ChatItem
  f?: Ticket['feedback'][number]
}
type ThreadActions = { p: Ticket; phases: Phases; action: CrewAction; busy: boolean }
type MessageProps = ThreadActions & { entry: ThreadEntry; live: string | null }
type SendRequest = { target: string; mode: string; restart: boolean }
type ComposeProps = ThreadActions & {
  replyTo: Reply | null
  ship: (request: SendRequest) => Promise<void>
  note: string
  edit: React.Dispatch<React.SetStateAction<string>>
  images: File[]
  files: (values: File[]) => void
  remove: (index: number) => void
  preview: Preview
  input: React.RefObject<HTMLTextAreaElement | null>
  warning: string
}
const draftCache = new Map<string, Draft>()
const remember = (key: string, value: Draft) => {
  draftCache.delete(key)
  if (value.note || value.images?.length) draftCache.set(key, value)
  if (draftCache.size > 10) {
    const first = draftCache.keys().next()
    if (!first.done) draftCache.delete(first.value)
  }
}
function inline(s: string) {
  return s
    .split(/(\*\*[^*\n]+\*\*|\x60[^\x60]+\x60|\[[^\]]+\]\([^)\n]+\)|https:\/\/[^\s\]）)。，、]+)/)
    .map((bit, i) => {
      if (bit.startsWith('**') && bit.endsWith('**')) return <b key={i}>{$t(bit.slice(2, -2))}</b>
      if (bit.startsWith('\x60') && bit.endsWith('\x60')) return <code key={i}>{$t(bit.slice(1, -1))}</code>
      const a = bit.match(/^\[([^\]]+)\]\((.+)\)$/)
      const url = a?.[2] ?? bit
      if (/^https:\/\/[^\s]+$/.test(url))
        return (
          <a key={i} href={url} target="_blank" rel="noopener noreferrer">
            {$t(a?.[1] || bit)}
            <ArrowUpRight />
          </a>
        )
      return a ? a[1] : bit
    })
}
const Markdown = React.memo(function Markdown({ text }: { text: string }) {
  const lines = String(text || '')
    .replace(/\r/g, '')
    .trim()
    .split('\n')
  const result: React.ReactNode[] = []
  for (let i = 0; i < lines.length; i++) {
    const s = lines[i]?.trim()
    if (!s) continue
    if (s[0] === '|' && lines[i + 1]?.match(/^\s*\|[-:\s|]+\|\s*$/)) {
      const rows = [s]
      i++
      while (i + 1 < lines.length) {
        const next = lines[i + 1]?.trim()
        if (!next?.startsWith('|')) break
        rows.push(next)
        i++
      }
      result.push(
        <div className="cc-table" key={i}>
          <table>
            <tbody>
              {rows.map((row, j) => (
                <tr key={j}>
                  {row
                    .replace(/^\||\|$/g, '')
                    .split('|')
                    .map((v, k) => (
                      <td key={k}>{$t(inline(v.trim()))}</td>
                    ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      )
    } else if (s.startsWith('#')) result.push(<strong key={i}>{$t(inline(s.replace(/^#+\s*/, '')))}</strong>)
    else result.push(<p key={i}>{$t(inline(s.replace(/^[-*] /, '• ')))}</p>)
  }
  return result
})
function Response({ text, short = false }: { text: string; short?: boolean }) {
  const [full, expand] = useState(false)
  const long = short && text?.length > 460
  const body = long && !full ? text.slice(0, 384).replace(/\n[^\n]*$/, '') + '…' : text
  return (
    <div className="cc-copy">
      <Markdown text={body} />
      {long && (
        <button type="button" className="cc-small" onClick={() => expand(!full)}>
          {full ? msgText('workshop.collapseDetails') : msgText('workshop.viewCompleteReport')}
          <ChevronDown />
        </button>
      )}
    </div>
  )
}
function Thumb({
  file,
  index,
  remove,
  preview,
}: {
  file: File
  index: number
  remove: () => void
  preview: Preview
}) {
  const [src, set] = useState<string | undefined>()
  useEffect(() => {
    const u = URL.createObjectURL(file)
    set(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return (
    <div className="cc-chip">
      <button
        type="button"
        className="cc-open"
        title={msgText('workshop.viewImage2', index + 1)}
        onClick={() => src && preview({ src })}
      >
        <img alt={msgText('workshop.attachment', index + 1)} src={src} />
      </button>
      <button type="button" aria-label={msgText('workshop.removeImage2', index + 1)} onClick={remove}>
        <X />
      </button>
    </div>
  )
}
function CameraArt({
  src,
  point,
  preview,
  width,
  height,
}: Photo & { width?: number; height?: number; preview: Preview }) {
  return (
    <button
      type="button"
      className="cw-attachment"
      aria-label={msgText('workshop.viewOriginalImage')}
      onClick={() => preview({ src, point })}
    >
      <img
        width={width}
        height={height}
        src={src}
        loading="lazy"
        alt={msgText('workshop.dialogueWithImage')}
      />
      {point && <i style={{ left: point[0] * 100 + '%', top: point[1] * 100 + '%' }} />}
    </button>
  )
}
function PictureViewer({ photo, close }: { photo: Photo | null; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    if (photo && !el.open) el.showModal()
    if (!photo && el.open) el.close()
  }, [photo])
  return (
    <dialog
      ref={ref}
      className="cc-viewer"
      onClose={close}
      onClick={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <button
        className="cc-close"
        type="button"
        aria-label={msgText('workshop.closeLargeImage')}
        onClick={close}
      >
        <X />
      </button>
      {photo && (
        <div className="cw-attachment">
          <img alt={msgText('workshop.viewOriginalImageInConversation')} src={photo.src} />
          {photo.point && <i style={{ left: photo.point[0] * 100 + '%', top: photo.point[1] * 100 + '%' }} />}
        </div>
      )}
    </dialog>
  )
}
function Receipt({ m, p, phases, action, busy }: ThreadActions & { m: ChatItem }) {
  const [arm, set] = useState(false)
  const t = p.tasks[m.route]
  const state = m.delivery
  const held =
    state === 'confirm' ||
    (state === 'queued' &&
      (!['running', 'queued'].includes(p.state) || !['running', 'queued'].includes(t?.state ?? '')))
  const prior =
    state === 'queued' && t?.state === 'queued'
      ? Object.values(p.tasks)
          .filter((v) => v.state === 'running' && v.role !== m.route)
          .map((v) => label(phases, v.role))
      : []
  const progress: Record<string, string> = {
    queued: prior.length ? '排队中 · ' + prior.join('、') + '进行中' : '待工位接收',
    sent: '工位已接收',
    checked: '该轮完成，待复验',
    withdrawn: '已撤回',
  }
  const text = held ? '等待确认' : progress[state]
  if (!state) return null
  return (
    <div className="cc-receipt" data-status={held ? 'held' : state}>
      {state === 'sent' || state === 'checked' ? <CheckCheck /> : <Workflow />}
      <span>
        {$t(label(phases, m.route))} · {$t(text)}
        {$t(m.receipt ? ' · ' + clock(m.receipt) : '')}
      </span>
      {held && t && !['signed', 'cancelled'].includes(p.state) && (
        <button
          type="button"
          className="cc-small"
          disabled={busy}
          onClick={() => (arm ? action('confirm', { id: m.id }) : set(true))}
        >
          {arm
            ? msgText('workshop.confirmToRestartThisProcessAndSubsequent')
            : msgText('workshop.startOverFromHere')}
        </button>
      )}
      {['queued', 'confirm'].includes(state) && (
        <button
          type="button"
          className="cc-small"
          disabled={busy}
          onClick={() => action('withdraw', { id: m.id })}
        >
          {msgText('workshop.withdrawAssigned')}
        </button>
      )}
    </div>
  )
}
const reviewSteps: Record<string, string> = {
  collect: '补充资料与尺寸',
  layout: '复查配准与标注',
  build: '修改模型',
  deliver: '复查交付',
  teardown: '补实物图',
  model: '修改模型',
  annotate: '复查标注',
  stock: '复核公共件',
}
function CheckResult({
  value: r,
  live,
  job,
  title: product,
}: {
  value?: FeedbackResult
  live: string | null
  job: string
  title: string
}) {
  const [diff, compare] = useState<DifferenceRequest | null>(null)
  if (!r) return null
  const { baseline, asset } = r
  const link = (t: FeedbackResult['expected'][number]) => {
    const seq = t.seq || r.seq
    const anchor = t.saved
      ? '&source=saved&frame=' + t.asset
      : seq
        ? '&step=' + seq + '&frame=' + (t.asset || r.asset)
        : ''
    return live && t.triangles
      ? live +
          '/part/' +
          encodeURIComponent(t.id) +
          '?view=' +
          (t.id === 'IO_SHIELD' ? 'pull' : 'detail') +
          anchor
      : undefined
  }
  const current = r.reviewIssues?.some((v) => !v.older)
  const title =
    r.status === 'unseated'
      ? '装配错位 · 待返修'
      : r.status === 'partial'
        ? '分件预览 · 待整机复验'
        : r.status === 'verified' && !r.reviewIssues?.length
          ? '逐项复验通过'
          : r.status === 'missing'
            ? '仍有缺件'
            : r.status === 'preview'
              ? '预览已更新 · 待复验'
              : current
                ? '验收已退回'
                : r.reviewIssues?.length
                  ? '已有新版 · 待复验'
                  : r.status === 'pending'
                    ? '检入版待复验'
                    : '等待装配'
  return (
    <section
      className="cc-checked"
      data-state={r.status}
      aria-label={msgText('workshop.thisSuggestionReview')}
    >
      <header>
        <b>{$t(title)}</b>
        {r.asset && (
          <span title={$t(r.asset)}>
            {r.seq ? msgText('phrases.preview', r.seq) : msgText('workshop.checkInR2', r.rev)}
          </span>
        )}
      </header>
      {r.position && <p className="cc-warning">{$t(r.position)}</p>}
      {r.relay && (
        <details className="cc-relay">
          <summary title={$t(stamp(r.relay.received))}>
            {msgText('workshop.originalMessageHasBeenPassedOnModeling')} {$t(clock(r.relay.received))}{' '}
            {msgText('workshop.receive')}
          </summary>
          <small>{msgText('workshop.thisReceiptRecordsTheDeliveryTimeThe')}</small>
          {r.relay.followup && (
            <p>
              <time title={$t(stamp(r.relay.followup.at))}>{$t(clock(r.relay.followup.at))}</time>　
              {$t(r.relay.followup.text)}
            </p>
          )}
        </details>
      )}
      {r.expected.map((t) => {
        const seq = t.seq || r.seq
        const position = t.saved
          ? msgText('workshop.checkInR2', r.rev)
          : seq
            ? msgText('phrases.frame', seq)
            : msgText('workshop.thereIsAPhysicalEntity')
        const href = link(t)
        const text = (
          <>
            <span>{$t(t.label)}</span>
            {t.triangles ? (
              <small title={msgText('workshop.readEffectiveSceneFromCurrentGlb')}>
                {$t(position)} · {t.triangles.toLocaleString()} {msgText('workshop.surface')}
              </small>
            ) : (
              <em>
                {r.seq ? msgText('workshop.thisFrameDoesNotInclude') : msgText('workshop.noEntityDetected')}
              </em>
            )}
          </>
        )
        return href ? (
          <a key={t.id} href={href} title={msgText('phrases.viewCloseUp', t.label)}>
            {$t(text)}
            <ArrowUpRight size={14} />
          </a>
        ) : (
          <div key={t.id}>{$t(text)}</div>
        )
      })}
      {baseline && asset && live && (
        <button
          type="button"
          className="cc-showdiff"
          aria-haspopup="dialog"
          onClick={() =>
            compare({
              ...r,
              asset,
              baseline,
              links: Object.fromEntries(r.expected.map((t) => [t.id, link(t)])),
            })
          }
        >
          <Box />
          {msgText('workshop.feedbackBeforeAndAfterComparison')}{' '}
          <small>
            r{$t(baseline.rev)} → {r.seq ? msgText('phrases.frame', r.seq) : $t('r' + r.rev)}
          </small>
        </button>
      )}
      {$t(
        diff &&
          createPortal(
            <React.Suspense fallback={null}>
              <ChangeViewer job={job} title={$t(product)} request={diff} close={() => compare(null)} />
            </React.Suspense>,
            document.body,
          ),
      )}
      {!!r.reviewIssues?.length && (
        <details className="cc-verdict">
          <summary>
            {msgText('atlas.view')} {r.reviewIssues.length} {msgText('workshop.itemReviewRecord')}
          </summary>
          {r.reviewIssues.map((v, i) => (
            <div key={v.at + '-' + i} data-older={v.older}>
              <header>
                <b>
                  {v.older ? msgText('workshop.oldVersionRecord') : msgText('workshop.thisVersionCheck')}
                  {$t(v.rev ? ' · r' + v.rev : '')}
                </b>
                <time title={$t(stamp(v.at))}>{$t(clock(v.at))}</time>
              </header>
              <small>
                {$t(r.expected.find((t) => t.id === v.part)?.label || v.part)}　·　
                {$t(reviewSteps[v.role] || msgText('workshop.reverify2'))}
              </small>
              <p>{$t(v.issue)}</p>
              {v.older && (
                <small>
                  {v.role === 'teardown' && v.unchanged
                    ? msgText('workshop.photoEvidenceRequiredForOriginalRecordIs')
                    : msgText('workshop.originalRecordsRetainedForIndependentVerificationIn')}
                </small>
              )}
            </div>
          ))}
        </details>
      )}
      {r.inspection && !r.reviewIssues?.length ? (
        <p>
          {$t(r.inspection.review)}
          <br />
          {$t(r.inspection.limits)}
        </p>
      ) : (
        r.expected.length > 0 && <small>{msgText('workshop.physicalCheckVerifiesOnlyThatPartsExist')}</small>
      )}
    </section>
  )
}
function Operator({ entry: e, p, phases, preview, busy, action, live }: MessageProps & { preview: Preview }) {
  const { m, f } = e
  const context = f?.context || m?.context
  return (
    <article className="cc-row cc-mine" data-msg={e.id} data-by="user">
      <div className="cc-bubble">
        {!!m?.media?.length && (
          <div className="cc-images">
            {m.media.map((v, i) => (
              <CameraArt
                key={i}
                {...v}
                src={'/api/crew/' + p.key + '/photo?item=' + m.id + '&index=' + i}
                preview={preview}
                point={i === 0 ? context?.point : undefined}
              />
            ))}
          </div>
        )}
        {context?.image && f?.id && (
          <div className="cc-images">
            <CameraArt
              src={'/api/crew/' + p.key + '/image?item=' + f.id}
              preview={preview}
              point={context.point}
            />
          </div>
        )}
        {context && (
          <small className="cw-annotation">
            r{$t(context.rev)} ·{' '}
            {context.seq ? msgText('phrases.frame', context.seq) : msgText('workshop.checkedIn')}
            {$t(context.part && ' · ' + context.part.label)}
          </small>
        )}
        {e.text && <p>{$t(e.text)}</p>}
      </div>
      <small className="cc-meta">
        <time title={$t(stamp(e.at))}>{$t(clock(e.at))}</time>
        {f && (
          <span>
            {$t(label(phases, f.role))} ·{' '}
            {f.reworkedAt
              ? msgText('workshop.processCompletedAwaitingReview')
              : f.sentAt
                ? msgText('workshop.alreadyAssignedToWorkspace')
                : f.id
                  ? msgText('workshop.recorded')
                  : msgText('workshop.historicalFeedback')}
          </span>
        )}
        {m && (
          <span>
            <Check />
            {msgText('workshop.sent')}
            {m.mode === 'ask'
              ? fourStep(p)
                ? ' ' + msgText('workshop.onlyChat')
                : ' ' + msgText('workshop.discussOnly')
              : m.target
                ? $t(' · ' + label(phases, m.target))
                : $t('')}
          </span>
        )}
      </small>
      {m && <Receipt p={p} m={m} phases={phases} busy={busy} action={action} />}
      <CheckResult
        live={live}
        job={p.key}
        title={$t(p.name || p.query)}
        value={p.responses?.find((v) =>
          m
            ? v.key === m.id
            : f &&
              ['model', 'build'].includes(f.role) &&
              v.kind === 'feedback' &&
              (f.id ? v.key === f.id : v.at === f.at),
        )}
      />
    </article>
  )
}
function Agent({ entry: e, phases, busy, action, live, p }: MessageProps) {
  const m = e.m,
    pending = m && ['queued', 'writing'].includes(m.state)
  if (e.kind === 'frame') {
    const seq = e.detail?.seq
    return (
      <div className="cc-frame">
        <Box />
        <span>
          {seq ? msgText('phrases.frame', seq) + '　' : $t('')}
          {$t(e.detail?.label || e.text)}
        </span>
        {live && (
          <a href={live}>
            {msgText('workshop.viewPreview')}
            <ArrowUpRight />
          </a>
        )}
      </div>
    )
  }
  const who = m
    ? '工坊助手'
    : e.by === 'supervisor'
      ? '制作协调'
      : e.by === 'legacy'
        ? '历史意见'
        : label(phases, e.legacyRole && phases[e.legacyRole] ? e.legacyRole : e.role)
  const { label: badge, past, alert, since } = failureStatus(p, e)
  if (past)
    return (
      <details className="cc-history" data-kind={e.kind}>
        <summary>
          <ChevronRight />
          <b>{$t(who)}</b>
          <time title={$t(stamp(e.at))}>{$t(clock(e.at))}</time>
          <span>
            {$t(badge)}
            {$t(since ? '　' + clock(since) : '')}
          </span>
        </summary>
        <div>
          <small>{msgText('workshop.thePreviousRecord')}</small>
          <Response text={e.text} short />
        </div>
      </details>
    )
  return (
    <article className={'cc-row cc-agent' + (alert ? ' cc-alert' : '')} data-kind={e.kind} data-by="agent">
      <div className="cc-title">
        <i>{pending ? <LoaderCircle className="cw-spin" /> : m ? <MessagesSquare /> : <Box />}</i>
        <b>{$t(who)}</b>
        <time title={$t(stamp(e.at))}>{$t(clock(e.at))}</time>
        {badge && <span>{$t(badge)}</span>}
        {e.kind === 'research' && <span>{msgText('workshop.specialEvidenceCollection')}</span>}
        {e.kind === 'finding' && <span>{msgText('workshop.evidenceSupplementResult')}</span>}
        {e.guide && (
          <span>
            {$t(label(phases, e.guide.route))} ·{' '}
            {e.guide.receipt
              ? msgText('workshop.received2', clock(e.guide.receipt))
              : msgText('workshop.inQueue2')}
          </span>
        )}
      </div>
      <Response text={e.text} short={!m} />
      {e.guide && (
        <CheckResult
          live={live}
          job={p.key}
          title={$t(p.name || p.query)}
          value={p.responses?.find((v) => v.kind === 'relay' && v.key === e.guide?.id)}
        />
      )}
      {pending && !e.text && (
        <div className="cc-thinking">
          {m.state === 'queued'
            ? msgText('workshop.waitingForThePreviousReply')
            : msgText('workshop.viewingWorkOrderAndMessages')}
          <i />
        </div>
      )}
      {m?.state === 'failed' && (
        <p className="cc-warning" role="alert">
          {$t(m.error)}
        </p>
      )}
      {m && ['failed', 'stopped'].includes(m.state) && (
        <button
          type="button"
          disabled={busy}
          className="cc-small"
          onClick={() => action('retryReply', { id: m.id })}
        >
          <RotateCw />
          {m.state === 'failed' ? msgText('workshop.replyAgain') : msgText('workshop.stoppedTryAgain')}
        </button>
      )}
    </article>
  )
}
function stitch(p: Ticket, previous: HistoryPage) {
  const all = new Map<string, ThreadEntry>()
  for (const e of [...previous.events, ...(p.timeline?.items || [])]) all.set(e.id, e)
  for (const [i, f] of (p.feedback || []).entries()) {
    if (f.chatId) continue
    const by = f.by || 'legacy',
      id = 'f-' + (f.id || i)
    all.set(id, { id, kind: 'feedback', by, at: f.at, text: f.note, f, role: f.role })
  }
  for (const m of [...previous.chat, ...(p.chat?.items || [])]) {
    if (m.mode === 'guide') {
      all.set(m.id, {
        id: m.id,
        at: m.at,
        by: 'supervisor',
        kind: 'guide',
        text: m.note.replace(/^工坊调度 · /, ''),
        guide: m,
      })
      continue
    }
    all.set(m.id, { id: m.id, at: m.at, by: 'user', kind: 'message', text: m.note, m })
    all.set('reply-' + m.id, {
      id: 'reply-' + m.id,
      at: m.finished || m.at,
      kind: 'reply',
      text: m.answer,
      m,
    })
  }
  return mergeAlerts([...all.values()].sort((a, b) => a.at.localeCompare(b.at)))
}
function Compose({
  p,
  phases,
  replyTo,
  ship,
  images,
  files,
  remove,
  preview,
  input,
  note,
  edit,
  busy,
  action,
  warning,
}: ComposeProps) {
  const [target, route] = useState(''),
    [mode, choose] = useState('auto')
  const pick = useRef<HTMLInputElement>(null)
  const active = ['running', 'queued'].includes(p.state)
  const options = recipients(p, phases)
  const closed = ['signed', 'cancelled'].includes(p.state)
  useEffect(() => {
    if (replyTo?.role && !closed) {
      route(replyTo.role)
      choose('edit')
      const extra = replyTo.note
      if (extra && note.length + extra.length < 4000) {
        edit((prev) => (prev.includes(extra) ? prev : [prev, extra].filter(Boolean).join('\n')))
      }
      input.current?.focus()
    }
  }, [replyTo])
  useEffect(() => {
    if (closed && mode === 'edit') choose('ask')
  }, [closed, mode])
  const to = options.find((t) => t.role === target)?.role || ''
  const pending = p.chat?.items?.find((m) => m.state === 'writing' || m.state === 'queued')
  const direct = mode === 'edit' && to && !closed
  const reopen = direct && (!active || !['running', 'queued'].includes(p.tasks[to]?.state ?? ''))
  const canSend = !busy && (note.trim() || images.length) && (mode !== 'edit' || (to && !closed))
  const submit = () => {
    if (canSend) ship({ target: to, mode, restart: !!reopen })
  }
  useLayoutEffect(() => {
    const el = input.current
    if (!el) return
    el.style.height = 'auto'
    el.style.height = Math.min(el.scrollHeight, 162) + 'px'
  }, [note])
  return (
    <div className="cc-bottom">
      {warning && (
        <div className="cc-warning" role="alert">
          {$t(warning)}
        </div>
      )}
      <form
        className="cc-compose"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {images.length > 0 && (
          <div className="cc-chips">
            {images.map((img, i) => (
              <Thumb file={img} key={i} index={i} preview={preview} remove={() => remove(i)} />
            ))}
          </div>
        )}
        <textarea
          rows={1}
          ref={input}
          maxLength={4000}
          placeholder={msgText('workshop.sendAMessageToTheAgentOr')}
          aria-label={msgText('workshop.sendMessageToModelingAgent')}
          value={note}
          onChange={(e) => edit(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
              e.preventDefault()
              submit()
            }
          }}
        />
        {direct && (
          <div className="cc-intent" data-reopen={!!reopen} role="status">
            <Workflow size={14} />
            <span>
              {$t(label(phases, to))}　
              {reopen
                ? msgText('workshop.sendThenImmediatelyReopenThisProcessAnd')
                : p.tasks[to]?.state === 'queued'
                  ? msgText('workshop.originalTextAndImagesQueueWithWork')
                  : msgText('workshop.sendTheOriginalMessageAndImageTo')}
            </span>
          </div>
        )}
        <footer>
          <input
            type="file"
            hidden
            ref={pick}
            multiple
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => {
              files([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className="cc-clip"
            aria-label={msgText('workshop.addImage')}
            title={msgText('workshop.addImagesOrSimplyPasteOrDrag')}
            onClick={() => pick.current?.click()}
          >
            <ImagePlus />
          </button>
          <label className="cc-select" title={msgText('workshop.specifyReceivingWorkspace')}>
            <select
              aria-label={msgText('workshop.receivingWorkspace')}
              value={to}
              onChange={(e) => {
                route(e.target.value)
                if (!e.target.value && mode === 'edit') choose('auto')
              }}
            >
              <option value="">
                {fourStep(p) ? msgText('workshop.noStepsSpecified') : msgText('workshop.autoAssign')}
              </option>
              {options.map((t) => (
                <option key={t.role} value={t.role}>
                  {$t(label(phases, t.role))}
                  {t.state === 'running'
                    ? ' ' + msgText('workshop.active')
                    : t.state === 'queued'
                      ? ' ' + msgText('workshop.inQueue3')
                      : $t('')}
                </option>
              ))}
            </select>
            <ChevronDown />
          </label>
          <label className="cc-select" title={msgText('workshop.onlyDiscussCasesThatWillNotBe')}>
            <select
              aria-label={msgText('workshop.messageIntent')}
              value={mode}
              onChange={(e) => {
                if (e.target.value === 'edit' && !to) {
                  const active = options.find((t) => t.state === 'running' || t.state === 'blocked')
                  const preferred = options.find((t) => t.role === preferredRole(p))
                  route(
                    (
                      (fourStep(p) ? active : null) ||
                      preferred ||
                      active ||
                      options.findLast((t) => /model/i.test(t.role)) ||
                      options.at(-1)
                    )?.role || '',
                  )
                }
                choose(e.target.value)
              }}
            >
              <option value="auto">
                {fourStep(p) ? msgText('workshop.autoAssign') : msgText('workshop.conversation')}
              </option>
              <option value="ask">
                {fourStep(p) ? msgText('workshop.onlyChat2') : msgText('workshop.discussOnly2')}
              </option>
              {options.length > 0 && !closed && (
                <option value="edit">
                  {fourStep(p) ? msgText('workshop.directedRework') : msgText('workshop.directAssignment')}
                </option>
              )}
            </select>
            <ChevronDown />
          </label>
          <small className="cc-hint">
            {mode === 'edit'
              ? fourStep(p)
                ? msgText('workshop.directedRework')
                : msgText('workshop.directAssignment')
              : mode === 'ask'
                ? msgText('workshop.onlyRespondDoNotModifyTheModel')
                : msgText('workshop.shiftEnterLineBreak')}
          </small>
          {pending && (
            <button
              type="button"
              disabled={busy}
              aria-label={msgText('workshop.stopResponding')}
              title={msgText('workshop.onlyStopDialogueResponse')}
              className="cc-stop"
              onClick={() => action('stopReply', { id: pending.id })}
            >
              <Square />
            </button>
          )}
          <button
            type="submit"
            className="cc-send"
            disabled={!canSend}
            aria-label={msgText('workshop.sendMessage')}
            title={msgText('workshop.pressEnter')}
          >
            {busy ? <LoaderCircle className="cw-spin" /> : <ArrowUp />}
          </button>
        </footer>
      </form>
    </div>
  )
}
export function Chat({
  p,
  phases,
  replyTo,
  live,
  action,
  busy,
  activity,
  refresh,
  notice,
}: ThreadActions & {
  replyTo: Reply | null
  live: string | null
  activity: React.ReactNode
  refresh: () => void
  notice: React.ReactNode
}) {
  const cache = draftCache.get(p.key)
  const [note, edit] = useState(cache?.note || ''),
    [images, set] = useState(cache?.images || []),
    [photo, view] = useState<Photo | null>(null)
  const [error, warn] = useState(''),
    [pending, send] = useState(false),
    [hover, drag] = useState(false)
  const [lookup, find] = useState(false)
  const [old, history] = useState<HistoryPage>({ chat: [], events: [] }),
    [loading, page] = useState(false),
    [away, detach] = useState(false)
  const thread = useRef<HTMLDivElement>(null),
    input = useRef<HTMLTextAreaElement>(null),
    locked = useRef(false),
    sticky = useRef(true),
    nonce = useRef<string | null>(null),
    prev = useRef<{ top: number; height: number } | null>(null)
  const items = useMemo(() => stitch(p, old), [p, old])
  const eventsBefore = old.eventsBefore ?? p.timeline?.before
  const messagesBefore = old.messagesBefore ?? p.chat?.before
  const more = eventsBefore || messagesBefore
  const own = items.filter((q) => q.by === 'user')
  const latest = own.at(-1)
  const toUser = (e: ThreadEntry) => {
    const el = thread.current?.querySelector('[data-msg="' + e.id + '"]')
    if (el) {
      sticky.current = false
      el.scrollIntoView({ block: 'center' })
      el.classList.add('cc-focus')
      setTimeout(() => el.classList.remove('cc-focus'), 2200)
    }
    find(false)
  }
  const bottom = () => {
    const el = thread.current
    if (el) el.scrollTop = el.scrollHeight
    sticky.current = true
    detach(false)
  }
  useLayoutEffect(() => {
    remember(p.key, { note, images })
    nonce.current = null
  }, [p.key, note, images])
  useLayoutEffect(() => {
    const el = thread.current
    if (!el) return
    if (prev.current) {
      el.scrollTop = prev.current.top + el.scrollHeight - prev.current.height
      prev.current = null
      return
    }
    if (sticky.current) bottom()
  }, [items, notice])
  useEffect(() => {
    const el = thread.current,
      redraw = () => {
        if (sticky.current) bottom()
      }
    if (!el) return
    el.addEventListener('load', redraw, true)
    const obs = new ResizeObserver(redraw)
    obs.observe(el)
    return () => {
      obs.disconnect()
      el.removeEventListener('load', redraw, true)
    }
  }, [])
  const append = (list: File[]) => {
    if (!list.length) return
    if (list.some((f) => !supported.test(f.type))) {
      warn('请使用 PNG、JPEG 或 WebP 图片。')
      return
    }
    const all = [...images, ...list]
    if (
      all.length > 6 ||
      all.some((f) => f.size > 12 * 1024 ** 2) ||
      all.reduce((s, f) => s + f.size, 0) > 24 * 1024 ** 2
    ) {
      warn('每条最多 6 张图片，每张不超过 12 MiB，总计不超过 24 MiB。')
      return
    }
    warn('')
    set(all)
    input.current?.focus()
  }
  async function ship({ target, mode, restart }: SendRequest) {
    if (locked.current || (!note.trim() && !images.length)) return
    locked.current = true
    send(true)
    warn('')
    if (!nonce.current) nonce.current = crypto.randomUUID()
    const key = p.key
    try {
      await post(
        'crew/' + key + '/chat',
        {
          target,
          mode,
          restart,
          nonce: nonce.current,
          note: note.trim(),
          lengths: images.map((f) => f.size),
        },
        images.length ? new Blob(images) : null,
      )
      if (draftCache.get(key)?.note === note && draftCache.get(key)?.images === images) draftCache.delete(key)
      edit((v) => (v === note ? '' : v))
      set((v) => (v === images ? [] : v))
      refresh()
      bottom()
      input.current?.focus()
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      warn(e.message)
    } finally {
      send(false)
      locked.current = false
    }
  }
  async function earlier() {
    if (loading) return
    page(true)
    try {
      const [a, b] = await Promise.all([
        eventsBefore
          ? get<MessagePage<TimelineItem>>('crew/' + p.key + '/timeline?before=' + eventsBefore)
          : null,
        messagesBefore
          ? get<MessagePage<ChatItem>>('crew/' + p.key + '/chat?before=' + messagesBefore)
          : null,
      ])
      const el = thread.current
      if (!el) return
      prev.current = { height: el.scrollHeight, top: el.scrollTop }
      history({
        events: [...(a?.items || []), ...old.events],
        chat: [...(b?.items || []), ...old.chat],
        eventsBefore: a?.before || 0,
        messagesBefore: b?.before || 0,
      })
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      warn(e.message)
    } finally {
      page(false)
    }
  }
  return (
    <div
      className="cc-chat"
      data-drop={hover}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          drag(true)
        }
      }}
      onDragLeave={(e) => {
        if (!(e.relatedTarget instanceof Node) || !e.currentTarget.contains(e.relatedTarget)) drag(false)
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return
        e.preventDefault()
        drag(false)
        append([...e.dataTransfer.files])
      }}
      onPaste={(e) => {
        const list = [...e.clipboardData.items]
          .filter((q) => q.kind === 'file')
          .map((q) => q.getAsFile())
          .filter((f) => f !== null)
        if (list.length) {
          e.preventDefault()
          append(list)
        }
      }}
    >
      {latest && (
        <div className="cc-question">
          <button
            type="button"
            className="cc-questionText"
            title={msgText('workshop.locatedToYourPreviousMessageISent')}
            onClick={() => toUser(latest)}
          >
            <MessagesSquare />
            <b>{msgText('workshop.recentComments')}</b>
            <span>{$t(latest.text || msgText('workshop.imageMessage'))}</span>
            <time>{$t(clock(latest.at))}</time>
          </button>
          <button
            type="button"
            className="cc-showMine"
            onClick={() => find(!lookup)}
            aria-expanded={lookup}
            title={msgText('workshop.viewMyMessages')}
          >
            {msgText('workshop.myMessages')} {own.length}
            <ChevronDown />
          </button>
          {lookup && (
            <div className="cc-myList">
              {[...own].reverse().map((e) => (
                <button type="button" onClick={() => toUser(e)} key={e.id}>
                  <time>{$t(clock(e.at))}</time>
                  <span>{$t(e.text || msgText('workshop.imageMessage'))}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div
        className="cc-scroll"
        ref={thread}
        role="log"
        aria-label={msgText('workshop.modelingDialog')}
        aria-live="off"
        onScroll={(e) => {
          const t = e.currentTarget
          sticky.current = t.scrollHeight - t.clientHeight - t.scrollTop < 64
          detach(!sticky.current)
        }}
      >
        <div className="cc-stream">
          {!!more && (
            <button type="button" className="cc-earlier" disabled={loading} onClick={earlier}>
              {loading ? msgText('workshop.reading') : msgText('workshop.viewEarlierMessages')}
            </button>
          )}
          {!more && (
            <div className="cc-opener">
              <MessagesSquare />
              <strong>{$t(p.name)}</strong>
              <span>
                {$t(stamp(p.created))} {msgText('workshop.startBuilding')}
              </span>
            </div>
          )}
          {items.map((e) =>
            e.by === 'user' ? (
              <Operator
                entry={e}
                p={p}
                live={live}
                phases={phases}
                preview={view}
                key={e.id}
                busy={busy}
                action={action}
              />
            ) : (
              <Agent entry={e} p={p} phases={phases} key={e.id} busy={busy} action={action} live={live} />
            ),
          )}
          {$t(notice)}
          {$t(activity)}
        </div>
      </div>
      {away && (
        <button
          className="cc-jump"
          type="button"
          onClick={bottom}
          title={msgText('workshop.goToLatestMessage')}
        >
          <ArrowDown />
          {msgText('workshop.latestNews')}
        </button>
      )}
      <Compose
        p={p}
        phases={phases}
        replyTo={replyTo}
        ship={ship}
        images={images}
        files={append}
        remove={(i: number) => {
          set(images.filter((_, j) => j !== i))
          warn('')
        }}
        preview={view}
        input={input}
        note={note}
        edit={edit}
        busy={pending || busy}
        action={action}
        warning={error}
      />
      {hover && (
        <div className="cc-drop">
          <FileImage />
          {msgText('workshop.releaseAddedToThisMessage')}
        </div>
      )}
      <PictureViewer photo={photo} close={() => view(null)} />
    </div>
  )
}
