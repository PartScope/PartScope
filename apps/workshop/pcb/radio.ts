import type { XY } from '../engine/project-types.ts'
import type { Body, Drawing } from './solids.ts'
// Dimensions in mm. M.2 E-key has two staggered rows, positions
// 1–23 and 32–75. 24–31 are the notch. No claim about driven pins.
// https://www.mouser.com/catalog/additional/Embedded_Artists_M2_Primer.pdf
// https://files.icp-deutschland.de/produkte/KC004918/web/uATX-W48EA-manual-01.pdf#page=35
export function m2Radio({ rect, arc, PI, frame }: Pick<Drawing, 'rect' | 'arc' | 'PI' | 'frame'>) {
  const pins = Array.from({ length: 75 }, (_, i) => i + 1)
    .filter((a) => a < 24 || a > 31)
    .map((i): XY => [(i - 38) * 0.25, i % 2 ? 1 : -1])
  const slot = -2.625
  const shell = (p: Body, x: number, y: number) => {
    p.plate('nylon', rect(x, y, 24.54, 5.567, 0.39), 0.112, 4.451, 0.134, [rect(x, y, 22.25, 1.663, 0.188)])
    p.box('hard', x, y, 0.135, 22.569, 2.49, 1.584, 0.184)
    p.box('nylon', x + slot, y, 1.672, 1.31, 2.218, 2.827, 0.116)
    for (const [u, d] of pins) {
      p.box('land', x + u, y + d * 0.733, 1.441, 0.262, 0.421, 2.678)
      p.box('gold', x + u, y + d * 0.678, 3.483, 0.289, 0.393, 0.331, 0.048)
      p.box('tin', x + u, y + d * 2.751, 0.141, 0.316, 1.175, 0.328, 0.057)
    }
    for (const s of [-1, 1]) {
      p.box('titan', x + s * 11.752, y, 0.164, 1.04, 6.053, 1.579, 0.096)
      p.box('titan', x + s * 11.753, y, 1.25, 0.218, 2.953, 3.253, 0.061)
    }
  }
  const card = (p: Body, x: number, y: number, label: string, model: string, face = 'jade') => {
    p.at(frame([x, y + 0.404, 32.05], [1, 0, 0], [0, 0, -1], [0, 1, 0]), () => {
      const shape: XY[] = [
        [-11, 0.454],
        [-10.551, 0],
        [-2, 0],
        ...arc(0, 0, 2, 18, PI, 0, false),
        [10.472, 0],
        [11, 0.491],
        [11, 26.423],
        [10.023, 26.423],
        [10.023, 29.953],
        [slot + 0.841, 29.953],
        [slot + 0.841, 26.201],
        [slot - 0.841, 26.201],
        [slot - 0.841, 29.953],
        [-10.02, 29.953],
        [-10.02, 26.423],
        [-11, 26.423],
      ]
      p.plate(face, shape, -0.807, 0.807, 0.027)
      p.plate(
        'gold2',
        arc(0, 0.154, 2.736, 16, 0, PI, false).concat(arc(0, 0.154, 2.065, 16, PI, 0, false)),
        0.01,
        0.02,
      )
      for (const [u, d] of pins) p.box('gold', u, 28.137, d > 0 ? 0.003 : -0.844, 0.284, 3.118, 0.033)
      p.plate('steel', rect(0.133, 15.663, 20.359, 19.117, 0.945), 0.075, 1.741, 0.22)
      p.plate('paper', rect(0.071, 15.579, 18.77, 16.789, 0.59), 1.823, 0.042, 0.016)
      for (const s of [-1, 1]) {
        p.cyl('gold', s * 8.24, 3.01, 0.069, 1.257, 1.215, 21, 0.164)
        p.cyl('tin', s * 8.24, 3.01, 1.177, 0.895, 0.828, 20, 0.135, 0.315)
        p.cyl('gold', s * 8.24, 3.01, 1.472, 0.229, 0.538, 17, 0.056)
        p.print(s === -1 ? '1' : '2', 6.204 * s, 3.17, 0.04, 1.32, 1.739, { ink: 'legend' })
      }
      for (const [str, y, h] of [
        [label, 10.278, 2.751],
        [model, 13.736, 1.969],
        ['WLAN  +  BLUETOOTH', 16.237, 1.013],
        ['M.2   2230   E-KEY', 18.531, 1.213],
      ] as const) {
        p.print(str, 0, y, 1.881, 14.426, h, { ink: 'legendDark', bold: y < 13 ? 800 : 500 })
      }
      for (const v of [-1, 1])
        p.strip('gun', -7.249, 15.53 + v * 6.364, 7.249, 15.53 + v * 6.364, 1.872, 0.112, 0.033)
    })
  }
  return { shell, card, pins }
}
