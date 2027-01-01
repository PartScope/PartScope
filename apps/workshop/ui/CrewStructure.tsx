import type { StructureReport, Ticket, StartFeedback, ProjectLink } from './crewTypes.ts'
import { $t, msgText } from '@partscope/i18n'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Box,
  Camera,
  ChevronRight,
  FileSearch,
  MessageSquareText,
  ScanLine,
  X,
} from 'lucide-react'
import './crew-structure.css'

const labels: Record<string, string> = {
  missing: '缺件',
  draft: '未装配',
  mismatch: '结构疑点',
  inferred: '推定',
  pending: '待对照',
  compared: '已对照',
}
const action: Record<string, string> = { collect: '补证', layout: '补标', build: '改模', deliver: '复核' }
const issue = (r: StructureReport['rows'][number]) => ['missing', 'draft', 'mismatch'].includes(r.state)
const scopeName = (s: StructureReport) =>
  s.open
    ? '结构待核 ' + s.open + ' 项'
    : s.release === 'manual'
      ? '待人工复检'
      : s.total
        ? '证据待补'
        : '待确认结构'
const roleNote = (s: StructureReport, r: StructureReport['rows'][number]) =>
  [
    '请定向核对 ' + r.label + '（' + r.key + '）',
    r.reason,
    r.hint,
    r.checks
      .filter((k) => k.issue)
      .slice(0, 10)
      .map((v) => v.id + ' ' + v.issue)
      .join('，'),
    r.ids.length
      ? '已有分件 ' + r.ids.join('、')
      : r.annotated.length
        ? '已有标注 ' + r.annotated.join('、')
        : '',
    r.sources.length ? '对照 ' + r.sources.join('、') : '请先核对同版实物或规格，缺证单列。',
    '完成后从' + (s.views.find((v) => v.id === r.view)?.label || '对应') + '视角检查。保留其他已完成结构。',
  ]
    .filter(Boolean)
    .join('\n')
function Review({
  p,
  feedback,
  close,
  project,
  s,
}: {
  p: Ticket
  feedback: StartFeedback
  close: () => void
  project: ProjectLink
  s: StructureReport
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const initial = s.rows.find(issue) || s.rows[0]
  const [view, see] = useState(initial?.view || 'top'),
    [filter, choose] = useState(s.open ? 'issues' : 'all')
  const [broken, fail] = useState('')
  const links = s.views.find((v) => v.id === view)
  const src = '/api/crew/' + p.key + '/section?view=' + encodeURIComponent(view) + '&revision=' + s.modelRev
  const ask = (role: string, note: string) => {
    close()
    feedback(role, note)
  }
  const locked = ['cancelled', 'signed'].includes(p.state)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.showModal()
    return () => el.close()
  }, [])
  const missing = s.references.filter((v) => !v.has)
  const rows = s.rows.filter((r) =>
    filter === 'issues' ? issue(r) : filter === 'inferred' ? r.state === 'inferred' : true,
  )
  return (
    <dialog
      className="cs-sheet"
      ref={ref}
      aria-label={msgText('workshop.structureVerification')}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <section>
        <header>
          <div>
            <small>
              {msgText('workshop.structureVerification')}　{$t(p.name || p.query)}
              {$t(s.modelRev ? '　·　r' + s.modelRev : '')}
            </small>
            <h3>{$t(scopeName(s))}</h3>
          </div>
          <button type="button" aria-label={msgText('workshop.closeStructuralVerification')} onClick={close}>
            <X />
          </button>
        </header>
        <div className="cs-main">
          <aside>
            <div className="cs-focus">
              {s.modelRev && broken !== src ? (
                <a
                  href={src}
                  target="_blank"
                  rel="noreferrer"
                  title={msgText('workshop.openOriginalSizeView')}
                >
                  <img
                    key={src}
                    src={src}
                    alt={msgText('workshop.assemblyDrawing', links?.label ?? view)}
                    onError={() => fail(src)}
                  />
                  <ArrowUpRight />
                </a>
              ) : (
                <p>
                  {s.modelRev
                    ? msgText('workshop.noIndependentMeshAvailableForViewingIn')
                    : msgText('workshop.waitingForFirstAssembly')}
                </p>
              )}
            </div>
            <div className="cs-angles" aria-label={msgText('workshop.checkViewAngle')}>
              {s.views.map((v) => (
                <button
                  type="button"
                  key={v.id}
                  onClick={() => see(v.id)}
                  aria-pressed={view === v.id}
                  title={
                    v.seen
                      ? msgText('workshop.reviewWorkspaceHasBeenChecked')
                      : msgText('workshop.reviewWorkspaceNotYetViewed')
                  }
                >
                  {$t(v.label)}
                  {v.seen ? ' ✓' : ''}
                </button>
              ))}
            </div>
            <h4>
              <Camera />
              {msgText('workshop.reviewWorkspaceHasBeenChecked')} {s.views.length - s.missingViews} /{' '}
              {s.views.length} {msgText('workshop.aView')}
            </h4>
            <p>
              {missing.length
                ? msgText('workshop.missing', missing.map((r) => r.label).join('、'))
                : msgText('workshop.existingFrontAndRearDataAvailablePlease')}
            </p>
            <div className="cs-nav">
              <a href={project(p.id, 'sources')}>
                <FileSearch />
                {msgText('workshop.evidenceLibrary')}
              </a>
              <a href={project(p.id, 'bom')}>
                <ScanLine />
                {msgText('workshop.componentLabeling')}
              </a>
              {missing.length > 0 && !locked && (
                <button
                  onClick={() =>
                    ask(
                      'collect',
                      msgText('workshop.collectMissingReferences', missing.map((v) => v.label).join('、')),
                    )
                  }
                >
                  <MessageSquareText />
                  {msgText('workshop.provideEvidence')}
                </button>
              )}
            </div>
          </aside>
          <div className="cs-list">
            <div className="cs-tabs">
              {(
                [
                  ['issues', msgText('workshop.structuralConcerns'), s.open],
                  ['inferred', msgText('atlas.estimated'), s.uncertain],
                  ['all', msgText('builder.all'), s.total],
                ] as const
              ).map(([k, label, n]) => (
                <button type="button" key={k} aria-pressed={filter === k} onClick={() => choose(k)}>
                  {$t(label)} <span>{n}</span>
                </button>
              ))}
            </div>
            {!rows.length && <p>{msgText('workshop.thisGroupHasNoRecordsPhysicalVerification')}</p>}
            {rows.map((r) => (
              <article key={r.key} data-state={r.state} data-check={r.key}>
                <div>
                  <button
                    type="button"
                    className="cs-goto"
                    onClick={() => see(r.view)}
                    title={msgText('workshop.viewCorrespondingAssemblyPerspective')}
                  >
                    <strong>{$t(r.label)}</strong>
                    <ChevronRight />
                  </button>
                  <small>{$t(labels[r.state])}</small>
                </div>
                <p>{$t(r.reason)}</p>
                {r.hint && <p className="cs-hint">{$t(r.hint)}</p>}
                {r.checks.length > 0 && (
                  <details>
                    <summary>
                      {msgText('workshop.itemByItemRecord')} {r.checks.length}
                    </summary>
                    {r.checks.map((c, i) => (
                      <p key={i}>
                        {c.id}　
                        {$t(
                          c.issue ||
                            (c.need
                              ? msgText('workshop.candidateSiteCount', c.sites ?? '—', c.need)
                              : msgText('workshop.pendingManualReview2')),
                        )}
                      </p>
                    ))}
                  </details>
                )}
                <footer>
                  <span title={$t(r.ids.join('、'))}>
                    {msgText('atlas.identify')} {$t(r.count)}　{msgText('workshop.verified')} {$t(r.need)}
                  </span>
                  {!locked && (
                    <button onClick={() => ask(r.role, roleNote(s, r))}>
                      <MessageSquareText />
                      {msgText('workshop.sendToWorkspace')}
                      {$t(action[r.role])}
                    </button>
                  )}
                </footer>
              </article>
            ))}
          </div>
        </div>
        <footer>{msgText('workshop.verifyByModelSpecificationsPhysicalUnitsAnd')}</footer>
      </section>
    </dialog>
  )
}
export function Structure({
  p,
  feedback,
  project,
}: {
  p: Ticket
  feedback: StartFeedback
  project: ProjectLink
}) {
  const [open, show] = useState(false)
  const s = p.standard
  if (!s) return null
  const priority = s.rows.filter(issue).map((r) => r.label)
  const headline = priority.length
    ? priority.slice(0, 3).join('、')
    : s.missingReferences
      ? s.references
          .filter((r) => !r.has)
          .map((v) => v.label)
          .join('、')
      : '逐件查看遮挡区域和证据'
  return (
    <>
      <button
        type="button"
        className="cs-line"
        aria-label={msgText('workshop.reviewStructure')}
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <Box />
        <strong>{$t(scopeName(s))}</strong>
        <span>{$t(headline)}</span>
        <b>
          {msgText('workshop.disassembleAndVerify')}
          <ChevronRight />
        </b>
      </button>
      {open && <Review {...{ p, feedback, project, s }} close={() => show(false)} />}
    </>
  )
}
