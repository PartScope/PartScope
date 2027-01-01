import type { PartVisibility } from './PartVisibility.tsx'
import type {
  TracePlan,
  BoardSession,
  TraceGate,
  ProfileDrive,
  BoardProfile,
  BoardHub,
  ActiveEdge,
  Pair,
} from '@partscope/fit/types'
import { PartEye } from './PartVisibility.tsx'
import { $t, msgText } from '@partscope/i18n'
import React, { useState, useRef, useEffect } from 'react'
import {
  Network,
  X,
  Maximize,
  Minimize,
  ZoomIn,
  ArrowRight,
  Layers,
  Minus,
  Plus,
  Focus,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  BookOpen,
} from 'lucide-react'
import {
  palette,
  rates,
  labels,
  reachable,
  driveOptions,
  sizeText,
  accepts,
  routeChain,
  hasPhysicalGate,
} from '@partscope/renderer/boards/board'
import { indexFor } from '@partscope/renderer/boards'
import { slimBank, portCaption, signalWidth, connectorName } from '@partscope/renderer/boards/connector-view'
import './fabric.css'
import { cpuOverview, slotInfo } from '@partscope/renderer/boards/overview'
import { chainLabels, nameOf } from '@partscope/renderer/boards/trace-layout'

import type { RoutePlan } from '@partscope/renderer/classic-types'
export interface BoardControls {
  session: BoardSession
  kind: string
  selected: number
  inspect: (id: string) => void
  mux: TraceGate | null
  switchDevice: (id: string) => void
  update: (id: string, value: string) => void
  setLoads: (n: number) => void
  configureUSB: (options: string[]) => void
  full: boolean
  setFull: (next: boolean) => void
  open: () => void
  select: (i: number) => void
  activeLink: string
  branch: (key: string) => void
  follow: (i: number, key: string) => void
  locate: (i: number) => void
  macro: () => void
  close: () => void
  trace: () => void
}
interface RouteOptions {
  visibility?: PartVisibility
  diagram: boolean
  plan: RoutePlan
  memoryMode?: string
  setMemoryMode: (v: string) => void
  channel: string
  setChannel: (v: string) => void
  length: number
  setLength: (v: number) => void
  single?: ProfileDrive
}
export function MapButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="mapBtn" onClick={onClick} aria-haspopup="dialog">
      <Network />
      {msgText('atlas.iOView')}
    </button>
  )
}

export function LaneDrawing({
  plan,
  mux,
  inspect,
  trace,
}: {
  plan: TracePlan
  mux: TraceGate | null
  inspect: (id: string) => void
  trace?: (key: string) => void
}) {
  return (
    <svg
      className="laneDrawing"
      role={plan.tags.some((t) => t.connector) ? 'group' : 'img'}
      aria-label={msgText('atlas.signalPathsProjectedOntoTheMotherboard')}
    >
      {plan.links.map(({ speed, id, paths, pcie, junction, muted, key, hops }, i) => (
        <g
          key={id + '-' + i}
          className={'laneBundle' + (muted ? ' dim' : '')}
          data-i={i}
          data-key={key}
          data-link={id}
          data-speed={speed}
          style={{ color: palette[speed] }}
        >
          {paths.map((path, j) => {
            const hop = hops?.find((h) => h.lane === j)
            return (
              <g
                key={id + '/' + j + '/' + (hop?.gate || 'direct')}
                data-index={j}
                data-via={hop?.gate}
                data-input={hop?.input}
                className={mux && mux.id !== hop?.gate ? 'fadeLane' : ''}
              >
                <path className="traceBase" />
                <path
                  className="trace"
                  data-lane={pcie ? j + 1 : undefined}
                  data-sata={speed === 'SATA' ? j + 1 : undefined}
                  data-usb={['USB4', 'TB5'].includes(speed) ? j + 1 : undefined}
                />
                {hop && (
                  <>
                    <circle className="hopPad" data-point={hop.at} />
                    <path className="routeSweep" pathLength="100" />
                  </>
                )}
                <circle data-point="0" />
                <circle data-point="-1" />
                {junction !== undefined && path.length > junction && <circle data-point={junction} />}
              </g>
            )
          })}
        </g>
      ))}
      {!mux &&
        plan.tags.map(({ label, speed, leader, key, inferred, connector }, i) => {
          const width = leader ? Math.max(64, Math.ceil(label.length * 7.5) + 21) : 90
          const button =
            connector && trace && key
              ? {
                  role: 'button',
                  'aria-label': msgText('phrases.trace', label),
                  tabIndex: 0,
                  onClick: () => trace(key),
                  onKeyDown: (e: React.KeyboardEvent<SVGGElement>) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      e.stopPropagation()
                      trace(key)
                    }
                  },
                }
              : {}
          return (
            <g
              key={label + i}
              {...button}
              className="routeTag"
              data-index={i}
              data-anchor={key}
              style={{ color: palette[speed] }}
            >
              {leader && <path className="routeLeader" />}
              <rect
                width={width}
                height="23"
                x={-width / 2}
                y="-11.5"
                rx="5"
                strokeDasharray={inferred ? '4 2' : undefined}
              />
              <text y="4" textAnchor="middle">
                {$t(label)}
              </text>
            </g>
          )
        })}
      {plan.gates.map(
        (g, i) =>
          !g.muted &&
          (!mux || mux.id === g.id) && (
            <g
              key={g.id}
              data-mux={g.id}
              data-gate={i}
              className={'viaMux ' + g.side}
              style={{ color: palette[g.speed] }}
            >
              <title>{$t(g.note)}</title>
              {g.packages.map((_, j) => (
                <polygon key={j} data-package={j} opacity={g.slots.includes(j) ? 1 : 0.25} />
              ))}
              {!mux && (
                <g className="gateFlag">
                  <path />
                  <g
                    className="gateLabel"
                    data-interactive={!!g.part}
                    onClick={
                      g.part
                        ? (e) => {
                            e.stopPropagation()
                            inspect(g.id)
                          }
                        : undefined
                    }
                  >
                    <rect x="-33" y="-10" width="66" height="20" rx="4" />
                    <text textAnchor="middle" y="3.75">
                      {g.side === 'back'
                        ? msgText('builder.back') + ' '
                        : g.side === 'logic'
                          ? msgText('atlas.estimated') + ' '
                          : $t('')}
                      MUX{$t(g.side === 'front' && g.width > 1 ? ' ×' + g.lanes : '')}
                    </text>
                  </g>
                </g>
              )}
            </g>
          ),
      )}
    </svg>
  )
}

function Options({
  session,
  update,
  controls,
  mini = false,
}: {
  session: BoardSession
  update: BoardControls['update']
  controls: BoardProfile['controls']
  mini?: boolean
}) {
  const { def, values } = session
  const switches = controls.filter((c) => c.style === 'switch')
  const pick = (c: BoardProfile['controls'][number]) => (
    <select
      value={values[c.key]}
      aria-label={$t(c.label)}
      title={$t(c.label)}
      key={c.key}
      onChange={(e) => update(c.key, e.target.value)}
    >
      {c.options.map(([v, t]) => (
        <option key={v} value={v} disabled={!reachable(def, values, c.key, v)}>
          {$t(t)}
        </option>
      ))}
    </select>
  )
  return (
    <>
      {controls
        .filter((c) => c.style !== 'switch')
        .map((c) =>
          c.style === 'segments' ? (
            <label key={c.key} className={'controlField' + (mini ? ' smallField' : '')}>
              <span>{$t(c.label)}</span>
              {$t(pick(c))}
            </label>
          ) : (
            pick(c)
          ),
        )}
      {!!switches.length && (
        <div className="driveSwitch">
          {switches.map((c) => (
            <button
              key={c.key}
              role="switch"
              aria-label={msgText('phrases.simulateInstalling', c.label)}
              aria-checked={values[c.key] === 'on'}
              disabled={!reachable(def, values, c.key, 'on')}
              onClick={() => update(c.key, values[c.key] === 'on' ? 'off' : 'on')}
            >
              {$t(c.label)}
              <i className="switchDot" />
            </button>
          ))}
        </div>
      )}
    </>
  )
}
function TracePicker({ plan, branch }: { plan: RoutePlan; branch: BoardControls['branch'] }) {
  const options = plan.choices ?? [],
    active = options.findIndex((o) => o.value === plan.branch?.value)
  const move = (step: number) => {
    const option = options[(active + options.length + step) % options.length]
    if (option) branch(option.value)
  }
  const groups = Array.from(new Set(options.map((o) => o.group || '')))
  return (
    <div className="tracePicker">
      <button aria-label={msgText('atlas.previousPath')} onClick={() => move(-1)}>
        <ChevronLeft />
      </button>
      <select
        aria-label={msgText('atlas.traceTarget')}
        value={plan.branch?.value ?? ''}
        onChange={(event) => branch(event.target.value)}
      >
        {groups.map((name) => (
          <optgroup key={name} label={name ? $t(name) : msgText('atlas.overview')}>
            {options
              .filter((o) => (o.group || '') === name)
              .map((o) => (
                <option key={o.value} value={o.value}>
                  {$t(o.label)}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <button aria-label={msgText('atlas.nextPath')} onClick={() => move(1)}>
        <ChevronRight />
      </button>
    </div>
  )
}
function SlimPicker({
  bank,
  session,
  kind,
  plan,
  follow,
  branch,
}: Pick<BoardControls, 'session' | 'kind' | 'follow' | 'branch'> & {
  bank: NonNullable<ReturnType<typeof slimBank>>
  plan: RoutePlan
}) {
  const { def } = session
  const current = plan.branch?.value || kind
  const choose = (k: string) => {
    if (k === 'expansion') follow(indexFor(def, 'cpu'), k)
    else if (kind === 'cpu' && plan.choices?.some((c) => c.value === k)) branch(k)
    else follow(indexFor(def, k === 'slim' ? 'slim' : (session.edges[k]?.part ?? k)), k)
  }
  return (
    <section className="slimPicker" aria-label={msgText('atlas.traceSlimsasPorts')}>
      <button
        className="slimAll"
        data-connector="slim"
        onClick={() => choose('slim')}
        aria-pressed={current === 'slim'}
      >
        <b>
          SlimSAS · {bank.keys.length} {msgText('atlas.ports')}
        </b>
        <span>{$t(bank.summary)}</span>
      </button>
      <div className="slimPorts">
        {bank.ports.map((e) => (
          <button
            key={e.key}
            data-connector={e.key}
            aria-pressed={current === e.key}
            onClick={() => choose(e.key)}
            style={{ '--wire': e.color }}
            title={$t(
              e.title +
                ' · ' +
                e.sub +
                ' · ' +
                (bank.dual.includes(e.key) ? msgText('atlas.switchableToSata') : msgText('atlas.pcieOnly')),
            )}
          >
            <b>{$t(connectorName(e))}</b>
            <span>{$t(portCaption(def, e))}</span>
          </button>
        ))}
      </div>
      {current !== 'expansion' && (
        <button className="expansionBack" onClick={() => choose('expansion')}>
          {msgText('atlas.expansionAndStorage')}
          <ArrowRight />
        </button>
      )}
    </section>
  )
}
function Chain({ session, plan }: { session: BoardSession; plan: RoutePlan }) {
  return (
    <ol className="routeChain" aria-label={msgText('atlas.signalPath')}>
      {plan.chain?.map((k) => {
        const node = session.edges[k] || session.def.hubs.find((h) => h.key === k)
        if (!node) return null
        const m = 'mux' in node ? node.mux : null
        return (
          <li
            key={k}
            data-step={k}
            style={{ '--wire': ('color' in node && node.color) || palette[node.speed] }}
          >
            {m && (
              <span className="traceHop">
                {m.direct ? msgText('phrases.direct', m.direct) + ' ' : $t('')}
                {hasPhysicalGate(m) ? $t('MUX') : msgText('atlas.shared')} ×{$t(m.sw)}
              </span>
            )}
            {'logicalVia' in node && node.logicalVia && (
              <span className="traceHop">
                {$t(node.logicalVia)} {msgText('atlas.logicalNode')}
              </span>
            )}
            <div>
              <b>{$t(nameOf(session, k))}</b>
              {node.parent && <span>{$t(node.lanes ? node.sub : rates[node.speed] || node.sub)}</span>}
            </div>
          </li>
        )
      })}
    </ol>
  )
}
function macroURL(gate?: TraceGate | null) {
  const proof = gate?.proof
  if (!proof || typeof proof !== 'object' || !('macro' in proof)) return
  const macro = proof.macro
  if (macro && typeof macro === 'object' && 'url' in macro && typeof macro.url === 'string') return macro.url
}
function RouteSources({ def, plan, mux }: { def: BoardProfile; plan: RoutePlan; mux: TraceGate | null }) {
  const proof = def.ioProof
  if (!proof && !plan.gates.some(macroURL)) return null
  const macro = macroURL(mux || plan.gates.find((g) => g.proof && !g.muted))
  return (
    <div className="routeSources">
      {proof?.manual && (
        <a target="_blank" rel="noreferrer" href={proof.manual}>
          <BookOpen />
          {$t(proof.diagram?.source || msgText('atlas.officialBlockDiagram'))}
        </a>
      )}
      {macro && (
        <a target="_blank" rel="noreferrer" href={macro}>
          {msgText('atlas.packageCloseUp')}
          <ExternalLink />
        </a>
      )}
      {proof?.scan?.url && (
        <a target="_blank" rel="noreferrer" href={proof.scan.url}>
          {msgText('atlas.rearPcbPhoto')}
          <ExternalLink />
        </a>
      )}
    </div>
  )
}
export function RouteControl(props: BoardControls & RouteOptions) {
  const {
    session,
    kind,
    single,
    length,
    setLength,
    memoryMode,
    setMemoryMode,
    channel,
    setChannel,
    diagram,
    open,
    close,
    macro,
    plan,
    switchDevice,
    configureUSB,
    select,
    setLoads,
  } = props
  const { def, edges, disabled, usb, loads, mode } = session
  const { mux, inspect } = props
  const visibleGates = plan.gates.filter((g) => !g.muted && (!mux || g.id === mux.id))
  const allocations = (plan.allocations || []).filter((g) => !g.muted && !mux)
  const drive = kind === 'm2all' || single,
    ram = kind === 'ram',
    edge = edges[kind]
  const count = def.drives.filter((c) => (!single || single.key === c.key) && accepts(c, length)).length
  const colors = Array.from(new Set(plan.links.filter((v) => !v.muted).map((v) => v.speed)))
  const bank = slimBank(session)
  const showBank =
    bank && (plan.slimSata || ['cpu', 'slim', 'peg', 'pcie'].includes(kind) || bank.keys.includes(kind))
  const isOverview = showBank && plan.branch?.value === 'expansion'
  const inBank = showBank && (plan.branch?.value === 'slim' || ['slim', 'sata'].includes(kind))
  const targetKind =
    kind === 'cpu' && plan.scoped && plan.selectedLink
      ? edges[plan.selectedLink]?.trace || plan.selectedLink
      : kind
  const options = def.controls.filter((o) =>
    inBank
      ? bank.dual.includes(o.key)
      : o.scopes.includes(kind) &&
        (o.style !== 'drive' || (edge?.lanes ?? 0) > 0) &&
        (o.style === 'platform' || o.scopes.includes(targetKind)),
  )
  const names: Record<string, string> = labels
  const title =
    single?.name || def.labels?.[kind] || names[kind] || edge?.title || def.parts[props.selected]?.label
  const allMemory = def.memory.topologies
  const manyChannels = ram && def.memory.channels.length > 3
  const channelData = def.memory.generation === 'DDR4' ? 'DDR4 · 64 bit' : 'DDR5 · 2 × 32 bit'
  const terminal = plan.selectedLink ? edges[plan.selectedLink] : undefined
  const knownChain = !!plan.chain?.length && !mux
  const logical = plan.links.some((l) => edges[l.key]?.logicalVia)
  const positionUnknown = plan.chain?.some(
    (k) => edges[k]?.placementUnknown || def.hubs.some((h) => h.key === k && h.placementUnknown),
  )
  const info = disabled[kind]
    ? msgText('atlas.disabledInThisSimulationTheDeviceAnd')
    : kind === 'usb4'
      ? [
          edge?.off ? edge.info : def.notes?.usb4,
          edge?.off || def.usbLabels ? '' : edge?.info,
          !session.video
            ? msgText('atlas.simulatingACpuWithoutIntegratedGraphicsVideo')
            : usb.includes('display')
              ? msgText('atlas.videoOutputNeedsIntegratedGraphics')
              : '',
        ]
          .filter(Boolean)
          .join('')
      : kind === 'peg' && edges.peg2
        ? slotInfo(session)
        : kind === 'cpu' || kind === 'peg' || kind === 'm2all'
          ? def.notes?.[kind] || cpuOverview(session).note
          : def.notes?.[kind] || edge?.info
  return (
    <section
      className={
        'routeControl frosted' +
        (def.ioProof || def.traceLayout ? ' tracePanel' : '') +
        (showBank ? ' connectorPanel' : '')
      }
      inert={diagram}
      aria-label={msgText('atlas.traceLanes')}
    >
      <div className="rcTop">
        {single && (
          <button className="allDisks" onClick={() => select(indexFor(def, 'm2all'))}>
            {msgText('atlas.allSockets')}
          </button>
        )}
        <strong>
          {$t(title)}
          {single
            ? edge?.off
              ? ' ' + msgText('atlas.disabled')
              : edge?.lanes
                ? $t(' ×' + edge.lanes)
                : edge?.speed === 'SATA'
                  ? $t(' · SATA')
                  : $t('')
            : $t('')}
        </strong>
        {drive && !single && (
          <span>
            {$t(count)} {msgText('atlas.matches')}
          </span>
        )}
        <PartEye visibility={props.visibility} index={props.selected} caption />
        <button className="rcClose" aria-label={msgText('atlas.hideLabels')} onClick={close}>
          <X />
        </button>
      </div>
      {!!plan.choices?.length && !loads && !mux && <TracePicker plan={plan} branch={props.branch} />}
      {showBank && (
        <SlimPicker {...{ bank, session, kind, plan }} follow={props.follow} branch={props.branch} />
      )}
      {knownChain && <Chain session={session} plan={plan} />}
      {ram && (
        <>
          {allMemory.length > 1 && (
            <div className="rcOptions">
              {allMemory.map((v) => (
                <button key={v} aria-pressed={memoryMode === v} onClick={() => setMemoryMode(v)}>
                  {v === 'tee'
                    ? msgText('atlas.tShaped')
                    : v === 'chain'
                      ? msgText('atlas.daisyChain')
                      : $t('1DPC')}
                </button>
              ))}
            </div>
          )}
          <div className={'rcOptions' + (manyChannels ? ' rcChannels' : '')}>
            {['', ...def.memory.channels].map((v) => {
              const label = v ? msgText('phrases.lane', v) : $t(channelLabel(def.memory))
              return (
                <button
                  key={v}
                  title={label}
                  aria-label={label}
                  aria-pressed={channel === v}
                  onClick={() => setChannel(v)}
                >
                  {manyChannels && v ? (
                    <>
                      <i style={{ background: palette[v] }} />
                      {v}
                    </>
                  ) : (
                    label
                  )}
                </button>
              )
            })}
          </div>
          {manyChannels && (
            <div className="rcInfo">
              {channel ? msgText('phrases.lane', channel) : msgText('fit.perChannel')} · {channelData}
            </div>
          )}
        </>
      )}
      {drive && (
        <div className="sizes">
          {[0, ...driveOptions(def, single)].map((mm) => (
            <button key={mm} aria-pressed={length === mm} onClick={() => setLength(mm)}>
              {$t(sizeText(mm))}
            </button>
          ))}
        </div>
      )}
      <Options session={session} update={props.update} controls={options} mini />
      {kind === 'pch' && !!loads && (
        <button className="allDisks" onClick={() => setLoads(0)}>
          {msgText('atlas.endSimulationAndShowAllPaths')}
        </button>
      )}
      {edge?.control && (
        <div className="driveSwitch">
          <button
            role="switch"
            aria-checked={!edge.off}
            disabled={!!mode.allocation[kind]?.off}
            onClick={() => switchDevice(kind)}
          >
            {$t(kind === 'usb4' ? (def.usbController ? def.usbController + ' ' : 'USB4 ') : '')}
            {msgText('atlas.controller')}
            <i className="switchDot" />
          </button>
        </div>
      )}
      {kind === 'usb4' &&
        usb.map((mode, i) => {
          const spec = def.usbLabels?.[i],
            label = spec?.short || 'EC' + (i + 1)
          if (edge?.off && !spec?.independent) return null
          return (
            <div className="usbChoice" key={i} data-port={def.usb?.[i]}>
              <button
                title={$t(spec?.locate || msgText('atlas.focusOnRearUsbC'))}
                onClick={() => select(indexFor(def, def.usb?.[i] ?? ''))}
              >
                {$t(label)}
              </button>
              {(
                [
                  ['off', msgText('atlas.disconnect')],
                  ['data', msgText('atlas.data')],
                  ['display', msgText('atlas.video')],
                ] as const
              ).map(([v, action]) => (
                <button
                  key={v}
                  disabled={v === 'display' && !session.video}
                  aria-pressed={mode === v}
                  aria-label={$t(label) + ' ' + action}
                  onClick={() => configureUSB(usb.map((old, k) => (k === i ? v : old)))}
                >
                  {action}
                </button>
              ))}
            </div>
          )
        })}
      {colors.length > 0 && (!manyChannels || !colors.every((k) => def.memory.channels.includes(k))) && (
        <div className="rcLegend">
          {colors.map((speed) => (
            <span key={speed} style={{ color: palette[speed] }}>
              <i />
              {def.memory.channels.includes(speed)
                ? msgText('phrases.channel', speed, channelData)
                : $t(rates[speed])}
            </span>
          ))}
        </div>
      )}
      {!!visibleGates.length && (
        <div className="passThrough">
          {visibleGates.map((g) => {
            const to = Object.entries(g.outputs)
              .map(
                ([k, n]) =>
                  (edges[k]?.title ?? k) +
                  (edges[k]?.speed === 'SATA' ? ' · SATA' : g.width > 1 ? ' ×' + n : ''),
              )
              .join(' / ')
            const root = def.hubs.find((h) => h.key === g.root)?.label
            return g.part ? (
              <button
                key={g.id}
                data-focus-mux={g.id}
                aria-pressed={!!mux}
                aria-label={mux ? msgText('atlas.showAllPaths') : msgText('phrases.locate', g.title)}
                title={$t(g.note)}
                onClick={() => inspect(g.id)}
              >
                {mux ? <ArrowRight className="backToTrace" /> : <ZoomIn />}
                <span>
                  {mux
                    ? msgText('atlas.showAllPaths')
                    : $t(g.title + (g.side === 'back' ? ' · ' + msgText('builder.back') : ''))}
                </span>
                <small>
                  {$t(root)} → MUX → {$t(to)}
                </small>
              </button>
            ) : (
              <a key={g.id} title={$t(g.note)} target="_blank" rel="noreferrer" href={g.source}>
                {msgText('atlas.via')} {$t(g.title)} {msgText('atlas.estimatedPosition')}
              </a>
            )
          })}
        </div>
      )}
      {!!allocations.length && (
        <div className="rcAllocation">
          {allocations.map((g) => (
            <a key={g.id} href={g.source} target="_blank" rel="noreferrer" title={$t(g.note)}>
              <BookOpen />
              {$t(g.title)}
              <span>{msgText('atlas.lanes', g.lanes, g.width)}</span>
              <ExternalLink />
            </a>
          ))}
          <small>{msgText('atlas.theManualConfirmsTheLaneSplitOnly')}</small>
        </div>
      )}
      <p className="rcInfo" aria-live="polite">
        {mux
          ? $t(mux.note)
          : $t(
              <>
                {(terminal || edge)?.inferred ? msgText('atlas.estimated2') + ' ' : $t('')}
                {isOverview
                  ? $t(cpuOverview(session).note)
                  : inBank
                    ? $t(bank.description)
                    : showBank && terminal?.off
                      ? msgText('phrases.isEmptyReconnectItAbove', terminal.title)
                      : $t((plan.scoped && terminal?.info) || info)}
                {!knownChain && edge?.mux && edge.mux.direct > 0
                  ? msgText(
                      'phrases.directPlus2',
                      edge.mux.direct,
                      edge.mux.sw,
                      hasPhysicalGate(edge.mux)
                        ? ' ' + msgText('atlas.viaAMux')
                        : ' ' + msgText('atlas.switchable'),
                    )
                  : $t('')}
              </>,
            )}
      </p>
      {!mux && (def.ioProof || def.traceLayout) && (
        <div className="rcLimits">
          {logical && <small>{$t(def.ioProof?.diagram?.missing)}</small>}
          {positionUnknown && plan.scoped && terminal && (
            <small>{msgText('atlas.dashedBoxesIndicateUnconfirmedChipLocations')}</small>
          )}
          {visibleGates.some((g) => g.verifiedBank) && (
            <small>{msgText('atlas.switchLocationsComeFromPhotosIndividualLane')}</small>
          )}
        </div>
      )}
      <small>
        {showBank
          ? msgText('atlas.logicalLayoutEachLineRepresentsOnePcie')
          : ram
            ? msgText('atlas.laneDiagramInternalPcbRoutingIsUnpublished')
            : kind === 'sata' || edge?.speed === 'SATA'
              ? msgText('fit.logicalRoutingOneLinePerSataLink')
              : kind === 'usb4'
                ? msgText('atlas.theControllerUplinkShowsPcieLanesPorts')
                : msgText('atlas.logicalRoutingOneLinePerPcieLane')}
      </small>
      {showBank && bank.source && (
        <div className="routeSources">
          <a href={bank.source[1]} target="_blank" rel="noreferrer">
            <BookOpen />
            {msgText('atlas.official')}
            {$t(bank.source[0])}
            <ExternalLink />
          </a>
        </div>
      )}
      <RouteSources {...{ def, plan, mux }} />
      <div className="rcFoot">
        <MapButton onClick={open} />
        <button className="rcMacro" onClick={macro}>
          <ZoomIn />
          {msgText('atlas.closeUp')}
        </button>
      </div>
    </section>
  )
}

type Hub = BoardHub & { x?: number; w?: number; y: number; h: number }
type Row = ActiveEdge & { root: number; cy: number; start?: number; end?: number; detail?: string }
interface Grid {
  hubs: Hub[]
  rows: Row[]
  height: number
  tandem?: boolean
}
// Draw a tandem chipset like the vendor's block diagram. Logical parents
// drive the two lower columns, independent of their physical board positions.
function tandemNetwork(def: BoardProfile, edges: BoardSession['edges']) {
  const hubs: Hub[] = [],
    rows: Row[] = [],
    byParent = def.hubs.map((h) =>
      Object.values(edges)
        .filter((r) => r.parent === h.key)
        .sort((u, v) => (u.rank ?? 0) - (v.rank ?? 0)),
    )
  const [cpu = [], first = [], second = []] = byParent
  const n = Math.max(4, Math.ceil(cpu.length / 2)),
    m = Math.max(5, first.length, second.length)
  const upper = 32 * n - 4,
    lower = 32 * m - 4,
    top = upper + 38
  const layout = [
    { x: 342, w: 216, y: 2, h: upper },
    { x: 315, w: 110, y: top, h: lower },
    { x: 475, w: 110, y: top, h: lower },
  ]
  def.hubs.forEach((h, i) => {
    const bounds = layout[i]
    if (bounds) hubs.push({ ...h, ...bounds })
  })
  for (let i = 0; i < 3; i++) {
    const h = hubs[i]
    if (!h || h.x == null || h.w == null) continue
    const left = h.x,
      right = h.x + h.w
    const sets = i === 0 ? [cpu.slice(0, n), cpu.slice(n)] : i === 1 ? [first, []] : [[], second]
    sets.forEach((children, side) =>
      children.forEach((r, j) => {
        const step = (h.h + 4) / children.length,
          cy = h.y - 2 + (j + 0.5) * step
        const start = side ? right : left,
          end = side ? 900 - (i ? 263 : 280) : i ? 263 : 280
        const childrenOfNode = Object.values(edges).filter((v) => v.parent === r.key)
        const detail = childrenOfNode.map((v) => v.title.split(' · ')[0]).join(' / ')
        const sub = r.sub === r.title ? rates[r.speed]?.replace('USB · ', '') || r.sub : r.sub
        rows.push({ ...r, root: i, side, start, end, cy, sub, detail })
      }),
    )
  }
  return { hubs, rows, height: top + lower + 2, tandem: true }
}
function network({ def, edges }: BoardSession): Grid {
  if (
    def.hubs.length === 3 &&
    def.hubs[2]?.parent === def.hubs[1]?.key &&
    def.hubs[1]?.parent === def.hubs[0]?.key
  )
    return tandemNetwork(def, edges)
  const hubs: Hub[] = [],
    rows: Row[] = []
  let y = 3
  for (const q of def.hubs) {
    const children = Object.values(edges).filter((r) => r.parent === q.key)
    const count = Math.max(2, 1 + Math.max(...children.map((r) => r.rank ?? 0)))
    const h = count * 36 - 4
    const root = hubs.length
    hubs.push({ ...q, y, h })
    for (const side of [0, 1]) {
      const sideRows = children.filter((r) => r.side === side)
      const step = (count * 36) / Math.max(sideRows.length, 1)
      for (const r of sideRows) rows.push({ ...r, root, cy: y - 2 + ((r.rank ?? 0) + 0.5) * step })
    }
    y += h + 48
  }
  return { hubs, rows, height: y - 45 }
}
function Wires({
  def,
  hubs,
  rows,
  height,
  active,
  highlighted,
  tandem,
}: Grid & { def: BoardProfile; active: string; highlighted: Set<string> }) {
  return (
    <svg
      className="networkWires"
      viewBox={'0 0 900 ' + height}
      preserveAspectRatio="none"
      aria-label={
        hubs.length === 1
          ? msgText('atlas.directCpuLinks')
          : hubs.length === 2
            ? msgText('atlas.cpuAndChipsetLinks')
            : msgText('atlas.cpuAndCascadedChipsetLinks')
      }
    >
      {hubs.slice(1).map((h, i) => (
        <g
          key={h.key}
          className={highlighted.has(h.key) ? 'netOn' : ''}
          data-trunk={i ? 'cascade' : 'uplink'}
          data-node={h.key}
          style={{ color: palette[h.speed] }}
        >
          {Array.from({ length: h.lanes || 1 }, (_, j) => {
            const offset = (j - ((h.lanes || 1) - 1) / 2) * 5
            const line = i
              ? 'M424 ' + (h.y + h.h / 2 + offset) + 'h52'
              : 'M' + (377 + offset) + ' ' + ((hubs[0]?.h ?? 0) + 1) + 'v39'
            return <path key={j} d={tandem ? line : 'M' + (403 + j * 6) + ' ' + (h.y - 49) + 'v50'} />
          })}
        </g>
      ))}
      {rows.map((r) => {
        const hot = highlighted.has(r.key) || active === r.parent
        const n = signalWidth(def, r) || 1,
          flip = r.side ? 1 : -1
        const step = Math.min(5.5, (tandem ? 25 : 28) / n),
          start = r.start ?? 450 + flip * 101,
          end = r.end ?? 450 + flip * 158
        return (
          <g
            key={r.key}
            data-path={r.key}
            style={{ color: r.color }}
            className={(hot ? 'netOn ' : '') + (r.off ? 'netOff' : r.inferred ? 'netInferred' : '')}
          >
            {Array.from({ length: n }, (_, i) => {
              const y = r.cy + (i - (n - 1) / 2) * step
              return (
                <path
                  key={i}
                  d={'M' + start + ' ' + y + ' H' + end}
                  data-line={r.lanes && !r.off ? i + 1 : undefined}
                  data-sata={!r.off && r.speed === 'SATA' ? i + 1 : undefined}
                />
              )
            })}
            {r.mux && (
              <g
                className="netMux"
                transform={
                  'translate(' +
                  (start + end) / 2 +
                  ' ' +
                  (r.cy + (tandem ? r.mux.direct * step * 0.5 : 0)) +
                  ')'
                }
                data-via={r.gate}
              >
                <title>{$t(r.mux.title + ' · ' + r.mux.note)}</title>
                <rect
                  x="-22"
                  y={tandem && r.mux.direct ? -6 : -9.5}
                  width="44"
                  height={tandem && r.mux.direct ? 12 : 19}
                  rx="3"
                />
                <text textAnchor="middle" y="3.5">
                  {hasPhysicalGate(r.mux) ? $t('MUX') : msgText('atlas.allocation')}
                  {$t(r.lanes ? ' ×' + r.mux.sw : '')}
                </text>
              </g>
            )}
            {r.logicalVia && !r.mux && !r.off && (
              <g
                className="netMux"
                transform={'translate(' + (start + end) / 2 + ' ' + r.cy + ')'}
                data-logic={r.logicalVia}
              >
                <rect x="-21" y="-10" width="42" height="20" rx="3" />
                <text textAnchor="middle" y="3.5">
                  {$t(r.logicalVia)}
                </text>
              </g>
            )}
          </g>
        )
      })}
    </svg>
  )
}

function DiagramSources({ def }: { def: BoardProfile }) {
  const refs = def.references ?? []
  if (refs.length <= 4)
    return refs.map(([text, url]) => (
      <a key={text} href={url} target="_blank" rel="noreferrer">
        {$t(text)}
      </a>
    ))
  const source = def.ioProof
  return (
    <>
      {source?.manual && (
        <a target="_blank" href={source.manual} rel="noreferrer">
          {msgText('atlas.officialBlockDiagram2')} {$t(source.diagram?.source || 'PDF')} ↗
        </a>
      )}
      <details
        className="networkRefs"
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false
        }}
      >
        <summary>{msgText('atlas.references')}</summary>
        <div>
          {refs.map(([text, url]) => (
            <a key={text} href={url} target="_blank" rel="noreferrer">
              {$t(text)}
            </a>
          ))}
          {source && (
            <>
              <a href={source.scan.url} target="_blank" rel="noreferrer">
                {msgText('atlas.pcbRearScan')}
              </a>
              {source.groups.map((g) => (
                <a key={g.key} href={g.macro.url} target="_blank" rel="noreferrer">
                  {$t(g.signal)} {msgText('atlas.macro')}
                </a>
              ))}
            </>
          )}
        </div>
      </details>
    </>
  )
}
export function Fabric(props: BoardControls & { scope: string; channel: string }) {
  const { scope, session, selected, switchDevice, update, macro, close, setLoads, full, setFull } = props
  const { def, mode, values, edges, loads } = session
  const { rows, hubs, height, tandem } = network(session)
  const summary = cpuOverview(session)
  const bank = slimBank(session)
  const current = def.parts[selected]
  const port = Object.keys(edges).find((k) => edges[k]?.part === current?.id && edges[k]?.port != null)
  const branchKeys = def.routes[scope]?.filter((k) => !!edges[k] && !edges[k]?.off) || []
  const entry =
    props.activeLink ||
    (scope === 'ram'
      ? branchKeys.find((k) => edges[k]?.channel === props.channel) ||
        branchKeys.find((k) => edges[k]?.channel) ||
        branchKeys[0] ||
        'a'
      : hubs.find((q) => q.part === current?.id)?.key ||
        port ||
        (scope === 'pch'
          ? hubs[1]?.key || 'pch'
          : scope === 'm2all'
            ? 'm1'
            : edges[scope]
              ? scope
              : Object.keys(edges).find((k) => edges[k]?.part === current?.id) ||
                branchKeys.find((k) => current?.members?.includes(edges[k]?.part ?? '')) ||
                branchKeys[0] ||
                'cpu'))
  const [active, focus] = useState(entry),
    [zoom, scale] = useState(1)
  const area = useRef<HTMLDivElement>(null),
    pan = useRef<Pair | null>(null)
  const group = !!bank && active === 'slim'
  const node = edges[active],
    chain = group ? [def.hubs[0]?.key ?? 'cpu'] : routeChain(def, active)
  const hub = hubs.find((q) => q.key === active)
  const title = (k: string) => edges[k]?.title || hubs.find((h) => h.key === k)?.label
  const branch = rows.find((r) => chain.includes(r.key))
  const leaves = branch ? Object.values(edges).filter((e) => e.parent === branch.key) : []
  const target = indexFor(def, group ? 'slim' : node?.part || hub?.part || active)
  const picked = def.loads.filter((k, i) => loads & (1 << i) && !edges[k]?.off)
  const demand = picked.reduce((sum, k) => sum + (edges[k]?.lanes || 0), 0)
  const routes = new Set([
    ...chain,
    ...(group ? bank.keys : []),
    ...picked.flatMap((k) => edges[k]?.chain ?? []),
  ])
  const adjust = (delta: number) => scale((z) => Math.min(2.6, Math.max(1, +(z + delta).toFixed(2))))
  const reset = () => {
    scale(1)
    area.current?.scrollTo(0, 0)
  }
  const locate = () => (active === 'usb4' ? props.follow(target, active) : props.locate(target))
  const capacity = def.hubs[1]?.lanes || 0
  const info = group
    ? bank.description
    : loads
      ? msgText(
          'phrases.concurrentReadsSharedUplink',
          demand,
          capacity,
          demand > capacity
            ? msgText('atlas.requestedLaneWidthExceedsTheUplinkActual')
            : msgText('atlas.totalLaneWidthOfEnabledDevices'),
        )
      : node?.off && node?.control && !mode.allocation[active]?.off
        ? msgText('atlas.disabledInThisSimulationTheControllerAnd')
        : node?.info || (active === 'cpu' ? summary.note : def.notes?.pch)
  const allControls = def.controls.filter((c) => !['switch', 'drive'].includes(c.style))
  const hasTrace = def.parts[target]?.trace
  const muxPart = node?.mux?.part
  useEffect(() => {
    const el = area.current
    if (!el) return
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      if (e.shiftKey || zoom > 1 || (el.clientWidth > 675 && el.scrollHeight <= el.clientHeight + 2)) {
        e.preventDefault()
        adjust(e.deltaY > 0 ? -0.2 : 0.2)
      }
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [zoom])
  const pct = (v: number) => (v * 100) / height + '%'
  return (
    <section className="fabric" role="dialog" aria-label={msgText('atlas.interactiveIOMap')}>
      <div className="netTop">
        <h2>
          <Network />
          {msgText('atlas.boardIO')}
        </h2>
        <Options
          session={session}
          update={update}
          controls={allControls.filter((c) => c.style !== 'segments')}
        />
        <div className="netZoom">
          <button
            aria-label={msgText('atlas.zoomOutOnMap')}
            onClick={() => adjust(-0.25)}
            disabled={zoom <= 1}
          >
            <Minus />
          </button>
          <button aria-label={msgText('atlas.resetMap')} onClick={reset}>
            <Focus />
          </button>
          <button aria-label={msgText('atlas.zoomInOnMap')} onClick={() => adjust(0.25)}>
            <Plus />
          </button>
        </div>
        {selected >= 0 && (
          <button className="fabMacro" onClick={macro}>
            <ZoomIn />
            {msgText('atlas.closeUp')}
          </button>
        )}
        <button
          aria-label={full ? msgText('atlas.exitFullScreen') : msgText('atlas.fullScreenMap')}
          onClick={() => setFull(!full)}
        >
          {full ? <Minimize /> : <Maximize />}
        </button>
        <button
          aria-label={msgText('atlas.closeMap')}
          title={msgText('atlas.restorePreviousViewEsc')}
          autoFocus
          onClick={close}
        >
          <X />
        </button>
      </div>
      <div className="netLegend">
        <span className="known">{msgText('atlas.verifiedInSpecs')}</span>
        <span className="estimate">{msgText('atlas.dashedLinesIndicateEstimates')}</span>
        {bank && (
          <button className="netSlim" data-bank="slim" onClick={() => focus('slim')} aria-pressed={!!group}>
            SlimSAS ×{bank.keys.length}
            <b>{$t(bank.summary)}</b>
          </button>
        )}
        <DiagramSources def={def} />
        {!!def.loads.length && (
          <button onClick={() => setLoads(loads ? 0 : (1 << def.loads.length) - 1)}>
            {loads ? msgText('atlas.endSimulation') : msgText('atlas.simulateConcurrentUse')}
          </button>
        )}
      </div>
      <div className="netBody">
        {allControls.some((c) => c.style === 'segments') && (
          <div className="netAllocation">
            <Options
              session={session}
              update={update}
              controls={allControls.filter((c) => c.style === 'segments')}
            />
          </div>
        )}
        <div
          ref={area}
          className="netArea"
          onPointerDown={(e) => {
            if ((e.target instanceof Element && e.target.closest('button')) || e.pointerType === 'touch')
              return
            const el = e.currentTarget
            el.setPointerCapture(e.pointerId)
            pan.current = [e.clientX + el.scrollLeft, e.clientY + el.scrollTop]
          }}
          onPointerUp={() => (pan.current = null)}
          onPointerCancel={() => (pan.current = null)}
          onPointerMove={(e) => {
            if (pan.current) e.currentTarget.scrollTo(pan.current[0] - e.clientX, pan.current[1] - e.clientY)
          }}
        >
          <div
            className={'netContent' + (tandem ? ' tandem' : '')}
            style={{ width: 100 * zoom + '%', height: 100 * zoom + '%', '--netCoords': height }}
          >
            <Wires {...{ def, hubs, rows, height, active, tandem, highlighted: routes }} />
            {hubs.map(({ key, label, x, w, y, h, parent }, i) => (
              <button
                key={key}
                data-hub={key}
                className={'netHub h' + i + (routes.has(key) ? ' active' : '')}
                aria-pressed={key === active}
                onClick={() => focus(key)}
                style={{
                  top: pct(y),
                  height: pct(h),
                  ...(tandem && x != null && w != null ? { left: x / 9 + '%', width: w / 9 + '%' } : {}),
                }}
              >
                <b>{$t(label)}</b>
                {!i ? (
                  <>
                    <span>{bank ? msgText('atlas.expansionAndStorage2') : $t(summary.cpu)}</span>
                    <div className="countBar">
                      {summary.bars.flatMap(([k, n]) =>
                        Array.from({ length: n }, (_, j) => (
                          <i
                            key={k + j}
                            title={$t(title(k) || msgText('builder.free'))}
                            style={{ background: edges[k]?.color || '#506070' }}
                          />
                        )),
                      )}
                    </div>
                    <span>{$t(summary.line)}</span>
                    <small>{$t(summary.caption)}</small>
                    {bank && (
                      <span className="hubBank">
                        SlimSAS ×{bank.keys.length}
                        <small>{$t(bank.summary)}</small>
                      </span>
                    )}
                  </>
                ) : (
                  <>
                    <span>
                      {hubs.length === 2
                        ? msgText('atlas.platformControllerHub')
                        : $t(
                            def.platform +
                              ' · ' +
                              (i === 1 ? msgText('atlas.upstream') : msgText('atlas.downstream')),
                          )}
                    </span>
                    <small>
                      {msgText('atlas.to')} {$t(i === 1 ? 'CPU' : title(parent))}
                    </small>
                  </>
                )}
              </button>
            ))}
            {hubs.slice(1).map((h, i) => (
              <span
                key={h.key}
                style={
                  tandem
                    ? {
                        top: pct(i ? h.y + h.h / 2 - 44 : h.y - 36),
                        height: pct(34),
                        left: i ? '50%' : '44%',
                      }
                    : { top: pct(h.y - 47), height: pct(46) }
                }
                className={'trunkLabel' + (tandem && i ? ' across' : '')}
              >
                {$t(h.sub)}
              </span>
            ))}
            {rows.map((r) => {
              const bit = def.loads.indexOf(r.key),
                reading = picked.includes(r.key)
              const sw = r.switch || r.control || (!!loads && bit >= 0)
              const locked = r.switch
                ? !reachable(def, values, r.switch.key, r.switch.on)
                : !!mode.allocation[r.key]?.off
              const hasChildren = Object.values(edges).some((c) => c.parent === r.key)
              return (
                <div
                  key={r.key}
                  data-node={r.key}
                  className={
                    'netEnd ' +
                    (r.side ? 'right' : 'left') +
                    (r.off ? ' idle' : '') +
                    (routes.has(r.key) ? ' picked' : '')
                  }
                  style={{
                    top: pct(r.cy - (tandem ? 14 : 15)),
                    height: pct(tandem ? 28 : 30),
                    '--wire': r.color,
                    ...(tandem && r.end != null ? { width: (r.side ? 900 - r.end : r.end) / 9 + '%' } : {}),
                  }}
                >
                  <button
                    className="netChoose"
                    aria-pressed={chain.includes(r.key) || (!!group && bank.keys.includes(r.key))}
                    onClick={() => focus(r.key)}
                    title={$t([r.title, r.sub, r.detail].filter(Boolean).join(' · '))}
                  >
                    <b>
                      {$t(r.title)}
                      {hasChildren && (
                        <i className="netFanout" aria-hidden="true">
                          {' '}
                          ›
                        </i>
                      )}
                    </b>
                    <span>{$t(r.sub)}</span>
                  </button>
                  {sw && (
                    <button
                      className="netFlip"
                      role="switch"
                      disabled={locked}
                      aria-label={$t(
                        r.switch?.label ||
                          (r.control ? msgText('atlas.enable') : msgText('atlas.concurrentReads2')) +
                            ' ' +
                            $t(r.title),
                      )}
                      aria-checked={r.switch ? !!r.lanes : r.control ? !r.off : reading}
                      onClick={() => {
                        focus(r.key)
                        if (r.switch) update(r.switch.key, r.lanes ? r.switch.off : r.switch.on)
                        else if (r.control) switchDevice(r.key)
                        else setLoads(loads ^ (1 << bit))
                      }}
                    >
                      <i className="switchDot" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        </div>
      </div>
      <div className="netFooter">
        <div className="netReadout" aria-live="polite">
          <strong>
            {$t(chainLabels(session, chain).join(' → '))}
            {$t(group ? ' → SlimSAS · ' + bank.summary : '')}
            {node?.inferred ? ' ' + msgText('atlas.estimated3') : $t('')}
          </strong>
          <p>
            {$t(info)}
            {$t(node?.logicalVia && def.ioProof?.diagram?.missing && ' ' + def.ioProof.diagram.missing)}
            {node?.mux &&
              !hasPhysicalGate(node.mux) &&
              ' ' + msgText('atlas.theManualDocumentsSharingTheSwitchLocation')}
          </p>
          {leaves.length > 0 && (
            <div className="subBranches">
              {leaves.map((r) => (
                <button
                  data-leaf={r.key}
                  key={r.key}
                  aria-pressed={r.key === active}
                  onClick={() => focus(r.key)}
                >
                  {$t(r.title)} · {$t(r.sub)}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="netActions">
          {muxPart && hasPhysicalGate(node?.mux) && (
            <button className="netMuxLook" onClick={() => props.locate(indexFor(def, muxPart))}>
              {msgText('atlas.showSwitch')}
            </button>
          )}
          <button onClick={locate}>
            {active === 'usb4'
              ? def.usbLabels
                ? msgText('atlas.configurePort')
                : msgText('atlas.configureBothPorts')
              : node || group
                ? msgText('atlas.locatePort')
                : msgText('atlas.viewChip')}
            <ArrowRight />
          </button>
          {!!hasTrace && active !== 'bt' && (
            <button onClick={() => props.follow(target, active)}>
              <Layers />
              {msgText('atlas.traceOnMotherboard')}
            </button>
          )}
        </div>
      </div>
    </section>
  )
}
import { channelLabel } from '@partscope/renderer/boards/board'
