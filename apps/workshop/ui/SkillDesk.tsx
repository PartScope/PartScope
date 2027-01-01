import type { SkillSlot, ProjectLink, SkillTeam } from './crewTypes.ts'
import type { FormEvent } from 'react'
import { $t, msgText, getLocale } from '@partscope/i18n'
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Plus,
  ArrowLeft,
  Search,
  ListFilter,
  RefreshCw,
  ArrowUpRight,
  Box,
  Check,
  ChevronDown,
  Clock3,
  FileImage,
  FileSearch,
  ImagePlus,
  Layers3,
  MessageCircle,
  Radio,
  Send,
  X,
} from 'lucide-react'
import { Modal, Select, Input, Button, Spinner, useWorkspace } from './common'
import { errorMessage, get, post } from './api'
import { revealSelection, usePanelFocus } from './navigation'
import './skill-desk.css'
type StationNote = {
  id: string
  role: string
  at: string
  body: string
  readAt?: string
  image?: string
  context?: { point?: [number, number] }
}
type StationDetails = { messages: StationNote[]; plan?: string; review?: string }
type ArchiveEntry = { text?: string; body?: string; title?: string; message?: string }
type Archive = { items?: ArchiveEntry[]; rows?: ArchiveEntry[]; messages?: ArchiveEntry[] }
const states: Record<string, string> = {
  queued: '等候分配',
  assigned: '核对资料',
  building: '制作中',
  proof: '影棚复核',
  staged: '待你复核',
  review: '复核中',
  changes: '待修改',
  released: '已上图鉴',
  paused: '已暂停',
}
const sequence = (n: number) => String(n).padStart(2, '0')
const clock = (s: string) =>
  new Date(s).toLocaleTimeString(getLocale(), { hour: '2-digit', minute: '2-digit' })
function LoadError({ message, retry }: { message: string; retry: () => void }) {
  return (
    <div className="sd-loadError" role="alert">
      <span>{$t(message)}</span>
      <button type="button" onClick={retry}>
        <RefreshCw />
        {msgText('shell.retry')}
      </button>
    </div>
  )
}
function Proof({ src, label }: { src: string; label: string }) {
  const [failed, fail] = useState('')
  return (
    <a className="sd-proof" target="_blank" rel="noreferrer" href={src}>
      {failed === src ? (
        <small>{msgText('workshop.previewLoadingFailedClickToOpenOriginal')}</small>
      ) : (
        <img alt={$t(label)} src={src} onError={() => fail(src)} />
      )}
      <span>
        <FileImage />
        {$t(label)}
        <ArrowUpRight />
      </span>
    </a>
  )
}
function Thread({ row, project, single }: { row: SkillSlot; project: ProjectLink; single: boolean }) {
  const [box, setBox] = useState<StationDetails | null>(null),
    [text, edit] = useState(''),
    [file, attach] = useState<File | undefined>(),
    [photo, url] = useState(''),
    [error, fail] = useState(''),
    [saving, busy] = useState(false),
    [epoch, update] = useState(0),
    [past, history] = useState<ArchiveEntry[] | null>(null)
  const upload = useRef<HTMLInputElement>(null),
    body = useRef<HTMLElement>(null),
    form = useRef<HTMLTextAreaElement>(null),
    following = useRef(true)
  const [records, review] = useState(false),
    [loadError, report] = useState('')
  const reload = () => {
    report('')
    update((n) => n + 1)
  }
  const api = 'crew/' + row.id + '/'
  const preview = !!(row.frame || row.parts)
  useEffect(() => {
    const pending = new AbortController()
    get<StationDetails>(api + 'desk', pending.signal)
      .then((v) => {
        if (!pending.signal.aborted) {
          setBox(v)
          report('')
        }
      })
      .catch((e: unknown) => {
        if (!pending.signal.aborted) report(errorMessage(e))
      })
    return () => pending.abort()
  }, [api, row.at, epoch])
  useEffect(() => {
    if (!file) {
      url('')
      return
    }
    const path = URL.createObjectURL(file)
    url(path)
    return () => URL.revokeObjectURL(path)
  }, [file])
  useLayoutEffect(() => {
    const messages = body.current
    if (!messages) return
    const follow = () => {
      if (following.current && messages.clientHeight) messages.scrollTop = messages.scrollHeight
    }
    follow()
    const observer = new ResizeObserver(follow)
    observer.observe(messages)
    messages.addEventListener('load', follow, true)
    return () => {
      observer.disconnect()
      messages.removeEventListener('load', follow, true)
    }
  }, [box?.messages?.length, records])
  function paste(f?: File) {
    if (!f || saving) return
    if (!['image/jpeg', 'image/webp', 'image/png'].includes(f.type) || f.size > 12 * 1024 * 1024)
      return fail('请选择 12 MB 以内的 PNG、JPEG 或 WebP 截图')
    fail('')
    attach(f)
  }
  async function send(e: React.KeyboardEvent<HTMLTextAreaElement> | React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if ((!text.trim() && !file) || saving) return
    busy(true)
    fail('')
    try {
      const bytes = file ? await file.arrayBuffer() : undefined
      await post(api + 'notes', { body: text.trim() }, bytes)
      following.current = true
      update((i) => i + 1)
      edit('')
      attach(undefined)
      form.current?.focus()
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      fail(e.message)
    } finally {
      busy(false)
    }
  }
  async function archive() {
    if (past) {
      history(null)
      return
    }
    try {
      const data = await get<Archive>('crew/' + row.job + '/chat')
      history((data.items || data.rows || data.messages || []).slice(-22))
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      fail(e.message)
    }
  }
  const proofs = (
    [
      ['sheet', '六视角'],
      ['compare', '实物对照'],
    ] as const
  ).filter(([k]) => (k === 'sheet' ? row.proof : row.comparison))
  const blocks = [
    ['证据', row.references > 0],
    ['结构清单', row.plan],
    ['模型', row.asset],
    ['影棚', row.proof],
    ['对照', row.comparison],
  ] as const
  return (
    <section className="sd-product" data-records={records}>
      <header className="sd-title">
        <div className="sd-name">
          <p>
            <span>
              {msgText('workshop.workspace2')} {$t(sequence(row.slot))}
            </span>
            <span className="sd-state" data-state={row.state}>
              {$t(states[row.state] || row.state)}
            </span>
          </p>
          <h2>{$t(row.name)}</h2>
        </div>
        <nav aria-label={msgText('workshop.projectLink')}>
          <a href={project(row.id, 'sources')}>
            <FileSearch />
            {msgText('workshop.evidenceLibrary')} {$t(row.references)}
          </a>
          {row.supplement > 0 && (
            <a href={project(row.id, 'sources/compare')}>
              <FileImage />
              {msgText('workshop.workspaceOriginalFilm')} {$t(row.supplement)}
            </a>
          )}
          {row.catalog && (
            <a href={'#' + row.id}>
              {msgText('shell.hardwareAtlas')}
              <ArrowUpRight />
            </a>
          )}
          {preview && !single && (
            <a className="sd-main" href={'#live/' + row.id}>
              <Box />
              {row.parts ? msgText('workshop.viewModel') : msgText('workshop.viewHandoverFrame')}
              <ArrowUpRight />
            </a>
          )}
        </nav>
      </header>
      <div className="sd-tabs" role="group" aria-label={msgText('workshop.workspaceContent')}>
        <button type="button" aria-pressed={!records} onClick={() => review(false)}>
          <MessageCircle />
          {msgText('workshop.workspaceChat')}
        </button>
        <button type="button" aria-pressed={records} onClick={() => review(true)}>
          <Layers3 />
          {msgText('workshop.workspaceRecord')}
        </button>
      </div>
      <div className="sd-center">
        <div className="sd-chat">
          <article
            ref={body}
            tabIndex={0}
            aria-label={msgText('workshop.workspaceChat')}
            aria-live="polite"
            onScroll={(e) => {
              const el = e.currentTarget
              following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64
            }}
          >
            {row.focus && (
              <div className="sd-msg">
                <strong>
                  <Layers3 />
                  {msgText('workshop.makingPriorities')}
                </strong>
                <p>{$t(row.focus)}</p>
              </div>
            )}
            <div className="sd-msg">
              <strong>
                {row.active ? <Radio /> : <Clock3 />}
                {$t(states[row.state] || row.state)} {row.at && <time>{$t(clock(row.at))}</time>}
              </strong>
              <p>
                {row.state === 'queued'
                  ? msgText('workshop.waitingForIndependentAgentToTakeOver')
                  : $t(row.note)}
              </p>
              {!!row.parts && (
                <p>
                  {row.parts.toLocaleString()} {msgText('workshop.aComponent')}{' '}
                  {row.triangles?.toLocaleString()} {msgText('workshop.aTriangularFaceFrame')} {$t(row.frame)}
                </p>
              )}
              {row.scope && <p>{$t(row.scope)}</p>}
            </div>
            {!box?.messages && !loadError && (
              <Spinner>{msgText('workshop.readingWorkspaceConversation')}</Spinner>
            )}
            {loadError && <LoadError message={loadError} retry={reload} />}
            {box?.messages?.map((m) => (
              <div key={m.id} className="sd-msg" data-mine={m.role === 'user'}>
                <strong>
                  <MessageCircle />
                  {m.role === 'user' ? msgText('workshop.yourFeedback') : msgText('workshop.modelingAgent')}
                  <time>{$t(clock(m.at))}</time>
                </strong>
                {m.body && <p>{$t(m.body)}</p>}
                {m.image && (
                  <a
                    className="sd-marked"
                    target="_blank"
                    rel="noreferrer"
                    href={'/api/' + api + 'attachment?item=' + m.id}
                  >
                    <img
                      loading="lazy"
                      src={'/api/' + api + 'attachment?item=' + m.id}
                      alt={msgText('workshop.questionReferencePhoto')}
                    />
                    {m.context?.point && (
                      <i
                        aria-label={msgText('workshop.issueLocation')}
                        style={{ left: m.context.point[0] * 100 + '%', top: m.context.point[1] * 100 + '%' }}
                      />
                    )}
                  </a>
                )}
                {m.role === 'user' && (
                  <small>
                    {m.readAt
                      ? msgText('workshop.read2', clock(m.readAt))
                      : msgText('workshop.savedToWorkspaceWaitingToBeRead')}
                  </small>
                )}
              </div>
            ))}
          </article>
          <form
            aria-busy={saving}
            onSubmit={send}
            onPaste={(e) => {
              const f = e.clipboardData.files[0]
              if (f) {
                e.preventDefault()
                paste(f)
              }
            }}
          >
            {error && <p role="alert">{$t(error)}</p>}
            {file && (
              <div className="sd-pasted">
                <img alt={msgText('workshop.pendingScreenshotToSend')} src={photo} />
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => attach(undefined)}
                  aria-label={msgText('workshop.removeRearAttachment')}
                >
                  <X />
                </button>
              </div>
            )}
            <textarea
              ref={form}
              readOnly={saving}
              maxLength={8000}
              aria-label={msgText('workshop.feedbackForModelingAgent')}
              value={text}
              rows={2}
              placeholder={msgText('workshop.describeTheIssueOrPasteAScreenshot')}
              onChange={(e) => edit(e.target.value)}
              onKeyDown={(e) => {
                if (!e.nativeEvent.isComposing && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(e)
              }}
            />
            <footer>
              <input
                type="file"
                hidden
                accept="image/webp,image/jpeg,image/png"
                ref={upload}
                onChange={(e) => {
                  paste(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
              <button type="button" disabled={saving} onClick={() => upload.current?.click()}>
                <ImagePlus />
                {msgText('workshop.appendixDiagram')}
              </button>
              <small>{msgText('workshop.ctrlEnterSubmit')}</small>
              <button className="sd-main" disabled={saving || (!file && !text.trim())}>
                <Send />
                {saving ? msgText('workshop.saving') : msgText('workshop.sendFeedback')}
              </button>
            </footer>
          </form>
        </div>
        <aside className="sd-report">
          <h3>{msgText('workshop.workspaceRecord')}</h3>
          {loadError && <LoadError message={loadError} retry={reload} />}
          <dl>
            {blocks.map(([name, has]) => (
              <div key={name}>
                <dt>{$t(name)}</dt>
                <dd data-ok={!!has}>
                  {has
                    ? $t(
                        <>
                          <Check />
                          {msgText('workshop.alreadyHave')}
                        </>,
                      )
                    : msgText('workshop.toBeGenerated')}
                </dd>
              </div>
            ))}
          </dl>
          {row.frame > 0 && !row.parts && (
            <span className="sd-muted">
              {msgText('workshop.frameHandover')} {$t(row.frame)} {msgText('workshop.originalRevisionR')}
              {$t(row.rev)}
            </span>
          )}
          {proofs.map(([k, label]) => (
            <Proof key={k} src={'/api/' + api + k + '?v=' + row.at} label={label} />
          ))}
          {(['plan', 'review'] as const).map(
            (k) =>
              box?.[k] && (
                <details key={k}>
                  <summary>
                    {k === 'plan'
                      ? msgText('workshop.makingPlanAndBasis')
                      : msgText('workshop.selfCheckRecord')}
                    <ChevronDown />
                  </summary>
                  <p>{$t(box[k])}</p>
                </details>
              ),
          )}
          {row.job?.startsWith('run-') && (
            <>
              <button className="sd-old" onClick={archive}>
                {past
                  ? msgText('workshop.collapseOldRecords')
                  : msgText('workshop.conversationBeforeHandover')}
                <ChevronDown />
              </button>
              {past && (
                <div className="sd-oldlog">
                  {past.length
                    ? $t(past.map((m, i) => <p key={i}>{$t(m.text || m.body || m.title || m.message)}</p>))
                    : msgText('workshop.noEarlierConversation')}
                </div>
              )}
            </>
          )}
        </aside>
      </div>
    </section>
  )
}
export function activeSlot(team: SkillTeam, selected: string) {
  return (
    team.slots.find((r) => r.job === selected) ||
    team.slots.find((r) => r.id === selected) ||
    team.slots.find((r) => r.active) ||
    team.slots[0]
  )
}
function AddStation({ close, link }: { close: () => void; link: (job: string) => string }) {
  const { base } = useWorkspace()
  const [category, choose] = useState('board'),
    [name, edit] = useState(''),
    [focus, brief] = useState('')
  const [busy, lock] = useState(false),
    [error, warn] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim() || busy) return
    lock(true)
    try {
      const row = await post<{ job: string }>('crew/slots/create', { category, name: name.trim(), focus })
      close()
      location.hash = link(row.job)
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      warn(e.message)
      lock(false)
    }
  }
  return (
    <Modal title={msgText('workshop.createModelingWorkOrder')} onClose={close} narrow>
      <form className="stack" onSubmit={submit}>
        <Input
          label={msgText('workshop.completeModelNumber')}
          placeholder={msgText('workshop.fillInBrandModelAndCapacityOr')}
          autoFocus
          required
          maxLength={170}
          value={name}
          onChange={edit}
        />
        <Select
          label={msgText('workshop.productType')}
          value={category}
          onChange={choose}
          options={Object.entries(base.recipes)
            .filter(([k]) => k !== 'fixture')
            .map(([k, v]) => [k, v.label])}
        />
        <Input
          label={msgText('workshop.makingPrioritiesOptional')}
          value={focus}
          onChange={brief}
          maxLength={500}
          placeholder={msgText('workshop.forExampleDisassemblyDiagramsInterfaceCloseUps')}
        />
        <p className="dim">{msgText('workshop.afterSubmissionItWillOccupyAFixed')}</p>
        {error && <p role="alert">{$t(error)}</p>}
        <Button kind="primary" type="submit" disabled={busy || !name.trim()}>
          {busy ? msgText('workshop.placingOrder') : msgText('workshop.addFixedWorkspace')}
        </Button>
      </form>
    </Modal>
  )
}
const normalize = (value: string | undefined) =>
  String(value || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, '')
function StationList({
  team,
  item,
  show,
  link,
  close,
}: {
  team: SkillTeam
  item: SkillSlot
  show: boolean
  link: (job: string) => string
  close: () => void
}) {
  const [term, search] = useState(''),
    [state, filter] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const slot = term
    .normalize('NFKC')
    .trim()
    .match(/^(?:工位\s*)?(\d{1,2})(?:\s*号(?:工位)?)?$/)
  const query = term.trim().split(/\s+/).map(normalize).filter(Boolean)
  const matching = team.slots.filter((r) => {
    if (state && state !== r.state) return false
    if (slot) return Number(r.slot) === Number(slot[1])
    const fields = [
      r.name,
      r.sku,
      r.id,
      r.job,
      states[r.state],
      '工位' + sequence(r.slot),
      r.slot + '号',
    ].map(normalize)
    return query.every((part) => fields.some((field) => field.includes(part)))
  })
  const counts = new Map<string, number>()
  for (const r of team.slots) counts.set(r.state, (counts.get(r.state) || 0) + 1)
  if (state && !counts.has(state)) counts.set(state, 0)
  useLayoutEffect(() => {
    if (list.current) list.current.scrollTop = 0
    revealSelection(list.current)
  }, [item.id, show, state, term])
  function clear() {
    search('')
    filter('')
  }
  return (
    <nav className="sd-queue" aria-label={msgText('workshop.fixedWorkspace')} id="stationDirectory">
      <div className="sd-listTitle">
        <h2>{msgText('workshop.fixedWorkspace')}</h2>
        <span role="status">
          {matching.length === team.slots.length
            ? team.slots.length
            : matching.length + ' / ' + team.slots.length}
        </span>
        <button
          type="button"
          className="sd-close"
          aria-label={msgText('workshop.closeWorkspaceList')}
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="sd-filters">
        <label>
          <Search />
          <input
            value={term}
            onChange={(e) => search(e.target.value)}
            placeholder={msgText('workshop.searchModelOrWorkspaceNumber')}
            aria-label={msgText('workshop.searchModelOrWorkspaceNumber')}
          />
          {term && (
            <button
              type="button"
              aria-label={msgText('workshop.clearWorkspaceSearch')}
              onClick={() => search('')}
            >
              <X />
            </button>
          )}
        </label>
        <label>
          <ListFilter />
          <select
            aria-label={msgText('workshop.filterWorkspaceStatus')}
            value={state}
            onChange={(e) => filter(e.target.value)}
          >
            <option value="">{msgText('workshop.allStatuses')}</option>
            {Array.from(counts, ([k, n]) => (
              <option key={k} value={k}>
                {$t(states[k] || k)} ({n})
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="sd-list" ref={list}>
        {matching.map((r) => (
          <a
            key={r.job}
            aria-current={r.job === item.job ? 'page' : undefined}
            data-active={r.active}
            onClick={close}
            href={link(r.job)}
          >
            <b>{$t(sequence(r.slot))}</b>
            <span>
              <strong>{$t(r.name)}</strong>
              <small>
                <span className="sd-state" data-state={r.state}>
                  {$t(states[r.state] || r.state)}
                </span>
                {r.references > 0 && (
                  <span>
                    {$t(r.references)} {msgText('workshop.setOfMaterials')}
                  </span>
                )}
              </small>
            </span>
          </a>
        ))}
        {!matching.length && (
          <div className="sd-noMatch">
            <p>{msgText('workshop.noMatchingWorkspace')}</p>
            <button type="button" onClick={clear}>
              {msgText('workshop.clearFilter')}
            </button>
          </div>
        )}
      </div>
    </nav>
  )
}
export function SkillDesk({
  team,
  selected,
  link,
  back,
  error,
  retry,
  ...props
}: {
  team: SkillTeam
  selected: string
  link: (job: string) => string
  back: () => void
  error: string
  retry: () => void
  project: ProjectLink
  single: boolean
}) {
  const [adding, add] = useState(false),
    [show, open] = useState(false)
  const capacity = team.capacity ?? team.concurrency
  const available = team.slots.length < capacity
  const item = activeSlot(team, selected)
  const root = useRef<HTMLDivElement>(null)
  const close = useCallback(() => open(false), [])
  usePanelFocus(root, show, '.sd-queue', close)
  useEffect(() => close(), [item?.id, close])
  useEffect(() => {
    const narrow = matchMedia('(max-width:760px)')
    narrow.addEventListener('change', close)
    return () => narrow.removeEventListener('change', close)
  }, [close])
  return (
    <div className="crew sd" data-open={show} ref={root}>
      {adding && <AddStation close={() => add(false)} link={link} />}
      <header className="sd-head">
        <button
          className="sd-back"
          onClick={back}
          aria-label={msgText('workshop.projectDirectory')}
          title={msgText('workshop.projectDirectory')}
        >
          <ArrowLeft />
          <span>{msgText('workshop.projectDirectory')}</span>
        </button>
        <h1>{msgText('shell.modelingQueue')}</h1>
        {item && (
          <button
            className="sd-switch"
            type="button"
            aria-expanded={show}
            aria-controls="stationDirectory"
            onClick={() => open(!show)}
          >
            {msgText('workshop.switchWorkspace')} {$t(sequence(item.slot))}
            <ChevronDown />
          </button>
        )}
        <span
          className="sd-count"
          title={msgText('workshop.ofFixedStationsInUse', team.slots.length, capacity)}
        >
          {team.slots.length} / {$t(capacity)}{' '}
          {available ? msgText('workshop.fixedWorkspace') : msgText('workshop.workspaceIsFull')}
        </span>
        <div className="sd-totals">
          <span data-running={!!team.active}>
            {msgText('workshop.inProgress2')} <b>{$t(team.active)}</b>
          </span>
          <span>
            {msgText('builder.waitingFor')} <b>{$t(team.queued)}</b>
          </span>
          <span>
            {msgText('workshop.batchProcessingConcurrency')} <b>{$t(team.concurrency)}</b>
          </span>
          <span>
            {msgText('workshop.maxSubAgentLimit')} <b>{$t(team.sessionAgents)}</b>
          </span>
        </div>
        {available && item && (
          <button className="sd-add sd-main" onClick={() => add(true)}>
            <Plus />
            {msgText('workshop.createWorkOrder2')}
          </button>
        )}
      </header>
      {error && <LoadError message={error} retry={retry} />}
      {!item ? (
        <section className="sd-first">
          <Layers3 />
          <h2>{msgText('workshop.startTheFirstModelingTask')}</h2>
          <p>{msgText('workshop.assignADedicatedWorkspaceForAModel')}</p>
          {available && (
            <button className="sd-add sd-main" onClick={() => add(true)}>
              <Plus />
              {msgText('workshop.createWorkOrder2')}
            </button>
          )}
        </section>
      ) : (
        <div className="sd-grid">
          <StationList team={team} item={item} show={show} link={link} close={close} />
          <Thread key={item.id} row={item} {...props} />
        </div>
      )}
    </div>
  )
}
