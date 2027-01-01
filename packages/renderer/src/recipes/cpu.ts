import type { Pair } from '@partscope/fit/types'
import type { RecipeKit } from './types.ts'
import type { Group, Material } from 'three'
import { landGrid } from './land-grid.ts'

export function processor(k: RecipeKit) {
  const { pcb, part, box, path, slab, mat, row, cap, print, focus, edge, chrome, gold, rubber } = k
  const lid = part('lid', 21),
    dies = part('dies', 7),
    cache = part('cache', 3)
  const substrate = mat('#124848', 0.14, 0.4),
    nickel = mat('#a8a7a3', 0.88, 0.42),
    silicon = mat('#52576b', 0.73, 0.17)
  const contacts = mat('#e9b55c', 0.76, 0.31)
  contacts.name = 'AM5 lands'
  const profile = path([
    [0.6, 0],
    [39.4, 0],
    [40, 0.6],
    [40, 17.9],
    [39.04, 17.9],
    [39.04, 20.1],
    [40, 20.1],
    [40, 39.4],
    [39.4, 40],
    [0.6, 40],
    [0, 39.4],
    [0, 20.1],
    [0.96, 20.1],
    [0.96, 17.9],
    [0, 17.9],
    [0, 0.6],
  ])
  slab(pcb, [substrate, edge], profile, -1.16, 1.16, 0.06)
  for (const { tx, ty } of landGrid(46, 38, 1718))
    row(pcb, contacts, 20 + tx * 0.81, 20 + ty * 0.94, -1.203, 0.57, 0.664, 0.045, 'round')
  for (const y of [1.3, 38.7])
    for (const x of [2, 9, 31, 38]) row(pcb, gold, x, y, -1.18, 0.55, 0.55, 0.025, 'round')
  slab(
    pcb,
    gold,
    path([
      [0.37, 0.35],
      [2.6, 0.35],
      [0.37, 2.58],
    ]),
    0.01,
    0.035,
    0.01,
  )
  // Capacitors are confined to the windows between the eight feet.
  for (const d of [0, 1]) {
    for (const lane of [1.02, 2.52])
      for (let i = 0; i < 13; i++) {
        const a = 13.94 + i * 1.01,
          b = d ? 40 - lane : lane
        cap(pcb, a, b, 0, 0.61, 1.24)
        if (i !== 5 && i !== 6) cap(pcb, b, a, 0, 1.18, 0.62)
      }
    for (const a of [2.65, 3.64, 36.36, 37.35])
      for (const b of [1.4, 3.17]) cap(pcb, a, d ? 40 - b : b, 0, 0.55, 1.31)
  }
  const contactPlate = (
    p: Group,
    x: number,
    y: number,
    w: number,
    h: number,
    z: number,
    d: number,
    m: Material,
  ) => {
    box(p, rubber, x, y, z, w + 0.16, h + 0.16, 0.066, 0.026)
    box(p, m, x, y, z + 0.066, w, h, d - 0.066, 0.035)
    box(p, chrome, x, y, z + d - 0.018, w - 0.22, h - 0.22, 0.027, 0.012)
  }
  contactPlate(cache, 13.55, 13.94, 10.6, 7.03, 0, 0.43, mat('#845737', 0.8, 0.24))
  contactPlate(dies, 13.55, 13.94, 10.6, 7.03, 0.43, 0.46, silicon)
  contactPlate(dies, 20.12, 24.35, 14.55, 8.48, 0, 0.89, silicon)
  for (const [x, y, a, b] of [
    [13.55, 13.94, 10.25, 6.7],
    [20.12, 24.35, 14.22, 8.17],
  ] as const) {
    box(dies, mat('#858c96', 0.68, 0.35), x, y, 0.9, a, b, 0.083, 0.036)
    for (const sign of [-1, 1])
      for (let i = 0; i < 9; i++) cap(pcb, x - 4 + i, y + sign * (b / 2 + 0.98), 0, 0.46, 0.68)
  }
  // Continuous nickel-plated cap. Machine the side reliefs into the silhouette.
  const quarter: [number, number][] = [
    [4.75, 0.47],
    [12.25, 0.47],
    [12.25, 3.6],
    [12.85, 4.18],
    [27.15, 4.18],
    [27.75, 3.6],
    [27.75, 0.47],
    [35.25, 0.47],
    [35.25, 3.96],
    [36.04, 4.75],
  ]
  const outline: Pair[] = []
  for (let side = 0; side < 4; side++) {
    for (let [x, y] of quarter) {
      for (let i = 0; i < side; i++) [x, y] = [40 - y, x]
      outline.push([x, y])
    }
  }
  slab(lid, nickel, path(outline), 0.985, 2.22, 0.17)
  for (const a of [8.5, 31.5])
    for (const b of [2.4, 37.6])
      for (const rot of [0, 1]) {
        const [x, y] = rot ? [b, a] : [a, b],
          w = rot ? 3.93 : 7.48,
          h = rot ? 7.48 : 3.93
        box(lid, rubber, x, y, 0, w - 0.32, h - 0.23, 0.22, 0.1)
        box(lid, nickel, x, y, 0.19, w, h, 0.94, 0.13)
      }
  const gray = '#383b40'
  print(
    lid,
    20,
    20,
    3.216,
    30,
    28,
    (t, l) => {
      t('AMD Ryzen 7 9800X3D', 15, 2, 1.93, gray, 26)
      t('AMD', 15, 9.1, 2.6, gray)
      t('RYZEN', 15, 13.5, 6.5, gray, 25.6, 'bold')
      l(2.8, 19.1, 24.4, 0.075, '#676968')
      t('AMD   /   ZEN 5', 3, 21.4, 1.18, gray, 14, 'bold', 'left')
      t('3D V-CACHE', 3, 23.35, 1.06, gray, 14, 'bold', 'left')
      t('AM5', 26.7, 22.35, 1.9, gray, 8, 'bold', 'right')
    },
    false,
    65,
  )
  const inner = ['lid']
  focus(lid, 9.45, 23.92, 3.2, -1, -0.17, 46, 41, [-0.46, -0.25, -0.17], [], { center: [20, 20, 3.2] })
  focus(dies, 17.65, 19.4, 0.93, 1, -0.14, 30, 26, [-0.45, 0.13, -0.13], inner, { internal: true })
  focus(pcb, 20, 20, -1.21, -1, 0.08, 47, 45, [-0.22, Math.PI - 0.21, 0.07], [], { rear: true })
  focus(cache, 13.55, 13.94, 0.46, 1, 0.16, 20, 14, [-0.56, 0.28, -0.18], ['lid', 'dies'])
  focus(pcb, 20, 2, 0.35, 1, -0.12, 21, 9, [-0.46, 0.16, -0.12], [], { internal: true })
}
