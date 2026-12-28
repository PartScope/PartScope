import { CpuSocket } from './specs-platform.js'
import { rotorList } from './cooling-fans.js'

const point = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const names = (a) => Array.isArray(a) && a.every((k) => typeof k === 'string')
const zero = [0, 0, 0]
const plus = (a, b) => (point(a) ? a.map((x, i) => x + b[i]) : a)
function shiftSeat(seat, d) {
  const move = (p) => plus(p, d)
  return {
    ...seat,
    at: move(seat.at),
    center: move(seat.center),
    holes: seat.holes?.map(move),
    ...(seat.mounts
      ? {
          mounts: seat.mounts.map((m) => ({
            ...m,
            at: move(m.at),
            holes: m.holes?.map(move),
            wires: m.wires?.map((w) => w.map(move)),
          })),
        }
      : {}),
    ...(d.some(Boolean) ? { trialProof: false } : {}),
  }
}

// Coordinates are relative to the IHS. The socket offset is in board
// coordinates while the intake fan and its spring clips turn with the sink.
export function towerLayout(t, socket, ramHeight, config) {
  const rule = t?.frontFan
  const front = rule && Array.isArray(t.fanSites) && t.fanSites.find((s) => s?.id === rule.site)
  if (
    !front ||
    !point(rule.axis) ||
    rule.axis[0] !== 0 ||
    rule.axis[1] !== 0 ||
    rule.axis[2] !== 1 ||
    !point(t.size) ||
    !names(front.fanParts) ||
    !names(front.fanZones) ||
    !names(front.clipParts ?? []) ||
    !names(front.clipZones ?? []) ||
    !t.fanSites.every(
      (s) => s && (!s.holes || Array.isArray(s.holes)) && (!s.mounts || Array.isArray(s.mounts)),
    ) ||
    (t.fanLeads != null && !Array.isArray(t.fanLeads)) ||
    !point(front.center || front.at) ||
    !Array.isArray(t.zones) ||
    ![rule.min, rule.max, rule.step, rule.ramBase, rule.ramLimit, rule.singleDepth, rule.singleHeight].every(
      Number.isFinite,
    ) ||
    rule.step <= 0 ||
    rule.min < 0 ||
    rule.ramBase < 0 ||
    rule.singleDepth > t.size[0] ||
    rule.max < rule.min ||
    rule.ramLimit < rule.ramBase ||
    rule.singleDepth <= 0 ||
    rule.singleHeight <= 0
  )
    return t
  const positions = (Array.isArray(t.mountPositions) ? t.mountPositions : []).filter(
    (p) =>
      typeof p?.id === 'string' &&
      point(p.offset) &&
      p.offset[2] === 0 &&
      names(p.fixed ?? []) &&
      names(p.fixedZones ?? []) &&
      (!p.sockets || CpuSocket.has(p.sockets, socket)),
  )
  const position = positions.find((p) => p.id === config.coolerPosition) || positions[0]
  const offset = position?.offset || zero,
    reversed = t.turns === 2
  const local = offset.map((x, i) => (reversed && i < 2 && x ? -x : x))
  const choice = rotorList(config.rotors, config).find((q) => q.owner === 'cooler' && q.slot === front.id)
  const single = choice ? choice.id === 'off' : !!config.singleFan
  const need = single || reversed || !Number.isFinite(ramHeight) ? 0 : Math.max(0, ramHeight - rule.ramBase)
  const raise = single ? 0 : Math.min(rule.max, Math.max(rule.min, Math.ceil(need / rule.step) * rule.step))
  const lift = rule.axis.map((x) => x * raise)
  const frontShift = plus(local, lift)
  const parts = [...front.fanParts, ...(front.clipParts || [])]
  const zones = new Set([...front.fanZones, ...(front.clipZones || [])])
  const stationary = new Set(position?.fixedZones || [])
  const depth = single ? rule.singleDepth : t.size[0],
    height = single ? rule.singleHeight : t.size[2] + raise
  const center = t.offset || [0, 0, t.size[2] / 2]
  const sign = Math.sign((front.center || front.at)[0])
  return {
    ...t,
    frontFit: {
      site: front.id,
      positions,
      position: position?.id,
      offset,
      local,
      fixed: position?.fixed || [],
      parts,
      lift,
      raise,
      single,
      need,
      ramHeight,
    },
    size: [depth, t.size[1], height],
    offset: plus([center[0] + (sign * (depth - t.size[0])) / 2, center[1], height / 2], local),
    ...(single || raise ? { changedFans: true, removedForSwap: parts } : {}),
    ...(single ? { fitHidden: [...(t.fitHidden || []), ...parts] } : {}),
    zones: t.zones
      .filter((z) => !single || !zones.has(z.id))
      .map((z) => {
        const d = stationary.has(z.id) ? zero : zones.has(z.id) ? frontShift : local
        return { ...z, min: plus(z.min, d), max: plus(z.max, d) }
      }),
    fanSites: t.fanSites.map((s) => shiftSeat(s, s === front ? frontShift : local)),
    fanLeads: t.fanLeads
      ?.filter((q) => !single || (q.registeredFanSite || q.id) !== front.id)
      .map((q) => {
        const d = (q.registeredFanSite || q.id) === front.id ? frontShift : local
        return {
          ...q,
          origin: plus(q.origin, d),
          exit: plus(q.exit, d),
          fixed: Array.isArray(q.fixed) ? q.fixed.map((p) => plus(p, d)) : q.fixed,
        }
      }),
  }
}
