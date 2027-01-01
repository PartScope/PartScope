// Calibrate *positions*, not footprints. Connector pitch gives a metric
// scale even when a board viewer stripped the GenCAD unit declaration.
// Use an independent photograph to reject a wrong revision, sign or origin.
import assert from 'node:assert/strict'
import type { BoardMap, BoardPart, XY } from '../engine/project-types.ts'
import { at } from '../engine/coordinates.ts'
export type Datum = [part: string, prefix: string, ranges: XY[]]
interface Position {
  x: number
  y: number
}
interface Rectangle extends Position {
  w: number
  h: number
}
interface Placed extends Rectangle {
  name: string
  back: boolean
}
interface Measured extends Placed {
  sides: number
  raw: BoardPart
}
interface Drill extends Position {
  r: number
}
export function metricView(
  pcb: BoardMap,
  {
    datum,
    zero,
    orientation = [1, 1],
    pitch = 1,
  }: { datum: Datum[]; zero: XY; orientation?: XY; pitch?: number },
) {
  const get = (name: string) => {
    const q = pcb.parts.find((p) => p.ref === name)
    assert(q, 'Missing ' + name)
    return q
  }
  const distances: number[] = []
  for (const [part, prefix, ranges] of datum) {
    const pp = get(part).pins
    for (const [from, to] of ranges)
      for (let i = from; i < to; i++) {
        const [a, b] = [i, i + 1].map((n) => pp.find((p) => p.num === prefix + n))
        assert(a && b, 'Missing datum contacts')
        distances.push(Math.hypot(b.x - a.x, b.y - a.y) / pitch)
      }
  }
  assert(distances.length >= 5, 'Use multiple pairs away from keyways')
  const scale = distances.length / distances.reduce((x, y) => x + y, 0)
  const error = Math.max(...distances.map((v) => Math.abs(v * scale - 1)))
  assert(error < 0.002, 'Inconsistent reference pitches')
  const toMM = (p: Position): XY => [
    zero[0] + orientation[0] * p.x * scale,
    zero[1] + orientation[1] * p.y * scale,
  ]
  const byName = new Map<string, BoardPart[]>()
  for (const p of pcb.parts) {
    const name = p.ref.replace(/_[BT]$/, '')
    const group = byName.get(name)
    if (group) group.push(p)
    else byName.set(name, [p])
  }
  // Two mask sides of through holes or exposed-pad vias are a single
  // package. A solder-only side must not place another IC on the back.
  const packages = new Map<string, Measured>()
  for (const [name, items] of byName) {
    const p = items
      .slice()
      .sort(
        (a, b) => b.pins.length - a.pins.length || Number(a.side === 'back') - Number(b.side === 'back'),
      )[0]
    assert(p, name)
    const [x, y] = toMM(p),
      w = p.w * scale,
      h = p.h * scale
    packages.set(name, { name, x, y, w, h, back: p.side === 'back', sides: items.length, raw: p })
  }
  return {
    scale,
    pairs: distances.length,
    error,
    toMM,
    packages,
    at: (n: string) => {
      const item = packages.get(n)
      assert(item, n)
      return item
    },
  }
}
export function verifyScan(
  metric: Pick<ReturnType<typeof metricView>, 'at'>,
  observations: [string, number, number, boolean?][],
  { limit = 0.65, mirrorX = false, mirrorY = false } = {},
) {
  // Similarity transform with independent x/y scale to account for small
  // scanner aspect errors. Validation points are not used in fitting.
  const fit = (k: 'x' | 'y') => {
    const pts: XY[] = observations
      .filter((o) => !o[3])
      .map(([name, u, v]) => [metric.at(name)[k], k === 'x' ? u : v])
    assert(pts.length >= 4)
    const mean = (k: 0 | 1) => pts.reduce((a, p) => a + p[k] / pts.length, 0)
    const mx = mean(0),
      my = mean(1)
    const s =
      pts.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / pts.reduce((a, [x]) => a + (x - mx) ** 2, 0)
    assert(s < 0 === (k === 'x' ? mirrorX : mirrorY), 'Mismatched view orientation')
    return { s, b: my - s * mx }
  }
  const x = fit('x'),
    y = fit('y')
  assert(Math.abs(Math.abs(x.s / y.s) - 1) < 0.025, 'Image requires homography')
  const mm = (u: number, v: number): [number, number] => [(u - x.b) / x.s, (v - y.b) / y.s]
  const residual = observations.map(([name, u, v, test]) => {
    const p = metric.at(name),
      [cx, cy] = mm(u, v)
    return { name, test: !!test, mm: +Math.hypot(p.x - cx, p.y - cy).toFixed(3) }
  })
  const checks = residual.filter((r) => r.test)
  assert(checks.length >= 4)
  const worst = Math.max(...checks.map((r) => r.mm))
  assert(worst <= limit, 'Landmarks disagree ' + JSON.stringify(checks.filter((r) => r.mm > limit)))
  return { x, y, worst, residual, mm }
}
export const overlap = (a: Rectangle, b: Rectangle) =>
  Math.min((a.w + b.w) / 2 - Math.abs(a.x - b.x), (a.h + b.h) / 2 - Math.abs(a.y - b.y))
export const circleGap = (a: Rectangle, b: Drill) =>
  Math.hypot(Math.max(0, Math.abs(a.x - b.x) - a.w / 2), Math.max(0, Math.abs(a.y - b.y) - a.h / 2)) - b.r
export function verifyFits(parts: Placed[], holes: (Drill & { name: string })[] = [], tol = 0.001) {
  const issues: [string, string, number][] = []
  for (let i = 0; i < parts.length; i++) {
    const a = at(parts, i)
    assert([a.x, a.y, a.w, a.h].every(Number.isFinite) && a.w > 0 && a.h > 0, a.name)
    for (const b of holes)
      if (circleGap(a, b) < -tol) issues.push([a.name, b.name, +circleGap(a, b).toFixed(3)])
    for (let j = 0; j < i; j++) {
      const b = at(parts, j)
      if (a.back !== b.back) continue
      const depth = overlap(a, b)
      if (depth > tol) issues.push([a.name, b.name, +depth.toFixed(3)])
    }
  }
  return issues
}
