import type { PlaneView, PlaneBox } from './Canvas'
type BoardPoint = Pick<PlaneBox, 'x' | 'y'> & Partial<Pick<PlaneBox, 'w' | 'h'>>
interface BoardOptions {
  parts?: BoardPart[]
  selection?: string
  subset?: ReadonlySet<string> | null
  net?: string
  labels?: boolean
  showRoutes?: boolean
  layer?: string
  pins?: boolean
  hovered?: ReturnType<typeof pick>
  plain?: boolean
  muted?: boolean
}
import type { BoardPart, XY, BoardMap, BoardPin } from '../engine/project-types.ts'
import { grid, atText } from './Canvas'
import { mechanical as mechanic } from '../lib/reconciliation'
export { mechanic }
export const group = (p: BoardPart) =>
  mechanic(p)
    ? 'mechanical'
    : p.dnp
      ? 'unplaced'
      : p.pins.length > 64
        ? 'bga'
        : /^(?:U|PU|IC|Q|PQ)\d/i.test(p.ref)
          ? 'chip'
          : /^(J|CN|CON|SEJ)\d/i.test(p.ref)
            ? 'io'
            : p.value
              ? 'other'
              : 'blank'
const padColor = {
  bga: '#efb572',
  chip: '#daaf80',
  io: '#e9b877',
  mechanical: '#8ba8b1',
  unplaced: '#536573',
  blank: '#6c8993',
  other: '#a9c5c8',
}
const strokeColor = {
  bga: '#57999d',
  chip: '#47848e',
  io: '#769795',
  mechanical: '#68828d',
  unplaced: '#41596a',
  blank: '#35535d',
  other: '#377583',
}
const bgColor = {
  bga: '#1b3945',
  chip: '#1b343f',
  io: '#233c43',
  mechanical: '#182c38',
  unplaced: '#172631',
  blank: '#1c3441',
  other: '#1d414d',
}
const pointBox = (p: BoardPoint, w = 0) => ({
  x: p.x - (p.w || 0) / 2 - w,
  y: p.y - (p.h || 0) / 2 - w,
  w: (p.w || 0) + 2 * w,
  h: (p.h || 0) + 2 * w,
})
export function inScope(p: BoardPoint, b: PlaneBox, ex = 0) {
  return (
    p.x + (p.w || 0) / 2 + ex >= b.x &&
    p.x - (p.w || 0) / 2 - ex <= b.x + b.w &&
    p.y + (p.h || 0) / 2 + ex >= b.y &&
    p.y - (p.h || 0) / 2 - ex <= b.y + b.h
  )
}
export function pinBounds(list: readonly BoardPoint[], floor = 2) {
  let l = Infinity,
    t = Infinity,
    r = -Infinity,
    b = -Infinity
  for (const p of list) {
    const box = pointBox(p)
    l = Math.min(l, box.x)
    r = Math.max(r, box.x + box.w)
    t = Math.min(t, box.y)
    b = Math.max(b, box.y + box.h)
  }
  const d = Math.max(floor, Math.max(b - t, r - l) * 0.14)
  return { x: l - d, y: t - d, w: Math.max(1e-5, r - l + d * 2), h: Math.max(1e-5, b - t + d * 2) }
}
export function pick(parts: BoardPart[], point: XY, scale: number, selected?: string) {
  const [x, y] = point
  let best = Infinity,
    result: { p: BoardPart; pin: BoardPin | null; nearest: BoardPin | null } | null = null
  for (const p of parts) {
    if (Math.abs(x - p.x) > p.w / 2 + 8 / scale || Math.abs(y - p.y) > p.h / 2 + 8 / scale) continue
    let nearest = Infinity,
      pin: BoardPin | null = null
    for (const a of p.pins) {
      const d =
        Math.hypot(Math.max(0, Math.abs(x - a.x) - a.w / 2), Math.max(0, Math.abs(y - a.y) - a.h / 2)) * scale
      if (d < nearest) {
        nearest = d
        pin = a
      }
    }
    const hit = !!pin && nearest < 3.8
    if (!hit && !p.pins.length && Math.hypot(x - p.x, y - p.y) * scale > 8) continue
    const distance = Math.max(0, Math.abs(x - p.x) - p.w / 2, Math.abs(y - p.y) - p.h / 2) * scale
    const weight = (hit ? nearest : 9 + distance) + p.w * p.h * scale * scale * 1e-9
    if (weight < best) {
      best = weight
      result = {
        p,
        pin:
          hit && pin && (p.ref === selected || Math.min(pin.w, pin.h) * scale > 3.8 || p.pins.length <= 2)
            ? pin
            : null,
        nearest: hit ? pin : null,
      }
    }
  }
  return result
}
export function paintBoard(c: CanvasRenderingContext2D, v: PlaneView, b: BoardMap, opts: BoardOptions = {}) {
  const { s, bounds } = v
  const {
    parts = b.parts,
    selection = '',
    subset,
    net = '',
    labels = true,
    showRoutes = true,
    layer = 'all',
    pins = true,
    hovered,
    plain = false,
    muted = false,
  } = opts
  const edges = b.outline.length > 0
  grid(c, v)
  c.save()
  c.lineJoin = 'round'
  c.lineCap = 'round'
  if (edges) {
    c.strokeStyle = '#8ca8b1'
    c.lineWidth = 1.4 / s
    c.fillStyle = '#18364382'
    for (const line of b.outline) {
      c.beginPath()
      for (const [i, p] of line.points.entries()) {
        if (i) c.lineTo(...p)
        else c.moveTo(...p)
      }
      const start = line.points[0],
        end = line.points.at(-1)
      if (!line.arc && line.points.length > 3 && start && end && start[0] === end[0] && start[1] === end[1])
        c.fill()
      c.stroke()
    }
  } else {
    const { left, top, w, h } = b.bounds
    c.setLineDash([5 / s, 6 / s])
    c.lineWidth = 1 / s
    c.strokeStyle = '#456371'
    c.strokeRect(left, top, w, h)
    c.setLineDash([])
    if (!plain)
      atText(c, v, 'PAD EXTENT', left, top, { color: '#7c98a4', align: 'left', font: '10px Inter', dy: -11 })
  }
  if (showRoutes) {
    for (const r of b.routes) {
      if (layer !== 'all' && r.layer !== layer) continue
      const hot = r.net === net && net
      c.lineWidth = Math.max(r.width || 0, 1.1 / s)
      c.strokeStyle = hot
        ? '#ffb861'
        : net
          ? '#2e4852'
          : /back|bottom|B\.Cu/i.test(r.layer)
            ? '#747aba'
            : '#319c9c'
      c.beginPath()
      r.points.forEach((p, i) => (i ? c.lineTo(...p) : c.moveTo(...p)))
      c.stroke()
    }
    for (const q of b.vias) {
      const r = Math.max((q.diameter || 0) / 2, 2.4 / s)
      c.beginPath()
      c.arc(q.x, q.y, r, 0, Math.PI * 2)
      c.fillStyle = q.net && q.net === net ? '#fbad5b' : '#c4a67f'
      c.fill()
      c.beginPath()
      c.arc(q.x, q.y, r * 0.45, 0, Math.PI * 2)
      c.fillStyle = '#162836'
      c.fill()
    }
  }
  const labelList: { p: BoardPart; hit: boolean; marked: boolean | undefined; same: boolean }[] = [],
    toLight: [BoardPin, string][] = [],
    targets: BoardPin[] = [],
    hov = hovered?.p?.ref
  for (const p of parts) {
    if (!inScope(p, bounds, 12 / s)) continue
    const hit = selection === p.ref,
      marked = subset?.has(p.ref),
      same = !!net && p.pins.some((a) => a.net === net)
    const active = hit || marked || hov === p.ref
    c.globalAlpha = muted ? 0.3 : (net && !same && !active) || (subset && !marked && !hit) ? 0.24 : 1
    const type = group(p)
    const aw = p.w * s,
      ah = p.h * s
    const big = Math.min(aw, ah) > 7
    const w = Math.max(p.w, 2.7 / s),
      h = Math.max(p.h, 2.7 / s)
    if (big || active || same) {
      const pad = (type === 'bga' ? 3 : 1.2) / s
      c.beginPath()
      if (mechanic(p) && p.pins.length <= 1 && Math.abs(w - h) < 0.05 * Math.max(w, h))
        c.arc(p.x, p.y, Math.max(w, h) / 2 + pad, 0, Math.PI * 2)
      else
        c.roundRect(
          p.x - w / 2 - pad,
          p.y - h / 2 - pad,
          w + 2 * pad,
          h + 2 * pad,
          Math.min(3, aw / 5, ah / 5) / s || 0.1 / s,
        )
      c.fillStyle = active ? '#224c55' : bgColor[type]
      c.fill()
      c.lineWidth = (active ? 1.8 : 1) / s
      c.strokeStyle = hit
        ? '#fbb876'
        : marked || same
          ? '#5ae2ce'
          : hov === p.ref
            ? '#eaf4f2'
            : strokeColor[type]
      c.stroke()
    }
    if (pins && p.pins.length) {
      c.fillStyle = net ? '#65808b' : active ? '#ffce93' : padColor[type]
      c.beginPath()
      for (const a of p.pins) {
        if (!inScope(a, bounds, 4 / s)) continue
        if ((net && a.net === net) || hovered?.nearest === a) {
          toLight.push([a, p.ref])
          continue
        }
        const pw = Math.max(1.3 / s, a.w || 2.2 / s),
          ph = Math.max(1.3 / s, a.h || 2.2 / s)
        if (a.turn && a.native) {
          c.save()
          c.translate(a.x, a.y)
          c.rotate((a.turn * Math.PI) / 180)
          const [u = pw, v = ph] = a.native
          if (a.shape === 'circle' || a.shape === 'oval')
            c.roundRect(-u / 2, -v / 2, u, v, Math.min(u, v) / 2)
          else c.rect(-u / 2, -v / 2, u, v)
          c.restore()
        } else if (Math.abs(pw - ph) < 0.05 * pw && pw * s > 2.4 && a.shape === 'circle') {
          c.moveTo(a.x + pw / 2, a.y)
          c.arc(a.x, a.y, pw / 2, 0, Math.PI * 2)
        } else c.rect(a.x - pw / 2, a.y - ph / 2, pw, ph)
        if (aw > 320 && ph * s > 14 && pw * s > 15) targets.push(a)
      }
      c.fill()
    } else if (!big) {
      c.fillStyle = active ? '#ffc686' : strokeColor[type]
      c.fillRect(p.x - w / 2, p.y - h / 2, w, h)
    }
    const filtered = subset || net
    if (
      !plain &&
      ((labels && aw >= Math.max(32, p.ref.length * 6.8) && ah >= 21 && (!filtered || same || marked)) ||
        hit ||
        hov === p.ref ||
        (marked && aw > 35))
    ) {
      labelList.push({ p, hit, marked, same })
    }
  }
  c.globalAlpha = 1
  if (!plain && labels)
    for (const a of targets) atText(c, v, a.num, a.x, a.y, { font: '600 9px Inter', color: '#142c37' })
  for (const { p, hit, marked, same } of labelList) {
    if (net && same && toLight.length <= 7) continue
    const selected = hit || marked || same
    atText(c, v, p.ref, p.x, p.y, {
      font: '600 10px Inter, sans-serif',
      color: hit ? '#ffc387' : selected ? '#b4f9f0' : '#d6edef',
      bg: hit ? '#372c26' : '#0d202df0',
      dy: selected && p.h * s > 150 ? -p.h * s * 0.5 - 12 : 0,
    })
  }
  for (const [a, ref] of toLight) {
    const single = toLight.length <= 7
    const r = Math.max((single ? 5 : 1.5) / s, Math.max(a.w, a.h) * 0.55)
    const hot = net && a.net === net
    c.fillStyle = hot ? '#ffab56' : '#62e4d0'
    c.beginPath()
    c.arc(a.x, a.y, r, 0, Math.PI * 2)
    c.fill()
    if (!single) continue
    for (const [extra, color, width] of [
      [4, '#132736', 6],
      [4, hot ? '#ffbb72' : '#73eace', 1.8],
      [8, '#fff2d5', 1],
    ] as const) {
      c.lineWidth = width / s
      c.strokeStyle = color
      c.beginPath()
      c.arc(a.x, a.y, r + extra / s, 0, Math.PI * 2)
      c.stroke()
    }
    if (hot && !plain)
      atText(c, v, ref + '  /  ' + a.num, a.x, a.y, {
        color: '#ffcc91',
        bg: '#152332',
        font: '650 12px Inter',
        dy: r * s + 24,
      })
  }
  c.restore()
}
