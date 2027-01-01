import type { Vector } from './project-types.ts'

// All mesh buffers are packed. Reject truncated input before doing arithmetic
// on an absent coordinate or accidentally writing NaN into another buffer.
export function at<T>(array: ArrayLike<T>, index: number): T {
  const value = array[index]
  if (value === undefined) throw new RangeError('Invalid buffer index ' + index)
  return value
}

export const axes = [0, 1, 2] as const
export function vector(array: ArrayLike<number>, offset = 0): Vector {
  return [at(array, offset), at(array, offset + 1), at(array, offset + 2)]
}

export function mapVector(v: Vector, f: (n: number, axis: 0 | 1 | 2) => number): Vector {
  return [f(v[0], 0), f(v[1], 1), f(v[2], 2)]
}
