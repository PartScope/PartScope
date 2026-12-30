import { Quaternion, Vector3 as V } from 'three'
import { radiatorFrame } from './loop-leads.js'
import { fanSeat } from './cooling.js'
import { verifiedRotorTrial } from './cooling-fans.js'
import { connectBank } from './fan-chains.js'

const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const vec = (v) => new V(...v)
const validTurn = (q) => Number.isInteger(q) && q >= 0 && q < 4
const number = (x) => (Math.abs(x) < 1e-10 ? 0 : x)
const xyz = (v) => v.toArray().map(number)

// Positive turns follow the mounted fan axis. This transform is a roll,
// never an airflow reversal or a reorientation of the radiator itself.
export function fanSpin(pivot, axis, quarter) {
  if (!validTurn(quarter) || !vector(pivot) || !vector(axis) || vec(axis).lengthSq() < 1e-9)
    throw Error('Invalid fan axis or turn')
  const c = vec(pivot),
    q = new Quaternion().setFromAxisAngle(vec(axis).normalize(), (quarter * Math.PI) / 2)
  return {
    point: (p) => xyz(vec(p).sub(c).applyQuaternion(q).add(c)),
    direction: (v) => xyz(vec(v).applyQuaternion(q)),
  }
}

export function mountingTurns(holes, pivot, axis) {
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

const direction = (frame, d) => xyz(vec(d).applyQuaternion(frame.rot).normalize())
const target = (frame, p) => xyz(vec(p).applyQuaternion(frame.rot).add(frame.center))
const all = [0, 1, 2, 3]
const fixedPart = /(?:^|-)(?:screws?|bolts?|guard|pins?|lock|fix|adapter|bracket|rail|clip|grille)(?:-|$)/i

// A scalar case pitch is a square drill pattern in the case/fan contract.
// Keyed mounts, paired rails and custom patterns require their own witnesses.
function caseTurns(seat) {
  if (!seat || seat.pattern || seat.rail || seat.locked) return [0]
  if (seat.holes) return mountingTurns(seat.holes, seat.at, seat.into)
  return [82.5, 105, 124.5, 125].includes(seat.pitch) ? all : [0]
}

function factory(result, input) {
  const seat = result.v.chassis?.mounts?.fans?.find((f) => f.id === input.slot)
  if (!seat || !vector(seat.at) || !vector(seat.into)) return
  const parts = (seat.hide || seat.installed || []).filter(
    (id) => !seat.retain?.includes(id) && !fixedPart.test(id),
  )
  if (!parts.length) return
  // On a slim fan a captive edge groove can run in the axial direction
  // inside the frame. Carry that fixed run to the face before bending it.
  const axial = vec(seat.into).normalize()
  const reach = seat.installedThickness - input.at.clone().sub(vec(seat.at)).dot(axial)
  const distance = input.at.clone().sub(vec(seat.at)).projectOnPlane(axial).length()
  const groove =
    input.axis.dot(axial) > 0.999 &&
    Math.abs(distance - seat.size / 2) < 2.5 &&
    reach > 0 &&
    reach <= seat.installedThickness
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

function tower(result, layout, input) {
  const frame = layout.plan.cooler?.[0]
  const site = result.v.cooler?.fanSites?.find((f) => 'cooler/' + f.id === input.slot)
  if (!frame || !site?.fanParts?.length || !vector(site.into) || !vector(site.center || site.at)) return
  const center = site.center || site.at
  const parts = site.fanParts.filter((id) => !site.clipParts?.includes(id) && !site.screws?.includes(id))
  // The clips stay attached to the fins. Equal pitch alone is insufficient
  // for a slide, a keyed bracket or the rectangular rim of a round tower fan.
  const paired = site.mount === 'wire' && site.clipParts?.length === 2
  const allowed = mountingTurns(site.holes, center, site.into)
  const quarters = paired
    ? allowed.filter(
        (q) =>
          (site.pitch === 105 && site.size === 120) ||
          (site.pitch === 82.5 && site.size === 92) ||
          q % 2 === 0,
      )
    : [0]
  return {
    slot: input.slot,
    label: site.label,
    role: 'cooler',
    part: 'tower',
    parts,
    pivot: target(frame, center),
    axis: direction(frame, site.into),
    source: xyz(input.at),
    dir: xyz(input.axis),
    quarters,
    zones: site.fanZones || [],
    ...(input.fixedOverlap ? { overlap: input.fixedOverlap } : {}),
  }
}

function radiator(result, input) {
  const cooler = result.v.cooler
  const rad = cooler?.radiator,
    pose = radiatorFrame(result.fit.case?.loop, true)
  if (!rad?.fans?.length || !pose || !vector(rad.at) || !vector(input.lead.offset)) return []
  const chain = cooler.loopLeads?.fanChain || input.lead
  const slots = input.slots || [input.slot]
  const list = []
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
      dir: direction(pose, exit.axis || chain.axis),
      quarters: mountingTurns(fan.holes, fan.center, fan.axis),
      ...(slots.length > 1 ? { bank: true } : {}),
    })
  }
  return list
}

function standalone(result, layout, input) {
  const frame = input.frame
  if (!frame || !input.slot || input.rail || input.lead.rail || input.lead.boot || input.problem) return
  const unit = frame.host
    ? layout.swaps?.find((u) => u.assetKey === frame.assetKey && u.owner === frame.host)
    : result.fit.fanSet?.find((u) => u.choice.slot === input.slot)
  const fan = frame.info || unit?.info || result.v.fan
  if (!fan || fan.pattern || fan.removableKeys?.length || fan.fanPairs || fan.rail) return
  const base = unit?.choice?.quarter ?? frame.quarter ?? 0
  if (!validTurn(base)) return
  let quarters
  if (frame.host) {
    // A replacement needs a trial for the host mounting clip and fan pair.
    const trial = unit?.verified && verifiedRotorTrial(unit.site, unit.row, unit.choice)
    if (!trial?.turns?.includes(base)) return
    quarters = trial.turns
  } else {
    const seat = result.v.chassis?.mounts?.fans?.find((f) => f.id === input.slot)
    quarters = caseTurns(seat)
    if (!quarters.includes(base)) return
  }
  return {
    slot: input.slot,
    label: input.location || input.device,
    role: frame.host || 'fan',
    part: frame.host ? (unit.site.radiator ? 'radiator' : 'tower') : 'case',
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

function applied(site, quarter) {
  const delta = (quarter - (site.base || 0) + 4) % 4
  const spin = fanSpin(site.pivot, site.axis, delta)
  const exit = spin.point(site.source),
    fromAxis = spin.direction(site.dir)
  const from = site.overlap ? xyz(vec(exit).addScaledVector(vec(fromAxis), site.overlap)) : exit
  return { ...site, quarter, delta, from, fromAxis, exit }
}

// Prefer the tray side of the rim, not a fixed corner of the board. When
// the fan is parallel to the tray, prefer an outlet towards the nearer edge.
function selectTurn(site, choices, plane) {
  const locked = choices?.[site.slot]
  if (site.quarters.includes(locked)) return { ...applied(site, locked), manual: true }
  if (site.base && locked == null) return applied(site, site.base)
  const options = site.quarters.map((q) => applied(site, q))
  const cost = (t) => {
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
export function orientFanInputs(result, layout, config, inputs) {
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
    let sites
    if (input.frame) sites = [standalone(result, layout, input)]
    else if (input.factory) sites = [factory(result, input)]
    else if (input.owner === 'cooler' && input.slot?.startsWith('cooler/rad-'))
      sites = radiator(result, input)
    else if (input.owner === 'cooler') sites = [tower(result, layout, input)]
    if (!sites?.length || sites.some((s) => !s || !vec(s.axis).lengthSq())) continue
    input.fanTurns = sites.map((s) => selectTurn(s, config?.routing?.turns, plane))
    const root = input.fanTurns[0]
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
function updateVolumes(lines, space) {
  const zones = new Map()
  for (const line of lines)
    for (const turn of line.fanTurns || []) {
      if (!turn.delta || !turn.zones?.length) continue
      const spin = fanSpin(turn.pivot, turn.axis, turn.delta)
      for (const id of turn.zones) zones.set(id, spin)
    }
  if (!zones.size || !space?.obstacles) return
  space.obstacles = space.obstacles.map((box) => {
    const spin = zones.get(box.zoneId)
    if (!spin) return box
    const corners = Array.from({ length: 8 }, (_, i) =>
      spin.point(box.min.map((x, j) => (i & (1 << j) ? box.max[j] : x))),
    )
    const min = box.min.map((_, j) => Math.min(...corners.map((c) => c[j])))
    const max = box.max.map((_, j) => Math.max(...corners.map((c) => c[j])))
    return { ...box, min, max }
  })
}

// Coarse orientation takes place before header assignment. The assembled
// collision space subsequently knows about accessory trays, case walls and
// hose collars. Reject a blocked departure before committing a loose bend.
// The full sweep test remains authoritative, including for a manual turn.
function clearExits(h, space) {
  if (!h.fanTurns?.length || !space?.obstacles || h.unavailable) return h
  const r = h.radius || 1.56
  const inside = (p, box, pad) => box.min.every((x, i) => p[i] > x - pad && p[i] < box.max[i] + pad)
  const turns = h.fanTurns.map((t) => {
    if (t.manual || t.base || t.quarters.length < 2) return t
    const own = new Set(t.zones)
    const open = (candidate) => {
      const start = vec(candidate.from),
        axis = vec(candidate.fromAxis)
      for (const step of [r + 0.15, Math.max(4.5, r + 1.5)]) {
        const p = start.clone().addScaledVector(axis, step).toArray()
        if (space.bounds && !inside(p, space.bounds, -r)) return false
        for (const b of space.obstacles) {
          if ((b.zoneId && own.has(b.zoneId)) || !inside(p, b, r)) continue
          return false
        }
      }
      return true
    }
    if (open(t)) return t
    const choices = t.quarters.filter((q) => q !== t.quarter && open(applied(t, q)))
    if (!choices.length) return t
    const selected = selectTurn({ ...t, quarters: choices }, null, space.tray?.plane ?? t.pivot[2])
    return { ...selected, quarters: t.quarters }
  })
  if (turns.every((t, i) => t === h.fanTurns[i])) return h
  const prev = h.fanTurns[0],
    next = turns[0]
  const updated = { ...h, fanTurns: turns }
  if (prev !== next && h.slot === next.slot) {
    const spin = fanSpin(next.pivot, next.axis, (next.quarter - prev.quarter + 4) % 4)
    updated.from = next.from
    updated.fromAxis = next.fromAxis
    updated.exit = next.exit
    if (h.fixed) updated.fixed = h.fixed.map(spin.point)
    if (h.rim) updated.rim = spin.direction(h.rim)
  }
  return updated
}

export function expandFanChains(lines, space) {
  const selected = lines.map((line) => clearExits(line, space))
  updateVolumes(selected, space)
  return selected.flatMap((h) =>
    h.fanTurns?.length > 1 && h.fanTurns.every((t) => t.bank) && vector(h.to) && !h.problem
      ? connectBank(h, space)
      : [h],
  )
}
