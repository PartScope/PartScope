import type { Pair } from '@partscope/fit/types'
interface Placement {
  angle?: number
  x: number
  y: number
  w: number
  h: number
  back?: boolean
  kind: string
}
function cornersOf(q: Placement) {
  const a = ((q.angle || 0) * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a)
  return (
    [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ] satisfies Pair[]
  ).map(([i, j]): Pair => [
    q.x + (i * q.w * c) / 2 - (j * q.h * s) / 2,
    q.y + (i * q.w * s) / 2 + (j * q.h * c) / 2,
  ])
}
function overlaps(P: Pair[], Q: Pair[], epsilon: number) {
  for (const polygon of [P, Q])
    for (let i = 0; i < 2; i++) {
      const [x, y] = polygon[i]!,
        [u, v] = polygon[i + 1]!,
        L = Math.hypot(y - v, x - u)
      const axis = ([px, py]: Pair) => (px * (y - v) + py * (u - x)) / L
      const p = P.map(axis),
        q = Q.map(axis)
      if (Math.min(Math.max(...p), Math.max(...q)) - Math.max(Math.min(...p), Math.min(...q)) <= epsilon)
        return false
    }
  return true
}
export function occupiedWindows(placements: Placement[] = [], epsilon = 0.025) {
  const conflicts: number[][] = []
  const boxes = placements.map(cornersOf)
  for (const [i, q] of placements.entries()) {
    const both = q.kind === 'hole' || q.kind === 'plated'
    if (!both && q.kind !== 'bga' && q.kind !== 'unfitted' && q.kind !== 'copper') continue
    for (const [j, r] of placements.entries()) {
      if (i === j || (!both && !!q.back !== !!r.back)) continue
      if (Math.hypot(q.x - r.x, q.y - r.y) > (Math.hypot(q.w, q.h) + Math.hypot(r.w, r.h)) * 0.5) continue
      if (overlaps(boxes[i]!, boxes[j]!, epsilon)) conflicts.push([i, j])
    }
  }
  return conflicts
}
