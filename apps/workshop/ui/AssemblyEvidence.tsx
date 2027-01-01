import type { Step, Ticket, ProjectLink } from './crewTypes.ts'
import { $t, msgText } from '@partscope/i18n'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, ScanLine, X, ZoomIn, ZoomOut } from 'lucide-react'
import { errorMessage, get } from './api'

type ViewNotes = {
  frame: number
  at: string
  limits: string[]
  views: { view: string; hash: string; note: string }[]
  issues?: string[]
}
type AssemblyReport = {
  proof: string
  contacts: number
  fit: string
  parts?: number
  limits: string[]
  photos: { id: string; hash: string; label: string; group: string; width: number; height: number }[]
  readings: {
    source: string
    feature: string
    finding: string
    use: string
    region: [number, number, number, number]
  }[]
  model?: {
    frame: number
    hash: string
    items: { id: string; name: string; detail: string }[]
    limits: string[]
  }
  review?: ViewNotes
  returned?: ViewNotes
}
const views: Record<string, string> = {
  front: '正面',
  back: '背面',
  angle: '斜视',
  side: '侧面',
  detail: '细节',
  explode: '爆炸',
  inside: '背甲下方',
}
const groups: Record<string, string> = {
  target: '金色实物与厂图',
  mechanical: '机械图',
  donor: '授权银色样板',
  lead: '补充对照',
}
const uses: Record<string, string> = { measured: '原图量测', inferred: '结构推定', unknown: '未能确认' }
const phases: Record<string, string> = {
  running: '进行中',
  done: '已完成',
  blocked: '待处理',
  paused: '已暂停',
}
const phase = (t: Step | undefined) => phases[t?.state ?? ''] || '待开始'
const picture = (key: string, hash: string) => '/api/crew/' + key + '/fit?asset=' + hash

function Regions({ data, job }: { data: AssemblyReport; job: string }) {
  const [index, select] = useState(0),
    [zoom, setZoom] = useState(false)
  const { photos, readings } = data,
    mark = readings[index] || readings[0]
  if (!mark) return null
  const shot = photos.find((x) => x.id === mark.source)
  if (!shot) return null
  const [x, y, w, h] = mark.region
  // These are original photo pixels. Crop in SVG coordinates, retaining
  // the source aspect ratio, without changing the actual measured region.
  const inset = Math.max(Math.max(w, h) * 0.13, 6)
  const ax = Math.max(0, x - inset),
    ay = Math.max(0, y - inset)
  const box = zoom
    ? [ax, ay, Math.min(shot.width, x + w + inset) - ax, Math.min(shot.height, y + h + inset) - ay]
    : [0, 0, shot.width, shot.height]
  const url = picture(job, shot.hash)
  const choose = (v: number) => {
    select(v)
    setZoom(false)
  }
  return (
    <div className="af-regions">
      <div className="af-picker">
        <button
          aria-label={msgText('workshop.previousPositionLocalization')}
          disabled={!index}
          onClick={() => choose(index - 1)}
        >
          <ChevronLeft />
        </button>
        <select
          aria-label={msgText('workshop.selectOriginalFilmPositioning')}
          value={index}
          onChange={(e) => choose(+e.target.value)}
        >
          {readings.map((v, i) => (
            <option value={i} key={i}>
              {i + 1} / {readings.length}　{$t(v.feature)} ·{' '}
              {$t(groups[photos.find((q) => q.id === v.source)?.group ?? ''])}
            </option>
          ))}
        </select>
        <button
          aria-label={msgText('workshop.nextLocation')}
          disabled={index === readings.length - 1}
          onClick={() => choose(index + 1)}
        >
          <ChevronRight />
        </button>
      </div>
      <button
        className="af-photo"
        type="button"
        aria-label={
          zoom ? msgText('workshop.lookAtTheFullOriginalImage') : msgText('workshop.zoomToLocateArea')
        }
        onClick={() => setZoom(!zoom)}
      >
        <svg
          viewBox={box.join(' ')}
          preserveAspectRatio="xMidYMid meet"
          role="img"
          aria-label={$t(mark.feature)}
        >
          <image key={shot.hash} href={url} width={shot.width} height={shot.height} />
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            fill="none"
            stroke="#00161c"
            strokeWidth={4}
            vectorEffect="non-scaling-stroke"
          />
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            fill="none"
            stroke="#55ffe5"
            strokeWidth={2}
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        <span>
          {zoom ? <ZoomOut /> : <ZoomIn />}
          {zoom ? msgText('workshop.fullAtlas') : msgText('atlas.zoomIn')}
        </span>
      </button>
      <div className="af-caption">
        <span>
          {$t(groups[shot.group])} · {$t(shot.width)} × {$t(shot.height)}
        </span>
        <a href={url} target="_blank" rel="noreferrer">
          {msgText('workshop.originalPhoto')}
          <ArrowUpRight />
        </a>
      </div>
      <div aria-live="polite">
        <h3>
          <span data-use={mark.use}>{$t(uses[mark.use])}</span>
          {$t(mark.feature)}
        </h3>
        <p>{$t(mark.finding)}</p>
        <small>
          {$t(shot.label)}　·　{shot.id}
        </small>
      </div>
    </div>
  )
}
function ViewReport({ report, job }: { report: ViewNotes; job: string }) {
  const [index, set] = useState(() =>
    Math.max(
      0,
      report.views.findIndex((v) => v.note.includes('退回项')),
    ),
  )
  const q = report.views[index]
  if (!q) return null
  return (
    <div className="af-regions">
      <p className="vi-hint">
        {msgText('builder.no')} {$t(report.frame)} {msgText('workshop.frame3')}{' '}
        {report.issues
          ? msgText('workshop.retiredAssemblyWorkspaceBelowIsTheInspection')
          : msgText('workshop.independentReviewPassedValidOnlyForAssumed')}
      </p>
      <div className="af-tabs">
        {report.views.map(({ view }, i) => (
          <button key={view} aria-pressed={i === index} onClick={() => set(i)}>
            {$t(views[view])}
          </button>
        ))}
      </div>
      <a className="af-render" href={picture(job, q.hash)} target="_blank" rel="noreferrer">
        <img
          key={q.hash}
          src={picture(job, q.hash)}
          alt={msgText('workshop.inspectionRender', views[q.view] ?? q.view)}
        />
      </a>
      <p>{$t(q.note)}</p>
    </div>
  )
}
function Sheet({
  p,
  live,
  project,
  close,
}: {
  p: Ticket
  live: string | null
  project: ProjectLink
  close: () => void
}) {
  const box = useRef<HTMLDialogElement>(null)
  const [tab, set] = useState('evidence'),
    [data, show] = useState<AssemblyReport | null>(null),
    [error, warn] = useState(''),
    [retry, request] = useState(0)
  const { finishSurvey: survey, finishModel: model, finishInspect: review } = p.tasks
  useEffect(() => {
    const node = box.current
    if (!node) return
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => {
    const ctrl = new AbortController()
    warn('')
    get<AssemblyReport>('crew/' + p.key + '/fit', ctrl.signal)
      .then((v) => {
        if (!ctrl.signal.aborted) show(v)
      })
      .catch((e: unknown) => {
        if (!ctrl.signal.aborted) {
          show(null)
          warn(errorMessage(e))
        }
      })
    return () => ctrl.abort()
  }, [p.key, survey?.metrics?.proof, model?.metrics?.proof, review?.metrics?.proof, retry])
  const ready =
    review?.state === 'done' && data?.model && data.model.hash === review.metrics?.asset
      ? data.review
      : undefined
  const hasReview = ready || data?.returned
  const content = tab === 'views' && !hasReview ? 'evidence' : tab
  const tabs = [
    ['evidence', '原片定位'],
    ['limits', '装配依据'],
    ['views', ready ? '独立复检' : data?.returned ? '退回记录' : '独立复检'],
  ] as const
  return (
    <dialog
      ref={box}
      className="vi-sheet af-sheet"
      onClick={(e) => {
        if (e.target === box.current) close()
      }}
      aria-labelledby="af-title"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
    >
      <div className="vi-shell">
        <header>
          <div>
            <small>
              {$t(p.name)}　/　r{$t(p.rev)}　{msgText('workshop.estimatedEdition')}
            </small>
            <h2 id="af-title">{msgText('workshop.goldenAppearanceWithSilverBareBoard')}</h2>
          </div>
          <button onClick={close} aria-label={msgText('workshop.closeAssemblyRecord2')}>
            <X />
          </button>
        </header>
        <div className="vi-scroll">
          {error ? (
            <p role="alert">
              {$t(error)} <button onClick={() => request(retry + 1)}>{msgText('shell.retry')}</button>
            </p>
          ) : !data ? (
            <p>{msgText('workshop.readingWorkspaceRecord')}</p>
          ) : (
            <>
              <p className="vi-prior">
                {data.photos.length} {msgText('workshop.zhangOriginalFilm')} {data.readings.length}{' '}
                {msgText('workshop.positioning')} {$t(data.contacts)} {msgText('workshop.aContactPoint')}　
                {ready
                  ? msgText('workshop.assemblyReviewCompletedAwaitingYourVerification')
                  : msgText('workshop.assemblyIndependentReview', phase(model), phase(review))}
              </p>
              <div className="vi-tabs">
                {tabs.map(([k, name]) => (
                  <button
                    key={k}
                    disabled={k === 'views' && !hasReview}
                    aria-pressed={content === k}
                    onClick={() => set(k)}
                  >
                    {$t(name)}
                    {k === 'views' && <small>{hasReview ? 6 : 0}/6</small>}
                  </button>
                ))}
              </div>
              {content === 'evidence' && <Regions data={data} job={p.key} key={data.proof} />}
              {content === 'limits' && (
                <div className="af-notes">
                  <h3>{msgText('workshop.measurementAndAlignment')}</h3>
                  <p>{$t(data.fit)}</p>
                  {data.model && model?.state === 'done' && (
                    <>
                      <h3>
                        {msgText('builder.no')} {$t(data.model.frame)} {msgText('workshop.frame3')}{' '}
                        {$t(data.parts)} {msgText('atlas.parts')}
                      </h3>
                      {data.model.items.map((i) => (
                        <details className="vi-row" key={i.id}>
                          <summary>
                            <b>{$t(i.name)}</b>
                            <ChevronRight />
                          </summary>
                          <p>{$t(i.detail)}</p>
                          {live && (
                            <a
                              href={live + '/part/' + encodeURIComponent(i.id) + '?view=detail'}
                              onClick={close}
                            >
                              {msgText('workshop.viewAssemblyPosition')} <ArrowUpRight />
                            </a>
                          )}
                        </details>
                      ))}
                    </>
                  )}
                  <h3>{msgText('workshop.unverifiedPortions')}</h3>
                  <ul>
                    {[
                      ...new Set([
                        ...data.limits,
                        ...((model?.state === 'done' && data.model?.limits) || []),
                        ...(ready?.limits ?? []),
                      ]),
                    ].map((q) => (
                      <li key={q}>{$t(q)}</li>
                    ))}
                  </ul>
                </div>
              )}
              {content === 'views' && hasReview && (
                <>
                  <ViewReport report={hasReview} key={hasReview.at} job={p.key} />
                  {ready && data.returned && (
                    <details className="vi-row">
                      <summary>
                        {msgText('workshop.theLastReturnedItemNumber')} {$t(data.returned.frame)}{' '}
                        {msgText('workshop.frame')}
                        <ChevronRight />
                      </summary>
                      <ViewReport report={data.returned} job={p.key} />
                    </details>
                  )}
                </>
              )}
            </>
          )}
        </div>
        <footer className="vi-links">
          <a href={project(p.id, 'bom/donor')} onClick={close}>
            {msgText('workshop.sampleAnnotation')}
            <ArrowUpRight />
          </a>
          {live && (
            <a href={live} onClick={close}>
              {msgText('shell.livePreview')}
              <ArrowUpRight />
            </a>
          )}
        </footer>
      </div>
    </dialog>
  )
}
export function AssemblyEvidence({
  p,
  live,
  project,
}: {
  p: Ticket
  live: string | null
  project: ProjectLink
}) {
  const [open, show] = useState(false)
  const { finishSurvey: survey, finishModel: model, finishInspect: review } = p.tasks
  if (!p.donor || survey?.state !== 'done') return null
  return (
    <>
      <button
        type="button"
        className="vi-entry"
        aria-label={msgText('workshop.openAssemblyRecord')}
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <ScanLine />
        <strong>{msgText('workshop.assemblyRecord4')}</strong>
        <span>
          {msgText('workshop.originalFilmPositioning')} {$t(survey.metrics?.regions ?? 0)}{' '}
          {msgText('builder.locations')}
        </span>
        <span className="vi-wide">
          {msgText('workshop.fullyAssembled')} {$t(phase(model))}
        </span>
        <span className="vi-view">
          {review?.state === 'done'
            ? msgText(
                'workshop.independentReview6',
                Array.isArray(review.metrics?.views)
                  ? review.metrics.views.length
                  : (review.metrics?.views ?? 0),
              )
            : review?.state === 'running'
              ? msgText('workshop.reviewingFromSixPerspectives')
              : p.feedback?.some((q) => q.by === 'finishInspect')
                ? msgText('workshop.viewReturnedRecords')
                : msgText('workshop.pendingIndependentReview')}
        </span>
        <ChevronRight />
      </button>
      {open && <Sheet {...{ p, live, project }} close={() => show(false)} />}
    </>
  )
}
