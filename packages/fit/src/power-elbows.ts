import { completeWire } from './wire-state.ts'
import type {
  Wire,
  RouteScene,
  RouteReport,
  Plug,
  Barrier,
  Triple,
  Elbow,
  WireFitting,
  Pair,
  ProposedWire,
  MeasuredWire,
} from './types.ts'
import { PowerPlug, gpu16Lead } from './specs-power.ts'
// A side exit is a different, pre-terminated cable. Never bend a straight
// lead at its crimp, rotate the key, or reinterpret a PSU-side pinout.
// These generic envelopes are estimates in mm, not bundled accessories.
import { Box3, Matrix3, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import { sideExits, rimOptions } from './side-exits.ts'
import { gpuShell, localBasis } from './conductors.ts'

const profiles: Partial<Record<string, { cores: number; family: string; reach: number }>> = {
  [PowerPlug.PCIE6]: { cores: 6, family: 'pcie', reach: 12 },
  [PowerPlug.PCIE8]: { cores: 8, family: 'gpu', reach: 14 },
  [PowerPlug.EPS8]: { cores: 8, family: 'eps', reach: 14 },
}
function profileOf(line: Wire) {
  const key = PowerPlug.of(line?.termination)
  const profile = key && profiles[key]
  if (profile && line.cores === profile.cores && line.family === profile.family) return profile
}
const finite3 = (a: number[]) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const v = (a: number[]) => new Vector3(...a)

// Both branches terminate in a single keyed 12+4 housing. Catalog photos
// establish the exit side but not the installed envelope. A generic boot
// cannot substitute for the complete cable, at either end.
const keyedGpuLead = (line: Wire) =>
  gpu16Lead(line.termination) || line.commonPlug?.pins === 16 || (line.family === 'gpu' && line.cores === 16)

export function fittedProposal(line: ProposedWire, report: Partial<RouteReport>): ProposedWire {
  const lead = line.lightChain && report.chainEnd ? { ...line, ...report.chainEnd } : line
  if (completeWire(lead)) return fittedLine(lead, report)
  if (
    lead.lengthMode === 'free' &&
    lead.from &&
    lead.fromAxis &&
    lead.to &&
    lead.toAxis &&
    lead.radius != null
  ) {
    const normalized = { ...lead, length: 10000 }
    if (completeWire(normalized)) return fittedLine(normalized, report)
  }
  return line
}
export function fittedLine(h: MeasuredWire, report: Partial<RouteReport>): MeasuredWire
export function fittedLine(h: Wire, report: Partial<RouteReport>): Wire
export function fittedLine(h: Wire, report: Partial<RouteReport>): Wire {
  // Use the same bend and free length that the chosen loose lead passed.
  // Explicit sleeve and bend specifications always take precedence.
  const exit = report?.sharedExit
  if (
    exit &&
    h.termination === 'gpu-twin' &&
    h.commonPlug?.pins === 16 &&
    exit.straight > 0 &&
    exit.depth >= gpuShell(h.commonPlug.depth) &&
    exit.depth <= h.commonPlug.depth
  ) {
    const p = h.commonPlug,
      delta = exit.depth - p.depth
    return {
      ...h,
      commonPlug: { ...p, depth: exit.depth },
      to: map3(h.to, (v, k) => v + p.axis[k] * delta),
      toStraight: exit.straight,
    }
  }
  const tail = report?.compactTail
  if (tail && h?.looseTail && !h.boot && !h.joint && !h.module && !h.minBendRadius && !h.maxBendDegPer10) {
    h = { ...h, minBendRadius: tail.minBendRadius, toStraight: tail.toStraight, bendGrade: 'inferred' }
  }
  if (
    h?.module &&
    report?.exitIndex != null &&
    Number.isInteger(report.exitIndex) &&
    h.outlets?.[report.exitIndex]
  ) {
    const { from, fromAxis } = h.outlets[report.exitIndex]!
    return { ...h, from, fromAxis }
  }
  if (h?.lightChain && report?.chainEnd) return { ...h, ...report.chainEnd }
  if (report?.swivel && h.swivel) return { ...h, from: report.swivel.from, fromAxis: report.swivel.fromAxis }
  if (keyedGpuLead(h) && (report?.elbow || report?.sourceElbow)) return h
  if (report?.outlet && h.plugs?.[0]) {
    const { from, fromAxis, psuPort, at } = report.outlet
    h = { ...h, from, fromAxis, psuPort, plugs: [{ ...h.plugs[0], at }, ...h.plugs.slice(1)] }
  }
  const e = report?.elbow,
    a = report?.sourceElbow
  if ((!e && !a) || !h.plugs?.length) return h
  const plugs = h.plugs.slice()
  const next: Wire = { ...h, plugs, budget: report.available, length: report.lengthLimit ?? h.length }
  if (a) {
    if (a.rim) plugs.unshift({ ...a.rim, elbow: a })
    else plugs[0] = { ...plugs[0]!, elbow: a }
    next.from = a.at
    next.fromAxis = a.axis
  }
  if (e) {
    if (h.commonPlug) next.commonPlug = { ...h.commonPlug, elbow: e }
    else plugs[plugs.length - 1] = { ...plugs.at(-1)!, elbow: e }
    next.to = e.at
    next.toAxis = e.axis
  }
  return next
}

import { map3 } from './axes.ts'
function hull(
  p: Pick<Plug, 'at' | 'axis' | 'up'>,
  offset: number,
  w: number,
  h: number,
  start: number,
  end: number,
): Barrier & { obb: OBB } {
  const { x, y, z } = localBasis(p)
  const rotation = new Matrix3().fromArray([...x.toArray(), ...y.toArray(), ...z.toArray()])
  const center = v(p.at)
    .addScaledVector(y, offset)
    .addScaledVector(z, (start + end) / 2)
  const half = new Vector3(w, h, end - start).multiplyScalar(0.5)
  const obb = new OBB(center, half, rotation)
  const span = [0, 1, 2].map(
    (i) =>
      Math.abs(x.getComponent(i)) * half.x +
      Math.abs(y.getComponent(i)) * half.y +
      Math.abs(z.getComponent(i)) * half.z,
  )
  return {
    obb,
    ...(span.some((a, i) => Math.abs(a - half.getComponent(i)) > 1e-6) &&
    [x, y, z].some((a) => Math.max(Math.abs(a.x), Math.abs(a.y), Math.abs(a.z)) < 0.999999)
      ? {
          inverse: rotation.clone().transpose(),
          local: { min: map3(half.toArray(), (q) => -q), max: half.toArray() },
        }
      : {}),
    min: map3(center.toArray(), (n, i) => n - span[i]!),
    max: map3(center.toArray(), (n, i) => n + span[i]!),
  }
}

// Two cable tails share one motherboard plug. Its long straight shell
// reaches well past either tail, including the area beside the last pins.
export function straightPlugShell(p?: Plug) {
  if (
    !p ||
    ![p.at, p.axis, p.up].every(finite3) ||
    !Array.isArray(p.size) ||
    p.size.length !== 2 ||
    ![...p.size, p.depth].every((n) => Number.isFinite(n) && n > 0) ||
    v(p.axis).cross(v(p.up)).lengthSq() < 1e-8
  )
    return
  return hull(p, 0, p.size[0], p.size[1], 0, p.depth)
}

export function straightBoardShell(line: Wire) {
  if (line?.family !== 'atx' || !line.bundle) return
  const shell = straightPlugShell(line.commonPlug)
  if (!shell) return
  shell.shared = line.bundle
  return shell
}

type Housing = Barrier & { obb: OBB }
function fittingRoom(
  bodies: Housing[],
  scene: RouteScene,
  seat?: Pick<Plug, 'at' | 'axis' | 'id'> & { line: Wire },
) {
  let room = Infinity
  const box = new Box3()
  for (const { obb, min, max } of bodies) {
    if (scene.bounds) {
      for (let i = 0; i < 3; i++)
        room = Math.min(room, min[i]! - scene.bounds.min[i]!, scene.bounds.max[i]! - max[i]!)
      if (room < -0.01) return
    }
    // Discount only the seating tolerance. The rest of the card (including
    // a different connector or a populated slot) remains a real obstacle.
    const fitted = obb.clone()
    fitted.halfSize.addScalar(-0.01)
    for (const b of scene.obstacles) {
      if (seat && b.outlet === seat.line) continue
      if (
        seat?.id &&
        b.label?.startsWith(seat.id + ' · ') &&
        b.max[2] <= seat.at[2] + 1.01 &&
        seat.axis[2] > 0.999
      )
        continue
      box.min.fromArray(b.min)
      box.max.fromArray(b.max)
      if (fitted.intersectsBox3(box)) return
    }
  }
  return Math.max(0, room)
}

function singleOptions(line: MeasuredWire, scene: RouteScene) {
  const p = line?.plugs?.[1]
  const profile = profileOf(line)
  if (
    !profile ||
    line.kind !== 'wire' ||
    line.lengthMode !== 'maximum' ||
    line.plugs?.length !== 2 ||
    !p ||
    ![p.at, p.axis, p.up].every(finite3) ||
    !Number.isFinite(p.depth) ||
    p.depth <= 0 ||
    !Array.isArray(p.size) ||
    p.size.length !== 2 ||
    !p.size.every((n) => Number.isFinite(n) && n > 0 && n <= 25) ||
    Math.abs(v(p.up).dot(v(p.axis))) > 0.001 ||
    p.elbow ||
    line.commonPlug ||
    line.joint
  )
    return []
  const { x, y, z } = localBasis(p)
  if (!x.lengthSq() || !y.lengthSq() || !z.lengthSq()) return []
  const options: {
    h: MeasuredWire
    bodies: Housing[]
    wall: number
    elbow: {
      side: '+x' | '-x' | '+y' | '-y'
      axis: Triple
      at: Triple
      up: Triple
      size: Pair
      rise: number
      reach: number
    }
  }[] = []
  const compact = PowerPlug.is(line.termination, PowerPlug.PCIE8) && line.plugs[0]?.pitch === 3
  const [w, h] = p.size,
    size: [number, number] = [9, 7.5]
  const key = v(p.at)
  // Two stock shapes per family. Insertion depth and rigid lateral travel
  // are both reserved before testing flexible length and strain relief.
  const dimensions: Pair[] = [
    [12, profile.reach],
    [20, profile.reach],
  ]
  if (compact) dimensions.push([22, 8.5])
  for (const [rise, reach] of dimensions) {
    const length = line.length + p.depth - rise - reach
    if (!(length > 0)) continue
    const main = hull(p, 0.6, w, h + 1.2, 0, rise + size[1] / 2)
    for (const [side, axis] of [
      ['+x', x],
      ['-x', x.clone().negate()],
      ['+y', y],
      ['-y', y.clone().negate()],
    ] as const) {
      if (reach <= (side.endsWith('x') ? w : p.size[1]) / 2 + 1) continue
      const at = key.clone().addScaledVector(z, rise).addScaledVector(axis, reach).toArray()
      const elbow = { side, axis: axis.toArray(), at, up: z.toArray(), size, rise, reach }
      const bodies = [main, hull(elbow, 0, ...size, -reach, 0)]
      const wall = fittingRoom(bodies, scene)
      if (wall === undefined) continue
      const available = line.budget == null ? null : length
      const h = fittedLine(line, { elbow, available, lengthLimit: length })
      options.push({ h, bodies, wall, elbow })
    }
  }
  return options
}

export function elbowOptions(line: MeasuredWire, scene: RouteScene): WireFitting[] {
  if (
    line?.kind !== 'wire' ||
    line.lengthMode !== 'maximum' ||
    !line.termination ||
    keyedGpuLead(line) ||
    line.module ||
    !line.plugs
  )
    return []
  const options: (Omit<WireFitting, 'bodies'> & { bodies: Housing[] })[] = [...singleOptions(line, scene)]
  type EndFit = { cost: number; wall: number; elbow?: Elbow; bodies: Housing[] }
  const src: EndFit[] = [],
    dst: EndFit[] = []
  for (const source of [false, true]) {
    for (const { p, elbow, signal } of [...sideExits(line, source), ...(source ? rimOptions(line) : [])]) {
      const { reach, top, size } = elbow
      const [w, h] = p.size
      const cap = hull(p, signal ? 0 : 0.6, w, h + (signal ? 0 : 1.2), 0, top)
      if (elbow.shared) cap.shared = line.bundle
      const bodies = [cap, hull(elbow, 0, ...size, -reach, 0)]
      for (const body of bodies) body.source = source
      const wall = fittingRoom(bodies, scene, { line, id: p.socketId || p.id, axis: p.axis, at: p.at })
      if (wall == null) continue
      const cost = elbow.rise + reach - p.depth
      ;(source ? src : dst).push({ bodies, wall, cost, elbow })
    }
  }
  function add(a: EndFit | null, b: EndFit | null) {
    const length = line.length - (a?.cost || 0) - (b?.cost || 0)
    if (!(length > 0)) return
    const data = {
      sourceElbow: a?.elbow,
      elbow: b?.elbow,
      available: line.budget == null ? null : length,
      lengthLimit: length,
    }
    const h = fittedLine(line, data)
    options.push({
      h,
      sourceElbow: data.sourceElbow,
      elbow: data.elbow,
      bodies: [...(a?.bodies || []), ...(b?.bodies || [])],
      wall: Math.min(a?.wall ?? Infinity, b?.wall ?? Infinity),
    })
  }
  for (const b of dst) add(null, b)
  const standard = options.filter((o) => o.elbow && !o.elbow.top)
  for (const a of src)
    for (const original of standard) {
      const b = {
        bodies: original.bodies,
        wall: original.wall,
        elbow: original.elbow,
        cost: line.length - original.h.length,
      }
      if (!a.bodies.some((t) => b.bodies.some((o) => t.obb.intersectsOBB(o.obb)))) add(a, b)
    }
  for (const a of src) add(a, null)
  for (const a of src)
    for (const b of dst)
      if (!a.bodies.some((t) => b.bodies.some((o) => t.obb.intersectsOBB(o.obb)))) add(a, b)
  return options
}

// Exchange socket locations, never leads. Identical insertion frames and
// depth are required so neither length allowance nor latch roll changes.
export function pairedOutlets(lines: ProposedWire[], i: number, j: number) {
  const a = lines[i],
    b = lines[j]
  if (
    !a?.outletBank ||
    a.outletBank !== b?.outletBank ||
    !completeWire(a) ||
    !completeWire(b) ||
    !a.psuPort ||
    !b.psuPort ||
    a.psuPort === b.psuPort ||
    !profileOf(a) ||
    !profileOf(b) ||
    a.plugs?.length !== 2 ||
    b.plugs?.length !== 2
  )
    return
  const p = a.plugs[0],
    q = b.plugs[0]
  if (
    !p ||
    !q ||
    !Number.isFinite(p.depth) ||
    p.depth !== q.depth ||
    !Number.isFinite(p.pitch) ||
    p.pitch !== q.pitch ||
    ![p.at, q.at, a.from, b.from, a.fromAxis, b.fromAxis].every(finite3)
  )
    return
  for (const key of ['size', 'axis', 'up'] as const) {
    const value = p[key]
    if (
      !Array.isArray(value) ||
      value.length !== q[key]?.length ||
      value.some(
        (x, k) => !Number.isFinite(x) || !Number.isFinite(q[key][k]) || Math.abs(x - q[key][k]!) > 0.001,
      )
    )
      return
  }
  const swap = (h: Wire) => ({ from: h.from, fromAxis: h.fromAxis, at: h.plugs![0]!.at, psuPort: h.psuPort })
  const outlets = new Map([
    [i, swap(b)],
    [j, swap(a)],
  ])
  const trial = lines.map((line, k) =>
    outlets.has(k) && completeWire(line) ? fittedLine(line, { outlet: outlets.get(k) }) : line,
  )
  return { trial, outlets }
}
