import type { PsuPosition } from '@partscope/fit/types'
import { Shape, Path } from 'three'

// A centred 150 × 86 mm preview. The generic 120 mm opening would cut
// through the SF1000's 113 mm-wide screw pattern. Its power switch and
// IEC housing both clear the smaller opening. Cutout, bore diameter and
// sheet thickness remain estimates; only centres are surveyed.
export function adapterPlateShape(spec?: PsuPosition['adapterSpec']) {
  const holes = spec?.bores
  const measured =
    Array.isArray(holes) &&
    holes.length === 10 &&
    holes.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every(Number.isFinite) &&
        Math.abs(p[0]) < 73 &&
        Math.abs(p[1]) < 41 &&
        (Math.abs(p[0]) > 55.5 || Math.abs(p[1]) > 31),
    )
  const w = measured ? 53.5 : 60
  const shape = new Shape()
  shape.moveTo(-75, -43)
  shape.lineTo(75, -43).lineTo(75, 43).lineTo(-75, 43).closePath()
  const opening = new Path()
  opening.moveTo(-w, -29)
  opening.lineTo(-w, 29).lineTo(w, 29).lineTo(w, -29).closePath()
  shape.holes.push(opening)
  if (measured) {
    for (const [u, v] of holes) {
      const bore = new Path()
      bore.absarc(u, v, 2, 0, 2 * Math.PI, true)
      shape.holes.push(bore)
    }
  }
  return shape
}
