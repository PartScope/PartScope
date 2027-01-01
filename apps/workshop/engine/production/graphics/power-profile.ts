import type { Vector } from '../../project-types.ts'
// Coordinates are in board mm from the centre of the FIRST six power
// drillings. +x runs away from the IO bracket, +y into the PCB, +z above it.
// This table is independent of the GLB. Rotation in the product is rigid.
export const reverseHeaders = Object.freeze({
  'astral-5080': {
    id: 'power-12v2x6-covered',
    version: 'covered',
    x: 241.683,
    row: 14.93,
    edge: 6.12,
    note: 'J6 焊脚中心按板图与双面实拍核对。上盖、锁扣及焊尾细节由照片推定。',
  },
  'waterforce-5090': {
    id: 'power-12v2x6-open',
    version: 'open',
    x: 217.42,
    row: 18.63,
    edge: 9.63,
    note: '已安装座按样品照片及 P6 空位的焊盘节距推定。P6 本身不装第二只插座。',
  },
} as const)
export const headerSize = Object.freeze([18.85, 15.79, 14.43] as const)
export const headerCenter = Object.freeze([0, -2.105, 4.035] as const)
export const powerFootprint = (v: string) => 'CEM-5.1-12V-2X6-HPP-RA-REVERSE-16P-3.00-' + v.toUpperCase()
const r = (n: number) => Number(n.toFixed(4))
export function headerPlacement(card: string) {
  const selected = Object.entries(reverseHeaders).find(([id]) => id === card)?.[1]
  if (!selected) throw Error('Unknown graphics card ' + card)
  const { id, version, x, row, edge, note } = selected
  const signals = [1, 2, 3, 4].map((n, i) => ({
    pin: 'S' + n,
    x: r(x + 3 - 2 * i),
    y: r(row + 5.64),
    bore: 0.71,
    land: 1.2,
  }))
  const power = Array.from({ length: 12 }, (_, i) => ({
    pin: String(i + 1),
    x: r(x + 7.5 - 3 * (i % 6)),
    y: r(row + (i < 6 ? 3 : 0)),
    bore: 1.096,
    land: 1.65,
  }))
  const tabs = [-1, 1].map((d, i) => ({
    id: 'MT' + (i + 1),
    x: r(x + d * 6.7),
    y: r(row - 4.32),
    bore: [0.8, 2.2],
    land: [1.4, 2.94],
  }))
  const cut = { left: r(x - 4.3), right: r(x + 4.3), top: edge, bottom: r(row - 1.8), fillet: 0.55 }
  return {
    card,
    id,
    version,
    datum: [x, row, 0] satisfies Vector,
    center: [x, r(row + headerCenter[1]), headerCenter[2]] satisfies Vector,
    cut,
    frontBounds: [
      [r(x - 9.425), r(row - 10), 0],
      [r(x + 9.425), r(row + 5.79), 11.25],
    ],
    backBounds: [
      [r(x - 7.82), r(row - 5.26), -3.18],
      [r(x + 7.82), r(row + 5.79), 0],
    ],
    signals,
    power,
    tabs,
    materials: ['polymer', 'pin', 'nickel', 'steel'],
    note,
  }
}
