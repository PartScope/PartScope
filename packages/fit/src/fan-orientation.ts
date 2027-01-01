import { hasWireEndpoints } from './wire-state.ts'
import type { FanWiringContext, FanWiringSeat } from './fan-leads.ts'
import type { FanSite, FanInfo } from './hardware.ts'
import type {
  BuildConfig,
  Triple,
  AssemblyLayout,
  TurnSite,
  ExitVariant,
  LeadFrame,
  FanInput,
  RoutingWorld,
  Wire,
  Bounds,
  HintPath,
  ProposedWire,
} from './types.ts'
import type { Vector3 } from 'three'
import { Quaternion, Vector3 as V } from 'three'
import { radiatorFrame } from './loop-leads.ts'
import { fanSeat, matchesCaseFanPattern, matchesFanPitch } from './cooling.ts'
import { verifiedRotorTrial } from './cooling-fans.ts'
import { connectBank, type FanBankHeader } from './fan-chains.ts'
import { pumpMemoryGuides } from './fan-memory.ts'
import { fanOutlet, installFanOutlets } from './fan-outlet.ts'

import { map3, isPoint as vector } from './axes.ts'
const vec = (v: number[]) => new V(...v)
const validTurn = (q: number) => Number.isInteger(q) && q >= 0 && q < 4
const number = (x: number) => (Math.abs(x) < 1e-10 ? 0 : x)
const xyz = (v: Vector3) => map3(v.toArray(), number)

// Positive turns follow the mounted fan axis. This transform is a roll,
// never an airflow reversal or a reorientation of the radiator itself.
export function fanSpin(pivot: number[], axis: number[], quarter: number) {
  if (!validTurn(quarter) || !vector(pivot) || !vector(axis) || vec(axis).lengthSq() < 1e-9)
    throw Error('Invalid fan axis or turn')
  const c = vec(pivot),
    q = new Quaternion().setFromAxisAngle(vec(axis).normalize(), (quarter * Math.PI) / 2)
  return {
    point: (p: number[]) => xyz(vec(p).sub(c).applyQuaternion(q).add(c)),
    direction: (v: number[]) => xyz(vec(v).applyQuaternion(q)),
  }
}

export function mountingTurns(holes: number[][] | undefined, pivot: number[], axis: number[]) {
  if (
    !Array.isArray(holes) ||
    holes.length < 3 ||
    !holes.every(vector) ||
    !vector(pivot) ||
    !vector(axis) ||
    vec(axis).lengthSq() < 1e-9
  )
    return [0]
  const a = vec(axis).normalize(),
    arms = holes.map((p) => vec(p).sub(vec(pivot)).projectOnPlane(a))
  if (!arms.some((x) => arms.some((y) => x.clone().cross(y).lengthSq() > 1e-6))) return [0]
  return [0, 1, 2, 3].filter((t) => {
    const { point } = fanSpin(pivot, axis, t)
    const free = holes.slice()
    return holes.every((h) => {
      const w = vec(point(h))
      const i = free.findIndex((p) => vec(p).distanceTo(w) < 0.05)
      if (i < 0) return false
      free.splice(i, 1)
      return true
    })
  })
}

const direction = (frame: LeadFrame, d: number[]) => xyz(vec(d).applyQuaternion(frame.rot).normalize())
const target = (frame: LeadFrame, p: number[]) => xyz(vec(p).applyQuaternion(frame.rot).add(frame.center))
const all = [0, 1, 2, 3]
const fixedPart = /(?:^|-)(?:screws?|bolts?|guard|pins?|lock|fix|adapter|bracket|rail|clip|grille)(?:-|$)/i

// A scalar case pitch is a square drill pattern in the case/fan contract.
// Keyed mounts, paired rails and custom patterns require their own witnesses.
function caseTurns(seat: FanWiringSeat | undefined, fan?: FanInfo) {
  if (!seat || seat.pattern || seat.rail || seat.locked) return [0]
  if (seat.holes) return mountingTurns(seat.holes, seat.at, seat.into)
  if (fan && Array.isArray(fan.mountPatterns))
    return all.filter((q) => matchesCaseFanPattern(seat, fan, q) && matchesFanPitch(fan, seat.pitch, q))
  return [82.5, 105, 124.5, 125].includes(seat.pitch ?? 0) ? all : [0]
}

function factory(result: FanWiringContext, input: FanInput): TurnSite | undefined {
  const seat = result.v.chassis?.mounts?.fans?.find((f) => f.id === input.slot)
  if (!input.at || !input.axis || !seat || !vector(seat.at) || !vector(seat.into)) return
  const parts = (seat.hide || seat.installed || []).filter(
    (id) => !seat.retain?.includes(id) && !fixedPart.test(id),
  )
  if (!parts.length) return
  // On a slim fan a captive edge groove can run in the axial direction
  // inside the frame. Carry that fixed run to the face before bending it.
  const axial = vec(seat.into).normalize()
  const thickness = seat.installedThickness
  const reach = thickness == null ? 0 : thickness - input.at.clone().sub(vec(seat.at)).dot(axial)
  const distance = input.at.clone().sub(vec(seat.at)).projectOnPlane(axial).length()
  const groove =
    thickness != null &&
    input.axis.dot(axial) > 0.999 &&
    Math.abs(distance - seat.size / 2) < 2.5 &&
    reach > 0 &&
    reach <= thickness
  return {
    slot: input.slot,
    label: seat.label,
    role: 'chassis',
    part: 'case',
    parts,
    pivot: seat.at,
    axis: seat.into,
    source: xyz(input.at),
    dir: xyz(input.axis),
    ...(groove ? { overlap: reach } : {}),
    quarters: input.lead.chain || input.lead.rail ? [0] : caseTurns(seat),
  }
}

// Some wire-clip kits record the contacts as the tips of the two spring
// wires. Only infer a half turn when both clips are opposed, the mount is
// coaxial and all four tips describe the same square as the installed fan.
// Never fill in an explicitly asymmetric drilling pattern.
function clipTurns(site: FanSite, center: number[]) {
  if (site.holes != null || !(site.pitch > 0)) return [0]
  const axis = vec(site.into).normalize()
  for (const kit of site.mounts || []) {
    if (
      kit.size !== site.size ||
      kit.pitch !== site.pitch ||
      !vector(kit.at) ||
      vec(kit.at).distanceTo(vec(center)) > 0.05 ||
      !vector(kit.into) ||
      vec(kit.into).normalize().dot(axis) < 0.9999 ||
      kit.wires?.length !== 2 ||
      !kit.wires.every((w) => Array.isArray(w) && vector(w[0]) && vector(w.at(-1)))
    )
      continue
    const tips = kit.wires.flatMap((w) => [w[0]!, w.at(-1)!])
    const span = (i: number, j: number) => vec(tips[i]!).sub(vec(tips[j]!)).projectOnPlane(axis).length()
    if ([span(0, 1), span(2, 3)].some((n) => Math.abs(n - site.pitch) > 0.05)) continue
    if (mountingTurns(tips, center, site.into).length === 4) return [0, 2]
  }
  return [0]
}

function tower(result: FanWiringContext, layout: AssemblyLayout, input: FanInput): TurnSite | undefined {
  const frame = layout.plan.cooler?.[0]
  const site = result.v.cooler?.fanSites?.find((f) => 'cooler/' + f.id === input.slot)
  if (!input.at || !input.axis || !frame?.center || !frame.rot) return
  const pose = { rot: frame.rot, center: frame.center }
  if (!site?.fanParts?.length || !vector(site.into) || !vector(site.center || site.at)) return
  const center = site.center || site.at
  const parts = site.fanParts.filter((id) => !site.clipParts?.includes(id) && !site.screws?.includes(id))
  // The clips stay attached to the fins. Equal pitch alone is insufficient
  // for a slide, a keyed bracket or the rectangular rim of a round tower fan.
  const paired = site.mount === 'wire' && site.clipParts?.length === 2
  const allowed =
    paired && site.holes == null ? clipTurns(site, center) : mountingTurns(site.holes, center, site.into)
  // A four-hole pattern can still have a keyed frame. Intersect the
  // documented frame positions with the turns that register all bores.
  const screw = site.mount === 'screw' && site.holes?.length === 4 && Array.isArray(site.rollTurns)
  const quarters = paired
    ? allowed.filter(
        (q) =>
          (site.pitch === 105 && site.size === 120) ||
          (site.pitch === 82.5 && site.size === 92) ||
          q % 2 === 0,
      )
    : screw && !site.locked && site.rollTurns?.includes(0)
      ? allowed.filter((q) => site.rollTurns?.includes(q))
      : [0]
  return {
    slot: input.slot,
    label: site.label,
    role: 'cooler',
    part: 'tower',
    parts,
    pivot: target(pose, center),
    axis: direction(pose, site.into),
    source: xyz(input.at),
    dir: xyz(input.axis),
    quarters,
    zones: site.fanZones || [],
    ...(input.fixedOverlap ? { overlap: input.fixedOverlap } : {}),
  }
}

function radiator(result: FanWiringContext, input: FanInput): TurnSite[] | undefined {
  const cooler = result.v.cooler
  const rad = cooler?.radiator,
    pose = radiatorFrame(result.fit.case?.loop, true)
  if (!cooler || !rad?.fans?.length || !pose || !vector(rad.at) || !vector(input.lead.offset)) return []
  const chain = cooler.loopLeads?.fanChain || input.lead
  const slots = input.slots || [input.slot]
  const list: TurnSite[] = []
  for (const slot of slots) {
    const index = Number(slot.slice('cooler/rad-'.length)) - 1
    const fan = rad.fans[index]
    if (!fan?.frame || !fan.rotor || !vector(fan.axis) || !vector(fan.center)) return []
    const exit = chain.exits?.[index] || chain
    if (!vector(exit.offset) || !vector(exit.axis || chain.axis)) return []
    const local = vec(fanSeat(rad, fan).center).sub(vec(rad.at))
    const pivot = target(pose, xyz(local))
    const source = target(pose, xyz(local.add(vec(exit.offset))))
    const parts = [
      ...new Set(
        [fan.frame, fan.rotor, ...(fan.extra || []), ...(fan.padParts || [])]
          .flat()
          .filter((id) => !fixedPart.test(id)),
      ),
    ]
    list.push({
      slot,
      label: (input.location || '冷排风扇') + ' ' + (index + 1),
      role: 'cooler',
      part: 'radiator',
      parts,
      pivot,
      axis: direction(pose, fan.axis),
      source,
      dir: direction(pose, (exit.axis || chain.axis)!),
      quarters: mountingTurns(fan.holes, fan.center, fan.axis),
      ...(slots.length > 1 ? { bank: true } : {}),
    })
  }
  return list
}

function standalone(result: FanWiringContext, layout: AssemblyLayout, input: FanInput): TurnSite | undefined {
  const frame = input.frame
  if (
    !input.at ||
    !input.axis ||
    !frame ||
    !input.slot ||
    input.rail ||
    input.lead.rail ||
    input.lead.boot ||
    input.problem
  )
    return
  const unit = frame.host
    ? layout.swaps?.find((u) => u.assetKey === frame.assetKey && u.owner === frame.host)
    : result.fit.fanSet?.find((u) => u.choice.slot === input.slot)
  const fan = frame.info || unit?.info || result.v.fan
  if (
    !fan ||
    (fan.pattern && (frame.host || !fan.mountPatterns)) ||
    fan.removableKeys?.length ||
    fan.fanPairs ||
    fan.rail
  )
    return
  const base = unit?.choice?.quarter ?? frame.quarter ?? 0
  if (!validTurn(base)) return
  let quarters: number[]
  if (frame.host) {
    // A replacement needs a trial for the host mounting clip and fan pair.
    if (!unit || !('site' in unit) || !unit.site || !unit.row || !unit.verified) return
    const trial = verifiedRotorTrial(unit.site, unit.row, unit.choice)
    if (!trial?.turns?.includes(base)) return
    quarters = trial.turns
  } else {
    const seat = result.v.chassis?.mounts?.fans?.find((f) => f.id === input.slot)
    quarters = caseTurns(seat, fan)
    if (!quarters.includes(base)) return
  }
  return {
    slot: input.slot,
    label: input.location || input.device,
    role: frame.host || 'fan',
    part: frame.host ? (unit && 'site' in unit && unit.site?.radiator ? 'radiator' : 'tower') : 'case',
    parts: [],
    standalone: true,
    base,
    pivot: xyz(frame.center),
    axis: direction(frame, [0, 0, 1]),
    source: xyz(input.at),
    dir: xyz(input.axis),
    quarters,
  }
}

function applied(site: TurnSite, quarter: number): ExitVariant {
  const delta = (quarter - (site.base || 0) + 4) % 4
  const spin = fanSpin(site.pivot, site.axis, delta)
  const exit = spin.point(site.source),
    fromAxis = spin.direction(site.dir)
  const from = site.overlap ? xyz(vec(exit).addScaledVector(vec(fromAxis), site.overlap)) : exit
  return { ...site, quarter, delta, from, fromAxis, exit }
}

// Prefer the tray side of the rim, not a fixed corner of the board. When
// the fan is parallel to the tray, prefer an outlet towards the nearer edge.
function selectTurn(site: TurnSite, choices: undefined | Record<string, number> | null, plane: number) {
  const locked = choices?.[site.slot]
  if (locked != null && site.quarters.includes(locked)) return { ...applied(site, locked), manual: true }
  if (site.base && locked == null) return applied(site, site.base)
  const options = site.quarters.map((q) => applied(site, q))
  const cost = (t: ExitVariant) => {
    const a = t.fromAxis,
      p = t.from
    const edge = Math.abs(t.axis[2]) > 0.99 ? -(a[0] * t.pivot[0] + a[1] * t.pivot[1]) * 0.25 : 0
    const dist = Math.abs(p[2] + a[2] * 5 - plane)
    return dist + a[2] * (t.part === 'tower' ? 8 : 60) + edge + (t.delta ? 1 : 0)
  }
  const winner = options.reduce((best, t) => (cost(t) < cost(best) ? t : best))
  if (locked != null) winner.reason = '该角度与安装孔、卡扣或固定线束不匹配'
  return winner
}

// Only input instances are mutated. Shared catalog fan, lead and housing
// data are also used by the atlas, the fit checker and the next build.
export function orientFanInputs(
  result: FanWiringContext,
  layout: AssemblyLayout,
  config: BuildConfig,
  inputs: FanInput[],
) {
  const plane =
    result.fit?.case?.origin?.[2] ?? layout.center?.z ?? -(result.v.chassis?.size?.[2] || 200) * 0.35
  for (const input of inputs) {
    if (
      !input.at?.isVector3 ||
      !input.axis?.lengthSq() ||
      input.boot ||
      input.problem ||
      input.usage === 'pump'
    )
      continue
    let sites: (TurnSite | undefined)[] | undefined
    if (input.frame) sites = [standalone(result, layout, input)]
    else if (input.factory) sites = [factory(result, input)]
    else if (input.owner === 'cooler' && input.slot?.startsWith('cooler/rad-'))
      sites = radiator(result, input)
    else if (input.owner === 'cooler') sites = [tower(result, layout, input)]
    if (!sites?.length || !sites.every((s): s is TurnSite => !!s && !!vec(s.axis).lengthSq())) continue
    input.fanTurns = sites.map((s) => selectTurn(s, config?.routing?.turns, plane))
    const root = input.fanTurns[0]!
    input.at = vec(root.exit)
    input.axis = vec(root.fromAxis)
    if (input.factory && root.overlap) input.fixedOverlap = root.overlap
    if (!root.delta) continue
    const spin = fanSpin(root.pivot, root.axis, root.delta)
    if (input.rim) input.rim = spin.direction(input.rim)
    if (input.factory) {
      const { lead } = input
      input.lead = { ...lead, at: root.exit, axis: root.fromAxis }
      if (Array.isArray(lead.fixed) && lead.fixed.every(vector)) input.lead.fixed = lead.fixed.map(spin.point)
    }
  }
  return inputs
}

// Keep the tray keep-outs and the rendered tower in the same solved pose.
// Only zones bound to the fan move, never heat pipes, fins or clip zones.
function updateVolumes(lines: Pick<Wire, 'fanTurns'>[], space: RoutingWorld) {
  const zones = new Map<string, ReturnType<typeof fanSpin>>()
  for (const line of lines)
    for (const turn of line.fanTurns || []) {
      if (!turn.delta || !turn.zones?.length) continue
      const spin = fanSpin(turn.pivot, turn.axis, turn.delta)
      for (const id of turn.zones) zones.set(id, spin)
    }
  if (!zones.size || !space?.obstacles) return
  space.obstacles = space.obstacles.map((box) => {
    const spin = box.zoneId && zones.get(box.zoneId)
    if (!spin) return box
    const corners = Array.from({ length: 8 }, (_, i) =>
      spin.point(map3(box.min, (x, j) => (i & (1 << j) ? box.max[j] : x))),
    )
    const min = map3(box.min, (_, j) => Math.min(...corners.map((c) => c[j])))
    const max = map3(box.max, (_, j) => Math.max(...corners.map((c) => c[j])))
    return { ...box, min, max }
  })
}

// Coarse orientation takes place before header assignment. The assembled
// collision space subsequently knows about accessory trays, case walls and
// hose collars. Reject a blocked departure before committing a loose bend.
// The full sweep test remains authoritative, including for a manual turn.
type BankSeed = FanBankHeader & { from?: undefined }
type LooseTurn = Partial<Wire> & {
  from?: undefined
  to?: undefined
  looseTail: true
  fanTurns: ExitVariant[]
}
type FanLine = ProposedWire | BankSeed | LooseTurn
type ExpandedFanLine = ProposedWire | FanBankHeader | LooseTurn

function clearExits(h: FanLine, space: RoutingWorld): FanLine {
  if (!h.fanTurns?.length || !space?.obstacles || h.unavailable) return h
  const r = h.radius || 1.56
  const inside = (p: number[], box: Bounds, pad: number) =>
    box.min.every((x, i) => p[i]! > x - pad && p[i]! < box.max[i]! + pad)
  const turns = h.fanTurns.map((t) => {
    if (t.manual || t.base || t.quarters.length < 2) return t
    const own = new Set(t.zones)
    const open = (candidate: ExitVariant) => {
      const outlet = h.from && hasWireEndpoints(h) ? fanOutlet(h, candidate, space) : undefined
      if (outlet?.blocked) return false
      const start = vec(outlet?.from || candidate.from),
        axis = vec(candidate.fromAxis)
      // A lead may clear the frame and still run into the side panel
      // before its first bend. Test the straight section plus a quarter
      // turn at the smallest permitted radius along an axial departure.
      if (candidate.standalone && space.bounds && h.fromStraight != null && h.fromStraight > 0) {
        const k = candidate.fromAxis.findIndex((n) => Math.abs(n) > 0.999999)
        if (k >= 0) {
          const sign = Math.sign(candidate.fromAxis[k]!)
          const wall = sign > 0 ? space.bounds.max[k]! : space.bounds.min[k]!
          const bend =
            h.maxBendDegPer10 != null && h.maxBendDegPer10 > 0
              ? 1800 / Math.PI / h.maxBendDegPer10
              : h.minBendRadius || (h.looseTail ? 4 * Math.min(1.3, 0.75 * r) : 6 * r)
          if ((wall - candidate.from[k]!) * sign < h.fromStraight + bend + r) return false
        }
      }
      for (const step of [r + 0.15, Math.max(4.5, r + 1.5)]) {
        const p = start.clone().addScaledVector(axis, step).toArray()
        if (space.bounds && !inside(p, space.bounds, -r)) return false
        for (const b of space.obstacles!) {
          if ((b.zoneId && own.has(b.zoneId)) || !inside(p, b, r)) continue
          return false
        }
      }
      return true
    }
    // The actual header is known only after fan grouping and assignment.
    // A top fan may have several equally deep exits. Pick the one pointing
    // towards its own header so the wire need not span the intake.
    if (
      t.part === 'tower' &&
      Math.abs(t.axis[2]) > 0.99 &&
      vector(h.to) &&
      !h.requiredWindow &&
      !h.joint &&
      !h.problem &&
      h.slot === t.slot
    ) {
      const target = vec(h.to)
      // A chord through the hub underestimates the return from the wrong
      // side of the fan. Charge the out-and-back distance to the mid-plane.
      const offset = target.clone().sub(vec(t.pivot))
      const span = (c: ExitVariant) => {
        const axis = vec(c.fromAxis)
        const tip = vec(c.from).addScaledVector(axis, Math.max(h.fromStraight || 0, 5))
        return tip.distanceTo(target) + 2 * Math.max(0, -offset.dot(axis))
      }
      let best = open(t) ? t : null
      for (const q of t.quarters) {
        if (q === t.quarter) continue
        const c = applied(t, q)
        if ((!best || span(c) + 2 < span(best)) && open(c)) best = c
      }
      return best || t
    }
    // Opposite sides of the tray with aligned connectors can require
    // a hairpin too tight for the axial outlet. Try an open tangent at
    // the rear rim before keeping the original orientation as fallback.
    if (
      t.standalone &&
      t.part === 'case' &&
      vector(h.to) &&
      !h.requiredWindow &&
      t.fromAxis[2] < -0.99 &&
      (h.toAxis?.[2] ?? 0) > 0.99 &&
      space.tray?.plane != null &&
      t.from[2] < space.tray.plane &&
      h.to[2] > space.tray?.plane &&
      Math.hypot(h.to[0] - t.from[0], h.to[1] - t.from[1]) < 2 * (h.minBendRadius ?? 0)
    ) {
      const side = t.quarters
        .map((q) => applied(t, q))
        .filter((c) => Math.abs(c.fromAxis[2]) < 0.01 && open(c))
        .sort((a, b) => a.from[2] - b.from[2] || a.delta - b.delta)[0]
      if (side) return side
    }
    if (open(t)) return t
    const choices = t.quarters.filter((q) => q !== t.quarter && open(applied(t, q)))
    if (!choices.length) return t
    const selected = selectTurn({ ...t, quarters: choices }, null, space.tray?.plane ?? t.pivot[2])
    return { ...selected, quarters: t.quarters }
  })
  if (turns.every((t, i) => t === h.fanTurns?.[i])) return h
  const prev = h.fanTurns[0]!,
    next = turns[0]!
  const updated = { ...h, fanTurns: turns }
  if (prev !== next && h.slot === next.slot && h.from) {
    const spin = fanSpin(next.pivot, next.axis, (next.quarter - prev.quarter + 4) % 4)
    updated.from = next.from
    updated.fromAxis = next.fromAxis
    updated.exit = next.exit
    if (h.fixed) updated.fixed = h.fixed.map(spin.point)
    if (h.rim) updated.rim = spin.direction(h.rim)
  }
  return updated
}

// A prewired case fan can already terminate on the back of the tray.
// Travel behind the board, cross an existing side opening, then approach
// the header along its row. A raised shoulder clears tall edge connectors.
// The solver checks passage order, wall clearance and swept volume again.
function behindTray(h: Wire, space: RoutingWorld) {
  const tray = space?.tray
  if (
    h.family !== 'pwm' ||
    h.owner !== 'chassis' ||
    h.usage !== 'chassis' ||
    !h.fanTurns?.length ||
    !vector(h.from) ||
    !vector(h.to) ||
    !vector(h.fromAxis) ||
    !vector(h.toAxis) ||
    !tray?.windows?.length ||
    !Number.isFinite(tray.plane) ||
    h.unavailable ||
    h.joint ||
    h.module ||
    Math.abs(h.toAxis[2]) < 0.999 ||
    h.fromAxis[2] * h.toAxis[2] > -0.1
  )
    return h
  const a = h.from,
    b = h.to,
    sign = Math.sign(h.toAxis[2])
  if ((a[2] - tray.plane) * sign >= 0 || (b[2] - tray.plane) * sign <= 0) return h
  const r = h.minBendRadius || h.radius * 6
  const hints: HintPath[] = []
  for (const w of tray.windows) {
    if (!w.id || w.axis !== 2 || !vector(w.at) || !vector(w.size) || w.size[1] < w.size[0]) continue
    const [x, y] = w.at,
      dy = w.size[1] / 2 - Math.ceil(2 * h.radius)
    if (dy < 0 || Math.abs(b[1] - y) > dy + r || (x - a[0]) * (x - b[0]) >= 0 || Math.abs(x - b[0]) < 6 * r)
      continue
    const crossing = Math.max(y - dy, Math.min(y + dy, b[1]))
    for (const advance of [1.5, 1.15]) {
      const start = vec(a)
        .addScaledVector(vec(h.fromAxis), (h.fromStraight ?? 0) + Math.floor(advance * r))
        .toArray()
      const back: Triple = [x, crossing, start[2]]
      for (const lift of [3, 4]) {
        const end = vec(b)
          .addScaledVector(vec(h.toAxis), Math.ceil(r * lift))
          .toArray()
        const shoulder: Triple = [x + Math.sign(b[0] - x) * Math.floor(r * 5), b[1], end[2]]
        hints.push({
          label: '原装风扇经托盘侧孔沿板边回接',
          via: [w.id],
          rear: true,
          points: [start, back, [x, crossing, end[2]], shoulder, end],
        })
      }
    }
  }
  return hints.length ? { ...h, hints: [...(h.hints || []), ...hints] } : h
}

export function expandFanChains(lines: ProposedWire[], space: RoutingWorld): ProposedWire[]
export function expandFanChains(lines: FanLine[], space: RoutingWorld): ExpandedFanLine[]
export function expandFanChains(lines: FanLine[], space: RoutingWorld): ExpandedFanLine[] {
  const selected = lines.map((line) => {
    const h = clearExits(line, space)
    if (!h.from || !hasWireEndpoints(h)) return h
    return h.owner === 'chassis' ? behindTray(h, space) : pumpMemoryGuides(h, space)
  })
  updateVolumes(selected, space)
  // The first junction supplies a bank's origin. Only leads that already
  // have an origin can be fitted with individual outlet hardware.
  const ready = selected.filter((h): h is ProposedWire => h.from !== undefined)
  const outlets = installFanOutlets(ready, space)
  let next = 0
  return selected.flatMap<ExpandedFanLine>((line) => {
    const h = line.from === undefined ? line : (outlets[next++] ?? line)
    return h.fanTurns &&
      h.fanTurns.length > 1 &&
      h.fanTurns.every((t) => t.bank) &&
      h.to !== undefined &&
      vector(h.to) &&
      !h.problem
      ? connectBank(h, space)
      : [h]
  })
}
