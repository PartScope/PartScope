import type { IndexedProduct } from '../../platform/products.ts'
import type { OpticsRecord, MicroSource, DieStudy } from './assembly-catalog.ts'
import type { Pair } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useRef, useState } from 'react'
import {
  ArrowLeft,
  ChevronRight,
  ChevronLeft,
  ExternalLink,
  Focus,
  Maximize,
  Minus,
  Plus,
  Scan,
  Layers,
  Eye,
  EyeOff,
} from 'lucide-react'
import { chipName } from '@partscope/renderer/microscopy'
import { readAssembly } from './assembly-catalog.ts'
import './die.css'

const grades: Record<string, string> = {
  observed: '照片可见',
  documented: '资料确认',
  approximate: '功能推断',
}
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x))
const initial = { z: 1, cx: 0.5, cy: 0.5 }
function keep(v: typeof initial) {
  const k = 0.5 / v.z
  return { ...v, cx: clamp(v.cx, k, 1 - k), cy: clamp(v.cy, k, 1 - k) }
}
export default function DieLens({
  p,
  dieId,
  close,
  onDie,
}: {
  p: IndexedProduct
  dieId: string
  close: () => void
  onDie?: (id: string) => void
}) {
  const [record, load] = useState<OpticsRecord | null>(null),
    [problem, fail] = useState(''),
    [attempt, retry] = useState(0)
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const ctl = new AbortController(),
      el = dialog.current
    if (!el) return
    el.showModal()
    fail('')
    load(null)
    readAssembly(p, ctl.signal)
      .then((d) => {
        if (!ctl.signal.aborted) load(d)
      })
      .catch((e: unknown) => {
        if (!ctl.signal.aborted) fail(e instanceof Error ? e.message : String(e))
      })
    return () => {
      ctl.abort()
      el.close()
    }
  }, [p, attempt])
  const die = record?.microscopy.find((d) => d.id === dieId)
  return (
    <dialog
      className="dieScope"
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      aria-label={msgText('atlas.exploreChipLayout')}
    >
      <header>
        <button className="returnLens" onClick={close}>
          <ArrowLeft size={17} />
          <span>{msgText('atlas.backToModel')}</span>
        </button>
        <span>{$t(p.name)}</span>
        <ChevronRight size={14} />
        {onDie && record && record.microscopy.length > 1 ? (
          <select
            className="lensChoose"
            value={dieId}
            aria-label={msgText('atlas.selectChip')}
            onChange={(e) => onDie(e.target.value)}
          >
            {record.microscopy.map((d, i) => (
              <option key={d.id} value={d.id}>
                {$t(String(i + 1).padStart(2, '0'))}　{$t(chipName(p, d))}
              </option>
            ))}
          </select>
        ) : (
          <strong>{$t(die?.name || msgText('atlas.micrograph'))}</strong>
        )}
        <small>{msgText('atlas.partscopeChipLayout')}</small>
      </header>
      {problem || (record && !die?.layers?.length) ? (
        <p role="alert">
          {$t(problem || msgText('atlas.thisVersionHasNoMicrographOfThis'))}{' '}
          <button onClick={() => retry(attempt + 1)}>{msgText('atlas.reload')}</button>
        </p>
      ) : !record ? (
        <p role="status">{msgText('atlas.loadingTheOriginalImageAndRegionOutlines')}</p>
      ) : (
        die && <Optics key={dieId} {...{ die, record }} />
      )}
    </dialog>
  )
}
function DetailWindow({
  source,
  box,
  zoom,
}: {
  source: MicroSource
  box: [number, number, number, number]
  zoom: number
}) {
  const [x, y, w, h] = box
  const [tile, ready] = useState<{
    href: string
    x: number
    y: number
    width: number
    height: number
    source: string
  } | null>(null)
  useEffect(() => {
    const detail = source.detail
    if (!detail || zoom < 1.35) {
      ready(null)
      return
    }
    const ctl = new AbortController()
    const left = Math.max(0, Math.floor(x - w * 0.09)),
      top = Math.max(0, Math.floor(y - h * 0.09))
    const width = Math.min(source.width, Math.ceil(x + w * 1.09)) - left,
      height = Math.min(source.height, Math.ceil(y + h * 1.09)) - top
    let uri: string
    const timer = setTimeout(async () => {
      try {
        const r = await fetch(
          detail +
            (detail.includes('?') ? '&x=' : '?x=') +
            left +
            '&y=' +
            top +
            '&w=' +
            width +
            '&h=' +
            height,
          { signal: ctl.signal, cache: 'no-store' },
        )
        if (!r.ok) return
        const result = await r.blob()
        if (ctl.signal.aborted) return
        uri = URL.createObjectURL(result)
        ready({ href: uri, x: left, y: top, width, height, source: source.id })
      } catch {} // Keep the calibrated overview if the connection is interrupted.
    }, 190)
    return () => {
      clearTimeout(timer)
      ctl.abort()
      if (uri) URL.revokeObjectURL(uri)
    }
  }, [source.detail, source.id, x, y, w, h, zoom])
  if (!tile || tile.source !== source.id || zoom < 1.35) return null
  return (
    <image
      href={tile.href}
      x={tile.x}
      y={tile.y}
      width={tile.width}
      height={tile.height}
      preserveAspectRatio="none"
      pointerEvents="none"
    />
  )
}
function Optics({ die, record }: { die: DieStudy; record: OpticsRecord }) {
  const available = die.layers.findIndex((l) => record.sources.some((s) => s.id === l.source && s.image))
  const [layer, setLayer] = useState(() => Math.max(0, available)),
    [index, select] = useState(0),
    [hover, point] = useState(-1),
    [attempt, retry] = useState(0)
  const [frame, move] = useState(initial),
    [shown, outline] = useState(true),
    [loaded, ready] = useState(''),
    [broken, error] = useState('')
  const svg = useRef<SVGSVGElement>(null),
    drag = useRef<{
      x: number
      y: number
      at: number
      cx: number
      cy: number
      scale: number
      moved?: boolean
    } | null>(null),
    reader = useRef<HTMLElement>(null),
    menu = useRef<HTMLElement>(null)
  useEffect(() => {
    const m = menu.current,
      item = m?.children[index]
    if (!m || !item || m.clientHeight >= m.scrollHeight) return
    const a = m.getBoundingClientRect(),
      b = item.getBoundingClientRect()
    if (b.bottom > a.bottom || b.top < a.top)
      m.scrollBy({ top: (b.bottom + b.top - a.bottom - a.top) / 2, behavior: 'instant' })
  }, [layer, index])
  const view = die.layers[layer] ?? die.layers[0]
  if (!view) throw Error('Missing microscopy layer')
  const regions = view.regions,
    selected = regions[index] ?? regions[0]
  if (!selected) throw Error('Missing microscopy region')
  const source: MicroSource = record.sources.find((s) => s.id === view.source) || {
    id: view.source,
    width: 0,
    height: 0,
  }
  const graphic = view.kind === 'architecture',
    imageName = graphic ? '架构图' : '显微图'
  const proof = record.sources.find((s) => s.id === selected.source)
  const [x, y, w, h] = view.crop,
    { z, cx, cy } = frame
  const box: [number, number, number, number] = [x + w * (cx - 0.5 / z), y + h * (cy - 0.5 / z), w / z, h / z]
  function choose(i: number, focus = false) {
    select(i)
    point(-1)
    outline(true)
    if (z > 1 || focus) zoomTo(i)
    if (reader.current) reader.current.scrollTop = 0
  }
  function zoomTo(i: number) {
    const points = regions[i]?.points
    if (!points?.length) return
    const axis = (k: 0 | 1) => points.map((pt) => pt[k])
    const l = Math.min(...axis(0)),
      r = Math.max(...axis(0)),
      t = Math.min(...axis(1)),
      b = Math.max(...axis(1))
    move(keep({ z: clamp(0.84 / Math.max(r - l, b - t), 1, 8), cx: (l + r) / 2, cy: (t + b) / 2 }))
  }
  const switchLayer = (i: number) => {
    if (i === layer) return
    const next = die.layers[i]
    if (!next) return
    const n = next.regions.findIndex(
      (t) => t.id === selected.correspondence || t.correspondence === selected.id,
    )
    setLayer(i)
    select(Math.max(0, n))
    point(-1)
    move(initial)
    ready('')
    error('')
    retry(0)
  }
  function xy(e: { clientX: number; clientY: number }): [number, number] {
    const transform = svg.current?.getScreenCTM()
    if (!transform) return [cx, cy]
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(transform.inverse())
    return [(p.x - x) / w, (p.y - y) / h]
  }
  function zoom(r: number, focus?: Pair) {
    move((v) => {
      const nz = clamp(v.z * r, 1, source.detail ? 16 : 8)
      const [fx, fy] = focus || [v.cx, v.cy]
      return keep({ z: nz, cx: fx - ((fx - v.cx) * v.z) / nz, cy: fy - ((fy - v.cy) * v.z) / nz })
    })
  }
  useEffect(() => {
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return
      e.preventDefault()
      zoom(Math.exp(-clamp(e.deltaY, -140, 140) * 0.0024), xy(e))
    }
    const el = svg.current
    if (!el) return
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [view])
  function keys(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
      choose((index + (e.key === 'ArrowLeft' ? -1 : 1) + regions.length) % regions.length)
    else if (e.key === '+' || e.key === '=') zoom(1.4)
    else if (e.key === '-') zoom(1 / 1.4)
    else if (e.key === 'Home') move(initial)
    else return
    e.preventDefault()
  }
  function begin(e: React.PointerEvent<SVGSVGElement>) {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      at: Number(e.target instanceof SVGElement ? e.target.dataset.point : undefined),
      cx,
      cy,
      scale: e.currentTarget.getScreenCTM()?.a || 1,
    }
  }
  function pan(e: React.PointerEvent<SVGSVGElement>) {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    if (Math.hypot(dx, dy) > 4) d.moved = true
    if (d.moved) move(keep({ z, cx: d.cx - dx / w / d.scale, cy: d.cy - dy / h / d.scale }))
  }
  function end() {
    const d = drag.current
    if (d && !d.moved && Number.isInteger(d.at)) choose(d.at)
    drag.current = null
  }
  return (
    <div className="optics" onKeyDown={keys}>
      <div className="microCanvas">
        <div className="microLayers" role="group" aria-label={msgText('atlas.imageLayers')}>
          <Layers size={16} />
          {die.layers.map((v, i) => (
            <button key={v.id} aria-pressed={i === layer} onClick={() => switchLayer(i)}>
              {$t(v.name)}
            </button>
          ))}
        </div>
        <div className="opticalPlate">
          <svg
            ref={svg}
            tabIndex={0}
            viewBox={box.join(' ')}
            width="100%"
            height="100%"
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={begin}
            onPointerMove={pan}
            onPointerUp={end}
            onPointerCancel={() => {
              drag.current = null
            }}
            onLostPointerCapture={() => {
              drag.current = null
            }}
            onDoubleClick={() => (z > 1 ? move(initial) : zoomTo(index))}
            role="img"
            aria-label={msgText('phrases.useTheLeftAndRightArrowsTo', die.name, view.name)}
          >
            <defs>
              <clipPath id="dieCrop">
                <rect x={x} y={y} width={w} height={h} />
              </clipPath>
            </defs>
            <g clipPath="url(#dieCrop)">
              {source.image && (
                <image
                  href={source.image}
                  key={source.image + '-' + layer + '-' + attempt}
                  x="0"
                  y="0"
                  width={source.width}
                  height={source.height}
                  preserveAspectRatio="none"
                  onLoad={() => ready(source.image ?? '')}
                  onError={() => error(source.image ?? '')}
                />
              )}
              {source.detail && <DetailWindow source={source} box={box} zoom={z} />}
              {shown &&
                regions.map((v, i) => (
                  <polygon
                    key={v.id}
                    data-point={i}
                    className={(index === i ? 'selected ' : hover === i ? 'hovered ' : '') + v.grade}
                    vectorEffect="non-scaling-stroke"
                    onPointerEnter={() => point(i)}
                    onPointerLeave={() => point(-1)}
                    points={v.points.map((t) => [x + t[0] * w, y + t[1] * h].join(',')).join(' ')}
                  >
                    <title>{$t(v.label)}</title>
                  </polygon>
                ))}
            </g>
          </svg>
          {!source.image || broken === source.image ? (
            <div className="lensIssue" role="alert">
              <strong>
                {!source.image
                  ? msgText('atlas.thisVersionIncludesRegionOutlinesOnly')
                  : msgText('phrases.couldNotRead', imageName)}
              </strong>
              <span>
                {!source.image && source.localRef
                  ? msgText('atlas.theOriginalIsStoredInALocal')
                  : !source.image
                    ? source.url
                      ? msgText('atlas.viewTheImageAtItsOriginalSource')
                      : msgText('atlas.thisVersionOmitsTheSourceImageCheck')
                    : msgText('atlas.connectToTheWorkshopContainingTheOriginal')}
              </span>
              <div>
                {source.image && (
                  <button
                    onClick={() => {
                      error('')
                      ready('')
                      retry((n) => n + 1)
                    }}
                  >
                    {msgText('shell.retry')}
                  </button>
                )}
                {available >= 0 && available !== layer && (
                  <button onClick={() => switchLayer(available)}>
                    {msgText('atlas.view')}
                    {$t(die.layers[available]?.name)}
                  </button>
                )}
                {source.url && (
                  <a target="_blank" rel="noreferrer" href={source.url}>
                    {msgText('atlas.openOriginalSource')} <ExternalLink size={13} />
                  </a>
                )}
              </div>
            </div>
          ) : (
            loaded !== source.image && (
              <span role="status">
                {msgText('atlas.opening')}
                {$t(imageName)}…
              </span>
            )
          )}
        </div>
        <div className="scopeTools">
          <button className="scopeSwitch" aria-pressed={shown} onClick={() => outline(!shown)}>
            {shown ? <Eye size={16} /> : <EyeOff size={16} />}
            {msgText('atlas.region')}
          </button>
          <button
            aria-label={msgText('phrases.zoomOutOn', imageName)}
            disabled={z <= 1}
            onClick={() => zoom(0.72)}
          >
            <Minus size={16} />
          </button>
          <output>{Math.round(z * 100)}%</output>
          <button
            aria-label={msgText('phrases.zoomInOn', imageName)}
            disabled={z >= (source.detail ? 16 : 8)}
            onClick={() => zoom(1.4)}
          >
            <Plus size={16} />
          </button>
          <button
            title={graphic ? msgText('atlas.fullArchitecture') : msgText('atlas.fitPhoto')}
            aria-label={graphic ? msgText('atlas.fullArchitecture') : msgText('atlas.fitPhoto')}
            onClick={() => move(initial)}
          >
            <Maximize size={16} />
          </button>
        </div>
        <footer>
          <Scan size={16} />
          <span>
            <b>
              {source.owner === 'measurement'
                ? msgText('atlas.engineeringProjection')
                : view.kind === 'package'
                  ? msgText('atlas.packageCloseUp')
                  : view.kind === 'architecture'
                    ? msgText('atlas.architectureOverview')
                    : die.relationship === 'comparison'
                      ? msgText('atlas.sameGenerationReferencePhoto')
                      : msgText('atlas.diePhoto')}
            </b>
            　{$t(view.caption)}
          </span>
          {source.url ? (
            <a href={source.url} rel="noreferrer" target="_blank">
              {msgText('atlas.originalSource')} <ExternalLink size={13} />
            </a>
          ) : (
            <small>{$t(source.origin || source.title)}</small>
          )}
        </footer>
      </div>
      <aside className="diePanel">
        <div className="dieName">
          <span>{$t(die.subtitle)}</span>
          <h1>{$t(die.name)}</h1>
          <p>{$t(die.description)}</p>
        </div>
        <nav ref={menu} aria-label={msgText('atlas.functionalRegions')}>
          {regions.map((q, i) => (
            <button
              key={q.id}
              onPointerEnter={() => point(i)}
              onPointerLeave={() => point(-1)}
              aria-pressed={index === i}
              onClick={() => choose(i)}
            >
              <small>{$t(String(i + 1).padStart(2, '0'))}</small>
              {$t(q.label)}
              <ChevronRight size={15} />
            </button>
          ))}
        </nav>
        <article ref={reader} aria-live="polite">
          <div className="microGrade">
            <em data-grade={selected.grade}>
              {proof?.owner === 'measurement' && selected.grade === 'observed'
                ? msgText('atlas.visibleInDesign')
                : $t(grades[selected.grade])}
            </em>
            <button
              aria-label={msgText('atlas.previousRegion')}
              onClick={() => choose((index + regions.length - 1) % regions.length)}
            >
              <ChevronLeft size={17} />
            </button>
            <button
              aria-label={msgText('atlas.nextRegion')}
              onClick={() => choose((index + 1) % regions.length)}
            >
              <ChevronRight size={17} />
            </button>
          </div>
          <h2>{$t(selected.label)}</h2>
          <p>{$t(selected.description)}</p>
          <button className="fitRegion" onClick={() => choose(index, true)}>
            <Focus size={16} />
            {msgText('atlas.focusOnRegion')}
          </button>
          <details>
            <summary>{msgText('atlas.evidenceAndOrientation')}</summary>
            <p>{$t(selected.detail)}</p>
            <p>{$t(die.orientation)}</p>
            {proof?.url && (
              <a href={proof.url} target="_blank" rel="noreferrer">
                {msgText('atlas.viewReferences')} <ExternalLink size={13} />
              </a>
            )}
          </details>
        </article>
      </aside>
    </div>
  )
}
