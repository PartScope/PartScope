import type { Pair } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Columns2, ChevronLeft, ChevronRight, X, ZoomIn, ZoomOut, ArrowUpRight } from 'lucide-react'
import './print-review.css'

export type ProofSheet = {
  name: string
  index: number
  areas: string[]
  mirrorX?: boolean
  orientation: number
  from: Pair
  to: Pair
  width: number
  height: number
  stock?: string
  material?: string
  facesByUrl?: Record<string, string>
  lines: number
  bare: boolean
  reason: string
  original?: string
  refs: { url: string; use: string }[]
}
export type PrintAssembly = { id?: string; print?: { url?: string; model?: string; sheets?: ProofSheet[] } }
const size = ([w, h]: Pair, flipped: boolean) => (flipped ? [h, w] : [w, h]).join(' × ')

function Loupe({ id, hash, s }: { id: string; hash: string; s: ProofSheet }) {
  const [cut, split] = useState(Math.max(...s.from) < 80 ? 17 : 37),
    [zoom, magnify] = useState(false),
    [failed, broken] = useState(false)
  const pane = useRef<HTMLDivElement>(null),
    raw = useRef<HTMLImageElement>(null),
    display = useRef<HTMLCanvasElement>(null),
    proof = useRef<ReturnType<typeof import('./proof-material.ts').materialProof> | null>(null)
  const resin = s.material === 'mould' && s.width && s.height && s.stock
  const [shaded, shade] = useState(true),
    [angle, rotate] = useState(349),
    [ok, ready] = useState(false),
    [fallback, fallbackToPrint] = useState(false)
  useEffect(() => {
    if (!resin) return
    let stopped = false
    const element = raw.current,
      canvas = display.current,
      stock = s.stock
    if (!element || !canvas || !stock) return
    Promise.all([import('./proof-material.ts'), element.decode()])
      .then(([m]) => {
        if (stopped) return
        const rig = m.materialProof(canvas, element, { stock, width: s.width, height: s.height })
        if (!rig) {
          fallbackToPrint(true)
          return
        }
        proof.current = rig
        ready(true)
      })
      .catch(() => {
        if (!stopped) fallbackToPrint(true)
      })
    return () => {
      stopped = true
      proof.current?.release()
      proof.current = null
    }
  }, [s, resin])
  useEffect(() => {
    if (ok) proof.current?.update(angle + s.orientation)
  }, [angle, ok, s.orientation])
  const flip = s.orientation % 180 === 90
  const [w, h] = s.to,
    ratio = flip ? h / w : w / h
  const url = '/api/factory/' + id + '/sheet?hash=' + hash + '&index=' + s.index + '&face='
  const reset = () => {
    pane.current?.style.removeProperty('--ox')
    pane.current?.style.removeProperty('--oy')
  }
  const follow = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!zoom || !pane.current) return
    const { x, y, width, height } = pane.current.getBoundingClientRect()
    const coord = (v: number) => Math.max(0, Math.min(100, v * 100)) + '%'
    pane.current.style.setProperty('--ox', coord((e.clientX - x) / width))
    pane.current.style.setProperty('--oy', coord((e.clientY - y) / height))
  }
  const presentation = {
    width: flip ? 100 / ratio + '%' : '100%',
    height: flip ? ratio * 100 + '%' : '100%',
    transform:
      'translate(-50%,-50%) rotate(' +
      s.orientation +
      'deg) scale(' +
      (zoom ? 2 : 1) +
      ') scaleX(' +
      (s.mirrorX ? -1 : 1) +
      ')',
  }
  const label = (side: boolean) => (
    <button
      type="button"
      aria-pressed={cut === (side ? 0 : 100)}
      onClick={() => split(cut === (side ? 0 : 100) ? 50 : side ? 0 : 100)}
    >
      {side
        ? resin && shaded && ok
          ? msgText('atlas.materialPreview')
          : msgText('atlas.redrawn')
        : msgText('atlas.original')}{' '}
      <b>{$t(size(side ? s.to : s.from, flip))}</b>
    </button>
  )
  return (
    <>
      <div className="proof-compare">
        {$t(label(false))}
        <button
          type="button"
          aria-label={zoom ? msgText('atlas.actualSize') : msgText('atlas.zoomTo2')}
          aria-pressed={zoom}
          onClick={() => {
            reset()
            magnify(!zoom)
          }}
        >
          {zoom ? <ZoomOut /> : <ZoomIn />} 2×
        </button>
        {$t(label(true))}
      </div>
      <div
        className="proof-canvas"
        data-zoom={zoom}
        onPointerMove={follow}
        ref={pane}
        style={{ '--cut': cut + '%', '--ratio': ratio }}
      >
        {failed ? (
          <p role="alert">{msgText('atlas.thisWorkOrderHasChangedRefreshTo')}</p>
        ) : (
          <>
            {['after', 'before'].map((face) => (
              <div key={face} className={'proof-photo ' + face}>
                <img
                  ref={face === 'after' ? raw : null}
                  data-swap={flip ? '' : undefined}
                  src={s.facesByUrl?.[face] || url + face}
                  alt={$t((face === 'after' ? msgText('atlas.redrawn') : msgText('atlas.original')) + s.name)}
                  draggable={false}
                  onError={() => broken(true)}
                  style={presentation}
                />
                {face === 'after' && resin && (
                  <canvas
                    ref={display}
                    style={presentation}
                    role="img"
                    aria-label={msgText('atlas.epoxyPackageLightingPreview')}
                    data-swap={flip ? '' : undefined}
                    data-ready={ok}
                    hidden={!shaded || !ok}
                  />
                )}
              </div>
            ))}
            <i className="proof-cut">
              <Columns2 />
            </i>
            <input
              aria-label={msgText('atlas.sourceTextureOpacity')}
              type="range"
              min="0"
              max="100"
              value={cut}
              onChange={(e) => split(+e.target.value)}
            />
          </>
        )}
      </div>
      {resin &&
        (fallback ? (
          <p>{msgText('atlas.materialLightingIsUnavailableOnThisDevice')}</p>
        ) : (
          <div className="proof-light">
            <div role="group" aria-label={msgText('atlas.compareUsing')}>
              <button type="button" aria-pressed={shaded} disabled={!ok} onClick={() => shade(true)}>
                {msgText('atlas.moldedEpoxy')}
              </button>
              <button type="button" aria-pressed={!shaded} onClick={() => shade(false)}>
                {msgText('atlas.flatMarkings')}
              </button>
            </div>
            <label>
              <span>{msgText('atlas.lightDirection')}</span>
              <input
                type="range"
                min="0"
                max="360"
                step="1"
                aria-label={msgText('atlas.packageLightingDirection')}
                value={angle}
                disabled={!shaded || !ok}
                onChange={(e) => rotate(+e.target.value)}
              />
              <output>{$t(angle)}°</output>
            </label>
          </div>
        ))}
    </>
  )
}
function Sheet({
  assembly,
  sheets,
  close,
}: {
  assembly: PrintAssembly
  sheets: ProofSheet[]
  close: () => void
}) {
  const [i, set] = useState(0)
  const s = sheets[i],
    d = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const ref = d.current
    if (!ref) return
    ref.showModal()
    return () => ref.close()
  }, [])
  const previous = () => set((i + sheets.length - 1) % sheets.length)
  const next = () => set((i + 1) % sheets.length)
  if (!s || !assembly.print?.model) return null
  return createPortal(
    <dialog
      ref={d}
      className="proof-sheet"
      aria-label={msgText('atlas.compareMarkings')}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape') {
          e.preventDefault()
          close()
        }
      }}
      onClick={(e) => {
        if (e.target === d.current) close()
      }}
    >
      <section>
        <header>
          <div>
            <small>{msgText('atlas.compareMarkings')}</small>
            <h2>{$t(s.name)}</h2>
          </div>
          {sheets.length > 1 && (
            <nav>
              <button type="button" onClick={previous} aria-label={msgText('atlas.previousMarking')}>
                <ChevronLeft />
              </button>
              <span>
                {i + 1} / {sheets.length}
              </span>
              <button type="button" onClick={next} aria-label={msgText('atlas.nextMarking')}>
                <ChevronRight />
              </button>
            </nav>
          )}
          <button type="button" onClick={close} aria-label={msgText('atlas.closeMarkingComparison')}>
            <X />
          </button>
        </header>
        <Loupe key={s.index} s={s} id={assembly.id ?? ''} hash={assembly.print.model} />
        <footer>
          <strong>
            {s.lines
              ? msgText('phrases.reflowToLines', s.lines)
              : s.bare
                ? msgText('atlas.noMarkingsIdentified')
                : msgText('atlas.redrawnGraphic')}
            {$t(
              s.material &&
                msgText(
                  'atlas.coverMaterialNote',
                  s.material === 'lid' ? msgText('atlas.metalLid') : msgText('atlas.moldedEpoxy'),
                ),
            )}
          </strong>
          <p>{$t(s.reason)}</p>
          {s.refs.length > 0 && <p>{$t(s.refs[0]?.use)}</p>}
          {(s.original || s.refs.length > 0) && (
            <div className="proof-links">
              {s.original && (
                <a href={s.original} target="_blank" rel="noreferrer">
                  {msgText('atlas.workOrderSources')} <ArrowUpRight />
                </a>
              )}
              {s.refs.map(({ url, use }, j) => (
                <a href={url} key={url + j} target="_blank" rel="noreferrer" title={$t(use)}>
                  {$t(new URL(url).hostname.replace(/^www\./, ''))} <ArrowUpRight />
                </a>
              ))}
            </div>
          )}
        </footer>
      </section>
    </dialog>,
    document.body,
  )
}
export function PrintReview({ assembly, area }: { assembly: PrintAssembly; area: string }) {
  const [open, toggle] = useState(false)
  const sheets = assembly.print?.sheets?.filter((s) => s.areas.includes(area)) || []
  if (!sheets.length) return null
  return (
    <>
      <button className="microInline proof-open" type="button" onClick={() => toggle(true)}>
        <Columns2 />
        {msgText('atlas.compareMarkings')}
      </button>
      {open && <Sheet assembly={assembly} sheets={sheets} close={() => toggle(false)} />}
    </>
  )
}
