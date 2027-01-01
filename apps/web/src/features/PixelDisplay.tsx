import type { PixelProgram, PixelDisplay } from '@partscope/renderer/studio/types'
import type { Pair } from '@partscope/fit/types'
import { $t, msgText } from '@partscope/i18n'
import React, { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { Eraser, Grid3X3, PanelRight, Pause, Play, Power, RotateCcw, Undo2, X } from 'lucide-react'
import {
  displaySpec,
  screenProgram,
  frameDelay,
  pixelTime,
  paintPixels,
  palette,
} from '@partscope/renderer/studio/pixel-program'
import './pixel-display.css'

const transient = new Map<string, null | string>()
const eventName = 'partscope-pixel-change'
const read = (key: string) => {
  if (!key) return null
  if (transient.has(key)) return transient.get(key)
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}
function parse(value: string | null | undefined): Partial<PixelProgram> | null {
  try {
    if (!value || value.length >= 100000) return null
    const raw: unknown = JSON.parse(value)
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
    const program: Partial<PixelProgram> = {}
    if ('drawing' in raw && typeof raw.drawing === 'string') program.drawing = raw.drawing
    if ('enabled' in raw && typeof raw.enabled === 'boolean') program.enabled = raw.enabled
    if ('paused' in raw && typeof raw.paused === 'boolean') program.paused = raw.paused
    if ('pausedAt' in raw && typeof raw.pausedAt === 'number') program.pausedAt = raw.pausedAt
    if ('brightness' in raw && typeof raw.brightness === 'number') program.brightness = raw.brightness
    if ('mode' in raw && typeof raw.mode === 'string') program.mode = raw.mode
    if ('scroll' in raw && typeof raw.scroll === 'boolean') program.scroll = raw.scroll
    if ('ink' in raw && typeof raw.ink === 'string') program.ink = raw.ink
    if (
      'labels' in raw &&
      Array.isArray(raw.labels) &&
      raw.labels.every((label: unknown) => typeof label === 'string')
    )
      program.labels = raw.labels
    return program
  } catch {
    return null
  }
}

// One local preset per case. A shared rig or model archive never contains the
// owner's caption. Drawing does not reload models or rerun the fit solver.
export function usePixelScreen(id: string | undefined, raw: PixelDisplay | null | undefined) {
  const spec = displaySpec(raw)
  const key = spec && id ? 'partscope.pixel.v1.' + id : ''
  const subscribe = useCallback(
    (callback: () => void) => {
      if (!key) return () => {}
      const changed = (e: Event) => {
        if (
          e instanceof CustomEvent ? e.detail === key : e instanceof StorageEvent && (!e.key || e.key === key)
        )
          callback()
      }
      window.addEventListener(eventName, changed)
      window.addEventListener('storage', changed)
      return () => {
        window.removeEventListener(eventName, changed)
        window.removeEventListener('storage', changed)
      }
    },
    [key],
  )
  const value = useSyncExternalStore(
    subscribe,
    () => read(key),
    () => null,
  )
  return useMemo(() => {
    if (!key || !spec) return null
    const program = screenProgram(spec, parse(value))
    const save = (next: PixelProgram | null) => {
      const json = next ? JSON.stringify(next) : null
      try {
        if (json !== null) localStorage.setItem(key, json)
        else localStorage.removeItem(key)
        transient.delete(key)
      } catch {
        transient.set(key, json)
      }
      window.dispatchEvent(new CustomEvent(eventName, { detail: key }))
    }
    const change = (patch: Partial<PixelProgram>) => {
      const prev = screenProgram(spec, parse(read(key)))
      save(
        screenProgram(spec, {
          ...prev,
          ...patch,
          ...(patch.paused && !prev.paused ? { pausedAt: Date.now() } : {}),
        }),
      )
    }
    return { spec, program, change, reset: () => save(null), stored: !transient.has(key) }
  }, [spec, key, value])
}

type Screen = NonNullable<ReturnType<typeof usePixelScreen>>
type Point = { x: number; y: number }
type Bank = { left: number; size: number; name: string }
type GridProps = { screen: Screen } & (
  | {
      editing: true
      bank: Bank
      paint: (indices: number[], brush: number, start: boolean) => void
      brush: number
    }
  | { editing?: false; bank?: never; paint?: never; brush?: never }
)
function PixelGrid({ screen, editing, bank, paint, brush }: GridProps) {
  const { spec, program } = screen
  const { columns: w, rows: h } = spec
  const { left, size } = bank || { left: 0, size: w }
  const node = useRef<HTMLCanvasElement>(null),
    pen = useRef<Point | null>(null)
  const [cursor, setCursor] = useState<Point | null>(null)
  useEffect(() => {
    const canvas = node.current
    if (!canvas) return
    const unit = editing ? 22 : 10
    canvas.width = unit * size
    canvas.height = unit * h
    const ctx = canvas.getContext('2d', { alpha: false })
    if (!ctx) return
    const rgba = new Uint8Array(w * h * 4)
    const preset = { ...program, enabled: true, brightness: 100 }
    const delay = frameDelay(preset)
    let timer: ReturnType<typeof setTimeout> | undefined
    const draw = () => {
      const now = Date.now(),
        { step, date } = pixelTime(preset, now)
      paintPixels(rgba, spec, preset, step, date)
      ctx.fillStyle = '#080e15'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < size; x++) {
          const i = (y * w + x + left) * 4
          ctx.fillStyle =
            rgba[i] || rgba[i + 1] || rgba[i + 2]
              ? 'rgb(' + rgba[i] + ' ' + rgba[i + 1] + ' ' + rgba[i + 2] + ')'
              : '#1a2632'
          ctx.beginPath()
          ctx.arc((x + 0.5) * unit, (y + 0.5) * unit, unit * 0.375, 0, Math.PI * 2)
          ctx.fill()
        }
      }
      if (editing && cursor) {
        ctx.lineWidth = 2
        ctx.strokeStyle = '#fff'
        ctx.strokeRect(cursor.x * unit + 1, cursor.y * unit + 1, unit - 2, unit - 2)
      }
      if (delay && !document.hidden) timer = setTimeout(draw, Math.max(8, delay - (now % delay)))
    }
    const restart = () => {
      clearTimeout(timer)
      if (!document.hidden) draw()
    }
    draw()
    document.addEventListener('visibilitychange', restart)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', restart)
    }
  }, [spec, program, editing, cursor, h, w, left, size])
  function stroke(point: Point, fresh = false) {
    if (!editing) return
    const start = pen.current || point
    const count = Math.max(1, Math.abs(point.x - start.x), Math.abs(point.y - start.y))
    const keys: number[] = []
    for (let i = 0; i <= count; i++) {
      const x = Math.round(start.x + ((point.x - start.x) * i) / count)
      const y = Math.round(start.y + ((point.y - start.y) * i) / count)
      keys.push(y * w + x + left)
    }
    paint([...new Set(keys)], brush, fresh)
    pen.current = point
  }
  const offset = (v: number, n: number) => Math.min(n - 1, Math.max(0, Math.floor(v * n)))
  const location = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: offset((e.clientX - r.left) / r.width, size), y: offset((e.clientY - r.top) / r.height, h) }
  }
  const start = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!editing || !e.isPrimary || e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    setCursor(null)
    pen.current = null
    stroke(location(e), true)
  }
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!editing || !pen.current || !e.isPrimary || !e.currentTarget.hasPointerCapture(e.pointerId)) return
    const next = location(e)
    if (next.x !== pen.current.x || next.y !== pen.current.y) stroke(next)
  }
  function key(e: React.KeyboardEvent<HTMLCanvasElement>) {
    if (!editing) return
    const { x = 0, y = 0 } = cursor || {}
    const directions: Record<string, Pair> = {
      ArrowRight: [1, 0],
      ArrowDown: [0, 1],
      ArrowLeft: [-1, 0],
      ArrowUp: [0, -1],
    }
    const delta = directions[e.key]
    if (delta)
      setCursor({
        x: Math.min(size - 1, Math.max(0, x + delta[0])),
        y: Math.min(h - 1, Math.max(0, y + delta[1])),
      })
    else if ([' ', 'Enter', 'Delete', 'Backspace'].includes(e.key))
      paint([y * w + x + left], ['Delete', 'Backspace'].includes(e.key) ? 0 : brush, true)
    else return
    e.preventDefault()
    e.stopPropagation()
  }
  return (
    <canvas
      className="pxGrid"
      ref={node}
      style={{ aspectRatio: size + '/' + h, opacity: editing ? 1 : Math.max(0.34, program.brightness / 100) }}
      data-edit={!!editing}
      tabIndex={editing ? 0 : undefined}
      role={editing ? 'application' : 'img'}
      aria-label={
        editing
          ? msgText('phrases.pixelEditorUseTheArrowKeysTo', bank.name)
          : msgText('phrases.pixelPreviewColumnsRows', w, h)
      }
      onPointerDown={start}
      onPointerMove={move}
      onLostPointerCapture={() => (pen.current = null)}
      onFocus={() => editing && setCursor({ x: 0, y: 0 })}
      onBlur={() => setCursor(null)}
      onKeyDown={key}
    />
  )
}

export function PixelEditor({
  screen,
  master = true,
  close,
  onDock,
}: {
  screen: Screen
  master?: boolean
  close?: () => void
  onDock?: () => void
}) {
  const modes: [string, string][] = [
    ['caption', msgText('shell.text')],
    ['clock', msgText('shell.clock')],
    ['wave', msgText('shell.wave')],
    ['draw', msgText('shell.draw')],
  ]
  const names = [
    msgText('shell.eraser'),
    msgText('shell.white'),
    msgText('shell.mint'),
    msgText('shell.blue'),
    msgText('shell.indigo'),
    msgText('shell.purple'),
    msgText('shell.rose'),
    msgText('shell.orange'),
    msgText('shell.yellow'),
    msgText('shell.lightGreen'),
  ]
  const { spec, program: p, change, reset, stored } = screen
  const [side, dock] = useState(false)
  useEffect(() => {
    onDock?.()
  }, [side, onDock])
  const [brush, color] = useState(1)
  const [part, focus] = useState(0)
  const undo = useRef<string[]>([])
  const last = useRef(p.drawing)
  const draw = p.mode === 'draw'
  const motions = p.mode === 'clock' || p.mode === 'wave' || (p.mode === 'caption' && p.scroll)
  const banks: Bank[] = []
  let left = 0
  for (const panel of spec.panels) {
    const n = Math.ceil(panel.columns / 32)
    for (let i = 0; i < n; i++) {
      const size = Math.floor((panel.columns * (i + 1)) / n) - Math.floor((panel.columns * i) / n)
      banks.push({ left, size, name: panel.label + (n > 1 ? ' ' + (i + 1) : '') })
      left += size
    }
  }
  const active = banks[part] || banks[0]
  function commit(value: string | undefined, start: boolean) {
    if (value === undefined || value === last.current) return
    if (start) undo.current = [...undo.current.slice(-19), last.current]
    last.current = value
    change({ drawing: value })
  }
  useEffect(() => {
    if (last.current !== p.drawing) {
      undo.current = []
      last.current = p.drawing
    }
  }, [p.drawing])
  function paint(indices: number[], index: number, start: boolean) {
    const cells = last.current.split('')
    for (const i of indices) cells[i] = String(index)
    commit(cells.join(''), start)
  }
  const header = (
    <>
      <strong>
        <Grid3X3 />
        {msgText('shell.ledMatrix')}
      </strong>
      {close && (
        <button
          className="deskDock"
          title={msgText('shell.movePanel')}
          aria-label={msgText('shell.movePanel')}
          aria-pressed={side}
          onClick={() => dock(!side)}
        >
          <PanelRight />
        </button>
      )}
      <button
        title={msgText('shell.restoreDisplayDefaults')}
        aria-label={msgText('shell.restoreDisplayDefaults')}
        onClick={() => {
          undo.current = []
          reset()
        }}
      >
        <RotateCcw />
      </button>
      <button
        aria-label={msgText('shell.displayPower')}
        className="rgb-power"
        aria-pressed={p.enabled}
        title={p.enabled ? msgText('shell.turnOffDisplay') : msgText('shell.turnOnDisplay')}
        onClick={() => change({ enabled: !p.enabled })}
      >
        <Power />
      </button>
      {close && (
        <button
          title={msgText('shell.closeDisplayPanel')}
          aria-label={msgText('shell.closeDisplayPanel')}
          onClick={close}
        >
          <X />
        </button>
      )}
    </>
  )
  const body = (
    <div className="pixelEditor">
      <div className="pxReadout">
        <div className="pxMeta">
          <span>
            {$t(spec.columns)} × {$t(spec.rows)} · {spec.columns * spec.rows} {msgText('shell.leds')}
          </span>
          <span>
            {!master
              ? msgText('shell.systemLightingOff')
              : !p.enabled || !p.brightness
                ? msgText('shell.displayOff')
                : motions && p.paused
                  ? msgText('shell.paused')
                  : msgText('shell.livePreview')}
          </span>
        </div>
        <PixelGrid screen={screen} />
        <div className="pxMarkers">
          {spec.panels.map((v) => (
            <span key={v.id} style={{ flex: v.columns }}>
              {$t(v.label)}
            </span>
          ))}
        </div>
      </div>
      <div role="group" aria-label={msgText('shell.displayMode')} className="pxTabs">
        {modes.map(([id, name]) => (
          <button key={id} aria-pressed={p.mode === id} onClick={() => change({ mode: id, paused: false })}>
            {$t(name)}
          </button>
        ))}
      </div>
      {p.mode === 'caption' &&
        spec.panels.map(({ id, label, columns }, i) => {
          const length = Array.from(p.labels[i] ?? '').reduce(
            (v, ch) => v + (/^[a-zA-Z0-9 :.!?+/-]$/.test(ch) ? 6 : Math.min(spec.rows, 16) + 1),
            -1,
          )
          return (
            <label key={id} className="pxCaption">
              <span>{$t(label)}</span>
              <input
                value={p.labels[i]}
                autoComplete="off"
                spellCheck="false"
                placeholder={msgText('shell.leaveBlankToTurnThisSideOff')}
                aria-label={msgText('phrases.pixelText', label)}
                onChange={(e) => change({ labels: p.labels.map((s, j) => (i === j ? e.target.value : s)) })}
              />
              {!p.scroll && length > columns && (
                <small>
                  {msgText('shell.over')} {$t(columns)} {msgText('shell.columnsEnableScrollingToSeeTheFull')}
                </small>
              )}
            </label>
          )
        })}
      {p.mode === 'clock' && <p>{msgText('shell.usesLocalTimeTheSideShowsHours')}</p>}
      {draw && active && (
        <>
          {banks.length > 1 && (
            <div role="group" aria-label={msgText('shell.drawPosition')} className="pxTabs">
              {banks.map((v, i) => (
                <button key={v.left} aria-pressed={part === i} onClick={() => focus(i)}>
                  {$t(v.name)}
                </button>
              ))}
            </div>
          )}
          <PixelGrid key={active.left} screen={screen} editing paint={paint} brush={brush} bank={active} />
        </>
      )}
      <div
        className="pxDots"
        role="group"
        aria-label={draw ? msgText('shell.brushColor') : msgText('shell.displayColor')}
      >
        {(draw ? palette : palette.slice(1)).map((c, i) => {
          const selected = draw ? brush === i : p.ink === c
          return (
            <button
              key={c}
              style={{ '--swatch': c }}
              title={names[draw ? i : i + 1]}
              aria-label={names[draw ? i : i + 1]}
              aria-pressed={selected}
              onClick={() => (draw ? color(i) : change({ ink: c }))}
            >
              {draw && !i ? <Eraser /> : <i />}
            </button>
          )
        })}
        {!draw && (
          <label title={msgText('shell.customColor')}>
            <input
              aria-label={msgText('shell.customDisplayColor')}
              type="color"
              value={p.ink}
              onChange={(e) => change({ ink: e.target.value })}
            />
          </label>
        )}
      </div>
      {draw && (
        <div className="pxActions">
          <span>{msgText('shell.dragToDraw')}</span>
          <button
            aria-label={msgText('shell.undoLastStroke')}
            disabled={!undo.current.length}
            onClick={() => commit(undo.current.pop(), false)}
          >
            <Undo2 />
            {msgText('shell.undo')}
          </button>
          <button
            disabled={!/[1-9]/.test(p.drawing)}
            onClick={() => commit('0'.repeat(p.drawing.length), true)}
          >
            {msgText('shell.clearCanvas')}
          </button>
        </div>
      )}
      {(p.mode === 'caption' || motions) && (
        <div className="pxActions">
          {p.mode === 'caption' && (
            <label>
              <input
                type="checkbox"
                checked={p.scroll}
                onChange={(e) => change({ scroll: e.target.checked, paused: false })}
              />
              {msgText('shell.scrollHorizontally')}
            </label>
          )}
          {motions && (
            <button
              aria-label={p.paused ? msgText('shell.resumeDisplay') : msgText('shell.pauseDisplay')}
              onClick={() => change({ paused: !p.paused })}
            >
              {p.paused ? <Play /> : <Pause />}
              {p.paused ? msgText('shell.resume') : msgText('shell.pause')}
            </button>
          )}
        </div>
      )}
      <label className="pxLevel">
        {msgText('shell.brightness')}
        <input
          type="range"
          min={0}
          max={100}
          aria-label={msgText('shell.displayBrightness')}
          value={p.brightness}
          onChange={(e) => change({ brightness: +e.target.value })}
        />
        <output>{$t(p.brightness)}%</output>
      </label>
      <p className="pxNote">
        {stored ? msgText('shell.theAtlasAndBuilderShareTheseSettings') : msgText('shell.savedInThisTabOnly')}
        {msgText('shell.thisPreviewDoesNotChangeTheHardware')}
      </p>
      {spec.note && (
        <details>
          <summary>{msgText('shell.layoutAndSources')}</summary>
          <p>{$t(spec.note)}</p>
          {/^https?:\/\//.test(spec.source ?? '') && (
            <a target="_blank" rel="noreferrer" href={spec.source}>
              {msgText('shell.viewReference')}
            </a>
          )}
        </details>
      )}
    </div>
  )
  return close ? (
    <aside
      className={'rgb-desk frosted pxDesk' + (side ? ' on-left' : '')}
      aria-label={msgText('shell.caseDisplayEditor')}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key !== 'Escape') e.stopPropagation()
      }}
    >
      <header>{$t(header)}</header>
      <div className="rgb-scroll">{$t(body)}</div>
    </aside>
  ) : (
    <section className="rigPixel" aria-label={msgText('shell.caseDisplayEditor')}>
      <div className="pxTitle">{$t(header)}</div>
      {$t(body)}
    </section>
  )
}
