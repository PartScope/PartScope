import type { CoolerInfo, Radiator } from './hardware.ts'
import type {
  BuildConfig,
  CaseFit,
  FanInfo,
  FanMount,
  PsuInfo,
  Bounds,
  GpuInfo,
  FittedRotor,
  FitState,
  Rotor,
  Triple,
  Pair,
  RadiatorFan,
  RadiatorMount,
} from './types.ts'
import { PsuForm } from './specs-power.ts'
import { CpuSocket } from './specs-platform.ts'

// Catalog, preview and builder share the same optional, data-only assemblies.
// A module occupies a seat. Its interchangeable parts stay at their designed
// coordinates, and only one option is visible at a time.
import { isPoint as vector, dot3, sub3, add3, map3 } from './axes.ts'
const axis = (v: unknown): v is Triple => vector(v) && Math.abs(Math.hypot(...v) - 1) < 0.0001
const finiteSize = (v: unknown): v is Triple => vector(v) && v.every((k) => k > 0 && k < 2000)
const id = (v: unknown) => typeof v === 'string' && /^[a-z0-9._:-]{1,96}$/i.test(v)
const ids = (v?: string[]) => Array.isArray(v) && v.length > 0 && v.length <= 512 && v.every(id)
type Option = { id: string; label: string; ids: string[] }
type Options<O extends Option> = { options: O[]; default: string }
export function moduleOptions<O extends Option>(m?: Options<O>): O[] {
  if (
    !Array.isArray(m?.options) ||
    !m.options.length ||
    m.options.length > 32 ||
    !m.options.every((o) => id(o?.id) && typeof o.label === 'string' && ids(o.ids)) ||
    !m.options.some((o) => o.id === m.default)
  )
    return []
  return m.options
}
export function insertAt<O extends Option>(m?: Options<O>, choice?: string | null, focus?: string) {
  const list = moduleOptions(m)
  const current =
    (focus && list.find((o) => o.ids.includes(focus))) ||
    list.find((o) => o.id === choice) ||
    list.find((o) => o.id === m?.default)
  return { current, hidden: list.filter((o) => o !== current).flatMap((o) => o.ids) }
}
// Use the same installed card for interactive assembly and mesh inspection.
// A card can ship with both full-height and low-profile brackets in one GLB.
export function gpuHidden(card: GpuInfo, chassisFit?: CaseFit, swaps: FittedRotor[] = []) {
  const loop = chassisFit?.gpuLoop
  return [
    ...swaps.filter((item) => item.owner === 'gpu').flatMap((item) => item.hide ?? []),
    ...(loop?.fixture?.fanSupport?.hideScrews || []),
    ...(card?.fitHidden || []),
    ...insertAt(card?.modules, chassisFit?.gpuBracket).hidden,
    ...(loop ? (card?.radiator?.hoses || []).map((h) => h.mesh || h.id) : []),
  ]
}
// A clip-on fan can overhang the stock pump. Keep the copper contact
// datum and the fixed pump volumes unchanged when fitting an accessory.
// Older interchangeable covers only declared a height and a 'module' zone.
export function selectCoolerModule(
  info: CoolerInfo,
  choice?: string,
): { info: CoolerInfo; current?: FitState['insert'] } {
  const { current } = insertAt(info?.modules, choice)
  const { size, offset, zones } = info
  const height = current?.height
  if (
    !current ||
    height == null ||
    !finiteSize(size) ||
    !Number.isFinite(height) ||
    height <= 0 ||
    height >= 500
  )
    return { current, info }
  const added = Array.isArray(current.zones)
    ? current.zones.filter(
        (z) =>
          id(z?.id) &&
          vector(z.min) &&
          vector(z.max) &&
          z.min.every((n, i) => n < z.max[i]!) &&
          !zones?.some((fixed) => fixed.id === z.id),
      )
    : []
  const bounds = finiteSize(current.size) ? current.size : size
  const origin = vector(current.offset) ? current.offset : offset
  return {
    current: current.zones ? { ...current, zones: added } : current,
    info: {
      ...info,
      size: [bounds[0], bounds[1], height],
      offset: origin && [origin[0], origin[1], (offset?.[2] ?? size[2] / 2) + (height - size[2]) / 2],
      zones: added.length
        ? [...(zones || []), ...added]
        : zones?.map((z) => (z.role === 'module' ? { ...z, max: [z.max[0], z.max[1], height] } : z)),
    },
  }
}

export function shafts(info: { rotors?: Rotor[] }, parts?: ReadonlySet<string>) {
  if (!Array.isArray(info?.rotors)) return []
  const seen = new Set<string>()
  return info.rotors
    .slice(0, 24)
    .filter((o) => {
      if (
        !ids(o?.ids) ||
        !vector(o.center) ||
        !axis(o.axis) ||
        o.ids.some((key) => seen.has(key) || (parts && !parts.has(key)))
      )
        return false
      for (const key of o.ids) seen.add(key)
      return true
    })
    .map(({ ids, center, axis, rpm, sign, module }) => ({
      ids,
      center,
      axis,
      ...(rpm != null && rpm > 0 && Number.isFinite(rpm) && rpm < 50000 ? { rpm } : {}),
      ...(sign === 1 || sign === -1 ? { sign } : {}),
      ...(id(module) ? { module } : {}),
    }))
}
export type ValidLoop = Radiator &
  Required<
    Pick<Radiator, 'size' | 'center' | 'at' | 'into' | 'along' | 'stackDepth' | 'span' | 'parts' | 'hoses'>
  >
export function validLoop(r?: Radiator): r is ValidLoop {
  return !!(
    r &&
    r.span != null &&
    r.stackDepth != null &&
    finiteSize(r.size) &&
    r.span > 0 &&
    Number.isFinite(r.span) &&
    vector(r.center) &&
    vector(r.at) &&
    axis(r.into) &&
    axis(r.along) &&
    Math.abs(dot3(r.into, r.along)) < 0.0001 &&
    r.stackDepth >= r.size[2] &&
    r.stackDepth < 500 &&
    ids(r.parts) &&
    Array.isArray(r.hoses) &&
    r.hoses.length === 2 &&
    r.hoses.every(
      (h) =>
        id(h?.id) &&
        vector(h.from) &&
        vector(h.to) &&
        axis(h.fromAxis) &&
        axis(h.toAxis) &&
        Number.isFinite(h.length) &&
        h.length > 0 &&
        h.length < 3000 &&
        Number.isFinite(h.radius) &&
        h.radius > 0 &&
        h.radius < 30,
    )
  )
}
export function radiatorChoices(
  chassis: { mounts?: { radiators?: RadiatorMount[] } } | undefined,
  loop?: Radiator,
) {
  const rows = chassis?.mounts?.radiators
  if (!Array.isArray(rows) || !validLoop(loop)) return []
  return rows.filter(
    (o) =>
      o?.size === loop.span &&
      axis(o.into) &&
      axis(o.along) &&
      vector(o.at) &&
      Math.abs(dot3(o.into, o.along)) < 0.0001 &&
      Array.isArray(o.fanIds),
  )
}
export function fanGroup(seat: { owner: string; group?: string }) {
  return seat?.group || seat?.owner
}
// Only compressible overhang is discounted. A guard, bushing or screw head
// still consumes clearance. padDepth is the total over both faces, in mm.
export function fanFitDepth(f: {
  thickness: number
  guard?: { depth: number } | string
  envelopeDepth?: number
  padDepth?: number
  nominal?: number
}) {
  const t = f?.thickness
  if (!Number.isFinite(t) || f.envelopeDepth != null) return t
  const guard = typeof f.guard === 'object' ? f.guard.depth || 0 : 0
  // Original fan registrations used nominal for the unpadded frame or,
  // on a guarded fan, the complete assembly with the guard removed.
  const pads = f.padDepth ?? (f.nominal != null && f.nominal > 0 && !guard ? t - f.nominal : 0)
  if (!Number.isFinite(pads) || pads <= 0 || pads >= t - guard) return t
  return +(t - pads).toFixed(6)
}

// Unloaded GLBs include the elastomer on both faces. Fit and rendering
// share the same datum so wiring starts on the seated frame, not the pad.
export function fanSeat(r: Radiator | undefined, f: RadiatorFan) {
  const center = f.center
  if (f.thickness == null) return { center }
  const t = f.envelopeDepth
  const depth = fanFitDepth({ ...f, thickness: f.thickness })
  if (
    !f.padParts?.length ||
    !axis(f.axis) ||
    t == null ||
    f.padDepth == null ||
    !vector(r?.center) ||
    !vector(center) ||
    !(depth > 0 && t > depth && t - depth <= f.padDepth + 1e-5)
  )
    return { center }
  const sign = Math.sign(dot3(sub3(center, r.center), f.axis))
  if (!sign) return { center }
  const shift = map3(f.axis, (v) => (v * sign * (depth - t)) / 2)
  return { center: add3(center, shift), shift, scale: depth / t }
}

export function screwProjection(f: { fastenerDepth?: number }) {
  const h = f?.fastenerDepth
  return h != null && Number.isFinite(h) && h > 0 && h < 20 ? h : 0
}

type RadiatorLayer = {
  size?: number[]
  fans?: Partial<RadiatorFan>[]
  stackDepth?: number
  envelopeDepth?: number
  fanThickness?: number
  padDepth?: number
}
export function radiatorFit(r: Radiator): Radiator
export function radiatorFit(r: RadiatorLayer): RadiatorLayer
export function radiatorFit(r: RadiatorLayer): RadiatorLayer {
  if (
    !r?.fans?.length ||
    !r.size ||
    r.envelopeDepth != null ||
    r.stackDepth == null ||
    !Number.isFinite(r.stackDepth)
  )
    return r
  const bank = r.stackDepth - r.size[2]!
  let adjusted = false
  const fans = r.fans.map((f) => {
    if (!f) return f
    const thickness = f.thickness ?? bank - screwProjection(f)
    const depth = fanFitDepth({ ...f, thickness, padDepth: f.padDepth ?? r.padDepth ?? 0 })
    if (depth === thickness) return f
    adjusted = true
    const frame = f.frameDepth ?? r.fanThickness
    return {
      ...f,
      envelopeDepth: thickness,
      thickness: depth,
      mountDepth: depth + screwProjection(f),
      ...(frame != null && frame > thickness - depth
        ? { frameDepth: +(frame - (thickness - depth)).toFixed(6) }
        : {}),
    }
  })
  if (!adjusted) return r
  // Parallel fans share one layer. Any unmodified station can still be
  // the tallest. Preserve any rigid layer registered outside that bank.
  const tallest = (list: Partial<RadiatorFan>[]) =>
    Math.max(...list.map((f) => (f?.thickness ?? bank - screwProjection(f)) + screwProjection(f)))
  const saved = tallest(r.fans) - tallest(fans)
  return {
    ...r,
    fans,
    envelopeDepth: r.stackDepth,
    stackDepth: +(r.stackDepth - Math.max(0, saved)).toFixed(6),
  }
}

const positivePitch = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 && n < 500
const pitchPair = (p?: number | number[]): Pair | null =>
  positivePitch(p)
    ? [p, p]
    : Array.isArray(p) && p.length === 2 && positivePitch(p[0]) && positivePitch(p[1])
      ? [p[0], p[1]]
      : null
// Each set is measured in local XY about the same shaft, in millimetres.
// Never combine axes across sets or infer bores from nominal frame size.
type SeatPattern = Partial<
  Pick<FanMount, 'quarter' | 'size' | 'pattern' | 'slotHole' | 'maxThickness' | 'requirePsu'>
> & { pitch?: number | number[] }
export type FanBody = Pick<
  FanInfo,
  'thickness' | 'guard' | 'envelopeDepth' | 'padDepth' | 'nominal' | 'padIds'
>
type FanPattern = FanBody &
  Pick<FanInfo, 'pitch' | 'pattern' | 'mountingHoleDiameter' | 'caseFastenerDiameter'> & {
    diameter?: number
    center?: number[]
    mountPatterns?: { pitch?: number | number[]; holes?: number[][] }[]
  }
export function fanPitches(f: FanPattern): Pair[] {
  if (f.mountPatterns == null) return positivePitch(f.pitch) ? [[f.pitch, f.pitch]] : []
  if (!vector(f.center) || !Array.isArray(f.mountPatterns) || f.mountPatterns.length > 16) return []
  const pitches: Pair[] = []
  for (const set of f.mountPatterns) {
    const p = pitchPair(set?.pitch),
      holes = set?.holes
    if (
      !p ||
      !p.every((n) => n < (f.diameter ?? 0)) ||
      !Array.isArray(holes) ||
      holes.length !== 4 ||
      !holes.every(vector)
    )
      continue
    const [x, y, z] = f.center
    const corners = new Set<number>()
    for (const [a, b, c] of holes) {
      if (
        Math.abs(c - holes[0]![2]) > 0.05 ||
        Math.abs(c - z) > f.thickness / 2 + 0.05 ||
        Math.abs(Math.abs(a - x) * 2 - p[0]) > 0.05 ||
        Math.abs(Math.abs(b - y) * 2 - p[1]) > 0.05
      )
        break
      corners.add((a > x ? 1 : 0) + (b > y ? 2 : 0))
    }
    if (corners.size === 4) pitches.push(p)
  }
  return pitches
}
export function matchesFanPitch(f: FanPattern, pitch?: number | number[], quarter = 0) {
  const p = pitchPair(pitch)
  if (!p) return false
  const i = quarter & 1 ? 1 : 0
  return fanPitches(f).some((q) => Math.abs(p[0] - q[i]) <= 0.05 && Math.abs(p[1] - q[i ? 0 : 1]) <= 0.05)
}
// A square pitch mismatch displaces each corner equally on both axes.
// Measure distance to the centre segment of the obround, including the
// semicircular ends. The case gauge describes a probe, not supplied screws.
function fitsSlotHole(f: FanPattern, seat: SeatPattern) {
  const slot = seat.slotHole
  if (!slot || seat.size !== f.diameter || seat.pattern || f.pattern || !positivePitch(seat.pitch))
    return false
  const { width, length, gauge } = slot
  const shaft = f.caseFastenerDiameter ?? gauge
  if (![width, length, gauge, shaft].every(positivePitch) || width > 12 || length < width || gauge > width)
    return false
  if (
    f.mountingHoleDiameter != null &&
    (!positivePitch(f.mountingHoleDiameter) || shaft > f.mountingHoleDiameter)
  )
    return false
  const pitch = seat.pitch
  return fanPitches(f).some(([x, y]) => {
    if (x !== y) return false
    const offset = Math.abs(x - pitch) / 2
    const pastEnd = Math.max(0, offset - (length - width) / 2)
    return Math.hypot(offset, pastEnd) <= (width - shaft) / 2 + 1e-6
  })
}
// The alternative M3 through-bolt allowance is specific to ordinary 140 mm
// case rails. Neither rule applies to cooler clips or radiator screw layouts.
export function matchesCaseFanPitch(f: FanPattern, seat: SeatPattern, quarter = 0) {
  if (seat.slotHole)
    return (
      fitsSlotHole(f, seat) ||
      (matchesFanPitch(f, seat.pitch, quarter) &&
        (!f.caseFastenerDiameter || f.caseFastenerDiameter <= seat.slotHole.width))
    )
  if (matchesFanPitch(f, seat.pitch, quarter)) return true
  const bore = f.mountingHoleDiameter
  if (
    f.diameter !== 140 ||
    seat.size !== 140 ||
    f.pattern ||
    seat.pattern ||
    f.mountPatterns?.length !== 1 ||
    !fanPitches(f).some(([x, y]) => x === f.pitch && y === f.pitch) ||
    f.caseFastenerDiameter !== 3 ||
    bore == null ||
    f.pitch == null ||
    typeof seat.pitch !== 'number' ||
    !Number.isFinite(bore) ||
    bore > 6 ||
    ![124.5, 125].includes(f.pitch) ||
    ![124.5, 125].includes(seat.pitch)
  )
    return false
  const shift = Math.abs(f.pitch - seat.pitch) / 2
  return Math.hypot(shift, shift) + 0.1 <= (bore - f.caseFastenerDiameter) / 2
}

export function fanPitchLabel(f: FanPattern) {
  const labels = fanPitches(f).map(([x, y]) =>
    x === y ? String(x) : Math.min(x, y) + ' × ' + Math.max(x, y),
  )
  return [...new Set(labels)].join(' / ')
}

// An OEM fan can also declare an independently verified four-hole pattern.
// Keyed seats still require their own key. No inference from frame size,
// an approximate label, or a bare nominal pitch alone.
export function matchesCaseFanPattern(seat: SeatPattern, f: FanPattern, quarter = seat?.quarter) {
  if (seat?.pattern) return seat.pattern === f.pattern
  if (!f.pattern) return true
  return (
    seat?.size === f.diameter && Array.isArray(f.mountPatterns) && matchesFanPitch(f, seat.pitch, quarter)
  )
}

export function compatibleSeat(seat: SeatPattern, f: FanPattern, psu?: PsuInfo) {
  return (
    (!seat?.pitch || (!f.pitch && f.mountPatterns == null) || matchesCaseFanPitch(f, seat, seat.quarter)) &&
    matchesCaseFanPattern(seat, f) &&
    (seat?.maxThickness == null || !(seat.maxThickness < fanFitDepth(f))) &&
    !(seat?.requirePsu?.length && psu && !PsuForm.has(seat.requirePsu, psu.factor))
  )
}
// The grille occupies only the intake side; removing it must not move the
// frame's mounting face. Symmetric corner pads are a different accessory.
export function fanAccessory(f: FanBody) {
  const guard = f?.guard
  return guard && ids(guard.ids) && guard.depth > 0 && guard.depth < f.thickness
    ? { ids: guard.ids, label: '防护网', front: guard.depth }
    : f?.nominal && f.nominal < f.thickness
      ? { ids: Array.isArray(f.padIds) ? f.padIds : ['pads-top', 'pads-bottom'], label: '防振垫', front: 0 }
      : null
}
export const fanExhaust = (seat: Pick<FanMount, 'flow'>, config: Pick<BuildConfig, 'reverseFan'>) =>
  (seat.flow === 'exhaust') !== (config?.reverseFan === true)

// Socket labels can contain spaces and plus signs. Mesh IDs still use the strict ID grammar.
const socketLabel = (s: string) =>
  typeof s === 'string' && s.length <= 96 && (id(s) || CpuSocket.of(s) !== undefined)

// A cooler can include several mutually exclusive socket kits. Only the
// selected kit owns mounting rails, nuts and a backing plate during fit.
// Mesh coordinates (including the remote radiator and the ends of its
// hoses) stay in model space. Keepouts and fixed cable exits were measured
// relative to the original contact, so translate them exactly once.
function kitDatum(info: CoolerInfo, contact?: Triple): CoolerInfo {
  if (!vector(contact) || !vector(info.contact)) return info
  const delta = sub3(info.contact, contact)
  if (delta.every((x) => x === 0)) return info
  function move(p: Triple): Triple
  function move(p?: Triple): Triple | undefined
  function move(p?: Triple) {
    return vector(p) ? add3(p, delta) : p
  }
  const zones = <U extends Bounds>(z: U[]) => z.map((a) => ({ ...a, min: move(a.min), max: move(a.max) }))
  const volumes = info.cableVolumes
  return {
    ...info,
    contact,
    offset: move(info.offset),
    fanCenter: move(info.fanCenter),
    zones: info.zones && zones(info.zones),
    ...(info.loopLeads && {
      loopLeads: {
        ...info.loopLeads,
        fixed: info.loopLeads.fixed?.map((p) => ({
          ...p,
          at: move(p.at),
          ...(p.bootCenter && { bootCenter: move(p.bootCenter) }),
        })),
        ...(info.loopLeads.argb && {
          argb: info.loopLeads.argb.map((p) => (p.base === 'head' ? { ...p, at: move(p.at) } : p)),
        }),
      },
    }),
    ...(volumes?.fixed && {
      cableVolumes: {
        ...volumes,
        fixed: zones(volumes.fixed),
        ...(volumes.modules && {
          modules: Object.fromEntries(Object.entries(volumes.modules).map(([k, v]) => [k, zones(v)])),
        }),
      },
    }),
  }
}

export function selectMountKit(info: CoolerInfo, socket?: string) {
  const kits = (Array.isArray(info?.mountKits) ? info.mountKits : [info?.mountKit]).filter(
    (k): k is NonNullable<typeof k> =>
      !!k && Array.isArray(k.sockets) && k.sockets.every(socketLabel) && ids(k.ids),
  )
  if (!kits.length) return { info }
  const current = socket == null ? kits[0] : kits.find((k) => CpuSocket.has(k.sockets, socket))
  const others = kits.filter((k) => k !== current)
  const hidden = new Set([...(info.fitHidden || []), ...others.flatMap((k) => k.ids)])
  const inactive = new Set(others.flatMap((k) => (ids(k.zones) ? k.zones : [])))
  for (const part of current?.ids || []) hidden.delete(part)
  for (const zone of current?.zones || []) inactive.delete(zone)
  return {
    current,
    missing: socket != null && !current,
    info: kitDatum(
      {
        ...info,
        fitHidden: [...hidden],
        zones: info.zones?.filter((z) => !inactive.has(z.id)),
        ...(Array.isArray(current?.mountTurns) &&
          current.mountTurns.length &&
          current.mountTurns.every((v) => [0, 1, 2, 3].includes(v)) && { mountTurns: current.mountTurns }),
      },
      current?.contact,
    ),
  }
}
