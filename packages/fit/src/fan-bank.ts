import type {
  FanInfo,
  BuildConfig,
  Evaluation,
  Inventory,
  FitState,
  ChassisInfo,
  FanChoice,
  FanPose,
} from './types.ts'
import { finishId, finishDescription } from './finishes.ts'
// Instances are keyed by physical seat. Product ids can repeat. Keep old
// single/pair links readable, without trusting any shared poses or prices.
import { type FanBody, fanAccessory, fanFitDepth, insertAt } from './cooling.ts'
const slotName = /^[A-Za-z0-9._-]{1,36}$/
const productName = /^[a-z0-9_-]{1,96}$/i
export function fanList(value?: (FanChoice | [string, string, number, string?, string?, string?])[]) {
  if (!Array.isArray(value)) return []
  const entries = new Map<string, FanChoice>()
  for (const raw of value.slice(0, 64)) {
    const o = Array.isArray(raw)
      ? {
          slot: raw[0],
          id: raw[1],
          finish: raw[3],
          variant: raw[4],
          insert: raw[5],
          reverse: !!(raw[2] & 1),
          bare: !!(raw[2] & 2),
          quarter: (raw[2] >> 2) & 3,
          detachKeys: !!(raw[2] & 16),
        }
      : raw
    if (
      typeof o?.id !== 'string' ||
      !productName.test(o.id) ||
      typeof o.slot !== 'string' ||
      !slotName.test(o.slot)
    )
      continue
    entries.set(o.slot, {
      id: o.id,
      slot: o.slot,
      ...(finishId(o.finish) ? { finish: o.finish } : {}),
      ...(o.reverse === true && o.slot !== 'cooler' ? { reverse: true } : {}),
      ...(o.bare === true ? { bare: true } : {}),
      ...(o.slot !== 'cooler' && o.quarter && [1, 2, 3].includes(o.quarter) ? { quarter: o.quarter } : {}),
      ...(o.slot !== 'cooler' && o.detachKeys === true ? { detachKeys: true } : {}),
      ...(typeof o.insert === 'string' && slotName.test(o.insert) ? { insert: o.insert } : {}),
      ...(typeof o.variant === 'string' && /^[A-Za-z0-9_-]{1,20}$/.test(o.variant)
        ? { variant: o.variant }
        : {}),
    })
  }
  return [...entries.values()]
}
// Primary fan is the optional heatsink replacement. Only that unit may
// affect CPU contact measurements. No chassis fan inherits its clip.
export function withFans(value: BuildConfig, list: Parameters<typeof fanList>[0]) {
  const next = { ...value }
  for (const k of ['fan', 'fanSlot', 'reverseFan', 'bareFan', 'fanCount', 'fans'] as const) delete next[k]
  if (next.finishes?.fan) {
    next.finishes = { ...next.finishes }
    delete next.finishes.fan
    if (!Object.keys(next.finishes).length) delete next.finishes
  }
  const fans = fanList(list)
  if (!fans.length || !next.chassis) return next
  const main = fans.find((i) => i.slot === 'cooler') || fans[0]!
  next.fans = fans
  next.fan = main.id
  next.fanSlot = main.slot
  if (main.reverse) next.reverseFan = true
  if (main.bare) next.bareFan = true
  return next
}
export function fanVariant(info: FanInfo, bare?: boolean): FanInfo
export function fanVariant(info?: FanInfo, bare?: boolean): FanInfo | undefined
export function fanVariant(info: FanBody, bare?: boolean): FanBody
export function fanVariant(info?: FanBody, bare?: boolean) {
  if (!info) return info
  const depth = fanFitDepth(info)
  const guard = info.guard?.depth || 0
  const strip = bare && guard && fanAccessory(info)
  const envelope = info.envelopeDepth ?? info.thickness
  // Bare removes the guard only on a guarded fan. On an unguarded fan
  // it removes the pads. Both must affect the uncompressed envelope.
  const removedPads = bare && !guard && info.nominal === depth && envelope > depth
  if (!strip && !removedPads && depth === info.thickness) return info
  return {
    ...info,
    envelopeDepth: strip ? +(envelope - guard).toFixed(6) : removedPads ? depth : envelope,
    thickness: strip ? +(depth - guard).toFixed(6) : depth,
    ...(info.nominal ? { nominal: +(depth - guard).toFixed(6) } : {}),
    ...(strip ? { guard: undefined } : {}),
  }
}
export function packFans(value: BuildConfig) {
  if (!value.fans) return value
  const out = withFans(value, [])
  const fans = value.fans.map(({ slot, id, reverse, bare, finish, quarter, detachKeys, variant, insert }) => [
    slot,
    id,
    (reverse ? 1 : 0) + (bare ? 2 : 0) + 4 * (quarter || 0) + (detachKeys ? 16 : 0),
    ...(insert
      ? [finish || null, variant || null, insert]
      : variant
        ? [finish || null, variant]
        : finish
          ? [finish]
          : []),
  ])
  return { ...out, fans }
}
// The kit is a set of independent selections. Swapping a layout removes
// an old assignment only if it is an exact match to a previous kit. A
// custom replacement outside the target seats survives the change.
const sameFan = (x: FanChoice, y: FanChoice) =>
  x.slot === y.slot &&
  x.id === y.id &&
  (['quarter', 'insert', 'variant', 'reverse', 'finish', 'bare', 'detachKeys'] as const).every(
    (k) => (x[k] || null) === (y[k] || null),
  )
export function applyFanKit(
  config: BuildConfig,
  result: Evaluation,
  kit: NonNullable<ChassisInfo['fanKits']>[number],
) {
  const existing = selectedFans(config, result)
  const kits = result.v.chassis?.fanKits || []
  const next = fanList(kit.items)
  const old = kits
    .filter((k) => k.id !== kit.id && k.items.every((o) => existing.some((s) => sameFan(o, s))))
    .flatMap((k) => k.items)
  const keep = existing.filter((o) => !old.some((s) => sameFan(o, s)) && !next.some((s) => s.slot === o.slot))
  const changes = existing.filter((o) => !next.some((s) => sameFan(o, s)) && !keep.includes(o))
  return {
    value: withFans(config, [...keep, ...next]),
    changed: changes.length,
    active: next.every((o) => existing.some((s) => sameFan(o, s))),
  }
}
export function pairedSpeed(chassis: ChassisInfo | undefined, choice: FanChoice) {
  if (!choice?.variant) return
  const row = chassis?.fanKits
    ?.flatMap((k) => k.items)
    .find((o) => o.id === choice.id && o.variant === choice.variant)
  if (!row) return
  return {
    variant: row.variant,
    rpmOffset:
      row.rpmOffset != null && Number.isFinite(row.rpmOffset) && Math.abs(row.rpmOffset) <= 500
        ? row.rpmOffset
        : 0,
  }
}
// Fit visibility for each physical instance. Paired speed labels and the
// replaceable pads are independent. The bare state takes precedence.
export function fanInstallation(
  raw: FanInfo,
  place: Pick<FanPose, 'variant' | 'insert' | 'bare' | 'removedKeys'>,
) {
  const hidden = new Set(raw?.fitHidden || []),
    shown = new Set<string>()
  const alternate = (all: string[], active: string[]) => {
    if (!active?.length) return
    for (const part of all) hidden.add(part)
    for (const part of active) {
      hidden.delete(part)
      shown.add(part)
    }
  }
  const { current, hidden: idle } = insertAt(raw?.modules, place.insert)
  if (current) alternate(idle, current.ids)
  const group = raw?.pairedLabels
  if (group?.default)
    alternate(
      Object.values(group).flat(),
      place.variant === 'PPA' || place.variant === 'PPB' ? group[place.variant] : group.default,
    )
  for (const id of [...(place.removedKeys || []), ...(place.bare ? fanAccessory(raw)?.ids || [] : [])]) {
    hidden.add(id)
    shown.delete(id)
  }
  return {
    hidden: new Set([...hidden].map((k) => k.toLowerCase())),
    shown: new Set([...shown].map((k) => k.toLowerCase())),
  }
}
export function fanInstances(index: Inventory, config: BuildConfig) {
  return (config.fans || []).map((choice) => {
    const item = index.lookup.get(choice.id)
    const row = item?.role === 'fan' && index.groups.fan.includes(item) ? item : undefined
    return { choice, row, info: fanVariant(row?.info, choice.bare) }
  })
}
export function blockFan(fit: FitState, seat: { id: string }, reason: string) {
  const unit = fit.fanSet?.find((x) => x.choice.slot === seat.id)
  if (unit) {
    unit.blocked = true
    unit.reason = reason
  }
}
export function finishFans(fit: FitState, unplaced: Set<string>) {
  const c = fit.case
  if (!fit.fanSet?.length || !c) return
  if (c.swapFan && unplaced.has('cooler')) {
    c.swapFan = false
    blockFan(fit, { id: 'cooler' }, 'CPU 散热器未装入')
  }
  c.fans = c.fans.filter((s) => !fit.fanSet?.some((i) => i.choice.slot === s.id && i.blocked))
  if (!c.fans.length) unplaced.add('fan')
  else unplaced.delete('fan')
}

// Old one-model lists get explicit seats on the first edit, including the
// two distinct mounts behind the legacy "pair" setting.
export function selectedFans(config: BuildConfig, result: Evaluation): FanChoice[] {
  if (Array.isArray(config.fans)) return config.fans
  if (!config.fan) return []
  let positions = result.fit.case?.fans.map((s) => s.id) || []
  if (!positions.length) positions = [config.fanSlot || 'unassigned']
  return positions.map((slot) => ({
    slot,
    id: config.fan!,
    ...(config.finishes?.fan ? { finish: config.finishes.fan } : {}),
    ...(config.reverseFan ? { reverse: true } : {}),
    ...(config.bareFan ? { bare: true } : {}),
  }))
}
export function exportFans(config: BuildConfig, result: Evaluation) {
  return selectedFans(config, result).map((choice) => {
    const unit = result.fit.fanSet?.find((u) => u.choice.slot === choice.slot)
    const seat = result.fit.case?.fans.find((s) => s.id === choice.slot)
    const row = unit ? unit.row : result.rows.fan
    return {
      role: choice.slot === 'cooler' ? 'CPU 下置风扇' : '机箱风扇',
      id: choice.id,
      slot: choice.slot,
      name: row?.product?.name || row?.name || choice.id,
      version: row?.product?._bundle?.version,
      quantity: 1,
      brand: row?.brand,
      ...finishDescription(row?.product, choice.finish),
      spec: row?.sub,
      source: row?.url,
      position: seat?.label || choice.slot,
      installed: !!seat && !unit?.blocked && !result.unplaced.has('fan'),
      airflow: seat && choice.slot !== 'cooler' ? (seat.exhaust ? '排风' : '进风') : undefined,
      bare: !!choice.bare,
      quarter: choice.quarter || 0,
      ...pairedSpeed(result.v.chassis, choice),
      insert: !choice.bare ? insertAt(row?.info?.modules, choice.insert).current?.id : undefined,
      ...(choice.detachKeys && row?.info?.removableKeys?.length
        ? { removedKeys: row.info.removableKeys }
        : {}),
      thickness: unit?.info?.thickness || fanVariant(row?.info, choice.bare)?.thickness,
      geometry: row?.product ? '图鉴实模' : '规格轮廓',
      reason: unit?.reason,
    }
  })
}
