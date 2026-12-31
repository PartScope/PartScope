// A removable carrier can seat a fan from the opposite side of a panel.
// For example, the FLP02 front and rear mounts both extend along +X.
type Seat = {
  id: string
  group?: string
  label?: string
  into?: readonly number[]
  installed?: readonly string[]
}
const faceNames = new Map([
  ['front', '前部'],
  ['rear', '后部'],
  ['top', '顶部'],
  ['roof', '顶部'],
  ['bottom', '底部'],
  ['side', '侧面'],
])

export function fanFaceName(seat: Seat) {
  if (seat.id === 'cooler') return '下置'
  const face = faceNames.get(seat.group ?? '')
  if (face) return face
  const axis = seat.into?.findIndex((value) => Math.abs(value) > 0.99)
  if (!seat.into || axis == null || axis === -1) return seat.label
  return (seat.into[axis]! > 0 ? ['后部', '底部', '背侧'] : ['前部', '顶部', '侧面'])[axis]
}

// Two seats on a single removable frame can each carry a factory fan.
export function stockFanAt(seat: Seat, removedFans?: readonly string[]) {
  if (!seat.installed?.length) return
  return { id: seat.id, removed: !!removedFans?.includes(seat.id) }
}

export function toggleStockFan(seat: Seat, removedFans: readonly string[] = []) {
  const stock = stockFanAt(seat, removedFans)
  if (!stock) return removedFans
  return stock.removed ? removedFans.filter((id) => id !== stock.id) : [...removedFans, stock.id]
}
