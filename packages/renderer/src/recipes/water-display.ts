import type { Pair } from '@partscope/fit/types'
import type { RecipeKit } from './types.ts'
import type { Group } from 'three'
import { yz } from './gpu-ports.ts'

// Stamped display socket, W-32GD only. The aperture, mating height, contact
// pitch and tongue start use the existing bracket datum. The top spring
// profiles and concealed folds are reconstructed from the bare-card views.
export function waterDisplay(
  k: RecipeKit,
  p: Group,
  x: number,
  y: number,
  z: number,
  board: number,
  hdmi: boolean,
  length: number,
) {
  const { box, row, tin, gold, rubber, black } = k
  const a = hdmi ? 7.63 : 8.41,
    b = hdmi ? 3.11 : 3.54,
    q = hdmi ? 5.47 : 5.84,
    r = b + 0.39,
    u = a + 0.37,
    corner = 0.456
  const inner: Pair[] = hdmi
    ? [
        [b, a],
        [-b + 1.46, a],
        [-b, a - 1.53],
        [-b, -a + 1.53],
        [-b + 1.46, -a],
        [b, -a],
      ]
    : [
        [b, a - 2.33],
        [b - 2.33, a],
        [-b, a],
        [-b, -a],
        [b, -a],
      ]
  const side = k.path(
    (
      [
        [b, -q],
        [r, -q],
        [r, -u + corner],
        [r - corner, -u],
        [corner - r, -u],
        [-r, corner - u],
        [-r, u - corner],
        [corner - r, u],
        [r - corner, u],
        [r, u - corner],
        [r, q],
        [b, q],
        ...inner,
      ] satisfies Pair[]
    ).map(([t, v]: [number, number]): [number, number] => [z + t, y + v]),
  )
  yz(k, p, gold, side, x, length, 0.064).name = 'display-socket-fold'
  const top = k.rect(x + length / 2, y, length - 0.069, 2 * q - 0.063, 0.084)
  for (const s of [-1, 1]) {
    const offset = hdmi ? 2.53 : 2.97,
      start = hdmi ? 5.22 : 4.45,
      reach = hdmi ? 4.73 : 6.67,
      W = hdmi ? 1.52 : 1.9,
      Y = y + s * offset
    k.slot(top, x + start + reach / 2, Y, reach, W, 0.283)
    k.slot(top, x + start + reach * 0.58, y + s * (q - 0.608), 2.838, 0.396, 0.141)
    // Fixed rear roots, pressed shoulders and free tips. Both sides of
    // each spring are openings through the roof of the plated shell.
    row(p, gold, x + start + (reach + 1.36) / 2, Y, z + b + 0.006, reach - 1.176, W - 0.258, 0.365, 'bevel')
    row(p, gold, x + start + 1.109, Y, z + b - 0.079, 0.918, W - 0.328, 0.284, 'bevel', 0, 0, -0.343)
    row(p, gold, x + start + 0.633, Y, z + b - 0.158, 0.494, W - 0.411, 0.251, 'bevel')
  }
  k.slab(p, gold, top, z + b, 0.39, 0.034).name = 'display-socket-roof'
  box(p, rubber, x + length - 0.27, y, z - b - 0.18, 0.98, a * 2 + 0.3, b * 2 + 0.36, 0.33)
  const tongue = hdmi ? 11.05 : 12.05,
    stop = hdmi ? 2.4 : 1.15,
    bank = (k.settings.waterDisplay ??= []),
    contacts: { y: number; bend: number; toe: number; level: number; seat: number }[] = []
  box(p, black, x + (length + stop) / 2, y, z - 0.72, length - stop, tongue, 1.44, 0.17)
  const end = x + length
  for (const s of [-1, 1]) {
    const count = hdmi && s < 0 ? 9 : 10,
      step = hdmi ? 1 : 1.06
    for (let i = 0; i < count; i++) {
      const Y = y + (i - (count - 1) / 2) * step + (hdmi ? 0 : s * step * 0.25)
      const level = z + s * 0.729,
        bend = end + (s > 0 ? 0.739 : 0.389),
        toe = end + (hdmi ? 1.074 : 1.228),
        start = x + stop + 8.4
      row(p, gold, x + stop + 4.4, Y, level - 0.077, 8.14, 0.31, 0.154, 'bevel')
      row(p, gold, (start + bend) / 2, Y, level - 0.076, bend - start + 0.122, 0.247, 0.152, 'box')
      row(p, tin, bend, Y, board + 0.07, 0.145, 0.247, level - board - 0.011, 'box')
      row(p, tin, (toe + bend) / 2, Y, board + 0.052, toe - bend + 0.122, 0.247, 0.128, 'box')
      row(p, k.copper, (toe + bend) / 2, Y, board, toe - bend + 0.181, 0.36, 0.054, 'box')
      contacts.push({ y: Y, bend, toe, level, seat: board })
    }
    for (const d of [-1, 1])
      row(p, tin, x + 3.64, y + a * 0.56 * d, z + s * (b - 0.17) - 0.16, 4.64, 1.94, 0.32, 'bevel')
  }
  for (const d of [-1, 1]) {
    const heel = y + d * (a + 0.22),
      rise = z - b - board
    row(p, tin, end - 2.11, heel, board, 4.93, 0.41, rise, 'bevel')
    row(p, gold, end - 1.49, heel, board + 0.087, 1.23, 0.55, rise + 0.38, 'bevel')
  }
  bank.push({ kind: hdmi ? 'HDMI' : 'DP', x, y, z, length, contacts })
}
