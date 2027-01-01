import type { Component, Vector, XY } from '../engine/project-types.ts'

// Renderer motions use fixed-length vectors, including for saved legacy frames.
export function stageMotion(p: Pick<Component, 'explode' | 'explodeWindow'>): {
  explode: Vector
  explodeWindow: XY | undefined
} {
  const [x, y, z] = p.explode,
    [start, end] = p.explodeWindow ?? []
  if (x === undefined || y === undefined || z === undefined) throw Error('Invalid part displacement')
  return {
    explode: [x, y, z],
    explodeWindow: start !== undefined && end !== undefined ? [start, end] : undefined,
  }
}
