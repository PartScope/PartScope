import type {
  Job,
  IssueDraft,
  Receipt,
  Ticket,
  Stream,
  Phases,
  Lens,
  ReportState,
  LiveModel,
  Capture,
} from './types.ts'
import type { Pair } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Camera, Check, LoaderCircle, MapPin, MessageSquarePlus, Send, X } from 'lucide-react'
import {
  defaultIssueRole,
  deliveryText,
  issueActivity,
  issueDraft,
  issueTasks,
  packIssue,
} from './LiveIssue.ts'
import { hasDonor } from './LivePartView.ts'
import './issue.css'
const viewName: Record<string, string> = {
  angle: '透视',
  front: '正面',
  back: '背面',
  inside: '裸板',
  explode: '爆炸视图',
  detail: '特写',
  clay: '白模',
  side: '侧面',
}
async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch('/api/' + path, { cache: 'no-store', ...init })
  const json: T & { error?: string } = await res.json()
  if (!res.ok) throw Error(json.error || '工坊连接中断，请重试')
  return json
}
async function send(job: Job, draft: IssueDraft) {
  const { token } = await request<{ token: string }>('bootstrap')
  const key = job.key
  if (job.skill) {
    const {
      data: { context: c, nonce, note },
      blob,
    } = draft
    const view = c?.pose?.view ?? ''
    const where =
      c &&
      [
        c.seq ? '预览帧 ' + c.seq : '检入版 r' + c.rev,
        viewName[view] || view,
        c.part,
        c.point && '标记 ' + c.point.map((x) => (x * 100).toFixed(1) + '%').join(' / '),
      ]
        .filter(Boolean)
        .join(' · ')
    const data = { body: where ? '【' + where + '】\n' + note : note, nonce, context: c }
    const packed = packIssue({ data, blob })
    const saved = await request<Receipt>('crew/' + encodeURIComponent(job.id) + '/notes', {
      method: 'POST',
      headers: { 'X-PS-Key': token, 'Content-Type': packed.type },
      body: packed.body,
    })
    return { ...saved, delivery: 'desk', note, context: c && { ...c, image: saved.image } }
  }
  const { body, type } = packIssue(draft)
  const headers = { 'X-PS-Key': token, 'Content-Type': type }
  return request<Receipt>('crew/' + key + '/chat', { method: 'POST', headers, body })
}
function Mark({ shot, point, mark }: { shot: Blob; point?: Pair; mark: (point: Pair) => void }) {
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const url = URL.createObjectURL(shot)
    if (image.current) image.current.src = url
    return () => URL.revokeObjectURL(url)
  }, [shot])
  return (
    <div className="ir-mark">
      <div
        className="ir-field"
        role="button"
        aria-label={msgText('workshop.markALocationOnTheScreenshot')}
        tabIndex={0}
        onClick={(e) => {
          const b = image.current?.getBoundingClientRect()
          if (!b) return
          const at = (x: number) => +Math.max(0, Math.min(1, x)).toFixed(5)
          mark([at((e.clientX - b.left) / b.width), at((e.clientY - b.top) / b.height)])
        }}
        onKeyDown={(e) => {
          const [x, y] = point || [0.5, 0.5]
          const points: Record<string, Pair> = {
            ArrowDown: [x, y + 0.02],
            ArrowUp: [x, y - 0.02],
            ArrowLeft: [x - 0.02, y],
            ArrowRight: [x + 0.02, y],
            Enter: [x, y],
            ' ': [x, y],
          }
          const p = points[e.key]
          if (p) {
            e.preventDefault()
            mark([Math.max(0, Math.min(1, p[0])), Math.max(0, Math.min(1, p[1]))])
          }
        }}
      >
        <img ref={image} draggable="false" alt={msgText('workshop.3dPreviewForFeedback')} />
        {point && <i style={{ left: point[0] * 100 + '%', top: point[1] * 100 + '%' }} />}
      </div>
    </div>
  )
}
export default function IssueReport({
  job,
  stream,
  phases,
  lens,
  current,
  frame,
  choice,
  follow,
  freeze,
  resume,
  active,
}: {
  job: Job
  stream: Stream
  phases: Phases
  lens: React.RefObject<Lens | null>
  current: boolean
  frame?: LiveModel | null
  choice: number | null
  follow: React.RefObject<boolean>
  freeze: () => void
  resume: () => void
  active: boolean
}) {
  const dialog = useRef<HTMLDialogElement>(null),
    previous = useRef(false),
    round = useRef(0),
    pending = useRef<IssueDraft | null>(null),
    sending = useRef(false)
  const [state, set] = useState<ReportState>(),
    [waiting, setWaiting] = useState(false),
    [working, lock] = useState(false),
    [receipt, done] = useState<Receipt | null>(null),
    [note, edit] = useState(''),
    [role, choose] = useState(''),
    [error, warn] = useState(''),
    [point, mark] = useState<Pair>(),
    [attach, picture] = useState(true)
  const url = '#workshop/crew/' + job.key
  const label = (r: string) =>
    job.skill ? String(job.slot).padStart(2, '0') + ' 号工位' : phases?.[r]?.label || r
  const close = () => dialog.current?.close()
  const activity = job.skill
    ? 'desk'
    : issueActivity(
        state?.status ?? '',
        state?.tasks?.find((t) => t.role === role),
      )
  const status = receipt && deliveryText(receipt)
  const delivered = ['sent', 'checked'].includes(receipt?.delivery ?? '')
  useEffect(() => {
    if (!active) close()
  }, [active])
  const reset = () => {
    round.current++
    pending.current = null
    set(undefined)
    setWaiting(false)
    mark(undefined)
    done(null)
    warn('')
    picture(true)
    if (previous.current) resume()
  }
  const open = async () => {
    const token = ++round.current
    previous.current = follow.current
    freeze()
    setWaiting(true)
    dialog.current?.showModal()
    const source = current ? stream.source : 'projects',
      seq = source === 'projects' ? 0 : choice || stream.seq
    try {
      const ticket = job.skill ? job : await request<Ticket>('crew/' + job.key)
      if (token !== round.current) return
      if (ticket.id !== stream.id) throw Error('当前预览与工单不匹配，请重新选择预览。')
      const tasks = job.skill ? [{ role: 'model', state: job.state }] : issueTasks(ticket, phases),
        roles = tasks.map((t) => t.role)
      const draft: ReportState = {
        id: stream.id,
        rev: stream.rev,
        seq,
        source,
        name: stream.name,
        hash: frame?.hash,
        roles,
        tasks,
        status: ticket.state,
      }
      let capture: Partial<Capture> = {}
      if (frame)
        try {
          if (!lens.current) throw Error('预览尚未准备好')
          capture = await lens.current.shoot()
        } catch (caughtReason) {
          const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
          picture(false)
          draft.warning = e.message
        }
      if (token === round.current) {
        choose(defaultIssueRole(tasks, { ...capture, frame, source }))
        setWaiting(false)
        set({ ...draft, ...capture })
      }
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      if (token === round.current) {
        setWaiting(false)
        set(undefined)
        warn(e.message)
      }
    }
  }
  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (!state || sending.current || !role || !note.trim()) return
    const token = round.current
    sending.current = true
    lock(true)
    warn('')
    try {
      const { id, rev, seq, source, hash, pose, part, blob } = state
      const context = attach && blob ? { id, rev, seq, source, hash, pose, part: part?.id, point } : undefined
      const draft = issueDraft(
        pending.current,
        { note, target: role, context },
        context && blob ? blob : null,
      )
      pending.current = draft
      const response = await send(job, draft)
      if (!response?.id) throw Error('未收到工单对话回执，请重试。')
      pending.current = null
      if (round.current === token) {
        edit('')
        done(response)
      }
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      if (round.current === token) warn(e.message)
    } finally {
      sending.current = false
      lock(false)
    }
  }
  return (
    <>
      <button
        type="button"
        aria-label={msgText('workshop.reportIssue')}
        className="live-issue"
        title={msgText('workshop.sendThisPartAndViewToThe')}
        onClick={open}
        aria-haspopup="dialog"
      >
        <MessageSquarePlus />
        {msgText('workshop.reportIssue')}
      </button>
      <dialog
        ref={dialog}
        className="ir-dialog"
        aria-label={msgText('shell.reportAModelIssue')}
        onCancel={(e) => {
          if (working) e.preventDefault()
        }}
        onClose={reset}
      >
        <div className="ir-body">
          <header>
            <div>
              <small>
                {msgText('workshop.modelingStudio')}　{$t(state?.name || stream?.name)}
              </small>
              <h2>{receipt ? msgText('workshop.taskChat') : msgText('shell.reportAModelIssue')}</h2>
            </div>
            <button
              type="button"
              aria-label={msgText('workshop.closeFeedback')}
              disabled={working}
              onClick={close}
            >
              <X />
            </button>
          </header>
          {error && <p role="alert">{$t(error)}</p>}
          {receipt && status ? (
            <div className="ir-receipt" data-delivery={receipt.delivery} aria-live="polite">
              <strong>
                {delivered ? <Check /> : <MessageSquarePlus />}
                {$t(label(receipt.route || receipt.target || role))} · {$t(status[0])}
              </strong>
              <p>{$t(receipt.note)}</p>
              {receipt.answer && <p className="ir-answer">{$t(receipt.answer)}</p>}
              <small>
                {receipt.context?.image || receipt.media?.length
                  ? msgText(
                      'phrases.savedModelScreenshotCameraAndVersion',
                      receipt.context?.point ? msgText('workshop.andMarker') : $t(''),
                    )
                  : $t('')}
                {$t(status[1])}
              </small>
              <footer>
                <button type="button" onClick={close}>
                  {msgText('workshop.continuePreview')}
                </button>
                <a className="ir-ok" href={url} onClick={close}>
                  {msgText('workshop.viewChat')}
                  <ArrowUpRight />
                </a>
              </footer>
            </div>
          ) : waiting ? (
            <div role="status">
              <LoaderCircle /> {msgText('workshop.loadingTaskAndView')}
            </div>
          ) : state?.roles?.length ? (
            <form onSubmit={submit} aria-busy={working}>
              {state.blob && (
                <div className="ir-shot">
                  <label>
                    <input
                      type="checkbox"
                      disabled={working}
                      checked={attach}
                      onChange={(e) => picture(e.target.checked)}
                    />
                    <Camera />
                    {msgText('workshop.attachModelScreenshot')}
                  </label>
                  <small>
                    r{$t(state.rev)}　
                    {state.seq ? msgText('phrases.frame', state.seq) : msgText('workshop.checkedIn')} ·{' '}
                    {$t(viewName[state.pose?.view ?? ''] || msgText('shell.reportAngle'))}
                  </small>
                </div>
              )}
              {state.warning && (
                <small>
                  {$t(state.warning)}
                  {msgText('workshop.sendTextFirstOrCloseAndRecapture')}
                </small>
              )}
              {attach && state.blob && (
                <>
                  <Mark shot={state.blob} point={point} mark={working ? () => {} : mark} />
                  <div className="ir-help">
                    <MapPin />
                    {point
                      ? msgText('workshop.locationMarked')
                      : msgText('workshop.clickTheImageToMarkTheIssue')}
                    {point && (
                      <button type="button" disabled={working} onClick={() => mark(undefined)}>
                        {msgText('shell.clear')}
                      </button>
                    )}
                    {state.part && <b title={state.part.id}>{$t(state.part.label)}</b>}
                  </div>
                </>
              )}
              {job.skill ? (
                <strong>
                  {$t(label(role))} · {$t(job.name)}
                </strong>
              ) : (
                <label className="ir-select">
                  {msgText('workshop.assignToWorkspace')}
                  <select disabled={working} value={role} onChange={(e) => choose(e.target.value)}>
                    {state.roles.map((k) => (
                      <option value={k} key={k}>
                        {$t(label(k))}
                        {issueActivity(
                          state.status,
                          state.tasks.find((t) => t.role === k),
                        ) === 'running'
                          ? ' ' + msgText('workshop.active')
                          : $t('')}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="ir-input">
                {msgText('workshop.describeTheIssue')}
                <textarea
                  disabled={working}
                  value={note}
                  onChange={(e) => edit(e.target.value)}
                  maxLength={1800}
                  placeholder={msgText('workshop.theShroudCoversTheLeftEndOf')}
                  rows={3}
                  required
                />
              </label>
              <small className="ir-intent" data-intent={activity} aria-live="polite">
                {hasDonor(state.part) && (
                  <span>{msgText('workshop.theSelectedPartUsesAnInferredLayout')}</span>
                )}
                {job.skill
                  ? msgText('workshop.yourCommentGoesToThisWorkspaceS')
                  : activity === 'restart'
                    ? $t(
                        <>
                          {msgText('workshop.submittingWillReopen')}
                          {$t(label(role))}
                          {msgText('workshop.andItsSubsequentChecksSavedVersionsWill')}
                        </>,
                      )
                    : $t(
                        <>
                          {activity === 'running'
                            ? msgText('workshop.yourMessageAndAttachmentsGoToThe')
                            : msgText('workshop.thisWorkspaceIsQueuedYourMessageWill')}
                          {msgText('workshop.ifThisRunHasEndedSubmittingWill')}
                        </>,
                      )}
              </small>
              <footer>
                {working ? (
                  <span />
                ) : (
                  <a href={url} onClick={close}>
                    {msgText('workshop.taskChat')}
                    <ArrowUpRight />
                  </a>
                )}
                <button className="ir-ok" type="submit" disabled={working || !note.trim()}>
                  <Send />
                  {working
                    ? msgText('workshop.submitting')
                    : activity === 'restart'
                      ? msgText('workshop.requestChanges')
                      : msgText('workshop.sendToWorkspace')}
                </button>
              </footer>
            </form>
          ) : (
            state && (
              <div>
                {msgText('workshop.noWorkspaceCanTakeARevisionRight')}
                <a href={url} onClick={close}>
                  {msgText('workshop.viewChat')}
                  <ArrowUpRight />
                </a>
              </div>
            )
          )}
        </div>
      </dialog>
    </>
  )
}
