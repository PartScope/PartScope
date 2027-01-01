import type { PsuPosition, HardwareMove, CaseBay } from './types.ts'
import { Euler, Matrix4, MathUtils, Vector3 } from 'three'

// Move a populated bay from the same home frame used for the empty bracket.
// The selected power option can move individual rails, remove a cage or
// translate a group with the PSU. Never apply an offset twice.
export const powerMoves = (position?: PsuPosition) =>
  !position
    ? []
    : [{ ids: position.move || [], translation: position.offset || [0, 0, 0] }, ...(position.moves || [])]
export function hardwareTransform(move: Pick<HardwareMove, 'translation' | 'rotation'>) {
  const rotation = (move.rotation || [0, 0, 0]).map(MathUtils.degToRad)
  return new Matrix4().makeRotationFromEuler(new Euler(...rotation)).setPosition(...move.translation)
}
export function mountedBay(bay: CaseBay & { disabled?: string }, position?: PsuPosition) {
  if (!position) return bay
  const moves = powerMoves(position)
  const removed = (owner?: string) => owner && position.hide?.includes(owner)
  const find = (owner?: string) => owner && moves.findLast((move) => move.ids?.includes(owner))
  if (removed(bay.owner)) return { ...bay, disabled: '当前安装方式已拆下此盘架' }
  if (!bay.placements) return bay
  const placements: NonNullable<CaseBay['placements']> = {},
    unavailable: string[] = []
  for (const [size, seat] of Object.entries(bay.placements)) {
    if (removed(seat.owner)) {
      unavailable.push(size)
      continue
    }
    const move = find(seat.owner) || find(bay.owner)
    if (!move) {
      placements[size] = seat
      continue
    }
    const m = hardwareTransform(move)
    const axis = (a: number[]) => new Vector3(...a).transformDirection(m).toArray()
    placements[size] = {
      ...seat,
      at: new Vector3(...seat.at).applyMatrix4(m).toArray(),
      along: axis(seat.along),
      normal: axis(seat.normal),
    }
  }
  const formats = bay.formats.filter((f) => !unavailable.includes(f))
  return {
    ...bay,
    placements,
    formats: formats.length ? formats : bay.formats,
    disabled: !formats.length ? '当前安装方式已拆下此盘架' : bay.disabled,
  }
}
