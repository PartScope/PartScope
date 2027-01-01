import { at } from '../coordinates.ts'
// Conservative separation of concave solids and aperture assemblies.
// Clip their actual indexed triangles against rectangular columns. Within
// each column every point of the solid is between the surface extrema,
// including pairs where one object is entirely inside another. Never infer
// clearance from centre samples, winding order or lack of face crossings.
import type { Piece } from './clearance.ts'
const dims = ['x', 'y', 'z'] as const,
  caps = ['X', 'Y', 'Z'] as const,
  margin = 1e-7
const a = new Float64Array(36),
  b = new Float64Array(36)
function clip(p: Float64Array, n: number, q: Float64Array, axis: number, lower: number, sign: number) {
  if (!n) return 0
  let count = 0,
    j = n - 3,
    r = (at(p, j + axis) - lower) * sign
  for (let i = 0; i < n; i += 3) {
    const s = (at(p, i + axis) - lower) * sign
    if (s < 0 !== r < 0) {
      const t = r / (r - s)
      q[count++] = at(p, j) + t * (at(p, i) - at(p, j))
      q[count++] = at(p, j + 1) + t * (at(p, i + 1) - at(p, j + 1))
      q[count++] = at(p, j + 2) + t * (at(p, i + 2) - at(p, j + 2))
    }
    if (s >= 0) {
      q[count++] = at(p, i)
      q[count++] = at(p, i + 1)
      q[count++] = at(p, i + 2)
    }
    r = s
    j = i
  }
  return count
}
function extent(
  v: Piece,
  faces: number[] | null,
  u: number,
  w: number,
  h: number,
  x: number,
  y: number,
  X: number,
  Y: number,
) {
  const { position: p, index } = v.primitive
  let low = Infinity,
    high = -Infinity
  const kept: number[] = []
  const len = faces ? faces.length : v.right - v.left
  x -= margin
  y -= margin
  X += margin
  Y += margin
  for (let k = 0; k < len; k += faces ? 1 : 3) {
    const i = faces ? at(faces, k) : v.left + k
    const s = 3 * at(index, i),
      t = 3 * at(index, i + 1),
      r = 3 * at(index, i + 2)
    const x1 = 1e3 * at(p, s + u),
      x2 = 1e3 * at(p, t + u),
      x3 = 1e3 * at(p, r + u)
    if ((x1 < x && x2 < x && x3 < x) || (x1 > X && x2 > X && x3 > X)) continue
    const y1 = 1e3 * at(p, s + w),
      y2 = 1e3 * at(p, t + w),
      y3 = 1e3 * at(p, r + w)
    if ((y1 < y && y2 < y && y3 < y) || (y1 > Y && y2 > Y && y3 > Y)) continue
    a[0] = x1
    a[3] = x2
    a[6] = x3
    a[1] = y1
    a[4] = y2
    a[7] = y3
    a[2] = 1e3 * at(p, s + h)
    a[5] = 1e3 * at(p, t + h)
    a[8] = 1e3 * at(p, r + h)
    let n = clip(a, 9, b, 0, x, 1)
    n = clip(b, n, a, 0, X, -1)
    n = clip(a, n, b, 1, y, 1)
    n = clip(b, n, a, 1, Y, -1)
    if (!n) continue
    kept.push(i)
    for (let v = 2; v < n; v += 3) {
      low = Math.min(low, at(a, v))
      high = Math.max(high, at(a, v))
    }
  }
  return { kept, low, high }
}
function axisSeparated(l: Piece, r: Piece, t: number, h: number) {
  const u = (h + 1) % 3,
    w = (h + 2) % 3
  const x = Math.max(l[at(dims, u)], r[at(dims, u)]),
    y = Math.max(l[at(dims, w)], r[at(dims, w)])
  const X = Math.min(l[at(caps, u)], r[at(caps, u)]),
    Y = Math.min(l[at(caps, w)], r[at(caps, w)])
  // Budget limits only leave additional cases for review. There is no
  // tolerance inflation in the projected surface test.
  let cells = 0
  function visit(
    x: number,
    y: number,
    X: number,
    Y: number,
    aa: number[] | null,
    bb: number[] | null,
    depth: number,
  ): boolean {
    if (++cells > 6000) return false
    const p = extent(l, aa, u, w, h, x, y, X, Y)
    if (!p.kept.length) return true
    const q = extent(r, bb, u, w, h, x, y, X, Y)
    if (!q.kept.length || p.high <= q.low + t - margin || q.high <= p.low + t - margin) return true
    if (depth >= 30 || (X - x <= 0.01 && Y - y <= 0.01)) return false
    const m = (x + X) / 2,
      n = (y + Y) / 2
    return X - x >= Y - y
      ? visit(x, y, m, Y, p.kept, q.kept, depth + 1) && visit(m, y, X, Y, p.kept, q.kept, depth + 1)
      : visit(x, y, X, n, p.kept, q.kept, depth + 1) && visit(x, n, X, Y, p.kept, q.kept, depth + 1)
  }
  return visit(x, y, X, Y, null, null, 0)
}
export function projectedApart(a: Piece, b: Piece, t: number) {
  return (
    concentric(a, b) || axisSeparated(a, b, t, 2) || axisSeparated(a, b, t, 1) || axisSeparated(a, b, t, 0)
  )
}

// An annular press fit needs a radial separating axis. A vertices-only
// minimum would overestimate a through bore; also inspect the closest point
// on every edge and guard against the centre being inside a projected face.
function radial(a: Piece, x: number, y: number): [number, number] {
  const { position: p, index } = a.primitive
  let min = Infinity,
    max = 0
  function edge(u: number, v: number, s: number, t: number) {
    const X = s - u,
      Y = t - v,
      w = Math.max(0, Math.min(1, -(X * u + Y * v) / (X * X + Y * Y || 1)))
    return (u + X * w) ** 2 + (v + Y * w) ** 2
  }
  for (let i = a.left; i < a.right; i += 3) {
    const u = 3 * at(index, i),
      v = 3 * at(index, i + 1),
      w = 3 * at(index, i + 2)
    const X = at(p, u) * 1e3 - x,
      Y = at(p, u + 1) * 1e3 - y,
      A = at(p, v) * 1e3 - x,
      B = at(p, v + 1) * 1e3 - y,
      C = at(p, w) * 1e3 - x,
      D = at(p, w + 1) * 1e3 - y
    max = Math.max(max, X * X + Y * Y, A * A + B * B, C * C + D * D)
    if (min > 0) {
      const ab = X * B - Y * A,
        bc = A * D - B * C,
        ca = C * Y - D * X
      if ((ab > 0 && bc > 0 && ca > 0) || (ab < 0 && bc < 0 && ca < 0)) min = 0
      else min = Math.min(min, edge(X, Y, A, B), edge(A, B, C, D), edge(C, D, X, Y))
    }
  }
  return [Math.sqrt(min), Math.sqrt(max)]
}
function concentric(a: Piece, b: Piece) {
  if (Math.abs(a.x + a.X - b.x - b.X) > 0.05 || Math.abs(a.y + a.Y - b.y - b.Y) > 0.05) return false
  const x = (a.x + a.X) * 0.5,
    y = (a.y + a.Y) * 0.5
  const [lo, hi] = radial(a, x, y),
    [l, h] = radial(b, x, y)
  return lo > h + 0.00002 || l > hi + 0.00002
}

export function outsideColumn(b: Piece, point: number[], eps: number) {
  for (const h of [2, 1, 0]) {
    const u = (h + 1) % 3,
      w = (h + 2) % 3
    const p = at(point, u),
      q = at(point, w)
    const z = extent(b, null, u, w, h, p - eps, q - eps, p + eps, q + eps)
    if (z.low > at(point, h) + eps || z.high < at(point, h) - eps) return true
  }
  return false
}
