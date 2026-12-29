import { category, inventory } from '@partscope/fit/inventory'
import { carrierOf, trayLink, backplaneBudget } from '@partscope/fit/optical'
import { cardDriveSeat, gpuDrivePort, mismatch, mountedCardTray } from '@partscope/fit/storage'

// Use physical socket/tray IDs, independent of assembly instance keys.
export const bayStorageKey = (id) => 'partscope.atlas.bay.v1.' + id
const vector = (v) => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite)
const cardDock = (t) =>
  Array.isArray(t?.formats) &&
  t.formats.some((f) => f === 'E1.S' || f === 'E3.S') &&
  [t.dock, t.at, t.normal, t.along].every(vector)
export const isBay = (p) =>
  !!p?.id &&
  (category[p.type] === 'bay' ||
    (category[p.type] === 'aic' && Array.isArray(p.rig?.info?.drives) && p.rig.info.drives.some(cardDock)) ||
    (category[p.type] === 'gpu' && Array.isArray(p.rig?.info?.drives) && p.rig.info.drives.some(gpuDrivePort)))
const isDrive = (p) => category[p?.type] === 'drive'
export function bayCatalog(p, products = []) {
  if (!isBay(p)) return null
  const { groups } = inventory([p, ...products.filter(isDrive)])
  const gpu = category[p.type] === 'gpu'
  const card = (gpu ? groups.gpu : groups.aic).find((r) => r.id === p.id)
  const spec = !card && carrierOf(groups.bay.find((r) => r.id === p.id))
  const trays = gpu
    ? card?.info.drives.filter(gpuDrivePort).map((d) => ({ ...d, m2: true }))
    : card ? card.info.drives.filter(cardDock) : spec?.trays
  if (!trays?.length || trays.some((t) => typeof t.id !== 'string' || !t.id.trim())) return null
  if (new Set(trays.map((t) => t.id.toLowerCase())).size !== trays.length) return null
  const adapter = spec && { key: 'a1', spec, label: spec.name }
  const seats = trays.map((tray, index) => {
    const seat = card
      ? { ...cardDriveSeat(tray, card.id), id: tray.id, location: '独立试装', ...(gpu && { m2: tray, tray }) }
      : trayLink(adapter, index, {
          id: tray.id,
          label: spec.labels[index],
          location: '独立试装',
          formats: [spec.output],
          bus: spec.bus,
          maxHeight: tray.maxHeight,
        })
    const compatible = [],
      excluded = []
    for (const row of groups.drive) {
      const reason = mismatch(seat, row.info) || (gpu && !row.product ? '缺少金手指定位模型' : undefined)
      if (reason) excluded.push({ row, reason })
      else compatible.push(row)
    }
    return { index, key: tray.id, seat, tray, compatible, excluded }
  })
  return { id: p.id, card: !!card, adapter, seats }
}

export function locateTray(catalog, id) {
  if (typeof id !== 'string' || !id) return
  const key = id.toLowerCase()
  const same = (v) => typeof v === 'string' && v.toLowerCase() === key
  return catalog?.seats.find((s) => same(s.key)) || catalog?.seats.find((s) => s.tray.members?.some(same))
}

export function loadBay(id, storage) {
  try {
    const raw = (storage ?? globalThis.localStorage).getItem(bayStorageKey(id))
    if (raw === null) return []
    const list = JSON.parse(raw)
    return Array.isArray(list) ? list.slice(0, 32) : []
  } catch {
    return []
  }
}
export function saveBay(id, items, storage) {
  try {
    const area = storage ?? globalThis.localStorage
    if (items.length) area.setItem(bayStorageKey(id), JSON.stringify(items))
    else area.removeItem(bayStorageKey(id))
    return true
  } catch {
    return false
  }
}

// Recheck the active library every time it changes. A removed disk, a new
// height restriction or a duplicate saved choice must not create a ghost.
export function installedBay(catalog, items) {
  if (!catalog || !Array.isArray(items)) return []
  return catalog.seats.flatMap(({ key, seat, tray, index, compatible }) => {
    const choice = items.find((c) => c?.tray === key && compatible.some((r) => r.id === c.drive))
    const row = choice && compatible.find((r) => r.id === choice.drive)
    if (!row) return []
    const mount = seat.card ? mountedCardTray(tray, row.info.form) : tray
    return [{ key, seat, tray: mount, index, row }]
  })
}
export const bayItems = (units) => units.map((u) => ({ tray: u.key, drive: u.row.id }))
export function openFor(catalog, units, drive) {
  const taken = new Set(units.map((u) => u.key))
  return catalog.seats.filter((s) => !taken.has(s.key) && s.compatible.some((r) => r.id === drive))
}
export function editBay(catalog, units, action) {
  const { type, tray, drive } = action
  const before = bayItems(units)
  if (type === 'clear') return []
  const current = units.find((u) => u.key === tray)
  if (type === 'fill') {
    if (!current) return before
    const id = current.row.id
    return before.concat(openFor(catalog, units, id).map((s) => ({ tray: s.key, drive: id })))
  }
  const rest = before.filter((c) => c.tray !== tray)
  if (type === 'remove') return rest
  const seat = catalog.seats.find((s) => s.key === tray)
  if (type !== 'insert' || !seat?.compatible.some((r) => r.id === drive)) return before
  return [...rest, { tray, drive }]
}

// Reuse the same backplane lane accounting as the builder. This independent
// view has no host or power supply and makes no claim about either.
export function bayBanks(catalog, units) {
  const { adapter } = catalog
  if (!adapter) return []
  const rows = units.map((u) => ({
    key: u.key,
    row: u.row,
    position: 'rack/' + adapter.key + '/' + (u.index + 1),
  }))
  return backplaneBudget([adapter], rows, {}, {}, () => {}).use
}
