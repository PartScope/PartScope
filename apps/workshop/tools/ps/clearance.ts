import type { Triple } from '@partscope/fit/types'
import type { Gap } from './station.ts'
import { at, vector as xyz } from '../../engine/coordinates.ts'
type Motion = Parameters<typeof explodeTimeline>[0]
interface MotionInput extends Motion {
  explodeSpace?: string
  clearances?: Gap[]
}
interface Geometry {
  meshNodes: { chain: { name: string }[]; min: number[]; max: number[] }[]
}
import { explodeTimeline } from '../../lib/motion-space.ts'
const round = (v: number) => Math.round(v * 1e5) / 1e5
// Compare actual mesh bounds, not manifest dimensions. Each constraint
// specifies a lower and upper owner along a signed world axis. Only
// disjoint intervals prove clearance; overlap is an invitation to inspect.
export function checkTravel(product: MotionInput, meta: Geometry, specs: Gap[] = product.clearances || []) {
  const travel = explodeTimeline({
    components: product.components,
    skill: { explodeSpace: product.explodeSpace || 'world' },
  })
  const requested = new Set(specs.flatMap((s) => [s.low, s.high])),
    boxes = new Map<string, { min: Triple; max: Triple }>()
  for (const mesh of meta.meshNodes)
    for (const a of mesh.chain) {
      if (!requested.has(a.name)) continue
      const q = boxes.get(a.name)
      if (!q) boxes.set(a.name, { min: xyz(mesh.min), max: xyz(mesh.max) })
      else {
        for (const n of [0, 1, 2] as const) {
          q.min[n] = Math.min(q.min[n], at(mesh.min, n))
          q.max[n] = Math.max(q.max[n], at(mesh.max, n))
        }
      }
    }
  return specs.map(({ axis, low, high, min = 0, open = min }) => {
    const i = 'XYZ'.indexOf(axis),
      l = boxes.get(low),
      h = boxes.get(high)
    if (
      !l ||
      !h ||
      !travel.at(low) ||
      !travel.at(high) ||
      i < 0 ||
      axis.length !== 1 ||
      ![min, open].every(Number.isFinite)
    )
      return { low, high, axis, ok: false, note: '检查分件 ID、世界轴与允许间距' }
    const start = at(h.min, i) - at(l.max, i)
    const displacement = (id: string, t: number) => {
      const delta = travel.at(id, t)
      if (!delta) throw Error('Missing motion ' + id)
      return at(delta, i)
    }
    // The gap is affine between consecutive key times of either owner or
    // ancestor. Quarter steps alone miss short release-and-catch motions.
    const keys = [...travel.breaks(low), ...travel.breaks(high)]
    const times = [...new Set([0, 0.25, 0.5, 0.75, 1, ...keys])].sort((a, b) => a - b)
    const samples = times.map((t) => round(start + (displacement(high, t) - displacement(low, t))))
    const closed = at(samples, 0),
      end = at(samples, samples.length - 1),
      minDuring = Math.min(...samples)
    return {
      low,
      high,
      axis,
      closed,
      open: end,
      minDuring,
      samples,
      ...(keys.length ? { times } : {}),
      ok: closed >= min && end >= open && minDuring >= Math.min(min, open),
    }
  })
}
