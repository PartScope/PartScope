import type { AtlasTray } from '@partscope/renderer/classic-types'
import type { IndexedProduct } from '../../platform/products.ts'
import type {
  HardwareProduct,
  CardDrive,
  InventoryRow,
  StoragePosition,
  RackSpec,
  MountedDrive,
} from '@partscope/fit/types'
import { category, inventory } from '@partscope/fit/inventory'
import { carrierOf, trayLink, backplaneBudget } from '@partscope/fit/optical'
import { cardDriveSeat, gpuDrivePort, mismatch, mountedCardTray } from '@partscope/fit/storage'

// Use physical socket/tray IDs, independent of assembly instance keys.
export const bayStorageKey = (id: string) => 'partscope.atlas.bay.v1.' + id
const hasId = (tray: Tray): tray is AtlasTray => !!tray.id
const vector = (v: unknown) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const cardDock = (t: CardDrive) =>
  Array.isArray(t?.formats) &&
  t.formats.some((f) => f === 'E1.S' || f === 'E3.S') &&
  [t.dock, t.at, t.normal, t.along].every(vector)
export const isBay = (p?: IndexedProduct) =>
  !!p?.id &&
  (category[p.type] === 'bay' ||
    (category[p.type] === 'aic' && Array.isArray(p.rig?.info?.drives) && p.rig.info.drives.some(cardDock)) ||
    (category[p.type] === 'gpu' &&
      Array.isArray(p.rig?.info?.drives) &&
      p.rig.info.drives.some(gpuDrivePort)))
const isDrive = (p: HardwareProduct) => category[p?.type] === 'drive'
export function bayCatalog(p: HardwareProduct, products: HardwareProduct[] = []) {
  if (!isBay(p)) return null
  const { groups } = inventory([p, ...products.filter(isDrive)])
  const gpu = category[p.type] === 'gpu'
  const card = (gpu ? groups.gpu : groups.aic).find((r) => r.id === p.id)
  const bay = !card ? groups.bay.find((r) => r.id === p.id) : undefined
  const spec = bay && carrierOf(bay)
  const adapter = spec && { id: spec.id, key: 'a1', spec, label: spec.name }
  const trays: Tray[] | undefined = card
    ? gpu
      ? card.info.drives?.filter(gpuDrivePort).map((d) => ({ ...d, m2: true }))
      : card.info.drives?.filter(cardDock)
    : spec?.trays
  if (!trays?.length || trays.some((t) => typeof t.id !== 'string' || !t.id.trim())) return null
  const seen = new Set<string>()
  const seats: BaySeat[] = []
  for (const [index, tray] of trays.entries()) {
    if (!hasId(tray)) return null
    const key = tray.id
    if (seen.has(key.toLowerCase())) return null
    seen.add(key.toLowerCase())
    let seat: StoragePosition
    if (card && 'formats' in tray) {
      const base = { ...cardDriveSeat(tray, card.id), id: key, location: '独立试装' }
      seat = gpu ? { ...base, m2: { ...tray, card: card.id, name: tray.label || key }, tray } : base
    } else if (adapter && spec) {
      seat = trayLink(adapter, index, {
        id: key,
        group: 'rack',
        label: spec.labels?.[index] || key,
        location: '独立试装',
        formats: [spec.output],
        bus: spec.bus,
        maxHeight: tray.maxHeight,
      })
    } else return null
    const compatible: InventoryRow<'drive'>[] = [],
      excluded: BaySeat['excluded'] = []
    for (const row of groups.drive) {
      const reason = mismatch(seat, row.info) || (gpu && !row.product ? '缺少金手指定位模型' : undefined)
      if (reason) excluded.push({ row, reason })
      else compatible.push(row)
    }
    seats.push({ index, key, seat, tray, compatible, excluded })
  }
  return { id: p.id, card: !!card, adapter, seats }
}

type Tray = (CardDrive & { m2?: boolean }) | NonNullable<RackSpec['trays']>[number]
type BaySeat = {
  index: number
  key: string
  seat: StoragePosition
  tray: AtlasTray
  compatible: InventoryRow<'drive'>[]
  excluded: { row: InventoryRow<'drive'>; reason: string }[]
}
export type BayCatalog = NonNullable<ReturnType<typeof bayCatalog>>
export type BayUnits = ReturnType<typeof installedBay>
export type BayItem = { tray: string; drive: string }
type BayAction = { type: string; tray?: string; drive?: string }
export function locateTray(catalog: BayCatalog | null, id?: string) {
  if (typeof id !== 'string' || !id) return
  const key = id.toLowerCase()
  const same = (v: string) => typeof v === 'string' && v.toLowerCase() === key
  return catalog?.seats.find((s) => same(s.key)) || catalog?.seats.find((s) => s.tray.members?.some(same))
}

export function loadBay(id: string, storage?: Pick<Storage, 'getItem'>): unknown[] {
  try {
    const raw = (storage ?? globalThis.localStorage).getItem(bayStorageKey(id))
    if (raw === null) return []
    const list: unknown = JSON.parse(raw)
    return Array.isArray(list) ? list.slice(0, 32) : []
  } catch {
    return []
  }
}
export function saveBay(
  id: string,
  items: BayItem[],
  storage?: Partial<Pick<Storage, 'setItem' | 'removeItem'>>,
) {
  try {
    const area = storage ?? globalThis.localStorage
    if (items.length) {
      if (!area.setItem) return false
      area.setItem(bayStorageKey(id), JSON.stringify(items))
    } else {
      if (!area.removeItem) return false
      area.removeItem(bayStorageKey(id))
    }
    return true
  } catch {
    return false
  }
}

// Recheck the active library every time it changes. A removed disk, a new
// height restriction or a duplicate saved choice must not create a ghost.
export function installedBay(catalog: BayCatalog | null, items?: unknown[]) {
  if (!catalog || !Array.isArray(items)) return []
  return catalog.seats.flatMap(({ key, seat, tray, index, compatible }) => {
    const choice = items.find(
      (c: unknown): c is BayItem =>
        !!c &&
        typeof c === 'object' &&
        'tray' in c &&
        c.tray === key &&
        'drive' in c &&
        compatible.some((r) => r.id === c.drive),
    )
    const row = choice && compatible.find((r) => r.id === choice.drive)
    if (!row) return []
    const mount = seat.card && 'formats' in tray ? mountedCardTray(tray, row.info.form) : tray
    return [{ key, seat, tray: mount, index, row }]
  })
}
export const bayItems = (units: BayUnits) => units.map((u) => ({ tray: u.key, drive: u.row.id }))
export function openFor(catalog: BayCatalog, units: BayUnits, drive: string) {
  const taken = new Set(units.map((u) => u.key))
  return catalog.seats.filter((s) => !taken.has(s.key) && s.compatible.some((r) => r.id === drive))
}
export function editBay(catalog: BayCatalog | null, units: BayUnits, action: BayAction): BayItem[] {
  const { type, tray, drive } = action
  const before = bayItems(units)
  if (type === 'clear') return []
  if (!catalog || !tray) return before
  const current = units.find((u) => u.key === tray)
  if (type === 'fill') {
    if (!current) return before
    const id = current.row.id
    return before.concat(openFor(catalog, units, id).map((s) => ({ tray: s.key, drive: id })))
  }
  const rest = before.filter((c) => c.tray !== tray)
  if (type === 'remove') return rest
  const seat = catalog.seats.find((s) => s.key === tray)
  if (type !== 'insert' || !drive || !seat?.compatible.some((r) => r.id === drive)) return before
  return [...rest, { tray, drive }]
}

// Reuse the same backplane lane accounting as the builder. This independent
// view has no host or power supply and makes no claim about either.
export function bayBanks(catalog: BayCatalog | null, units: BayUnits) {
  const adapter = catalog?.adapter
  if (!adapter) return []
  const rows = units.map((u): MountedDrive => ({
    role: 'second',
    choice: { key: u.key, id: u.row.id },
    key: u.key,
    row: u.row,
    position: 'rack/' + adapter.key + '/' + (u.index + 1),
  }))
  return backplaneBudget([adapter], rows, {}, {}, () => {}).use
}
