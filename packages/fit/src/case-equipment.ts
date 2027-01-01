import { map3 } from './axes.ts'
import type { FanWiringContext, FanWiringSeat } from './fan-leads.ts'
import type { ChassisInfo, FanCable, PsuMount, PsuInfo, Triple, PsuPosition, FanMount } from './types.ts'
import { sandwichFanLeads } from './paths/sandwich-anchors.ts'
import { registerSandwichSeat, type SeatFrame } from './sandwich-seat.ts'
import { isFrontSignal } from './specs-signal.ts'
import { PsuForm } from './specs-power.ts'
import { fanFitDepth } from './cooling.ts'
import { factoryDrawing } from './factory-drawings.ts'

// The 2024 SF1000 includes a plate. The similarly named SF1000L does not.
// Identify the measured supply by its fastener survey, never just by wattage.
// Torrent Nano FD-C-TOR1N-01 has a fixed ATX rear window in all three tray
// positions. Only that window was checked. Do not register unrelated wiring
// or assume the ATX hole pattern belongs to the bare SFX rear face.
const sf1000Plate = {
  sku: 'CP-9020257',
  manual: 'https://www.corsair.com/us/en/explorer/diy-builder/power-supply-units/corsair-sf-series/',
  source:
    'https://www.corsair.com/us/en/explorer/diy-builder/power-supply-units/sf750sf850sf1000-platinum-atx-31-everything-you-need-to-know/',
}

type Survey = NonNullable<PsuInfo['screwChecks']>
type EquipmentSupply = Pick<PsuInfo, 'factor'> & {
  size?: Triple
  screwChecks?: Pick<Survey, 'sha256'> & { holes: Pick<Survey['holes'][number], 'u' | 'v'>[] }
}
function suppliedPlate(hash: string | undefined, psu: PsuMount, p?: EquipmentSupply) {
  if (
    (hash === 'v-fb6e952e326f40' || hash === 'v-84503bbbe7b80c') &&
    psu.owner === 'psu-window' &&
    !psu.ac &&
    p &&
    PsuForm.is(p.factor, PsuForm.SFX) &&
    p.screwChecks?.sha256 === '6be692362b611813136f32aae4cf87e4f0b3efc159256e73548220f04b1cfec7' &&
    Array.isArray(p.size) &&
    p.size.join() === '100,63.5,125' &&
    Array.isArray(psu.fasteners?.points) &&
    psu.fasteners.points.length === 4 &&
    Array.isArray(p.screwChecks.holes) &&
    p.screwChecks.holes.length === 6
  ) {
    // The screw survey uses AC-face coordinates. The plate drawing looks
    // from the opposite side with vertical positive downwards. Keep the
    // installed axes separate from the estimated aperture and plate gauge.
    const points = [
      ...psu.fasteners.points,
      ...p.screwChecks.holes.map((h): [number, number] => [h?.u, h?.v]),
    ]
    if (points.every((q) => Array.isArray(q) && q.length === 2 && q.every(Number.isFinite)))
      return { ...sf1000Plate, bores: points.map(([u, v]: [number, number]): [number, number] => [-u, -v]) }
  }
}

type FanDepth = Pick<FanMount, 'installedThickness' | 'installedPadDepth'> & {
  installedEnvelopeDepth?: number
}
type FanFrame = { mounts: { fans: FanDepth[] } }
type EquipmentFrame = SeatFrame &
  Pick<ChassisInfo, 'frontIO' | 'fanLeads' | 'fanHub' | 'trialEnvelope'> & {
    power?: ChassisInfo['power']
    mounts?: { psu?: PsuMount; fans?: FanDepth[] }
  }

// Never mutate the catalog, which is shared by the picker, previews and saved lists.
// Native metadata wins. Legacy registrations only apply to the measured geometry.
export function caseEquipment(h: ChassisInfo, hash?: string, p?: EquipmentSupply): ChassisInfo
export function caseEquipment(h: FanFrame): FanFrame
export function caseEquipment(h: EquipmentFrame, hash?: string, p?: EquipmentSupply) {
  h = registerSandwichSeat(h, hash)
  if (h.mounts?.fans?.some((s) => (s.installedPadDepth ?? 0) > 0)) {
    const fans = h.mounts.fans.map((seat) => {
      const { installedPadDepth: padDepth, installedThickness: thickness } = seat
      if (
        !padDepth ||
        thickness == null ||
        ('installedEnvelopeDepth' in seat && seat.installedEnvelopeDepth != null)
      )
        return seat
      return {
        ...seat,
        installedEnvelopeDepth: thickness,
        installedThickness: fanFitDepth({ padDepth, thickness }),
      }
    })
    h = { ...h, mounts: { ...h.mounts, fans } }
  }
  const drawing = factoryDrawing(hash ?? '')
  const frontIO = h.frontIO ?? drawing?.layouts?.[h.activeProfile?.id ?? ''] ?? drawing?.frontIO
  const fanLeads = h.fanLeads ?? drawing?.fanLeads ?? sandwichFanLeads(hash)
  const fanHub = h.fanHub ?? drawing?.fanHub
  const shell = drawing
    ? { ...h, frontIO, fanLeads, fanHub, trialEnvelope: h.trialEnvelope ?? drawing.trialEnvelope }
    : fanLeads && !h.fanLeads
      ? { ...h, fanLeads }
      : h
  const psu = h.mounts?.psu
  const factor = PsuForm.of(p?.factor)
  if (!h.mounts || !psu?.positions?.length || !factor || !PsuForm.has([PsuForm.SFX, PsuForm.SFX_L], factor))
    return shell
  const face = psu.sfxFace ?? drawing?.sfxFace
  const native = PsuForm.has(h.power, factor)
  const plate = suppliedPlate(hash, psu, p)
  if (!face && ((!drawing && !plate) || native)) return shell
  // The small PSU is mounted to a separate centred conversion plate only
  // on an ordinary ATX rear opening, never on straps or a sideways extension.
  const positions = psu.positions.map((m: PsuPosition & { adapter?: boolean }) => {
    if (!PsuForm.has(m.factors, PsuForm.ATX) || PsuForm.has(m.factors, factor)) return m
    const delta = face?.delta?.[m.id]
    if (
      native &&
      PsuForm.is(factor, PsuForm.SFX) &&
      Array.isArray(delta) &&
      delta.length === 3 &&
      delta.every(Number.isFinite)
    ) {
      const off = face?.hide || []
      return {
        ...m,
        factors: [...(m.factors ?? []), factor],
        seatDelta: map3(delta, (a, i) => a + (m.into || psu.into)[i]!),
        estimatedFace: true,
        hide: [...(m.hide || []), ...off],
        show: (m.show || []).filter((k) => !off.includes(k)),
        url: face?.source || m.url,
        note: '按共用支架的 SFX 孔位估算，请复核螺孔与交流插头净空。',
      }
    }
    const into = m.into || psu.into
    if (
      native ||
      face ||
      (!drawing && !plate) ||
      h.power?.length !== 1 ||
      !PsuForm.has(h.power, PsuForm.ATX) ||
      into?.[0] !== 1 ||
      m.adapter === false
    )
      return m
    return {
      ...m,
      factors: [...(m.factors ?? []), factor],
      adapter: true,
      seatDelta: map3(into, (a) => a * 1.5),
      note: '按居中转接框试装，需核对实际偏置、螺孔、进风面和线长。',
      ...(plate && {
        adapterSpec: plate,
        estimatedFace: true,
        url: plate.source,
        note: 'SF1000（CP-9020257）随附 SFX 转 ATX 支架。按居中转接框试装，支架偏置、螺孔和交流插头净空待核。',
      }),
    }
  })
  return { ...shell, mounts: { ...h.mounts, psu: { ...psu, positions } } }
}

export function factorySeats(result: Pick<FanWiringContext, 'v' | 'fit' | 'unplaced'>, hidden: Set<string>) {
  const h = result.v.chassis
  if (!h?.mounts || result.unplaced?.has('chassis')) return []
  const seen = new Set<string>(),
    active: { seat: FanWiringSeat; lead?: FanCable | null }[] = []
  for (const seat of h.mounts.fans || []) {
    if (!seat.installed?.length || seat.installed.some((id) => hidden.has(id) || seen.has(id))) continue
    for (const id of seat.installed) seen.add(id)
    const lead = seat.lead ?? (Object.hasOwn(h.fanLeads || {}, seat.id) ? h.fanLeads?.[seat.id] : null)
    active.push({ seat, lead })
  }
  return active
}

const point = (p?: number[]) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)
export function leadRoot(lead: { fixed?: Triple[]; at?: Triple }) {
  const fixed = lead?.fixed
  if (
    !Array.isArray(fixed) ||
    fixed.length < 2 ||
    fixed.length > 96 ||
    !fixed.every(point) ||
    !point(lead.at) ||
    !fixed.at(-1)!.every((x, i) => Math.abs(x - lead.at![i]!) < 0.01)
  )
    return
  return fixed
}

type LeadVisibility = { at?: Triple; hide?: string[] }
type LeadFrame = {
  frontIO?: { type: string; hide?: string[] }[]
  mounts?: { fans?: (Pick<FanMount, 'id' | 'installed'> & { lead?: LeadVisibility })[] }
  fanLeads?: Record<string, LeadVisibility>
  fanHub?: { control?: LeadVisibility }
}
export function displayLeads(h: LeadFrame) {
  const keys = new Set<string>()
  const add = (lead?: { hide?: string[] }) => {
    if (Array.isArray(lead?.hide)) for (const id of lead.hide) if (typeof id === 'string') keys.add(id)
  }
  if (Array.isArray(h?.frontIO)) for (const lead of h.frontIO) if (isFrontSignal(lead?.type)) add(lead)
  for (const seat of h?.mounts?.fans || [])
    if (seat.installed?.length) add(seat.lead ?? h.fanLeads?.[seat.id])
  add(h?.fanHub?.control)
  return keys
}
