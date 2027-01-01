import type { RetainerLine, TieRoute, Disk, Tube } from './retainers.ts'
import { map3 } from './axes.ts'
import type { Triple, WireGate, RoutingWorld } from './types.ts'
import type { Bounds } from './hardware.ts'
// First thread real chassis bridges. Where two parallel feeds are already
// close in a rear compartment, a narrow free tie can keep them together.
// A free tie is carried by the looms and never presented as a chassis clip.
import {
  pickRetainers as supports,
  profile,
  paths,
  box,
  overlaps,
  encloses,
  blockedByBox,
  clip,
  groups,
  axis,
  web,
  skin,
  clearance,
} from './retainers.ts'

const distance = (a: Triple, b: Triple) => Math.hypot(...a.map((x, i) => x - b[i]!))
const centre = (group: Disk[]) =>
  map3(group[0]!.p, (_, k) => group.reduce((n, c) => n + c.p[k]!, 0) / group.length)
const within = (a: WireGate, p: Triple, pad: number) =>
  p.every((n, i) => Math.abs(n - a.at[i]!) < a.size[i]! * 0.5 + pad)
const family = (group: Disk[]) =>
  group.every((c) => c.h.family === 'eps')
    ? 'CPU 供电'
    : group.some((c) => c.h.family === 'atx')
      ? '主板供电'
      : group.some((c) => c.h.family === 'sata')
        ? '外设供电'
        : '信号线'

function bind(group: Disk[], d: 0 | 1, scene: RoutingWorld, limits: Bounds, boxes: Bounds[], tubes: Tube[]) {
  if (!scene.tray) return
  const u = d === 0 ? 1 : 0,
    at = centre(group)
  const shape = profile(null, at, d, web, group, 'loop')
  if (!encloses(limits, shape.bounds, clearance) || shape.bounds.max[2] >= scene.tray.plane) return
  if (boxes.some((o) => blockedByBox(shape, at, u, o, false))) return
  const members = new Map(group.map((m) => [m.i, m.piece]))
  if (
    tubes.some(
      (t) =>
        clip(t, shape.lock, at, u) ||
        (members.get(t.i) !== t.piece && clip(t, shape.body, at, u, shape.planes)),
    )
  )
    return
  const indices = [...members.keys()].sort((a, b) => a - b)
  const channel = scene.tray.channels?.find((c) => within(c, at, 0))
  return {
    id: 'loom-' + indices.join('-') + '-' + d + '-' + at[d].toFixed(2),
    style: 'loop',
    label: family(group) + ' · 束间扎带',
    channel: channel?.label,
    at,
    axis: axis(d),
    lines: indices,
    names: indices.map((i) => group.find((q) => q.i === i)!.h.id ?? String(i)),
    width: web,
    thickness: skin,
    length: shape.length,
    inner: shape.inner,
    outer: shape.outer,
    lock: shape.lock,
    bounds: shape.bounds,
  }
}
export function pickRetainers(lines: RetainerLine[], solved: TieRoute[], scene: RoutingWorld) {
  const result = supports(lines, solved, scene)
  const { bands, byLine } = result
  const limits = box(scene?.bounds)
  if (!limits || !scene?.tray?.channels?.length || !Number.isFinite(scene.tray.plane)) return result
  const boxes = (scene.obstacles || []).map(box).filter((b) => b != null)
  for (const h of lines) {
    const b = box(h?.module)
    if (b) boxes.push(b)
  }
  for (const row of solved) {
    const joint = row?.report?.joint
    if (joint?.at && joint?.size) {
      const r = Math.hypot(...joint.size) * 0.5
      boxes.push({ min: map3(joint.at, (v) => v - r), max: map3(joint.at, (v) => v + r) })
    }
  }
  const { runs, tubes } = paths(lines, solved, boxes, 0.95)
  const tray = scene.tray
  const back = runs.filter(
    (r) =>
      r.h.family !== 'ac' &&
      r.hi - r.lo > 24 &&
      Math.max(r.at(r.lo)[2], r.at(r.hi)[2]) + r.radius < tray.plane,
  )
  const points: { d: 0 | 1; group: Disk[]; p: [number, number, number]; rank: number; length: number }[] = []
  for (let i = 0; i < back.length; i++)
    for (let j = 0; j < i; j++) {
      const a = back[i]!,
        b = back[j]!,
        d = a.d
      if (a.i === b.i || d !== b.d) continue
      const lo = Math.max(a.lo, b.lo),
        hi = Math.min(a.hi, b.hi),
        length = hi - lo
      if (length < Math.max(24, 4 * Math.max(a.radius, b.radius))) continue
      const dz = distance(
        map3(a.at(lo), (v, k) => v - b.at(lo)[k]!),
        map3(a.at(hi), (v, k) => v - b.at(hi)[k]!),
      )
      if (dz > 0.14 * length) continue
      const fractions = length >= 125 ? [0.23, 0.77, 0.38, 0.62, 0.09, 0.91] : [0.5, 0.29, 0.71, 0.13, 0.87]
      for (const [rank, f] of fractions.entries()) {
        const at = lo + length * f
        const disks = back
          .filter((c) => c.d === d && c.lo < at && c.hi > at)
          .map((c) => ({ ...c, p: c.at(at) }))
        const group = groups(disks, d === 0 ? 1 : 0).find(
          (q) => q.some((c) => c.i === a.i) && q.some((c) => c.i === b.i),
        )
        if (!group || group.length < 2) continue
        const p = centre(group)
        // Existing hardware always wins. Keep this lock clear of both the
        // woven loops and the slots which may be used to replace them.
        if (scene.tray.anchors?.some((q) => (q.style === 'strap' || !q.tieSlot) && within(q, p, web * 2)))
          continue
        points.push({ d, group, p, rank, length })
      }
    }
  points.sort((a, b) => b.group.length - a.group.length || a.rank - b.rank || b.length - a.length)
  for (const { d, group, p } of points) {
    if (
      group.some(
        (c) =>
          byLine[c.i]!.length >= 3 ||
          byLine[c.i]!.some((b) => distance(p, b.at) < Math.max(65, c.radius * 16)),
      )
    )
      continue
    const band = bind(group, d, scene, limits, boxes, tubes)
    if (!band || bands.some((o) => overlaps(o.bounds, band.bounds, 1))) continue
    bands.push(band)
    for (const i of band.lines) byLine[i]!.push(band)
  }
  return result
}
