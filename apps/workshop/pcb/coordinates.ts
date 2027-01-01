import type { Vector } from '../engine/project-types.ts'

import { at } from '../engine/coordinates.ts'
export { at, vector as xyz } from '../engine/coordinates.ts'

export function four<T>(values: T[]): [T, T, T, T] {
  if (values.length !== 4) throw Error('Expected four corners')
  return [at(values, 0), at(values, 1), at(values, 2), at(values, 3)]
}
export function clip(points: Vector[], axis: 0 | 1 | 2, edge: number, side: number) {
  const polygon: Vector[] = []
  for (const [j, a] of points.entries()) {
    const b = at(points, (j + 1) % points.length),
      d = (a[axis] - edge) * side,
      e = (b[axis] - edge) * side
    if (d >= 0) polygon.push(a)
    if (d * e < 0)
      polygon.push([
        a[0] + ((b[0] - a[0]) * d) / (d - e),
        a[1] + ((b[1] - a[1]) * d) / (d - e),
        a[2] + ((b[2] - a[2]) * d) / (d - e),
      ])
  }
  return polygon
}
