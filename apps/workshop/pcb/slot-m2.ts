import type { XY, Vector } from '../engine/project-types.ts'
import { at } from './coordinates.ts'
import type { Body, OutlineTools } from './solids.ts'
// +X is the vector from the tongue tip to the hold-down screw. Local Y
// increases down the board. Rotating a card by pi exchanges BOTH XY signs.
// Key, mouth and pin field: LOTES AP-APCI0359 pp. 1,3. Raised body and
// shield envelopes depend on board photos. No claim on connector MPN.
export const mSocket = { pitch: 0.5, key: -6.125, keyWidth: 1.1, mouth: 20.15, mid: 3.47, slotHeight: 0.9 }
export const mContacts = Array.from({ length: 75 }, (_, k) => k + 1)
  .filter((i) => i < 59 || i > 66)
  .map((pin) => {
    const top = pin % 2 === 1
    return { pin, face: top ? 1 : -1, y: (38 - pin) * 0.25, x: top ? 0.65 : 1.45 }
  })
function spring(p: Body, y: number, path: XY[], half = 0.096) {
  // Formed strip rising to the wiping crown then returning to the cage.
  const mesh = p.mesh('gold'),
    r = 0.054
  for (let i = 1; i < path.length; i++) {
    const [x, z] = at(path, i - 1),
      [X, Z] = at(path, i)
    const n = Math.hypot(X - x, Z - z),
      nx = (z - Z) / n,
      nz = (X - x) / n
    const a: Vector = [x, y - half, z - r],
      b: Vector = [X, y - half, Z - r],
      c: Vector = [X, y + half, Z - r],
      d: Vector = [x, y + half, z - r]
    const e: Vector = [x, y - half, z + r],
      f: Vector = [X, y - half, Z + r],
      g: Vector = [X, y + half, Z + r],
      h: Vector = [x, y + half, z + r]
    mesh.quad(a, b, c, d, [-nx, 0, -nz])
    mesh.quad(e, f, g, h, [nx, 0, nz])
    mesh.quad(a, e, f, b, [0, -1, 0])
    mesh.quad(c, g, h, d, [0, 1, 0])
    if (i === path.length - 1) mesh.quad(b, f, g, c, [1, 0, 0])
  }
}
export function buildM2(p: Body, { rect, arc }: OutlineTools, type = 1, metal = true) {
  const { key, keyWidth, mid, mouth } = mSocket
  const body = [1, 2, 5].includes(type) ? 'nylon' : 'hard'
  const outer = 21.85,
    d = (outer - mouth) * 0.5
  p.box(body, -0.92, 0, 0.115, 6.94, outer, 2.755, 0.125)
  p.box('shadow', -2.32, 0, 2.69, 4.36, 20.19, 1.62, 0.056)
  p.box(body, -0.98, 0, 4.07, 6.84, outer, 1.44, 0.18)
  for (const s of [-1, 1]) {
    p.box('nylon', -0.94, (mouth + d) * 0.5 * s, 0.22, 6.94, d, 5.21, 0.095)
    p.box('steel', -2.2, 10.99 * s, 0.126, 4.23, 0.62, 1.46, 0.055)
    p.box('nickel', -3.65, 9.57 * s, 0.122, 2.31, 1.63, 0.34, 0.052)
  }
  p.box('nylon', 1.06, key, 2.72, 2.78, keyWidth, 1.55, 0.07)
  for (const { x, y, face: s } of mContacts) {
    const crown = mid + s * 0.454
    const path: [number, number][] = [
      [-0.28, 0.237],
      [x - 0.285, 0.087],
      [x - 0.11, 0.016],
      [x, 0],
      [x + 0.09, 0.009],
      [x + 0.275, 0.074],
      [x + 0.59, 0.22],
    ]
    spring(
      p,
      y,
      path.map(([u, v]: [number, number]) => [u, crown + s * v]),
    )
    // Staggered SMT tails on the two sides of the insulator.
    const t = s === 1 ? 2.6 : -4.47
    p.box('tin', t, y, 0.025, 1.07, 0.275, 0.177, 0.036)
    p.box('contact', t, y, 0.151, 0.86, 0.196, 0.143, 0.029)
  }
  if (metal) {
    p.plate(
      'steel',
      rect(-1.15, 0, 5.84, 20.5, 0.44),
      5.51,
      0.32,
      0.073,
      [-1, 1].map((t) => arc(-1.12, 6.93 * t, 0.73, 16)),
    )
    for (const t of [-1, 1]) {
      p.cyl('nickel', -1.12, 6.93 * t, 5.78, 1.02, 0.28, 17, 0.093)
      p.cyl('silver', -1.12, 6.93 * t, 6.05, 0.53, 0.18, 15, 0.069)
      p.box('titan', -1.26, 10.42 * t, 2.14, 5.75, 0.37, 3.62, 0.07)
    }
  }
}
