import type { PanelReport, SelectorProps, Choice } from './types.ts'
import type { AssemblyStatus } from '@partscope/renderer/assembly/types'
import { PhotographyControls } from '../PhotographyControls.tsx'
import { lensDefaults } from '@partscope/renderer/lens'
import { $t, msgText } from '@partscope/i18n'
import { routeStatus } from './route-summary.ts'
import { RouteProgress } from './route-progress.ts'
import { useLocale } from '@partscope/i18n/react'
import { browseButtons } from '../../shared/navigation.ts'
import React, { useEffect, useRef, useState } from 'react'
import {
  Box,
  Layers,
  Maximize,
  Minimize,
  Plus,
  Minus,
  Scan,
  RotateCcw,
  Move3D,
  AlertTriangle,
  Ruler,
  Focus,
  LoaderCircle,
  Fan,
  ChevronRight,
} from 'lucide-react'
import { title } from '@partscope/fit/inventory'
import { caseGauges } from '@partscope/renderer/assembly/gauge'
import { connection } from '@partscope/renderer/assembly/sync'
import { usePixelScreen } from '../PixelDisplay.tsx'
import { mountRig } from '@partscope/renderer/assembly/host'

import { partName } from './types.ts'
type RigState = Partial<AssemblyStatus> &
  Pick<AssemblyStatus, 'waiting' | 'display' | 'bad' | 'limits' | 'proxies'>
const empty: RigState = { waiting: [], display: [], bad: [], limits: [], proxies: [] }
const views: [string, string][] = [
  ['iso', '斜视'],
  ['front', '正视'],
  ['rear', '后置'],
  ['under', '仰视'],
  ['back', '背面'],
]
export default function Rig({
  wide,
  openRoutes,
  needsReport,
  onExpand,
  config,
  result,
  active,
  choose,
  change,
  studio,
  openLights,
  cameraOpen,
  setCameraOpen,
  adjust,
  lights,
  reportLights,
  routeProgress,
}: Pick<
  SelectorProps,
  'config' | 'result' | 'active' | 'choose' | 'change' | 'studio' | 'openLights' | 'routeProgress' | 'adjust'
> & {
  cameraOpen: boolean
  setCameraOpen: (next: boolean) => void
  wide: boolean
  openRoutes: () => void
  needsReport: boolean
  onExpand: () => void
  lights: boolean
  reportLights: (report: PanelReport) => void
}) {
  useLocale()
  const pixel = usePixelScreen(config.chassis, result.v.chassis?.pixelDisplay)
  const [focal, changeFocal] = useState<number>(lensDefaults.assembly)
  const sceneLights = React.useMemo(
    () => (pixel ? { ...studio, screenProgram: pixel.program } : studio),
    [pixel, studio],
  )
  const fallback = useRef(false)
  const surface = useRef<HTMLCanvasElement>(null),
    controller = useRef<ReturnType<typeof mountRig> | null>(null),
    latest = useRef(choose)
  const [visible, show] = useState(false)
  const scale = useRef<SVGSVGElement>(null),
    [metric, inspect] = useState('')
  const measurable = Object.keys(caseGauges(result))
  const [panels, setPanels] = useState('open')
  latest.current = choose
  const [status, update] = useState<RigState>(empty),
    [view, look] = useState('iso'),
    [open, lift] = useState(false),
    [guides, guide] = useState(true),
    [fail, error] = useState(''),
    [retry, recreate] = useState(0)
  useEffect(() => {
    const node = surface.current
    if (!node) return
    const size = () => show(node.clientWidth > 0 && node.clientHeight > 0)
    const observer = new ResizeObserver(size)
    observer.observe(node)
    size()
    return () => {
      observer.disconnect()
      controller.current?.dispose()
      controller.current = null
    }
  }, [retry])
  // Inspection needs the measured poses even when the mobile viewport is
  // on a text panel. The renderer itself goes idle at zero canvas size.
  const needed = visible || needsReport
  useEffect(() => {
    if (fail) reportLights({ config, error: fail, waiting: [] })
  }, [fail, config, reportLights])
  useEffect(() => {
    if (!needed || controller.current) return
    try {
      const control = mountRig(
        surface.current,
        {
          scale,
          fallback: () => {
            fallback.current = true
            update(empty)
            recreate((v) => v + 1)
          },
          pick: (k: Choice) => latest.current(k),
          routeProgress: routeProgress?.publish,
          status: (s: AssemblyStatus) => {
            if (!s.routing && !s.waiting?.length) routeProgress?.publish(s.config, null)
            update(s)
            reportLights(s)
          },
          fail: error,
        },
        sceneLights,
        fallback.current,
      )
      controller.current = control
    } catch {
      error('浏览器未能启动 3D 预览，选件和装机检查仍可使用。')
    }
  }, [needed, retry])
  useEffect(() => {
    if (!needed) return
    routeProgress?.publish(config, null)
    controller.current?.sync(result, config)
  }, [needed, result, config, retry, routeProgress])
  useEffect(() => {
    controller.current?.lighting(sceneLights)
  }, [sceneLights, needed, visible, retry])
  useEffect(() => {
    controller.current?.focal(focal)
  }, [focal, needed, visible, retry])
  const panelMode = (mode: string) => {
    setPanels(mode)
    controller.current?.panels(mode)
  }
  const ruler = panels !== 'brackets' && !open && measurable.includes(metric) ? metric : ''
  useEffect(() => {
    if (visible) controller.current?.measure(ruler)
  }, [ruler, visible, retry])
  const selectView = (k: string) => {
    look(k)
    controller.current?.view(k)
  }
  const focus = () => controller.current?.focus(active)
  // A GPU swap keeps the same role. Wait for a snapshot of this exact list
  // before exposing the previous mesh's controls or announcing completion.
  const routes = routeStatus(status.config ? { ...status, config: status.config } : null, config)
  const current = status.config === config
  const busy = !current || status.waiting.length > 0 || !!status.routing || !!status.rendering
  const total = current ? status.planned : 0
  const pendingNames = current
    ? [...new Set(status.waiting.map((k) => partName(k) || k))].slice(0, 2).join('、')
    : ''
  const progress = !current
    ? '正在更新装机方案'
    : status.routing
      ? '正在计算管线'
      : status.rendering
        ? '正在绘制整机'
        : pendingNames
          ? '正在装入 ' + pendingNames
          : '正在准备模型'
  const linked = (current ? status.devices || [] : []).filter(
    (v) => v.profile && connection(studio, v.id) === 'sync',
  ).length
  const isCase = !!result.fit.case
  const radiatorPanel = !!(
    (result.fit.case?.loop?.fixture?.ok && !result.unplaced.has('cooler')) ||
    (result.fit.case?.gpuLoop?.fixture?.ok && !result.unplaced.has('gpu'))
  )
  const bracketPanel = !!result.v.chassis?.mounts?.psu.inspect?.length
  const backPanel = !!result.v.chassis?.groups?.back?.length
  useEffect(() => {
    if (
      (!radiatorPanel && panels === 'radiator') ||
      (!backPanel && panels === 'back') ||
      (!bracketPanel && panels === 'brackets')
    ) {
      panelMode('open')
      selectView('iso')
    }
  }, [backPanel, bracketPanel, panels, radiatorPanel])
  const turn = result.fit.coolerTurn
  const liquid = result.v.cooler?.radiator
  const [moving, spin] = useState(false)
  useEffect(() => {
    if (visible) controller.current?.spin(moving && !open && panels !== 'brackets')
  }, [visible, moving, open, retry, panels])
  const gap = result.fit.extension?.coolerGap
  const turnNote =
    gap != null && gap > 0
      ? ' · 竖卡净距 ' + gap + ' mm'
      : result.fit.extension?.omitted
        ? ' · 已取下竖卡'
        : gap === 0
          ? ' · 与竖卡相交'
          : result.fit.extension?.coolerCheck === 'bounds'
            ? ' · 外廓估算'
            : ''
  const turnText = turn ? '反装 180°' : '正装 0°'
  const zones = new Set(result.fit.intersections?.map((q) => q.host))
  const contactText =
    ruler === 'cooler'
      ? msgText('phrases.hideIntersectionsParts', zones.size)
      : msgText('phrases.viewIntersectionsParts', zones.size)
  const onlyFrame = panels === 'brackets' && !open
  const canFocus =
    current &&
    panels !== 'brackets' &&
    (status.display.includes(active) || (guides && status.proxies.includes(active)))
  return (
    <section
      data-studio={
        studio.photography.enabled && !ruler && !open && !['front', 'rear', 'back', 'mount'].includes(view)
          ? 'film'
          : undefined
      }
      className={'rig' + (isCase ? ' registeredCase' : '')}
      aria-busy={busy && !fail}
      aria-label={msgText('builder.3dBuild')}
      data-gauge={ruler}
      data-bracket={result.fit.case?.powerMount?.id}
      data-bracket-view={view === 'mount' ? result.fit.case?.powerMount?.viewAxis?.join(',') : undefined}
      data-screws={current && status.screws ? JSON.stringify(status.screws) : undefined}
      data-fans={current ? JSON.stringify(status.fans) : undefined}
      data-plates={current ? JSON.stringify(status.plates) : undefined}
      data-storage={current ? JSON.stringify(status.storage) : undefined}
      data-drives={current ? JSON.stringify(status.drives) : undefined}
      data-motors={current ? status.motors : undefined}
      data-loop={current ? status.loop : undefined}
      data-wires={current && status.wires ? JSON.stringify(status.wires) : undefined}
      data-hoses={current && status.hoses ? JSON.stringify(status.hoses) : undefined}
      data-dimms={result.fit.dimm?.join(' ')}
      data-insert={result.fit.insert?.id}
      data-inlet={isCase ? result.fit.case?.rear?.id || 'default' : undefined}
      data-cooler-turn={turn != null ? turn * 90 : undefined}
      data-panels={isCase ? (open ? 'explode' : panels) : undefined}
      data-hidden={isCase ? status.hidden?.join(' ') : undefined}
      data-ready={!busy && !fail}
      data-installed={status.display.join(' ')}
      data-failed={status.bad.join(' ')}
    >
      <canvas key={retry} ref={surface} aria-label={msgText('builder.leftDragToOrbitRightDragTo')} />
      <svg className="rigRuler" aria-hidden="true" ref={scale} style={{ display: ruler ? 'block' : 'none' }}>
        <path className="rulerVolume" />
        {[0, 1, 2, 3].map((i) => (
          <g key={i}>
            <path />
            <rect height="24" rx="5" />
            <text textAnchor="middle" dominantBaseline="central" />
          </g>
        ))}
        <path className="mountHoles" />
        <path className="mountSeats" />
        <path className="rigClash" stroke="#ff8968" strokeWidth="1.6" fill="none" />
      </svg>
      <div className="rigToolbar">
        <div className="rigBar">
          <div
            className="rigSwitch"
            role="group"
            aria-label={msgText('builder.camera')}
            onKeyDown={browseButtons}
          >
            {(onlyFrame ? [...views, ['mount', msgText('builder.followMount')] as const] : views).map(
              ([id, label]) => (
                <button key={id} aria-pressed={view === id} onClick={() => selectView(id)}>
                  {$t(label)}
                </button>
              ),
            )}
          </div>
          <div
            className="rigSwitch"
            role="group"
            aria-label={msgText('builder.viewTools')}
            onKeyDown={browseButtons}
          >
            <button
              aria-pressed={open}
              title={msgText('builder.separateOrAssembleParts')}
              onClick={() => {
                lift(!open)
                controller.current?.explode(!open)
              }}
            >
              <Layers />
              {msgText('builder.explode')}
            </button>
            {isCase && (
              <button
                disabled={open || panels === 'brackets'}
                aria-pressed={!!ruler}
                title={msgText('builder.measureTheCaseAndSelectedParts')}
                onClick={() => inspect(ruler ? '' : 'chassis')}
              >
                <Ruler />
                {msgText('builder.measure')}
              </button>
            )}
            <button
              aria-pressed={guides}
              title={
                isCase
                  ? msgText('builder.showOrHideOutlinesOfPartsWith')
                  : msgText('builder.showBoundsForTheCaseAndParts')
              }
              onClick={() => {
                guide(!guides)
                controller.current?.refs(!guides)
              }}
            >
              {!isCase && <Ruler />}
              {msgText('builder.bounds')}
            </button>
            <PhotographyControls
              value={studio}
              change={adjust}
              viewportKind={studio.quality === 'compact' ? 'compact' : 'assembly'}
              open={cameraOpen}
              toggle={setCameraOpen}
              focal={focal}
              initial={lensDefaults.assembly}
              changeFocal={changeFocal}
              hdr={status.hdr !== false}
              evLimit={1.5}
              suspended={open}
              parallel={!!ruler || ['front', 'rear', 'back', 'mount'].includes(view)}
              perspective={() => {
                inspect('')
                selectView('iso')
              }}
            />
          </div>
        </div>
        {isCase && (
          <div
            role="group"
            onKeyDown={browseButtons}
            className="rigSwitch casePanels"
            aria-label={msgText('builder.casePanels')}
          >
            {(
              [
                ['closed', msgText('builder.closed')],
                ['open', msgText('builder.openSide')],
                ...(backPanel ? [['back', msgText('builder.openBack')] as const] : []),
                ['frame', msgText('builder.board')],
                ...(radiatorPanel ? [['radiator', msgText('builder.radiator2')] as const] : []),
                ...(bracketPanel ? [['brackets', msgText('builder.brackets')] as const] : []),
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                aria-pressed={!open && id === panels}
                onClick={() => {
                  if (open) {
                    lift(false)
                    controller.current?.explode(false)
                  }
                  panelMode(id)
                  if (id === 'radiator') {
                    inspect('')
                    selectView('rail')
                  } else if (id === 'back' || id === 'brackets') {
                    inspect('')
                    selectView(id === 'back' ? 'back' : 'mount')
                  } else if (
                    view === 'rail' ||
                    view === 'mount' ||
                    ((panels === 'back' || panels === 'brackets') && view === 'back' && id !== 'closed')
                  )
                    selectView('iso')
                }}
              >
                {$t(label)}
              </button>
            ))}
          </div>
        )}
        {ruler && (
          <div
            role="group"
            onKeyDown={browseButtons}
            className="rigSwitch rulerPicker"
            aria-label={msgText('builder.measurePart')}
          >
            {measurable.map((k) => (
              <button key={k} aria-pressed={ruler === k} onClick={() => inspect(k)}>
                {k === 'fan'
                  ? msgText('builder.fan')
                  : k === 'cooler'
                    ? liquid
                      ? msgText('builder.pumpBlock')
                      : msgText('builder.airCooler')
                    : k === 'radiator'
                      ? liquid
                        ? msgText('builder.radiator')
                        : msgText('builder.sideRadiator')
                      : $t(partName(k))}
              </button>
            ))}
          </div>
        )}
      </div>
      {fail ? (
        <div className="rigBlank" role="alert">
          <AlertTriangle />
          {$t(fail)}
          <button
            onClick={() => {
              error('')
              lift(false)
              setPanels('open')
              guide(true)
              look('iso')
              recreate((n) => n + 1)
            }}
          >
            {msgText('builder.retry3d')}
          </button>
        </div>
      ) : !config.board && !isCase && !busy ? (
        <div className="rigBlank">
          <Box />
          <strong>{msgText('builder.startWithAMotherboard')}</strong>
          <button onClick={() => choose('board')}>{msgText('builder.chooseAMotherboard')}</button>
        </div>
      ) : null}
      <div className="rigTools">
        {onExpand && (
          <button
            className="rigExpand"
            title={wide ? msgText('builder.backToPartsEsc') : msgText('builder.expand3dView')}
            aria-pressed={wide}
            onClick={onExpand}
          >
            {wide ? <Minimize /> : <Maximize />}
          </button>
        )}
        <button title={msgText('builder.zoomIn')} onClick={() => controller.current?.zoom(1.24)}>
          <Plus />
        </button>
        <button title={msgText('builder.zoomOut')} onClick={() => controller.current?.zoom(1 / 1.24)}>
          <Minus />
        </button>
        <button title={msgText('phrases.locate2', title[active])} disabled={!canFocus} onClick={focus}>
          <Focus />
        </button>
        <button title={msgText('builder.fitToWindow')} onClick={() => selectView(view)}>
          <Scan />
        </button>
        <button title={msgText('builder.resetCamera')} onClick={() => selectView('iso')}>
          <RotateCcw />
        </button>
      </div>
      <div className="rigNotes">
        <div className="rigActions">
          {onlyFrame && (
            <button
              className="rigProbe"
              title={msgText('builder.openCaseOptions')}
              onClick={() => choose('chassis')}
            >
              <Box />
              {$t(result.fit.case?.powerMount?.label || msgText('builder.caseBrackets'))}
            </button>
          )}
          {!onlyFrame && current && !!status.display.length && !ruler && (
            <button
              className="rigLightChip"
              aria-pressed={lights}
              onClick={openLights}
              title={msgText('builder.adjustSystemLightingStudioLightsAndQuality')}
            >
              <i
                style={
                  {
                    '--ink-a': studio.from,
                    '--ink-b': studio.mode === 'solid' ? studio.from : studio.to,
                  } as React.CSSProperties
                }
                data-muted={!studio.power || !linked || !studio.brightness}
              />
              {linked ? msgText('builder.rgbSync') : msgText('builder.lighting')}
              {linked > 0 && (
                <b>{studio.power && studio.brightness ? $t(linked) : msgText('builder.off2')}</b>
              )}
            </button>
          )}
          {!onlyFrame && current && (status.motors ?? 0) > 0 && !open && !ruler && (
            <button
              className="rigProbe"
              aria-label={moving ? msgText('builder.stopSlowRotation') : msgText('builder.slowSpin')}
              title={$t(
                Object.entries(status.drives || {})
                  .map(([role, n]) => partName(role) + ' × ' + n)
                  .join(' · '),
              )}
              aria-pressed={moving}
              onClick={() => spin(!moving)}
            >
              <Fan />
              <span className="rigActionFull">
                {moving ? msgText('builder.stopSlowRotation') : msgText('builder.slowSpin')}{' '}
                {$t(status.motors)}
              </span>
              <span className="rigActionShort" aria-hidden="true">
                {moving ? msgText('builder.stop') : msgText('builder.slow')}
              </span>
            </button>
          )}
          {!onlyFrame && turn != null && !liquid && result.v.cooler?.mountTurns?.includes(2) && (
            <button
              className="rigProbe rigTurn"
              aria-label={msgText('phrases.rotateTheCooler', turnText + turnNote)}
              title={msgText(
                'phrases.rotateCoolerTo2',
                turn ? msgText('builder.standard') : msgText('builder.reversed180'),
                turnNote,
              )}
              onClick={() => change({ ...config, coolerTurn: turn ? 0 : 2 })}
            >
              <RotateCcw />
              <span className="rigActionFull">
                {$t(turnText)}
                {$t(turnNote)}
              </span>
              <span className="rigActionShort" aria-hidden="true">
                {turn ? msgText('builder.reversed') : msgText('builder.standard')}
              </span>
            </button>
          )}
          {!onlyFrame && !!zones.size && !open && measurable.includes('cooler') && (
            <button
              className="rigProbe rigContact"
              aria-label={contactText}
              aria-pressed={ruler === 'cooler'}
              onClick={() => {
                if (ruler === 'cooler') {
                  inspect('')
                  return
                }
                if (panels === 'closed') panelMode('open')
                inspect('cooler')
              }}
            >
              <AlertTriangle />
              <span className="rigActionFull">{contactText}</span>
              <span className="rigActionShort" aria-hidden="true">
                {ruler === 'cooler'
                  ? msgText('builder.collapse')
                  : msgText('phrases.intersections', zones.size)}
              </span>
            </button>
          )}
        </div>
        {ruler === 'board' && (
          <span className="pegGauge">
            <i />
            {msgText('builder.boardHoles')} <i />
            {msgText('builder.standoffs')}{' '}
            {result.fit.case?.error != null && Number.isFinite(result.fit.case.error)
              ? msgText('phrases.maxHoleOffsetMm', result.fit.case.error)
              : $t('')}
          </span>
        )}
        {!onlyFrame && result.fit.case?.stack && (
          <button className="rigProbe" onClick={() => choose('chassis')}>
            <Ruler />
            {msgText('builder.sideRadiatorFit')} {$t(result.fit.case.stack.sample.span)}
            {result.fit.case.stack.hits.length
              ? ' ' + msgText('phrases.overlaps', result.fit.case.stack.hits.length)
              : $t('')}
          </button>
        )}
        {busy ? (
          <span role="status" className="rigProgress">
            <LoaderCircle className="rigLoad" />
            {current ? (
              <RouteProgress channel={routeProgress} config={config} fallback={$t(progress)} />
            ) : (
              $t(progress)
            )}
            {!!total && !!status.waiting.length && (
              <span className="rigProgressCount">
                {total - status.waiting.length - status.bad.length} / {$t(total)}
              </span>
            )}
          </span>
        ) : (
          <>
            {status.error && (
              <span role="alert" className="rigLimit">
                {msgText('builder.cableRoutingFailed')}{' '}
                <button onClick={() => controller.current?.retry()}>{msgText('shell.retry')}</button>
              </span>
            )}
            {!onlyFrame && result.fit.otherSlot && result.fit.dimm?.[0] && result.v.board?.one?.[0] && (
              <span className="rigLimit">
                {msgText('builder.fitOnly2')}{' '}
                {result.fit.dimm.length === 2
                  ? msgText(
                      'phrases.boardRecommends',
                      result.fit.dimm.join(' + '),
                      result.v.board.two?.join(' + ') ?? '',
                    )
                  : msgText(
                      'phrases.oneModuleAtTheBoardManualSpecifies',
                      result.fit.dimm[0],
                      result.v.board.one[0],
                    )}
              </span>
            )}
            {!onlyFrame && !!routes.issues.length && (
              <button
                className="rigRouteJump"
                onClick={openRoutes}
                title={msgText('builder.viewRoutingDetails')}
              >
                <AlertTriangle />
                <span>
                  {msgText('builder.routing2')} {$t(routes.summary)}
                </span>
                <ChevronRight />
              </button>
            )}
            {status.limits.length > 0 && (
              <span className="rigLimit">
                {$t(status.limits.join(' · '))}{' '}
                {status.bad.length > 0 && (
                  <button onClick={() => controller.current?.retry()}>{msgText('shell.retry')}</button>
                )}
              </span>
            )}
            {!onlyFrame && !!status.display.length && (
              <span>
                <Move3D />
                {status.display.length} {msgText('builder.modeledCategories')}
                {guides
                  ? status.proxies.length
                    ? ' ' + msgText('builder.wireframesShowDimensions')
                    : $t('')
                  : ' ' + msgText('builder.boundsHidden')}
              </span>
            )}
            {!onlyFrame && guides && status.proxies.length > 0 && (
              <small>
                {$t(
                  [
                    ...new Set(
                      status.proxies.map(
                        (k) =>
                          partName(k) +
                          (k === 'gpu' && result.rows.gpu?.product ? msgText('builder.radiator') : ''),
                      ),
                    ),
                  ].join('、'),
                )}
                {msgText('builder.placeholderOnly')}
              </small>
            )}
          </>
        )}
      </div>
    </section>
  )
}
