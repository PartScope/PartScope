import type { BoardMap, Vector, XY } from '../engine/project-types.ts'
import type { StageStatus, StageProject, StageCommand } from '@partscope/renderer/studio/types'
type Trace = NonNullable<ReturnType<typeof buildTrace>>
type TracePad = Trace['pads'][number]
type Rect = [number, number, number, number]
type Act = (...args: StageCommand) => void
export type Network = ReturnType<typeof useTrace>
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Network, ArrowUpRight, X, Crosshair } from 'lucide-react'
import { useDesk, useLoad, Note, Section, SearchBox, Button, Tabs, IconBtn, Toggle, Spinner } from './common'
import { searchKey, get, nfmt } from './api'
import { traceAnchor, buildTrace } from '../lib/tracing'

const ink = { front: '#ffbd65', back: '#67edf4', projected: '#e2aaff' }
const names = { front: '正面', back: '背面', projected: '层位待核' }
const show = (s: string, f: string) => f === 'both' || s === f
function paint(
  cnv: HTMLCanvasElement | null,
  project: StageProject,
  width: number,
  height: number,
  t: Trace,
  face: string,
  labels: boolean,
  hot: TracePad | null,
) {
  if (!cnv || width < 1 || height < 1) return
  const s = Math.min(3, Math.max(1.75, devicePixelRatio))
  const c = cnv.getContext('2d')
  if (!c) return
  if (cnv.width !== Math.round(width * s) || cnv.height !== Math.round(height * s)) {
    cnv.width = Math.round(width * s)
    cnv.height = Math.round(height * s)
  }
  c.setTransform(s, 0, 0, s, 0, 0)
  c.clearRect(0, 0, width, height)
  c.lineJoin = 'round'
  c.lineCap = 'round'
  const point = (p: Vector) => project(p, t.base)
  for (const { side, points } of t.lines) {
    if (!show(side, face)) continue
    c.setLineDash(side === 'projected' ? [5, 5] : [])
    c.beginPath()
    let path = false
    for (const xyz of points) {
      const xy = point(xyz)
      if (!xy) {
        path = false
        continue
      }
      if (path) c.lineTo(...xy)
      else c.moveTo(...xy)
      path = true
    }
    c.strokeStyle = '#112533b2'
    c.lineWidth = 5
    c.stroke()
    c.strokeStyle = ink[side]
    c.lineWidth = 2.45
    c.stroke()
  }
  c.setLineDash([])
  const dot = (q: XY, r: number, bg: string, fg: string, w = 1.5) => {
    c.beginPath()
    c.arc(...q, r, 0, Math.PI * 2)
    c.fillStyle = bg
    c.fill()
    c.strokeStyle = fg
    c.lineWidth = w
    c.stroke()
  }
  for (const via of t.vias)
    for (const side of ['front', 'back'] as const) {
      const xy = point(via[side])
      if (!xy || !show(side, face)) continue
      dot(xy, 3.7, '#1a3343', ink[side])
    }
  const occupied: Rect[] = [
      [0, 0, width * 0.58, 74],
      [0, height - 51, width, 55],
      [width - 195, 0, 198, 65],
    ],
    toLabel: { xy: XY; hot: boolean; text: string; side: TracePad['side'] }[] = []
  const visible = t.pads.filter((v) => show(v.side, face)),
    r = visible.length > 120 ? 2.8 : 5.5
  for (const a of visible) {
    const xy = point(a.at)
    if (!xy || xy[0] < 0 || xy[1] < 0 || xy[0] > width || xy[1] > height) continue
    const active = hot && a.ref === hot.ref && a.num === hot.num
    if (active) dot(xy, r + 6, '#135d6333', '#fff', 2.3)
    dot(xy, r + 1.7, '#0f2233da', '#0f2233be', 1)
    dot(xy, r, '#0d2232f2', ink[a.side], r > 4 ? 2.1 : 1.45)
    if (a.fitted && r > 4) dot(xy, 1.55, ink[a.side], ink[a.side], 0.4)
    if (active || (labels && visible.length <= 32))
      toLabel.push({ xy, hot: !!active, text: a.ref + ' / ' + a.num, side: a.side })
  }
  c.font = '600 11px Inter, "Microsoft YaHei UI", sans-serif'
  c.textAlign = 'center'
  c.textBaseline = 'middle'
  const avoid = ([x, y, w, h]: Rect) =>
    occupied.some(
      ([l, t, a, b]: [number, number, number, number]) =>
        x < l + a + 4 && x + w + 4 > l && y < t + b + 3 && y + h + 3 > t,
    )
  for (const p of toLabel) occupied.push([p.xy[0] - 8, p.xy[1] - 8, 16, 16])
  for (const {
    xy: [x, y],
    hot,
    text,
    side,
  } of toLabel.sort((p, q) => Number(q.hot) - Number(p.hot))) {
    const w = c.measureText(text).width + 16,
      h = 21
    const options: [number, number][] = [
      [0, -30],
      [0, 30],
      [w / 2 + 18, 0],
      [-w / 2 - 18, 0],
      [-w / 2, -38],
      [w / 2, 38],
      [w / 2, -38],
      [-w / 2, 38],
      [0, 58],
      [0, -58],
    ]
    for (const [dx, dy] of options) {
      const a = x + dx - w / 2,
        b = y + dy - h / 2,
        rect: Rect = [a, b, w, h]
      if (a < 4 || a + w > width - 4 || b < 4 || b + h > height - 4 || avoid(rect)) continue
      c.beginPath()
      c.moveTo(x + dx * 0.19, y + dy * 0.19)
      c.lineTo(x + dx, y + dy)
      c.strokeStyle = ink[side]
      c.lineWidth = 1
      c.stroke()
      c.fillStyle = hot ? '#163541' : '#0d2033ef'
      c.beginPath()
      c.roundRect(...rect, 4)
      c.fill()
      c.strokeStyle = hot ? 'white' : ink[side] + 'b0'
      c.stroke()
      c.fillStyle = hot ? '#fff' : ink[side]
      c.fillText(text, x + dx, y + dy + 0.5)
      occupied.push(rect)
      break
    }
  }
}
export function useTrace(view: Partial<StageStatus>, act: Act, review: boolean) {
  const { doc, snap, target } = useDesk()
  const source = review ? null : traceAnchor(doc, snap.audit)
  const {
    value: data,
    pending,
    error,
  } = useLoad(
    (signal) =>
      source ? get<BoardMap>('projects/' + doc.id + '/source/' + source.s.id + '/board', signal) : null,
    [doc.id, source?.s?.data, !!source],
  )
  const [name, choose] = useState(target?.startsWith('net:') ? target.slice(4) : '')
  const [hot, highlight] = useState<TracePad | null>(null),
    [face, setFace] = useState('both'),
    [labels, toggle] = useState(true)
  const [show, open] = useState(!!name)
  useEffect(() => {
    if (target?.startsWith('net:')) {
      choose(target.slice(4))
      open(true)
    }
  }, [target])
  const trace = useMemo(
    () => (source && data ? buildTrace(data, source, name, doc) : null),
    [doc, data, source?.s?.id, name],
  )
  const ref = doc.bom.parts.find((x) => x.id === view.target)?.ref
  const pinNets = useMemo(
    () =>
      new Set(
        data?.parts
          .find((p) => p.ref === ref)
          ?.pins.filter((a) => a.net)
          .map((a) => a.net),
      ),
    [ref, data],
  )
  function select(name: string, frame = true) {
    choose(name)
    highlight(null)
    setFace('both')
    if (name && frame) act('view', 'inside')
  }
  function close() {
    select('')
    open(false)
  }
  return source
    ? {
        trace,
        name,
        select,
        ref,
        pinNets,
        data,
        show,
        open,
        close,
        pending,
        error,
        hot,
        highlight,
        face,
        setFace,
        labels,
        toggle,
      }
    : null
}
export function TraceInspector({ net, act }: { net: Network; act: Act }) {
  const { go } = useDesk()
  const [q, setQ] = useState(''),
    [limit, more] = useState(18)
  const [scope, change] = useState('part')
  if (!net) return null
  const {
    show,
    open,
    close,
    trace: t,
    name,
    select,
    data,
    pending,
    error,
    hot,
    highlight,
    face,
    setFace,
    labels,
    toggle,
    ref,
    pinNets,
  } = net
  if (!show)
    return (
      <Section>
        <Button icon={Network} onClick={() => open(true)}>
          {ref ? msgText('workshop.viewPinsAndNetsFor', ref) : msgText('workshop.verifyNetworkOnModel')}
        </Button>
      </Section>
    )
  const choices =
    data?.nets.filter(
      (x) =>
        searchKey(x.name).includes(searchKey(q)) && (!pinNets.size || scope === 'all' || pinNets.has(x.name)),
    ) || []
  return (
    <Section
      className="traceInspector"
      title={$t(t?.name || msgText('workshop.padAndNetwork'))}
      action={<IconBtn icon={X} label={msgText('workshop.disableNetworkVerification')} onClick={close} />}
    >
      {pending ? (
        <Spinner />
      ) : error ? (
        <Note type="warn">{$t(error)}</Note>
      ) : t ? (
        <>
          <div className="traceKey">
            <span>{msgText('atlas.front')}</span>
            <span>{msgText('builder.back')}</span>
            <span>{msgText('workshop.projectionLayer')}</span>
          </div>
          <p className="dim">
            {$t(nfmt(t.pads.length))} {msgText('workshop.onePad')} {$t(nfmt(t.refs))}{' '}
            {msgText('workshop.unitNumber2')} {$t(nfmt(t.lines.length))}{' '}
            {msgText('workshop.segmentCopperLine')} {$t(nfmt(t.vias.length))} {msgText('workshop.aVia')}
          </p>
          <Tabs
            label={msgText('workshop.projectionPlane')}
            value={face}
            onChange={(f: string) => {
              setFace(f)
              if (f !== 'both') act('view', f)
            }}
            options={{
              both: msgText('workshop.stacked'),
              front: msgText('atlas.front'),
              back: msgText('builder.back'),
            }}
          />
          <Toggle checked={labels} onChange={toggle}>
            {msgText('workshop.showPinNumber')}
          </Toggle>
          {t.lines.length ? (
            <p className="dim">
              {msgText('workshop.placeByFileXyPositionOnBoard')} {$t(t.layers.join('、'))}
              {msgText('workshop.innerDepthNotCalculatedOrMissingLine')}
            </p>
          ) : (
            <Note>{msgText('workshop.onlySharedNetworkEndpointsNoReproducibleCopper')}</Note>
          )}
          <div className="actions wrap">
            <button className="link" onClick={() => go('board', name)}>
              {msgText('workshop.openPointMap')} <ArrowUpRight size={14} />
            </button>
            <button className="link" onClick={() => select('')}>
              {msgText('workshop.switchNetwork')}
            </button>
          </div>
          <div className="pinList pinFocus">
            {t.pads.slice(0, limit).map((v, i) => (
              <button
                key={i}
                className={hot === v ? 'on' : ''}
                onClick={() => {
                  highlight(hot === v ? null : v)
                  if (!showFace(v.side, face)) setFace('both')
                }}
              >
                <b>{$t(v.ref)}</b>
                <span>{$t(v.num)}</span>
                <small>{$t(names[v.side])}</small>
                <Crosshair size={13} />
              </button>
            ))}
          </div>
          {t.pads.length > limit && (
            <button className="link" onClick={() => more((m) => m + 80)}>
              {msgText('workshop.show80EndpointsAgain')}
            </button>
          )}
        </>
      ) : (
        <>
          {name && <Note type="warn">{msgText('workshop.noNetworkFoundAtThisLocation')}</Note>}
          {ref && pinNets.size > 0 && (
            <Tabs
              value={scope}
              onChange={change}
              options={{ part: ref + ' · ' + pinNets.size, all: msgText('workshop.allNetworks') }}
            />
          )}
          <SearchBox
            placeholder={msgText('workshop.searchByUsername')}
            value={q}
            onChange={(v) => {
              setQ(v)
              more(18)
            }}
          />
          <div className="netList pinFocus">
            {choices.slice(0, limit).map((x) => (
              <button type="button" key={x.name} onClick={() => select(x.name)}>
                <span>{$t(x.name)}</span>
                <small>
                  {$t(nfmt(x.pins))} {msgText('workshop.foot')}
                </small>
                <ChevronRight size={14} />
              </button>
            ))}
          </div>
          {choices.length > limit && (
            <button className="link" onClick={() => more((n) => n + 60)}>
              {msgText('workshop.moreNetwork')}
            </button>
          )}
          {!choices.length && <p className="dim">{msgText('workshop.noNamedNetworkFound')}</p>}
          <p className="dim">{msgText('workshop.afterSelectingTheNetworkSwitchToThe')}</p>
        </>
      )}
    </Section>
  )
}
function showFace(side: string, face: string) {
  return show(side, face)
}
export function TraceLayer({
  net,
  stage,
  ready,
}: {
  net: Network
  stage: React.RefObject<ReturnType<typeof import('../lib/stage').mountStage> | null>
  ready: boolean
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const api = stage.current
    const trace = net?.trace
    if (!api || !ready || !net || !trace) return
    const draw = (project: StageProject, w: number, h: number) =>
      paint(canvas.current, project, w, h, trace, net.face, net.labels, net.hot)
    api.overlay(draw)
    return () => api.overlay(null)
  }, [net?.trace, net?.face, net?.labels, net?.hot, ready])
  return !net?.trace ? null : (
    <>
      <canvas
        className="traceOverlay"
        ref={canvas}
        aria-label={msgText('workshop.boardProjectionOfNet', net.name)}
      />
      <button type="button" className="exitTrace" onClick={net.close}>
        <Network size={15} />
        <b>{$t(net.name)}</b>
        <span>
          {net.trace.lines.length
            ? msgText('workshop.boardSurfaceProjection')
            : msgText('workshop.onlySameNetworkEndpoints')}
        </span>
        <X size={14} />
      </button>
    </>
  )
}
