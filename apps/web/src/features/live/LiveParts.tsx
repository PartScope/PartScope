import type { Stream, Part, LiveModel, LiveStage, Interaction, PartRequest } from './types.ts'
import type { StageStatus } from '@partscope/renderer/studio/types'
import type { PackagePlate } from '../atlas/PackageCompare.tsx'
import { $t, msgText, getLocale } from '@partscope/i18n'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Box,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  EyeOff,
  Focus,
  Layers3,
  Link2,
  ListFilter,
  MoveUpRight,
  PanelLeft,
  Search,
  Undo2,
  X,
} from 'lucide-react'
import {
  backAssembly,
  bareParts,
  exteriorPart,
  candidates,
  coverFor,
  packagedChip,
  plugInCard,
  hasDonor,
  origins,
  overlayPart,
  partLink,
  readPartLink,
  resolvePart,
  shield,
  stageView,
  travels,
} from './LivePartView.ts'
import './live-parts.css'
import PackageCompare from '../atlas/PackageCompare.tsx'
import { overviewView } from './LivePartView.ts'

export function usePartRequest(active: boolean) {
  const [request, set] = useState<PartRequest>(null)
  useEffect(() => {
    if (!active) {
      set(null)
      return
    }
    const changed = () => set(readPartLink(location.hash))
    changed()
    window.addEventListener('hashchange', changed)
    return () => window.removeEventListener('hashchange', changed)
  }, [active])
  return request
}
const scopeName = (p: Part) =>
  overlayPart(p) ? '原件与样板合并' : hasDonor(p) ? '样板推断' : exteriorPart(p) ? '外观推定' : '目标分件'
const mm = (n: number) => n.toLocaleString(getLocale(), { maximumFractionDigits: 3 })
const sizeOf = (p: Part) => (p?.size?.length ? p.size.map(mm).join(' × ') + ' mm' : '本帧未提供尺寸')
function Popover({
  label,
  close,
  children,
}: {
  label: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  React.useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const active = document.activeElement
    dialog.showModal()
    dialog.querySelector('input')?.focus()
    return () => {
      dialog.close()
      if (active instanceof HTMLElement && active.isConnected) active.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      className="lp-dialog"
      aria-label={$t(label)}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <article>
        <header>
          <h2>{$t(label)}</h2>
          <button
            className="lp-icon"
            title={msgText('builder.off')}
            aria-label={msgText('workshop.closeDialog')}
            onClick={close}
          >
            <X />
          </button>
        </header>
        {children}
      </article>
    </dialog>
  )
}
function Finder({
  model,
  pick,
  close,
  scope,
  selected,
}: {
  model: LiveModel
  pick: (part: Part) => void
  close: () => void
  scope: ReturnType<typeof origins>
  selected?: string
}) {
  const [query, search] = useState(''),
    [tab, setTab] = useState('all'),
    [page, next] = useState(0)
  const groups: [string, string][] = [
    ['all', '全部'],
    ['movable', '可分离'],
  ]
  if (scope) groups.push(['target', '目标外观'], ['relative', '参照推断'])
  const list = useMemo(() => candidates(model, query, tab), [model, query, tab])
  const count = Math.max(1, Math.ceil(list.length / 36)),
    n = Math.min(page, count - 1),
    onPage = list.slice(n * 36, n * 36 + 36)
  const pane = useRef<HTMLDivElement>(null),
    input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (pane.current) pane.current.scrollTop = 0
  }, [query, n, tab])
  return (
    <Popover label={msgText('shell.livePartCloseup')} close={close}>
      <label className="lp-find">
        <Search />
        <input
          ref={input}
          type="search"
          placeholder={msgText('workshop.enterPartNameNumberOrSilkscreen')}
          aria-label={msgText('workshop.searchPartsForThisFrame')}
          value={query}
          onChange={(e) => {
            search(e.target.value)
            next(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && onPage[0] && !e.nativeEvent.isComposing) {
              e.preventDefault()
              pick(onPage[0])
            }
          }}
        />
      </label>
      <div className="lp-pages">
        <div className="lp-choice" role="group" aria-label={msgText('workshop.filterComponents')}>
          {groups.map(([k, v]) => (
            <button
              key={k}
              aria-pressed={tab === k}
              onClick={() => {
                setTab(k)
                next(0)
              }}
            >
              {$t(v)}
            </button>
          ))}
        </div>
        <span role="status">
          {list.length} {msgText('builder.positions2')}
        </span>
        {count > 1 && (
          <div className="lp-steps">
            <button
              className="lp-icon"
              aria-label={msgText('workshop.previousComponent')}
              disabled={!n}
              onClick={() => next(n - 1)}
            >
              <ChevronLeft />
            </button>
            <span>
              {n + 1} / {$t(count)}
            </span>
            <button
              className="lp-icon"
              aria-label={msgText('workshop.nextPart')}
              disabled={n + 1 === count}
              onClick={() => next(n + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
      <div className="lp-list" ref={pane} aria-label={msgText('workshop.componentBreakdownForThisFrame')}>
        {onPage.map((p) => (
          <button
            type="button"
            key={p.id}
            onClick={() => pick(p)}
            aria-pressed={selected === p.id}
            data-member={p.id}
          >
            <div>
              <b>{$t(p.label || p.id)}</b>
              <small>{p.id}</small>
            </div>
            {scope ? (
              <em data-source={hasDonor(p) || exteriorPart(p) ? 'sample' : 'target'}>{$t(scopeName(p))}</em>
            ) : (
              <small>
                {p.side === 'back'
                  ? msgText('builder.back')
                  : p.side === 'front'
                    ? msgText('atlas.front')
                    : $t('')}
              </small>
            )}
            <ChevronRight />
          </button>
        ))}
        {!onPage.length && (
          <div className="lp-empty" role="status">
            {msgText('workshop.noPartMatchesInThisFrame')}
            {(query || tab !== 'all') && (
              <button
                className="lp-clear"
                onClick={() => {
                  search('')
                  setTab('all')
                  next(0)
                  input.current?.focus()
                }}
              >
                {msgText('workshop.clearFilter')}
              </button>
            )}
          </div>
        )}
      </div>
      <footer>{msgText('workshop.selectAComponentToViewItsAssembly')}</footer>
    </Popover>
  )
}
const labelFor = (map: Record<string, string>, id?: string) => (id ? map[id] : undefined)
const confidence = (part: Part, model: LiveModel) =>
  part?.evidenceKind === 'design'
    ? '原创设计'
    : labelFor(
        {
          observed: model?.skill?.evidenceKind === 'measurement' ? '工程可见' : '照片可见',
          verified: '原厂或实测',
          corroborated: '多源印证',
          inferred: '结构推定',
          unknown: '待核实',
        },
        part.level,
      )
function EvidenceDetails({
  part,
  stream,
  model,
  close,
}: {
  part: Part
  stream: Stream
  model: LiveModel
  close: () => void
}) {
  const label = confidence(part, model)
  return (
    <Popover label={msgText('shell.livePartEvidence')} close={close}>
      <div className="lp-provenance">
        <section>
          <small>
            {part.id}　·　{$t(label)}
          </small>
          <h3>{$t(part.label || part.id)}</h3>
          <p>
            {msgText('workshop.modelBoundingDimensions')}　{$t(sizeOf(part))}
          </p>
          {part.description && <p>{$t(part.description)}</p>}
        </section>
        <section>
          <small>{msgText('workshop.evidenceScope')}</small>
          <p>{$t(part.detail || msgText('shell.liveMissingMeasurements'))}</p>
          {stream.draft && <p>{msgText('workshop.currentlyViewingWorkspacePreviewUpdatedWithThis')}</p>}
          <a href={'#workshop/' + stream.id + '/sources'}>
            {msgText('workshop.viewWorkOrderEvidenceLibrary')} <ArrowUpRight />
          </a>
          <a href={'#workshop/' + stream.id + '/bom'}>
            {model?.skill?.evidenceKind === 'measurement'
              ? msgText('workshop.viewEngineeringAnnotations')
              : msgText('workshop.viewPhotoAnnotations')}{' '}
            <ArrowUpRight />
          </a>
        </section>
      </div>
    </Popover>
  )
}
function OriginDetails({
  scope,
  part,
  stream,
  close,
}: {
  part?: Part
  stream: Stream
  scope: NonNullable<ReturnType<typeof origins>>
  close: () => void
}) {
  const ref = part?.source
  return (
    <Popover label={msgText('shell.liveAssemblySource')} close={close}>
      <div className="lp-provenance">
        <section>
          <small>{msgText('workshop.targetPhysicalItem')}</small>
          <h3>{$t(scope.target)}</h3>
          <p>
            {msgText('workshop.caseLightGuideBoardEdgeAndConnection')} {$t(scope.remaining)}{' '}
            {msgText('workshop.anIndependentComponentBasedOnOnSite')}
          </p>
          <a href={'#workshop/' + stream.id + '/bom'}>
            {msgText('workshop.viewTargetOriginalFilmAnnotations')} <ArrowUpRight />
          </a>
        </section>
        <section>
          <small>{msgText('workshop.authorizationReferenceInference')}</small>
          <h3>{$t(scope.donor)}</h3>
          <p>
            {msgText('workshop.internalLayoutDerivedFromAnotherSampleTotal')} {$t(scope.layout)}{' '}
            {msgText('workshop.aPosition')}
            {scope.stock ? msgText('phrases.sharedPartVersionsReused', scope.stock) : $t('')}
            {msgText('workshop.theGpuChipModelRoutingSolderBalls')}
          </p>
          {scope.overlay > 0 && (
            <p>
              {$t(scope.overlay)} {msgText('workshop.thisOriginalComponentHasBeenOverlaidWith')}
            </p>
          )}
          <a href={'#workshop/' + stream.id + '/bom/donor'}>
            {msgText('workshop.viewReferencePhotoAnnotations')} <ArrowUpRight />
          </a>
        </section>
        {part && (
          <section>
            <small>
              {$t(scopeName(part))}　·　{part.id}
            </small>
            <h3>{$t(part.label)}</h3>
            <p>
              {$t(sizeOf(part))}　
              {part.side === 'back'
                ? msgText('builder.back')
                : part.side === 'front'
                  ? msgText('atlas.front')
                  : $t('')}
            </p>
            {(ref?.detail || part.detail) && <p>{$t(ref?.detail || part.detail)}</p>}
            {exteriorPart(part) && part.proof && (
              <small>
                {msgText('workshop.appearanceReference')}　{$t(part.proof)}
              </small>
            )}
            {(ref?.stockKey || ref?.id) && <p>{$t([ref.id, ref.stockKey].filter(Boolean).join(' · '))}</p>}
            {ref?.hash && <code>{ref.hash}</code>}
          </section>
        )}
      </div>
    </Popover>
  )
}

export default function LiveParts({
  host,
  model,
  stream,
  stage,
  interact,
  status,
  ready,
  options,
  request,
  sequence,
}: {
  host: React.RefObject<HTMLDivElement | null>
  model: LiveModel
  stream: Stream
  stage: React.RefObject<LiveStage | null>
  interact: React.RefObject<Interaction | null>
  status: Partial<StageStatus>
  ready: boolean
  options: [string, string][]
  request: PartRequest
  sequence: number
}) {
  const selected = model.components.find((p) => p.id === status.target)
  const plates = model.skill?.packages || []
  const plate = plates.find((p) => selected && p.parts.includes(selected.id))
  const [sample, sampleFor] = useState('')
  function displayPackage(item: PackagePlate, reference: boolean) {
    const part =
      selected && item.parts.includes(selected.id)
        ? selected
        : model.components.find((c) => item.parts.includes(c.id))
    if (!part) return
    pick(part, 'detail', true)
    sampleFor(reference ? item.id : '')
    show('')
  }
  useEffect(() => {
    if (sample && (!plate || plate.id !== sample || !ready)) {
      sampleFor('')
      return
    }
    if (ready) stage.current?.act('sample', sample || null)
  }, [sample, plate?.id, ready, stage])
  const io = model.components.find(shield),
    scope = origins(stream, model)
  const heat = coverFor(model, selected),
    chip = packagedChip(model, selected)
  const socket = selected && model.skill?.boardPoses?.sockets?.[selected.id]
  const socketOwner =
    selected &&
    Object.entries(model.skill?.boardPoses?.sockets || {}).find(([, poses]) =>
      poses.detail?.hidden?.includes(selected.id),
    )?.[0]
  const rear = useMemo(() => backAssembly(model), [model])
  const plug = useMemo(() => plugInCard(model), [model])
  const cartridge = plug && (selected === plug.root || selected === plug.socket)
  const motion = cartridge ? plug.root : selected
  const [dialog, show] = useState(''),
    [mode, setMode] = useState(''),
    [alert, report] = useState(''),
    [share, setShare] = useState('')
  const current = useRef<{ tag: string; id: string; mode: string } | null>(null),
    handled = useRef<PartRequest>(null),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const available = stream.source !== 'prefab' || !!scope
  const tag = stream.id + '|' + (model.edition || model.hash)
  function message(text: string) {
    clearTimeout(timer.current)
    report(text)
    if (text) timer.current = setTimeout(() => report(''), 5000)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  function pick(p: Part | undefined, next = 'detail', direct = false) {
    if (!ready || !stage.current) return
    if (!p) {
      message('本帧尚未包含指定的分件')
      return
    }
    if (!available && ['inside', 'back'].includes(next)) {
      message('当前只核实了外观分件')
      return
    }
    try {
      if (next === 'inside' && scope) {
        // The independently registered sample is seated on the negative-Z
        // side. Removing the verified covers alone must not hide these parts.
        const hidden = bareParts(model)
        stage.current.arrange({
          view: 'inside',
          direction: [0.04, -0.11, -1],
          up: [0, 1, 0],
          target: p.id,
          hidden,
          resetMuted: true,
          instant: direct,
        })
      } else
        stageView(stage.current, model, p, next, {
          tight: (host.current?.clientWidth ?? 720) < 720,
          instant: direct,
        })
      current.current = { tag, id: p.id, mode: next }
      setMode(next)
      show('')
      message('')
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      message(e.message)
    }
  }
  function general(view?: string) {
    current.current = null
    setMode('')
    show('')
    message('')
    if (view === 'inside' && scope) {
      const hidden = bareParts(model)
      stage.current?.arrange({
        view: 'inside',
        direction: [0.04, -0.11, -1],
        up: [0, 1, 0],
        hidden,
        resetMuted: true,
        yaw: 170,
      })
    } else if (view && stage.current) {
      if (!overviewView(stage.current, model, view)) stage.current.act('view', view)
    } else stage.current?.act('reset')
  }
  interact.current = {
    reset: () => general(),
    select: (id: string) => {
      const p = model.components.find((p) => p.id === id)
      if (p && plug?.ids.has(id) && (p.kind === 'spreader' || p.id === 'DIMM2_HINGE' || p.hotspot === false))
        pick(plug.root)
      else if (p && p.hotspot !== false) pick(p)
      else if (selected) general()
    },
  }
  useEffect(() => {
    if (!ready) return
    const prev = current.current
    if (request && request !== handled.current && (request.id === stream.id || request.id === 'current')) {
      if (
        request.seq &&
        (sequence !== request.seq ||
          !stream.steps?.some((s) => s.seq === request.seq && s.hash === model.hash))
      )
        return
      const dest = resolvePart(stream, request)
      if (
        (dest?.saved && model.hash !== stream.saved?.hash) ||
        (dest?.step && model.hash !== dest.step.hash) ||
        (!dest &&
          stream.model?.hash !== model.hash &&
          stream.model?.components.some((v) => v.id === request.part))
      )
        return
      handled.current = request
      if (request.frame && request.frame !== model.hash) {
        message('链接对应的预览帧已更换')
        return
      }
      pick(
        model.components.find((p) => p.id === request.part),
        request.view,
        true,
      )
      return
    }
    if (prev && tag !== prev.tag) {
      const p = model.components.find((p) => p.id === prev.id)
      if (p) pick(p, prev.mode, true)
      else {
        general()
        message('新帧未保留原选件，已显示整件')
      }
    }
  }, [ready, tag, request, sequence, stream.id])
  useEffect(() => {
    if (!ready) show('')
  }, [ready])
  async function copy() {
    if (!selected) return
    const step = stream.steps?.some((s) => s.seq === sequence && s.hash === model.hash) ? sequence : undefined
    const link =
      location.href.split('#')[0] +
      partLink(
        stream.id,
        selected.id,
        mode || 'detail',
        step,
        model.hash,
        model.hash === stream.saved?.hash && stream.saved?.hash !== stream.model?.hash,
      )
    try {
      await navigator.clipboard.writeText(link)
      message('已复制特写链接')
    } catch {
      setShare(link)
      show('link')
    }
  }
  const exposed = cartridge && (mode === 'uncover' || mode === 'reverseCard')
  const picked = !!selected && ready
  const lane = cartridge
    ? labelFor(
        {
          detail: '竖插 · 内存侧',
          outside: '竖插 · 板边侧',
          remove: '空槽',
          pull: '整卡拔出',
          uncover: '外侧 · DIMM.2_2',
          reverseCard: '内侧 · DIMM.2_1',
          solo: selected === plug.socket ? '插槽' : '整卡',
        },
        mode,
      ) || '装配'
    : labelFor(
        {
          detail: heat ? '已移开散热装甲' : '装配',
          lift: '装甲分离示意',
          covered: '装甲已装回',
          remove: '已拆下',
          solo: '单件',
          pull: '分离',
          front: '正面',
          back: '背面',
          inside: '裸板',
          explode: '爆炸视图',
        },
        mode,
      ) || '装配'
  const views = options.filter(([key]) => available || !['inside', 'back'].includes(key))
  type Action = [string, string, () => void]
  const extras: (Action | undefined)[] = [
    plug && ['cartridge', 'DIMM.2', () => pick(plug.root)],
    rear && [
      'plate',
      selected === rear.root && mode === 'remove' ? '装背甲' : '拆背甲',
      () => pick(rear.root, selected === rear.root && mode === 'remove' ? 'detail' : 'remove'),
    ],
    io && ['shield', '挡板特写', () => pick(io)],
  ]
  const special = extras.filter((action) => action !== undefined)
  return (
    <>
      <div className="live-view-pills lp-controls" role="group" aria-label={msgText('workshop.previewView')}>
        {plates.length > 0 && (
          <button
            className="lp-open"
            disabled={!ready}
            onClick={() => show('packages')}
            aria-haspopup="dialog"
          >
            <Layers3 />
            {msgText('atlas.compareMarkings')}
          </button>
        )}
        <button
          className="lp-open"
          disabled={!ready}
          onClick={() => show('parts')}
          aria-haspopup="dialog"
          title={msgText('workshop.searchThisFrameSComponentsByNumber')}
        >
          <ListFilter />
          {msgText('workshop.componentCloseUp')}
        </button>
        {plug && (
          <button
            className="lp-shield"
            disabled={!ready}
            onClick={() => pick(plug.root)}
            aria-pressed={!!cartridge}
            title={msgText('workshop.viewExpansionCardsAndDedicatedSlots')}
          >
            <Layers3 />
            DIMM.2
          </button>
        )}
        {rear && (
          <button
            className="lp-shield"
            disabled={!ready}
            onClick={() => pick(rear.root, selected === rear.root && mode === 'remove' ? 'detail' : 'remove')}
            aria-pressed={selected === rear.root && mode === 'remove'}
            title={msgText('workshop.rearRadiatorAndLabelAreAssembledAnd')}
          >
            <Layers3 />
            {selected === rear.root && mode === 'remove'
              ? msgText('workshop.installRearPanel')
              : msgText('workshop.removeRearPanel')}
          </button>
        )}
        {io && (
          <button
            className="lp-shield"
            disabled={!ready}
            onClick={() => pick(io)}
            aria-pressed={selected === io}
            title={$t(io.label)}
          >
            <PanelLeft />
            {msgText('workshop.slotCoverCloseUp')}
          </button>
        )}
        {views.map(([id, t]) => (
          <button
            className="lp-view"
            key={id}
            disabled={!ready}
            onClick={() => general(id)}
            aria-pressed={status.view === id}
          >
            {$t(t)}
          </button>
        ))}
        <label className="lp-view-select">
          <span>
            {$t(views.find(([key]) => key === status.view)?.[1] || msgText('shell.liveSwitchView'))}
          </span>
          <ChevronDown />
          <select
            disabled={!ready}
            aria-label={msgText('workshop.switchView')}
            value={views.some(([v]) => v === status.view) ? status.view : ''}
            onChange={(e) => {
              const key = e.target.value,
                extra = special.find(([id]) => id === key)
              if (extra) extra[2]()
              else general(key)
            }}
          >
            <option value="" disabled hidden>
              {msgText('workshop.switchView')}
            </option>
            <optgroup label={msgText('shell.liveCamera')}>
              {views.map(([v, t]) => (
                <option key={v} value={v}>
                  {$t(t)}
                </option>
              ))}
            </optgroup>
            {special.length > 0 && (
              <optgroup label={msgText('shell.livePartActions')}>
                {special.map(([v, t]) => (
                  <option key={v} value={v}>
                    {$t(t)}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
      </div>
      {scope && (
        <button
          className="lp-origin"
          aria-haspopup="dialog"
          aria-label={msgText('workshop.viewAssemblySource')}
          onClick={() => show('source')}
        >
          <Layers3 />
          <span>{$t(scope.target)}</span>
          <b>
            {$t(scope.donor)} {msgText('workshop.infer')}
          </b>
          <ChevronRight />
        </button>
      )}
      {picked && (
        <div
          className="lp-picked"
          role="group"
          aria-label={msgText('workshop.optionalComponentCloseUp')}
          data-part={selected.id}
          data-view={mode}
        >
          <div className="lp-identity" aria-live="polite">
            <b title={$t(selected.label)}>{$t(selected.label || selected.id)}</b>
            <small title={$t(sizeOf(selected))}>
              {selected.id}　·　
              {$t(
                (socket &&
                  labelFor(
                    {
                      detail: msgText('atlas.pinArray'),
                      lift: msgText('shell.liveCoverRemoved'),
                      covered: msgText('shell.liveCoverFitted'),
                      explode: msgText('shell.liveSocketExploded'),
                    },
                    mode,
                  )) ||
                  lane,
              )}
            </small>
          </div>
          {scope && (
            <button
              className="lp-source"
              data-source={hasDonor(selected) || exteriorPart(selected) ? 'sample' : 'target'}
              onClick={() => show('source')}
            >
              {$t(scopeName(selected))}
            </button>
          )}
          {!scope && confidence(selected, model) && (
            <button
              className="lp-source"
              data-source={['inferred', 'unknown'].includes(selected.level ?? '') ? 'sample' : 'target'}
              title={msgText('workshop.viewDimensionsEvidenceAndUnverifiedStructures')}
              onClick={() => show('basis')}
              aria-haspopup="dialog"
            >
              {$t(confidence(selected, model))}
              <ChevronRight />
            </button>
          )}
          <div className="lp-choice">
            {plate && (
              <button onClick={() => show('packages')} aria-haspopup="dialog">
                {msgText('atlas.compareMarkings')}
              </button>
            )}
            {socketOwner && (
              <button
                onClick={() =>
                  pick(
                    model.components.find((c) => c.id === socketOwner),
                    'lift',
                  )
                }
              >
                <Layers3 />
                {msgText('workshop.removeCoverToViewNeedleBed')}
              </button>
            )}
            {socket && (
              <>
                <button onClick={() => pick(selected, 'covered')} aria-pressed={mode === 'covered'}>
                  <Layers3 />
                  {msgText('atlas.closeCover')}
                </button>
                <button
                  onClick={() => pick(selected, 'lift')}
                  aria-pressed={mode === 'lift' || mode === 'explode'}
                >
                  <MoveUpRight />
                  {msgText('atlas.removeCover')}
                </button>
              </>
            )}
            {heat && (
              <button
                onClick={() => pick(selected, 'covered')}
                aria-pressed={mode === 'covered'}
                title={msgText('phrases.reinstall', heat.label || heat.id)}
              >
                <Layers3 />
                {msgText('builder.reinstall')}
              </button>
            )}
            {heat && travels(heat) && (
              <button
                onClick={() => pick(selected, 'lift')}
                aria-pressed={mode === 'lift'}
                title={msgText('workshop.liftTheRadiatorArmorAlongTheRegistered')}
              >
                <MoveUpRight />
                {msgText('workshop.raise')}
              </button>
            )}
            <button
              onClick={() => pick(selected, cartridge && mode === 'detail' ? 'outside' : 'detail')}
              aria-pressed={mode === 'detail' || (cartridge && mode === 'outside')}
              title={
                heat
                  ? msgText('workshop.removeTheCorrespondingHeatShieldAndInspect')
                  : cartridge && mode === 'detail'
                    ? msgText('workshop.viewPcAssemblyDirectionFromTheMotherboard')
                    : cartridge && mode === 'outside'
                      ? msgText('workshop.viewAssemblyDirectionFromMemorySide')
                      : msgText('workshop.assemblyLocationCloseUp')
              }
            >
              <Focus />
              {socket
                ? msgText('atlas.pinArray')
                : heat
                  ? msgText('systems.removeCover')
                  : cartridge
                    ? mode === 'detail'
                      ? msgText('workshop.edgeSide')
                      : mode === 'outside'
                        ? msgText('workshop.memorySide')
                        : msgText('systems.vertical')
                    : msgText('atlas.assembled')}
            </button>
            {chip && (
              <button onClick={() => pick(chip)} title={$t(chip.label)}>
                <Layers3 />
                {msgText('workshop.lookAtTheChip')}
              </button>
            )}
            {exposed ? (
              <button
                onClick={() => pick(selected, mode === 'uncover' ? 'reverseCard' : 'uncover')}
                title={msgText('workshop.viewTheM2SocketFromThe')}
              >
                <Undo2 />
                {msgText('workshop.flipRear')}
              </button>
            ) : (
              <button
                onClick={() => pick(selected, 'solo')}
                aria-pressed={mode === 'solo'}
                title={msgText('workshop.viewPartIndividually')}
              >
                <Box />
                {cartridge
                  ? selected === plug.socket
                    ? msgText('workshop.baseHousing')
                    : msgText('workshop.fullCard')
                  : msgText('builder.perPart')}
              </button>
            )}
            {cartridge && (
              <button
                onClick={() => pick(selected, exposed ? 'solo' : 'uncover')}
                aria-pressed={exposed}
                title={
                  exposed
                    ? msgText('workshop.reinstallTwoHeatDissipationComponents')
                    : msgText('workshop.removeTheTwoHeatSinksFromThe')
                }
              >
                <Layers3 />
                {exposed ? msgText('builder.closed') : msgText('atlas.removeCover')}
              </button>
            )}
            {!socket && travels(motion) && (
              <button
                onClick={() => pick(selected, 'pull')}
                aria-pressed={mode === 'pull'}
                title={msgText(
                  'phrases.separateByMmInTheDirectionSpecified',
                  mm(Math.hypot(...motion.explode)),
                )}
              >
                <MoveUpRight />
                {cartridge ? msgText('workshop.remove') : msgText('workshop.separate')}
              </button>
            )}
            {!socket && (!heat || mode === 'remove') && model.components.length > 1 && (
              <button
                onClick={() => pick(selected, mode === 'remove' ? 'detail' : 'remove')}
                aria-pressed={mode === 'remove'}
                title={msgText('workshop.removeOrReinstallThisItem')}
              >
                {mode === 'remove' ? (
                  <>
                    <Undo2 />
                    {msgText('builder.reinstall')}
                  </>
                ) : (
                  <>
                    <EyeOff />
                    {cartridge ? msgText('workshop.emptySlot') : msgText('builder.remove')}
                  </>
                )}
              </button>
            )}
          </div>
          <button
            className="lp-icon"
            title={msgText('workshop.copyCloseUpLink')}
            aria-label={msgText('workshop.copyCloseUpLink')}
            onClick={copy}
          >
            <Link2 />
          </button>
          <button
            className="lp-icon"
            title={msgText('workshop.deselect')}
            aria-label={msgText('workshop.deselect')}
            onClick={() => general()}
          >
            <X />
          </button>
        </div>
      )}
      {alert && (
        <div className="lp-message" role="status">
          {$t(alert)}
        </div>
      )}
      {sample && plate && (
        <button className="pc-mounted" onClick={() => sampleFor('')}>
          <EyeOff />
          {msgText('workshop.samplePieceWithPrintingForReferenceOnly')}
        </button>
      )}
      {dialog === 'packages' && plates.length > 0 && (
        <PackageCompare
          plates={plates}
          start={plate?.id}
          close={() => show('')}
          showModel={displayPackage}
          sampling={sample}
        />
      )}
      {dialog === 'parts' && (
        <Finder
          model={model}
          selected={selected?.id}
          scope={scope}
          pick={(p) => pick(p)}
          close={() => show('')}
        />
      )}
      {dialog === 'basis' && picked && (
        <EvidenceDetails model={model} part={selected} stream={stream} close={() => show('')} />
      )}
      {dialog === 'source' && scope && (
        <OriginDetails scope={scope} stream={stream} part={selected} close={() => show('')} />
      )}
      {dialog === 'link' && (
        <Popover label={msgText('shell.liveCopyCloseup')} close={() => show('')}>
          <input
            aria-label={msgText('workshop.closeUpLink')}
            className="lp-url"
            readOnly
            value={share}
            onFocus={(e) => e.target.select()}
          />
        </Popover>
      )}
    </>
  )
}
