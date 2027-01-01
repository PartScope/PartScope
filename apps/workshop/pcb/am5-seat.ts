import type { XY, Vector } from '../engine/project-types.ts'
import { at } from './coordinates.ts'
import type { Body, Drawing } from './solids.ts'
// Shared Socket AM5 land array and load frame. Board-side mounting, colour,
// cap, part attribution and marking are specified by the assembly.
import { readFileSync } from 'node:fs'
const grid: [string, number, number, string, string][] = JSON.parse(
  readFileSync(new URL('./am5-grid.json', import.meta.url), 'utf8'),
)
const signs = [-1, 1]
function spring(c: Body, x: number, y: number, s: number) {
  // One stamped bent cantilever per land. The shoulder, sloped band and gold contact crest have distinct profiles.
  const F = c.mesh('contact'),
    side = 0.093
  const points: [number, number, number][] = [
    [x - 0.08 * s, y - 0.29 * s, 2.99],
    [x - 0.085 * s, y - 0.13 * s, 3.07],
    [x + 0.04 * s, y + 0.11 * s, 3.43],
    [x + 0.07 * s, y + 0.213 * s, 3.46],
    [x + 0.068 * s, y + 0.26 * s, 3.42],
  ]
  const left = points.map(([u, v, w]): Vector => [u - side, v, w]),
    right = points.map(([u, v, w]): Vector => [u + side, v, w])
  for (let j = 0; j < 4; j++) {
    const a = at(left, j),
      b = at(right, j),
      d = at(left, j + 1),
      e = at(right, j + 1),
      h = e[2] - b[2],
      l = e[1] - b[1],
      k = Math.hypot(l, h)
    F.quad(a, b, e, d, [0, (-s * h) / k, Math.abs(l) / k])
    for (const t of [1, -1]) {
      const C = t === 1 ? right : left,
        q = at(C, j),
        r = at(C, j + 1),
        off = (p: Vector): Vector => [p[0], p[1], p[2] - 0.066]
      c.mesh('gold2').quad(q, r, off(r), off(q), [t, 0, 0])
    }
  }
  // A recessed carrier pocket and contact foot.
  c.box('shadow', x, y, 2.801, 0.52, 0.626, 0.027)
  c.box('gold2', x - 0.08 * s, y - 0.214 * s, 2.826, 0.25, 0.19, 0.205)
}

export function am5Seat(
  { plane, rect, holesList }: Pick<Drawing, 'plane' | 'rect' | 'holesList'>,
  {
    center: [CX, CY],
    c,
    clamp,
    bracket,
    finish = 'steel',
    stamp,
  }: {
    center: XY
    c: Body
    clamp: Body
    bracket: (side: number) => Body
    finish?: string
    stamp?: (clamp: Body) => void
  },
) {
  c.at(plane(CX, CY), () => {
    c.plate('hard', rect(0, 0, 51, 52.5, 2.6, 5), 0.04, 1.76, 0.18)
    c.plate('nylon', rect(0, 0, 45.2, 43.4, 1.45, 5), 1.8, 1.0, 0.1)
    c.plate('carbon', rect(0, 0, 45.25, 43.45, 1.45, 5), 2.8, 0.94, 0.12, [rect(0, 0, 38.6, 36.7, 0.72, 4)])
    for (const s of signs) {
      for (const t of signs) {
        c.box('nylon', 19.93 * s, 13.6 * t, 3.57, 1.8, 3.8, 1.18, 0.12)
        c.plate('hard', rect(20.9 * s, 19.33 * t, 2.24, 2.28, 0.43), 3.59, 1.22, 0.12)
      }
      c.box('nylon', 0, 20.58 * s, 3.64, 6.6, 1.76, 0.69, 0.11)
      for (let i = 0; i < 3; i++) c.box('resin', -4 + i * 4, 23.13 * s, 1.86, 2.1, 2.8, 1.76, 0.14)
    }
    if (grid.length !== 1718 || new Set(grid.map((q) => q[0])).size !== 1718)
      throw Error('AM5 contact set incomplete')
    for (const [, u, v] of grid) {
      const edge = (Math.round(Math.abs(v) * 2) - 3) % 4 === 0
      const x = (u - (edge ? 0.5 * Math.sign(u) : 0)) * 0.94,
        y = v * 0.81
      spring(c, x, y, v > 0 ? 1 : -1)
    }
    c.plate(
      'contact',
      [
        [-20.4, -20.4],
        [-17.8, -20.4],
        [-20.4, -17.8],
      ],
      3.742,
      0.044,
    )
  })
  clamp.at(plane(CX, CY), () => {
    for (const s of signs) {
      const y = s * 30.75
      clamp.plate(
        'gunmetal',
        rect(0, y, 51.9, 8.28, 2.35),
        0.04,
        2.6,
        0.26,
        holesList([
          [-22.1, y, 2.02],
          [22.1, y, 2.02],
        ]),
      )
      clamp.plate(
        'titan',
        rect(0, y, 51.75, 7.84, 2.22),
        2.64,
        1.39,
        0.21,
        holesList([
          [-22.1, y, 2.36],
          [22.1, y, 2.36],
        ]),
      )
      for (const a of signs) {
        clamp.cyl('blackmetal', 22.1 * a, y, 1.52, 1.65, 2.77, 24, 0.088)
        clamp.screw(22.1 * a, y, 4.02, 3.05, 1.44, 'steel', 'cross', 0.46 * a * s)
        clamp.box('gunmetal', 11.4 * a, y, 4.02, 9, 5.9, 1.9, 0.53)
      }
    }
    const ring: [number, number][] = [
      [-23.7, -25.8],
      [-15, -25.8],
      [-12.3, -27.1],
      [-6.4, -27.1],
      [-5.3, -29.2],
      [5.8, -29.2],
      [7.3, -27],
      [14.6, -27],
      [16.2, -25.8],
      [23.6, -25.8],
      [25.25, -24],
      [25.25, 24.3],
      [22.6, 26.3],
      [9.4, 26.3],
      [6.2, 30.4],
      [-6.2, 30.4],
      [-9.4, 26.3],
      [-22.6, 26.3],
      [-25.25, 24.3],
      [-25.25, -23.9],
    ]
    const opening: [number, number][] = [
      [-17.8, -20.7],
      [-9, -20.7],
      [-7, -21.8],
      [7, -21.8],
      [9, -20.7],
      [18.1, -20.7],
      [20.45, -18.5],
      [20.45, -9],
      [18.66, -6.3],
      [18.66, 6.3],
      [20.45, 8.8],
      [20.45, 18.6],
      [18.5, 21.1],
      [-18.5, 21.1],
      [-20.45, 18.6],
      [-20.45, 8.8],
      [-18.7, 6.3],
      [-18.7, -6.3],
      [-20.45, -9],
      [-20.45, -18.5],
    ]
    clamp.plate(finish, ring, 5.3, 1.23, 0.21, [opening], { edge: finish })
    for (const s of signs) {
      clamp.box('titan', 24.55 * s, 0, 2.5, 1.32, 46.56, 3.05, 0.22)
      clamp.box(finish, 22.48 * s, 0, 6.52, 2.62, 35.54, 0.45, 0.18)
      clamp.box(finish, 20.64 * s, 0, 5.04, 2.27, 11.4, 1.69, 0.4)
      for (const t of signs) clamp.cyl('titan', 22.32 * s, 21.7 * t, 6.524, 0.86, 0.106, 16)
      clamp.tube(
        'nickel',
        [
          [s * 16.4, -28.6, 5.58],
          [s * 9, -28.6, 5.58],
        ],
        2.05,
        20,
      )
      clamp.box('steel', s * 12, 28.74, 4.7, 7.17, 3.58, 2.06, 0.38)
    }
    clamp.tube(
      'silver',
      [
        [-18, -28.6, 5.58],
        [18, -28.6, 5.58],
      ],
      1.23,
      20,
    )
    clamp.tube(
      finish,
      [
        [-18, 29.1, 5.42],
        [-9.6, 29.1, 5.42],
        [-7, 29.1, 6.92],
        [7, 29.1, 6.92],
        [9.6, 29.1, 5.42],
        [26, 29.1, 5.42],
        [28.15, 28.4, 5.56],
        [29.34, 25.93, 5.74],
        [29.34, -16, 5.86],
        [29.93, -18.32, 6.28],
        [34.6, -23.2, 6.86],
        [35.1, -24.7, 7.16],
        [33.25, -29.3, 7.6],
      ],
      0.884,
      16,
    )
    clamp.box('nickel', 27.55, -14.42, 3.12, 5.08, 3.24, 2.15, 0.45)
    clamp.box('steel', 29.2, -14.35, 6.62, 3.95, 2.12, 0.57, 0.22)
  })
  if (stamp) clamp.at(plane(CX, CY), () => stamp(clamp))

  for (const s of signs) {
    const o = bracket(s)
    const cy = CY + 45 * s
    for (const x of [CX - 27, CX + 27]) {
      o.cyl('nylon', x, cy, 0.052, 5.34, 7.5, 28, 0.5, 1.94)
      o.cyl('hard', x, cy, 7.48, 4.8, 1.12, 28, 0.21, 2.1)
      o.screw(x, cy, 7.7, 3.51, 2.34, 'steel', 'cross', x * 0.36)
    }
    const rib = (
      [
        [-27, -5.15],
        [-20, -4.97],
        [-15, -3.83],
        [-9, -3.28],
        [-5, -4.8],
        [5, -4.8],
        [9, -3.28],
        [15, -3.83],
        [20, -4.97],
        [27, -5.15],
        [27, 5.15],
        [20, 4.97],
        [15, 3.83],
        [9, 3.28],
        [5, 4.8],
        [-5, 4.8],
        [-9, 3.28],
        [-15, 3.83],
        [-20, 4.97],
        [-27, 5.15],
      ] satisfies XY[]
    ).map(([x, y]): XY => [x + CX, y + cy])
    o.plate('nylon', rib, 1.08, 5.95, 0.55)
    o.box('hard', CX, cy + 1 * s, 5.9, 10.8, 7.82, 5.07, 0.61)
    o.box('nylon', CX, cy + 4.9 * s, 7.62, 9.53, 4.76, 3.5, 0.47)
  }
}
