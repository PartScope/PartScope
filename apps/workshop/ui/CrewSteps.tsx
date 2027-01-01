import type { Ticket, Phases, ProjectLink, DeliveryInfo } from './crewTypes.ts'
import { $t, msgText, getLocale } from '@partscope/i18n'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Box,
  Check,
  ChevronRight,
  ClipboardCheck,
  Download,
  Info,
  LoaderCircle,
  X,
} from 'lucide-react'
import { StageButton } from './Checkpoint'
import { currentTasks, hasPreview, needsReview, stageLink, stepStatus, steps, tier } from './crewWorkflow.ts'

export function Steps({ p, phases, jump }: { p: Ticket; phases: Phases; jump: (role: string) => void }) {
  const tasks = currentTasks(p)
  const now =
    tasks.find((t) => t.state === 'running') ||
    tasks.find((t) => t.state === 'blocked') ||
    tasks.find((t) => p.ready?.includes(t.role))
  return (
    <ol className="wf-path" aria-label={msgText('workshop.productionProgress')}>
      {steps.map(({ role, name, short }, i) => {
        const task = p.tasks[role],
          state = stepStatus(p, task)
        const label = phases[role]?.label || name
        return (
          <li key={role} data-step={role} data-state={task?.state}>
            <button
              type="button"
              onClick={() => jump(role)}
              disabled={!task}
              aria-label={$t(i + 1 + ' · ' + label + ' · ' + state)}
              title={msgText('workshop.openStepDetails', label, state)}
              aria-current={now?.role === role ? 'step' : undefined}
            >
              <i>
                {task?.state === 'done' ? (
                  <Check />
                ) : task?.state === 'running' ? (
                  <LoaderCircle className="cw-spin" />
                ) : (
                  i + 1
                )}
              </i>
              <span>{$t(label)}</span>
              <b>{$t(short)}</b>
            </button>
          </li>
        )
      })}
    </ol>
  )
}
function DeliveryNotes({
  p,
  project,
  close,
  warnings,
  d,
}: {
  p: Ticket
  project: ProjectLink
  close: () => void
  warnings: string[]
  d: DeliveryInfo
}) {
  const modal = useRef<HTMLDialogElement>(null)
  const rev = d.revision ?? d.modelRev ?? d.rev,
    created = d.created || d.at
  useEffect(() => {
    const el = modal.current
    if (!el) return
    el.showModal()
    return () => el.close()
  }, [])
  return (
    <dialog
      className="wf-sheet"
      aria-label={msgText('workshop.deliveryScopeAndReview')}
      ref={modal}
      onCancel={close}
      onClick={(e) => {
        if (e.target === modal.current) close()
      }}
    >
      <section>
        <header>
          <h3>
            {$t(tier(p) && tier(p) + '　')}
            {$t(d.title || d.scope || msgText('workshop.thisDelivery'))}
          </h3>
          <button type="button" aria-label={msgText('workshop.closeDeliveryNotes')} onClick={close}>
            <X />
          </button>
        </header>
        <div className="wf-body">
          <b>{$t(p.name)}</b>
          <p className="wf-metadata">
            {$t(
              [
                rev != null ? 'r' + rev : '',
                d.parts ? msgText('workshop.deliveryParts', d.parts.toLocaleString()) : '',
                d.triangles ? msgText('workshop.deliveryTriangles', d.triangles.toLocaleString()) : '',
                created ? new Date(created).toLocaleString(getLocale(), { hour12: false }) : '',
              ]
                .filter(Boolean)
                .join('　·　'),
            )}
          </p>
          {d.scope && d.scope !== d.title && <p>{$t(d.scope)}</p>}
          {p.review?.report?.summary && (
            <>
              <h4>{msgText('workshop.physicalReviewRecord')}</h4>
              <p>{$t(p.review.report.summary)}</p>
            </>
          )}
          {p.review?.parts != null && p.review.parts > 0 && (
            <p className="wf-metadata">
              {msgText('workshop.commonParts')} {$t(p.review.library || 0)}　{msgText('workshop.selfBuilt')}{' '}
              {$t(p.review.defined || 0)}　{msgText('workshop.estimatedShape')} {$t(p.review.estimated || 0)}
            </p>
          )}
          {['running', 'queued'].includes(p.state) && d.reviewRequired && (
            <p>{msgText('workshop.theCurrentAdjustmentIsStillInProgress')}</p>
          )}
          {needsReview(p) && (
            <p className="wf-check">
              <ClipboardCheck />
              {msgText('workshop.pendingManualReview')}
            </p>
          )}
          {warnings.length > 0 && (
            <>
              <h4>
                {msgText('workshop.pleaseNoteBeforeUse')} {warnings.length} {msgText('workshop.item')}
              </h4>
              <ul>
                {warnings.map((q, i) => (
                  <li key={i}>{$t(q)}</li>
                ))}
              </ul>
            </>
          )}
        </div>
        <footer>
          {p.id && (
            <a href={project(p.id, 'sources')}>
              {msgText('workshop.viewEvidence2')}
              <ArrowUpRight />
            </a>
          )}
          {p.id && p.state === 'review' && (
            <a href={project(p.id, 'review')}>
              {msgText('workshop.acceptanceComparison')}
              <ArrowUpRight />
            </a>
          )}
          {stageLink(p, 'pack') && (
            <a href={stageLink(p, 'pack')} download>
              <Download />
              {msgText('workshop.downloadPhasePack')}
            </a>
          )}
          <StageButton p={p} label={msgText('workshop.viewModel')} />
        </footer>
      </section>
    </dialog>
  )
}
export function Delivery({ p, project }: { p: Ticket; project: ProjectLink }) {
  const [open, show] = useState(false)
  const d = p.delivery
  if (!d || !hasPreview(p)) return null
  const warnings = (d.warnings || []).map((w) => w.message).filter(Boolean)
  const rev = d.revision ?? d.modelRev ?? d.rev
  const revising = ['running', 'queued'].includes(p.state) && p.delivery?.reviewRequired
  const status = revising
    ? '已保留上版'
    : p.standard?.open
      ? '阶段说明'
      : needsReview(p)
        ? '待人工复检'
        : warnings.length
          ? '交付提示'
          : '交付说明'
  const title = d.title || d.scope || '阶段模型'
  return (
    <section className="wf-delivery" aria-label={msgText('workshop.currentDelivery')}>
      <span className="wf-tier">{$t(tier(p) || <Box />)}</span>
      <div className="wf-summary">
        <div>
          <strong title={$t(title)}>{$t(title)}</strong>
          {rev != null && <small>r{$t(rev)}</small>}
          {!!d.parts && (
            <small>
              {d.parts.toLocaleString()} {msgText('builder.items')}
            </small>
          )}
        </div>
        {warnings.length > 0 && (
          <button
            type="button"
            className="wf-first"
            aria-haspopup="dialog"
            title={$t(warnings[0])}
            onClick={() => show(true)}
          >
            {$t(warnings[0])}
          </button>
        )}
      </div>
      <button
        type="button"
        className="wf-note"
        aria-haspopup="dialog"
        onClick={() => show(true)}
        data-check={needsReview(p)}
        title={msgText('workshop.viewDeliveryScopeReviewAndDownload')}
      >
        {needsReview(p) ? <ClipboardCheck /> : <Info />}
        {$t(status)}
        {warnings.length > 0 && <em>{warnings.length}</em>}
        <ChevronRight />
      </button>
      {stageLink(p, 'pack') && (
        <a
          className="wf-download"
          href={stageLink(p, 'pack')}
          download
          aria-label={msgText('workshop.downloadPhasePack')}
          title={msgText('workshop.downloadPhasePack')}
        >
          <Download />
        </a>
      )}
      <StageButton p={p} label={msgText('workshop.viewModel')} />
      {open && <DeliveryNotes d={d} p={p} project={project} warnings={warnings} close={() => show(false)} />}
    </section>
  )
}
