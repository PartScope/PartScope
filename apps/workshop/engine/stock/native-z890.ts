// Sole geometry recipe shared by the original motherboard and the stock tool.
// A caller may finish the in-place board part, never the shared package.
import type { Body, Drawing } from '../../pcb/solids.ts'
import type { Palette } from '../../pcb/surfaces.ts'
import type { XY } from '../project-types.ts'
import { at } from '../coordinates.ts'

interface PackageTools {
  material: Palette['material']
  plane: Drawing['plane']
  die: XY
  ceramic: ReturnType<typeof import('../../pcb/electronics.ts').components>['ceramic']
  PI: number
  signs: number[]
}

export function z890Package(
  p: Body,
  { material, plane, die, ceramic, PI, signs }: PackageTools,
  finish?: () => void,
) {
  material('organic', '064046', 0.215, 0.454, { coat: 0.248 })
  material('viaGreen', '0a5356', 0.318, 0.451)
  material('mirrorDie', '25242d', 0.623, 0.158, { coat: 0.75 })
  p.at(plane(...die), () => {
    const pins: XY[][] = [
      [
        [-10.05, -8.35],
        [-8.31, -8.2],
        [-6.52, -9.09],
        [-5.41, -9.3],
        [-4.09, -9.27],
        [-2.88, -9.27],
        [-1.69, -9.27],
        [-0.64, -9.27],
        [1.49, -8.88],
        [3.51, -8.88],
        [5.01, -8.88],
        [6.45, -8.88],
      ],
      [
        [-6.2, 7.11],
        [-5.38, 7.11],
        [-4.2, 7.11],
        [-2.51, 7.19],
        [-0.72, 9.74],
        [2.2, 9.25],
        [4.13, 9.25],
        [6.65, 9.25],
        [7.8, 7.12],
        [8.58, 6.51],
      ],
      [
        [-11.01, -7.12],
        [-10.62, -3.75],
        [-9.52, -1.26],
        [-9.02, -0.14],
        [-8.79, 1.37],
        [-9.41, 2.78],
        [-9.41, 4.14],
      ],
      [
        [9.7, -7.56],
        [9.04, -6.03],
        [9.04, -4.12],
        [10.01, -4.64],
        [9.01, -1.98],
        [9.18, -0.42],
        [9.21, 1.05],
        [9.13, 2.58],
        [9.11, 4.12],
      ],
    ]
    p.box('shadow', 0, 0, 0.101, 27.3, 22.78, 0.345, 0.083)
    p.box('organic', 0, 0, 0.384, 28, 23.5, 0.735, 0.111)
    p.box('jade', 0, 0, 1.121, 13.654, 10.161, 0.221, 0.099)
    p.box('silver', 0, 0, 1.326, 12.99, 9.739, 0.582, 0.181)
    p.box('mirrorDie', 0, 0, 1.905, 12.758, 9.497, 0.086, 0.042)
    for (const [i, row] of pins.entries())
      for (const [x, y] of row) {
        const vertical = i < 2,
          side = i % 2 === 0 ? -1 : 1
        ceramic(p, x, y, 0.73, 0.346, vertical ? PI / 2 : 0, 'ceramic', 1.135)
        // Fine lines on the substrate follow the reference fan-out. These are
        // texture-scale surface features only, not electrical pin assignments.
        const u = vertical ? x : y,
          v = vertical ? y : x,
          m = vertical ? 4.96 : 6.67
        let q = Math.max(0, Math.abs(v) - m - 0.71)
        if (q < 0.34) continue
        for (const a of [-1, 1]) {
          const z = u + 0.188 * a,
            r = (i === 1 ? 0.79 : 0.73) * z,
            x0 = z - Math.sign(z) * Math.min(Math.abs(z - r), q * 0.552)
          const route: XY[] = [
            [z, v - 0.441 * side],
            [z, v - side * (0.481 + q * 0.16)],
            [x0, v - side * (0.481 + q * 0.16 + Math.abs(z - x0))],
            [x0, m * side],
          ]
          const f = ([u, v]: XY): XY => (vertical ? [u, v] : [v, u])
          for (let k = 1; k < route.length; k++)
            p.strip('viaGreen', ...f(at(route, k - 1)), ...f(at(route, k)), 1.121, 0.061, 0.012)
        }
      }
    for (const u of signs)
      for (const v of signs) p.cyl('gold2', 13.491 * u, 11.125 * v, 1.122, 0.19, 0.024, 12)
    p.plate(
      'tin',
      [
        [-13.38, -11.106],
        [-12.589, -11.106],
        [-13.38, -10.34],
      ],
      1.122,
      0.022,
    )
    if (finish) finish()
  })
}
