import { hasWireEndpoints } from './wire-state.ts'
import type { Triple, Bounds, ExitVariant, RoutingWorld, Conductor, ProposedWire } from './types.ts'
import type { Wire } from './routes.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// A row of captive wires can gather inside a round jacket a few millimetres
// beyond the rim. Only use this construction on a registered, square-cut
// outlet. A sealed boot or a rail retains its original collision envelope.
import type { Vector3 } from 'three'
import { Vector3 as V } from 'three'
import { chains, obstacles, polylen, scan } from './loom/contact.ts'

const vec = (a: number[]) => new V(...a)
const steps = 12
import { map3, isPoint as vector, axes } from './axes.ts'
const cardinal = (a: number[]) =>
  vector(a)
    ? a.findIndex(
        (x, i) => Math.abs(Math.abs(x) - 1) < 1e-9 && a.every((v, j) => j === i || Math.abs(v) < 1e-9),
      )
    : -1
const intersects = (a: Bounds, b: Bounds) =>
  axes.every((i) => a.min[i] < b.max[i] - 1e-7 && a.max[i] > b.min[i] + 1e-7)

export function fanOutlet(h: Wire, turn: ExitVariant | undefined, space: RoutingWorld) {
  if (
    !h.outletCores ||
    !h.fromStraight ||
    !turn?.standalone ||
    turn.slot !== h.slot ||
    h.fanTurns?.length !== 1 ||
    !space?.obstacles ||
    !vector(space.bounds?.min) ||
    !vector(space.bounds?.max) ||
    h.fixed ||
    h.boot ||
    h.module ||
    h.joint?.atRoot ||
    h.unavailable ||
    !vector(turn.exit) ||
    !h.cores ||
    ![3, 4].includes(h.cores)
  )
    return
  const { length, radius, pitch, gather, lift } = h.outletCores
  const a = cardinal(turn.fromAxis),
    b = cardinal(turn.axis)
  if (
    !(a >= 0 && b >= 0 && a !== b) ||
    ![length, radius, pitch, gather, lift].every((x) => Number.isFinite(x) && x > 0) ||
    !(
      h.length != null &&
      length < h.fromStraight &&
      length < h.length &&
      length <= 12 &&
      length >= 2 * radius
    ) ||
    !(pitch >= 2 * radius && gather <= 1 && Math.hypot(pitch * gather, 2 * lift) >= 2 * radius)
  )
    return
  const half = ((h.cores! - 1) * pitch) / 2
  if (!(Math.hypot(half * gather, lift) + radius <= h.radius)) return
  const start = vec(turn.exit),
    axis = vec(turn.fromAxis),
    normal = vec(turn.axis),
    across = normal.clone().cross(axis)
  const end = start.clone().addScaledVector(axis, length)
  const tip = start.clone().addScaledVector(axis, h.fromStraight)
  // A cubic transition to a parallel tangent has peak curvature 6d/L².
  // On a loose core, reserve the lateral gathering curvature first. Use
  // the same five insulation diameters as the installed conductor solver.
  const bend =
    h.maxBendDegPer10 != null && h.maxBendDegPer10 > 0
      ? 1800 / Math.PI / h.maxBendDegPer10
      : h.minBendRadius || 6 * h.radius
  const lateral = half * (1 - gather)
  const core = Math.max(10 * radius, h.maxBendDegPer10 != null && h.maxBendDegPer10 > 0 ? bend : 0)
  const free = (length ** 2 / core) ** 2 - (2 * lateral) ** 2
  if (!(free >= 0 && bend > 0)) return
  const limit = Math.min(radius / 2, length ** 2 / (6 * bend), Math.sqrt(free) / 6)
  const box = (p: Vector3, q: Vector3, span: Triple) => ({
    min: map3(p.toArray(), (x, i) => Math.min(x, q.getComponent(i)) - span[i]),
    max: map3(p.toArray(), (x, i) => Math.max(x, q.getComponent(i)) + span[i]),
  })
  const hit = (region: Bounds, rim = false) => {
    const { min, max } = space.bounds!
    if (axes.some((i) => region.min[i] < min[i] || region.max[i] > max[i])) return '机箱内壁'
    const obstacle = space.obstacles!.find((s) => {
      if (!intersects(region, s)) return false
      // Only the first tilted cross-section can overlap its own measured
      // exit plane. Keep recessed exits, other fans and the jacket solid.
      if (rim && h.slot && s.fanSlot === h.slot) {
        const plane = turn.fromAxis[a]! > 0 ? s.max[a]! : s.min[a]!
        if (Math.abs(plane - turn.exit[a]!) < 1e-6) return false
      }
      return true
    })
    if (obstacle) return obstacle.label || '邻件'
  }
  let blocked: string | undefined
  const jacket = map3([0, 0, 0], (_, i) => (i === a ? 0 : h.radius))
  for (const shift of [0, limit, -limit, limit / 2, -limit / 2]) {
    const from = end.clone().addScaledVector(normal, shift)
    const stop = tip.clone().addScaledVector(normal, shift)
    const sleeve = box(from, stop, jacket)
    // The first tilted ring projects slightly behind the aperture. At the
    // other end the gathered strands finish inside the full-width jacket.
    const inset = (radius * Math.hypot(lateral / steps, lift + (3 * Math.abs(shift)) / steps)) / length
    const span = map3([0, 0, 0], (_, i) => (i === a ? 0 : (i === b ? lift : half) + radius))
    const volume = box(start.clone().addScaledVector(axis, -inset), from, span)
    const obstruction = hit(volume, true) || hit(sleeve)
    if (obstruction) {
      blocked ??= obstruction
      continue
    }
    // Keep a free departure anchored at the rim when both envelopes fit.
    // Re-anchoring every unconstrained lead perturbs the whole loom search.
    if (!shift && !hit(box(start, stop, jacket))) return
    const fixed = gatherWires(h, { start, axis, normal, across, shift })
    if (scan(chains([{ line: h, tracks: fixed.fixedCores }])).length) return
    return { ...fixed, from: from.toArray(), volume }
  }
  return { blocked, from: undefined }
}

// The same fitted samples supply the renderer and the installed length
// report. The four strands spread into alternating rows before converging.
function gatherWires(
  h: Wire,
  outlet: { start: Vector3; axis: Vector3; normal: Vector3; across: Vector3; shift: number },
) {
  const { start, axis, normal, across, shift } = outlet
  const { length, radius, pitch, gather, lift } = h.outletCores!
  const fixed: Triple[] = []
  const strands: Conductor[] = Array.from({ length: h.cores! }, () => ({ r: radius, p: [] }))
  for (let j = 0; j <= steps; j++) {
    const t = j / steps,
      smooth = t * t * (3 - 2 * t)
    const center = start
      .clone()
      .addScaledVector(axis, length * t)
      .addScaledVector(normal, shift * smooth)
    fixed.push(center.toArray())
    for (const [i, strand] of strands.entries()) {
      const offset = (i - (h.cores! - 1) / 2) * pitch * (1 - (1 - gather) * t * t)
      const p = center
        .clone()
        .addScaledVector(across, offset)
        .addScaledVector(normal, (-1) ** i * lift * t)
      strand.p.push(p.toArray())
    }
  }
  return { fixed, fixedCores: strands }
}

export function installFanOutlets(lines: ProposedWire[], space: RoutingWorld): ProposedWire[] {
  if (
    !vector(space?.bounds?.min) ||
    !vector(space.bounds.max) ||
    !space.obstacles ||
    !lines.some((h) => h.outletCores && !h.fixedCores)
  )
    return lines
  const sol = lines.filter(hasWireEndpoints).map((line) => ({ line }))
  const plugs = obstacles({ world: { bounds: space.bounds, obstacles: [] }, sol })
  const check = {
    ...space,
    obstacles: [...space.obstacles, ...plugs.map(({ min, max, label }) => ({ min, max, label }))],
  }
  const current = space.obstacles
  return lines.map((h) => {
    if (!hasWireEndpoints(h) || h.length == null) return h
    const turn = h.fanTurns?.[0]
    const outlet = fanOutlet(h, turn, check)
    if (!outlet || !turn || !h.outletCores || !h.fromStraight) return h
    if (!outlet.from) return { ...h, from: undefined, unavailable: '风扇出线口遇到' + outlet.blocked }
    const volume = { ...outlet.volume, label: '风扇引出线 · ' + (h.location || h.slot) }
    check.obstacles.push(volume)
    current.push(volume)
    return {
      ...h,
      fixed: outlet.fixed,
      fixedCores: outlet.fixedCores,
      from: outlet.from,
      fromStraight: h.fromStraight - h.outletCores.length,
      length: h.length - polylen(outlet.fixed),
      fanTurns: [{ ...turn, from: outlet.from }],
    }
  })
}
