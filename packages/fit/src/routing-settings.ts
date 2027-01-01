import type { BuildConfig, RoutingSettings } from './types.ts'
// Share only physical seat IDs, registered connector / aperture IDs, and
// quarter-turn choices. A new installation always derives its own geometry.
const targets = new Set(['hub', 'direct', 'A', 'B', 'C'])
const groups = ['A', 'B', 'C']
const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && [Object.prototype, null].includes(Object.getPrototypeOf(v))
function identifier(id: string) {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id.length <= 128 &&
    id === id.trim() &&
    id !== 'auto' &&
    /^[\p{L}\p{N}_ .·/+→×#:@()[\]（）-]+$/u.test(id) &&
    !/(?:\.\.|\/\/|^(?:data|javascript|file|vbscript|blob):)/i.test(id) &&
    !id.split(/[./]/).some((s) => s === 'prototype' || Object.hasOwn(Object.prototype, s))
  )
}

const fields = {
  targets: (v: string) => targets.has(v),
  headers: identifier,
  rpm: identifier,
  windows: identifier,
  turns: (v: number) => [0, 1, 2, 3].includes(v),
}

function seats(config: BuildConfig) {
  const result = new Map<string, { id: string; quarter?: number; reverse?: boolean }>()
  if (config.fans) {
    for (const fan of config.fans) result.set(fan.slot, fan)
  } else if (config.fan && config.fanSlot) {
    result.set(config.fanSlot, { id: config.fan, reverse: config.reverseFan })
  }
  for (const fan of config.rotors || []) result.set(fan.owner + '/' + fan.slot, fan)
  return result
}

export function routingSettings(value: unknown, next: BuildConfig, previous?: BuildConfig) {
  if (!record(value)) return
  if (
    previous &&
    ((previous.chassis && previous.chassis !== next.chassis) ||
      previous.caseProfile !== next.caseProfile ||
      (previous.board && previous.board !== next.board))
  )
    return

  const removed = new Set(next.removedFans)
  const mounted = seats(next)
  for (const [id, fan] of mounted) {
    if (fan.id === 'off') removed.add(id)
    else removed.delete(id)
  }

  // A fan installation belongs to a seat, not a product. Removing one unit
  // of a bank must not reset its neighbours or hand its tach pin to another.
  const resetTurn = new Set<string>()
  if (previous) {
    const old = seats(previous)
    for (const id of new Set([...old.keys(), ...mounted.keys()])) {
      const a = old.get(id)
      const b = mounted.get(id)
      if (a?.id !== b?.id) removed.add(id)
      else if (a?.quarter !== b?.quarter || !!a?.reverse !== !!b?.reverse) resetTurn.add(id)
    }
  }
  const replaced = (host: 'gpu' | 'cooler' | 'psu') => previous && previous[host] !== next[host]
  const keep = (id: string) => {
    if (removed.has(id)) return false
    if (id.startsWith('cooler/')) return next.cooler && !replaced('cooler') && !removed.has('cooler')
    if (id.startsWith('gpu/')) return next.gpu && !replaced('gpu')
    if (replaced('gpu') && /^GPU[ ·/]/.test(id)) return false
    if (replaced('psu') && /^(?:ATX|EPS|GPU|SATA|AC|主板辅助供电)[ ·/]/.test(id)) return false
    return !!next.chassis
  }
  const out: RoutingSettings = {}
  for (const name of Object.keys(fields) as (keyof typeof fields)[]) {
    if (!Object.hasOwn(value, name) || !record(value[name])) continue
    if (!next.chassis && name !== 'turns') continue
    let count = 0
    for (const [id, choice] of Object.entries(value[name])) {
      if (!identifier(id) || !keep(id)) continue
      if (name === 'turns') {
        if (typeof choice !== 'number' || !fields.turns(choice) || resetTurn.has(id)) continue
        ;(out.turns ??= {})[id] = choice
      } else {
        if (typeof choice !== 'string' || !fields[name](choice) || (name === 'rpm' && !keep(choice))) continue
        ;(out[name] ??= {})[id] = choice
      }
      if (++count === 128) break
    }
  }
  // A splitter's return cable ceases to exist when its last member leaves.
  for (const group of groups) {
    if (Object.values(out.targets || {}).includes(group)) continue
    for (const name of ['headers', 'rpm', 'windows'] as const) {
      if (!out[name]) continue
      delete out[name][group]
      if (!Object.keys(out[name]).length) delete out[name]
    }
  }
  if (Object.keys(out).length) return out
}
