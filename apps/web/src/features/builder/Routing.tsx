import type { SelectorProps } from './types.ts'
import type { RouteReport, RouteEvidence, GateVisit, ChassisInfo } from '@partscope/fit/types'
import { hardwareRole } from './types.ts'
import { $t, msgText } from '@partscope/i18n'
import { useLocale } from '@partscope/i18n/react'
import React, { useState } from 'react'
import { Cable, CheckCircle2, AlertTriangle, RotateCcw, Waves } from 'lucide-react'
import { routeStatus, wiringGaps } from './route-summary.ts'
import { RouteProgress } from './route-progress.ts'
import { roles, title } from '@partscope/fit/inventory'
import { routeLabel } from './wiring-text.ts'
export { routesFor } from './route-summary.ts'
import './routing.css'

interface LineProps {
  row: RouteReport
}
interface LineControls {
  pickOpening: ((key: string) => void) | null
  pickLabel: string
  issueText: (message: string | undefined) => string
}
type LoomStep = { id: string; label?: string; channel?: string; members: string[] }
const mm = (n?: number | null) => (n != null && Number.isFinite(n) ? Number(n.toFixed(1)) + ' mm' : '—')
const deg = (n?: number | null) => (n != null && Number.isFinite(n) ? Number(n.toFixed(1)) + '°' : '—')
function Limit({
  name,
  id,
  config,
  edit,
  standard,
}: Pick<SelectorProps, 'config' | 'edit'> & { name: string; id: 'hoseBend' | 'wireBend'; standard: string }) {
  const [draft, type] = useState<null | string>(null)
  const value = config[id]
  const raw = draft ?? value ?? ''
  const ok = raw === '' || (Number(raw) >= 1 && Number(raw) <= 90)
  function save() {
    const n = raw === '' ? undefined : Math.round(Number(raw) * 10) / 10
    if (ok && n !== value) edit({ [id]: n })
    type(null)
  }
  return (
    <div className="routeLimit">
      <label>
        <span>{$t(name)}</span>
        <input
          inputMode="decimal"
          type="number"
          min="1"
          max="90"
          step="0.1"
          value={raw}
          aria-label={msgText('phrases.maxBendPer10Mm', name)}
          aria-invalid={!ok}
          placeholder={$t(standard)}
          onChange={(e) => type(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') type(null)
          }}
        />
        <span>° / 10 mm</span>
      </label>
      <button
        title={msgText('phrases.resetBendLimit', name)}
        aria-label={msgText('phrases.reset', name)}
        disabled={value == null && draft == null}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          type(null)
          if (value != null) edit({ [id]: undefined })
        }}
      >
        <RotateCcw size={15} />
      </button>
      {!ok && <small>{msgText('builder.enterAValueFrom1To90')}</small>}
    </div>
  )
}
const timestamp = (n: number) => Math.floor(n / 60) + ':' + String(Math.floor(n) % 60).padStart(2, '0')
function sourceAt(shot: RouteEvidence) {
  try {
    const link = new URL(shot.url)
    if (!['http:', 'https:'].includes(link.protocol) || link.username || link.password) return
    if ('page' in shot) {
      if (!Number.isInteger(shot.page) || shot.page < 1) return
      link.hash = 'page=' + shot.page
      return link.href
    }
    if (/(^|\.)(bilibili\.com|youtube\.com|youtu\.be)$/.test(link.hostname))
      link.searchParams.set('t', String(Math.floor(shot.start)))
    return link.href
  } catch {
    return
  }
}
function InstalledSources({ row }: LineProps) {
  if (!row.ok || !row.routeEvidence?.length) return null
  const links: React.ReactNode[] = []
  for (const href of new Set(row.routeEvidence)) {
    try {
      const url = new URL(href)
      if (url.protocol !== 'https:' || url.username || url.password) continue
      const page = url.hash.match(/^#page=(\d+)$/)?.[1]
      const time = url.searchParams.get('t')
      const where = page
        ? msgText('builder.page', page)
        : time && /^\d+$/.test(time)
          ? timestamp(Number(time))
          : null
      const name =
        url.hostname === 'www.eiga.works'
          ? url.pathname.endsWith('/assembly/')
            ? msgText('builder.eigaAssembly')
            : msgText('builder.eigaCableSelection')
          : url.hostname
      links.push(
        <div className="routeShot" key={href}>
          <a href={url.href} target="_blank" rel="noopener noreferrer">
            {name}
            {where && ' · ' + where} ↗
          </a>
        </div>,
      )
    } catch {
      /* Only navigable sources appear in the public viewer. */
    }
  }
  if (!links.length) return null
  return (
    <details className="routeGuide" data-used="true">
      <summary>
        <b>{msgText('builder.routingReferences')}</b> · {links.length}
      </summary>
      <p>{msgText('builder.sourcesDescribeSectionsOfTheRouteTheInstalled')}</p>
      {links}
    </details>
  )
}
function Guidance({ row }: LineProps) {
  const guide = row.advice
  if (!guide) return null
  return (
    <details className="routeGuide" data-used={guide.used}>
      <summary>
        <b>
          {guide.used
            ? msgText('builder.suggested')
            : row.ok
              ? msgText('builder.rerouted')
              : msgText('builder.suggestionUnused')}
        </b>{' '}
        {$t(guide.label)}
      </summary>
      {guide.reason && <p>{$t(guide.reason)}</p>}
      <div className="routeChain">{$t(guide.via?.join(' → '))}</div>
      <ol>
        {guide.steps?.map((text, n) => (
          <li key={n}>{$t(text)}</li>
        ))}
      </ol>
      <span>
        {msgText('builder.evidence')} {$t(guide.grade)}
      </span>
      {guide.evidence?.map((shot) => (
        <div className="routeShot" key={shot.id}>
          <a href={sourceAt(shot)} target="_blank" rel="noopener noreferrer">
            {shot.author} ·{' '}
            {'page' in shot
              ? msgText('builder.page', shot.page)
              : timestamp(shot.start) + '–' + timestamp(shot.end)}{' '}
            ↗
          </a>
          <small>
            {shot.scope === 'exact' ? msgText('builder.sameRevision') : msgText('builder.sameFamily')} ·{' '}
            {$t(shot.layout)} · {$t(shot.note)}
          </small>
        </div>
      ))}
    </details>
  )
}
const current = (n?: number | null) =>
  n != null && Number.isFinite(n) ? Number(n.toFixed(3)) + ' A' : '待核'
function FanLeadInfo({ row }: LineProps) {
  if (row.family !== 'pwm') return null
  const count = row.slots?.length ?? 0
  const shared = count > 1
  const speed =
    row.defaultSpeed === 'Full-Speed'
      ? '默认全速'
      : row.defaultSpeed === 'Q-Fan Controlled'
        ? 'Q-Fan 调速'
        : row.defaultSpeed
  const bases: Record<string, string> = {
    start: '启动电流',
    maximum: '最大电流',
    label: '铭牌电流',
    rated: '额定电流',
  }
  const basis = bases[row.ampBasis || ''] || '电流'
  const sources = [
    [row.headerSource, row.hub && !row.control ? '集线器资料' : '主板手册'],
    [row.ratingSource, '设备规格'],
    [row.labelSource, '铭牌'],
  ]
  if (row.moduleSource) sources.push([row.moduleSource, '转接头说明书'])
  if (row.leadSource !== row.ratingSource) sources.push([row.leadSource, '线长依据'])
  return (
    <details className="routeGuide" data-fan-lead={row.slot}>
      <summary>
        <b>{$t(row.location || msgText('builder.fanPower'))}</b> ·{' '}
        {row.control
          ? msgText('builder.pwmSignal')
          : row.header
            ? msgText('phrases.loadLimit', current(row.amps), current(row.headerAmps))
            : msgText('builder.verifyHeader')}
      </summary>
      {row.device && (
        <div className="routeChain">
          {$t(row.device)}
          {shared && ' × ' + count}
          {$t(row.header && ' → ' + row.header)}
        </div>
      )}
      <dl>
        {!row.control && (
          <>
            <dt>
              12 V {shared ? msgText('builder.total') : $t(null)}
              {$t(basis)}
            </dt>
            <dd>{$t(current(row.amps))}</dd>
          </>
        )}
        {(row.ratedAmps ?? 0) > 0 && row.ratedAmps !== row.amps && (
          <>
            <dt>{msgText('builder.manufacturerRating')}</dt>
            <dd>{$t(current(row.ratedAmps))}</dd>
          </>
        )}
        {Number.isInteger(row.exitIndex) && (
          <>
            <dt>{msgText('builder.railConnector')}</dt>
            <dd>
              {row.exitIndex === 0
                ? msgText('builder.defaultCableExit')
                : msgText('builder.flippedCableExit')}{' '}
              {msgText('builder.estimate')}
            </dd>
          </>
        )}
        {(row.ledAmps ?? 0) > 0 && (
          <>
            <dt>{msgText('builder.5VLedsExcluded')}</dt>
            <dd>{$t(current(row.ledAmps))}</dd>
          </>
        )}
        {row.header && (
          <>
            <dt>{msgText('builder.headerCurrentLimit')}</dt>
            <dd>{$t(current(row.headerAmps))}</dd>
          </>
        )}
        {(speed || row.sharedControl) && (
          <>
            <dt>{msgText('builder.speedControl')}</dt>
            <dd>
              {$t(
                [speed, row.sharedControl && msgText('phrases.sharedGroups', row.sharedControl)]
                  .filter(Boolean)
                  .join(' · '),
              )}
            </dd>
          </>
        )}
        <dt>{msgText('builder.referenceLength')}</dt>
        <dd>
          {row.nativeLength || row.overall
            ? mm(row.nativeLength || row.overall)
            : msgText('builder.unverified')}
        </dd>
      </dl>
      {row.note && <small>{$t(row.note)}</small>}
      {!row.control && row.startingCurrent == null && (
        <small>{msgText('builder.verifyTheStartingCurrent')}</small>
      )}
      <div className="routeShot">
        {sources.map(
          ([url, label]) =>
            typeof url === 'string' &&
            url.startsWith('https://') && (
              <a key={label} href={url} target="_blank" rel="noopener noreferrer">
                {$t(label)} ↗　
              </a>
            ),
        )}
      </div>
    </details>
  )
}
function CardLeadInfo({ row }: LineProps) {
  if (row.family !== 'pcie' || row.port !== 'ext-pwr') return null
  const references: [string | undefined, string][] = [
    [row.cardSource, '扩展卡手册'],
    [row.sampleSource, '线材实测'],
  ]
  return (
    <>
      <small>
        {$t(row.note)}
        {msgText('builder.onlyConnectorPositionAndRoutingAreChecked')}
      </small>
      <details className="routeGuide" data-card-lead={row.slot}>
        <summary>
          <b>{msgText('builder.usbAuxiliaryPower')}</b> ·{' '}
          {$t(row.psuPort || msgText('builder.verifyModularSocket'))}
        </summary>
        <div className="routeChain">
          {$t(row.device)} · {$t(row.location)} · EXT_PWR
        </div>
        {row.psuPort && !row.elbow && !row.sourceElbow && (
          <small>{msgText('builder.estimatedUsingSixPinsOfTheIncluded')}</small>
        )}
        {row.leadNote && <small>{$t(row.leadNote)}</small>}
        <div>
          {references.map(
            ([url, label]) =>
              typeof url === 'string' &&
              url.startsWith('https://') && (
                <a key={label} href={url} target="_blank" rel="noopener noreferrer">
                  {$t(label)} ↗　
                </a>
              ),
          )}
        </div>
      </details>
    </>
  )
}
const passageKind: Record<string, string> = { window: '穿孔', edge: '绕边', strap: '穿带' }
function Threaded({ row }: LineProps) {
  if (!row.ok || !row.through?.length) return null
  const feed = ['atx', 'eps', 'gpu', 'sata', 'pcie'].includes(row.family || '')
  const sequence = feed ? [...row.through].reverse() : row.through
  return (
    <details className="routeGuide routePassages" data-used="true">
      <summary>
        <b>{msgText('builder.waypoints')}</b> · {sequence.length} {msgText('builder.locations')}
      </summary>
      <ol>
        {sequence.map((step) => (
          <li key={step.id}>
            <span>{$t(passageKind[step.kind])}</span> {routeLabel(step.label, step.id || '—')}
            <small>
              {step.count > 1 ? msgText('phrases.wires', step.count) + ' ' : $t('')}
              {msgText('builder.crossSectionMargin')} {$t(mm(step.clearance))}
            </small>
          </li>
        ))}
      </ol>
      <small>{msgText('builder.basedOnTheCableOuterDiameterCheck')}</small>
    </details>
  )
}
function FanHubSummary({ wires, hub }: { wires: RouteReport[]; hub?: ChassisInfo['fanHub'] }) {
  if (!hub?.ports?.length) return null
  const fans = wires.filter((w) => w.hub === hub.label && !w.control)
  if (!fans.length) return null
  const signal = wires.find((w) => w.hub === hub.label && w.control)
  const power = wires.find((w) => w.chassisCircuit === hub.label && w.family === 'sata')
  const connected = fans.filter((w) => w.ok).length
  const stock = fans.filter((w) => w.prewired)
  const active = signal?.ok && power?.ok && connected === fans.length
  return (
    <details className="routeGuide" data-used={active ? 'true' : 'false'}>
      <summary>
        <b>{msgText('builder.caseFanHub')}</b> ·{' '}
        {hub.ports.some((p) => p.pins === 3) ? msgText('builder.fan') : 'PWM'} {connected} /{' '}
        {hub.ports.length} · {active ? signal.header : msgText('builder.unrouted')}
      </summary>
      <p>
        {$t(hub.label)} · {msgText('builder.motherboardControl')}{' '}
        {signal?.ok ? signal.header : msgText('builder.unrouted')} · {msgText('builder.sataPower')}{' '}
        {power?.ok ? power.psuPort || 'SATA' : msgText('builder.unrouted')}
      </p>
      {!!stock.length && (
        <p>
          {msgText('builder.factoryWiring')} {stock.length} · {msgText('builder.presetPathsUsed')}{' '}
          {stock.filter((f) => f.factoryRoute).length}
        </p>
      )}
      {fans.map((w) => (
        <p key={w.name}>
          {$t(w.location || w.device || w.slot)} →{' '}
          {$t(w.header?.replace(hub.label + ' ', '') || msgText('fit.noPortAssigned'))}{' '}
          {!w.ok
            ? msgText('builder.unrouted')
            : w.prewired && !w.factoryRoute
              ? msgText('builder.rerouted2')
              : null}
        </p>
      ))}
      {stock.some((f) => f.factoryGrade === 'inferred') && (
        <p>{msgText('builder.portAssignmentAndRoutingAreInferredCheck')}</p>
      )}
    </details>
  )
}
function LoomSummary({ wires }: { wires: RouteReport[] }) {
  const anchors = new Map<string, LoomStep>(),
    openings = new Map<string, LoomStep>(),
    edges = new Map<string, LoomStep>()
  function put(
    dst: Map<string, LoomStep>,
    step: Pick<GateVisit, 'id' | 'label'> & { channel?: string },
    wire: RouteReport,
  ) {
    if (!step.id) return
    const point = dst.get(step.id) ?? { ...step, id: step.id, members: [] }
    point.members.push(wire.name || wire.connectionKey || wire.family || '—')
    dst.set(step.id, point)
  }
  for (const row of wires) {
    if (!row.ok) continue
    for (const q of row.through || [])
      put(q.kind === 'strap' ? anchors : q.kind === 'edge' ? edges : openings, q, row)
    for (const q of row.ties || []) put(anchors, q, row)
  }
  const stats = [
    openings.size && openings.size + ' 个穿线孔',
    edges.size && edges.size + ' 处绕边',
    anchors.size && anchors.size + ' 处束线',
  ].filter(Boolean)
  if (!stats.length) return null
  return (
    <details className="loomSummary">
      <summary>
        {msgText('builder.rearRouting')} <span>{$t(stats.join(' · '))}</span>
      </summary>
      {[...anchors.values(), ...openings.values(), ...edges.values()].map((q) => (
        <div key={q.id}>
          <b>{routeLabel(q.label, q.id)}</b>
          {q.channel && <span> · {$t(q.channel)}</span>}
          <small>{q.members.map((member, i) => routeLabel(member, '#' + (i + 1))).join(' · ')}</small>
        </div>
      ))}
      <p>{msgText('builder.eachLocationIsCountedOnceTiesMove')}</p>
    </details>
  )
}
const exits: Record<string, string> = {
  '+x': '向右出线',
  '-x': '向左出线',
  '+y': '向上出线',
  '-y': '向下出线',
}
function GpuCableMode({
  config,
  edit,
  locked,
}: Pick<SelectorProps, 'config' | 'edit'> & { locked: boolean }) {
  const custom = config.gpuCable === 'custom'
  return (
    <fieldset className="gpuCableMode" disabled={locked}>
      <legend>{msgText('builder.gpuPowerCables')}</legend>
      <div>
        {[
          ['stock', msgText('builder.supplied')],
          ['custom', msgText('builder.custom2')],
        ].map(([mode, label]) => (
          <label key={mode}>
            <input
              type="radio"
              name="gpuCable"
              value={mode}
              checked={custom === (mode === 'custom')}
              onChange={() => edit({ gpuCable: mode === 'custom' ? 'custom' : undefined })}
            />
            {label}
          </label>
        ))}
      </div>
      <p>
        {locked
          ? msgText('builder.finishOrCancelTheCurrentWiringChangesFirst')
          : custom
            ? msgText('builder.estimatesIndividualConductorPathsForGPUPowerOnly')
            : msgText('builder.usesTheSuppliedCableModelManufacturerRecommendationsAre')}
      </p>
    </fieldset>
  )
}
function GpuCableFit({ row }: LineProps) {
  const fit = row.cableFit,
    guide = row.exitGuide
  if (row.family !== 'gpu' || (!fit && !guide)) return null
  const custom = fit?.mode === 'custom'
  const lengths = custom && row.ok && Array.isArray(fit.customLengths) ? fit.customLengths : null
  const source =
    typeof guide?.source === 'string' && guide.source.startsWith('https://') ? guide.source : null
  return (
    <div className="routeGuide gpuCableFit" data-cable-mode={custom ? 'custom' : 'stock'}>
      {fit && (
        <>
          <b>
            {custom ? msgText('builder.customCable') : msgText('builder.suppliedCable')} ·{' '}
            {msgText('builder.modeledStraightRunsAfterThePlugHousings')}
          </b>
          <dl>
            <dt>{msgText('builder.psuEnd2')}</dt>
            <dd>{mm(fit.from)}</dd>
            <dt>{msgText('builder.gpuEnd')}</dt>
            <dd>{mm(fit.to)}</dd>
          </dl>
        </>
      )}
      {guide && guide.mm > 0 && (
        <small>
          {msgText('builder.manufacturerRecommendationForTheSuppliedCable')} ·{' '}
          {fit?.guideEnds === 'both' ? msgText('builder.eachEnd') : msgText('builder.gpuEnd')} {mm(guide.mm)}
          {source && (
            <>
              {' '}
              ·{' '}
              <a href={source} target="_blank" rel="noopener noreferrer">
                {msgText('builder.cableGuide')}
              </a>
            </>
          )}
        </small>
      )}
      {fit?.belowGuide && (
        <p className="gpuCableWarning">{msgText('builder.theModeledStraightRunIsShorterThanRecommended')}</p>
      )}
      {!!lengths?.length && (
        <details>
          <summary>
            {msgText('builder.estimatedConductorPaths')} · {lengths.length}
          </summary>
          <p>{msgText('builder.excludesTerminalsAndManufacturingTolerancesDoNotUse')}</p>
          <ol>
            {lengths.map((n, i) => (
              <li key={i}>{mm(n)}</li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}
function ExitClearance({ row }: LineProps) {
  const s = row.exitSpace
  if (!s || row.axisToWall != null) return null
  const end =
    s.end === 'from'
      ? msgText('builder.psuEnd2')
      : s.shared
        ? msgText('builder.sharedGPUPlug')
        : msgText('builder.gpuEnd')
  const face = s.obstacle
    ? $t(s.obstacle)
    : s.axis === 2
      ? msgText('builder.sidePanel')
      : msgText('builder.innerWall')
  return (
    <div className="routeGuide" data-exit-space={s.end}>
      <small>
        {end} ·{' '}
        {row.ok && (row.flatReturn || row.sharedReturn)
          ? msgText('builder.individualConductorsRouted')
          : msgText('builder.estimatedBendClearance')}
      </small>
      <dl>
        <dt>{msgText('builder.distanceToFace', face)}</dt>
        <dd>{mm(s.travel)}</dd>
        <dt>{msgText('builder.plugHousingEst')}</dt>
        <dd>{mm(s.housing)}</dd>
        <dt>{msgText('builder.straightCableAlongAxis')}</dt>
        <dd>{mm(s.straight - s.housing)}</dd>
        <dt>
          {s.available >= 0
            ? msgText('builder.roomAfterStraightRun')
            : msgText('builder.straightRunOverhang')}
        </dt>
        <dd>{mm(Math.abs(s.available))}</dd>
        {!row.ok && (
          <>
            <dt>{msgText('builder.singleWireMinimumEst')}</dt>
            <dd>{mm(s.need)}</dd>
          </>
        )}
      </dl>
      {!row.ok && s.short <= 0 && <small>{msgText('builder.aSingleWireCanTurnHereTheFull')}</small>}
    </div>
  )
}
function Route({
  row,
  index,
  pickOpening,
  pickLabel,
  issueText,
}: LineProps & LineControls & { index: number }) {
  const connectionKey = row.connectionKey
  const wire = row.kind === 'wire'
  const bend = row.elbow || row.sourceElbow
  const clip = row.sourceElbow?.rim && !row.elbow
  const label = wire ? row.name : (row.kind === 'gpu-hose' ? '显卡' : '冷头') + '水管 ' + (index + 1)
  const belowGuide = row.ok && wire && row.family === 'gpu' && row.cableFit?.belowGuide
  return (
    <article className="routeItem" data-ok={row.ok} data-pending={!!row.unassessed}>
      <header>
        {wire ? <Cable /> : <Waves />}
        <b>{routeLabel(label, row.connectionKey || row.family || '—')}</b>
        <span data-below-guide={!!belowGuide}>
          {belowGuide ? (
            <>
              <AlertTriangle />
              {msgText('builder.fitsBelowGuideline')}
            </>
          ) : row.ok ? (
            <>
              <CheckCircle2 />
              {clip
                ? msgText('builder.fanSideExit')
                : bend
                  ? msgText('builder.needsElbow')
                  : msgText('builder.routed')}
            </>
          ) : (
            <>
              <AlertTriangle />
              {row.unassessed ? msgText('builder.toVerify') : msgText('builder.unrouted')}
            </>
          )}
        </span>
      </header>
      {wire && <GpuCableFit row={row} />}
      {(row.socketTilt ?? 0) > 0 && (
        <small>
          {msgText('builder.gpuSocketTilt')} {row.socketTilt}°
          {row.ok && (
            <>
              {' '}
              ·{' '}
              {row.elbow
                ? msgText('builder.insertAlongTheSocketAxisOnlyThe')
                : msgText('builder.insertAlongTheSocketAxis')}
            </>
          )}
        </small>
      )}
      {row.sharedReturn && <small>{msgText('builder.twoPSULeadsOneGPUPlugVerifiedTogether')}</small>}
      {row.frontRise && <small>{msgText('builder.runsBelowTheGPUAroundItsFrontEdge')}</small>}
      <ExitClearance row={row} />
      {row.axisToWall != null && (
        <dl>
          <dt>{msgText('builder.axialClearanceToCaseWall')}</dt>
          <dd>{mm(row.axisToWall)}</dd>
          <dt>{msgText('builder.plugAndWireAllowance')}</dt>
          <dd>{mm(row.straightDepth)}</dd>
        </dl>
      )}
      {[row.sourceElbow, row.elbow].map(
        (e, i) =>
          e && (
            <div key={i} className="routeGuide" data-elbow={e.side}>
              <b>
                {e.rim
                  ? msgText('builder.fanSideExit')
                  : i
                    ? msgText('builder.deviceEnd')
                    : msgText('builder.psuEnd2')}{' '}
                · {!e.rim && <>{msgText('builder.90Plug')} · </>}
                {$t(exits[e.side])}
              </b>
              <small>
                {!e.rim && <>{msgText('builder.facingTheSocketWithLatchUp')} · </>}
                {e.rim ? msgText('builder.estimatedExitHeight') : msgText('builder.estPlugHeight')}{' '}
                {mm(e.top ?? e.rise + e.size[1] / 2)}
              </small>
            </div>
          ),
      )}
      {bend && (
        <>
          <small>
            {msgText('builder.straightPlugBlocked')} · {$t(row.straightIssue)}
          </small>
          {row.sourceElbow?.rim && <small>{msgText('builder.routeAlongTheFanFrameCheckClip')}</small>}
          {!clip && (
            <small>
              {['gpu', 'eps', 'atx', 'pcie'].includes(row.family || '')
                ? msgText('builder.aCompatibleRightAngleCableIsRequired')
                : msgText('builder.anAngledCableOrAdapterIsRequired')}
            </small>
          )}
        </>
      )}
      {row.ok ? (
        <dl>
          {row.psuPort && ['gpu', 'eps'].includes(row.family || '') && (
            <>
              <dt>{msgText('builder.modularPsuPort')}</dt>
              <dd>{row.psuPort}</dd>
            </>
          )}
          <dt>{wire ? msgText('builder.cableUsed') : msgText('builder.hoseLength')}</dt>
          <dd>{$t(mm(row.length))}</dd>
          {row.gravity && row.gravity.acceleration > 0 && row.gravity.below > 0.05 && (
            <>
              <dt>{msgText('builder.belowLowerPort')}</dt>
              <dd>{$t(mm(row.gravity.below))}</dd>
            </>
          )}
          {(row.cores ?? 0) > 0 && (
            <>
              <dt>{msgText('builder.individualWires')}</dt>
              <dd>
                {$t(row.cores)} {msgText('builder.wires2')}
              </dd>
              <dt>{msgText('builder.longestWireEstimate')}</dt>
              <dd>{$t(mm(row.longest))}</dd>
            </>
          )}
          {(row.backRun ?? 0) > 0 && (
            <>
              <dt>{msgText('builder.continuousRearRun')}</dt>
              <dd>{$t(mm(row.backRun))}</dd>
            </>
          )}
          {row.joint && (
            <>
              <dt>{$t(row.joint.label)}</dt>
              <dd>{msgText('builder.paired')}</dd>
              <dt>{row.family === 'pwm' ? msgText('builder.stockFanLead') : msgText('builder.psuEnd')}</dt>
              <dd>
                {$t(mm(row.joint.start))}
                {(row.joint.before ?? 0) > 0
                  ? $t(' / ' + mm(row.joint.before))
                  : ' ' + msgText('builder.verify')}
              </dd>
              <dt>
                {row.family === 'pwm' ? msgText('builder.preWiredExtension') : msgText('builder.caseEnd')}
              </dt>
              <dd>
                {$t(mm(row.joint.end))}
                {(row.joint.after ?? 0) > 0
                  ? $t(' / ' + mm(row.joint.after))
                  : ' ' + msgText('builder.verify')}
              </dd>
            </>
          )}
          {row.swivel && (
            <>
              <dt>{msgText('builder.elbowRotationEst')}</dt>
              <dd>{deg(row.swivel.angle)}</dd>
            </>
          )}
          <dt>{msgText('builder.maxBendLimit')}</dt>
          <dd>
            {$t(deg(row.bendDegPer10))} / {$t(deg(row.maxBendDegPer10))}
          </dd>
          {Number.isFinite(row.tightestRadius) && (
            <>
              <dt>{msgText('builder.minBendRadius')}</dt>
              <dd>{$t(mm(row.tightestRadius))}</dd>
            </>
          )}
          {Number.isFinite(row.separation) && (
            <>
              <dt>{wire ? msgText('builder.hosesAndRigidFittings') : msgText('builder.otherLines')}</dt>
              <dd>{$t(mm(row.separation))}</dd>
            </>
          )}
        </dl>
      ) : row.axisToWall != null && row.straightDepth != null ? (
        <p>
          {msgText('builder.straightPlugShortfall')} {mm(row.straightDepth - row.axisToWall)}
        </p>
      ) : row.unassessed ? (
        <p>{issueText(row.reason)} </p>
      ) : (
        <p>
          {issueText(row.reason)}{' '}
          {!wire && row.reason === '长度不足'
            ? msgText('phrases.availableLengthStraightLineDistance', mm(row.lengthLimit), mm(row.distance))
            : row.noVerifiedElbow
              ? $t('')
              : wire
                ? msgText('builder.checkTheConnectorDirectionOrChangeThe')
                : msgText('builder.tryReversingTheRadiatorOrRotatingThe')}
        </p>
      )}
      {row.noVerifiedElbow && <small>{msgText('builder.elbowFitIsUnverifiedAndExcludedFrom')}</small>}
      {!!row.angledReferences?.length && (
        <details className="routeGuide" data-angled-reference="">
          <summary>{msgText('builder.type5AngledCableReferences')}</summary>
          <small>{msgText('builder.bothBranchesShareOneRightAngleGpu')}</small>
          {row.angledReferences.map((ref) => (
            <small key={ref.sku}>
              <a href={ref.source} target="_blank" rel="noopener noreferrer">
                Style {ref.style} · {ref.sku} ↗
              </a>
              {' · '}
              {mm(ref.length)}
              {' · '}
              {ref.exit === 'latch'
                ? msgText('builder.exitsOnLatchSide')
                : msgText('builder.exitsOppositeLatch')}
            </small>
          ))}
        </details>
      )}
      {row.family === 'pwm' && Number.isFinite(row.trialTurn) && (
        <small>
          {msgText('builder.underSwapFansSet')}
          {$t(row.location || msgText('builder.thisFan'))}
          {msgText('builder.cableExitTo')} {$t(row.trialTurn)}
          {msgText('builder.withoutChangingAirflowThenRecheckRouting')}
        </small>
      )}
      <FanLeadInfo key={[row.device, row.slot, row.header, row.amps].join('/')} row={row} />
      {row.chassisCircuit && (
        <div className="routeGuide" data-circuit={row.chassisCircuit}>
          {row.psuPort && (
            <div className="routeChain">
              {$t(row.psuPort)} → {$t(row.chassisCircuit)}
            </div>
          )}
          {row.note && <small>{$t(row.note)}</small>}
          {typeof row.partSource === 'string' && row.partSource.startsWith('https://') && (
            <a href={row.partSource} target="_blank" rel="noopener noreferrer">
              {msgText('builder.caseWiringSource')}
            </a>
          )}
        </div>
      )}
      <CardLeadInfo key={[row.device, row.slot, row.psuPort, row.leadSource].join('/')} row={row} />
      <Threaded row={row} />
      {pickOpening && connectionKey && (
        <button type="button" className="routeJump" onClick={() => pickOpening(connectionKey)}>
          {pickLabel}
        </button>
      )}
      {!!row.ties?.length && (
        <details className="routeGuide routeTies" data-used="true">
          <summary>
            {msgText('builder.cableTie')} {row.ties.length} {msgText('builder.locations')}
          </summary>
          {row.ties.map((tie) => (
            <p key={tie.id}>
              <b>{routeLabel(tie.label, tie.id)}</b>
              {tie.names.length > 1
                ? msgText('phrases.sharesATieWith', tie.names.filter((n) => n !== row.name).join('、'))
                : msgText('builder.singleBundle')}
            </p>
          ))}
        </details>
      )}
      {row.datumGrade === 'inferred' && (
        <small>
          {row.family === 'pwm'
            ? row.usage === 'pump'
              ? msgText('builder.pumpLeadExitIsEstimatedCheckWhich')
              : msgText('builder.theModeledCableExitIsApproximateCheck')
            : msgText('builder.connectorDirectionIsBasedOnModelAlignment')}
        </small>
      )}
      {(row.overall ?? 0) > 0 && (
        <small>
          {row.cableFit?.mode === 'custom'
            ? msgText('builder.suppliedCableLength')
            : row.joint
              ? msgText('builder.bothEnds')
              : msgText('builder.referenceLength')}{' '}
          {$t(mm(row.overall))}{' '}
          {typeof row.leadSource === 'string' && row.leadSource.startsWith('https://') && (
            <a href={row.leadSource} target="_blank" rel="noopener noreferrer">
              {msgText('builder.lengthSource')}
            </a>
          )}
        </small>
      )}
      <Guidance row={row} />
      <InstalledSources row={row} />
    </article>
  )
}
export default function Routing({
  report,
  config,
  edit,
  result,
  choose,
  prompt,
  pickOpening,
  pickLabel,
  issueText = (message) => $t(message || ''),
  cableLocked,
  routeProgress,
}: SelectorProps & LineControls & { prompt: React.ReactNode; cableLocked: boolean }) {
  useLocale()
  const [issueFilter, filter] = useState(false)
  const {
    rows: lines,
    waiting,
    error,
    issues,
    pending,
    disconnected,
    connected,
  } = routeStatus(report, config)
  const gaps = wiringGaps(result, config, roles)
  const firstGap = gaps.find(hardwareRole)
  const partial = gaps.length > 0 || result.unplaced?.size > 0 || result.counts?.bad > 0
  const filtered = issueFilter && issues.length > 0
  const water = lines.filter((h) => h.kind !== 'wire'),
    wires = lines.filter((h) => h.kind === 'wire')
  const belowGuide = new Set(
    wires
      .filter((w) => w.family === 'gpu' && w.ok && w.cableFit?.belowGuide)
      .map((w) => w.cableFit?.shared || w),
  ).size
  const options = result.v.chassis ? 1 : 0
  const advised = lines.filter((l) => l.advice?.used || (l.ok && l.routeEvidence?.length)).length
  const preset = (rows: RouteReport[]) => {
    const levels = new Set(
      rows.filter((l) => Number.isFinite(l.maxBendDegPer10)).map((l) => deg(l.maxBendDegPer10).slice(0, -1)),
    )
    return levels.size === 1 ? ([...levels][0] ?? '自动') : '自动'
  }
  return (
    <section className="routePanel fitChecks" aria-label={msgText('builder.automaticRouting')}>
      <header>
        <strong>{msgText('builder.automaticRouting')}</strong>
        {!!lines.length && (
          <span>
            {$t(connected)} / {lines.length} {msgText('builder.connected')}
          </span>
        )}
      </header>
      {waiting && !error && (
        <p role="status" className="routeProgress">
          <RouteProgress
            channel={routeProgress}
            config={config}
            details
            fallback={
              report?.config === config && report.routing
                ? msgText('builder.checkingConnectorsBendsAndClearance')
                : msgText('builder.readingMountingPositions')
            }
          />
        </p>
      )}
      {!!belowGuide && (
        <p className="gpuCableWarning" role="status">
          {msgText('builder.gpuStraightRun', belowGuide)}
        </p>
      )}
      {!!lines.length && partial && (
        <div className="routeReview" role="status">
          <span>{msgText('builder.onlyInstalledPartsAreCountedCheckTheBuild')}</span>
          {firstGap && (
            <button type="button" onClick={() => choose(firstGap)}>
              {msgText('builder.check3')}
              {$t(title[firstGap])}
            </button>
          )}
        </div>
      )}
      {(config.gpu ||
        config.gpus?.length ||
        config.gpuCable === 'custom' ||
        wires.some((w) => w.family === 'gpu')) && (
        <GpuCableMode config={config} edit={edit} locked={cableLocked} />
      )}
      {prompt}
      {!waiting &&
        report?.routingIssues?.map((issue, i) => (
          <p key={i} role="alert">
            {issueText(issue)}
          </p>
        ))}
      {!!issues.length && (
        <div className="routeReview">
          <span>
            {$t(
              [
                disconnected && msgText('phrases.disconnected2', disconnected),
                pending && msgText('phrases.toVerify3', pending),
              ]
                .filter(Boolean)
                .join(' · '),
            )}
          </span>
          <button aria-pressed={filtered} onClick={() => filter(!filtered)}>
            {filtered ? msgText('builder.showAll') : msgText('builder.pendingOnly')}
          </button>
        </div>
      )}
      <p>{msgText('builder.cableLengthsAreEstimatesCoolantHoseLimitsStill')}</p>
      <FanHubSummary wires={wires} hub={result.v.chassis?.fanHub} />
      <LoomSummary wires={wires} />
      {water.some((r) => r.gravity && r.gravity.acceleration > 0) && (
        <details className="routeGuide" data-used="true">
          <summary>
            <b>{msgText('builder.hoseSag')}</b> {msgText('builder.basedOnCaseOrientation')}
          </summary>
          <p>
            {msgText('builder.hoseShapeAccountsForGravityAndBending')}
            {$t(
              water.some((r) => r.gravity?.estimated) &&
                msgText('builder.whenStiffnessIsUnknownItIsEstimated'),
            )}
          </p>
        </details>
      )}
      <p>{msgText('builder.cablesLeaveAlongTheConnectorAxisSmaller')}</p>
      {wires.some((w) => w.cores) && <p>{msgText('builder.powerLeadsAreShownAsSeparateWires')}</p>}
      <div className="routeLimits">
        {(water.length > 0 || result.v.cooler?.radiator || !!result.v.gpu?.rad) && (
          <Limit
            name={msgText('builder.hoses')}
            id="hoseBend"
            {...{ edit, config }}
            standard={preset(water)}
          />
        )}
        <Limit
          name={msgText('builder.cables2')}
          id="wireBend"
          {...{ edit, config }}
          standard={preset(wires)}
        />
        {options > 0 && (
          <div className="routePreference">
            <label className="routeVisible">
              <input
                type="checkbox"
                checked={!config.freeRoute}
                onChange={(e) => edit({ freeRoute: !e.target.checked })}
              />
              {msgText('builder.preferCaseRouting')}
            </label>
            {!waiting && (
              <p>
                {config.freeRoute
                  ? msgText('builder.automaticPathsWithBendAndClearanceChecks')
                  : advised > 0
                    ? advised === 1
                      ? msgText('builder.pathWithSources')
                      : msgText('builder.pathsWithSources', advised)
                    : msgText('builder.noSuggestedRegionsUsed')}
              </p>
            )}
            {!!Object.keys(config.routing?.windows || {}).length && (
              <p>{msgText('builder.selectedOpeningsRemainRequiredInEitherMode')}</p>
            )}
          </div>
        )}
        <label className="routeVisible">
          <input
            type="checkbox"
            checked={!config.hideWires}
            onChange={(e) => edit({ hideWires: !e.target.checked })}
          />
          {msgText('builder.showCables')}
        </label>
      </div>
      <div aria-live="polite">
        {error ? (
          <p role="alert">
            {issueText(error)} {msgText('builder.returnToThe3dViewToRetry')}
          </p>
        ) : waiting ? null : !lines.length ? (
          <p>{msgText('builder.noMatchingEndpointsConnectorsPortsAndMounting')}</p>
        ) : (
          lines.map(
            (row, i) =>
              (!filtered || !row.ok) && (
                <Route
                  key={row.name + '-' + i}
                  row={row}
                  {...{ pickOpening, pickLabel, issueText }}
                  index={lines.slice(0, i).filter((r) => r.kind === row.kind).length}
                />
              ),
          )
        )}
      </div>
      {lines.some((l) => l.family === 'storage') && (
        <button className="routeJump" onClick={() => choose('second')}>
          {msgText('builder.checkDriveConnectorsAndPower')}
        </button>
      )}
      {!!result.v.gpu?.radiator && result.fit.case && (
        <button className="routeJump" onClick={() => choose('gpu')}>
          {msgText('builder.adjustGpuRadiatorOrientation')}
        </button>
      )}
      {lines.some(
        (l) => l.family === 'pwm' && l.slot?.startsWith('cooler/') && Number.isFinite(l.trialTurn),
      ) &&
        !result.v.cooler?.radiator && (
          <button className="routeJump" onClick={() => choose('cooler')}>
            {msgText('builder.viewCoolerAndFanOptions')}
          </button>
        )}
      {!!result.v.cooler?.radiator && (
        <button className="routeJump" onClick={() => choose('cooler')}>
          {msgText('builder.adjustBlockAndRadiatorOrientation')}
        </button>
      )}
      <p>{msgText('builder.estimatesUsePartEnvelopesASuggestedArea')}</p>
    </section>
  )
}
