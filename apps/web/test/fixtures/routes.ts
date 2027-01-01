import { Vector3 } from 'three'
import { bendLimits } from '@partscope/fit/flex'
import type { RouteSpec, MeasuredWire } from '@partscope/fit/types'

// The solver operates on the span between the two straight connector exits.
export function routeSpec(h: MeasuredWire): RouteSpec {
  const a = new Vector3(...h.from),
    b = new Vector3(...h.to)
  const ta = new Vector3(...h.fromAxis).normalize(),
    tb = new Vector3(...h.toAxis).normalize()
  const start = h.fromStraight ?? 0,
    end = h.toStraight ?? 0
  const limits = bendLimits(h)
  return {
    h,
    a,
    b,
    ta,
    tb,
    start,
    end,
    limits,
    minR: limits.radius,
    guides: [],
    distance: a.distanceTo(b),
    av: a.clone().addScaledVector(ta, start),
    bv: b.clone().addScaledVector(tb, end),
    free: h.length - start - end,
    allowSlack: h.lengthMode === 'maximum',
  }
}
