import { triangle, sample, checked } from '../mesh.ts'
import type { XY } from '../../project-types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
import { Shape, Path, ExtrudeGeometry, BufferGeometry, Float32BufferAttribute, Color } from 'three'
import { toCreasedNormals, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'

export const pi = Math.PI,
  rad = pi / 180,
  TAU = 2 * pi
export function xy(a: number, r: number): [number, number] {
  return [Math.cos(a) * r, Math.sin(a) * r]
}
export const turn = ([x, y]: readonly [number, number], a: number): [number, number] => [
  x * Math.cos(a) - y * Math.sin(a),
  x * Math.sin(a) + y * Math.cos(a),
]
export const circlePath = (x: number, y: number, r: number) => new Path().absarc(x, y, r, 0, TAU, true)
export function fillet(points: number[][], def?: number, cls?: typeof Shape): Shape
export function fillet(points: number[][], def: number, cls: typeof Path): Path
export function fillet(points: number[][], def = 0.15, cls: typeof Path = Shape) {
  const shape = new cls(),
    n = points.length
  let first = true
  for (let i = 0; i < n; i++) {
    const row = checked(points[i]),
      x = sample(row, 0),
      y = sample(row, 1),
      r = row[2] ?? def
    const edge = (point: number[]): XY => {
      const u = sample(point, 0),
        v = sample(point, 1)
      const t = Math.min(0.492, r / Math.hypot(u - x, v - y))
      return [x + (u - x) * t, y + (v - y) * t]
    }
    const start = edge(checked(points[(i + n - 1) % n])),
      end = edge(checked(points[(i + 1) % n]))
    if (first) shape.moveTo(...start)
    else shape.lineTo(...start)
    first = false
    if (r > 0) shape.quadraticCurveTo(x, y, ...end)
  }
  shape.closePath()
  return shape
}
export const paint = (hex: string, rough: number, metal = 0): SurfaceStyle => [
  new Color(hex).toArray(),
  metal,
  rough,
]
export function indexed(p: number[], indices: number[], smooth: boolean) {
  const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(p, 3)).setIndex(indices)
  if (smooth) {
    g.computeVertexNormals()
    return g
  }
  const h = toCreasedNormals(g, 0.73)
  g.dispose()
  return h
}
// Repeated profiles in the mould remain a single material batch in the GLB.
export function dieTool(styles: Record<string, SurfaceStyle>) {
  const { add, write } = solids()
  const push = (id: string, g: BufferGeometry) => {
    need(styles[id], '风扇工艺缺少材质 ' + id)
    const m = g.index ? g : mergeVertices(g, 0.000001)
    if (g !== m) g.dispose()
    // ExtrudeGeometry may emit zero-area triangles at exact tangent points.
    add(id, m, styles[id], ([a, b, c], v) => {
      if (a === b || a === c || b === c) return false
      const [ax, ay, az] = triangle(v, a * 3),
        [bx, by, bz] = triangle(v, b * 3),
        [cx, cy, cz] = triangle(v, c * 3)
      const x = bx - ax,
        y = by - ay,
        z = bz - az,
        u = cx - ax,
        w = cy - ay,
        d = cz - az
      return (y * d - z * w) ** 2 + (z * u - x * d) ** 2 + (x * w - y * u) ** 2 > 1e-15
    })
  }
  function stamp(
    id: string,
    shape: Shape,
    z: number,
    depth: number,
    bevel = 0.08,
    angle = 0,
    repeat = 1,
    segments = 12,
    transform?: ((g: BufferGeometry) => void) | null,
  ) {
    const g = new ExtrudeGeometry(shape, {
      depth: depth - bevel * 2,
      bevelEnabled: bevel > 0,
      bevelSegments: 3,
      bevelSize: bevel,
      bevelThickness: bevel,
      steps: 1,
      curveSegments: segments,
    }).translate(0, 0, z - depth / 2 + bevel)
    const h = toCreasedNormals(g, 0.84)
    for (let i = 0; i < repeat; i++) {
      const copy = h.clone().rotateZ(angle + (TAU * i) / repeat)
      if (transform) transform(copy)
      push(id, copy)
    }
    g.dispose()
    h.dispose()
  }
  // Cross-section winds counter-clockwise in (r,z). A pole is a single
  // vertex, avoiding the degenerate ring often left by LatheGeometry.
  function revolve(id: string, section: number[][], n = 144) {
    const p: number[] = [],
      q: number[] = [],
      rows: number[][] = []
    for (const [r, z] of section) {
      need(r != null && z != null, 'Missing lathe profile point')
      const a: number[] = []
      for (let i = 0; i < (r === 0 ? 1 : n); i++) {
        a.push(p.length / 3)
        p.push(...xy((i * TAU) / n, r), z)
      }
      rows.push(a)
    }
    for (let j = 0; j < rows.length; j++) {
      const a = checked(rows[j]),
        b = checked(rows[(j + 1) % rows.length])
      for (let i = 0; i < n; i++) {
        const f = (row: number[], k: number) => sample(row, k % row.length)
        if (a.length > 1) q.push(f(a, i), f(a, i + 1), f(b, i))
        if (b.length > 1) q.push(f(a, i + 1), f(b, i + 1), f(b, i))
      }
    }
    push(id, indexed(p, q, false))
  }
  return { push, stamp, revolve, write }
}
