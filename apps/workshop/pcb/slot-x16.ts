import type { XY, Vector } from '../engine/project-types.ts'
import { at } from './coordinates.ts'
import type { Face, Body } from './solids.ts'
// PCB millimetres. CEM 4.0 v0.9 figs. 33/35 dimension the stop from the
// mounting plane and the wipe point from that stop. The nearby 4.05 mm
// dimension measures the retention ridge, not an installed card datum.
// Figure 37 defines 11 positions before the key and two skipped pitches.
// The free spring curvature, root and relief are construction estimates.
export const pciContact = Object.freeze({
  floor: 3.4,
  wipe: 4.4,
  pitch: 1,
  halfPad: 0.785,
  stockSeat: 4.173,
})
export function pciGrid(key: number, n: number) {
  if (![18, 32, 49, 82].includes(n)) throw Error('PCIe contact count ' + n)
  return Array.from({ length: n }, (_, j) => key - 11.5 + j + (j < 11 ? 0 : 2))
}
export function x16ContactGrid(len = 89) {
  const x0 = (len - 84.3) * 0.5
  if (x0 < 1.65) throw Error('PCIe shell too short for x16')
  const key = x0 + 12.15
  return { x0, key, grid: pciGrid(key, 82) }
}
// Also used by the workbench migration. Emit a closed, 0.324 mm wide
// strip with a rounded nose, a visible spring return and a buried root.
// A nominal 1.57 mm card touches the two noses exactly. The drawing
// shows the datum, it does not certify preload or predict spring travel.
export function pciSpring(m: Face, x: number, s: number) {
  const z = pciContact.floor + pciContact.wipe
  const yz: XY[] = [
    [1.755, 1.321],
    [1.474, 4.325],
    [1.237, 5.755],
    [0.867, z - 0.458],
    [0.807, z - 0.208],
    [pciContact.halfPad, z],
    [0.811, z + 0.184],
    [1.117, 8.418],
    [1.372, 8.862],
  ]
  const point = (u: number, i: number, h = 0): Vector => [x + u, s * (at(yz, i)[0] + h), at(yz, i)[1]]
  for (let i = 1; i < yz.length; i++) {
    const [u, v] = at(yz, i - 1),
      [U, V] = at(yz, i),
      d = Math.hypot(U - u, V - v)
    const n: [number, number, number] = [0, (-s * (V - v)) / d, (U - u) / d]
    const a = point(-0.162, i - 1),
      b = point(0.162, i - 1),
      c = point(0.162, i),
      e = point(-0.162, i)
    const A = point(-0.162, i - 1, 0.085),
      B = point(0.162, i - 1, 0.085),
      C = point(0.162, i, 0.085),
      E = point(-0.162, i, 0.085)
    m.quad(a, b, c, e, n)
    m.quad(A, B, C, E, [-n[0], -n[1], -n[2]])
    m.quad(a, A, E, e, [-1, 0, 0])
    m.quad(b, B, C, c, [1, 0, 0])
    if (i === 1) m.quad(a, A, B, b, [0, 0, -1])
    if (i === yz.length - 1) m.quad(e, E, C, c, [0, 0, 1])
  }
}
export function buildX16(p: Body, { len = 89, steel = true, ways = 82 } = {}) {
  const { x0, key, grid } = x16ContactGrid(len)
  const t = 11.06,
    stamped = p.mesh('gold2')
  p.box('nylon', len / 2, 0, 0.126, len, 7.26, 2.86, 0.215)
  p.box('shadow', len / 2, 0, 2.93, len - 1, 4.63, pciContact.floor - 2.93, 0.089)
  for (const s of [-1, 1]) {
    p.box('nylon', len / 2, s * 2.68, 2.85, len, 1.99, t - 2.92, 0.167)
    p.box('hard', len / 2, s * 1.62, 3.2, len - 0.4, 0.48, t - 3.44, 0.069)
    if (steel) {
      p.box('titan', len / 2, s * 3.65, 0.21, len, 0.39, t - 0.31, 0.083)
      p.box('steel', len / 2, s * 2.93, t - 0.5, len, 2.16, 0.65, 0.122)
      p.box('silver', len / 2, s * 2.06, t + 0.09, len - 0.08, 0.32, 0.091, 0.039)
    }
    for (const [i, x] of grid.entries()) {
      if (i < ways) {
        pciSpring(stamped, x, s)
        p.box('nickel', x, s * 1.477, 8.1, 0.31, 0.46, 2.26, 0.046)
        p.box('tin', x, s * 3.689, 0.095, 0.492, 1.09, 0.214, 0.04)
      }
      p.box('hard', x + 0.497, s * 1.43, 4.14, 0.156, 1.01, 6.742, 0.05)
    }
  }
  for (const [x, w] of [
    [(x0 - 0.28) / 2, x0 - 0.28],
    [len - (x0 - 0.28) / 2, x0 - 0.28],
    [key, 1.492],
  ] as const) {
    p.box('nylon', x, 0, 2.85, w, 6.45, t - 2.99, 0.129)
    p.box(steel ? 'steel' : 'carbon', x, 0, t - 0.29, w, 7.15, 0.42, 0.089)
  }
  return { key, grid, x0, seat: pciContact.stockSeat }
}
