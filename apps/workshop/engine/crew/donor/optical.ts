import { at } from '../../coordinates.ts'
import type { XY } from '../../project-types.ts'
import type { Marks, SourceRecord } from './types.ts'
// The operator supplies approximate native pixels; local subpixel edge
// searches re-find the drilled circles, latch seats and notch. No auto-
// detection result is copied into the input for another order or photo.
import sharp from 'sharp'
import { need, round } from '../../util.ts'
import { dist } from '../../../lib/spatial.ts'
const avg = (a: number[]) => a.reduce((s, n) => s + n, 0) / a.length
const range = (n: number, start = 0, delta = 1) => Array.from({ length: n }, (_, i) => start + i * delta)
const roundPx = ([x, y]: XY): XY => [round(x, 3), round(y, 3)]
const mapPair = <T, U>(items: [T, T], f: (item: T, index: number) => U): [U, U] => [
  f(items[0], 0),
  f(items[1], 1),
]
const quality = (a: number[], n: number) =>
  at(
    [...a].sort((x, y) => x - y),
    Math.round((a.length - 1) * n),
  )
function local(a: XY, b: XY) {
  const dx = (b[0] - a[0]) / 129.85,
    dy = (b[1] - a[1]) / 129.85
  const scale = Math.hypot(dx, dy)
  return {
    scale,
    shift: (p: XY, x: number, y: number): XY => [p[0] + dx * x + dy * y, p[1] + dy * x - dx * y],
    point: (x: number, y: number): XY => [
      a[0] + (x - 1.75) * dx + (y - 2.25) * dy,
      a[1] + (x - 1.75) * dy - (y - 2.25) * dx,
    ],
  }
}
function peak(seed: XY, extent: number, score: (p: XY) => number) {
  seed = [Math.round(seed[0]), Math.round(seed[1])]
  let best = { score: -Infinity, px: seed }
  for (let x = -extent; x <= extent; x++)
    for (let y = -extent; y <= extent; y++) {
      const p: XY = [seed[0] + x, seed[1] + y],
        s = score(p)
      if (s > best.score) best = { px: p, score: s }
    }
  const initial = best.px
  for (let x = -4; x <= 4; x++)
    for (let y = -4; y <= 4; y++) {
      const p: XY = [initial[0] + x / 4, initial[1] + y / 4],
        s = score(p)
      if (s > best.score) best = { px: p, score: s }
    }
  return { px: roundPx(best.px), contrast: round(best.score, 2) }
}
export async function photograph(
  bytes: Buffer,
  record: Pick<SourceRecord, 'width' | 'height' | 'role'>,
  marks: Marks,
) {
  const { width: w, height: h } = record
  const { data, info } = await sharp(bytes, { limitInputPixels: 16000000, failOn: 'error' })
    .toColourspace('srgb')
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  need(info.width === w && info.height === h && info.channels === 3, '配准图像像素基准已变')
  const Y = new Float32Array(w * h),
    G = new Float32Array(w * h)
  for (let j = 0; j < w * h; j++) {
    const r = at(data, j * 3),
      g = at(data, j * 3 + 1),
      b = at(data, j * 3 + 2)
    Y[j] = (r + 2 * g + b) * 0.25
    G[j] = g + (r - b) * 0.5
  }
  const light = ([x, y]: XY) => {
    if (x < 0 || y < 0 || x >= w - 1 || y >= h - 1) return 0
    const i = Math.floor(x),
      j = Math.floor(y),
      p = i + j * w,
      u = x - i,
      v = y - j
    return (
      (1 - v) * (at(Y, p) * (1 - u) + at(Y, p + 1) * u) + v * (at(Y, p + w) * (1 - u) + at(Y, p + w + 1) * u)
    )
  }
  const colour = ([x, y]: XY) =>
    x < 0 || y < 0 || x >= w - 1 || y >= h - 1 ? 0 : at(G, Math.round(y) * w + Math.round(x))
  const flat = record.role === 'edge-only',
    basis = local(...marks.holes)
  const { scale, shift } = basis
  need(
    scale >= 7 && scale <= 20 && marks.holes[1][0] - marks.holes[0][0] > w * 0.7,
    '两端圆孔应从原图左到右输入，检查像素原点和显示倍率',
  )
  for (const p of [...marks.upper, ...marks.lower, ...marks.holes, marks.key])
    need(p[0] >= 0 && p[0] < w && p[1] >= 0 && p[1] < h, '实测点超出原片')
  const directions = range(36).map<XY>((v) => [Math.cos((v * Math.PI) / 18), Math.sin((v * Math.PI) / 18)])
  const holes = mapPair(marks.holes, (hole, j) => {
    const obs = peak(hole, Math.ceil(0.68 * scale), (p) => {
      const edges = directions.map(([x, y]: [number, number]) => {
        const at = (r: number) => light(shift(p, x * r, y * r))
        return flat ? at(0.46) - at(0.92) : at(0.798) - 0.5 * at(0.4) - 0.5 * at(1.16)
      })
      return avg(edges.map((s) => Math.max(-65, Math.min(s, flat ? 150 : 55))))
    })
    need(
      obs.contrast > (flat ? 55 : 10) && dist(obs.px, hole) < scale * 0.76,
      '未在金手指' + (j ? '右' : '左') + '端找到独立圆孔，请放大确认孔心',
    )
    return obs
  })
  const frame = local(holes[0].px, holes[1].px)
  const span = Math.ceil(0.8 * scale)
  const latch = (seed: XY, j: number) => {
    const obs = peak(seed, span, (p) => {
      const at = (x: number, y: number) => light(frame.shift(p, x * (j ? 1 : -1), y))
      const terms: number[] = []
      for (const x of [0.8, 0.99, 1.2, 1.44, 1.7])
        for (const sign of [-1, 1]) {
          const rim = (y: number) => at(x, y * sign)
          terms.push(flat ? rim(1.32) - rim(1.68) : rim(1.5) - 0.5 * rim(1.12) - 0.5 * rim(1.9))
        }
      for (const y of [-0.8, -0.55, -0.25, 0, 0.25, 0.55, 0.8])
        terms.push(flat ? at(0.14, y) - at(-0.14, y) : at(0, y) - 0.5 * at(0.37, y) - 0.5 * at(-0.37, y))
      return avg(terms)
    })
    need(
      obs.contrast > (flat ? 70 : 10) && dist(obs.px, seed) < scale * 0.94,
      '未核实卡扣让位处的凹槽内沿，请复查坐标 ' + seed.join(','),
    )
    return obs
  }
  const upper = mapPair(marks.upper, latch),
    lower = mapPair(marks.lower, latch)
  const { point } = frame
  // A through key may be dark on either a white or black bench. Locate
  // its two visible rims, not the background, and measure only the
  // horizontal datum here. The vertical crown may lie under the cover.
  const axis = point(0, 1.58),
    next = point(1, 1.58)
  const middle = (marks.key[0] - axis[0]) / (next[0] - axis[0])
  const rim = (x: number) => avg(range(13, 1.17, 0.068).map((y) => light(point(x, y))))
  const search = at(
    range(91, Math.round(middle * 50) / 50 - 0.9, 0.02)
      .map((x) => ({
        x,
        score: Math.min(rim(x - 0.75), rim(x + 0.75)) - avg([rim(x - 0.35), rim(x), rim(x + 0.35)]),
      }))
      .sort((a, b) => b.score - a.score),
    0,
  )
  const walls = mapPair(
    [-1, 1],
    (s) =>
      at(
        range(31, 0.6, 0.01)
          .map((dx) => ({ x: search.x + dx * s, v: rim(search.x + dx * s) }))
          .sort((a, b) => b.v - a.v),
        0,
      ).x,
  )
  const key = {
    px: roundPx(point(avg(walls), 1.58)),
    contrast: round(search.score, 2),
    walls: mapPair(walls, (x) => roundPx(point(x, 1.58))),
  }
  need(
    key.contrast > 12 && dist(key.px, marks.key) < scale * 1.18,
    '未见独立的防呆槽两侧光学边缘，请在金手指高度中间量取槽中心',
  )
  const series = range(5129, 2.55, 0.025).map((x) => ({
    x,
    c: avg(range(11, 1.1, 0.1).map((y) => colour(point(x, y)))),
  }))
  const values = series.map((s) => s.c),
    threshold = quality(values, 0.27)
  need(quality(values, 0.8) - quality(values, 0.1) > 65, '原图触点与绝缘间隔对比度不足')
  const runs: { l: number; r: number }[] = []
  let current: null | { l: number; r: number } = null
  for (const { x, c } of series) {
    if (c < threshold) {
      current = null
      continue
    }
    if (!current) {
      current = { l: x, r: x }
      runs.push(current)
    }
    current.r = x
  }
  const pads = runs
    .filter((v) => v.r - v.l > 0.25)
    .map(({ l, r }) => {
      const x = 0.5 * (l + r)
      let y = 1.72
      // Find the leading edge travelling up the centre of each contact.
      // Do not continue into detached metallic covers higher on the module.
      while (y < 3.45 && colour(point(x, y)) > threshold * 0.75) y += 0.025
      return { x: round(x, 5), width: round(r - l + 0.025, 4), px: roundPx(point(x, y - 0.0125)) }
    })
  return { holes, upper, lower, key, pads, threshold: round(threshold, 4), scale: round(frame.scale, 4) }
}
