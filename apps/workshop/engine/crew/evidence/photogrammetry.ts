import type { XY, Vector } from '../../project-types.ts'
// A read-only size estimate from a near-orthogonal front and independent
// inclined views. Intrinsics: centred principal point and square pixels.
// No silhouette inference, image mutation or automatic registration.
import { calibrate, dist, project } from '../../../lib/spatial.ts'
import { need, round } from '../../util.ts'
type Ray = [XY, XY]
type InputView = { size: number[]; match: number[][][]; rays: number[][][] }
const isPoint = (p: number[]): p is XY => p.length === 2 && p.every(Number.isFinite)
function segment(points: number[][]): Ray {
  const [p, q] = points
  need(p && q && isPoint(p) && isPoint(q) && points.length === 2, 'Expected two image coordinates')
  return [p, q]
}
const sub = ([x, y]: XY, [a, b]: XY): XY => [x - a, y - b]
const dot = (a: XY | Vector, b: XY | Vector) => a[0] * b[0] + a[1] * b[1] + (a[2] ?? 0) * (b[2] ?? 0)
function unit([x, y, z]: Vector): Vector {
  const n = Math.hypot(x, y, z)
  return [x / n, y / n, z / n]
}
const cross = ([x, y, z]: Vector, [a, b, c]: Vector): Vector => [y * c - z * b, z * a - x * c, x * b - y * a]
const avg = (a: number[]) => a.reduce((v, w) => v + w, 0) / a.length

function measure({ size, match, rays }: InputView, pitch: number, W: number, H: number, origin: XY) {
  need(isPoint(size), 'Expected the image dimensions')
  const center: XY = [size[0] * 0.5, size[1] * 0.5]
  const points = match.map(segment).map(([face, px]) => ({ px, mm: sub(face, origin).map((x) => x * pitch) }))
  const { inverse, H: back, mirrored, errors, coverage } = calibrate(points, 'front', W, H)
  need(inverse.length === 9 && inverse.every(Number.isFinite), 'Invalid inverse matrix')
  const h = inverse as [number, number, number, number, number, number, number, number, number]
  need(!mirrored && coverage >= 0.32, '请在两个方向取足够分散的同面基准，不要镜像')
  const a: [number, number] = [h[0] - center[0] * h[6], h[3] - center[1] * h[6]],
    b: [number, number] = [h[1] - center[0] * h[7], h[4] - center[1] * h[7]]
  const up: [number, number] = [dot(a, a) - dot(b, b), 2 * dot(a, b)],
    down: [number, number] = [h[6] ** 2 - h[7] ** 2, 2 * h[6] * h[7]]
  const f2 = -dot(up, down) / dot(down, down)
  const small = Math.hypot(h[6] * W, h[7] * H) / Math.abs(h[8]) < 0.008
  // A near-affine view with vanishing points at infinity cannot determine f.
  // Recover its orthographic projection via the singular values instead.
  const affine = () => {
    const X = a[0] ** 2 + b[0] ** 2,
      Y = a[1] ** 2 + b[1] ** 2,
      T = dot([a[0], b[0]], [a[1], b[1]])
    const delta = Math.hypot(X - Y, 2 * T),
      max = (X + Y + delta) / 2
    need(delta > 0.08 * max, '斜视角太小，端面不可量取')
    const [nx, ny] = max - X > max - Y ? [max - X, -T] : [-T, max - Y],
      scale = Math.hypot(nx, ny)
    const n: XY = [nx / scale, ny / scale]
    return ([p, q]: Ray) => {
      const r = sub(q, p),
        along = dot(n, r)
      return {
        depth: Math.abs(along * h[8]) / Math.sqrt(delta),
        offset: Math.hypot(...sub(r, [n[0] * along, n[1] * along])),
      }
    }
  }
  let gauge: ReturnType<typeof affine>,
    fit = 0,
    f = 0
  if (small) gauge = affine()
  else {
    need(f2 > 0, '同名点不能恢复正交平面，请换用同一块平面上的边角')
    f = Math.sqrt(f2)
    const u: Vector = [...a, f * h[6]],
      v: Vector = [...b, f * h[7]],
      len = (Math.hypot(...u) + Math.hypot(...v)) / 2
    const n = unit(cross(u, v))
    fit = Math.hypot(dot(unit(u), unit(v)), (Math.hypot(...u) - Math.hypot(...v)) / len)
    need(Math.abs(n[2]) < 0.965 && Math.abs(n[2]) > 0.09, '斜视角不足或接近侧视')
    gauge = ([p, q]: Ray) => {
      const [x, y] = project(back, p)
      const w = (h[6] * x + h[7] * y + h[8]) / len
      const dir: XY = [n[0] - ((q[0] - center[0]) * n[2]) / f, n[1] - ((q[1] - center[1]) * n[2]) / f]
      const r = sub(q, p),
        d = (w * dot(r, dir)) / dot(dir, dir)
      return { depth: d, offset: Math.hypot(...sub(r, [(dir[0] * d) / w, (dir[1] * d) / w])) }
    }
  }
  const samples = rays.map(segment).map((ray) => ({ ...gauge(ray), length: dist(...ray) }))
  const residual = Math.max(...errors.map((x) => x.px))
  const depth = avg(samples.map((r) => r.depth))
  const usable =
    samples.every((r) => r.depth > 0 && r.offset < Math.max(3.5, r.length * 0.1) && r.length >= 18) &&
    fit < 0.07 &&
    residual < Math.max(3, Math.max(...size) * 0.0045)
  return {
    method: small ? 'parallel' : 'perspective',
    usable,
    depth: round(depth, 2),
    focalPx: f ? round(f) : null,
    metricError: round(fit, 4),
    maxResidualPx: round(residual, 2),
    rays: samples.map((x) => ({ depth: round(x.depth, 2), missPx: round(x.offset, 2) })),
  }
}

export function projectedEnvelope({
  reference,
  span,
  outline,
  views,
}: {
  reference: number
  span: number[][]
  outline: number[][]
  views: InputView[]
}) {
  const [origin, corner] = segment(outline)
  const pixels = dist(...segment(span)),
    pitch = reference / pixels,
    extent = sub(corner, origin)
  const width = extent[0] * pitch,
    height = extent[1] * pitch
  need(
    pixels >= 180 && width > 0 && height > 0 && pixels >= 0.35 * Math.max(...extent),
    '标尺跨度太小，或外框方向不正确',
  )
  const checks = views.map((v) => measure(v, pitch, width, height, origin))
  const depths = checks.flatMap((v) => v.rays.map((r) => r.depth))
  const middle = avg(depths),
    spread = Math.max(...depths) - Math.min(...depths)
  const ok = checks.length >= 2 && checks.every((v) => v.usable) && spread <= Math.max(0.45, middle * 0.15)
  return {
    width: round(width, 2),
    height: round(height, 2),
    mmPerPx: round(pitch, 6),
    checks,
    depth: ok ? round(middle, 1) : null,
    spread: round(spread, 2),
    consistent: ok,
    note: '仅为正投影与斜视图一致性估算。须确认正面无透视，匹配点共面，端面线段垂直于该面，未遗漏突出件。跨度差不是制造公差。不能充当独立配准检查点、厚度实测或内部依据。',
  }
}
