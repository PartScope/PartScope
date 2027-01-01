import type { StoragePosition, RackSpec } from './fit-state.ts'
import type { PsuInfo, CardInfo, CardDrive } from './hardware.ts'
import type {
  BuildConfig,
  StorageFit,
  Inventory,
  DriveInfo,
  FitContext,
  FitState,
  Evaluation,
  MountChoice,
  HardwareProduct,
  ChassisInfo,
  RigFields,
  InventoryRow,
  MountedDrive,
  NewMount,
  EncodedMount,
  SelectedDrive,
  MountedRack,
  IssueLevel,
  PsuPosition,
  Triple,
} from './types.ts'
import {
  DriveForm,
  DriveSize,
  DriveThread,
  driveUsesSata,
  isEdsff,
  isM2Size,
  pcieLanes,
  specEntry,
} from './specs-storage.ts'
import { PowerPlug, PsuForm } from './specs-power.ts'
import { replacedFans } from './liquid.ts'
import { CpuSocket } from './specs-platform.ts'
import { factorySeats } from './case-equipment.ts'
import { mountedBay } from './mount-moves.ts'
import { matchesPowerPosition, powerKnown, powerPosition } from './case-fit.ts'
import { backplaneBudget, carrierOf, frontGap, frontSeat, stackAt, stackCheck, trayLink } from './optical.ts'
// Storage has independent resources: a seat, (optional) carrier, host link
// and power plug. A tray with both hole patterns is still just ONE seat.
const sku = /^[a-zA-Z0-9_-]{1,96}$/
const location =
  /^(?:[a-zA-Z0-9_.-]{1,48}|case\/[a-zA-Z0-9_.-]{1,48}|(?:card\/c[1-9][0-9]{0,3}|gpu\/(?:gpu|g[1-9][0-9]{0,3})|rack\/a[1-9][0-9]{0,3})\/[1-9][0-9]?)$/
const valid = (s: unknown, pattern: RegExp): s is string => typeof s === 'string' && pattern.test(s)
// Some board silkscreens include spaces (e.g. Hyper M.2_1). Keep accessory paths strict.
export const diskSlot = (s: unknown): s is string =>
  valid(s, location) ||
  (typeof s === 'string' && s.length <= 48 && /^[a-zA-Z0-9_.-]+(?: [a-zA-Z0-9_.-]+)+$/.test(s))
export const diskLimit = 48,
  rackLimit = 24
const nextKey = (list: MountChoice[], prefix: string) => {
  for (let n = 1; n <= 9999; n++) if (!list.some((d) => d.key === prefix + n)) return prefix + n
}
function unique(list?: (NewMount | EncodedMount | null | undefined)[], adapter = false) {
  const result: MountChoice[] = []
  if (!Array.isArray(list)) return result
  const pattern = adapter ? /^a[1-9]\d{0,3}$/ : /^d[1-9]\d{0,3}$/
  for (const v of list.slice(0, adapter ? rackLimit : diskLimit)) {
    const { id, key, slot } = Array.isArray(v) ? { key: v[0], id: v[1], slot: v[2] } : v || {}
    if (!valid(id, sku)) continue
    if (key && (!valid(key, pattern) || result.some((d) => d.key === key))) continue
    const slotKey = key || nextKey(result, adapter ? 'a' : 'd')
    if (!slotKey) continue
    const item: MountChoice = { key: slotKey, id }
    if (diskSlot(slot) && (!adapter || slot.startsWith('case/'))) item.slot = slot
    result.push(item)
  }
  return result
}
export const driveList = (
  c: Pick<BuildConfig, 'second' | 'secondSlot'> & { disks?: Parameters<typeof unique>[0] },
) =>
  unique(Array.isArray(c.disks) ? c.disks : c.second ? [{ key: 'd1', id: c.second, slot: c.secondSlot }] : [])
export const rackList = (c: { adapters?: Parameters<typeof unique>[0] }) => unique(c.adapters, true)
export function withStorage(
  c: BuildConfig,
  list: Parameters<typeof unique>[0],
  racks: Parameters<typeof unique>[0] = c.adapters,
) {
  const next = { ...c }
  for (const key of ['second', 'secondSlot', 'disks', 'adapters'] as const) delete next[key]
  const disks = unique(list),
    adapters = unique(racks, true)
  if (disks[0]) {
    next.disks = disks
    next.second = disks[0].id
    if (disks[0].slot) next.secondSlot = disks[0].slot
  }
  if (adapters.length) next.adapters = adapters
  return next
}
export function packStorage<T extends Pick<BuildConfig, 'disks' | 'adapters' | 'second' | 'secondSlot'>>(
  c: T,
) {
  const { disks: _disks, adapters: _adapters, ...others } = c
  const next: Omit<T, 'disks' | 'adapters'> & { disks?: EncodedMount[]; adapters?: EncodedMount[] } = others
  for (const name of ['disks', 'adapters'] as const) {
    if (!Array.isArray(c[name])) continue
    next[name] = c[name].map((i): EncodedMount => (i.slot ? [i.key, i.id, i.slot] : [i.key, i.id]))
  }
  if (next.disks) {
    delete next.second
    delete next.secondSlot
  }
  return next
}
export function reviseDisk(c: BuildConfig, key: string | null, item?: NewMount | null) {
  if (key === 'system') return { ...c, drive: item?.id, driveSlot: item?.slot }
  const list = driveList(c)
  const result = key
    ? list.flatMap((d) => (d.key !== key ? [d] : item ? [{ ...item, key }] : []))
    : [...list, item]
  return withStorage(c, result)
}
// Freeze auto-assigned locations before a batch edit so the selected
// set cannot displace a mounted system disk or another identical SKU.
export function pinStorage(c: BuildConfig, layout: StorageFit) {
  const mounted = new Map(layout.units.filter((u) => u.position).map((u) => [u.key, u.position]))
  const pinned = (d: MountChoice) => (d.slot || !mounted.has(d.key) ? d : { ...d, slot: mounted.get(d.key) })
  const base =
    c.drive && !c.driveSlot && mounted.has('system') ? { ...c, driveSlot: mounted.get('system') } : c
  return withStorage(base, driveList(c).map(pinned))
}
// Multiple hole patterns can share one support. Keep those positions
// individually selectable but only count simultaneous spaces. Explore both
// sides of each conflict and keep all independent bays; the visit bound
// stops malformed manifests from turning the picker into an exhaustive search.
function bayLayouts(open: StoragePosition[]) {
  if (!open.some((b) => b.alternatives?.length)) return [open]
  const layouts: StoragePosition[][] = []
  function explore(list: StoragePosition[]) {
    if (layouts.length >= 128) return
    const ids = new Set(list.map((p) => p.id))
    let chosen: StoragePosition | undefined,
      degree = 0
    for (const p of list) {
      const n = p.alternatives?.filter((k) => ids.has(k)).length || 0
      if (n > degree) {
        chosen = p
        degree = n
      }
    }
    if (!chosen) {
      layouts.push(list)
      return
    }
    explore(list.filter((b) => b !== chosen))
    explore(list.filter((b) => !chosen.alternatives?.includes(b.id)))
  }
  explore(open)
  return layouts.sort((a, b) => b.length - a.length)
}
export const concurrentBays = (positions: StoragePosition[]) => bayLayouts(positions)[0] ?? []
export function addDrives(
  c: BuildConfig,
  layout: StorageFit,
  row: InventoryRow | undefined,
  slots: string[],
) {
  if (!row || row.role !== 'drive' || !Array.isArray(slots) || !slots.length || !valid(row.id, sku)) return c
  if (driveList(c).length + slots.length > diskLimit || new Set(slots).size !== slots.length) return c
  for (const id of slots) {
    const b = layout.positions.find((p) => p.id === id)
    if (
      !b ||
      b.taken ||
      !diskSlot(id) ||
      mismatch(b, row.info) ||
      b.alternatives?.some((id) => slots.includes(id))
    )
      return c
  }
  const base = pinStorage(c, layout)
  return withStorage(base, [...driveList(base), ...slots.map((slot) => ({ slot, id: row.id }))])
}
// Preview an explicit "redistribute" command. Match only unmounted drives
// against free seats. A flexible drive may yield a seat to a constrained
// one, but the system drive and every occupied seat remain fixed.
export function reassignDrives(c: BuildConfig, layout: StorageFit) {
  const open = layout.positions.filter((b) => !b.taken && !b.disabled)
  const pending = layout.units.filter(
    (u): u is SelectedDrive => u.role === 'second' && !u.position && !!u.row && !u.row.info.optaneHybrid,
  )
  const rows = pending
    .map((u) => {
      const choices = open.filter((b) => !mismatch(b, u.row.info))
      const score = (b: StoragePosition) =>
        b.id === u.choice.slot
          ? -1
          : b.m2
            ? b.m2.accessory
              ? 5
              : b.m2.singleOnly
                ? 3
                : b.m2.back
                  ? 2
                  : 1
            : b.formats.length
      return { key: u.key, choices: choices.sort((a, b) => score(a) - score(b)) }
    })
    .sort((a, b) => a.choices.length - b.choices.length)
  type Match = (typeof rows)[number]
  let paired = new Map<string, Match>()
  for (const seats of bayLayouts(open)) {
    const usable = new Set(seats.map((s) => s.id))
    const attempt = new Map<string, Match>()
    function fill(row: Match | undefined, seen: Set<string>): boolean {
      if (!row) return false
      for (const b of row.choices) {
        if (!usable.has(b.id) || seen.has(b.id) || attempt.has(b.id)) continue
        attempt.set(b.id, row)
        return true
      }
      for (const b of row.choices) {
        if (!usable.has(b.id) || seen.has(b.id)) continue
        seen.add(b.id)
        if (fill(attempt.get(b.id), seen)) {
          attempt.set(b.id, row)
          return true
        }
      }
      return false
    }
    for (const row of rows) fill(row, new Set())
    if (attempt.size > paired.size) paired = attempt
    if (paired.size === rows.length) break
  }
  const assigned = new Map([...paired].map(([id, d]) => [d.key, id]))
  if (!assigned.size) return { config: c, count: 0 }
  const base = pinStorage(c, layout)
  return {
    config: withStorage(
      base,
      driveList(base).map((d) => (assigned.has(d.key) ? { ...d, slot: assigned.get(d.key) } : d)),
    ),
    count: assigned.size,
  }
}
export function reviseRack(c: BuildConfig, key: string | null, item?: NewMount | null) {
  const racks = rackList(c)
  const next = key
    ? racks.flatMap((d) => (d.key !== key ? [d] : item ? [{ ...item, key }] : []))
    : [...racks, item]
  // A removed carrier leaves its drives in the list with their mount
  // explicitly unresolved. Never silently reassign them into a future cage.
  const clear = (s: string) =>
    key && s?.startsWith('rack/' + key + '/') && (!item || item.id !== racks.find((a) => a.key === key)?.id)
      ? 'pending'
      : s
  return withStorage(
    c.driveSlot ? { ...c, driveSlot: clear(c.driveSlot) } : c,
    driveList(c).map((d) => (d.slot ? { ...d, slot: clear(d.slot) } : d)),
    next,
  )
}

export const carriers: RackSpec[] = [
  {
    id: 'single25',
    name: '3.5″ 转单 2.5″',
    model: 'StarTech 25SATSAS35',
    input: DriveSize.D35,
    output: DriveSize.D25,
    heights: [15],
    bus: [DriveForm.SATA, DriveForm.SAS],
    url: 'https://www.startech.com/en-gb/products/25satsas35',
    note: '直通式托盒，支持 SATA / SAS，需核对主机接口。',
  },
  {
    id: 'dual25',
    name: '3.5″ 转双 2.5″',
    model: 'StarTech BRACKET25X2',
    input: DriveSize.D35,
    output: DriveSize.D25,
    heights: [9.5, 12.7],
    labels: ['上层', '下层'],
    bus: [DriveForm.SATA],
    url: 'https://www.startech.com/en-us/products/bracket25x2',
    note: '两层独立走线，需侧面螺孔。上层限高 9.5 mm，下层 12.7 mm。',
    side: true,
  },
  {
    id: 'cage4',
    name: '5.25″ 光驱位转四盘笼',
    model: 'ICY DOCK MB994SK-1B',
    input: DriveSize.D525,
    output: DriveSize.D25,
    heights: [15, 15, 15, 15],
    bus: [DriveForm.SATA, DriveForm.SAS],
    molex: 2,
    depth: 170,
    external: true,
    url: 'https://global.icydock.com/product_160.html',
    note: '前抽式，深 170 mm。背板需要两路大 4 针电源，每块盘各接一路数据线。',
  },
]
export function deviceCarriers(index: Inventory) {
  return [...(index?.groups?.bay || []).map(carrierOf).filter((r) => r != null), ...carriers]
}
export function baySet(combined = 0, small = 0, optical = 0, large = 0): NonNullable<ChassisInfo['storage']> {
  const seats = (len: number, id: string, label: string, formats: string[]) =>
    Array.from({ length: len }, (_, i) => ({ id: id + (i + 1), label: label + ' ' + (i + 1), formats }))
  return {
    version: 1,
    bays: [
      ...seats(combined, 'tray', '兼容托架', [DriveSize.D35, DriveSize.D25]),
      ...seats(small, 'ssd', '独立托架', [DriveSize.D25]),
      ...seats(large, 'hdd', '硬盘架', [DriveSize.D35]),
      ...seats(optical, 'odd', '前置光驱位', [DriveSize.D525]).map((q) => ({ ...q, external: true })),
    ],
  }
}
export function storageSpecs(p: HardwareProduct, info: RigFields) {
  const fields = (Array.isArray(p.specs) ? p.specs : [])
    .flatMap((q) => (Array.isArray(q?.[1]) ? q[1] : []))
    .filter(Array.isArray)
  if (p.type === 0 && info.sataPorts == null) {
    const m = fields.find(([k, n]) => /^SATA(?: 接口)?$/i.test(k) && /^\d+\s*×\s*(?:SATA\s*)?6/i.test(n))
    if (m) info.sataPorts = parseInt(m[1], 10)
  }
  if (p.type === 6) {
    // Count cable ends, never modular sockets ("3 × 6 针").
    const counts = fields
      .filter(([k]) => /^SATA\s*\/\s*(PATA|Molex)$/i.test(k))
      .map(([, s]) => String(s).match(/^(\d+)\s*\/\s*(\d+)(?:\s*个插头)?$/))
      .find(Boolean)
    if (counts) {
      info.sataPlugs ??= Number(counts[1])
      info.molex ??= Number(counts[2])
    }
  }
  if (p.type === 4 && info.thickness != null && info.thickness > 0) info.height ??= info.thickness
  if (p.type === 4 && DriveForm.is(info.form, DriveForm.U2) && !info.height) {
    const size = fields.find(
      ([k, s]) => /^(外形|盘体规格)$/.test(k) && /(?:×|英寸\s*·|U\.2)\s*(\d+(?:\.\d+)?)\s*mm$/i.test(s),
    )
    if (size) info.height = Number(size[1].match(/(\d+(?:\.\d+)?)\s*mm$/i)?.[1])
    const envelope = fields
      .map(([, s]) => String(s).match(/^(\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)\s*×\s*(\d+(?:\.\d+)?)\s*mm$/i))
      .find(Boolean)
    if (envelope && info.height === Number(envelope[3]))
      info.size ??= [Number(envelope[1]), Number(envelope[2]), Number(envelope[3])]
  }
  return info
}
export function formatOf(d: DriveInfo) {
  if (!d) return ''
  if (DriveForm.is(d.form, DriveForm.M2)) return DriveSize.M2
  if (d.bay) return DriveSize.of(d.bay) ?? d.bay
  if (DriveForm.has([DriveForm.SATA, DriveForm.U2, DriveForm.SAS, DriveForm.U3], d.form)) return DriveSize.D25
  return DriveForm.of(d.form) ?? d.form
}
const textFormat = (f: string | number) => {
  const size = DriveSize.of(f)
  return DriveSize.has([DriveSize.D18, DriveSize.D25, DriveSize.D35, DriveSize.D525], size)
    ? size + '″'
    : (size ?? f)
}
export const bayLabel = (b: Pick<StoragePosition, 'formats'>) => b.formats.map(textFormat).join(' / ')
export function rackReason(
  bay: StoragePosition,
  r?: RackSpec,
  positions?: StoragePosition[],
  ignoreKey?: string,
) {
  if (!bay || !r) return '缺少对应安装位或转接件'
  if (!DriveSize.has(bay.formats, r.input)) return '需要 ' + textFormat(r.input) + ' 母位'
  if (bay.disabled) return bay.disabled
  if (positions) {
    const reason = stackCheck(positions, bay, r, ignoreKey)
    if (reason) return reason
  }
  if (r.external && !bay.external) return '需要外露式光驱位'
  if (r.depth && bay.maxDepth != null && bay.maxDepth < r.depth) return '安装深度不足'
  if (r.side && bay.side === false) return '缺少侧面固定孔'
  if (bay.allow && !bay.allow.includes(r.id)) return '没有适配此转接件的安装孔'
}
export function fastening(bay: StoragePosition, d: DriveInfo) {
  const bolt = specEntry(DriveSize, bay?.placements, formatOf(d))?.fastener,
    bottom = d?.bottom
  if (!bolt || !bottom) return
  if (bottom.thread && !DriveThread.same(bottom.thread, bolt.thread))
    return '盘底要求 ' + bottom.thread + '，支架配套螺钉为 ' + bolt.thread
  const deep = bolt.length - bolt.stack
  if (deep > bottom.maxInsert + 0.0001)
    return (
      bolt.code +
      ' 螺钉预计伸入 ' +
      +deep.toFixed(2) +
      ' mm，盘底限深 ' +
      bottom.maxInsert +
      ' mm，超出 ' +
      (deep - bottom.maxInsert).toFixed(2) +
      ' mm。需更换合规紧固件后再安装。'
    )
}
export function mismatch(bay: StoragePosition | undefined, d: DriveInfo, replacing?: string) {
  if (!bay || !d) return '待选择安装位'
  if (bay.disabled && !(replacing && bay.excludedBy?.length && bay.excludedBy.every((k) => k === replacing)))
    return bay.disabled
  if (bay.m2) {
    if (!DriveForm.is(d.form, DriveForm.M2)) return '只接受 M.2 盘'
    if (!isM2Size(d.format) || !DriveSize.has(bay.formats, d.format)) return '不支持 ' + d.format + ' 固定点'
    if (driveUsesSata(d) && !bay.m2.sata) return '仅支持 PCIe 协议'
    if (bay.m2.singleOnly && d.dual) return '仅支持单面盘'
    if (bay.m2.noSink && d.heatsink) return '需移除自带散热片'
    if (bay.card && d.length != null && bay.maxDepth != null && d.length > bay.maxDepth)
      return '盘深 ' + d.length + ' mm，限深 ' + +bay.maxDepth.toFixed(2) + ' mm'
    return
  }
  if (!DriveForm.of(d.form) || !DriveSize.has(bay.formats, formatOf(d)))
    return '需要 ' + textFormat(formatOf(d)) + ' 安装位'
  const fastener = fastening(bay, d)
  if (fastener) return fastener
  const depth = d.dock && isEdsff(d.form) ? d.length : d.size?.[1]
  const width = d.size?.[0]
  if (bay.maxWidth && (width == null || !Number.isFinite(width) || width <= 0))
    return '缺少盘宽，无法核对限宽'
  if (bay.maxWidth && width != null && width > bay.maxWidth)
    return '盘宽 ' + width + ' mm，限宽 ' + bay.maxWidth + ' mm'
  if (
    (bay.tray || (bay.donor && bay.maxHeight)) &&
    (d.height == null || !Number.isFinite(d.height) || d.height <= 0)
  )
    return '缺少盘厚，无法核对托架限高'
  const choice = specEntry(DriveForm, bay.tray?.heightsByForm, d.form)
  if (Array.isArray(choice) && (d.height == null || !choice.includes(d.height)))
    return d.form + ' 仅支持 ' + choice.join(' / ') + ' mm 厚度'
  if (bay.heights?.length && d.height && !bay.heights.includes(d.height))
    return '托架仅支持 ' + bay.heights.join(' / ') + ' mm 厚度'
  if (
    bay.tray?.dock &&
    ![d.dock?.at, d.dock?.up, d.dock?.out].every(
      (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite),
    )
  )
    return '缺少盘端定位基准'
  if ((bay.tray || bay.donor) && bay.maxDepth && (depth == null || !Number.isFinite(depth) || depth <= 0))
    return '缺少盘深，无法核对托架限深'
  if (bay.maxDepth && depth != null && depth > bay.maxDepth)
    return '盘深 ' + depth + ' mm，限深 ' + bay.maxDepth + ' mm'
  if (d.height != null && bay.maxHeight != null && d.height > bay.maxHeight)
    return '盘厚 ' + d.height + ' mm，限高 ' + bay.maxHeight + ' mm'
  if (bay.bus && !DriveForm.has(bay.bus, d.form)) return bay.bus.join(' / ') + ' 转接位不能直连 ' + d.form
}

// An implicit new drive cannot reclaim a cage already removed for an
// installed GPU. Existing pinned drives keep precedence in storageLayout.
export function availableDriveSlot(layout: StorageFit, d: DriveInfo, key?: string) {
  if (
    !d ||
    DriveForm.is(d.form, DriveForm.M2) ||
    !layout.positions.some((b) => (b.blockedBy || b.blocked) && DriveSize.has(b.formats, formatOf(d)))
  )
    return
  const choices = layout.positions.filter((b) => !b.m2 && (!b.taken || b.taken === key) && !mismatch(b, d))
  return (
    choices.sort(
      (a, b) =>
        (a.alternatives?.length || 0) - (b.alternatives?.length || 0) || a.formats.length - b.formats.length,
    )[0]?.id || 'pending'
  )
}

const take = (bay: StoragePosition, key: string, label: string, positions: StoragePosition[]) => {
  bay.taken = key
  bay.by = label
  if (bay.alternatives?.length)
    for (const other of positions) {
      if (!bay.alternatives.includes(other.id) || (other.disabled && !other.excludedBy)) continue
      ;(other.excludedBy ??= []).push(key)
      other.disabled ??= '与已用的「' + bay.label + '」共用托架'
    }
}
function assigned(bay: StoragePosition, format: string) {
  const b = specEntry(DriveSize, bay.placements, format)
  if (
    !b ||
    ![b.at, b.along, b.normal].every((a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite))
  )
    return
  return { ...b, hide: [...(b.hide || []), ...(bay.donor?.hide || [])] }
}
function childFixtures(state: FitState) {
  return [...(state?.storage?.units || []), ...(state?.storage?.adapters || [])]
    .map((u) => u.place)
    .filter((place) => place != null)
}
// A donor records which PSU mount releases this bracket. The drive width
// is local X; the unrelated PSU X dimension measures its enclosure depth.
const unknownSupply = '电源规格或尺寸待核对'
function donorMismatch(
  donor: StoragePosition['donor'],
  position: PsuPosition | undefined,
  h: ChassisInfo | undefined,
  p: PsuInfo | undefined,
  requested?: string,
) {
  if (!donor) return '当前电源架占用所需支架'
  if (!p && !requested) return
  if (!powerKnown(p)) return unknownSupply
  if (donor.factors?.length && !PsuForm.has(donor.factors, p.factor))
    return '此盘位要求 ' + donor.factors.join(' / ') + ' 电源，当前为 ' + p.factor
  if (donor.maxPsuDepth != null && p.size[0] > donor.maxPsuDepth)
    return '电源长 ' + p.size[0] + ' mm，此盘位允许最长 ' + donor.maxPsuDepth + ' mm'
  if (!matchesPowerPosition(position, p) || (h && h.psuLengthBasis !== 'reference' && p.size[0] > h.maxPsu))
    return '当前电源与所选挂位不匹配'
}
// A drive extends from its contact datum towards local -X. Only a seat
// facing back towards the bracket consumes additional case depth. Recover
// the bracket reference from the same retained tail used by checkShell.
function cardDriveDepth(info: CardInfo, port: CardDrive, limit?: number) {
  const axis = info.edge?.along
  if (
    limit == null ||
    info.length == null ||
    !info.keepouts ||
    !Number.isFinite(limit) ||
    !Array.isArray(axis) ||
    !port.at ||
    !port.along
  )
    return
  const project = (a: number[]) => axis.reduce((sum, n, j) => sum + n * a[j]!, 0)
  if (project(port.along) > -0.99999) return
  let tail = -Infinity
  for (const { min, max } of info.keepouts)
    tail = Math.max(tail, project(axis.map((n, j) => (n > 0 ? max[j]! : min[j]!))))
  return limit - info.length + tail - project(port.at)
}
export const tailSupportNote = '拆壳后可插盘，通电前请另行支撑并固定盘尾，核对散热与周边净空。'
// A card's physical dock has the same limits in the atlas and on a host.
// The host adds socket availability, slot identity and chassis clearance.
export function cardDriveSeat(port: CardDrive, card: string) {
  return {
    label: port.label || port.id,
    group: 'rack',
    formats: port.formats,
    card,
    disabled: port.disabled,
    ...(port.dock && {
      tray: port,
      bus: port.bus,
      maxHeight: port.maxHeight,
      maxWidth: port.maxWidth,
      maxDepth: port.maxDepth,
    }),
  }
}

// Ignore partial graphics-card metadata. A valid mechanical registration
// must point to the M.2 PCB end and supply two orthogonal GLB axes.
export function gpuDrivePort(port: CardDrive) {
  const vector = (v: unknown): v is Triple => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
  return (
    typeof port?.id === 'string' &&
    sku.test(port.id) &&
    Array.isArray(port.formats) &&
    port.formats.some(isM2Size) &&
    vector(port.at) &&
    vector(port.along) &&
    vector(port.normal) &&
    [port.along, port.normal].every((v) => Math.abs(Math.hypot(...v) - 1) < 0.0001) &&
    Math.abs(port.along.reduce((a, v, i) => a + v * port.normal![i]!, 0)) < 0.0001 &&
    !port.dock
  )
}

export function mountedCardTray(port: CardDrive, form: string) {
  return {
    ...port,
    normal: specEntry(DriveForm, port.normalByForm, form) ?? port.normal,
    along: specEntry(DriveForm, port.alongByForm, form) ?? port.along,
    hide: [...(port.hide || []), ...(specEntry(DriveForm, port.hideByForm, form) || [])],
    note: specEntry(DriveForm, port.noteByForm, form) ?? port.note,
  }
}

export function storageLayout({
  v,
  config,
  index,
  add,
  rows,
  fit,
}: Pick<FitContext, 'v' | 'config' | 'index' | 'add' | 'rows' | 'fit'>): StorageFit {
  const board = v.board,
    h = v.chassis
  const extras = driveList(config)
  const units: MountedDrive[] = [
    ...(config.drive ? [{ key: 'system', id: config.drive, slot: config.driveSlot }] : []),
    ...extras,
  ].map((choice): MountedDrive => {
    const row = index.lookup.get(choice.id)
    const role = choice.key === 'system' ? 'drive' : 'second'
    return { key: choice.key, role, choice, row: row?.role === 'drive' ? row : null }
  })
  const positions: StoragePosition[] = (board?.slots || []).map((s) => {
    const extra = fit?.expansion?.accessories?.find((ex) => ex.slots.includes(s.name))
    const card = board?.extension?.slots?.includes(s.name)
    return {
      id: s.name,
      label: s.name,
      group: extra || card || s.accessory ? 'rack' : 'board',
      formats: s.formats,
      m2: s,
      location: extra?.name ?? (card ? board?.extension?.name : s.accessory),
      disabled: extra?.omitted
        ? extra.reason || extra.name + ' · 未装入'
        : card && config.omitCard
          ? '竖卡已取下'
          : undefined,
    }
  })
  for (const card of fit?.expansion?.cards || []) {
    if (!card.row) continue
    for (const [i, port] of (card.row.info?.drives || []).entries()) {
      if (!Array.isArray(port?.formats)) continue
      const id = 'card/' + card.key + '/' + (i + 1)
      positions.push({
        id,
        maxDepth: card.bare ? cardDriveDepth(card.row.info, port, fit.expansion.maxLength) : undefined,
        tailNote: card.bare && port.needsTailSupport ? tailSupportNote : undefined,
        location: (card.row?.name ?? card.id) + ' · ' + (card.socket?.id || '未安装'),
        ...cardDriveSeat(port, card.key),
        ...(!port.dock && { m2: { ...port, name: id, card: card.key } }),
        disabled: port.disabled || (!card.place ? '请先安装扩展卡' : undefined),
      })
    }
  }
  // A mounted graphics adapter may also expose storage. Keep the same
  // instance key as the parent (including when two identical GPUs are used).
  for (const card of [fit?.expansion?.gpu, ...(fit?.expansion?.gpus || [])]) {
    if (!Array.isArray(card?.info?.drives)) continue
    for (const [i, port] of card.info.drives.slice(0, 99).entries()) {
      if (!gpuDrivePort(port)) continue
      const id = 'gpu/' + card.key + '/' + (i + 1)
      positions.push({
        ...cardDriveSeat(port, card.key),
        id,
        location: (card.row?.name ?? card.id) + ' · ' + (card.socket?.id || '未安装'),
        m2: { ...port, name: id, card: card.key, gpu: true },
        disabled: port.disabled || (!card.place || !card.socket ? '请先安装显卡' : undefined),
      })
    }
  }
  const attached = config.fans?.map((s) => s.slot) || (config.fan ? [config.fanSlot] : [])
  const bays = h?.storage?.version === 1 && Array.isArray(h.storage.bays) ? h.storage.bays : []
  const selected = powerPosition(h, config, v.psu)
  for (const bay of bays.slice(0, 64)) {
    if (
      !diskSlot('case/' + bay?.id) ||
      !Array.isArray(bay?.formats) ||
      !bay.formats.length ||
      typeof bay.label !== 'string'
    )
      continue
    const currentBay = mountedBay(bay, selected)
    const requirement = bay.requiresGpu
    const gpu = fit.expansion?.occupied?.find((s) => s.key === 'gpu')
    const gpuBlocks =
      requirement && v.gpu && (gpu?.position !== requirement.slot || v.gpu.size?.[2] > requirement.maxDepth)
    const source = bay.donors?.find((q) => selected && q.psuMount?.includes(selected.id))
    const unavailable = bay.donors?.length ? donorMismatch(source, selected, h, v.psu, config.psu) : undefined
    const donor = unavailable ? undefined : source
    const fans = [...(bay.fanSlots || []), ...(donor?.fanSlots || [])]
    // Front-mounted modules must retain every tray when a conflicting fan
    // is chosen later. Resolve these only after checking the physical fan.
    const conflicts =
      unavailable || (bay.external && h?.mounts) ? [] : fans.filter((id) => attached.includes(id))
    const blocked = conflicts[0]
    positions.push({
      ...currentBay,
      ...(donor?.maxHeight ? { maxHeight: donor.maxHeight } : {}),
      id: 'case/' + bay.id,
      alternatives: bays
        .filter((p) => p !== bay && (bay.excludes?.includes(p.id) || p.excludes?.includes(bay.id)))
        .map((p) => 'case/' + p.id),
      group: 'chassis',
      donor,
      blocked,
      conflicts,
      disabled:
        ('detached' in bay && bay.detached ? '盘托已取下，可在机箱选项中装回' : undefined) ||
        (gpuBlocks
          ? '此盘位要求显卡在第 ' + requirement.slot + ' 槽且厚度不超过 ' + requirement.maxDepth + ' mm'
          : undefined) ||
        currentBay.disabled ||
        unavailable ||
        (blocked ? '已选风扇占用同一安装面' : undefined),
    })
  }
  const adapters: MountedRack[] = [],
    catalog = deviceCarriers(index)
  for (const c of rackList(config)) {
    const spec = catalog.find((a) => a.id === c.id)
    const parent = positions.find((q) => q.id === c.slot && q.group === 'chassis')
    const reason = !spec
      ? '未找到转接件'
      : !parent
        ? '需要空闲的 ' + spec.input + '″ 安装位'
        : parent.taken
          ? '母位已占用'
          : rackReason(parent, spec, positions)
    const name = spec?.name || c.id
    const a: MountedRack = { ...c, spec, label: name, parent: parent?.label, reason }
    adapters.push(a)
    if (reason)
      add(
        parent ? 'bad' : 'check',
        parent?.blocked ? ['second', 'chassis', 'fan'] : ['second', 'chassis'],
        name + ' · 待安装',
        reason + '。保留转接件和子盘，重新选择母位。',
        spec?.url,
      )
    else if (spec && parent) {
      const stack = stackAt(positions, parent, spec.span || 1)
      for (const bay of stack) take(bay, c.key, name, positions)
      a.slots = stack.map((q) => q.id)
      a.parent = stack.map((q) => q.label).join(' + ')
      a.place = spec.row ? frontSeat(stack, spec) : assigned(parent, spec.input)
      if (spec.row) {
        a.install = [
          ...new Set(stack.flatMap((s) => [s.note, s.donor?.note, s.bridgeNote]).filter(Boolean)),
        ].join(' ')
        if (a.place?.at && spec.height && spec.height > 0) {
          const nearby = frontGap(positions, stack, spec, c.key)
          parent.front = { at: a.place.at, height: spec.height }
          if (nearby && nearby.gap < 1) {
            a.frontGap = +Math.max(0, nearby.gap).toFixed(3)
            a.install +=
              ' 与' + nearby.label + '的设备垂直净距约 ' + a.frontGap + ' mm，请实测外壳折边与装配公差。'
          }
        }
        add(
          'check',
          ['bay', 'chassis'],
          name + ' · ' + a.parent,
          [a.place ? a.install : '缺少可复核的安装面，仅保留清单。', spec.note].filter(Boolean).join(' '),
          spec.url,
          'bay',
        )
      } else if (a.place) {
        a.install = [parent.note, parent.donor?.note].filter(Boolean).join(' ')
        add(
          'check',
          ['second', 'chassis'],
          '盘架占位 · ' + parent.label,
          a.install + ' 仅展示安装横梁，转接件底孔与锁紧深度待测。',
          spec.url,
        )
      }
      if (!spec.row)
        add(
          'check',
          ['second', 'chassis'],
          name + ' · ' + parent.label,
          (spec.side ? '请核对侧面固定孔与托架间距。' : '请核对安装深度和线材空间。') + spec.note,
          spec.url,
        )
    }
    if (!spec) continue
    for (const [i, height] of spec.heights.entries()) {
      positions.push(
        trayLink(a, i, {
          id: 'rack/' + c.key + '/' + (i + 1),
          group: 'rack',
          rack: c.key,
          location: parent?.label || '未装入机箱',
          parent: c.slot,
          label: spec.labels?.[i] || '盘位 ' + (i + 1),
          formats: [spec.output],
          bus: spec.bus,
          maxHeight: height,
          disabled: reason ? '母位不可用 · ' + reason : undefined,
        }),
      )
    }
  }
  const tallies = { sata: 0, power: 0 }
  const sataAvailable = config.omitCard && board?.extension && board.rules?.sataNote ? 0 : board?.sataPorts
  for (const u of units) {
    if (!u.row) {
      u.reason = '此版本未载入 ' + u.choice.id
      if (u.role === 'second' && u !== units.find((t) => t.role === 'second'))
        add('check', ['second'], '未载入扩展盘', u.reason)
      continue
    }
    const d = u.row.info
    if (DriveForm.is(d.form, DriveForm.M2)) continue
    if (u.choice.slot === 'pending') u.reason = '尚未选择安装位'
  }
  // Assign explicit locations first. Equal-size auto-assigned devices use
  // the least versatile seat first, leaving a combo tray for a larger disk.
  const separate = units.filter(
    (u): u is SelectedDrive => !!u.row && !DriveForm.is(u.row.info.form, DriveForm.M2),
  )
  const rank = (u: SelectedDrive) =>
    u.choice.slot ? -1 : positions.filter((b) => !b.m2 && !mismatch(b, u.row.info)).length
  for (const u of separate.slice().sort((a, b) => rank(a) - rank(b))) {
    const d = u.row.info
    const sata = DriveForm.is(d.form, DriveForm.SATA)
    const base = u.choice.slot
    const seat = base
      ? positions.find((p) => p.id === base)
      : positions
          .filter((p) => !p.m2 && !p.taken && !mismatch(p, d))
          .sort(
            (a, b) =>
              (a.alternatives?.length || 0) - (b.alternatives?.length || 0) ||
              a.formats.length - b.formats.length,
          )[0]
    // A drive on a SAS/tri-mode backplane needs a host path to that
    // backplane. It does not consume a second direct SATA header and plug.
    if (sata && !seat?.bank) {
      tallies.sata++
      if (
        !adapters.some((q) => q.key === seat?.rack && (q.spec?.molex || q.spec?.power?.length) && !q.reason)
      )
        tallies.power++
    }
    const location = seat ? [seat.location, seat.label].filter(Boolean).join(' · ') : null
    const issue = (level: IssueLevel, label: string, text: string, url?: string) =>
      add(level, [u.role, 'chassis', 'board'], label, text, url, u.role)
    // Explain one shared cause when all otherwise relevant bays reject an
    // automatic placement. Brackets from other PSU mounts cannot help.
    const candidates =
      !base && !seat
        ? positions.filter(
            (b) =>
              !b.taken &&
              !b.m2 &&
              DriveSize.has(b.formats, formatOf(d)) &&
              (!b.donors?.length || b.donors.some((o) => selected && o.psuMount?.includes(selected.id))),
          )
        : []
    const alternate = candidates.find((b) => !b.disabled && fastening(b, d))
    const causes = new Set(candidates.map((b) => mismatch(b, d)))
    const shared = causes.size === 1 ? causes.values().next().value : undefined
    const reason =
      u.reason ||
      (!seat
        ? base
          ? '原盘位在当前配置不可用'
          : alternate
            ? fastening(alternate, d)
            : shared || '没有空闲的 ' + textFormat(formatOf(d)) + ' 位'
        : seat.taken
          ? '已占用 · ' + seat.by
          : mismatch(seat, d))
    u.label = location
    u.reason = reason
    u.link = sata
      ? 'SATA 数据线'
      : DriveForm.is(d.form, DriveForm.U2)
        ? 'U.2 · PCIe 专用线'
        : d.form + ' 专用背板'
    if (sata && !seat?.bank && CpuSocket.is(board?.socket, CpuSocket.SP3) && sataAvailable == null)
      issue('check', '需 SlimSAS 转接', '先核对固件模式、分拆线和硬盘供电。', board?.diskUrl)
    if (reason) {
      if (seat?.blocked)
        add(
          'bad',
          [u.role, 'chassis', 'fan'],
          '硬盘和机箱风扇共用支架',
          seat.label +
            '与' +
            (h?.mounts?.fans?.find((f) => f.id === seat.blocked)?.label || seat.blocked) +
            ' 不能同装。请移动硬盘或拆下对应风扇。',
          rows.chassis?.url,
          'second',
        )
      else if (alternate || (seat && !seat.disabled && fastening(seat, d)))
        issue('bad', '盘底紧固件不适配', reason, d.bottom?.url)
      else
        issue(
          base && base !== 'pending' && reason !== unknownSupply ? 'bad' : 'check',
          u.row.name + ' · 未安装',
          reason + '。仅保留在清单，重新选位或补全盘架。',
          rows.chassis?.url,
        )
    } else if (seat) {
      take(seat, u.key, u.row.name, positions)
      u.position = seat.id
      if (seat.tray && seat.card && 'formats' in seat.tray) {
        const t = mountedCardTray(seat.tray, d.form)
        u.place = { card: seat.card, part: t.id, tray: t }
        u.link = d.form + ' · PCIe ' + t.gen + ' ×' + t.width
        u.install = t.note
        if (u.install && specEntry(DriveForm, t.noteByForm, d.form))
          issue('check', location + ' · ' + d.form, u.install, t.url)
        continue
      }
      if (seat.tray) {
        const cage = adapters.find((a) => a.key === seat.rack)
        if (cage?.place && seat.tray.at && seat.tray.along && seat.tray.normal) {
          u.place = { rack: seat.rack, tray: seat.tray, part: seat.tray.id }
          u.install = [cage.install, seat.note].filter(Boolean).join(' ')
        } else issue('check', location + ' · 待定位', '缺少盘笼或托盘定位基准。', cage?.spec?.url)
        continue
      }
      const base = assigned(seat, formatOf(d))
      if (base && d.height != null && d.height > 0 && (d.size || DriveSize.is(formatOf(d), DriveSize.D25))) {
        u.place = base
        const overhang = specEntry(DriveForm, base.overhang, d.form) || 0
        u.dimensions = d.size || [69.85, (base.refDepth || 100.5) + overhang, d.height]
        if (base.refDepth) {
          // Drive width is local X. Its plug faces Y (normal × width).
          // SFF-8639 can extend past the drive shell at this datum.
          const n = base.normal,
            x = base.along
          const offset = (base.refDepth - u.dimensions[1]!) / 2 + overhang
          const [px, py, pz] = base.at
          base.at = [
            px + offset * (n[1] * x[2] - n[2] * x[1]),
            py + offset * (n[2] * x[0] - n[0] * x[2]),
            pz + offset * (n[0] * x[1] - n[1] * x[0]),
          ]
        }
        u.install = [seat.note, seat.donor?.note].filter(Boolean).join(' ')
        issue(
          u.row.product ? 'note' : 'check',
          location + ' · ' + textFormat(formatOf(d)),
          (u.row.product ? '' : '按规格显示尺寸框，未复核实体底孔。') +
            (u.install || '已配准安装面，核对数据和电源接头。'),
          rows.chassis?.url,
        )
      }
      if (!u.place)
        issue(
          'check',
          location + ' · 核对固定点',
          u.row.name + ' 按规格占位，安装孔、插头和周边间隙待核。',
          rows.chassis?.url,
        )
    }
    if (!sata)
      issue(
        'check',
        u.row.name + ' · ' + u.link,
        DriveForm.is(d.form, DriveForm.U2)
          ? '需支持 PCIe 的线束与供电，不能直接接入 SATA。'
          : '核对盘笼、背板、供电和主机链路。',
        u.row.url,
      )
  }
  const counters: [string, number, number | undefined, string, string | undefined][] = [
    ['SATA 数据', tallies.sata, sataAvailable, 'board', board?.diskUrl],
  ]
  const budget = counters
    .filter(([, used]) => used > 0)
    .map(([label, used, max, owner, url]) => {
      const known = max != null && Number.isInteger(max) && max >= 0
      const level = !known ? 'check' : used > max ? 'bad' : 'note'
      const note = owner === 'board' && sataAvailable === 0 && config.omitCard ? '接口所在的竖卡已取下。' : ''
      add(
        level,
        [...new Set([...separate.map((d) => d.role), 'second', owner])],
        (note ? '竖卡已取下 · ' : '') +
          label +
          (level === 'bad' ? '数量不足' : known ? '接口数量' : '待核对'),
        note +
          '按清单需要 ' +
          used +
          ' 个，' +
          (known ? '可用 ' + max + ' 个。' : '当前未登记可用数量。') +
          '线长、布线与其他外设用量另计。',
        url,
        'second',
      )
      return { label, used, max: known ? max : null, level }
    })
  if (
    !v.psu &&
    !config.psu &&
    positions.some((p) => p.taken && (p.donor?.factors?.length || p.donor?.maxPsuDepth))
  )
    add(
      'check',
      ['drive', 'second', 'chassis', 'psu'],
      '盘位需核对电源',
      '暂按当前挂位预览盘位，选择电源后将复核规格和长度。',
      rows.chassis?.url,
    )
  const feeds = backplaneBudget(adapters, units, v, rows, add)
  return {
    units,
    positions,
    adapters,
    catalog,
    budget: budget.concat(feeds.budget),
    banks: feeds.use,
    drivePower: tallies.power,
  }
}

// Evaluate this after rejecting unmounted fans. A SATA plug powering
// a case controller never uses a data lane on the motherboard.
export function finishSataBudget({
  v,
  fit,
  rows,
  unplaced,
  add,
}: Pick<FitContext, 'v' | 'fit' | 'rows' | 'unplaced' | 'add'>) {
  const status = fit.storage
  if (!status) return
  const h = unplaced.has('chassis') ? null : v.chassis
  const panel = h?.pixelDisplay
  const accessories: string[] = []
  if (panel?.leads?.power || PowerPlug.is(panel?.power, PowerPlug.SATA)) accessories.push('机箱点阵')
  if (
    h?.fanHub?.power &&
    (fit.case?.fans?.length ||
      factorySeats({ v, fit, unplaced }, new Set(replacedFans(h, fit, unplaced))).length)
  )
    accessories.push(h.fanHub.label)
  const disks = status.drivePower
  const used = disks + accessories.length
  if (!used) return
  const max = v.psu?.sataPlugs
  const known = max != null && Number.isInteger(max) && max >= 0
  const level = !known ? 'check' : used > max ? 'bad' : 'note'
  const diskKeys = disks
    ? [
        'second',
        ...status.units.filter((x) => DriveForm.is(x.row?.info?.form, DriveForm.SATA)).map((x) => x.role),
      ]
    : []
  const keys = [...new Set([...diskKeys, ...(accessories.length ? ['chassis'] : []), 'psu'])]
  const note = [disks && '直连硬盘 ' + disks + ' 个', ...accessories.map((label) => label + ' 1 个')]
    .filter(Boolean)
    .join('、')
  add(
    level,
    keys,
    'SATA 供电' + (level === 'bad' ? '数量不足' : known ? '接口数量' : '待核对'),
    note +
      '，共需 ' +
      used +
      ' 个，' +
      (known ? '可用 ' + max + ' 个。' : '电源可用数量待核。') +
      '线长与布线空间另计。',
    rows.psu?.url,
    keys[0],
  )
  status.budget.splice(status.budget[0]?.label === 'SATA 数据' ? 1 : 0, 0, {
    label: 'SATA 供电',
    used,
    max: known ? max : null,
    level,
  })
}

export function syncStorage(fit: FitState, unplaced: Set<string>) {
  const { units, positions } = fit.storage
  for (const unit of units) {
    if (unit.m2 && unit.row) {
      const { slot } = unit.m2
      const target = positions.find((p) => p.id === slot.name)
      if (target) take(target, unit.key, unit.row.name, positions)
      unit.position = unit.m2.slot.name
      unit.label = target?.card ? [target.location, target.label].join(' · ') : unit.position
      unit.link = unit.m2.link
    }
    if (unit.role === 'drive' && !unit.m2 && !unit.place) unplaced.add('drive')
  }
  const extras = units.filter((u) => u.role === 'second')
  if (extras.length && !extras.some((u) => u.m2 || u.place)) unplaced.add('second')
}
// The graphics link's own generation and width do not cap the separate
// NVMe endpoint. Check the actual host after sharing and riser selection.
export function finishGpuStorage({
  v,
  fit,
  unplaced,
  add,
}: Pick<FitContext, 'v' | 'fit' | 'unplaced' | 'add'>) {
  const state = fit.expansion
  const hosts = [state?.gpu, ...(state?.gpus || [])].filter((g) => g != null)
  const minimum = (...numbers: (number | undefined | null)[]) => {
    const known = numbers.filter((n): n is number => n != null && Number.isInteger(n) && n > 0)
    return known.length ? Math.min(...known) : undefined
  }
  for (const unit of fit.storage.units) {
    const slot = unit.m2?.slot
    if (!slot?.gpu || !unit.m2 || !unit.row) continue
    const host = hosts.find((g) => g.key === slot.card)
    const s = host?.socket
    const riser = host?.bank === 'riser' ? state.riser : undefined
    const absent = !host?.place || !s || unplaced.has(host.assetKey) || unplaced.has('board')
    const lanes = minimum(s?.lanes, s?.mechanical, riser?.lanes, v.cpu?.pegLanes)
    const label = (s?.id || '显卡') + ' · ' + (slot.label || slot.id)
    const keys = ['gpu', 'board', unit.role]
    const url = slot.source || host?.row?.url
    const reason = absent
      ? '所属显卡未装入，无法安装此盘。'
      : s.disabled ||
        (lanes != null && slot.requiredHostLanes != null && lanes < slot.requiredHostLanes
          ? '当前插槽或转接链路仅提供 ×' +
            lanes +
            '，此盘位需主机提供 ×' +
            slot.requiredHostLanes +
            ' 并支持拆分。'
          : undefined)
    if (reason) {
      unit.reason = reason
      unit.link = unit.m2.link = '未接通'
      add('bad', keys, label + ' · 未接通', reason, url, unit.role)
      if (absent) {
        const seat = fit.storage.positions.find((p) => p.id === slot.name)
        if (seat) seat.disabled = reason
        delete unit.m2
        if (unit.role === 'drive') unplaced.add('drive')
      }
      continue
    }
    if (!s || !host) continue
    const d = unit.row.info
    const gen = minimum(
      s.gen ?? (s.primary ? state.boardGen : undefined),
      v.cpu?.pegGen,
      riser?.gen,
      slot.gen,
      d.gen,
    )
    const width = minimum(slot.width, pcieLanes(d.bus))
    const cap = (gen ? 'Gen ' + gen + ' ' : '') + (width ? '×' + width : '')
    unit.link = unit.m2.link = (cap ? '上限 ' + cap + ' · ' : '') + '主板分道待核'
    const modes = Array.isArray(slot.bifurcation)
      ? slot.bifurcation.filter((m) => /^x\d+(\/x\d+)+$/.test(m))
      : []
    const advertised = (Array.isArray(s.linkModes) ? s.linkModes : [])
      .filter((mode): mode is number[] => Array.isArray(mode))
      .map((split) => split.map((n) => 'x' + n).join('/'))
    const choices = advertised.length ? modes.filter((m) => advertised.includes(m)) : modes
    const pending = modes.length && advertised.length && !choices.length
    const hint = pending
      ? '已登记的主板分道与显卡需求不匹配，需查手册确认。'
      : choices.length
        ? '（' + choices.join('、') + '）。'
        : '。'
    unit.install = '核对主板、处理器和 BIOS 分道' + (pending ? '。' : '') + hint + (slot.note || '')
    if (choices.length && host.lanes) {
      const maxWidth = Math.max(...choices.map((m) => Number(m.slice(1).split('/')[0])))
      if (maxWidth < host.lanes) {
        host.lanes = maxWidth
        if (host.key === 'gpu') fit.pegWidth = maxWidth
        host.link = (host.gen ? 'Gen ' + host.gen + ' ' : '') + '×' + maxWidth + ' · 需开启分道'
        unit.install += '采用该分道时显卡本身最多使用 ×' + maxWidth + '。'
      }
    }
    add('check', keys, label + ' · ' + unit.link, unit.install, url, unit.role)
  }
  const extras = fit.storage.units.filter((u) => u.role === 'second')
  if (extras.length && !extras.some((u) => u.m2 || u.place)) unplaced.add('second')
}

export function exportDrives(result: Evaluation) {
  const { units, adapters } = result.fit.storage
  return [
    ...units.map((u) => ({
      id: u.choice.id,
      installed: !u.reason && !!(u.m2 || u.place),
      name: u.row?.name || u.choice.id,
      role: u.role === 'drive' ? '系统盘' : '扩展盘',
      instance: u.key,
      brand: u.row?.brand,
      version: u.row?.product?._bundle?.version,
      spec: u.row?.sub,
      quantity: 1,
      source: u.row?.url,
      slot: u.position,
      location: u.label,
      connection: u.link,
      requested: u.choice.slot,
      steps: u.install,
      note:
        u.reason || (!u.row?.product ? '仅有规格' : !u.m2 && !u.place ? '按规格占位，未定位实体' : undefined),
    })),
    ...adapters.map((a) => ({
      role: a.spec?.row ? '光驱扩展' : '盘位转接件',
      installed: !a.reason && !!a.place,
      version: a.spec?.row?.product?._bundle?.version,
      slots: a.slots,
      id: a.id,
      name: a.spec?.model || a.label,
      instance: a.key,
      slot: a.slot,
      location: a.parent,
      source: a.spec?.url,
      quantity: 1,
      steps: a.install,
      note: a.reason || a.spec?.note,
    })),
  ]
}
export function storageHidden(fit: FitState) {
  const used = new Set(childFixtures(fit).flatMap((d) => d.show || []))
  const hidden = new Set(childFixtures(fit).flatMap((d) => d.hide || []))
  for (const item of fit?.case?.gpuRemovals ?? fit?.case?.gpuClearance?.removed ?? [])
    for (const id of item.owners) hidden.add(id)
  for (const p of fit?.storage?.positions || [])
    for (const item of Object.values(p.placements || {}))
      for (const id of item.show || []) if (!used.has(id)) hidden.add(id)
  return hidden
}
