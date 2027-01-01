import { map3 } from '../axes.ts'
import type { ExitClearance, Plug } from '../routes.ts'
import type {
  Wire,
  Bounds,
  RoutingWorld,
  Conductor,
  Installation,
  Barrier,
  InstalledWire,
  RouteReport,
  Triple,
  Pair,
} from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// A plug fixes a grid, not a circular cable. Work in the mating frame and
// carry that grid around the first turn before drawing the wires together.
import type { Vector3 } from 'three'
import { gpuWireRadius, modelCoreDiameter, gpuShell, localBasis, grid } from '../conductors.ts'
import { gpuPlugPins } from '../gpu-plug.ts'
import { bendLimits } from '../flex.ts'
import { V, hits } from './native.ts'
import { norm, polylen } from './contact.ts'
import { frontRise } from '../paths/sandwich.ts'
import { solveOne } from './corridor.ts'

type End = 'to' | 'from'
type StraightLead = Wire & { fromStraight: number; toStraight: number; plugs: [Plug, Plug] }
type Accept = (copy: Installation) => boolean
const vec = (a: number[]) => new V(...a)
const pins = (h: Wire, p: Plug) => (h.cores === 16 ? gpuPlugPins : grid([4, 4], p.pitch || 4.2))
const radius = (h: Wire, j: number) => (h.cores === 16 ? gpuWireRadius(j) : modelCoreDiameter(8) / 2)
const explicit = (h: Wire) => (h.minBendRadius ?? 0) > 0 || (h.maxBendDegPer10 ?? 0) > 0
const coreTurn = (h: Wire, r: number) => Math.max(10 * r, explicit(h) ? bendLimits(h).radius : 0)
const near = (a: number | undefined, b: number) => a !== undefined && Math.abs(a - b) < 1e-4
const point = (a: number[]) => a?.length === 3 && a.every(Number.isFinite)

export function plainGpuLead(h: Wire): h is StraightLead {
  return (
    !!h?.installed &&
    h.kind === 'wire' &&
    h.family === 'gpu' &&
    h.plugs?.length === 2 &&
    ((h.cores === 16 &&
      (h.termination === 'gpu16' || (!h.termination && h.datumGrade === 'inferred')) &&
      h.plugs[0]?.keyed === true) ||
      (h.cores === 8 && h.termination === 'pcie8' && h.plugs.every((p) => p?.pins === 8))) &&
    !h.boot &&
    !h.commonPlug &&
    !h.terminal &&
    !h.deviceGuide &&
    !h.bundle &&
    !h.joint &&
    !h.fixed?.length &&
    !h.unavailable &&
    !h.factoryHarness &&
    !h.factoryRoute &&
    !h.pseudoTerm &&
    h.plugs.every((p, i) => {
      const key = i ? 'to' : 'from'
      return (
        p &&
        !p.elbow &&
        point(p.at) &&
        point(p.axis) &&
        point(p.up) &&
        point(h[key]) &&
        point(h[`${key}Axis`]) &&
        norm(h[`${key}Axis`], p.axis) < 1e-5 &&
        near(vec(p.axis).length(), 1) &&
        near(vec(p.up).length(), 1) &&
        near(vec(p.axis).dot(vec(p.up)), 0) &&
        Number.isFinite(p.depth) &&
        p.depth > 0 &&
        Number.isFinite(h[`${key}Straight`]!) &&
        (h[`${key}Straight`] ?? 0) > 0 &&
        norm(vec(p.at).addScaledVector(vec(p.axis), p.depth).toArray(), h[key]) < 0.001
      )
    })
  )
}

// A twin cable still has one common 12+4 destination. Only report its
// clearance here. It is never eligible for an independent return per half.
function twinExit(h: Wire) {
  const p = h?.commonPlug
  if (
    !h?.installed ||
    h.kind !== 'wire' ||
    h.family !== 'gpu' ||
    h.termination !== 'gpu-twin' ||
    !h.bundle ||
    h.unavailable ||
    h.cores !== 8 ||
    !p?.keyed ||
    p.pins !== 16 ||
    p.elbow ||
    h.boot ||
    !point(p.at) ||
    !point(p.axis) ||
    !point(p.up) ||
    !point(h.to) ||
    !point(h.toAxis) ||
    !(p.depth > 0 && (h.toStraight ?? 0) > 0 && (h.fromStraight ?? 0) > 0) ||
    !point(h.from) ||
    !point(h.fromAxis) ||
    norm(p.axis, h.toAxis) > 1e-5
  )
    return
  const { x, y, z } = localBasis(p)
  const shift = vec(h.to).sub(vec(p.at)).addScaledVector(z, -p.depth)
  if (!near(Math.abs(shift.dot(x)), 4.5) || !near(shift.dot(y), 0) || !near(shift.dot(z), 0)) return
  return { plug: p, shift: shift.dot(x) }
}

// A full panel can be inside the nominal enclosure. Only use its inner
// face when it spans the socket and turn, never a bar or a local keepout.
function panelPlane(
  bounds: Bounds,
  boxes: Barrier[] | undefined,
  k: 0 | 1 | 2,
  sign: number,
  start: Vector3,
) {
  const edge = (sign > 0 ? bounds.max : bounds.min)[k]
  let plane = edge
  for (const b of boxes || []) {
    if (!point(b.min) || !point(b.max) || b.max[k]! - b.min[k]! > 10) continue
    const face = (sign > 0 ? b.min : b.max)[k]
    if ((edge - face) * sign > 10 || (plane - face) * sign <= 0) continue
    if (
      start
        .toArray()
        .every(
          (p, j) =>
            j === k ||
            (b.max[j]! - b.min[j]! >= (bounds.max[j]! - bounds.min[j]!) * 0.6 &&
              p > b.min[j]! + 12 &&
              p < b.max[j]! - 12),
        )
    )
      plane = face
  }
  return plane
}

export function exitMessage(space: ExitClearance) {
  const face = space.axis === 2 ? '侧板' : '机箱内壁'
  const prefix = (space.end === 'from' ? '电源端' : '显卡端') + '朝向' + face
  if (space.short <= 0) return prefix + '，直出段后的整束回弯尚未通过逐芯校验。'
  return (
    prefix +
    '，保留直出段后，单芯弯折净空估算还差约 ' +
    Math.max(0.1, Math.round(space.short * 10) / 10) +
    ' mm'
  )
}

// The first tangent must turn parallel to a plane before heading back
// inside. Project each insulated core independently, including any tilt.
export function gpuClearances(h: Wire, bounds?: Bounds | null, boxes?: Barrier[]): ExitClearance[] {
  const twin = twinExit(h)
  if (!bounds || (!twin && !plainGpuLead(h)) || !point(bounds?.max) || !point(bounds?.min)) return []
  const out: ExitClearance[] = []
  const R = bendLimits(h).radius
  for (const [i, p] of twin ? [[1, twin.plug] as const] : h.plugs!.entries()) {
    const key = i ? 'to' : 'from',
      opp = i ? 'from' : 'to'
    const basis = localBasis(p),
      s = h[`${key}Straight`]!
    const start = vec(h[key]).addScaledVector(basis.z, s)
    const target = vec(h[opp]).addScaledVector(vec(h[`${opp}Axis`]), h[`${opp}Straight`]!)
    for (const k of [0, 1, 2] as const) {
      const d = p.axis[k],
        sign = Math.sign(d)
      if (Math.abs(d) < 1e-7 || (target.getComponent(k) - start.getComponent(k)) * sign > 0) continue
      const wall = panelPlane(bounds, boxes, k, sign, start),
        travel = sign * (wall - p.at[k]),
        available = sign * (wall - start.getComponent(k))
      const gain = 1 - Math.sqrt(Math.max(0, 1 - d * d))
      const round = R * gain + h.radius - available
      if (round < 1e-4) continue
      let need = -Infinity
      const pinGrid = twin
        ? gpuPlugPins.filter(([x]) => x * twin.shift > 0).map(([x, y]): Pair => [x - twin.shift, y])
        : pins(h, p)
      for (const [j, [x, y]] of pinGrid.entries()) {
        const r = radius(h, j),
          offset = sign * (x * basis.x.getComponent(k) + y * basis.y.getComponent(k))
        need = Math.max(need, offset + coreTurn(h, r) * gain + r)
      }
      const projection = Math.abs(d)
      out.push({
        end: key,
        axis: k,
        sign,
        travel,
        straight: p.depth + s,
        available,
        round,
        need,
        short: need - available,
        housing: h.cores === 16 || twin ? gpuShell(p.depth) : p.depth,
        projection,
        shared: !!twin,
      })
    }
  }
  return out.sort((a, b) => b.short - a.short)
}

// Make two tangent quarter circles joined by a panel-parallel run. At
// the return the pin frame is rotated 180 degrees about its broad axis.
// Offset rows follow concentric curves. They never exchange positions.
function turn(h: StraightLead, space: ExitClearance, direction: number, span: number, roll: number) {
  const end = space.end,
    back = end === 'to',
    i = back ? 1 : 0
  const plug = h.plugs[i],
    { x, y, z } = localBasis(plug),
    u = y.clone().multiplyScalar(direction)
  if (!near(Math.abs(plug.axis[space.axis]), 1)) return
  const grid = pins(h, plug)
  let lo = 0,
    hi = Infinity
  let packed = 1
  for (const [j, [, v]] of grid.entries()) {
    const r = radius(h, j)
    lo = Math.max(lo, v * direction + coreTurn(h, r) + 0.09)
    hi = Math.min(hi, space.available + v * direction - r - 0.045)
  }
  if (hi < lo) {
    // The rows can draw closer together at the apex. Keep the physical
    // pin spacing at both ends and at least two insulation radii mid-turn.
    packed = h.cores === 16 ? 0.69 : 0.72
    lo = 0
    hi = Infinity
    for (const [j, [, v]] of grid.entries()) {
      const r = radius(h, j),
        offset = v * direction * packed
      lo = Math.max(lo, offset + coreTurn(h, r) + 0.09)
      hi = Math.min(hi, space.available + offset - r - 0.045)
    }
    if (hi < lo) return
  }
  const r1 = lo + Math.min(3, (hi - lo) * 0.56),
    r2 = Math.max(r1, lo + roll)
  const base = vec(h[end]),
    straight = h[`${end}Straight`]
  const mid = base
    .clone()
    .addScaledVector(z, straight + r1 - r2)
    .addScaledVector(u, span + r1 + r2)
  const line = { ...h, plugs: h.plugs.slice(), strandDiameter: 2 * radius(h, 0) }
  line[end] = mid.toArray()
  line[`${end}Straight`] = 4
  line[`${end}Axis`] = z.clone().negate().toArray()
  line.plugs[i] = { ...plug, axis: line[`${end}Axis`], up: y.clone().negate().toArray() }
  // The untouched socket must keep its own straight length too. Start
  // the search outside it, restoring that run on every actual pin below.
  const other = back ? 'from' : 'to',
    op = h.plugs[back ? 0 : 1],
    axis = vec(op.axis)
  const restoreOther = straightRun(h, line, other)
  function connect(t: Conductor) {
    const at = vec(back ? t.p.at(-1)! : t.p[0]!).sub(mid)
    const a = at.dot(x),
      b = -at.dot(y)
    const pin = grid.findIndex(([px, py]) => near(a, px) && near(b, py))
    if (pin < 0 || !near(t.r, radius(h, pin))) return
    const far = vec(back ? t.p[0]! : t.p.at(-1)!)
    const delta = far.clone().sub(vec(line[other])),
      basis = localBasis(op)
    const farPin = pins(h, op).findIndex(
      ([px, py]) => near(delta.dot(basis.x), px) && near(delta.dot(basis.y), py),
    )
    if (farPin < 0 || !near(t.r, radius(h, farPin)) || !near(delta.dot(axis), 0)) return
    restoreOther(t)
    const points: Triple[] = []
    const lane = base.clone().addScaledVector(x, a)
    const append = (along: number, cross: number) =>
      points.push(lane.clone().addScaledVector(z, along).addScaledVector(u, cross).toArray())
    const offset = b * direction,
      R = r1 - offset * packed,
      S = r2 - offset * packed
    const shift = offset * (1 - packed),
      bridge = span - 2 * shift
    const L = Math.ceil(straight / 1.5)
    for (let j = 0; j <= L; j++) append((straight * j) / L, offset)
    const N = 24
    for (let j = 1; j <= N; j++) {
      const angle = (j * Math.PI) / (2 * N)
      append(straight + R * Math.sin(angle), r1 + shift - R * Math.cos(angle))
    }
    const M = Math.ceil(span / 1.5)
    for (let j = 1; j <= M; j++) append(straight + R, r1 + shift + (bridge * j) / M)
    for (let j = 1; j < N; j++) {
      const angle = (j * Math.PI) / (2 * N)
      append(straight + r1 - r2 + S * Math.cos(angle), r1 + span - shift + S * Math.sin(angle))
    }
    if (h.cores === 16)
      t[back ? 'tail' : 'lead'] = vec(points[0]!)
        .addScaledVector(z, gpuShell(plug.depth) - plug.depth - 0.16)
        .toArray()
    t.p = back ? t.p.concat(points.reverse()) : points.concat(t.p)
    return true
  }
  return { line, connect }
}

// Each end gets a preferred run. A near drive cage or panel can consume
// the room needed to turn even at the opposite socket. Estimate that
// space from the installed solids. All candidates still go through the
// same per-strand sweep, including the real cage cut-outs.
function approach(h: StraightLead, key: End, w: RoutingWorld) {
  const plug = h.plugs[key === 'to' ? 1 : 0]
  const axis = plug.axis.findIndex((a) => Math.abs(a) > 0.99999)
  if (!w.bounds || axis < 0) return Infinity
  const sign = Math.sign(plug.axis[axis]!)
  const at = plug.at
  let distance = sign * ((sign > 0 ? w.bounds.max : w.bounds.min)[axis]! - at[axis]!)
  for (const b of w.obstacles || []) {
    if (!point(b.min) || !point(b.max) || b.host === (key === 'to' ? 'gpu' : 'psu')) continue
    if (at.some((v, k) => k !== axis && (v < b.min[k]! - h.radius || v > b.max[k]! + h.radius))) continue
    const a = sign * ((sign > 0 ? b.min : b.max)[axis]! - at[axis]!)
    if (a > 0) distance = Math.min(distance, a)
  }
  return distance
}
// A local cage can obstruct the PSU end while the GPU has ample
// side-panel clearance. Only revisit a documented recommendation after
// the original exit failed. Preserve both plug frames, any explicit bend
// limit and the full device-side run. These are seeds for a swept check.
export function supplyTurns(h: Wire, world: RoutingWorld) {
  if (h.cores !== 16 || !plainGpuLead(h) || !guidance(h, 'from', h.plugs[0])) return []
  const room = approach(h, 'from', world) - h.plugs[0].depth
  const radius = coreTurn(h, gpuWireRadius(0))
  if (room >= h.fromStraight + radius + h.radius || room <= radius) return []
  const runs = [room - radius - 2 * h.radius, h.radius]
  return [...new Set(runs)]
    .filter((run) => run > 0 && run < h.fromStraight && run + radius < room)
    .map((fromStraight) => ({ ...h, fromStraight }))
}

function adapted(h: Wire, w: RoutingWorld, space: ExitClearance, variant = 0, fromReserve = 7) {
  if (h.cores !== 16 || h.commonPlug || !plainGpuLead(h)) return
  const custom = w.gpuCable === 'custom'
  let line: Wire = h
  for (const key of ['from', 'to'] as const) {
    const p = h.plugs[key === 'to' ? 1 : 0]
    if (!guidance(h, key, p) && (!custom || h.exitGuide)) continue
    const affected = key === space.end
    const min = coreTurn(h, gpuWireRadius(0))
    const legacy = p.depth + h[`${key}Straight`]!
    const available = affected ? space.travel : approach(h, key, w)
    const margin = affected ? min + 6.75 : min + 13
    const maxRun = available - margin
    const reserve = variant ? (key === 'from' ? fromReserve : 6) : Infinity
    const desired = Math.min(legacy, maxRun, p.depth + reserve)
    if (!(desired < legacy - 0.01)) continue
    const d = custom ? gpuShell(p.depth) + 3 * gpuWireRadius(0) * 2 : p.depth
    const reach = Math.max(d + 0.6, desired)
    if (custom && reach < p.depth + 1) line = rebase(line, key, d)
    const base = line.plugs![key === 'to' ? 1 : 0]!.depth
    line = { ...line, [`${key}Straight`]: reach - base }
  }
  return line === h ? undefined : line
}

export function cableFit(line: Wire, custom: boolean, tracks: Conductor[], ok: boolean) {
  if (
    line.kind !== 'wire' ||
    line.family !== 'gpu' ||
    line.unavailable ||
    line.boot ||
    line.deviceGuide ||
    !line.plugs?.length ||
    line.plugs.some((p) => p?.elbow)
  )
    return
  const shared = line.commonPlug?.pins === 16
  const a = line.plugs[0],
    b = shared ? line.commonPlug : line.plugs[1]
  if (!a || !b || b.elbow || line.fromStraight === undefined || line.toStraight === undefined) return
  const start = line.cores === 16 ? a.depth - gpuShell(a.depth) : 0
  const end = line.cores === 16 || shared ? b.depth - gpuShell(b.depth) : 0
  const from = start + line.fromStraight,
    to = end + line.toStraight
  if (![from, to].every(Number.isFinite)) return
  const guide = line.exitGuide?.mm,
    advisory = shared ? to : Math.min(from, to)
  const fit: NonNullable<RouteReport['cableFit']> = {
    mode: custom ? 'custom' : 'stock',
    from,
    to,
    guideEnds: shared ? 'to' : 'both',
    ...(shared && line.bundle ? { shared: line.bundle } : {}),
    belowGuide: !!(ok && guide !== undefined && guide > 0 && advisory < guide - 0.01),
  }
  if (custom && ok && tracks?.length === line.cores) {
    // The rendered bridge from the shell to the search origin belongs
    // to the conductor. Do not count the tiny rendering overlap inside.
    fit.customLengths = tracks.map((t) => Math.round((polylen(t.p) + start + end) * 10) / 10)
  }
  return fit
}

// A shroud can be a better approach than a distant tray cutout when a
// drive cage sits directly in front of the modular sockets. Start at an
// evidenced opening, never a case-specific point. All offsets are seeds
// for the strand solver, not additional limits on the finished cable.
function deckReturn(d: Installation, i: number, space: ExitClearance, h: StraightLead, accept: Accept) {
  const w = d.world
  if (
    h.cores !== 16 ||
    space.end !== 'to' ||
    space.axis !== 2 ||
    !near(Math.abs(h.fromAxis[0]), 1) ||
    !near(Math.abs(h.toAxis[2]), 1) ||
    !near(Math.abs(localBasis(h.plugs[1]).y.y), 1)
  )
    return
  const sx = Math.sign(h.fromAxis[0]),
    sz = Math.sign(h.toAxis[2])
  const passage = h.routes?.find(
    (r) =>
      r.via?.length === 1 &&
      (!h.requiredWindow || h.requiredWindow === r.via[0]) &&
      w.tray?.windows?.some((g) => g.id === r.via?.[0] && g.axis === 1 && g.owner === 'deck'),
  )
  if (!passage) return
  const gate = w.tray?.windows.find((g) => g.id === passage.via?.[0])
  if (!gate) return
  // Prefer ordinary rear routing whenever the first turn fits behind the
  // cage. If a neighbouring lead already crossed here, try a separate lane.
  const occupied = d.sol.some(
    (s, j) =>
      j !== i && s.line.family === 'gpu' && s.report.ok && s.report.through?.some((t) => t.id === gate.id),
  )
  const depth = h.plugs[0].depth + h.fromStraight
  if (
    !occupied &&
    !h.requiredWindow &&
    approach(h, 'from', w) >= depth + coreTurn(h, gpuWireRadius(0)) + h.radius
  )
    return
  const [gx, gy, gz] = gate.at
  const up = Math.sign(h.to[1] - h.from[1])
  if ((gy - h.from[1]) * up < 24 || (h.to[1] - gy) * up < 76 || (h.from[2] - gz) * sz < 20) return
  const dir = -up * Math.sign(localBasis(h.plugs[1]).y.y)
  const probes: [number, number, number, number, number][] = [
    // PSU straight reserve, offset in the wire bay, GPU descent,
    // lateral shift in the aperture and smoothing pass.
    [4, -4, 59, 0, 1],
    [5, 0, 59, -5, 1],
    [7, 0, 46, 11, 0],
  ]
  if (w.gpuCable === 'custom') probes.push([-3, -4, 46, 0, 0])
  // Move the PSU elbow two millimetres along its axis before abandoning
  // the centred shroud opening. The same clearance tests apply.
  probes.push([6, -4, 59, 0, 1])
  for (const [reserve, shift, span, slide, n] of probes) {
    const line = adapted(h, w, space, 1, reserve)
    if (!line || !plainGpuLead(line)) continue
    const fit = adjustSpace(line, space)
    if (fit.short > 0) continue
    const elbow = turn(line, fit, dir, span, 3 + n)
    if (!elbow) continue
    const [a, b, c] = elbow.line.from,
      [x, y, z] = elbow.line.to
    const half = gate.size[0] / 2 - h.radius
    if (half <= 0 || (y - gy) * up <= 18) continue
    const tx = gx + Math.max(-half, Math.min(half, x + slide * sx - gx))
    const lane = b + shift * up,
      xa = a + 14 * sx
    const band = gy + up * Math.min(81, (y - gy) * up - 12)
    const points: Triple[] = [
      [xa, lane, c - 18 * sz],
      [xa - 5 * sx, lane, gz + 5 * sz],
      [tx, b + 13 * up, gz],
      [tx, gy - 10 * up, gz],
      [tx, gy + 15 * up, gz],
      [x, band, gz + 13 * sz],
      [x, y - 4 * up, z - 55 * sz],
    ]
    const next = attemptTurn(d, i, line, elbow, fit, accept, n, '', points, gate.id)
    if (next) return next
  }
}

function adjustSpace(line: StraightLead, space: ExitClearance) {
  const p = line.plugs[space.end === 'to' ? 1 : 0],
    straight = p.depth + (space.end === 'to' ? line.toStraight : line.fromStraight)
  const delta = (space.straight - straight) * space.projection
  return {
    ...space,
    straight,
    available: space.available + delta,
    short: space.short - delta,
    round: space.round - delta,
  }
}

export function flatReturn(d: Installation, i: number, spaces: ExitClearance[], accept: Accept) {
  const space = spaces[0],
    h = d.sol[i]!.line,
    w = d.world
  if (!space || spaces.length !== 1 || !plainGpuLead(h)) return
  if (space.short <= 0) {
    const exact = tryReturn(d, i, space, h, accept)
    if (exact) return exact
  }
  const viaDeck = deckReturn(d, i, space, h, accept)
  if (viaDeck) return viaDeck
  for (const variant of [0, 1]) {
    const line = adapted(h, w, space, variant)
    if (!line || !plainGpuLead(line)) continue
    const adjusted = adjustSpace(line, space)
    if (adjusted.short > 0) continue
    const alt = tryReturn(d, i, adjusted, line, accept, variant)
    if (alt) return alt
  }
}
function tryReturn(
  d: Installation,
  i: number,
  space: ExitClearance,
  h: StraightLead,
  accept: Accept,
  variant?: number,
) {
  const w = d.world
  const gate = h.requiredWindow || h.routes?.find((q) => q.via?.length)?.via?.at(-1)
  const target = w.tray?.windows?.find((g) => g.id === gate)?.at || h[space.end === 'from' ? 'to' : 'from']
  const { y } = localBasis(h.plugs[space.end === 'to' ? 1 : 0])
  const first = Math.sign(vec(target).sub(vec(h[space.end])).dot(y)) || 1
  const spans = variant === undefined ? [22, 41, 11, 59, 32, 75] : variant === 0 ? [22, 41, 11] : [22, 59, 32]
  for (const [n, span] of spans.entries()) {
    for (const direction of [first, -first]) {
      const elbow = turn(h, space, direction, span, 3 + (n % 3))
      if (!elbow) continue
      const query = h.requiredWindow || (n <= 1 ? gate : '') || ''
      const next = attemptTurn(d, i, h, elbow, space, accept, n, query)
      if (next) return next
    }
  }
}
function attemptTurn(
  d: Installation,
  i: number,
  h: Wire,
  elbow: NonNullable<ReturnType<typeof turn>>,
  space: ExitClearance,
  accept: Accept,
  n: number | undefined,
  query: string,
  points?: Triple[],
  required = h.requiredWindow,
) {
  const copy = { ...d, sol: d.sol.slice() }
  const reply = solveOne(copy, i, query, {
    searchLine: elbow.line,
    count: 1,
    seed: n,
    pitch: 3.65,
    steps: 130000,
    fieldScale: 0.7,
    limit: points ? 76 : 68,
    points,
    sag: 0.28,
  })
  if (!reply.success) return
  const next = reply.solution,
    tracks = next.tracks
  if (tracks.length !== h.cores || !tracks.every(elbow.connect)) return
  restore(next, h)
  if (required && !hits(tracks, d.world.tray).some((v) => v.id === required)) return
  if (accept(copy)) {
    next.clearance = space
    return next
  }
}
// A common inclined plug may point straight at a floor. Roll both pin
// rows around the same broad axis until the harness is tangent to the
// panel. The short axis of each cavity then has its own concentric arc.
// When the fan side and the panel form a shallow slot, keep the two
// pin banks side by side. Carry each bank beyond the end of the card
// before returning to the modular face. Work in the frame formed by the
// card edge, the outward panel normal and the PSU connector direction.
function sideReturn(world: RoutingWorld, lead: Wire, line: Wire, space: ExitClearance) {
  if (!world.bounds || lead.requiredWindow || space.projection >= 0.999) return
  const face = new V().setComponent(space.axis, space.sign)
  const along = vec(line.toAxis),
    down = vec(line.fromAxis)
  if (
    Math.abs(along.dot(down)) > 1e-4 ||
    Math.abs(face.dot(down)) > 1e-4 ||
    Math.abs(face.dot(along)) > 1e-4 ||
    Math.max(...along.toArray().map(Math.abs)) < 0.999
  )
    return
  const span = (box: Barrier, v: Vector3) => {
    const e = v.toArray()
    return e.reduce((s, x, k) => s + x * (x < 0 ? box.min : box.max)[k]!, 0)
  }
  const card = world.obstacles?.filter((b) => b.host === (lead.owner || 'gpu'))
  if (!card?.length) return
  const edge = Math.max(...card.map((b) => span(b, along)))
  const faceAt = Math.max(...card.map((b) => span(b, face)))
  const a = vec(line.from),
    b = vec(line.to),
    r = lead.radius
  const sx = a.dot(along),
    sy = a.dot(down),
    sz = a.dot(face),
    tx = b.dot(along),
    ty = b.dot(down),
    tz = b.dot(face)
  if (
    tz <= faceAt ||
    tz - faceAt > 3 * r ||
    edge - tx < 6 * r ||
    ty - sy < 8 * r ||
    tz - sz < 8 * r ||
    Math.abs(sx - edge) > 8 * r
  )
    return
  const x = Math.min(edge + 5 * r, span(world.bounds, along) - 4 * r)
  if (x - edge < 2 * r) return
  const points = (
    [
      [Math.max(sx + 2 * r, edge - 1.3 * r), sy + 4.6 * r, sz],
      [x, sy + 5.7 * r, sz + 4.4 * r],
      [x + 1.5 * r, ty - 2 * r, sz + 0.4 * (tz - sz)],
      [x + 1.7 * r, ty, tz - 4.8 * r],
      [x, ty, tz],
      [edge - 3 * r, ty, tz],
      [(edge + tx) * 0.5, ty, tz],
    ] satisfies Triple[]
  ).map(([u, v, w]) =>
    along.clone().multiplyScalar(u).addScaledVector(down, v).addScaledVector(face, w).toArray(),
  )
  return { points, edge, along }
}

// Move only the boundary between the axial wire allowance and the
// deformable segment. The rigid shell, key and pin datums stay intact.
export function slantedAllowance(h: Wire, world: RoutingWorld) {
  if (
    world.gpuCable !== 'custom' ||
    !twinExit(h) ||
    !h.commonPlug ||
    h.terminal ||
    h.factoryHarness ||
    h.factoryRoute ||
    h.joint ||
    h.fixed?.length ||
    h.deviceGuide ||
    h.plugs?.[0]?.elbow
  )
    return h
  const space = gpuClearances(h, world.bounds, world.obstacles)[0]
  if (
    !space ||
    space.projection < 0.05 ||
    space.projection >= 0.999 ||
    space.travel >= space.projection * h.commonPlug.depth + space.need
  )
    return h
  return rebase(h, 'to', gpuShell(h.commonPlug.depth) + 0.35)
}

function sweptExit(h: Wire, line: Wire, space: ExitClearance, custom: boolean) {
  const p = h.commonPlug!,
    end = vec(h.to)
  const { x, y, z } = localBasis(p)
  const { axis: k, sign, travel, projection } = space
  if (!(projection > 0.05 && projection < 0.999) || Math.abs(x.getComponent(k)) > 1e-5) return
  const direction = -sign * Math.sign(y.getComponent(k))
  const u = y.clone().multiplyScalar(direction)
  const angle = Math.asin(projection),
    c = Math.cos(angle)
  const r = modelCoreDiameter(8) / 2
  const tight = custom && p.depth < gpuShell(p.depth) + modelCoreDiameter(8)
  const R =
    coreTurn(h, r) +
    Math.max(...gpuPlugPins.map(([, b]) => b * direction)) +
    (tight ? 0.45 : custom ? 2.2 : 0.55)
  const rim = Math.max(...gpuPlugPins.map(([, b]) => -direction * b + r))
  const margin = tight ? 0.22 : custom ? 1.3 : 0.6
  const S = Math.min(h.toStraight!, (travel - rim - R * (1 - c) - margin) / projection - p.depth)
  if (!(S > 0.12)) return
  const shift = end.clone().sub(vec(p.at)).dot(x)
  const at = end
    .clone()
    .addScaledVector(z, S + R * projection)
    .addScaledVector(u, R * (1 - c))
  const tangent = z.clone().multiplyScalar(c).addScaledVector(u, projection)
  const up = u.clone().multiplyScalar(c).addScaledVector(z, -projection).multiplyScalar(direction)
  line.to = at.toArray()
  line.toAxis = tangent.toArray()
  line.toStraight = 5
  line.commonPlug = {
    ...p,
    at: at.clone().addScaledVector(x, -shift).toArray(),
    axis: line.toAxis,
    up: up.toArray(),
  }
  function restore(t: Conductor) {
    const diff = vec(t.p.at(-1)!).sub(at)
    const a = diff.dot(x),
      b = diff.dot(up)
    if (!near(diff.dot(tangent), 0) || !gpuPlugPins.some(([px, py]) => near(px, a + shift) && near(py, b)))
      return false
    const radius = R - b * direction
    const origin = end.clone().addScaledVector(x, a),
      N = Math.ceil(angle * 16)
    const q = (phi: number) =>
      origin
        .clone()
        .addScaledVector(z, S + radius * Math.sin(phi))
        .addScaledVector(u, R - radius * Math.cos(phi))
        .toArray()
    for (let j = N - 1; j >= 0; j--) t.p.push(q((angle * j) / N))
    const base = origin.addScaledVector(y, b)
    t.p.push(base.toArray())
    t.tail = base.addScaledVector(z, gpuShell(p.depth) - p.depth - 0.16).toArray()
    return true
  }
  return { restore, straight: S }
}

// The original depth includes exposed cable. On a made-to-length lead
// the flexible search can start earlier on that same axis. The mating
// plane, keyed frame and entire physical housing must remain fixed.
function rebase(h: Wire, key: End, depth: number): Wire {
  const i = key === 'from' ? 0 : 1
  const shared = i === 1 && h.commonPlug
  const plug = shared || h.plugs?.[i]
  if (!plug) return h
  const delta = depth - plug.depth
  if (delta >= 0 || depth <= gpuShell(plug.depth)) return h
  const p = { ...plug, depth }
  const term = shared ? { commonPlug: p } : { plugs: h.plugs?.map((v, j) => (i === j ? p : v)) }
  return {
    ...h,
    ...term,
    [key]: vec(h[key]).addScaledVector(vec(plug.axis), delta).toArray(),
    [`${key}Straight`]: h[`${key}Straight`]! - delta,
  }
}
function guidance(h: Wire, key: End, p?: Plug) {
  const n = h.exitGuide?.mm
  return (
    !!p &&
    n !== undefined &&
    Number.isFinite(n) &&
    n > 0 &&
    h.exitGuide?.source?.startsWith?.('https://') &&
    near(p.depth + h[`${key}Straight`]!, gpuShell(p.depth) + n)
  )
}
// The moulded end is indivisible, but its two sets of eight wires have
// separate modular sockets. Search on a copy, keeping both straight runs,
// and accept only after checking both halves against the same scene.
export function pairedReturn(
  d: Installation,
  i: number,
  accept: (copy: Installation, group: number[]) => boolean,
) {
  const row = d.sol[i]!,
    h = row.line,
    slot = twinExit(h)
  const custom = d.world.gpuCable === 'custom'
  const sweep = !!row.report.exitWall
  if (!slot || row.report.ok || (row.report.blockedConnector && !sweep) || !h.psuPort) return
  if (sweep && !guidance(h, 'to', slot.plug) && (!custom || h.exitGuide)) return
  const group = d.sol.flatMap((s, k) => (s.line.bundle === h.bundle ? [k] : []))
  if (group.length !== 2 || group[0] !== i) return
  const j = group[1]!,
    other = d.sol[j]!,
    line = other.line,
    second = twinExit(line)
  if (
    !second ||
    other.report.ok ||
    !!other.report.exitWall !== sweep ||
    (other.report.blockedConnector && !sweep) ||
    (sweep && (!custom || line.exitGuide) && second && !guidance(line, 'to', second.plug)) ||
    !line.psuPort ||
    line.psuPort === h.psuPort ||
    slot.shift * second.shift >= 0 ||
    (['at', 'up', 'axis'] as const).some((key) => norm(slot.plug[key], second.plug[key]) > 0.001)
  )
    return
  for (const k of group) {
    const t = d.sol[k]!.line
    if (
      t.plugs?.length !== 1 ||
      t.plugs[0]?.elbow ||
      t.deviceGuide ||
      t.terminal ||
      t.fixed?.length ||
      t.joint ||
      t.factoryHarness ||
      t.factoryRoute
    )
      return
  }
  const space = sweep && gpuClearances(h, d.world.bounds, d.world.obstacles)[0]
  if (sweep && !space) return
  for (const order of [group, [j, i]]) {
    const copy = { ...d, sol: d.sol.slice() }
    const ready: [number, InstalledWire][] = []
    for (const k of order) {
      const original = d.sol[k]!.line
      const raw =
        sweep && custom
          ? rebase(original, 'to', gpuShell(original.commonPlug!.depth) + 6 * modelCoreDiameter(8))
          : original
      const line = { ...raw, strandDiameter: modelCoreDiameter(8) }
      const fromRun = straightRun(raw, line, 'from')
      const bent = space ? sweptExit(raw, line, space, custom) : null
      if (sweep && !bent) break
      const lead = bent ? { ...raw, toStraight: bent.straight } : raw
      const toRun = bent ? bent.restore : straightRun(lead, line, 'to')
      const guide = bent && space && frontRise(d.world, lead, line, space, order[0] === i ? 0 : 1)
      const side = !guide && bent && space && sideReturn(d.world, lead, line, space)
      const guidePath = guide || side
      const reply = solveOne(copy, k, lead.requiredWindow || '', {
        searchLine: line,
        ...(guidePath ? { points: guidePath.points, count: 2, sag: side ? 0.1 : 0.2 } : { count: 3 }),
        pitch: 3.4,
        limit: 76,
        fieldScale: 0.72,
        steps: 150000,
      })
      if (!reply.success) break
      const s = reply.solution
      if (s.tracks.length !== 8) break
      for (const t of s.tracks) fromRun(t)
      if (s.tracks.some((t) => toRun(t) === false)) break
      if (lead.requiredWindow && !hits(s.tracks, d.world.tray).some((v) => v.id === lead.requiredWindow))
        break
      restore(s, lead)
      if (guide) {
        // A solver can smooth a guide away. Credit the reference only
        // if every strand actually passes the front edge of the card.
        if (!s.tracks.every((t) => t.p.some((p) => p[0] > guide.edge + t.r))) break
        s.frontRise = { label: guide.label, evidence: guide.evidence }
      }
      if (side) {
        if (!s.tracks.every((t) => t.p.some((p) => vec(p).dot(side.along) > side.edge + t.r))) break
        s.sideReturn = true
      }
      ready.push([k, s])
    }
    if (ready.length === 2 && accept(copy, group)) return ready
  }
}
function straightRun(lead: Wire, line: Wire, key: End) {
  const back = key === 'to',
    axis = vec(lead[`${key}Axis`]),
    length = lead[`${key}Straight`]!
  const n = Math.ceil(length / 1.5)
  line[key] = vec(lead[key]).addScaledVector(axis, length).toArray()
  line[`${key}Straight`] = 3
  return (t: Conductor): boolean => {
    const end = vec(back ? t.p.at(-1)! : t.p[0]!)
    const run = Array.from({ length: n }, (_, j) =>
      end
        .clone()
        .addScaledVector(axis, -length * (1 - j / n))
        .toArray(),
    )
    const label = back ? 'tail' : 'lead'
    if (t[label]) t[label] = vec(t[label]).addScaledVector(axis, -length).toArray()
    t.p = back ? t.p.concat(run.reverse()) : run.concat(t.p)
    return true
  }
}
function restore(s: InstalledWire, h: Wire) {
  s.line = h
  const tracks = s.tracks
  s.center = tracks[0]!.p.map((p, j) =>
    map3(p, (_, k) => tracks.reduce((a, t) => a + t.p[j]![k]!, 0) / tracks.length),
  )
}
