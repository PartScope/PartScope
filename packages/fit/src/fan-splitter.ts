import type { Bounds, Triple, FrontLead, RoutingWorld, Splitter } from './types.ts'
import { leadRoot } from './case-equipment.ts'

// Passive PWM splitter. Reserve a clearance envelope around the keyed
// plugs, without inferring any cable length or current rating from it.
// All dimensions here are in installed case coordinates, in millimetres.
import { map3, isPoint as face, axes } from './axes.ts'
const add = (a: Triple, b: Triple, scale = 1) => map3(a, (n, k) => n + b[k] * scale)
const distance = (a: [number, number, number], b: [number, number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const intersects = (a: Bounds, b: Bounds) => axes.every((k) => a.max[k] > b.min[k] && a.min[k] < b.max[k])
const box = (p: Triple, size: Triple) => ({ min: add(p, size, -1), max: add(p, size) })

// Front-panel circuits are assembled after the fans. A movable splitter
// must leave their captive tails and first turn clear before sockets are
// assigned. Keep these local to the placement search, not in the obstacle
// set traversed by the leads themselves.
export function splitterReservations(
  frontIO?: readonly (Pick<FrontLead, 'at' | 'axis' | 'radius' | 'fixed'> | null)[],
) {
  const keep: Bounds[] = []
  for (const lead of frontIO || []) {
    if (!face(lead?.at) || !face(lead.axis)) continue
    const norm = Math.hypot(...lead.axis)
    if (!norm) continue
    const r =
      lead.radius != null && Number.isFinite(lead.radius) && lead.radius >= 0.4 && lead.radius < 6
        ? lead.radius
        : 2
    const fixed = leadRoot(lead) || [lead.at]
    // Same 4 mm lead-out as front-io.ts, plus the forward projection
    // of the first 45 degrees at the six-radius default bend.
    const end = add(lead.at, lead.axis, (4 + Math.SQRT1_2 * 6 * r) / norm)
    for (const [i, a] of fixed.entries()) {
      const b = fixed[i + 1] || end
      keep.push({
        min: map3(a, (x, k) => Math.min(x, b[k]) - r),
        max: map3(a, (x, k) => Math.max(x, b[k]) + r),
      })
    }
  }
  return keep
}

export function splitterSeat(
  space: RoutingWorld | undefined,
  group: Splitter,
  sources: Triple[],
  target: Triple | undefined,
  reserved: Bounds[],
) {
  const { tray, bounds } = space || {}
  if (
    !space ||
    !bounds ||
    !face(bounds.min) ||
    !face(bounds?.max) ||
    !sources.length ||
    !sources.every(face) ||
    !face(target)
  )
    return
  const { min, max } = bounds
  const triple = group.outputs === 3
  const width = triple ? 19.7 : 13
  const avg = map3(sources[0]!, (_, i) => sources.reduce((v, q) => v + q[i], 0) / sources.length)
  const mid = add(avg, add(target, avg, -1), 0.43)
  const obstacles = [...(space.obstacles || []), ...reserved]
  const anchors = (tray?.anchors || []).filter((a) => face(a.at))
  const back = tray?.channel?.at?.[2] ?? tray?.plane
  const depths = new Set([back, min[2] + 9])
  const candidates: { p: Triple; axis: Triple; score: number }[] = []
  // Position on the cable-management side, close to a tie point. Keep
  // the full plug bodies and straight strain relief clear on both sides.
  for (const z of depths) {
    if (
      z == null ||
      !Number.isFinite(z) ||
      z < min[2] + 6.2 ||
      z > max[2] - 6.2 ||
      (tray?.plane != null && z + 6.2 > tray.plane)
    )
      continue
    for (let x = min[0] + 16; x < max[0] - 16; x += 13) {
      for (let y = min[1] + 16; y < max[1] - 16; y += 14) {
        const p: Triple = [x, y, z]
        const tie = anchors.reduce((d, a) => Math.min(d, distance(a.at, p)), 85)
        for (const axis of [
          [0, 1, 0],
          [0, -1, 0],
          [-1, 0, 0],
          [1, 0, 0],
        ] as Triple[]) {
          const toward = add(p, axis, 20),
            away = add(p, axis, -20)
          const aim = (avg[0] - target[0]) * axis[0] + (avg[1] - target[1]) * axis[1]
          const score =
            sources.reduce((n, q) => n + distance(q, toward), 0) / sources.length +
            1.2 * distance(target, away) +
            0.18 * distance(p, mid) +
            0.64 * tie -
            0.33 * aim +
            0.28 * Math.hypot(x - target[0], y - target[1])
          candidates.push({ p, axis, score })
        }
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score)
  let picked:
    | { p: Triple; axis: Triple; envelope: { min: [number, number, number]; max: [number, number, number] } }
    | undefined
  for (const { p, axis } of candidates) {
    const envelope = box(p, axis[0] ? [29.5, width + 2.8, 6.15] : [width + 2.8, 29.5, 6.15])
    if (
      axes.some((k) => envelope.min[k] < min[k] || envelope.max[k] > max[k]) ||
      obstacles.some((o) => intersects(envelope, o))
    )
      continue
    // Give a floating return two bend radii to turn before a folded
    // metal edge. A tighter position remains eligible for the full solver.
    const bend = box(add(p, axis, -48), [21, 21, 6])
    const free = !obstacles.some((o) => intersects(bend, o))
    if (!picked || free) picked = { p, axis, envelope }
    if (free) break
  }
  if (!picked) return
  const { p, axis, envelope } = picked
  const side: Triple = [axis[1], -axis[0], 0]
  const anchor = add(p, axis, 1.1)
  const ends = (triple ? [-13.4, 0, 13.4] : [-6.7, 6.7]).map((d) => add(anchor, side, d))
  // Roll the loose adapter as a whole without reassigning the tach wire.
  // When a radiator straddles a three-way splitter, its two end fans
  // should approach on their own side. A one-sided run stays bundled.
  const lateral = (source: Triple) => side.reduce((sum, n, i) => sum + n * (source[i]! - anchor[i]!), 0)
  const first = lateral(sources[0]!),
    last = lateral(sources.at(-1)!)
  const flip = sources.length === ends.length && first - last > 1e-6 && (!triple || first * last < 0)
  if (flip) ends.reverse()
  const core = add(p, axis, -5.4)
  const volume = {
    ...box(core, axis[0] ? [6.5, width, 3.72] : [width, 6.5, 3.72]),
    owner: 'adapter-' + group.id,
    label: group.label,
  }
  reserved.push(envelope)
  ;(space.obstacles ??= []).push(volume)
  return {
    id: group.id,
    header: group.header,
    tach: group.tach,
    ends,
    up: [0, 0, flip ? -1 : 1],
    axis,
    core,
    volume,
    from: add(p, axis, -11.9),
    fromAxis: axis.map((n) => -n),
  }
}
