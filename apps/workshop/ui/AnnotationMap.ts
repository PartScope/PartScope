import type { AnnotationPoint, AnnotationSource, AnnotationObservation } from '../engine/crew/view-types.ts'
import type { PlaneView } from './Canvas.tsx'
type Layer = 'parts' | 'zones' | 'aux'
type Geometry = {
  mm?: number[] | null
  radius?: number | null
  size?: number[] | null
  box?: number[] | null
  rotation?: number | null
}
type Entry = Pick<AnnotationPoint, 'id' | 'source' | 'label' | 'side' | 'category'> &
  Partial<Pick<AnnotationPoint, 'sourceHash' | 'note' | 'level'>> &
  Geometry & { px?: number[] | null }
type Observation = Pick<
  AnnotationObservation,
  'type' | 'id' | 'source' | 'mode' | 'sourceHash' | 'verified'
> &
  Partial<Omit<AnnotationObservation, 'px' | 'box' | 'fromPx'>> & {
    px: number[]
    box?: number[] | null
    fromPx?: number[]
  }
type PhotoInput = Omit<AnnotationSource, 'width' | 'height' | 'owner' | 'side' | 'view'> &
  Partial<Pick<AnnotationSource, 'owner' | 'side' | 'view' | 'width' | 'height'>>
export interface AnnotationData {
  state: string
  kind: string
  level?: string
  order?: { key: string } | null
  rebasing?: boolean
  sources: PhotoInput[]
  parts: Entry[]
  zones: Entry[]
  observations?: Observation[]
}
type RegisteredPhoto = PhotoInput & {
  width: number
  height: number
  side: string
  view: string
  inverse?: number[]
}
export interface Photo extends RegisteredPhoto {
  mode: string
  authority?: string
  tags: string[]
  parts: number
  zones: number
  aux: number
  entries: Marker[]
  index: Map<string, Marker>
}
export interface Marker extends Omit<Geometry, 'mm'> {
  id: string
  key: string
  term: string
  type: Layer
  mode: string
  label: string
  side: string
  source: string
  px: XY
  mm: XY | null
  sourceHash?: string
  original: string
  fromHash?: string
  fromPx?: number[]
  level?: string
  note?: string
  proof?: string
  corners?: XY[]
  frame: ReturnType<typeof bounds> | null
  views?: { source: string; mode: string }[]
}

import type { XY, Project } from '../engine/project-types.ts'
// The observation has already been registered on the named photograph.
// Its px coordinate is authoritative in photo space. A back-side image
// uses the original pixels and never receives another mirror operation.
import { project, invert, rectCorners, bounds } from '../lib/spatial.ts'
import { searchKey } from './api.ts'

function finite(a: unknown, n?: 2): a is XY
function finite(a: unknown, n: 4): a is [number, number, number, number]
function finite(a: unknown, n: 9): a is number[]
function finite(a: unknown, n = 2) {
  return Array.isArray(a) && a.length === n && a.every(Number.isFinite)
}
const valid = ([x, y]: XY, s: RegisteredPhoto) => x >= 0 && x <= s.width && y >= 0 && y <= s.height
const frontSide = (s: Photo) => (s.side === 'back' ? 1 : 0)
const facing: Readonly<Record<string, string>> = Object.freeze({ front: '正面', back: '背面', both: '跨板' })
export const faceName = (s?: string) => facing[s || ''] || '原片'
export const kindName = (k: string) =>
  (
    ({ cell: '建模工位', geometry: '自动装配', prefab: '外观预制', donor: '授权样板' }) as Record<
      string,
      string
    >
  )[k] || '工位记录'
export const stateName = (s: string) =>
  (({ draft: '制作中', current: '已同步', stale: '待更新', empty: '暂无记录' }) as Record<string, string>)[
    s
  ] || '待核对'
function geometry(r: Geometry, s: RegisteredPhoto, stale: boolean): XY[] | undefined {
  const { radius, mm } = r,
    { inverse } = s
  if (!stale && radius != null && Number.isFinite(radius) && radius > 0 && finite(mm) && inverse) {
    const circle = Array.from({ length: 48 }, (_, i) =>
      project(inverse, [
        mm[0] + radius * Math.cos((i * Math.PI) / 24),
        mm[1] + radius * Math.sin((i * Math.PI) / 24),
      ]),
    )
    if (circle.every((p) => finite(p))) return circle
  }
  const frame = r.box
  if (finite(frame, 4) && frame[2] > 0 && frame[3] > 0) {
    const [x, y, w, h] = frame
    const corners: XY[] = [
      [x, y],
      [x + w, y],
      [x + w, y + h],
      [x, y + h],
    ]
    if (corners.every((p) => valid(p, s))) return corners
  }
  if (
    stale ||
    !inverse ||
    !finite(r.mm) ||
    !finite(r.size) ||
    r.size.some((v) => v <= 0) ||
    r.rotation == null ||
    !Number.isFinite(r.rotation)
  )
    return
  const [x, y] = r.mm,
    [w, h] = r.size
  const corners = rectCorners({ x, y, w, h, angle: r.rotation }).map((p) => project(inverse, p))
  if (corners.every((p) => valid(p, s))) return corners
}
// This URL is assembled exclusively from a checked job and original hash.
// Never load an arbitrary URL from an annotation or borrow the target's H.
export function donorPhoto(data: AnnotationData, s: PhotoInput) {
  const k = data?.order?.key || ''
  if (
    data?.kind !== 'donor' ||
    data.level !== 'inferred' ||
    data.state === 'stale' ||
    typeof s?.id !== 'string' ||
    !/^run-[a-f0-9]{1,64}$/.test(k) ||
    !/^[-a-zA-Z0-9_]{1,60}$/.test(s?.id) ||
    !/^[a-f0-9]{64}$/.test(s?.hash)
  )
    return ''
  return '/api/crew/' + k + '/donor-image?source=' + s.id + '&hash=' + s.hash
}
function tags(s: RegisteredPhoto) {
  const labels = new Set<string>()
  if (['front', 'back'].includes(s.side)) labels.add(s.side)
  if (s.category && ['front', 'back', 'teardown', 'detail', 'photo'].includes(s.category))
    labels.add(s.category)
  if (s.view === 'bare' || s.role === 'teardown') labels.add('teardown')
  if (s.view === 'detail') labels.add('detail')
  if (s.role === 'photo' && !['drawing'].includes(s.view)) labels.add('photo')
  return labels.size ? [...labels] : ['other']
}
const priority = (mode: string) =>
  (({ measurement: 3, native: 2, projection: 1 }) as Record<string, number>)[mode] || 0
export function prepareAnnotations(doc: Project, data: AnnotationData) {
  const { sources = [], parts = [], zones = [], observations = [] } = data || {}
  const photos = new Map<string, Photo>(),
    rows: Marker[] = [],
    lost: string[] = [],
    independent: Marker[] = [],
    byId = new Map<string, Marker>()
  const stale = data?.state === 'stale',
    modern = Array.isArray(data?.observations) && data?.kind !== 'donor'
  for (const source of sources) {
    const { width, height } = source
    if (width === undefined || height === undefined) continue
    let s: RegisteredPhoto
    if (data.kind === 'donor') {
      if (!donorPhoto(data, source)) continue
      const { id, hash, side = '', label } = source
      s = { id, width, height, hash, side, label: label || id, view: source.view || 'bare', role: 'teardown' }
    } else {
      const src = doc.sources.find((q) => q.id === source.id),
        a = doc.align?.[source.id]
      if (
        !src ||
        src.quarantine ||
        src.format !== 'image' ||
        src.hash !== source.hash ||
        (src.display && src.display !== source.display) ||
        source.width !== src.width ||
        source.height !== src.height
      )
        continue
      let inverse: number[] | undefined
      try {
        if (a?.hash === source.hash && finite(a.H, 9)) inverse = invert(a.H)
      } catch {}
      s = {
        ...source,
        width,
        height,
        label: source.label || src.label,
        role: source.role || src.role,
        view: source.view || src.view,
        side: source.side || a?.side || '',
        inverse,
      }
    }
    if (![s.width, s.height].every((q) => Number.isInteger(q) && q > 0 && q < 50000)) continue
    const info: Photo = {
      ...s,
      mode: 'reference',
      authority: s.mode,
      tags: tags(s),
      parts: 0,
      zones: 0,
      aux: 0,
      entries: [],
      index: new Map(),
    }
    photos.set(info.id, info)
  }
  function put(s: Photo, row: Marker) {
    const earlier = s.index.get(row.key)
    if (earlier && priority(earlier.mode) >= priority(row.mode)) return
    s.index.set(row.key, row)
  }
  const native = (type: string, id: string) => type + '/' + id
  for (const [type, items] of data?.rebasing
    ? []
    : ([
        ['parts', parts],
        ['zones', zones],
      ] as const)) {
    for (const r of items) {
      const s = photos.get(r.source)
      if (!s || s.authority === 'reference' || ((modern || r.sourceHash) && r.sourceHash !== s.hash)) {
        lost.push(r.id)
        continue
      }
      let px: XY | undefined, corners: XY[] | undefined
      try {
        corners = geometry(r, s, stale)
        if (finite(r.px)) px = r.px
        else if (!modern && !stale && s.inverse && finite(r.mm)) px = project(s.inverse, r.mm)
        else if (corners && finite(r.box, 4))
          px = [
            corners.reduce((a, b) => a + b[0], 0) / corners.length,
            corners.reduce((a, b) => a + b[1], 0) / corners.length,
          ]
      } catch {}
      if (!finite(px) || !valid(px, s)) {
        lost.push(r.id)
        continue
      }
      const key = type + '/' + s.id + '/' + r.id
      const term = searchKey([r.id, r.label, r.category, r.note].filter(Boolean).join(' '))
      const item: Marker = {
        ...r,
        source: s.id,
        original: s.id,
        side: r.side || s.side,
        mode: 'native',
        px,
        mm: finite(r.mm) ? r.mm : null,
        type,
        key,
        term,
        corners,
        frame: corners ? bounds(corners) : null,
      }
      rows.push(item)
      byId.set(native(type, r.id), item)
      put(s, item)
    }
  }
  // Do not infer coverage for a second photograph from a shared aspect
  // ratio or a register. Only use individually issued observations.
  if (modern && !stale && !data?.rebasing)
    for (const r of observations) {
      const s = photos.get(r.source)
      const aux = r.type === 'aux' && r.id?.startsWith('aux-') && r.mode === 'measurement'
      const canonical = byId.get(native(r.type, r.id))
      // When the service attaches the projection witness, bind the *other*
      // end of the mapping as well. Never accept a changed original position.
      const inconsistent =
        r.mode === 'projection' &&
        ((r.from !== undefined && r.from !== canonical?.source) ||
          (r.fromHash !== undefined && r.fromHash !== canonical?.sourceHash) ||
          (r.fromPx !== undefined &&
            (!finite(r.fromPx) ||
              !canonical ||
              Math.abs(r.fromPx[0] - canonical.px[0]) > 0.001 ||
              Math.abs(r.fromPx[1] - canonical.px[1]) > 0.001)))
      if (
        !s ||
        (r.type !== 'parts' && r.type !== 'zones' && !aux) ||
        inconsistent ||
        r.verified !== true ||
        r.sourceHash !== s.hash ||
        s.authority === 'reference' ||
        !finite(r.px) ||
        !valid(r.px, s) ||
        !['measurement', 'projection'].includes(r.mode) ||
        (r.mode === 'projection' && !s.canProject) ||
        (!aux && !canonical)
      ) {
        lost.push(r.id)
        continue
      }
      const key = aux ? 'aux/' + s.id + '/' + r.id : canonical?.key
      if (!key) continue
      const corners = geometry({ box: r.box }, s, true)
      const note = r.note || '',
        label = r.label || canonical?.label || r.id
      const item: Marker = {
        ...r,
        px: r.px,
        key,
        source: s.id,
        original: canonical?.source || s.id,
        side: s.side,
        type: aux ? 'aux' : r.type === 'parts' ? 'parts' : 'zones',
        mm: canonical?.mm || null,
        note,
        label,
        corners,
        term: searchKey([r.id, label, note, canonical?.term].filter(Boolean).join(' ')),
        frame: corners ? bounds(corners) : null,
      }
      if (aux && !s.index.has(key)) independent.push(item)
      put(s, item)
    }
  const primary = new Map([...rows, ...independent].map((r) => [r.key, r]))
  for (const s of photos.values()) {
    for (const row of s.index.values()) {
      s[row.type]++
      if (priority(row.mode) > priority(s.mode)) s.mode = row.mode
      const item = primary.get(row.key)
      if (item) {
        if (!item.views) item.views = []
        item.views.push({ source: s.id, mode: row.mode })
        if (item !== row && row.note) item.term += ' ' + searchKey(row.note)
      }
    }
    s.entries = [...s.index.values()]
  }
  const images = [...photos.values()].sort(
    (a, b) =>
      Number(b.entries.some((q) => q.mode === 'native')) -
        Number(a.entries.some((q) => q.mode === 'native')) ||
      Number(!a.entries.length) - Number(!b.entries.length) ||
      frontSide(a) - frontSide(b) ||
      b.parts - a.parts ||
      b.zones - a.zones,
  )
  return { images, photos, rows, lost, independent, primary }
}
export function focusBox(s: Photo, item: Marker) {
  const [x, y] = item.px,
    a = item.frame,
    portion = a ? 0.19 : 0.32
  const w = Math.min(s.width, Math.max((a?.w || 0) * 1.5, s.width * portion, 14))
  const h = Math.min(s.height, Math.max((a?.h || 0) * 1.5, s.height * portion, 14))
  return { x: x - w / 2, y: y - h / 2, w, h }
}
function contains(poly: XY[], [x, y]: XY) {
  let hit = false
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i],
      q = poly[(i + 1) % poly.length]
    if (!p || !q) continue
    const [a, b] = p,
      [c, d] = q
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) hit = !hit
  }
  return hit
}
export function nearest(rows: Marker[], point: XY | undefined, scale: number, hitRadius = 10) {
  if (!point || !scale) return
  let target: Marker | undefined,
    minimum = Infinity
  for (const q of rows) {
    const delta = Math.hypot(point[0] - q.px[0], point[1] - q.px[1]) * scale
    const rank =
      delta < hitRadius
        ? delta
        : q.corners && q.frame && contains(q.corners, point)
          ? hitRadius + q.frame.w * q.frame.h
          : Infinity
    if (rank < minimum) {
      minimum = rank
      target = q
    }
  }
  return target
}

const colors = { parts: '#6ae7d7', zones: '#ffc16e', aux: '#dbbbff' }
function dot(c: CanvasRenderingContext2D, p: Marker, x: number, y: number, r: number) {
  c.beginPath()
  if (p.type === 'aux') c.rect(x - r, y - r, 2 * r, 2 * r)
  else if (p.type === 'zones') {
    c.moveTo(x, y - r)
    c.lineTo(x + r, y)
    c.lineTo(x, y + r)
    c.lineTo(x - r, y)
    c.closePath()
  } else c.arc(x, y, r, 0, Math.PI * 2)
}
function callout(c: CanvasRenderingContext2D, p: Marker, v: PlaneView, hover: boolean) {
  const [x, y] = v.screen(...p.px)
  if (x < 0 || y < 0 || x > v.w || y > v.h) return
  c.save()
  const color = colors[p.type]
  c.strokeStyle = '#fff'
  c.lineWidth = 1.8
  c.beginPath()
  c.arc(x, y, 10, 0, Math.PI * 2)
  c.stroke()
  c.lineWidth = 1.2
  c.strokeStyle = color
  c.beginPath()
  c.arc(x, y, 13, 0, Math.PI * 2)
  c.stroke()
  if (v.w < 145 || v.h < 96) {
    c.restore()
    return
  }
  c.font = '600 12px Inter, "Microsoft YaHei UI", sans-serif'
  const label = p.label && p.label !== p.id ? p.id + '  ' + p.label : p.id
  const max = Math.min(295, v.w - 30)
  let words = String(label).slice(0, 75)
  while (words && c.measureText(words).width > max - 29) words = words.slice(0, -1)
  if (words !== label) words += '…'
  const width = c.measureText(words).width + 22
  const left = Math.max(9, Math.min(v.w - width - 9, x + width + 26 < v.w ? x + 20 : x - width - 20))
  const top = y > 66 ? y - 53 : y + 23
  c.beginPath()
  c.moveTo(x, y + (top < y ? -13 : 13))
  c.lineTo(x, top + 14)
  c.lineTo(Math.max(left, Math.min(left + width, x)), top + 14)
  c.stroke()
  c.fillStyle = hover ? '#1f3d4c' : '#102532'
  c.beginPath()
  c.roundRect(left, top, width, 28, 6)
  c.fill()
  c.strokeStyle = color
  c.lineWidth = 0.9
  c.stroke()
  c.fillStyle = '#fff'
  c.textBaseline = 'middle'
  c.textAlign = 'left'
  c.fillText(words, left + 11, top + 14)
  c.restore()
}
export function paintAnnotations(
  c: CanvasRenderingContext2D,
  v: PlaneView,
  img: HTMLImageElement | undefined,
  rows: Marker[],
  selected: Marker | undefined,
  hidden: boolean,
) {
  if (!img) return
  c.drawImage(img, 0, 0)
  if (hidden) return
  const over = nearest(rows, v.hover ? v.raw(...v.hover.xy) : undefined, v.s),
    focus = over || selected
  c.save()
  c.setTransform(v.d, 0, 0, v.d, 0, 0)
  const size = Math.min(5, Math.max(2.4, (rows.length > 200 ? 2.55 : 3.5) * Math.min(1.6, Math.sqrt(v.zoom))))
  for (const p of rows) {
    const [x, y] = v.screen(...p.px),
      highlight = p === focus || p === selected,
      color = colors[p.type]
    if (p.corners) {
      c.beginPath()
      for (const [i, pt] of p.corners.entries()) {
        const [x, y] = v.screen(...pt)
        if (i) c.lineTo(x, y)
        else c.moveTo(x, y)
      }
      c.closePath()
      c.lineWidth = highlight ? 2 : 1
      c.strokeStyle = color
      if (p.type === 'zones') c.setLineDash([6, 3])
      c.fillStyle = color + (highlight ? '36' : '0c')
      c.fill()
      c.stroke()
      c.setLineDash([])
    }
    if (x < -8 || y < -8 || x > v.w + 8 || y > v.h + 8) continue
    const r = highlight ? 5 : size
    dot(c, p, x, y, r + (p.type === 'zones' ? 1.1 : 0))
    c.lineWidth = 1.5
    c.strokeStyle = '#091b26'
    c.fillStyle = color
    c.fill()
    c.stroke()
    if (p.mode === 'projection') {
      c.lineWidth = 1
      c.strokeStyle = color
      c.beginPath()
      c.arc(x, y, r + 2.3, 0, Math.PI * 2)
      c.stroke()
    }
  }
  if (focus) callout(c, focus, v, !!over)
  c.restore()
}
