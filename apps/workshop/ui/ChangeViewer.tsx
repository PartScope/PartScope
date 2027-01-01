import { stageMotion } from './stageMotion.ts'
import type { FrameModel, Component } from '../engine/project-types.ts'
import type { DifferenceRequest } from './crewTypes.ts'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, ChevronLeft, ChevronRight, LoaderCircle, RotateCw, X } from 'lucide-react'
import { errorMessage, get } from './api'
import { mountStage } from '../lib/stage'
import './ChangeViewer.css'

type Stage = ReturnType<typeof mountStage>
type Plan = NonNullable<Parameters<Stage['arrange']>[0]>
type Difference = Extract<
  ReturnType<typeof import('../engine/crew/feedback-checks.ts').feedbackPair>,
  { parts: object[] }
>
type PartChange = Difference['parts'][number]
type ComparisonResult = {
  parts: (PartChange & { after: string; before: string })[]
  prior: number
  latest: string
}

// Freeze a view in the common engineering coordinates. The old assembly
// can be missing the entire subject. Framing it from its own AABB would
// silently pan or zoom the inspection and obscure the change.
function displayFrame(model: Difference['after'] | Difference['before']): Parameters<typeof mountStage>[2] {
  return { ...model, components: model.components.map((p) => ({ ...p, ...stageMotion(p) })) }
}
function crop(model: Pick<FrameModel, 'dimensions' | 'components'>, p: Component): Plan {
  const side = p.side === 'back' ? -1 : 1
  const [w, h, d] = p.size
  const plan: Plan = {
    instant: true,
    frame: [],
    view: 'detail',
    center: p.center,
    resetMuted: true,
    up: [0, 1, 0],
    direction: [0.1, -0.18, side],
    width: w * 1.6 + d,
    fitHeight: h * 1.53 + d * 0.54,
  }
  if (p.id === 'DIMM2_CARD' || p.id === 'DIMM2') {
    const module = p.id === 'DIMM2_CARD'
    return {
      ...plan,
      center: module ? [model.dimensions.width * 0.54, p.center[1], 6] : [p.center[0], p.center[1], 9],
      width: module ? model.dimensions.width * 1.105 : Math.max(h * 1.16, 154),
      fitHeight: module ? 192 : 102,
      hidden: new Set<string>(),
      direction: module ? [0.07, -0.21, 1] : [1, -0.24, 0.74],
      up: module ? [0, 1, 0] : [0, 0, 1],
    }
  }
  if (p.id === 'IO_SHIELD' || p.role === 'io-shield') {
    const x = w < h,
      axis = x ? 0 : 1
    const edge = p.center[axis] < (x ? model.dimensions.width : model.dimensions.height) / 2 ? -1 : 1
    return {
      ...plan,
      hidden: new Set<string>(),
      width: Math.max(w, h) * 1.13,
      fitHeight: d * 1.23,
      direction: x ? [edge, 0, 0.012] : [0, -edge, 0.012],
      up: [0, 0, 1],
    }
  }
  const lid =
    p.id.endsWith('_PCH') &&
    model.components.find(
      (q) =>
        q.kind === 'spreader' && q.id === p.id.slice(0, -4) && q.side === p.side && q.parent === p.parent,
    )
  if (lid) plan.hidden = new Set([lid.id, lid.id + '_RETAINERS'])
  else if (['guard', 'spreader', 'label'].includes(p.kind)) plan.hidden = new Set<string>()
  return plan
}
const poseKey = (stage: Stage) => {
  const { eye, aim, up } = stage.pose()
  return JSON.stringify([eye, aim, up].flat().map((v) => v.toFixed(7)))
}
const urlFor = (data: Difference) =>
  '/api/' +
  (data.seq ? 'live/' : 'projects/') +
  encodeURIComponent(data.after.id) +
  (data.seq ? '/frame' : '/model') +
  '?hash=' +
  data.after.hash
export default function ChangeViewer({
  job,
  title,
  request,
  close,
}: {
  job: string
  title: string
  request: DifferenceRequest
  close: () => void
}) {
  const modal = useRef<HTMLDialogElement>(null),
    rig = useRef<HTMLDivElement>(null)
  const [result, publish] = useState<ComparisonResult | null>(null),
    [issue, fail] = useState(''),
    [step, show] = useState(''),
    [index, select] = useState(0),
    [at, split] = useState(50),
    [retry, reload] = useState(0)
  const pick = result?.parts[index]
  useEffect(() => {
    const node = modal.current
    if (!node) return
    if (!node.open) node.showModal()
    return () => {
      if (node.open) node.close()
    }
  }, [])
  useEffect(() => {
    const ac = new AbortController(),
      signal = ac.signal
    let stage: Stage | null | undefined, timeout: ReturnType<typeof setTimeout> | undefined
    const images: string[] = []
    const query = new URLSearchParams({
      item: request.key,
      before: request.baseline.asset,
      after: request.asset,
    })
    const path = 'crew/' + encodeURIComponent(job) + '/difference?' + query
    const check = () => signal.throwIfAborted()
    const release = () => {
      clearTimeout(timeout)
      stage?.close()
      stage = null
    }
    const work = async () => {
      show('正在核对原留言与模型版本')
      const data = await get<Difference>(path, signal)
      check()
      const parts = data.parts.slice(0, 6).map((p) => {
        const component = data.after.components.find((q) => q.id === p.id)
        if (!component) throw Error('Missing component ' + p.id)
        return { ...p, plan: crop(data.after, component), before: '', after: '', camera: '' }
      })
      if (!parts.length) throw Error('本版没有可对齐的分件')
      show('正在渲染修改后的模型')
      const host = rig.current
      if (!host) return
      const wait = new Promise<void>((ok, reject) => {
        timeout = setTimeout(() => reject(Error('加载模型超时，请稍后重试')), 48000)
        stage = mountStage(host, urlFor(data), displayFrame(data.after), (v) => {
          if (v.error) reject(Error(v.error))
          if (v.loaded && v.progress === 'ready') ok()
        })
        signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      })
      await wait
      clearTimeout(timeout)
      check()
      if (!stage) return
      for (const which of ['after', 'before'] as const) {
        if (which === 'before') {
          show('正在用同一机位重放 r' + data.prior)
          const ok = await stage.replace('/api/' + path + '&blob=before', displayFrame(data.before))
          check()
          if (!ok) throw Error('旧版读取中断')
        }
        for (const p of parts) {
          stage.arrange(p.plan)
          const out = await stage.capture()
          check()
          if (which === 'after') p.camera = poseKey(stage)
          else if (p.camera !== poseKey(stage)) throw Error('两次取景不一致，已停止对比')
          p[which] = URL.createObjectURL(out)
          images.push(p[which])
        }
      }
      release()
      publish({ parts, prior: data.prior, latest: data.seq ? '预览帧 ' + data.seq : '检入 r' + data.rev })
    }
    work()
      .catch((e: unknown) => {
        if (!signal.aborted) fail(errorMessage(e) || '无法载入对比')
      })
      .finally(release)
    return () => {
      ac.abort()
      release()
      for (const url of images) URL.revokeObjectURL(url)
    }
  }, [job, request, retry])
  return (
    <dialog
      className="ps-diff"
      aria-label={msgText('workshop.feedbackBeforeAndAfterComparison')}
      ref={modal}
      onCancel={close}
      onClick={(e) => {
        if (e.target === modal.current) close()
      }}
    >
      <article>
        <header>
          <div>
            <small>
              {$t(title)}　{msgText('workshop.rearViewComparison')}
            </small>
            <h2>{msgText('workshop.feedbackBeforeAndAfter')}</h2>
          </div>
          <button type="button" aria-label={msgText('workshop.disableFeedbackComparison')} onClick={close}>
            <X />
          </button>
        </header>
        <div ref={rig} aria-hidden="true" className="ps-diff-render" />
        {!result || !pick ? (
          <div role="status" className="ps-diff-loading">
            {issue ? (
              <>
                <span>{$t(issue)}</span>
                <button
                  type="button"
                  onClick={() => {
                    fail('')
                    reload((x) => x + 1)
                  }}
                >
                  <RotateCw />
                  {msgText('atlas.reload')}
                </button>
              </>
            ) : (
              <>
                <LoaderCircle className="cw-spin" />
                <span>{$t(step)}</span>
              </>
            )}
          </div>
        ) : (
          <>
            <nav aria-label={msgText('workshop.compareComponents')}>
              {result.parts.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  aria-pressed={i === index}
                  onClick={() => {
                    select(i)
                    split(50)
                  }}
                >
                  {$t(p.label)}
                </button>
              ))}
            </nav>
            <div className="ps-diff-bar">
              <span>
                {msgText('workshop.feedbackWhenR')}
                {$t(result.prior)}
              </span>
              <span>
                {$t(result.latest)}　·　
                {request.status === 'verified' && !request.reviewIssues?.length
                  ? msgText('workshop.feedbackHasBeenVerified')
                  : msgText('workshop.pendingReview3')}
              </span>
            </div>
            <div
              className="ps-diff-stage"
              style={{ '--split': at + '%' } as React.CSSProperties & { '--split': string }}
            >
              <img src={pick.after} alt={msgText('workshop.inTheNewVersion', pick.label)} draggable="false" />
              <img
                className="ps-diff-front"
                src={pick.before}
                alt={msgText('workshop.areaContainingAtTheTimeOfFeedback', pick.label)}
                draggable="false"
              />
              <div className="ps-diff-handle" hidden={at === 0 || at === 100} aria-hidden="true">
                <i>
                  <ChevronLeft />
                  <ChevronRight />
                </i>
              </div>
              <input
                aria-label={msgText('workshop.feedbackBeforeAfterBoundary')}
                type="range"
                min="0"
                max="100"
                value={at}
                aria-valuetext={msgText('workshop.atTheTimeOfFeedback', at)}
                onChange={(e) => split(+e.target.value)}
              />
            </div>
            <footer>
              <div aria-label={msgText('workshop.comparisonMethod')}>
                {(
                  [
                    [100, msgText('workshop.whenProvidingFeedback2')],
                    [50, msgText('workshop.comparison')],
                    [0, msgText('workshop.modifiedAfter')],
                  ] as const
                ).map(([v, text]) => (
                  <button key={v} type="button" aria-pressed={at === v} onClick={() => split(v)}>
                    {$t(text)}
                  </button>
                ))}
              </div>
              <a href={request.links[pick.id]} onClick={close}>
                {msgText('workshop.enter3dCloseUp')} <ArrowUpRight />
              </a>
            </footer>
            <p>
              {pick.prior
                ? msgText('workshop.theOriginalModelHasTrianglesWithThis', pick.prior.toLocaleString())
                : msgText('workshop.noEntityWithThisNumberWasFound')}
              {msgText('workshop.newModelHas')} {pick.now.toLocaleString()}{' '}
              {msgText('workshop.aTriangularFace')}
              {pick.id.endsWith('_PCH') ? msgText('workshop.moveTheCorrespondingHeatSinksAwayFrom') : $t('')}
            </p>
          </>
        )}
      </article>
    </dialog>
  )
}
