import type { XY } from '../engine/project-types.ts'
export interface PlaneBox {
  x: number
  y: number
  w: number
  h: number
}
export type PlaneRect = Pick<PlaneBox, 'w' | 'h'> &
  Partial<Pick<PlaneBox, 'x' | 'y'>> & { left?: number; top?: number }
export interface PlaneView {
  s: number
  w: number
  h: number
  d: number
  zoom: number
  bounds: PlaneBox
  hover: { point: XY; xy: XY } | null
  screen(x: number, y: number): XY
  raw(x: number, y: number): XY
}
export interface PlaneApi {
  fit(box?: PlaneRect | null, margin?: number): void
  zoom(n: number): void
  tick(): void
  rotate(): void
}
interface PlaneProps extends React.PropsWithChildren {
  rect?: PlaneRect | null
  draw?: (context: CanvasRenderingContext2D, view: PlaneView) => void
  onTap?: (point: XY, scale: number, event: PointerEvent) => void
  onHover?: (point: XY | null, scale: number, screen?: XY) => void
  onDrag?: (from: XY, to: XY, phase: 'start' | 'move' | 'end', scale: number) => void
  mirror?: boolean
  mode?: string
  resetKey?: string | number
  rotation?: number
  pad?: number
  controls?: boolean
  label?: string
  className?: string
}
interface LabelStyle {
  color?: string
  font?: string
  align?: CanvasTextAlign
  bg?: string
  dy?: number
}
interface Bitmap {
  url: string | null
  img?: HTMLImageElement
  error?: string
  pending?: boolean
}
import { $t, msgText } from '@partscope/i18n'
import { useVisible } from './visibility'
import React, { useEffect, useImperativeHandle, useRef, forwardRef } from 'react'
import { Plus, Minus, Scan, RotateCw } from 'lucide-react'
import { IconBtn } from './common'
export function frame2(b?: PlaneRect | null) {
  if (!b) return { x: 0, y: 0, w: 100, h: 80 }
  return {
    x: b.left ?? b.x ?? 0,
    y: b.top ?? b.y ?? 0,
    w: Math.max(b.w || 1, 0.0001),
    h: Math.max(b.h || 1, 0.0001),
  }
}
export function smartSpacing(min: number) {
  const p = Math.floor(Math.log10(min)),
    x = min / 10 ** p
  return (x < 2 ? 2 : x < 5 ? 5 : 10) * 10 ** p
}
export function grid(
  c: CanvasRenderingContext2D,
  { s, bounds: b }: PlaneView,
  colors: [string, string] = ['#25404c40', '#37556352'],
) {
  const step = smartSpacing(19 / s)
  for (let j = 0; j < 2; j++) {
    const h = step * (j ? 5 : 1)
    c.beginPath()
    for (let x = Math.floor(b.x / h) * h; x < b.x + b.w; x += h) {
      c.moveTo(x, b.y)
      c.lineTo(x, b.y + b.h)
    }
    for (let y = Math.floor(b.y / h) * h; y < b.y + b.h; y += h) {
      c.moveTo(b.x, y)
      c.lineTo(b.x + b.w, y)
    }
    c.lineWidth = 1 / s
    c.strokeStyle = colors[j ? 1 : 0]
    c.stroke()
  }
}
export function atText(
  c: CanvasRenderingContext2D,
  v: PlaneView,
  str: string,
  x: number,
  y: number,
  { color = '#e1eced', font = '600 11px Inter, sans-serif', align = 'center', bg, dy = 0 }: LabelStyle = {},
) {
  const [a, b] = v.screen(x, y)
  if (a < -150 || b < -50 || a > v.w + 150 || b > v.h + 50) return
  c.save()
  c.setTransform(v.d, 0, 0, v.d, 0, 0)
  c.textAlign = align
  c.textBaseline = 'middle'
  c.font = font
  if (bg) {
    const w = c.measureText(str).width
    c.fillStyle = bg
    c.beginPath()
    c.roundRect(a - (align === 'center' ? w / 2 : 0) - 4, b + dy - 8, w + 8, 16, 3)
    c.fill()
  }
  c.fillStyle = color
  c.fillText(str, a, b + dy)
  c.restore()
}
export const Plane = forwardRef<PlaneApi, PlaneProps>(function Plane(
  {
    draw,
    rect,
    onTap,
    onHover,
    onDrag,
    mirror = false,
    mode = 'move',
    resetKey,
    rotation = 0,
    pad = 34,
    controls = true,
    label,
    children,
    className = '',
  },
  api,
) {
  const visible = useVisible()
  const canvas = useRef<HTMLCanvasElement>(null),
    ops = useRef<Partial<PlaneApi>>({}),
    events = useRef<PlaneProps & { pad: number }>({ pad }),
    unit = useRef<HTMLSpanElement>(null)
  events.current = { draw, rect, onTap, onHover, onDrag, mirror, mode, rotation, pad }
  useEffect(() => {
    if (!visible) return
    const el = canvas.current
    if (!el) return
    const c = el.getContext('2d', { alpha: true })
    if (!c) return
    let raf = 0,
      w = 0,
      h = 0,
      d = 1,
      cx = 0,
      cy = 0,
      s = 1,
      fitScale = 1,
      didFit = false,
      angle = 0,
      over: PlaneView['hover'] = null,
      pointer: { p: XY; at: XY; id: number; button: number } | null = null,
      dragged = false,
      pan = false,
      dragging = false,
      pinching = false
    let prevPair: { mid: XY; len: number } | null = null
    const pointers = new Map<number, XY>()
    function basis(): [number, number, number, number] {
      const a = ((angle + (events.current.rotation || 0)) * Math.PI) / 2,
        u = events.current.mirror ? -1 : 1
      return [Math.cos(a) * u, Math.sin(a) * u, -Math.sin(a), Math.cos(a)]
    }
    const screen = (x: number, y: number): [number, number] => {
      const [a, b, q, t] = basis()
      return [w / 2 + ((x - cx) * a + (y - cy) * q) * s, h / 2 + ((x - cx) * b + (y - cy) * t) * s]
    }
    const raw = (X: number, Y: number): [number, number] => {
      const [a, b, q, t] = basis()
      return [cx + ((X - w / 2) * a + (Y - h / 2) * b) / s, cy + ((X - w / 2) * q + (Y - h / 2) * t) / s]
    }
    const render = () => {
      if (!w || !h || !s) return
      c.setTransform(1, 0, 0, 1, 0, 0)
      c.clearRect(0, 0, el.width, el.height)
      const [a, b, q, t] = basis(),
        [x0, y0] = screen(0, 0)
      c.save()
      c.setTransform(a * s * d, b * s * d, q * s * d, t * s * d, x0 * d, y0 * d)
      const p = raw(0, 0),
        r = raw(w, h)
      const bounds = {
        x: Math.min(p[0], r[0]),
        y: Math.min(p[1], r[1]),
        w: Math.abs(p[0] - r[0]),
        h: Math.abs(p[1] - r[1]),
      }
      events.current.draw?.(c, { s, w, h, d, screen, raw, bounds, hover: over, zoom: s / fitScale })
      c.restore()
      if (unit.current) unit.current.textContent = (s / fitScale).toFixed(s / fitScale < 10 ? 2 : 1) + '×'
    }
    function tick() {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(render)
    }
    function fit(box?: PlaneRect | null, margin?: number) {
      const b = frame2(box || events.current.rect),
        m = Math.min(margin ?? events.current.pad, w * 0.17, h * 0.19)
      if (!w || !h) return
      const sideways = Math.abs(basis()[1]) > 0.5
      const scale = Math.min((w - 2 * m) / (sideways ? b.h : b.w), (h - 2 * m) / (sideways ? b.w : b.h))
      if (!box) {
        fitScale = scale
        didFit = true
      }
      cx = b.x + b.w * 0.5
      cy = b.y + b.h * 0.5
      s = Math.max(fitScale * 0.35, Math.min(fitScale * 350, scale))
      tick()
    }
    const resize = () => {
      if (!el.clientWidth || !el.clientHeight) return
      w = el.clientWidth
      h = el.clientHeight
      d = Math.min(3, Math.max(1.5, devicePixelRatio || 1))
      el.width = Math.round(w * d)
      el.height = Math.round(h * d)
      if (!didFit || Math.abs(s - fitScale) < 1e-9) fit()
      else tick()
    }
    function slide(pt: [number, number], x: number, y: number) {
      const a = raw(x, y)
      cx += pt[0] - a[0]
      cy += pt[1] - a[1]
    }
    function zoom(factor: number, x = w / 2, y = h / 2) {
      const old = raw(x, y)
      s = Math.max(fitScale * 0.35, Math.min(fitScale * 350, s * factor))
      slide(old, x, y)
      tick()
    }
    const point = (e: MouseEvent): XY => {
      const b = el.getBoundingClientRect()
      return [e.clientX - b.left, e.clientY - b.top]
    }
    function wheel(e: WheelEvent) {
      e.preventDefault()
      const v = e.deltaY * (e.deltaMode === 1 ? 18 : 1)
      zoom(Math.exp(-Math.min(300, Math.max(-300, v)) * 0.00188), ...point(e))
    }
    const down = (e: PointerEvent) => {
      if (e.button > 2) return
      el.setPointerCapture(e.pointerId)
      const pos = point(e)
      pointers.set(e.pointerId, pos)
      if (pointers.size > 1) {
        pinching = true
        dragging = false
        pointer = null
        prevPair = null
        return
      }
      pointer = { p: pos, at: raw(...pos), id: e.pointerId, button: e.button }
      dragged = false
      pan = e.button !== 0 || events.current.mode === 'move' || e.altKey
      dragging = true
      over = null
      if (pan) el.classList.add('grabbing')
      if (!pan) events.current.onDrag?.(pointer.at, pointer.at, 'start', s)
    }
    function move(e: PointerEvent) {
      const pos = point(e)
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, pos)
      if (pinching && pointers.size === 2) {
        const [a, b] = pointers.values()
        if (!a || !b) return
        const mid: [number, number] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          len = Math.max(2, Math.hypot(a[0] - b[0], a[1] - b[1]))
        if (prevPair) {
          const before = raw(...prevPair.mid)
          zoom(len / prevPair.len, ...mid)
          slide(before, ...mid)
        }
        prevPair = { mid, len }
        tick()
        return
      }
      const pt = raw(...pos)
      if (!dragging || !pointer) {
        over = { point: pt, xy: pos }
        events.current.onHover?.(pt, s, pos)
        tick()
        return
      }
      if (!dragged && Math.hypot(pos[0] - pointer.p[0], pos[1] - pointer.p[1]) >= 3) dragged = true
      if (dragged) {
        if (pan) slide(pointer.at, ...pos)
        else events.current.onDrag?.(pointer.at, pt, 'move', s)
        tick()
      }
    }
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      if (!pinching && pointer?.id === e.pointerId && e.type !== 'pointercancel') {
        const pt = raw(...point(e))
        if (dragged && !pan) events.current.onDrag?.(pointer.at, pt, 'end', s)
        else if (!dragged && pointer.button === 0) events.current.onTap?.(pt, s, e)
      }
      pointer = null
      dragging = false
      if (!pointers.size) pinching = false
      el.classList.remove('grabbing')
      tick()
    }
    function leave() {
      over = null
      events.current.onHover?.(null, s)
      tick()
    }
    const prevent = (e: Event) => e.preventDefault()
    function key(e: KeyboardEvent) {
      if (e.key === '+' || e.key === '=') zoom(1.3)
      if (e.key === '-') zoom(1 / 1.3)
      if (e.key === '0') fit()
    }
    const listen = <K extends keyof HTMLElementEventMap>(
      name: K,
      cb: (event: HTMLElementEventMap[K]) => void,
    ) => {
      el.addEventListener(name, cb, { passive: false })
      return () => el.removeEventListener(name, cb)
    }
    const clear = [
      listen('wheel', wheel),
      listen('pointerdown', down),
      listen('pointermove', move),
      listen('pointerup', up),
      listen('pointerleave', leave),
      listen('pointercancel', up),
      listen('keydown', key),
      listen('contextmenu', prevent),
    ]
    const ro = new ResizeObserver(resize)
    ro.observe(el)
    ops.current = {
      fit,
      zoom,
      tick,
      rotate: () => {
        angle = (angle + 1) % 4
        fit()
      },
    }
    resize()
    return () => {
      ro.disconnect()
      cancelAnimationFrame(raf)
      ops.current = {}
      el.width = el.height = 1
      for (const remove of clear) remove()
    }
  }, [visible])
  useImperativeHandle(
    api,
    () => ({
      fit: (...args: Parameters<PlaneApi['fit']>) => ops.current.fit?.(...args),
      zoom: (n: number) => ops.current.zoom?.(n),
      tick: () => ops.current.tick?.(),
      rotate: () => ops.current.rotate?.(),
    }),
    [],
  )
  useEffect(() => {
    ops.current.fit?.()
  }, [resetKey, rotation])
  useEffect(() => {
    ops.current.tick?.()
  })
  return (
    <div className={'plane ' + className}>
      <canvas
        ref={canvas}
        tabIndex={0}
        className={mode === 'move' ? '' : 'precision'}
        aria-label={$t(label || msgText('workshop.workCanvasDraggableOrZoomInOut'))}
      />
      {controls && (
        <div className="planeNav" aria-label={msgText('workshop.canvasControl')}>
          <IconBtn label={msgText('atlas.zoomOut')} icon={Minus} onClick={() => ops.current.zoom?.(0.75)} />
          <span ref={unit}>1×</span>
          <IconBtn label={msgText('atlas.zoomIn')} icon={Plus} onClick={() => ops.current.zoom?.(1.33)} />
          <i />
          <IconBtn
            label={msgText('workshop.rotateClockwise')}
            icon={RotateCw}
            onClick={() => ops.current.rotate?.()}
          />
          <IconBtn label={msgText('builder.fitToWindow')} icon={Scan} onClick={() => ops.current.fit?.()} />
        </div>
      )}
      {children}
    </div>
  )
})
export function useBitmap(source?: string | null): Bitmap {
  const url = useVisible() ? source : null
  const [state, set] = React.useState<Bitmap>({ url: null })
  React.useEffect(() => {
    if (!url) {
      set({ url: null })
      return
    }
    let stop = false
    const img = new Image()
    img.onload = () => {
      if (!stop) set({ url, img })
    }
    img.onerror = () => {
      if (!stop) set({ url, error: '无法读取图像，请检查原件' })
    }
    img.src = url
    return () => {
      stop = true
      img.onload = null
      img.onerror = null
      img.removeAttribute('src')
    }
  }, [url])
  return state.url === url ? state : { url: url || null, pending: true }
}
