import { map3 } from './axes.ts'
import type { Triple } from './types.ts'
// A 12+4 lead is located by its two power rows at the mating plane.
// The latch side is +Y, the sense row is -Y. No terminal net assignment
// is implied by this mechanical end view. Intel 613768 rev. 2.11, figs.
// 5-5 (cable flange), 5-7 (3 mm rows, four 2 mm sense positions), 5-9.
// https://cdrdv2-public.intel.com/613768/613768_2.11.pdf#page=62
import { Vector3 } from 'three'

export const gpuPlugSize = Object.freeze([20.85, 11.63] as const)
export const gpuPlugPins = Object.freeze(
  [
    ...[-1.5, 1.5].flatMap((y) => Array.from({ length: 6 }, (_, i): [number, number] => [(i - 2.5) * 3, y])),
    ...[-3, -1, 1, 3].map((x): [number, number] => [x, -3.95]),
  ].map((pair) => Object.freeze(pair)),
)

type Direction = Vector3 | Triple
const vec = (value: Direction) => (value instanceof Vector3 ? value.clone() : new Vector3(...value))
const sameShape = (original: Direction, point: Vector3) =>
  original instanceof Vector3 ? point : map3(point.toArray(), (n) => (n === 0 ? 0 : n))

// The measured 11.25 mm reverse/vertical header mouldings put the row
// midpoint 0.725 mm towards the latch from the envelope centre. Use that
// correction only for a registered housing datum. A power-row datum needs
// no shift. faceOffset is measured outwards along the installation normal.
export function gpuPlug<P extends { axis: Direction; at: Direction; up: Direction }>(
  port: P,
  { datum = 'power', upSide = 'latch', faceOffset = 0 } = {},
) {
  const axis = vec(port.axis).normalize()
  const up = vec(port.up)
  up.addScaledVector(axis, -up.dot(axis)).normalize()
  if (upSide === 'sense') up.negate()
  const at = vec(port.at).addScaledVector(axis, faceOffset)
  if (datum === 'housing') at.addScaledVector(up, 0.725)
  return {
    ...port,
    at: sameShape(port.at, at),
    axis: sameShape(port.axis, axis),
    up: sameShape(port.up, up),
  }
}
