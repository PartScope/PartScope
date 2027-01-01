import type { Ticket, Validation, Phases, ProjectLink } from './crewTypes.ts'
import { $t, msgText, getLocale } from '@partscope/i18n'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronRight,
  ClipboardCheck,
  ArrowUpRight,
  Check,
  CircleDashed,
  ScanLine,
  ChevronDown,
  X,
} from 'lucide-react'

const metric: Record<string, string> = {
  measured: '量测通过',
  waiting: '待量测',
  missing: '待检入',
  failed: '量测未过',
}
const operation: Record<string, string> = {
  done: '已通过',
  checking: '复测中',
  returned: '已退回',
  blocked: '暂未通过',
  waiting: '等待中',
}
const event: Record<string, string> = {
  start: '开始',
  rework: '退回',
  retry: '重试',
  issue: '未通过',
  done: '完成',
  review: '待你复核',
}
const day = (t: string) =>
  new Date(t).toLocaleString(getLocale(), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  })
function findingHref(live: string | null, part: string | undefined) {
  if (!live || !part) return undefined
  const pick: Record<string, string> = {
    IO_SHIELD: 'pull',
    Z890_PCH: 'lift',
    DIMM2: 'remove',
    DIMM2_CARD: 'detail',
  }
  return pick[part] ? live + '/part/' + encodeURIComponent(part) + '?view=' + pick[part] : undefined
}
function Sheet({
  p,
  v,
  phases,
  close,
  project,
  live,
}: {
  p: Ticket
  v: Validation
  phases: Phases
  close: () => void
  project: ProjectLink
  live: string | null
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [tab, setTab] = useState(v.issues.length ? 'issues' : v.readings.length ? 'observations' : 'history')
  useEffect(() => {
    const n = ref.current
    if (!n) return
    n.showModal()
    return () => {
      n.close()
    }
  }, [])
  const active = v.active.join('、')
  const nav = [
    ['issues', '退回单', v.issues.length],
    ['observations', '实测记录', v.readings.length],
    ['history', '检验历程', null],
  ] as const
  const first = v.issues.find((t) => t.blocked) || v.issues[0]
  const count = v.comparison.length
  const title = v.signed
    ? '已签核'
    : v.eligible
      ? '等待你复核'
      : v.assembly === 'checking'
        ? '装配检验中'
        : v.assembly === 'done'
          ? v.passed === count
            ? '交付核对中'
            : '实拍对照中'
          : v.assembly === 'returned'
            ? '装配检验退回'
            : v.assembly === 'blocked'
              ? '装配检验未通过'
              : v.model
                ? '待装配检验'
                : '尚待检入模型'
  const steps = [
    ['模型量测', metric[v.machine], v.machine === 'measured'],
    ['装配检验', operation[v.assembly], v.assembly === 'done'],
    ['实拍对照', v.passed + ' / ' + count, v.passed === count],
    ['交付前复核', v.signed ? '已签核' : v.eligible ? '待你复核' : '未到达', v.signed],
  ] as const
  return (
    <dialog
      ref={ref}
      className="vi-sheet"
      aria-labelledby="vi-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="vi-shell">
        <header>
          <div>
            <small>
              {$t(p.name)}　/　r{$t(v.rev)}
            </small>
            <h2 id="vi-title">{$t(title)}</h2>
          </div>
          <button type="button" aria-label={msgText('workshop.closeVerificationRecord')} onClick={close}>
            <X />
          </button>
        </header>
        <div className="vi-scroll">
          <div className="vi-summary">
            {steps.map(([k, val, ok]) => (
              <section key={k} data-ok={!!ok}>
                <small>
                  {ok ? <Check /> : <CircleDashed />}
                  {$t(k)}
                </small>
                <strong>{$t(val)}</strong>
              </section>
            ))}
          </div>
          <p className="vi-read">
            {v.at
              ? msgText('workshop.latestMeasurementForThisVersionR', day(v.at), v.measuredRev ?? v.rev)
              : $t('')}
            {v.model ? msgText('workshop.model2', v.model) : msgText('workshop.noModelCheckedIn')}
            {active && (
              <span>
                {msgText('workshop.currentWorkspace')}　{$t(active)}
              </span>
            )}
          </p>
          {v.prior && (
            <p className="vi-prior">
              {msgText('workshop.lastMeasuredR')}
              {$t(v.prior.rev)} · {$t(day(v.prior.at))} ·{' '}
              {v.prior.measured
                ? msgText('workshop.measurementPassed')
                : msgText('workshop.measurementNotPassed')}
              　{msgText('workshop.onlyForHistoricalReference')}
            </p>
          )}
          {v.errors.map((e, i) => (
            <p className="vi-error" key={i}>
              {$t(e)}
            </p>
          ))}
          <details className="vi-photos">
            <summary>
              <ScanLine />
              {msgText('workshop.photoReference')}　{$t(v.passed)} / {$t(count)}
              <span>
                {v.comparison.filter((x) => !x.count).length
                  ? msgText('workshop.thereIsAViewMissingTheOriginal')
                  : v.visual === 'running'
                    ? msgText('workshop.verifying2')
                    : v.passed === count
                      ? msgText('workshop.alreadyVerified')
                      : msgText('workshop.viewAvailableOriginalImageCount')}
              </span>
              <ChevronDown />
            </summary>
            <ul>
              {v.comparison.map((q) => (
                <li key={q.view} data-state={q.passed ? 'done' : q.count ? 'waiting' : 'missing'}>
                  <b>{$t(q.label)}</b>
                  <span>
                    {q.passed
                      ? msgText('workshop.alreadyVerified')
                      : q.count
                        ? msgText('workshop.candidateImages', q.count)
                        : msgText('workshop.missingOriginalPhoto')}
                  </span>
                </li>
              ))}
            </ul>
            <p>{msgText('workshop.originalPhotosFilteredByDirectionAndResolution')}</p>
          </details>
          <div className="vi-tabs" aria-label={msgText('workshop.viewAcceptanceRecords')}>
            {nav.map(([key, label, n]) => (
              <button key={key} type="button" aria-pressed={tab === key} onClick={() => setTab(key)}>
                {$t(label)}
                {n != null && <small>{n}</small>}
              </button>
            ))}
          </div>
          {tab === 'issues' && (
            <>
              {!!v.issues.length && (
                <p className="vi-hint">
                  {msgText('workshop.pendingProcessing')} {$t(v.open)}{' '}
                  {msgText('workshop.itemBasisHasChangedPendingRetest')} {$t(v.recheck)}{' '}
                  {msgText('workshop.item')}
                </p>
              )}
              {!v.issues.length && (
                <p className="vi-empty">
                  {msgText('workshop.noPendingReturnOrdersCurrentlyAssemblyInspection')}
                </p>
              )}
              {[...v.issues]
                .sort((a, b) => Number(b.blocked) - Number(a.blocked))
                .map((t) => (
                  <details key={t.id} className="vi-row" open={t.id === first?.id}>
                    <summary>
                      <i data-hold={t.blocked}>
                        {t.blocked
                          ? msgText('workshop.pendingProcessing')
                          : msgText('workshop.pendingReview7')}
                      </i>
                      <b>{$t(t.part || phases[t.stage]?.label || msgText('workshop.completeSystem'))}</b>
                      <span>{$t(phases[t.role]?.label || t.role)}</span>
                      <ChevronDown />
                    </summary>
                    <p>{$t(t.issue)}</p>
                    <footer>
                      <time>
                        {$t(day(t.at))}　
                        {!t.current
                          ? msgText('workshop.rollBackPreviousVersion')
                          : msgText('workshop.thisVersionIsReturned')}
                      </time>
                      {findingHref(live, t.part) && (
                        <a href={findingHref(live, t.part)} onClick={close}>
                          {msgText('workshop.viewComponents')}
                          <ArrowUpRight />
                        </a>
                      )}
                    </footer>
                  </details>
                ))}
            </>
          )}
          {tab === 'observations' && (
            <>
              {v.prior && !!v.readings.length && (
                <p className="vi-hint">
                  {msgText('workshop.theFollowingIsR')}
                  {$t(v.prior.rev)} {msgText('workshop.theMeasurementLineRecordThisVersionRequires')}
                </p>
              )}
              {!v.readings.length && (
                <p className="vi-empty">
                  {msgText('workshop.noIndividualMeasurementRecordsHaveBeenWritten')}
                </p>
              )}
              {v.readings.map((q, i) => (
                <details className="vi-row" key={q.ticket} open={i === 0}>
                  <summary>
                    <i>
                      {$t(q.rays)} {msgText('workshop.testLine')}
                    </i>
                    <b>{$t(q.part)}</b>
                    <span>{$t(day(q.at))}</span>
                    <ChevronDown />
                  </summary>
                  <p>{$t(q.observation)}</p>
                  {q.limit && (
                    <p className="vi-limit">
                      {msgText('workshop.unverifiedScope')}　{$t(q.limit)}
                    </p>
                  )}
                  <footer>
                    <time>{$t(q.name)}</time>
                    {(!v.prior || v.prior.model === v.model) && findingHref(live, q.part) && (
                      <a href={findingHref(live, q.part)} onClick={close}>
                        {msgText('workshop.viewComponents')}
                        <ArrowUpRight />
                      </a>
                    )}
                  </footer>
                </details>
              ))}
            </>
          )}
          {tab === 'history' && (
            <ol className="vi-log">
              {!v.log.length && <li>{msgText('workshop.notYetEnteredIntoAssemblyInspection')}</li>}
              {v.log.map((e) => (
                <li key={e.seq}>
                  <time>{$t(day(e.at))}</time>
                  <div>
                    <b>
                      {$t(phases[e.role]?.label)} · {$t(event[e.kind] || e.kind)}
                    </b>
                    <p>{$t(e.note)}</p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
        <footer className="vi-links">
          <a href={project(p.id, 'sources')} onClick={close}>
            {msgText('workshop.evidenceLibrary')}
            <ArrowUpRight />
          </a>
          <a href={project(p.id, 'model')} onClick={close}>
            {msgText('workshop.checkInModel')}
            <ArrowUpRight />
          </a>
          {(v.eligible || v.passed > 0 || v.signed) && (
            <a href={project(p.id, 'review')} onClick={close}>
              {msgText('workshop.acceptanceComparison')}
              <ArrowUpRight />
            </a>
          )}
        </footer>
      </div>
    </dialog>
  )
}
export function Inspection({
  p,
  phases,
  live,
  project,
}: {
  p: Ticket
  phases: Phases
  live: string | null
  project: ProjectLink
}) {
  const v = p.validation,
    [open, show] = useState(false)
  if (p.validationError) return <p className="vi-error">{$t(p.validationError)}</p>
  if (!v || !('comparison' in v)) return null
  return (
    <>
      <button
        className="vi-entry"
        type="button"
        aria-label={msgText('workshop.openAcceptanceRecord')}
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <ClipboardCheck />
        <strong>{msgText('workshop.acceptanceRecord')}</strong>
        <span className="vi-wide">
          {v.attempts
            ? msgText('workshop.assemblyChecksStartedRounds', v.attempts)
            : msgText('workshop.waitingForAssemblyInspection')}
        </span>
        {v.issues.length > 0 ? (
          <em>
            {v.open > 0 ? msgText('workshop.pending', v.open) : msgText('workshop.awaitingRetest', v.recheck)}
          </em>
        ) : (
          <span>
            {v.assembly === 'waiting'
              ? $t(metric[v.machine])
              : msgText('workshop.assemble', operation[v.assembly] ?? v.assembly)}
          </span>
        )}
        <span className="vi-view">
          {msgText('workshop.photoReference')} {$t(v.passed)}/{v.comparison.length}
        </span>
        <ChevronRight />
      </button>
      {open && <Sheet {...{ p, v, phases, live, project }} close={() => show(false)} />}
    </>
  )
}
