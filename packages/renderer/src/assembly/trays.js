import { Vector3 } from 'three'

// Mesh children (including latches and indicators) inherit the selection
// from the nearest tray on this individual mounted carrier.
export function trayTarget(storage, rack, node) {
  if (!rack || !storage?.positions) return
  const seats = storage.positions.filter((p) => p.rack === rack && typeof p.tray?.id === 'string')
  for (let part = node; part; part = part.parent) {
    const id = String(part.userData.partscopeId || part.name || '').toLowerCase()
    if (!id) continue
    const seat = seats.find(
      ({ tray }) =>
        tray.id.toLowerCase() === id ||
        (Array.isArray(tray.members) &&
          tray.members.some((m) => typeof m === 'string' && m.toLowerCase() === id)),
    )
    if (!seat) continue
    if (seat.taken === 'system') return 'drive'
    if (seat.taken) return { role: 'second', slot: seat.taken }
    if (!seat.disabled) return { role: 'second', rack, seat: seat.id }
    return
  }
}

// A repeated SKU can have different occupied trays in each instance.
// Resolve nodes on this clone. A tray parent carries all of its children.
export function trayMoves(wrap, trays) {
  if (!trays?.length) return []
  const byPart = new Map()
  for (const tray of trays)
    for (const id of tray.members) if (typeof id === 'string') byPart.set(id.toLowerCase(), tray)
  const moves = []
  wrap.updateMatrixWorld(true)
  function visit(node) {
    if (!node.visible) return
    const owner = node.userData.partscopeId || node.name
    const tray = typeof owner === 'string' && byPart.get(owner.toLowerCase())
    if (!tray || !node.parent) {
      for (const child of node.children) visit(child)
      return
    }
    // The wrapper is in assembly mm, the GLB may contain nested transforms
    // in metres. Transform the relative slide without translating its origin.
    const inverse = node.parent.matrixWorld.clone().invert()
    const delta = tray.shift.clone().applyMatrix4(inverse).sub(new Vector3().applyMatrix4(inverse))
    moves.push({ node, origin: node.position.clone(), delta, key: tray.key })
  }
  visit(wrap)
  return moves
}
