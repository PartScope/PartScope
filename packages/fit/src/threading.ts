import type { WireGate, CableTray, RouteCandidate, Triple } from './types.ts'
import { conductorPaths } from './conductors.ts'

// A waypoint is a preference, not proof that a wire passed through an eye.
// Work in the fitted case, test the whole sheet thickness, and keep open
// edges, holes and fabric loops distinct. Distances are in millimetres.
import { axes, scale3 } from './axes.ts'
export function aperture(z: WireGate, strap = false) {
  if (
    (z?.axis !== 0 && z?.axis !== 1 && z?.axis !== 2) ||
    z.tieSlot ||
    (strap && z.style && z.style !== 'strap')
  )
    return
  const section = z.gate || (strap ? z : null)
  if (!section) return
  const { at, size } = section
  if (
    ![at, size].every((v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)) ||
    size.some((n) => n <= 0)
  )
    return
  return {
    id: z.id,
    label: z.label,
    axis: z.axis as 0 | 1 | 2,
    at,
    half: scale3(size, 0.5),
    kind: strap ? 'strap' : z.open ? 'edge' : 'window',
  }
}

// Exactly bound the cross-section of one capsule inside a slab. The
// largest transverse coordinate lies at a cap, at a slab boundary or
// where the derivative of the circular tip cancels the segment's slope.
type Aperture = NonNullable<ReturnType<typeof aperture>>
function margin(g: Aperture, a: Triple, b: Triple, r: number) {
  const { at, half, axis: d } = g
  let x = a[d] - at[d],
    dx = b[d] - a[d]
  const reach = half[d] + r
  if (Math.min(x, x + dx) > reach || Math.max(x, x + dx) < -reach) return Infinity
  if (dx < 0) {
    ;[a, b] = [b, a]
    x += dx
    dx = -dx
  }
  let best = Infinity
  for (const k of axes) {
    if (k === d) continue
    const u = a[k] - at[k],
      v = b[k] - a[k]
    if (dx < 1e-9) {
      const dz = Math.max(0, Math.abs(x) - half[d])
      best = Math.min(
        best,
        half[k] - Math.sqrt(Math.max(0, r * r - dz * dz)) - Math.max(Math.abs(u), Math.abs(u + v)),
      )
      continue
    }
    for (const sign of [-1, 1]) {
      const rise = sign * v
      const target = (rise < 0 ? -1 : 1) * half[d] + (r * rise) / Math.hypot(dx, rise)
      const t = Math.max(0, Math.min(1, (target - x) / dx))
      const delta = Math.max(0, Math.abs(x + t * dx) - half[d])
      best = Math.min(best, half[k] - Math.sqrt(Math.max(0, r * r - delta * delta)) - sign * (u + v * t))
    }
  }
  return best
}

// Follow one continuous crossing to both faces. Grazing a corner or
// entering and retreating on the same side never counts.
export function witness(track: { points: Triple[]; radii?: number[]; radius: number }, g: Aperture, dir = 0) {
  const { points, radii, radius } = track
  const { axis: d, at, half } = g,
    w = half[d],
    center = at[d]
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]!,
      b = points[i + 1]!,
      delta = b[d] - a[d]
    if (Math.abs(delta) < 1e-9 || dir * delta < 0) continue
    const t = (center - a[d]) / delta
    if (t < 0 || t > 1 || a.some((v, k) => k !== d && Math.abs(v + t * (b[k]! - v) - at[k]!) > half[k]!))
      continue
    const sign = Math.sign(delta)
    let left = i,
      right = i + 1
    const pos = (j: number) => sign * (points[j]![d] - center)
    while (left > 0 && pos(left) > -w - (radii?.[left - 1] ?? radius)) left--
    while (right < points.length - 1 && pos(right) < w + (radii?.[right] ?? radius)) right++
    if (pos(left) > -w + 1e-7 || pos(right) < w - 1e-7) continue
    let clear = Infinity
    for (let j = left; j < right && clear >= -1e-7; j++)
      clear = Math.min(clear, margin(g, points[j]!, points[j + 1]!, radii?.[j] ?? radius))
    if (clear >= -1e-7 && Number.isFinite(clear)) return { order: i + t, sign, clear }
  }
}

export function crossedSections(c: RouteCandidate, tray?: CableTray) {
  if (!tray || !c.spec.allowSlack) return []
  const openings = [...(tray.windows || []), ...(tray.passages || [])].map((z) => aperture(z, false))
  const straps = (tray.anchors || []).map((z) => aperture(z, true))
  const gates = openings.concat(straps).filter((g) => g != null)
  if (!gates.length) return []
  const list = c.segments.filter((s) => Number.isFinite(s.s) && Number.isFinite(s.t))
  if (!list.length) return []
  const { h } = c.spec
  const cores = h.cores && h.plugs?.[0]?.up ? conductorPaths(c.path, h, false) : null
  const tracks = cores?.length
    ? cores.map(({ points, radius }) => ({ points: points.map((p) => p.toArray()), radius }))
    : [
        {
          points: [list[0]!.a.toArray(), ...list.map((e) => e.b.toArray())],
          radii: list.map((e) => e.r),
          radius: h.radius,
        },
      ]
  const hits: {
    id: string | undefined
    kind: string
    label: string | undefined
    order: number
    clearance: number
    count: number
  }[] = []
  for (const gate of gates) {
    const first = witness(tracks[0]!, gate)
    if (!first) continue
    let clearance = first.clear
    for (let i = 1; i < tracks.length; i++) {
      const next = witness(tracks[i]!, gate, first.sign)
      if (!next) {
        clearance = -Infinity
        break
      }
      clearance = Math.min(clearance, next.clear)
    }
    if (clearance >= -1e-7)
      hits.push({
        id: gate.id,
        kind: gate.kind,
        label: gate.label,
        order: first.order,
        clearance: Math.max(0, Math.floor(clearance * 100) / 100),
        count: tracks.length,
      })
  }
  return hits.sort((a, b) => a.order - b.order).map(({ order: _order, ...pass }) => pass)
}
