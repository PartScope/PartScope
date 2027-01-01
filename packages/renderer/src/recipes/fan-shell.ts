import type { RecipeKit, FanPalette, FanModel } from './types.ts'
import type { Group, Shape } from 'three'
import type { Pair } from '@partscope/fit/types'
import { wiredSlide } from './fan-slide.ts'
import * as T from 'three'
import { TAU } from './kit.ts'

function annular(k: RecipeKit, p: Group, m: T.Material, at: Pair, sections: Pair[]) {
  const pts = sections.map((a) => new T.Vector2(...a))
  pts.push(pts[0]!.clone())
  const mesh = k.add(p, new T.LatheGeometry(pts, 248), m, ...at, 0)
  mesh.rotation.x = Math.PI / 2
  mesh.name = 'Venturi'
  mesh.userData.blank = 'inlet'
  return mesh
}
function rotate(k: RecipeKit, u: number, v: number, i: number): [number, number] {
  const x = k.W / 2,
    y = k.H / 2
  v += y - x
  for (let j = 0; j < i; j++) [u, v] = [x + y - v, y - x + u]
  return [u, v]
}
function foot(k: RecipeKit, f: FanModel, pads: Group, m: FanPalette, side: number, i: number, p: number) {
  const { path, slab, ring, bore, row } = k,
    d = f.depth / 2
  const point = (pair: number[]) => rotate(k, pair[0]!, pair[1]!, i),
    poly = (q: number[][]) => path(q.map(point)),
    [u, v] = point([p, p])
  const mode = f.shape
  const pad = (shape: Shape, z: number, h: number, b = 0.16, mat = m.pad) => {
    bore(shape, u, v, 2.466)
    const mesh = slab(pads, mat, shape, side > 0 ? d + z : -d - z - h, h, b)
    mesh.name = 'Elastomer'
    mesh.userData.blank = 'shoe'
  }
  if (mode === 'sterrox') {
    const corner: [number, number][] = [
      [0.08, 7.1],
      [0.33, 5.2],
      [1.13, 3.41],
      [2.37, 1.81],
      [4.66, 0.52],
      [6.25, 0.16],
      [26, 0.16],
      [26, 0.95],
      [21.5, 4.02],
      [17.02, 8.06],
      [12.91, 11.83],
      [9.06, 15.88],
      [4.19, 21.9],
      [0.99, 26.02],
      [0.08, 26.02],
    ]
    const opening: [number, number][] = [
      [3.01, 7.47],
      [3.55, 5.29],
      [5.06, 3.85],
      [7.26, 3.05],
      [12.94, 3.05],
      [12.94, 7.26],
      [12.3, 9.58],
      [10.47, 11.76],
      [7.28, 12.95],
      [3.01, 12.95],
    ]
    const face = poly(corner)
    face.holes.push(path(opening.map(point), new T.Path()))
    const boot = slab(pads, m.pad, face, side > 0 ? d - 0.76 : -d - 1, 1.76, 0.156)
    boot.name = 'Elastomer'
    boot.userData.blank = 'shoe'
    const lip = poly(
      opening.map(([x, y]: [number, number]): [number, number] => [p + (x - p) * 0.911, p + (y - p) * 0.911]),
    )
    bore(lip, u, v, 2.32)
    slab(k.pcb, m.frame, lip, side > 0 ? d - 0.86 : -d - 0.04, 0.9, 0.115)
    for (const xy of [
      [4, 16],
      [16, 4],
    ]) {
      const [x, y] = point(xy)
      row(pads, m.pad, x, y, side > 0 ? d - 4.38 : -d + 0.44, 2.168, 2.168, 3.94, 'round')
    }
    // Folded edge hugs the outside of the flange.
    for (const q of [
      [
        [0.13, 7],
        [0.13, 25.34],
        [0.89, 24.96],
        [0.89, 7],
      ],
      [
        [7, 0.13],
        [25.34, 0.13],
        [24.96, 0.89],
        [7, 0.89],
      ],
    ])
      slab(pads, m.pad, poly(q), side > 0 ? d - 2.36 : -d - 1, 3.36, 0.097).userData.blank = 'hem'
  } else if (mode === 'vapo') {
    pad(
      poly([
        [1.72, 7.1],
        [2.22, 4.58],
        [4, 2.53],
        [6.09, 1.63],
        [14.81, 1.63],
        [16.34, 2.47],
        [17.19, 4.92],
        [16.65, 6.36],
        [11, 10.52],
        [6.51, 16.39],
        [4.28, 17.01],
        [2.13, 15.73],
        [1.72, 14.32],
      ]),
      -1.16,
      1.16,
      0.258,
    )
  } else if (mode === 'arctic') {
    pad(
      poly([
        [1.65, 7.03],
        [2.36, 4.55],
        [4.28, 2.56],
        [7.14, 1.67],
        [9.38, 1.97],
        [21.34, 11.48],
        [15.34, 16.67],
        [11.75, 21.59],
        [2.14, 9.54],
      ]),
      -1.21,
      1.21,
      0.203,
    )
    const ledge = poly([
      [3.43, 7.44],
      [4.61, 4.63],
      [7.49, 3.39],
      [10.08, 4.67],
      [11.41, 7.41],
      [10.14, 10.39],
      [7.7, 11.5],
      [4.6, 10.5],
    ])
    bore(ledge, u, v, 2.93)
    slab(pads, m.wall, ledge, side > 0 ? d - 0.43 : -d, 0.426, 0.078)
  } else if (mode === 'wings') {
    const outer = (points: number[][]) => poly(points)
    const tri = outer([
      [0.36, 4],
      [1.45, 1.36],
      [4, 0.31],
      [41.54, 0.31],
      [40.87, 1.61],
      [34.22, 4.76],
      [26.57, 9.79],
      [18.92, 16.22],
      [11.79, 23.64],
      [6.68, 30.93],
      [1.39, 40.63],
      [0.36, 40.63],
    ])
    bore(tri, u, v, 2.94)
    slab(pads, m.wall, tri, side > 0 ? d - 3.02 : -d + 0.53, 2.49, 0.201).userData.blank = 'ear'
    pad(
      outer([
        [2.04, 5.67],
        [5.69, 2.07],
        [10.31, 2.07],
        [18.27, 10.61],
        [10.52, 18.08],
        [2.04, 10.51],
      ]),
      -1.65,
      1.65,
      0.271,
    )
    for (const axis of [0, 1]) {
      const line = [
        [1.12, 9],
        [2.27, 9],
        [2.27, 37.46],
        [1.12, 38.17],
      ].map((s): Pair => (axis ? [s[1]!, s[0]!] : [s[0]!, s[1]!]))
      slab(pads, m.frame, outer(line), side > 0 ? 0.19 : -d + 1.27, d - 1.46, 0.187).userData.blank = 'ear'
      const latch = [
        [0.37, 20.2],
        [2.51, 20.2],
        [2.51, 25.96],
        [0.37, 25.96],
      ].map((s): Pair => (axis ? [s[1]!, s[0]!] : [s[0]!, s[1]!]))
      slab(pads, m.pad, outer(latch), side > 0 ? 0.12 : -d + 7.36, 5.02, 0.16)
    }
    ring(pads, m.frame, u, v, side > 0 ? 0.16 : -d + 1.53, 2.48, 4.43, d - 1.69, 0.187)
  } else {
    const q = poly([
      [0.32, 4.05],
      [3.07, 1.37],
      [26.8, 1.37],
      [26.8, 5.09],
      [5.05, 26.96],
      [0.32, 27.65],
    ])
    k.slot(q, u, v, 6.89, 5.71, 2.81)
    slab(pads, m.pad, q, side > 0 ? d - 0.87 : -d, 0.87, 0.191).userData.blank = 'shoe'
    ring(pads, m.wall, u, v, side > 0 ? d - 0.908 : -d + 0.31, 2.26, 3.36, 0.598, 0.076)
  }
}
function skeleton(k: RecipeKit, f: FanModel, m: FanPalette, top: Group, bottom: Group) {
  const { W, H, pcb, slab, path, bore, rect, ring, row, mark, settings } = k
  const x = W / 2,
    y = H / 2,
    p = (W - f.pitch) / 2,
    d = f.depth / 2,
    r = f.wall
  const no = f.shape === 'sterrox',
    t = f.shape === 'vapo',
    a = f.shape === 'arctic',
    sw = f.shape === 'wings',
    sl = f.shape === 'infinity',
    slide = sl && wiredSlide(f)
  const flare = sw ? 2.64 : no ? 2.29 : a ? 1.97 : t ? 2.18 : 3.24
  const od = r + flare + 0.925
  const section: Pair[] = no
    ? [
        [od, -d + 0.28],
        [od, d - 0.16],
        [r + 2.38, d - 0.16],
        [r + 2.23, d - 0.27],
        [r + 2.23, d - 0.82],
        [r + 1.62, d - 0.82],
        [r + 1.62, d - 1.32],
        [r + 1, d - 1.32],
        [r + 1, d - 1.96],
        [r + 0.43, d - 1.96],
        [r + 0.43, d - 2.4],
        [r, d - 2.4],
        [r, -d + 3.51],
        [r + 0.43, -d + 2.24],
        [r + 1.65, -d + 0.28],
      ]
    : [
        [od, -d + 0.83],
        [od, d - 0.84],
        [r + flare + 0.23, d - 0.84],
        [r + flare * 0.67, d - 1.05],
        [r + flare * 0.37, d - 1.52],
        [r + 0.16, d - 2.5],
        [r, d - 3.82],
        [r, -d + 3.08],
        [r + 0.35, -d + 1.89],
        [r + 1.27, -d + 0.84],
      ]
  annular(k, pcb, m.wall, [x, y], section)
  if (no) {
    // Small recesses in the inner wall repeat circumferentially.
    for (let i = 0; i < 124; i++) {
      const b = (i * TAU) / 124,
        rad = r + 0.024
      for (let j = 0; j < 6; j++)
        row(
          pcb,
          m.shade,
          x + rad * Math.cos(b),
          y - rad * Math.sin(b),
          -8.5 + j * 2.97,
          0.064,
          1.84,
          2.12,
          'bevel',
          b,
        )
    }
  }
  const points: { x: number; y: number; r: number }[] = []
  for (let i = 0; i < 4; i++) {
    const at = (q: number[]) => rotate(k, q[0]!, q[1]!, i),
      poly = (q: number[][]) => path(q.map(at)),
      [u, v] = at([p, p])
    points.push({ x: u, y: v, r: 2.12 })
    if (!sw) {
      const gap = no ? 3.72 : sl ? 2.83 : t ? 3.07 : 2.16
      ring(
        pcb,
        m.frame,
        u,
        v,
        -d + gap,
        2.353,
        slide ? 4.16 : sl ? 4.78 : 3.96,
        2 * (d - gap),
        0.113,
      ).userData.blank = slide ? 'rail-post' : 'post'
      if (!sl)
        for (const q of a
          ? [
              [
                [10, 9.8],
                [11.42, 8.79],
                [20.33, 16.82],
                [19.37, 18.18],
              ],
            ]
          : [
              [
                [10, 9.8],
                [11.42, 8.79],
                [20.33, 16.82],
                [19.37, 18.18],
              ],
              [
                [2, 20.72],
                [3.64, 19.51],
                [10, 28],
                [8.82, 29.33],
              ],
              [
                [20.72, 2],
                [19.51, 3.64],
                [28, 10],
                [29.33, 8.82],
              ],
            ])
          slab(pcb, m.frame, poly(q), -d + gap, 2 * (d - gap), 0.136).userData.blank = 'rib'
      if (t)
        for (const j of [0, 1]) {
          const q: [number, number][] = [
            [0.61, 3.7],
            [1.63, 3.7],
            [1.63, 17.41],
            [0.61, 18.89],
          ]
          slab(
            pcb,
            m.wall,
            poly(j ? q.map((v) => v.slice().reverse()) : q),
            -d + gap,
            2 * (d - gap),
            0.122,
          ).userData.blank = 'rib'
        }
    }
    for (const side of [1, -1]) foot(k, f, side > 0 ? top : bottom, m, side, i, p)
  }
  settings.bores = points
  const outline = (size: number, corner: number) => rect(x, y, size, size, corner)
  if (!sw) {
    // Front and rear flanges stop short of the damper surface. A raised field
    // fills the exposed facets between the four elastomer seats.
    const drop = no ? 0.824 : sl ? 0.93 : a ? 1.3 : 1.25
    for (const sign of [1, -1]) {
      const th = no ? 3 : sl ? 2.22 : a ? 1.37 : 1.96
      const shape = outline(W - (no ? 2.511 : 0.63), sl ? 2.54 : 6.35)
      bore(shape, x, y, r + flare + 0.17)
      for (const { x: u, y: v } of points) bore(shape, u, v, 2.39)
      if (no)
        for (let i = 0; i < 4; i++)
          for (const c of [
            [4, 16],
            [16, 4],
          ])
            bore(shape, ...rotate(k, c[0]!, c[1]!, i), 1.538)
      slab(pcb, m.frame, shape, sign > 0 ? d - drop - th : -d + drop, th, 0.213).userData.blank = 'flange'
      const rib = no ? 27.3 : t ? 24.68 : a ? 34.385 : 33.475
      const face = path(
        Array.from({ length: 4 }, (_, i) =>
          [
            [0.33, rib],
            [rib, 0.33],
          ].map((v) => rotate(k, v[0]!, v[1]!, i)),
        ).flat(),
      )
      bore(face, x, y, r + flare + 0.32)
      slab(pcb, m.frame, face, sign > 0 ? d - drop - 0.1 : -d, drop + 0.1, 0.142).userData.blank = 'field'
    }
  }
  if (t) {
    const bridge = rect(x, y, W - 0.6, W - 0.6, 6.61)
    bore(bridge, x, y, od - 0.2)
    for (const { x: u, y: v } of points) bore(bridge, u, v, 2.74)
    slab(pcb, m.wall, bridge, -0.72, 1.44, 0.148)
  } else if (sw) {
    for (let i = 0; i < 4; i++) {
      const at = (q: number[]) => rotate(k, q[0]!, q[1]!, i)
      for (const n of [-1, 1]) {
        const q: [number, number][] = [
          [0.46, 42.7],
          [2.51, 42.7],
          [4.51, 50.3],
          [4.38, 59.72],
          [0.46, 59.72],
        ]
        slab(
          pcb,
          m.wall,
          path(q.map(([a, b]: [number, number]) => at([a, n > 0 ? b : W - b]))),
          -d + 0.47,
          f.depth - 0.94,
          0.13,
        ).userData.blank = 'tab'
      }
    }
  }
  if (no || t) {
    for (const sign of [-1, 1]) {
      const yy = y + sign * (od + 0.08)
      k.box(pcb, m.wall, x, yy, -2.7, 29.38, 0.72, 5.4, 0.317)
      const badge = mark(
        pcb,
        x,
        yy + sign * 0.371,
        0,
        25.7,
        5.2,
        t ? 'PHANTEKS' : 'noctua',
        4.34,
        t ? '#777780' : '#b09b80',
      )
      badge.rotation.x = (sign * Math.PI) / 2
      if (sign < 0) badge.rotation.z = Math.PI
    }
  }
}
export function shell(k: RecipeKit, f: FanModel, m: FanPalette) {
  const root = k.part('pads-top', 95),
    back = k.part('pads-bottom', -29)
  root.userData.target = back.userData.target = 2
  skeleton(k, f, m, root, back)
  return root
}
