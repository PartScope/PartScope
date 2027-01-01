import { isPoint, map3 } from './axes.ts'
import type { AssemblyAssets } from './layout.ts'
import type { CardInfo, GpuInfo } from './hardware.ts'
import type { FittedSlot, ExpansionFit } from './fit-state.ts'
import type {
  BuildConfig,
  FitState,
  BoardInfo,
  ChassisInfo,
  ReportIssue,
  MountChoice,
  EncodedMount,
  CardEdge,
  Triple,
  AssemblyPlan,
  AssemblyLayout,
  NewMount,
  CardDrive,
  CardBracket,
  CaseFit,
  GpuPose,
  FitContext,
  MountedGpu,
  MountedCard,
  IssueLevel,
  ContactProfile,
} from './types.ts'
// Expansion devices are independent instances. Neither the PCIe opening
// in the chassis nor a populated motherboard slot is a spare drive bay.
import { CardLayout, CardProfile, PegMount, isPcieBus, pcieLanes, specEntry } from './specs-storage.ts'
import { insertionDepth, x16Size, plateRegistration, alternatePlate } from './pcie.ts'
import { riserPosition, chooseRiserRibbon } from './riser.ts'
import { boardOrigin } from './specs-board.ts'
type PlateCandidate = Partial<
  Pick<CardBracket, 'id' | 'profile' | 'hide' | 'replaces' | 'url' | 'mountChecks'>
>
type EdgeDevice = Pick<
  CardInfo,
  | 'mechanical'
  | 'slots'
  | 'length'
  | 'profile'
  | 'size'
  | 'edge'
  | 'keepouts'
  | 'shellOff'
  | 'boardChecks'
  | 'lowProfileChecks'
> &
  Partial<
    Pick<GpuInfo, 'bracketSlots' | 'removeSlots' | 'bodyBounds' | 'modules' | 'rearPlates' | 'rearPlate'>
  > & {
    brackets?: Partial<Record<'full' | 'low', PlateCandidate>>
  }
type Occupation = ExpansionFit['occupied'][number]
const token = (v: unknown): v is string => typeof v === 'string' && /^[a-z0-9_.-]{1,60}$/i.test(v)
type CardInput =
  | (Omit<NewMount, 'bare'> & { bare?: unknown })
  | [key: string, id: string, slot?: string | null, bare?: unknown]
export function cardList(c: { cards?: CardInput[] }) {
  const result: Omit<MountChoice, 'bracket'>[] = []
  if (!Array.isArray(c?.cards)) return result
  for (const item of c.cards.slice(0, 16)) {
    const [key, id, slot] = Array.isArray(item) ? item : [item?.key, item?.id, item?.slot]
    const bare = Array.isArray(item) ? item[3] === 1 : item?.bare === true
    if (
      typeof id !== 'string' ||
      !/^[a-z0-9_-]{1,96}$/i.test(id) ||
      (key && (!/^c[1-9][0-9]{0,3}$/.test(key) || result.some((c) => c.key === key)))
    )
      continue
    let n = 1
    while (result.some((c) => c.key === 'c' + n)) n++
    result.push({ key: key || 'c' + n, id, ...(token(slot) ? { slot } : {}), ...(bare ? { bare } : {}) })
  }
  return result
}
export function withCards(c: BuildConfig, cards?: Parameters<typeof cardList>[0]['cards']) {
  const next = { ...c },
    valid = cardList({ cards })
  if (valid.length) next.cards = valid
  else delete next.cards
  return next
}
export function reviseCard(c: BuildConfig, key: string | null, item?: NewMount | null) {
  const list = cardList(c)
  const changed = key && list.some((e) => e.key === key && e.id !== item?.id)
  const next = withCards(
    c,
    key
      ? list.flatMap((e) => (e.key !== key ? [e] : item ? [{ ...item, key }] : []))
      : item
        ? [...list, item]
        : list,
  )
  if (changed) retargetDisks(next, 'card/' + key + '/')
  return next
}
// Keep a disk attached on promotion, never on replacement by a different card.
export function retargetDisks(
  next: Omit<BuildConfig, 'disks'> & { disks?: (MountChoice | EncodedMount)[] },
  prefix: string,
  promoted?: string,
) {
  const move = (slot: string) => {
    if (typeof slot !== 'string') return slot
    if (slot.startsWith(prefix)) return 'pending'
    const from = promoted && 'gpu/' + promoted + '/'
    return from && slot.startsWith(from) ? 'gpu/gpu/' + slot.slice(from.length) : slot
  }
  for (const name of ['driveSlot', 'secondSlot'] as const) if (next[name]) next[name] = move(next[name])
  if (Array.isArray(next.disks))
    next.disks = next.disks.map((d) =>
      Array.isArray(d)
        ? d.length === 3
          ? [d[0], d[1], move(d[2]!)]
          : d
        : d?.slot
          ? { ...d, slot: move(d.slot) }
          : d,
    )
}
export function packCards<T extends Pick<BuildConfig, 'cards'>>(c: T) {
  if (!c.cards) return c
  const cards = c.cards.map((i): EncodedMount | [string, string, string | null, 1] =>
    i.bare === true ? [i.key, i.id, i.slot ?? null, 1] : i.slot ? [i.key, i.id, i.slot] : [i.key, i.id],
  )
  return { ...c, cards }
}

// Main graphics hardware remains in config.gpu. Instances keep stable keys
// across slot changes, repeated models and compact share-link round trips.
export function gpuList(config: { gpus?: (NewMount | EncodedMount)[] }) {
  const result: MountChoice[] = []
  if (!Array.isArray(config?.gpus)) return result
  for (const item of config.gpus.slice(0, 15)) {
    const [key, id, slot] = Array.isArray(item) ? item : [item?.key, item?.id, item?.slot]
    if (
      typeof id !== 'string' ||
      !/^[a-z0-9_-]{1,96}$/i.test(id) ||
      (key != null &&
        (typeof key !== 'string' || !/^g[1-9][0-9]{0,3}$/.test(key) || result.some((c) => c.key === key)))
    )
      continue
    let n = 1
    while (result.some((c) => c.key === 'g' + n)) n++
    result.push({ key: key || 'g' + n, id, ...(token(slot) ? { slot } : {}) })
  }
  return result
}
export function withGpus(config: BuildConfig, items: NonNullable<Parameters<typeof gpuList>[0]['gpus']>) {
  const next = { ...config }
  const valid = gpuList({ gpus: items })
  if (valid.length) next.gpus = valid
  else delete next.gpus
  return next
}
export function reviseGpu(config: BuildConfig, key: string | null, item?: NewMount | null) {
  const list = gpuList(config)
  const next = withGpus(
    config,
    key
      ? list.flatMap((e) => (e.key !== key ? [e] : item ? [{ ...item, key }] : []))
      : item
        ? [...list, item]
        : list,
  )
  if (key && list.some((e) => e.key === key && e.id !== item?.id)) retargetDisks(next, 'gpu/' + key + '/')
  return next
}
export function packGpus<T extends Pick<BuildConfig, 'gpus'>>(config: T) {
  if (!config.gpus) return config
  const gpus = gpuList(config).map(({ key, id, slot }): EncodedMount => (slot ? [key, id, slot] : [key, id]))
  return { ...config, gpus }
}

export function exportGpus(fit: FitState) {
  return (fit.expansion?.gpus || []).map((c) => ({
    id: c.id,
    role: '显卡',
    name: c.row?.name || c.id,
    brand: c.row?.brand,
    version: c.row?.product?._bundle?.version,
    instance: c.key,
    quantity: 1,
    slot: c.socket?.id,
    requested: c.slot,
    location: c.first != null ? '第 ' + (c.first + 1) + ' 挡' : undefined,
    connection: c.link,
    source: c.row?.url,
    note: c.reason,
  }))
}
const isVec = isPoint
const count = (n: number | undefined, max = 16): n is number =>
  n != null && Number.isInteger(n) && n > 0 && n <= max
const millimetres = (n: number) => (Number.isFinite(n) ? +n.toFixed(2) : n)

// Early carrier assemblies treated removal of the sliding frame and tail
// support as loss of the socket. Only recover that registration when the
// matching socket body still encloses the measured contact datum.
function exposedDrive(
  port: CardDrive,
  disabled: string[],
  hidden: Set<string>,
  kept: Map<string, NonNullable<CardInfo['keepouts']>[number]>,
): CardDrive {
  const missing = disabled.includes(port.id)
  if (!missing && port.shellOffTailSupport !== false) return port
  const n = /^m2-([1-9]\d*)$/.exec(port.id)?.[1]
  const legacy =
    missing &&
    port.shellOffTailSupport === undefined &&
    n &&
    hidden.has('carrier-' + n) &&
    hidden.has('tail-' + n)
  const socket = kept.get(port.owner ?? port.id)
  if (
    (!missing || legacy) &&
    socket &&
    isVec(port.at) &&
    port.at.every((v, i) => v >= socket.min[i]! && v <= socket.max[i]!)
  )
    return { ...port, needsTailSupport: true }
  return { ...port, disabled: '已拆下外壳和盘架，请装回后再安装硬盘' }
}

// A shell change is local to one card instance. Keep the source mesh, edge
// datum and bracket reference fixed. Old insertion trials and keepouts are
// specific to the assembled housing and cannot describe the exposed board.
type RetainedPart = { id?: string; owner?: string }
type ShellRegistration = NonNullable<CardInfo['shellOff']>
type ShellCandidate = Pick<
  CardInfo,
  | 'length'
  | 'unavailable'
  | 'drives'
  | 'fitHidden'
  | 'keepouts'
  | 'brackets'
  | 'boardChecks'
  | 'lowProfileChecks'
  | 'hostNote'
> & {
  edge?: CardEdge
  headers?: RetainedPart[]
  storagePorts?: RetainedPart[]
  power?: RetainedPart[]
  rotors?: { ids: string[] }[]
  shellOff?: ShellRegistration | { [K in keyof ShellRegistration]?: never } | null
}
export function cardInfo(info: CardInfo, bare?: boolean): CardInfo
export function cardInfo(info: ShellCandidate, bare?: boolean): ShellCandidate
export function cardInfo(info?: CardInfo, bare?: boolean): CardInfo | undefined
export function cardInfo(info?: ShellCandidate, bare?: boolean): ShellCandidate | undefined {
  const off = info?.shellOff
  if (
    bare !== true ||
    !off ||
    info.unavailable === true ||
    !Number.isFinite(info.length) ||
    !Array.isArray(off.ids) ||
    !off.ids.length ||
    !off.ids.every(token) ||
    off.length === undefined ||
    !Number.isFinite(off.length) ||
    off.length <= 0 ||
    (info.length != null && off.length > info.length) ||
    typeof off.note !== 'string' ||
    !off.note.trim() ||
    !Array.isArray(off.keepouts) ||
    !off.keepouts.length
  )
    return info
  const disabled = off.disabledDrives === undefined ? [] : off.disabledDrives
  if (
    !Array.isArray(disabled) ||
    disabled.length !== new Set(disabled).size ||
    disabled.some((id) => !token(id) || !Array.isArray(info.drives) || !info.drives.some((d) => d?.id === id))
  )
    return info
  const hidden = new Set(off.ids.map((id) => id.toLowerCase()))
  const removed = (id?: string) => typeof id === 'string' && hidden.has(id.toLowerCase())
  if (
    hidden.size !== off.ids.length ||
    ['pcb', 'card-edge', 'bracket', 'fan-port'].some(removed) ||
    removed(info.edge?.id) ||
    removed(info.edge?.owner) ||
    [info.power, info.storagePorts, info.drives, info.headers].some(
      (ports) =>
        ports &&
        (!Array.isArray(ports) ||
          ports.some((p) => removed(p?.id) || (p && 'owner' in p && removed(p.owner)))),
    ) ||
    Object.values(info.brackets || {}).some(
      (b) => removed(b?.id) || (Array.isArray(b?.hide) && b.hide.some(removed)),
    ) ||
    (info.rotors &&
      (!Array.isArray(info.rotors) ||
        info.rotors.some((r) => !Array.isArray(r?.ids) || (r.ids.some(removed) && !r.ids.every(removed))))) ||
    !off.keepouts.every(
      (p) =>
        token(p?.id) &&
        !removed(p.id) &&
        isVec(p.min) &&
        isVec(p.max) &&
        p.min.every((v, i) => v < p.max[i]!),
    ) ||
    new Set(off.keepouts.map((p) => p.id.toLowerCase())).size !== off.keepouts.length
  )
    return info
  const kept = new Map(off.keepouts.map((p) => [p.id, p]))
  return {
    ...info,
    length: off.length,
    fitHidden: [...new Set([...(info.fitHidden || []), ...off.ids])],
    keepouts: off.keepouts,
    boardChecks: off.boardChecks,
    lowProfileChecks: off.lowProfileChecks,
    hostNote: off.note,
    rotors: info.rotors?.filter((r) => !r.ids.some(removed)),
    drives: info.drives?.map((d) => exposedDrive(d, disabled, hidden, kept)),
  }
}

export function cardSummary(info: CardInfo) {
  return [
    info.mechanical && 'PCIe ×' + info.mechanical + ' 机械',
    slotCount(info) + ' 挡',
    info.length && '长 ' + millimetres(info.length) + ' mm',
  ]
    .filter(Boolean)
    .join(' · ')
}

// Older packages identify the replacement profile by its map key alone.
function bracketFor(
  info: CardInfo,
  wanted: string | undefined,
  slot?: FittedSlot,
  state?: ExpansionFit,
): CardBracket | undefined
function bracketFor(
  info: EdgeDevice,
  wanted: string | undefined,
  slot?: FittedSlot,
  state?: ExpansionFit,
): PlateCandidate | undefined
function bracketFor(info: EdgeDevice, wanted: string | undefined, slot?: FittedSlot, state?: ExpansionFit) {
  const b = specEntry(CardProfile, info?.brackets, wanted)
  if (
    wanted &&
    token(b?.id) &&
    (b.profile == null || CardProfile.same(b.profile, wanted)) &&
    Array.isArray(b.hide) &&
    b.hide.length &&
    b.hide.every(token)
  ) {
    if (!CardProfile.same(info.profile, wanted)) return b
    // Two plates can have the same height but different return flanges.
    // Keep the supplied plate wherever it fits. A swap requires a measured
    // insertion for both plates on this board revision and housing state.
    if (
      !slot ||
      !state ||
      !token(b.replaces) ||
      b.hide.length !== 1 ||
      b.hide[0] !== b.replaces ||
      b.id === b.replaces ||
      typeof b.url !== 'string' ||
      !b.url.trim() ||
      !Array.isArray(info.keepouts) ||
      !info.keepouts.some((part) => part?.id === b.replaces && part.kind === 'bracket') ||
      !CardProfile.same(b.profile, wanted)
    )
      return
    const stock = plateTrial(slot, info, state, info.profile)
    if (stock?.interference?.length && !stock.interference.some((hit) => hit.key === b.replaces)) return
    const alternate = b.mountChecks && plateTrial(slot, info, state, wanted, b)
    const depth = (trial?: ContactProfile) => insertionDepth(slot.seat?.engagement, slot.seat?.at?.[2], trial)
    if (depth(stock)?.blocked && Number.isFinite(depth(alternate)?.depth)) return b
  }
}

// The catalog's card-edge datum is centered on the host contacts. An x16
// card through an open x8 end therefore takes an x8 datum, not the body's
// centre. Keep an explicit, measured registration ahead of this fallback.
// Contact offsets from pin 1 match edge.slotDatum.offsetFromFirstPin in
// archived carrier drawings. Missing dimensions never imply a zero offset.
// The paired x16 and x1 centers on GENE differ by 87.11 - 55.11 = 32 mm.
const contactOffset: Record<number, number> = { 1: 9.5, 4: 16.5, 8: 25, 16: 41.5 }
function edgePoint(edge: CardEdge | undefined, width: number, at?: Triple) {
  if (!edge || !isVec(at)) return
  const reference = edge.referenceWidth ?? 16
  if (width === reference) return at
  const offset = (n: number) => edge.slotDatum?.offsetFromFirstPin?.[n] ?? contactOffset[n] ?? NaN
  const delta = offset(width) - offset(reference)
  const axis = edge.along ?? [1, 0, 0]
  if (!Number.isFinite(delta) || !isVec(axis)) return
  return map3(at, (value, i) => value + axis[i] * delta)
}
export function cardEdgeAt(info: { edge?: CardEdge }, mechanical: number) {
  const edge = info?.edge
  return edge?.atBySlot?.[mechanical] ?? edgePoint(edge, mechanical, edge?.at)
}
export function cardTipAt(info: { edge?: CardEdge }, mechanical: number) {
  const edge = info?.edge
  return edge?.tipBySlot?.[mechanical] ?? edgePoint(edge, mechanical, edge?.tip)
}
// A board can expose fewer electrical lanes than its socket accepts.
// Place a short card by the common PCIe datum, never by its visual centre.
export function sockets(board?: BoardInfo): FittedSlot[] {
  if (!board) return []
  const seats = board?.rules?.frame?.seats || {}
  const slots = Array.isArray(board?.expansionSlots) ? board.expansionSlots : []
  const rear = PegMount.is(board?.pegMount?.kind, PegMount.REAR_DIRECT)
  if (
    !rear &&
    !slots.length &&
    board?.peg &&
    seats[board.peg] &&
    Number.isFinite(seats[board.peg]!.at?.[1])
  ) {
    // Standard rear opening pitch. Only the explicitly identified primary
    // x16 slot can be recovered from the legacy single-GPU datum.
    const y = seats[board.peg]!.at[1],
      n = Math.round((y - 162.26) / 20.32)
    if (n >= 0 && Math.abs(y - 162.26 - n * 20.32) < 2.2)
      return [
        {
          id: board.peg,
          mechanical: 16,
          position: n + 1,
          primary: true,
          gen: board.gen,
          seat: seats[board.peg],
        },
      ]
  }
  const verified = slots.filter(
    (s) => token(s?.id) && count(s.position, 16) && [1, 2, 4, 8, 16].includes(s.mechanical),
  )
  return verified
    .map((s) => {
      const slot: FittedSlot = { ...s, seat: seats[s.id] }
      // Bank membership comes from the host registration, never from an
      // unrelated vendor extension named "side" on a legacy slot.
      delete slot.side
      if (rear && (s.primary || s.id === board.peg)) {
        slot.side = 'rear'
        slot.bank = 'rear'
      }
      return slot
    })
    .sort((a, b) => a.position - b.position)
}
export const slotCount = (info?: EdgeDevice) =>
  Math.max(1, Math.ceil(info?.slots || (info?.size?.[2] ?? 0) / 20.32 || 1))
export const gpuCoverCount = (info?: EdgeDevice) => info?.removeSlots || info?.bracketSlots || slotCount(info)

// The two opening banks can both start at window one. Share the actual
// removal list across the renderer, cable keepouts and triangle review.
export function expansionHidden(
  h: ChassisInfo | null,
  c: CaseFit | undefined,
  plan: AssemblyPlan,
  assets: AssemblyAssets,
  gpu?: GpuInfo,
  dims: AssemblyLayout['dims'] = [],
) {
  const mount = h?.mounts?.gpu
  if (!mount || !c) return []
  const hidden = new Set<string>()
  const remove = (covers: string[][] | undefined, key: string, first: number, span: number) => {
    const locks = c.rearLocks?.[key]?.locks || []
    const retain = new Set(locks.filter((l) => l.seated).flatMap((l) => l.screws))
    for (const lock of locks) if (!lock.seated) for (const id of lock.screws) hidden.add(id)
    for (const id of (covers || []).slice(first, first + span).flat()) if (!retain.has(id)) hidden.add(id)
  }
  const front = CardLayout.is(h.layout, CardLayout.BKB)
    ? mount.rearDirect?.frontCovers
    : mount.riser
      ? mount.riser.direct?.covers
      : mount.covers
  for (const ex of c.accessories || [])
    if (ex.place && front && assets.board && plan.board?.length && ex.first != null)
      remove(front, ex.id, ex.first, ex.span)
  for (const card of plan.aic || [])
    if (
      front &&
      card.assetKey &&
      card.slot &&
      card.first != null &&
      card.span != null &&
      assets[card.assetKey]
    )
      remove(front, card.slot, card.first, card.span)
  const removeGraphics = (p: Omit<GpuPose, 'bracket'>) => {
    const key = p.slot ?? 'gpu'
    const unit = c.gpus?.find((g) => g.key === key)
    const bank = p.bank ?? unit?.bank
    const first = p.first ?? unit?.first ?? (key === 'gpu' ? (c.firstSlot ?? 0) : undefined)
    if (first == null) return
    remove(
      bank === 'direct' ? front : mount.covers,
      key,
      first,
      p.span ?? unit?.span ?? gpuCoverCount(p.info ?? unit?.info ?? gpu),
    )
  }
  for (const card of plan.gpu || []) if (assets[card.assetKey ?? 'gpu']) removeGraphics(card)
  for (const item of dims) if (item.id === 'gpu') removeGraphics(item)
  return [...hidden]
}
type CoverSlot = Pick<
  FittedSlot,
  | 'id'
  | 'primary'
  | 'removeAboveEdge'
  | 'clearanceOccupied'
  | 'fixedBlockers'
  | 'coverParts'
  | 'removableParts'
>
type CoverCard = { location?: string; mechanical?: number; info?: { mechanical?: number } }
interface CoverPlan {
  aic?: readonly CoverCard[]
  gpu?: readonly CoverCard[]
  accessories?: readonly Pick<ExpansionFit['accessories'][number], 'location' | 'mechanical' | 'place'>[]
  hostSocket?: Pick<FittedSlot, 'id'>
}
const needsClearance = (slot: CoverSlot, width: number) =>
  slot.removeAboveEdge == null || width > slot.removeAboveEdge
function slotRemovals(slot: CoverSlot, width: number) {
  if (slot.clearanceOccupied?.length || !needsClearance(slot, width)) return []
  const fixed = new Set(slot.fixedBlockers || [])
  return [...(slot.coverParts || []), ...(slot.removableParts || [])].filter((id) => !fixed.has(id))
}
// A shared cover leaves with its first mounted card. Some open slots only
// require removal when longer contact fingers extend past the connector.
export function slotCovers(slots: readonly CoverSlot[], plan: CoverPlan) {
  const used = new Map<string | undefined, number>()
  for (const p of plan.aic || []) used.set(p.location, p.info?.mechanical ?? p.mechanical ?? 16)
  for (const ex of plan.accessories || []) if (ex.place) used.set(ex.location, ex.mechanical ?? 16)
  const primary = slots.find((s) => s.primary) || slots[0]
  for (const p of plan.gpu || [])
    used.set(p.location ?? primary?.id, p.info?.mechanical ?? p.mechanical ?? 16)
  if (plan.hostSocket) used.set(plan.hostSocket.id, 16)
  return [
    ...new Set(
      slots.flatMap((slot) => {
        const width = used.get(slot.id)
        return width === undefined ? [] : slotRemovals(slot, width)
      }),
    ),
  ]
}
// A folded lip can clear the bottom edge of a short board but strike a
// taller PCB. Use the plate that will actually be installed, even on a
// bench. Legacy packages carry just one undifferentiated trial table.
export function cardTrial(s: FittedSlot, info: EdgeDevice, state: ExpansionFit) {
  const wanted = state.bracketProfile ?? info?.profile
  const replacement = bracketFor(info, wanted, s, state)
  return plateTrial(s, info, state, replacement ? wanted : info?.profile, replacement)
}
function plateTrial(
  s: FittedSlot,
  info: EdgeDevice,
  state: ExpansionFit,
  plate: string | undefined,
  replacement?: Pick<CardBracket, 'mountChecks'>,
) {
  const checks = replacement?.mountChecks
    ? replacement.mountChecks[info.shellOff && info.keepouts === info.shellOff.keepouts ? 'bare' : 'stock']
    : CardProfile.is(plate, CardProfile.LOW) && info?.lowProfileChecks !== undefined
      ? info.lowProfileChecks
      : info?.boardChecks
  const trial = checks?.[state.boardKey]?.[s.id]
  if (
    trial?.boardSha256 &&
    (trial.boardSha256 !== state.boardSha256 ||
      !s.seat ||
      trial.nominal == null ||
      !Number.isFinite(s.seat.at?.[2]) ||
      Math.abs(trial.nominal - s.seat.at[2]) > 0.0001)
  )
    return
  if (!Array.isArray(trial?.obstacles) || !trial.obstacles.length) return trial
  const removed = new Set(slotRemovals(s, edgeWidth(info)))
  const obstacles = trial.obstacles.filter((id) => !removed.has(id))
  if (obstacles.length === trial.obstacles.length) return trial
  // A collision against a removed plate is not evidence of contact with the PCB.
  return obstacles.length ? { ...trial, obstacles } : undefined
}
const travelAt = (s: FittedSlot, info: EdgeDevice, state: ExpansionFit) =>
  insertionDepth(s.seat?.engagement, s.seat?.at?.[2], cardTrial(s, info, state))
function obstruction(s: FittedSlot, info: EdgeDevice, state: ExpansionFit) {
  const names = cardTrial(s, info, state)?.obstacles
  return names?.length ? '，与 ' + names.slice(0, 3).join('、') + ' 干涉' : ''
}
const edgeWidth = (info: EdgeDevice) => info?.mechanical ?? 16
function edgeLength(info: EdgeDevice) {
  const mm = info?.edge?.size?.[0] ?? info?.edge?.length
  if (mm != null && Number.isFinite(mm) && mm > 0) return mm
  const tongue = info?.keepouts?.find((box) => box.id === (info.edge?.id ?? 'card-edge'))
  if (isVec(tongue?.max) && isVec(tongue?.min) && tongue.max[0] > tongue.min[0])
    return tongue.max[0] - tongue.min[0]
  return edgeWidth(info) === 16 ? x16Size[0] : undefined
}
function edgeBlocker(s: FittedSlot, info: EdgeDevice) {
  const width = edgeWidth(info)
  if (s.clearanceOccupied?.length && needsClearance(s, width))
    return '开放尾端净空不足 · ' + s.clearanceOccupied.join('、')
  if (width <= s.mechanical) return
  if (s.open !== true) return '插槽仅容纳 ×' + s.mechanical + ' 金手指'
  if (
    width > (s.maxEdge ?? 16) ||
    (s.maxLength != null && Number.isFinite(s.maxLength) && (edgeLength(info) ?? 0) > s.maxLength + 1e-5)
  )
    return '开放尾端净空不足' + (s.fixedBlockers?.length ? ' · ' + s.fixedBlockers.join('、') : '')
}
function gpuPlate(info: EdgeDevice, wanted?: string) {
  if (!wanted) return true
  if (info.rearPlates) {
    const plate = specEntry(CardProfile, info.rearPlates, wanted)
    return (
      CardProfile.same(plate?.profile, wanted) &&
      info.modules?.options?.some((option) => CardProfile.same(option.id, wanted) && option.ids?.length)
    )
  }
  return CardProfile.same(info.rearPlate?.profile ?? info.profile ?? CardProfile.FULL, wanted)
}
// Side-panel room is measured from the actual contact tip. A low-profile
// mounting plate by itself says nothing about the far edge of the shroud.
function abovePanel(s: FittedSlot, info: EdgeDevice, layout: ExpansionFit, graphics: boolean) {
  if (layout.panelZ == null || !s.seat) return false
  const room = layout.panelZ - s.seat.at[2]
  if (!layout.lowProfile || !Number.isFinite(room)) return false
  const datum = graphics ? cardTipAt(info, s.mechanical) : cardEdgeAt(info, s.mechanical)
  const top = graphics ? info.bodyBounds?.max?.[1] : info.keepouts?.find((box) => box.id === 'pcb')?.max?.[1]
  const height = isVec(datum) && top != null && Number.isFinite(top) ? top - datum[1] : info.size?.[1]
  const lift = travelAt(s, info, layout)?.lift ?? 0
  return height != null && height + lift > room + 0.001
}
function blockerAt(
  s: FittedSlot | undefined,
  info: EdgeDevice | undefined,
  layout: ExpansionFit,
  key?: string,
  graphics = false,
) {
  if (!info) return '缺少扩展卡规格'
  if (!s) return '需要已登记的主板插槽'
  if (s.disabled) return s.disabled
  const rear = s.bank === 'rear',
    remote = s.bank === 'riser'
  if (!graphics && remote)
    return layout.direct ? '主板插槽已由转接线占用' : '此机箱只登记了显卡转接座，未登记扩展卡直插位置'
  if (!graphics && rear) return '背面插槽的插入方向与直插挡片不匹配'
  const edge = edgeBlocker(s, remote ? { mechanical: 16 } : info)
  if (edge) return edge
  const wanted = rear || remote ? layout.orientedProfile : layout.bracketProfile
  if (graphics && !gpuPlate(info, wanted))
    return wanted === CardProfile.LOW ? '机箱仅支持半高挡板' : '显卡缺少与机箱开口对应的挡板。'
  const n = slotCount(info)
  // A riser consumes one motherboard opening even if the remote GPU is thick.
  // Separate rear and front windows can both start at position 1.
  if (!remote && !rear) {
    const span = graphics && layout.deep ? gpuCoverCount(info) : n
    if (
      s.position < (layout.firstPosition ?? 1) ||
      s.position + span - (layout.firstPosition ?? 1) > (layout.capacity ?? Infinity)
    )
      return '超出机箱挡片位'
    if (
      layout.lowProfile &&
      !graphics &&
      !CardProfile.is(info.profile, CardProfile.LOW) &&
      !bracketFor(info, CardProfile.LOW)
    )
      return '机箱仅支持半高挡板'
    if (abovePanel(s, info, layout, graphics)) return '卡身超出半高后窗侧板净空'
    const length = info.length ?? info.size?.[0]
    if (length != null && layout.maxLength != null && length > layout.maxLength)
      return (
        '扩展卡长 ' + millimetres(length) + ' mm，当前扩展区限长 ' + millimetres(layout.maxLength) + ' mm'
      )
  }
  const span = remote ? 1 : rear ? gpuCoverCount(info) : n
  for (let i = s.position; i < s.position + span; i++) {
    const conflict = layout.occupied.find(
      (e) => e.side === s.side && e.position === i && e.key !== key && !(remote && e.key === 'riser'),
    )
    if (conflict) return conflict
  }
  if (!remote && travelAt(s, info, layout)?.blocked)
    return '有效插入行程内无空位' + obstruction(s, info, layout)
}
function conflictText(blocker: string | Occupation | undefined) {
  return blocker && typeof blocker !== 'string'
    ? '第 ' + blocker.position + ' 挡已由' + blocker.name + '占用'
    : blocker
}
export function cardConflict(
  s: FittedSlot | undefined,
  info: EdgeDevice | undefined,
  layout: ExpansionFit,
  key?: string,
) {
  return conflictText(blockerAt(s, info, layout, key))
}
export function gpuConflict(
  slot: FittedSlot | undefined,
  info: EdgeDevice | undefined,
  layout: ExpansionFit,
  key = 'gpu',
) {
  return conflictText(blockerAt(slot, info, layout, key, true))
}
function unavailableSlot(slots: FittedSlot[], info: EdgeDevice | undefined, state: ExpansionFit) {
  // Rear PEG and front expansion windows can share number 1. Explain the
  // front bank's actual limit when it is the only place an add-in card can go.
  const front = slots.filter((s) => !s.disabled && s.bank === 'direct')
  const reasons = new Set((front.length ? front : slots).map((s) => blockerAt(s, info, state)))
  if (reasons.size === 1) return [...reasons][0]
  return '没有可用的 PCIe 插槽或挡片位'
}
export function expansionLayout({
  index,
  config,
  v,
  rows,
  add,
  unplaced,
}: Pick<FitContext, 'index' | 'config' | 'v' | 'rows' | 'add' | 'unplaced'>) {
  const riser = riserPosition(v.chassis, config)
  const slots = sockets(v.board),
    mount = v.chassis?.mounts?.gpu
  const rear = CardLayout.is(v.chassis?.layout, CardLayout.BKB) && mount?.rearDirect
  const rearBoard = PegMount.is(v.board?.pegMount?.kind, PegMount.REAR_DIRECT)
  const direct = riser ? mount?.riser?.direct : undefined
  const primary = slots.find((s) => s.primary) || slots.find((s) => s.id === v.board?.peg)
  const hostSocket = riser ? primary : undefined
  for (const slot of slots) {
    slot.bank = slot === hostSocket ? 'riser' : slot.side === 'rear' ? 'rear' : 'direct'
    slot.primary = slot === primary
    if (CardLayout.is(v.chassis?.layout, CardLayout.RISER) && !riser) slot.disabled = '转接座未登记完整'
    if (riser && !direct && slot !== hostSocket)
      slot.disabled = '此机箱只登记了显卡转接座，未登记扩展卡直插位置'
    if (rear && !rear.frontSlots && !slot.side) slot.disabled = '此布局没有正面扩展卡挡片位'
    if (v.chassis && rearBoard !== !!rear) slot.disabled = '主板与机箱布局不匹配'
  }
  const lowProfile = rear ? rear.frontLowProfile : riser ? direct?.lowProfile : mount?.lowProfile
  const state: ExpansionFit = {
    accessories: [],
    panelZ:
      lowProfile &&
      v.chassis?.sideInnerZ?.positive != null &&
      v.chassis?.mounts?.board?.holes?.length &&
      isVec(v.chassis.mounts.board.at)
        ? v.chassis.sideInnerZ?.positive - boardOrigin(v.chassis, v.board)[2]
        : undefined,
    boardUrl: rows.board?.url,
    boardGen: v.board?.gen,
    gpuShare: v.board?.gpuShare,
    boardKey: rows.board?.id + '@' + rows.board?.product?._bundle?.version,
    boardSha256: rows.board?.product?._bundle?.geometrySha256,
    slots,
    cards: [],
    gpus: [],
    occupied: [],
    hostSocket,
    direct,
    firstPosition: rear ? 1 : riser ? (direct?.firstPosition ?? 1) : (mount?.firstPosition ?? 1),
    capacity: rear ? rear.frontSlots : riser ? (direct?.slots ?? 0) : mount?.slots,
    lowProfile,
    bracketProfile: mount ? (lowProfile ? CardProfile.LOW : CardProfile.FULL) : undefined,
    orientedProfile: mount ? (mount.lowProfile ? CardProfile.LOW : CardProfile.FULL) : undefined,
    maxLength: rear ? rear.frontMaxLength : riser ? direct?.maxLength : v.chassis?.maxGpu,
    deep:
      !rear &&
      !riser &&
      !!v.chassis &&
      !!mount &&
      v.chassis.gpuD > mount.slots * (mount?.receiver?.pitch || 20.32) + 1e-4,
    riser: riser ? mount?.riser : undefined,
  }
  const claim = (key: string, name: string, pos: number, n: number, side?: string) => {
    for (let i = 0; i < Math.min(n, 16); i++)
      state.occupied.push({ key, name, position: pos + i, ...(side ? { side } : {}) })
  }
  if (hostSocket) claim('riser', '转接线', hostSocket.position, 1)
  const extra = gpuList(config)
  const requests = [
    ...(v.gpu ? [{ key: 'gpu', id: rows.gpu?.id ?? config.gpu ?? 'gpu', slot: config.gpuSlot }] : []),
    ...extra,
  ]
  for (const item of requests.sort((a, b) => Number(!!b.slot) - Number(!!a.slot))) {
    const main = item.key === 'gpu'
    const source = main ? rows.gpu : index.lookup.get(item.id)
    const row = source?.role === 'gpu' ? source : undefined
    const info = main ? v.gpu : row?.info
    const assetKey = main ? 'gpu' : 'gpu@' + item.key
    const card: MountedGpu = { ...item, row, info, assetKey, place: false }
    if (main) state.gpu = card
    else state.gpus.push(card)
    const requested = item.slot ? slots.find((s) => s.id === item.slot) : undefined
    const choices = item.slot
      ? [requested]
      : slots
          .slice()
          .sort(
            (a, b) =>
              Number(b === primary) - Number(a === primary) ||
              Math.min(b.lanes || 1, info?.lanes || 16) - Math.min(a.lanes || 1, info?.lanes || 16),
          )
    const socket = choices.find((s) => !gpuConflict(s, info, state, item.key))
    // A legacy single-GPU preview may not have a recovered seat, e.g. while
    // choosing a board. Never redirect a pinned card to that fallback.
    const legacy = main && !item.slot && !slots.length
    if (!info || (!socket && !legacy)) {
      const reason = !info
        ? '当前图鉴未载入此卡'
        : item.slot === 'pending'
          ? '尚未选择 PCIe 插槽'
          : gpuConflict(choices[0], info, state, item.key) || '没有可用的 PCIe 插槽或挡片位'
      card.reason = reason
      unplaced?.add(assetKey)
      add(
        !info || !slots.length ? 'check' : 'bad',
        ['gpu', 'board', 'chassis'],
        (row?.name || item.id) + ' · 待安装',
        reason,
        row?.url || rows.board?.url,
        'gpu',
      )
      continue
    }
    card.socket = socket
    card.bank = socket?.bank ?? (riser ? 'riser' : rearBoard ? 'rear' : 'direct')
    card.position = socket?.position ?? v.board?.primaryPosition ?? 1
    card.first =
      card.bank === 'riser' && riser
        ? riser.firstSlot
        : card.bank === 'rear'
          ? 0
          : card.position - state.firstPosition
    card.span = gpuCoverCount(info)
    card.bracket = card.bank === 'direct' ? state.bracketProfile : state.orientedProfile
    card.place = true
    if (card.bank !== 'direct') state.oriented = card
    if (card.bank === 'riser') {
      if (hostSocket)
        Object.assign(
          state.occupied.find((o) => o.key === 'riser')!,
          { key: item.key, name: main ? '显卡' : row?.name || '显卡' },
        )
    } else {
      if (socket) card.insertion = travelAt(socket, info, state)
      claim(
        item.key,
        main ? '显卡' : row?.name || '显卡',
        card.position,
        card.bank === 'rear' ? card.span : slotCount(info),
        socket?.side,
      )
    }
  }
  state.gpus.sort(
    (a, b) => extra.findIndex((item) => item.key === a.key) - extra.findIndex((item) => item.key === b.key),
  )
  state.accessories = (v.board?.extensions || [])
    .slice(1)
    .filter((ex) => ex.socket)
    .map((ex) => {
      const slot = slots.find((s) => s.id === ex.socket)
      const requested = config.boardCards?.[ex.id] ?? !ex.defaultOff
      const span = ex.occupiedSlots ?? 1
      const key = 'board/' + ex.id
      const reason =
        requested &&
        cardConflict(slot, { slots: span, mechanical: ex.mechanical ?? 16, length: ex.length }, state, key)
      const place = requested && !reason
      if (reason) add('bad', ['board', 'chassis', 'gpu'], ex.name + ' · 待安装', reason, ex.url)
      if (place && slot) claim(key, ex.name, slot.position, span)
      return {
        ...ex,
        requested,
        omitted: !place,
        place,
        reason,
        location: ex.socket,
        first: slot ? slot.position - state.firstPosition : undefined,
        span,
      }
    })
  const choices = cardList(config)
  for (const item of choices.slice().sort((a, b) => Number(!!b.slot) - Number(!!a.slot))) {
    const found = index.lookup.get(item.id),
      source = found?.role === 'aic' ? found : null,
      info = cardInfo(source?.info, item.bare),
      bare = info !== source?.info,
      row = bare && source && info ? { ...source, info, sub: cardSummary(info) } : source
    const slot = item.slot
      ? slots.find((s) => s.id === item.slot)
      : slots
          .filter((s) => !cardConflict(s, info, state))
          .sort(
            (a, b) =>
              Number(!!slotWarning(a, info, state)) - Number(!!slotWarning(b, info, state)) ||
              Math.min(info?.lanes || 1, b.lanes || 1) - Math.min(info?.lanes || 1, a.lanes || 1) ||
              a.mechanical - b.mechanical,
          )[0]
    const c: MountedCard = { ...item, row }
    if (!bare) delete c.bare
    state.cards.push(c)
    const issue = (level: IssueLevel, title: string, detail: string, gpuConflict = false) =>
      add(
        level,
        ['aic', 'board', 'chassis', ...(gpuConflict ? ['gpu'] : [])],
        title,
        detail,
        row?.url || rows.board?.url,
        'aic',
      )
    if (item.bare && row && !bare) issue('check', '扩展卡拆壳数据不可用', '按带壳状态核对尺寸和安装位。')
    const blocker =
      item.slot === 'pending'
        ? '尚未选择 PCIe 插槽'
        : !row
          ? '当前图鉴未载入此卡'
          : !slots.length
            ? '缺少主板插槽定位或通道资料'
            : riser && !direct
              ? '此机箱只登记了显卡转接座，未登记扩展卡直插位置'
              : !slot && !item.slot
                ? rear && !rear.frontSlots
                  ? '此布局没有正面扩展卡挡片位'
                  : unavailableSlot(slots, info, state)
                : blockerAt(slot, info, state)
    if (blocker) {
      const reason = conflictText(blocker)
      c.reason = reason
      // Only a shared opening can implicate a GPU. A rear card and an
      // independent low-profile card may both use window number one.
      issue(
        !row || !slots.length ? 'check' : 'bad',
        (row?.name || item.id) + ' · 待安装',
        reason + '。请核对插槽规格、显卡厚度和机箱挡片。',
        typeof blocker !== 'string' &&
          (blocker.key === 'gpu' || state.gpus.some((g) => g.key === blocker.key)),
      )
      continue
    }
    if (!slot || !row || !info) throw new Error('Missing card or PCIe socket after placement check')
    if (Array.isArray(info.bifurcation)) {
      const required = info.bifurcation.reduce((a, b) => a + b, 0)
      issue(
        slot.lanes != null && slot.lanes < required ? 'warn' : 'check',
        slot.id + ' · PCIe ' + info.bifurcation.map((n) => '×' + n).join(' / '),
        '请核对处理器、插槽布线和 BIOS 拆分模式，未启用所需的通道拆分时部分硬盘可能无法识别。',
      )
    }
    if (
      riser &&
      v.chassis &&
      v.board &&
      direct &&
      state.riser?.ribbon &&
      isVec(slot.seat?.at) &&
      isVec(cardEdgeAt(info, slot.mechanical))
    ) {
      const origin = boardOrigin(v.chassis, v.board)
      const ribbons = [...state.cards.filter((other) => other.place), { row, socket: slot }].map((other) => {
        const socket = other.socket!,
          device = other.row!.info,
          first = socket.position - state.firstPosition
        const tip = cardEdgeAt(device, socket.mechanical)
        const bracket = bracketFor(device, state.bracketProfile ?? device.profile, socket, state)
        const trial = cardTrial(socket, device, state)
        const lock =
          direct.receiver &&
          plateRegistration(
            direct.receiver,
            first,
            origin,
            socket.seat,
            tip,
            alternatePlate(bracket) || device.rearPlate,
            trial,
          )
        return {
          info: device,
          seat: socket.seat,
          window: first + 1,
          tip,
          bracket,
          lift: lock?.lift ?? travelAt(socket, device, state)?.lift ?? 0,
        }
      })
      const decision = chooseRiserRibbon(v.chassis, v.board, origin, riser, ribbons)
      if (decision?.reason) {
        c.reason = decision.reason
        c.place = false
        issue('bad', slot.id + ' · PCIe 排线干涉', decision.reason, true)
        continue
      }
      state.ribbon = decision?.route
    }
    c.socket = slot
    c.insertion = travelAt(slot, info, state)
    c.first = slot.position - state.firstPosition
    c.span = slotCount(info)
    claim(c.key, row.name, slot.position, c.span)
    if (!isVec(slot.seat?.at) || !isVec(cardEdgeAt(info, slot.mechanical)))
      issue('check', slot.id + ' · 仅占位', '缺少安装基准，保留插槽和挡片，不显示悬空的卡。')
    else c.place = true
    const wanted = state.bracketProfile ?? info.profile
    c.bracket = bracketFor(info, wanted, slot, state) || null
    if (c.bracket)
      issue(
        c.bracket.evidenceKind === 'design' ? 'check' : 'note',
        c.bracket.label,
        '已换装' + (CardProfile.is(wanted, CardProfile.LOW) ? '半高' : '全高') + '挡片。' + c.bracket.detail,
      )
    else if (!state.lowProfile && mount && CardProfile.is(info.profile, CardProfile.LOW))
      issue('check', '半高挡片 · 核对固定高度', '当前卡带半高挡片，请核对是否有全高替换挡板。')
    for (const lead of Array.isArray(info.power) ? info.power : [])
      if (lead?.requiredFor?.length) {
        add(
          'check',
          ['aic', 'psu'],
          row.name + ' · ' + lead.requiredFor.join(' / ').toUpperCase() + ' 供电',
          lead.note || '需要额外电源线。',
          lead.source || row.url,
          'aic',
        )
      }
  }
  state.cards.sort(
    (a, b) => choices.findIndex((e) => e.key === a.key) - choices.findIndex((e) => e.key === b.key),
  )
  return state
}
// Evidence belongs to the tested card package and a specific board version.
// A chassis opening, link negotiation and board-level insertion are separate checks.
export function slotWarning(
  slot: FittedSlot,
  info: EdgeDevice | undefined,
  state: ExpansionFit,
  showDepth = true,
) {
  if (!info) return ''
  const travel = travelAt(slot, info, state)
  const obstacle = obstruction(slot, info, state)
  if (travel?.blocked) return '有效插入行程内无空位' + obstacle
  if (!travel && obstacle) return '默认位置' + obstacle + '，需核对净空'
  if (showDepth && travel?.lift) return '插入深度可调整，需另核对机箱挡片'
  if (
    slot.open === true &&
    edgeWidth(info) > slot.mechanical &&
    !edgeBlocker(slot, info) &&
    !(Number.isFinite(slot.maxLength) && Number.isFinite(edgeLength(info)))
  )
    return '开放尾端净空待核对'
  return ''
}
function removalNotice(state: ExpansionFit, add: ReportIssue) {
  const { slots, hostSocket } = state
  const removed = slotCovers(slots, {
    gpu: [state.gpu, ...(state.gpus || [])]
      .filter(
        (c): c is MountedGpu & { socket: FittedSlot; info: GpuInfo } => !!(c?.place && c.socket && c.info),
      )
      .map((c) => ({ location: c.socket.id, info: c.info ?? c.row?.info })),
    hostSocket,
    accessories: state.accessories,
    aic: state.cards
      .filter((c): c is MountedCard & { socket: FittedSlot } => !!(c.place && c.socket))
      .map((c) => ({ location: c.socket.id, info: c.info ?? c.row?.info })),
  })
  if (removed.length) {
    const affected = slots
      .filter((s) => slotRemovals(s, 16).some((id) => removed.includes(id)))
      .map((s) => s.id)
    add(
      'note',
      ['board', ...(state.cards.length ? ['aic'] : ['gpu'])],
      '拆下 PCIe 插槽饰板',
      '安装前先取下覆盖 ' + affected.join('、') + ' 的饰板。装机预览会在卡片落位后移除对应饰板。',
      state.boardUrl,
      'board',
    )
  }
}
export function reconcileExpansion(
  fit: FitState,
  used: Set<string>,
  add: ReportIssue,
  unplaced: Set<string>,
) {
  const state = fit.expansion
  for (const slot of state.slots) {
    if (count(slot.lanes, 16)) slot.lanes = Math.min(slot.lanes, slot.mechanical)
    if (Array.isArray(slot.clearanceRequiresEmpty))
      slot.clearanceOccupied = slot.clearanceRequiresEmpty.filter((id) => used.has(id))
    if (slot.disabledByM2 && used.has(slot.disabledByM2))
      slot.disabled = slot.disabledByM2 + ' 已占用此槽通道'
    if (slot.limitedByM2 && used.has(slot.limitedByM2) && count(slot.sharedLanes, slot.lanes)) {
      slot.lanes = slot.sharedLanes
      slot.laneNote = '与 ' + slot.limitedByM2 + ' 共享通道'
    }
  }
  // M.2 ownership is only known after storage allocation. An occupied drive
  // under an open tail blocks the longer card, not the native short edge.
  for (const c of [state.gpu, ...(state.gpus || []), ...state.cards]) {
    const s = c?.socket
    if (!c || !s?.clearanceOccupied?.length) continue
    const graphics = 'assetKey' in c
    const info = c.info ?? c.row?.info
    if (!info) continue
    if (!needsClearance(s, edgeWidth(info))) continue
    c.place = false
    c.reason = '开放尾端净空不足 · ' + s.clearanceOccupied.join('、')
    c.link = '未接通 · ' + c.reason
    if (c.key === 'gpu') fit.pegWidth = null
    if (graphics) unplaced?.add(c.assetKey)
    if (state.oriented === c) delete state.oriented
    state.occupied = state.occupied.filter((o) => o.key !== c.key)
    delete c.socket
    const role = graphics ? 'gpu' : 'aic'
    add(
      'bad',
      [role, 'board', 'drive', 'second'],
      (c.row?.name || c.id) + ' · 待安装',
      s.id + ' · ' + c.reason,
      s.url || c.row?.url,
      role,
    )
  }
  removalNotice(state, add)
  const graphics = [state.gpu, ...(state.gpus || [])].filter(
    (c): c is MountedGpu & { socket: FittedSlot; info: GpuInfo } => !!(c?.socket && c.info),
  )
  const active = new Set(
    [...graphics, ...state.cards].map((c) => c.socket).filter((s): s is FittedSlot => !!s && !s.disabled),
  )
  const primary = state.slots.find((slot) => slot.primary)
  for (const ex of state.accessories || []) {
    if (!ex.place) continue
    const slot = state.slots.find((s) => s.id === ex.socket)
    if (slot && !slot.disabled) active.add(slot)
  }
  if (primary && active.has(primary)) {
    const cap = (lanes?: number) => {
      if (count(lanes, 16)) primary.lanes = Math.min(primary.lanes || 16, lanes)
    }
    if (state.gpuShare?.some((id) => used.has(id))) cap(8)
    for (const ex of state.accessories || []) if (ex.place) cap(ex.primaryWidth)
    for (const s of active) {
      if (s === primary || !count(s.sharesPrimary, 16)) continue
      cap(s.sharesPrimary)
      const aic = state.cards.some((c) => c.socket === s || c.socket === primary)
      const hasGpu = graphics.some((g) => g.socket === s || g.socket === primary)
      add(
        'warn',
        ['board', ...(aic ? ['aic'] : []), ...(hasGpu ? ['gpu'] : [])],
        s.id + ' · 共享显卡通道',
        '按双槽拆分估算，主槽最多 ×' +
          s.sharesPrimary +
          '。' +
          (s.alternate || '实际分配取决于处理器及 BIOS。'),
        s.url,
        aic ? 'aic' : 'gpu',
      )
    }
  }
  for (const c of graphics) {
    const { socket: s, info, row } = c
    const main = c.key === 'gpu'
    if (s.disabled) {
      c.link = '未接通 · ' + s.disabled
      if (main) fit.pegWidth = null
      add(
        'bad',
        ['gpu', 'board', 'drive', 'second'],
        s.id + ' · 通道不可用',
        c.link,
        s.url || row?.url,
        'gpu',
      )
      continue
    }
    const riser = c.bank === 'riser' ? state.riser : undefined
    const minimum = (...values: (number | null | undefined)[]) =>
      Math.min(...values.filter((n): n is number => n != null && Number.isInteger(n) && n > 0))
    const gen = s.gen ?? (s.primary ? state.boardGen : undefined)
    const cardLanes = info.lanes ?? pcieLanes(info.protocol)
    const lanes = minimum(s.lanes, s.mechanical, cardLanes, riser?.lanes, main ? fit.pegWidth : undefined)
    if (main && fit.pegWidth) fit.pegWidth = lanes
    c.lanes = s.lanes && (!main || fit.pegWidth) ? lanes : undefined
    c.gen = gen ? minimum(gen, info.gen, riser?.gen) : undefined
    c.link = c.lanes
      ? (c.gen ? 'Gen ' + c.gen + ' ' : '') + '×' + c.lanes + (s.laneNote ? ' · ' + s.laneNote : '')
      : '主板通道数待核对'
    const warning = slotWarning(s, info, state, false)
    const restricted = cardLanes != null && c.lanes && c.lanes < cardLanes
    if (!main || warning || restricted || s.laneNote)
      add(
        warning || !c.lanes ? 'check' : restricted ? 'warn' : 'note',
        ['gpu', 'board'],
        (row?.name || c.id) + ' · ' + s.id,
        c.link + '。' + (restricted ? '通道数少于卡端需求。' : '') + (warning ? warning + '。' : ''),
        s.url || row?.url,
        'gpu',
      )
  }
  for (const c of state.cards) {
    if (!c.socket || !c.row) continue
    const { row, socket: s } = c,
      info = row.info
    const issue = (level: IssueLevel, title: string, detail: string, roles: string[] = []) =>
      add(level, ['aic', 'board', ...roles], title, detail, s.url || row.url, 'aic')
    if (s.disabled) {
      c.link = '未接通 · ' + s.disabled
      issue('bad', s.id + ' · 通道不可用', s.disabled + '。可更换扩展卡或硬盘位置。', ['drive', 'second'])
      continue
    }
    const warn = slotWarning(s, info, state, false)
    if (state.direct && !state.ribbon)
      issue('check', s.id + ' · 试装提醒', '需核对扩展卡与转接排线的净空。', ['chassis'])
    if (c.insertion?.lift)
      issue('note', s.id + ' · 插入深度可调', '已测得可避开板上部件的插入位置。机箱挡片的固定孔另行检查。')
    if (warn) issue('check', s.id + ' · 试装提醒', warn + '。')
    const special = info.hostNote || (info.protocol && !isPcieBus(info.protocol))
    const notice =
      info.hostNote ||
      (special ? '该卡需要主机专用支持，机械插合不能确认链路可用。' : '请核对通道共享、固件与驱动。')
    const restricted = info.lanes && s.lanes && s.lanes < info.lanes
    c.link = s.lanes
      ? '主板提供 ' +
        (s.gen ? 'Gen ' + s.gen + ' ' : '') +
        '×' +
        s.lanes +
        (s.laneNote ? ' · ' + s.laneNote : '')
      : '主板通道数待核对'
    issue(
      special || !s.lanes ? 'check' : restricted ? 'warn' : 'note',
      row.name + ' · ' + s.id + (c.bare ? ' · 已拆下扩展卡外壳' : ''),
      c.link + '。' + (restricted ? '通道数少于卡端需求。' : '') + notice,
    )
  }
}
export function exportCards(fit: FitState) {
  return (fit.expansion?.cards || []).map((c) => ({
    id: c.id,
    role: '扩展卡',
    name: c.row?.name || c.id,
    brand: c.row?.brand,
    version: c.row?.product?._bundle?.version,
    instance: c.key,
    ...(c.bare ? { bare: true } : {}),
    quantity: 1,
    slot: c.socket?.id,
    requested: c.slot,
    location: c.socket ? '第 ' + c.socket.position + ' 挡' : undefined,
    connection: c.link,
    source: c.row?.url,
    note: c.reason || c.row?.info.hostNote,
  }))
}
