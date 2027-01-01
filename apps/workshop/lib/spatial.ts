// Pure functions shared by the browser editor, node validators and CLI.
import { at } from '../engine/coordinates.ts'
type Pair = [number, number]
type Homography = [number, number, number, number, number, number, number, number, number]
function matrix3(value: number[]): asserts value is Homography {
  if (value.length !== 9) throw Error('配准矩阵维度错误')
}
export interface Rect {
  x: number
  y: number
  w: number
  h: number
  angle?: number
}
export interface ReferencePoint {
  px: number[]
  mm: number[]
  check?: boolean
}
function pair(p: number[]): asserts p is Pair {
  if (p.length < 2) throw Error('坐标不完整')
}
export function dist(a: number[], b: number[]) {
  pair(a)
  pair(b)
  return Math.hypot(a[0] - b[0], a[1] - b[1])
}
export const signed = ([x, y]: Pair, [u, v]: Pair, [s, t]: Pair) => (u - x) * (t - y) - (v - y) * (s - x)
export function project(H: number[], p: number[]): [number, number] {
  pair(p)
  matrix3(H)
  const [x, y] = p,
    w = H[6] * x + H[7] * y + H[8]
  if (!Number.isFinite(w) || Math.abs(w) < 1e-11) throw Error('基准点导致透视变换奇异')
  return [(H[0] * x + H[1] * y + H[2]) / w, (H[3] * x + H[4] * y + H[5]) / w]
}
export function invert(matrix: number[]) {
  matrix3(matrix)
  const [a, b, c, d, e, f, g, h, i] = matrix
  const A = e * i - f * h,
    B = f * g - d * i,
    C = d * h - e * g
  const det = a * A + b * B + c * C
  if (Math.abs(det) < 1e-17) throw Error('配准矩阵不可逆')
  return [
    A,
    c * h - b * i,
    b * f - c * e,
    B,
    a * i - c * g,
    c * d - a * f,
    C,
    b * g - a * h,
    a * e - b * d,
  ].map((u) => u / det)
}
function multiply(a: number[], b: number[]) {
  return Array.from({ length: 9 }, (_, i) => {
    const r = 3 * Math.floor(i / 3),
      c = i % 3
    return at(a, r) * at(b, c) + at(a, r + 1) * at(b, c + 3) + at(a, r + 2) * at(b, c + 6)
  })
}
function normalize(pts: number[][]) {
  const n = pts.length,
    x = pts.reduce((s, p) => s + at(p, 0) / n, 0),
    y = pts.reduce((s, p) => s + at(p, 1) / n, 0)
  const radius = pts.reduce((s, p) => s + dist(p, [x, y]) / n, 0)
  if (radius < 1e-7) throw Error('基准点重合，请重新取点')
  const a = Math.SQRT2 / radius
  return [a, 0, -a * x, 0, a, -a * y, 0, 0, 1]
}
function solve(rows: number[][]) {
  // Normalized DLT with h33 fixed, partial pivot elimination.
  const q = Array.from({ length: 8 }, () => new Float64Array(9))
  for (const row of rows)
    for (const [i, values] of q.entries()) {
      const weight = at(row, i)
      for (let j = 0; j <= 8; j++) values[j] = at(values, j) + weight * at(row, j)
    }
  for (let i = 0; i < 8; i++) {
    let p = i
    for (let j = i + 1; j < 8; j++) if (Math.abs(at(at(q, j), i)) > Math.abs(at(at(q, p), i))) p = j
    const pivot = at(q, p),
      scale = at(pivot, i)
    if (Math.abs(scale) < 1e-9) throw Error('基准点共线或过于集中，请在不同角落选点')
    q[p] = at(q, i)
    q[i] = pivot
    for (let j = i; j <= 8; j++) pivot[j] = at(pivot, j) / scale
    for (const [j, row] of q.entries())
      if (j !== i) {
        const r = at(row, i)
        for (let k = i; k <= 8; k++) row[k] = at(row, k) - at(pivot, k) * r
      }
  }
  return [...q.map((v) => at(v, 8)), 1]
}
export function calibrate(points: ReferencePoint[], side = 'front', width = 1, height = 1) {
  const ref = points.filter((a) => !a.check),
    checks = points.filter((a) => a.check)
  if (ref.length < 4) throw Error('需要至少 4 个基准点')
  if (ref.length > 80 || checks.length > 40) throw Error('请保留不超过 80 个基准点和 40 个检查点')
  for (const [i, p] of points.entries()) {
    if (![...p.px, ...p.mm].every(Number.isFinite)) throw Error('第 ' + (i + 1) + ' 点缺少有效坐标')
    if (points.slice(0, i).some((a) => dist(a.px, p.px) < 0.00001 || dist(a.mm, p.mm) < 0.001))
      throw Error('检查点和基准点不能重复取同一个位置')
  }
  const P = normalize(ref.map((p) => p.px)),
    M = normalize(ref.map((p) => p.mm))
  const rows: number[][] = []
  for (const p of ref) {
    const [x, y] = project(P, p.px),
      [u, v] = project(M, p.mm)
    rows.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  const A = multiply(multiply(invert(M), solve(rows)), P)
  const scale = at(A, 8),
    H = A.map((x) => x / scale)
  const inverse = invert(H)
  const corners = [
    [0, 0],
    [width, 0],
    [width, height],
    [0, height],
  ].map((p) => project(inverse, p))
  const signs = corners.map((p, i) =>
    Math.sign(signed(p, at(corners, (i + 1) % 4), at(corners, (i + 2) % 4))),
  )
  if (signs.some((n) => !n || n !== signs[0])) throw Error('映射出现翻折，请依次选取基准点')
  const mirrored = at(signs, 0) < 0
  const errors = points.map((p) => ({
    mm: dist(project(H, p.px), p.mm),
    px: dist(project(inverse, p.mm), p.px),
    check: p.check,
  }))
  if (![...H, ...inverse, ...errors.map((e) => e.mm)].every(Number.isFinite))
    throw Error('基准点不能确定平面')
  const rms = Math.sqrt(errors.filter((e) => !e.check).reduce((n, e) => n + e.mm ** 2, 0) / ref.length)
  const maxCheck = checks.length ? Math.max(...errors.filter((e) => e.check).map((e) => e.mm)) : null
  const span = (i: 0 | 1) =>
    Math.max(...ref.map((p) => at(p.mm, i))) - Math.min(...ref.map((p) => at(p.mm, i)))
  return {
    H,
    inverse,
    corners,
    errors,
    rms,
    maxCheck,
    mirrored,
    expected: side === 'back',
    coverage: Math.min(span(0) / width, span(1) / height),
  }
}
export function rectCorners({ x, y, w, h, angle = 0 }: Rect) {
  const a = (angle * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  return (
    [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const
  ).map(([u, v]): Pair => [x + (u * w * c - v * h * s) / 2, y + (u * w * s + v * h * c) / 2])
}
export function bounds(points: number[][]) {
  let x = Infinity,
    y = Infinity,
    u = -Infinity,
    v = -Infinity
  for (const p of points) {
    pair(p)
    const [a, b] = p
    x = Math.min(a, x)
    u = Math.max(a, u)
    y = Math.min(b, y)
    v = Math.max(b, v)
  }
  return { x, y, w: u - x, h: v - y }
}
export function orientedBox(pts: number[][]) {
  if (pts.length !== 4) throw Error('方框需要四角坐标')
  for (const point of pts) pair(point)
  const [a, b, c, d] = pts as [Pair, Pair, Pair, Pair]
  return {
    x: (a[0] + b[0] + c[0] + d[0]) / 4,
    y: (a[1] + b[1] + c[1] + d[1]) / 4,
    w: (dist(a, b) + dist(c, d)) / 2,
    h: (dist(b, c) + dist(d, a)) / 2,
    angle: (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI,
  }
}
export function overlap(a: Rect, b: Rect, tolerance = 0) {
  const A = rectCorners(a),
    B = rectCorners(b)
  for (const box of [A, B])
    for (let i = 0; i < 2; i++) {
      const u = at(box, i),
        v = at(box, i + 1),
        len = dist(u, v)
      const dot = (p: [number, number]) =>
        ((p[0] - u[0]) * (v[0] - u[0]) + (p[1] - u[1]) * (v[1] - u[1])) / len
      const a = A.map(dot),
        b = B.map(dot)
      if (Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)) <= tolerance)
        return false
    }
  return true
}
export function inCircle(rect: Rect, hole: { x: number; y: number; r: number }, tolerance = 0) {
  const a = ((rect.angle || 0) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  const dx = hole.x - rect.x,
    dy = hole.y - rect.y
  return (
    Math.hypot(
      Math.max(0, Math.abs(dx * c + dy * s) - rect.w / 2),
      Math.max(0, Math.abs(-dx * s + dy * c) - rect.h / 2),
    ) <
    hole.r - tolerance
  )
}
