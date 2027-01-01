import type { Pair, Evaluation } from '@partscope/fit/types'
// Screen-space dimension witnesses projected from the installed millimetre
// envelope. The far side of a panel never controls whether a line is visible.
import type { Quaternion, PerspectiveCamera, OrthographicCamera } from 'three'
import { bearingDepth } from '@partscope/fit/case-fit'
import { Vector3 } from 'three'
type Dimension = { text: string; color: string; at?: number[]; span?: number[][] }
type DimensionList = (Dimension | null | undefined)[]
type FrameBox = { min: number[]; max: number[] }
export interface Gauge extends FrameBox {
  dims: DimensionList
  seats?: number[][]
  points?: number[][]
  contacts?: FrameBox[]
}
export type GaugeTable = Partial<
  Record<'board' | 'gpu' | 'psu' | 'chassis' | 'cooler' | 'fan' | 'radiator', Gauge>
>
type Project = (...at: number[]) => Pair
export type GaugeFrame = NonNullable<ReturnType<typeof dimensionLines>> & { stroke: string }
export type ScaleDisplay = SVGSVGElement | ((frame: GaugeFrame) => void) | null
const axes = [0, 1, 2] as const
const edges = axes.map((k) =>
  [0, 1, 2, 3, 4, 5, 6, 7].filter((i) => !(i & (1 << k))).map((i): [number, number] => [i, i + (1 << k)]),
)
const round = (n: number) => Math.round(n * 100) / 100
const tone = (value: number) => (value < 0 ? '#ff9177' : value < 0.5 ? '#ffc582' : '#71f2dc')
const centerSize = (center: number[], size: number[]) => ({
  min: center.map((n, i) => n - size[i]! / 2),
  max: center.map((n, i) => n + size[i]! / 2),
})
export function caseGauges(result: Pick<Evaluation, 'v' | 'fit' | 'unplaced'>): GaugeTable {
  const { v, fit } = result,
    reg = fit.case
  if (!reg) return {}
  const h = v.chassis,
    m = reg.metrics
  if (!h?.size || !h.center) return {}
  const spec = (a: number, ceil: number | null, label?: string) => ({
    text: label + ' ' + round(a) + (ceil ? ' / ' + round(ceil) : '') + ' mm',
    color: tone(ceil ? ceil - a : 1),
  })
  const from = (name?: string) => {
    const item = m.find((q) => q.label === name)
    return item && spec(item.used, item.limit, name)
  }
  const data: GaugeTable = {
    chassis: {
      ...centerSize(h.center, h.size),
      dims: h.size.map((n, i) => spec(n, null, ['长', '高', '宽'][i])),
    },
  }
  const b = v.board?.mount
  if (b?.height && b.width && b.thickness && h.mounts?.board && !result.unplaced.has('board')) {
    const [x, y, z] = reg.origin,
      close = reg.traySurface
    const points = (b.holes || []).map(([u, v]): [number, number, number] => [x + u!, y + v!, z])
    data.board = {
      min: [x, y - b.height, z - (bearingDepth(h.mounts.board, b) ?? b.thickness)],
      max: [x + b.width, y, z],
      points,
      seats: (reg.posts && 'points' in reg.posts && reg.posts.points) || h.mounts.board.holes,
      dims: [
        spec(b.width, null, '板宽'),
        spec(b.height, null, '板高'),
        close
          ? {
              at: close.partPoint,
              text: close.part + ' 间隙 ≈ ' + round(close.gap) + ' mm',
              color: tone(close.gap),
            }
          : spec(b.thickness, null, '板厚'),
      ],
    }
  }
  if (reg.gpu && v.gpu?.size) {
    const gpuSize = v.gpu.size
    // An additional card may use the riser or the rear window while the
    // primary GPU sits in a conventional motherboard slot.
    const primary = reg.gpus?.find((unit) => unit.key === 'gpu')
    const seat = primary?.bank === 'direct' ? null : reg.riser || reg.rearDirect
    const dims: DimensionList = seat
      ? seat.axes.map((a, i) => {
          const start = seat.corner
          const end = start.map((n, k) => n + a[k]! * gpuSize[i]!)
          return {
            ...(from(['卡长', '卡高', '卡厚'][i]) ?? spec(gpuSize[i]!, null, ['卡长', '卡高', '卡厚'][i])),
            span: [start, end],
            at: start.map((n, k) => (n + end[k]!) / 2),
          }
        })
      : [from('卡长'), from('卡厚'), from('卡高')]
    data.gpu = { ...reg.gpu, dims }
  }
  if (data.gpu && reg.gpuFeed?.at && reg.gpuFeed.end && reg.gpuFeed.distance != null) {
    const { at, end, distance } = reg.gpuFeed
    data.gpu.dims[1] = {
      at: at.map((n, i) => (n + end[i]!) / 2),
      span: [at, end],
      text: '插座轴线 ' + distance + ' mm',
      color: tone(0),
    }
  }
  if (reg.psu) {
    const k = reg.psu.axes[0].findIndex((n) => Math.abs(n) > 0.99)
    data.psu = {
      ...reg.psu.box,
      dims: reg.psu.size.map((n, i) => (i === k ? from('电源深度') : spec(n, null, '外廓'))),
    }
    if (reg.boardPsuSpan?.[0] && reg.boardPsuSpan[1] && reg.boardPsuGap != null && data.board && k !== 0) {
      const [a, b] = reg.boardPsuSpan
      data.psu.dims[0] = {
        at: a.map((v, i) => (v + b[i]!) / 2),
        span: [a, b],
        text: '板边距 ' + reg.boardPsuGap + ' mm',
        color: tone(reg.boardPsuGap),
      }
    }
  }
  if (reg.cooler) {
    const dims: DimensionList = [null, null, from(v.cooler?.radiator ? '冷头高度' : '风冷高度')]
    const contacts = [...(fit.intersections || []), ...(fit.fixedContact || [])].map((c) => ({
      ...c,
      min: c.min.map((q, i) => reg.origin[i]! + q),
      max: c.max.map((q, i) => reg.origin[i]! + q),
    }))
    // One label per component, with every contact zone still drawn.
    const hosts = new Set<string>()
    for (const c of contacts) {
      if (hosts.size === 2 || hosts.has(c.host)) continue
      const name = c.key === 'extension' ? fit.extension?.name : c.name.split(' · ')[0]
      dims[hosts.size] = {
        at: c.min.map((n, i) => (n + c.max[i]!) / 2),
        text: 'mating' in c && c.mating ? '固定件 · 贴合' : name + ' · 交线',
        color: tone('mating' in c && c.mating ? 3 : -1),
      }
      hosts.add(c.host)
    }
    const sample = fit.coolerMemory?.[0]
    if (v.cooler?.radiator && sample && sample.gap > 0 && sample.span.length >= 2) {
      const span = sample.span.map((point) => point.map((n, i) => reg.origin[i]! + n))
      dims.push({
        at: span[0]!.map((n, i) => (n + span[1]![i]!) / 2),
        span,
        text: sample.id + ' · ' + sample.gap + ' mm',
        color: tone(sample.gap),
      })
    }
    if (fit.extension?.span && fit.extension.span.length >= 2 && fit.extension.coolerGap != null) {
      const span = fit.extension.span.map((point) => point.map((n, i) => reg.origin[i]! + n))
      dims.push({
        at: span[0]!.map((n, i) => (n + span[1]![i]!) / 2),
        span,
        text: '竖卡净距 ' + fit.extension.coolerGap + ' mm',
        color: tone(fit.extension.coolerGap),
      })
    }
    data.cooler = { ...reg.cooler, dims, contacts }
  }
  if (reg.fans.length) {
    const main = reg.fans[0]!,
      depth = main.into.findIndex((n) => Math.abs(n) > 0.99)
    data.fan = { ...main.box, dims: main.extent.map((n, i) => spec(n, null, i === depth ? '厚' : '扇框')) }
  }
  if (reg.loop && !result.unplaced?.has('cooler')) {
    const { box, size, into, along } = reg.loop
    data.radiator = {
      ...box,
      dims: size.map((length, i) =>
        spec(length, null, Math.abs(into[i]!) > 0.99 ? '含扇' : Math.abs(along[i]!) > 0.99 ? '排长' : '排宽'),
      ),
    }
    const close = reg.stockFanGaps?.filter((q) => q.role === 'cooler').sort((a, b) => a.gap - b.gap)[0]
    if (close) {
      const { gap, span } = close
      data.radiator.dims.push({
        at: span[0]!.map((v, i) => (v + span[1]![i]!) / 2),
        ...(gap > 0 ? { span } : {}),
        text: gap > 0 ? '原装扇净距 ' + round(gap) + ' mm' : '原装扇 · 接触',
        color: tone(gap === 0 ? -1 : gap),
      })
    }
  } else if (reg.stack) {
    const { box, bank, depth, sample } = reg.stack
    data.radiator = {
      min: box.min,
      max: [box.max[0], box.max[1], bank.max[2]],
      dims: [spec(sample.size[0], null, '全长'), spec(sample.size[1], null, '宽'), spec(depth, null, '含扇')],
    }
  }
  return data
}
// Choose a silhouette edge per axis, ordered by projected distance from
// the centre. Occluded axes disappear head-on. Slide text away from previous
// labels and the viewport edges while keeping leaders on the same segment.
export function dimensionLines(gauge: Gauge | undefined, project: Project, w: number, h: number) {
  if (!gauge || !w || !h) return
  const p = Array.from({ length: 8 }, (_, k) =>
    project(...axes.map((i) => gauge[k & (1 << i) ? 'max' : 'min'][i]!)),
  )
  const cx = (p[0]![0] + p[7]![0]) / 2,
    cy = (p[0]![1] + p[7]![1]) / 2
  const used: { x: number; y: number; width: number }[] = []
  const labels = gauge.dims.map((dim, k) => {
    if (!dim) return null
    const width = dim.text.length * 6.7 + 29 + (dim.text.match(/\P{ASCII}/gu)?.length || 0) * 4.6,
      height = 24
    if (dim.at) {
      const [sx, sy] = project(...dim.at)
      if (sx < 0 || sx > w || sy < 0 || sy > h) return null
      const x = Math.max(
        width / 2 + 6,
        Math.min(w - width / 2 - 6, sx + (sx < w / 2 ? 1 : -1) * (width / 2 + 30)),
      )
      const y = [44, -44, 78, -78, 0]
        .map((d) => sy + d)
        .find(
          (y) =>
            y >= 24 &&
            y < h - 30 &&
            !used.some(
              (u) => Math.abs(u.x - x) < (width + u.width) / 2 + 7 && Math.abs(u.y - y) < height + 6,
            ),
        )
      if (y === undefined) return null
      let witness = 'M' + (sx - 5) + ',' + sy + 'a5,5 0 1 1 10,0a5,5 0 1 1 -10,0'
      if (dim.span?.[0] && dim.span[1]) {
        const [x1, y1] = project(...dim.span[0]!),
          [x2, y2] = project(...dim.span[1]!)
        const dx = x2 - x1,
          dy = y2 - y1,
          len = Math.hypot(dx, dy)
        if (len < 4) return null
        const tick = (px: number, py: number) =>
          'M' +
          (px - (6 * dy) / len) +
          ',' +
          (py + (6 * dx) / len) +
          'l' +
          (12 * dy) / len +
          ',' +
          (-12 * dx) / len
        witness = 'M' + x1 + ',' + y1 + 'L' + x2 + ',' + y2 + tick(x1, y1) + tick(x2, y2)
      }
      used.push({ x, y, width })
      return { ...dim, width, height, x, y, d: witness + 'M' + sx + ',' + sy + 'L' + x + ',' + y }
    }
    const candidates: (Dimension & {
      x: number
      y: number
      width: number
      height: number
      score: number
      d: string
    })[] = []
    for (const [a, b] of edges[k] ?? []) {
      const [x, y] = p[a]!,
        [x2, y2] = p[b]!,
        dx = x2 - x,
        dy = y2 - y,
        len = Math.hypot(dx, dy)
      if (len < 12) continue
      const mx = (x + x2) / 2,
        my = (y + y2) / 2,
        off = ((mx - cx) * dy - (my - cy) * dx) / len
      const nx = (Math.sign(off) * dy) / len,
        ny = (-Math.sign(off) * dx) / len
      const ax = x + nx * 16,
        ay = y + ny * 16,
        bx = x2 + nx * 16,
        by = y2 + ny * 16
      for (const t of [0.5, 0.28, 0.72]) {
        const px = ax + dx * t,
          py = ay + dy * t
        const rx = px + nx * (18 + (Math.abs(nx) * width) / 2),
          ry = py + ny * 21
        const tx = Math.max(8 + width / 2, Math.min(w - width / 2 - 8, rx)),
          ty = Math.max(24, Math.min(h - 33, ry))
        if (
          used.some((u) => Math.abs(u.x - tx) < (u.width + width) / 2 + 7 && Math.abs(u.y - ty) < height + 6)
        )
          continue
        const d =
          'M' +
          x +
          ',' +
          y +
          'L' +
          (ax + nx * 4) +
          ',' +
          (ay + ny * 4) +
          'M' +
          x2 +
          ',' +
          y2 +
          'L' +
          (bx + nx * 4) +
          ',' +
          (by + ny * 4) +
          'M' +
          ax +
          ',' +
          ay +
          'L' +
          bx +
          ',' +
          by +
          'M' +
          px +
          ',' +
          py +
          'L' +
          tx +
          ',' +
          ty
        const score =
          Math.abs(off) -
          Math.abs(t - 0.5) * 48 -
          Math.hypot(tx - rx, ty - ry) * 3 -
          (ty < 110 ? 140 : 0) -
          (ty > h - 68 ? 80 : 0)
        candidates.push({ score, x: tx, y: ty, width, height, d, ...dim })
      }
    }
    const best = candidates.sort((a, b) => b.score - a.score)[0]
    if (best) used.push(best)
    return best
  })
  const contour = edges
    .flat()
    .map(([a, b]: [number, number]) => 'M' + p[a]![0] + ',' + p[a]![1] + 'L' + p[b]![0] + ',' + p[b]![1])
    .join('')
  const circles = (arr: number[][] | undefined, r: number) =>
    (arr || [])
      .map((pt) => {
        const [x, y] = project(...pt)
        return (
          'M' +
          (x - r) +
          ',' +
          y +
          'a' +
          r +
          ',' +
          r +
          ' 0 1 0 ' +
          2 * r +
          ',0a' +
          r +
          ',' +
          r +
          ' 0 1 0 ' +
          -2 * r +
          ',0'
        )
      })
      .join('')
  const contacts = (gauge.contacts || [])
    .map((box) => {
      const pts = Array.from({ length: 8 }, (_, k) =>
        project(...axes.map((i) => box[k & (1 << i) ? 'max' : 'min'][i]!)),
      )
      return edges
        .flat()
        .map(([a, b]: [number, number]) => 'M' + pts[a]!.join(',') + 'L' + pts[b]!.join(','))
        .join('')
    })
    .join('')
  return { labels, contour, contacts, holes: circles(gauge.points, 4), seats: circles(gauge.seats, 7) }
}
export function projectGauge(
  svg: ScaleDisplay | undefined,
  gauge: Gauge | undefined,
  camera: PerspectiveCamera | OrthographicCamera,
  w: number,
  h: number,
  scale = 1,
  rotation: Quaternion,
) {
  if (!svg || !gauge) return
  const lines = dimensionLines(
    gauge,
    (x, y, z) => {
      const v = new Vector3(x, y, z)
      if (rotation) v.applyQuaternion(rotation)
      v.multiplyScalar(scale).project(camera)
      return [((v.x + 1) * w) / 2, ((1 - v.y) * h) / 2]
    },
    w,
    h,
  )
  if (!lines) return
  const stroke = gauge.dims.some((d) => d?.color === tone(-1)) ? tone(-1) : tone(1)
  if (typeof svg === 'function') svg({ ...lines, stroke })
  else applyGauge(svg, { ...lines, stroke })
}
export function applyGauge(
  svg: SVGSVGElement | null,
  { labels, contour, contacts, holes, seats, stroke }: GaugeFrame,
) {
  if (!svg) return
  svg.firstElementChild?.setAttribute('d', contour)
  svg.querySelector('.rigClash')?.setAttribute('d', contacts || '')
  svg.querySelector('.mountHoles')?.setAttribute('d', holes)
  svg.querySelector('.mountSeats')?.setAttribute('d', seats)
  svg.firstElementChild?.setAttribute('stroke', stroke)
  const extra = svg.children[4]
  if (extra?.localName === 'g' && labels.length < 4) extra.setAttribute('display', 'none')
  labels.forEach((row, i) => {
    const group = svg.children[i + 1]
    if (!group) return
    if (row) group.removeAttribute('display')
    else group.setAttribute('display', 'none')
    if (!row) return
    group.setAttribute('color', row.color)
    const [line, box, text] = group.children
    if (!line || !box || !text) return
    line.setAttribute('d', row.d)
    box.setAttribute('width', String(row.width))
    box.setAttribute('x', String(row.x - row.width / 2))
    box.setAttribute('y', String(row.y - row.height / 2))
    text.setAttribute('x', String(row.x))
    text.setAttribute('y', String(row.y))
    if (text.textContent !== row.text) text.textContent = row.text
  })
}
