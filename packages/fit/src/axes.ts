import type { Triple } from './types.ts'

export type AxisIndex = 0 | 1 | 2
export const axes = [0, 1, 2] as const

export function isPoint(p: unknown): p is Triple {
  return Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
}

// Keep a three-axis result when mapping coordinates. Array.map loses both
// the length and the fact that each index belongs to the coordinate tuple.
export function map3<T, U>(point: readonly [T, T, T], project: (n: T, i: AxisIndex) => U): [U, U, U] {
  return [project(point[0], 0), project(point[1], 1), project(point[2], 2)]
}
export function add3(a: Triple, b: Triple): Triple {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}
export function sub3(a: Triple, b: Triple): Triple {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
export function scale3(a: Triple, k: number): Triple {
  return [a[0] * k, a[1] * k, a[2] * k]
}
export function dot3(a: Triple, b: Triple) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
export function cross3([x, y, z]: Triple, [a, b, c]: Triple): Triple {
  return [y * c - z * b, z * a - x * c, x * b - y * a]
}
