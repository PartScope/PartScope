import type { FanTool, CageForm } from './types.ts'
import type { XY } from '../../project-types.ts'
import { Shape, Path } from 'three'
import { pi, TAU, turn, rad, fillet, circlePath } from './tooling.ts'

const quarter = pi / 2
const corners = (step: number, call: (x: number, y: number, a: number) => void) => {
  for (let i = 0; i < 4; i++) call(...turn([step, step], i * quarter), i * quarter)
}
function outline(f: CageForm, bevel: number) {
  const h = f.width / 2 - bevel,
    r = 7.5 - bevel,
    c = h - r,
    shape = new Shape(),
    n = f.shape === 'noctua'
  // Two mould halves on the rear and intake. The brown Noctua bumper
  // wraps the outer edge and indexes in two through holes on each flange.
  for (let i = 0; i < 4; i++) {
    const a = i * quarter
    const L = (x: number, y: number) => shape.lineTo(...turn([x, y], a))
    if (!i) shape.moveTo(h, 0)
    if (n) {
      L(h, 30.88)
      L(h - 0.25, 31.74)
      L(h - 0.25, 33.2)
      L(h - 1.03, 34.56)
    } else {
      L(h, 11.06)
      L(h - 0.59, 11.74)
      L(h - 0.59, 22.88)
      L(h, 23.7)
    }
    const s = n ? r - 1.03 : r
    L(c + s, c)
    for (let j = 1; j <= 22; j++)
      L(c + s * Math.cos((j * quarter) / 22), c + s * Math.sin((j * quarter) / 22))
    if (n) {
      L(34.56, h - 1.03)
      L(33.2, h - 0.25)
      L(31.74, h - 0.25)
      L(30.88, h)
    } else {
      L(23.7, h)
      L(22.88, h - 0.59)
      L(11.74, h - 0.59)
      L(11.06, h)
    }
    L(0, h)
  }
  shape.closePath()
  shape.holes.push(circlePath(0, 0, f.mouth + bevel))
  corners(f.pitch / 2, (x, y, a) => {
    shape.holes.push(circlePath(x, y, f.bore / 2 + bevel))
    if (n)
      for (const pos of [
        [46.52, 56.19],
        [56.19, 46.52],
      ] as const) {
        shape.holes.push(circlePath(...turn(pos, a), 1.17 + bevel))
      }
  })
  return shape
}
export function frame(d: FanTool, f: CageForm) {
  const { revolve, stamp } = d
  const id = f.frame,
    n = f.shape === 'noctua',
    b = 0.12
  const half = f.rim,
    deep = n ? 3.27 : 3.63
  for (const side of [-1, 1]) stamp(id, outline(f, b), side * (half - deep / 2), deep, b, 0, 1, 28)
  const r = f.wall,
    m = f.mouth
  // Bellmouth sections. Keep all solids clear of the rotating swept
  // volume. Partial-depth steps are cut into the nozzle, not decals.
  const shape = n
    ? [
        [m + 0.34, -12.39],
        [m + 0.55, -12.21],
        [m + 0.55, -9.48],
        [m + 0.25, -9.16],
        [r + 2.96, -8.91],
        [r + 2.64, -8.58],
        [r + 2.64, 8.36],
        [r + 2.98, 8.85],
        [m + 0.55, 9.34],
        [m + 0.55, 12.04],
        [m + 0.41, 12.37],
        [m - 0.23, 12.42],
        [m - 0.46, 12.23],
        [m - 0.53, 11.79],
        [m - 1.1, 11.75],
        [m - 1.27, 11.55],
        [m - 1.28, 11.08],
        [m - 1.81, 11.01],
        [m - 1.98, 10.83],
        [m - 2.04, 10.44],
        [r + 0.23, 10.31],
        [r, 10.01],
        [r, -10.91],
        [r + 0.21, -11.47],
        [r + 0.67, -11.84],
        [m - 0.88, -12.11],
        [m - 0.51, -12.36],
      ]
    : [
        [m + 0.15, -12.16],
        [m + 0.42, -11.9],
        [m + 0.42, -8.7],
        [m + 0.25, -8.52],
        [r + 1.08, -7.76],
        [r + 1.08, 7.8],
        [m + 0.24, 8.36],
        [m + 0.47, 8.74],
        [m + 0.47, 11.97],
        [m + 0.23, 12.16],
        [m - 0.22, 12.16],
        [r + 0.25, 11.7],
        [r, 11.04],
        [r, -10.81],
        [r + 0.19, -11.42],
        [m - 0.45, -12.09],
      ]
  revolve(id, shape, 256)
  if (n) {
    // Upper and lower moulded flats for the embossed brand and direction.
    stamp(
      id,
      fillet(
        [
          [59.84, -14.93],
          [59.84, 14.93],
          [57.18, 15.21],
          [57.18, -15.21],
        ],
        0.44,
      ),
      2.82,
      10.51,
      0.116,
      0,
      4,
    )
    // Open moulded ribs between the flanges. Do not close the central bolt
    // paths with a solid post. Support the frame beside the hole instead.
    for (const s of [-1, 1]) {
      const pts: [number, number][] = [
        [45.08, 45.24],
        [45.83, 44.46],
        [53.69, 52.41],
        [53.02, 53.15],
      ]
      const v = pts.map(([x, y]: [number, number]) => (s === 1 ? [x - 2.74, y + 2.74] : [y + 2.74, x - 2.74]))
      stamp(id, fillet(v, 0.1), 0, 18.53, 0.072, 0, 4)
    }
  } else {
    // ARCTIC corner stiffeners bridge the intake/exhaust, each side of a
    // screw hole stays open. These meet the inner ring at y = 45 mm.
    for (const s of [-1, 1]) {
      const v = (
        [
          [42.04, 39.59],
          [43.01, 38.72],
          [53.79, 48.62],
          [52.44, 49.76],
        ] satisfies XY[]
      ).map(([x, y]: [number, number]) => (s === 1 ? [x, y] : [y, x]))
      stamp(id, fillet(v, 0.3), 0, 17.43, 0.12, 0, 4)
    }
    const rail = fillet(
      [
        [58.42, 21.4],
        [59.84, 22.56],
        [59.84, 37.79],
        [58.33, 37.05],
      ],
      0.12,
    )
    for (const s of [-1, 1]) {
      stamp(id, rail, s * 10.38, 3.54, 0.07, 0, 4)
    }
  }
}
// A moulded leaf aperture with two broad and two tight corners. It
// exposes the cream flange around the 4.30 mm through bore.
function leaf() {
  const s = new Path()
  s.moveTo(47.95, 52.5)
  s.lineTo(47.95, 56.76)
  s.quadraticCurveTo(47.95, 57.05, 48.27, 57.05)
  s.lineTo(52.5, 57.05)
  s.absarc(52.5, 52.5, 4.55, quarter, 0, true)
  s.lineTo(57.05, 48.27)
  s.quadraticCurveTo(57.05, 47.95, 56.76, 47.95)
  s.lineTo(52.5, 47.95)
  s.absarc(52.5, 52.5, 4.55, -quarter, -pi, true)
  s.closePath()
  return s
}
function noctuaPad(side: boolean) {
  const r = side ? 7.32 : 7.26,
    s = new Shape(),
    q = 52.5 + r
  s.moveTo(q, 34.77)
  s.lineTo(q, 52.5)
  s.absarc(52.5, 52.5, r, 0, quarter, false)
  s.lineTo(34.77, q)
  if (side) {
    s.lineTo(34.77, 59.26)
    s.lineTo(52.5, 59.26)
    s.absarc(52.5, 52.5, 6.76, quarter, 0, true)
    s.lineTo(59.26, 34.77)
  } else {
    s.quadraticCurveTo(33.17, 59.22, 33.8, 57.86)
    s.bezierCurveTo(43.94, 51.93, 51.93, 43.94, 57.86, 33.8)
    s.quadraticCurveTo(59.22, 33.17, q, 34.77)
    s.holes.push(leaf())
  }
  s.closePath()
  return s
}
export function cushion({ stamp }: FanTool, f: CageForm) {
  for (const side of [-1, 1]) {
    const id = 'fan silicone'
    if (f.shape === 'noctua') {
      stamp(id, noctuaPad(false), side * 13.013, 0.974, 0.215, 0, 4, 22)
      stamp(id, noctuaPad(true), side * 10.58, 4.23, 0.18, 0, 4, 22)
      for (const [x, y] of [
        [46.52, 56.19],
        [56.19, 46.52],
      ] as const) {
        const t = new Shape().absarc(x, y, 1, 0, TAU, false)
        stamp(id, t, side * 6.82, 11.54, 0.15, 0, 4, 14)
        const rim = new Shape().absarc(x, y, 1.28, 0, TAU, false)
        stamp(id, rim, side * 8.77, 0.61, 0.09, 0, 4, 14)
      }
    } else {
      const s = new Shape()
      s.moveTo(36.75, 47.26)
      s.lineTo(49.3, 56.4)
      s.bezierCurveTo(54.62, 60.82, 60.82, 54.62, 56.4, 49.3)
      s.lineTo(47.26, 36.75)
      s.quadraticCurveTo(41.37, 41.37, 36.75, 47.26)
      s.holes.push(circlePath(52.5, 52.5, 3.72))
      s.closePath()
      stamp(id, s, side * 12.372, 0.256, 0.072, 0, 4, 16)
    }
  }
}

export function brace({ stamp, revolve }: FanTool, f: CageForm) {
  const n = f.shape === 'noctua',
    id = f.frame
  const r = n ? 26.18 : 20.61,
    h = n ? 12.18 : 12.04,
    start = n ? 17.4 : 9.37
  const y = n ? 16.08 : 14.55,
    w = n ? 3.39 : 2.32
  // Arm orientation is mirrored about Y to convert the exhaust-side
  // print into the intake coordinate frame. Offset avoids the hub centre.
  const angle = pi - (n ? 33.64 : 38.87) * rad
  const a = angle + (n ? 1 : 2) * quarter
  revolve(
    id,
    [
      [0, -h + 0.11],
      [r - 0.59, -h + 0.11],
      [r - 0.23, -h + 0.29],
      [r, -h + 0.6],
      [r, -8.48],
      [r - 0.62, -8.19],
      [r - 1.15, -8.16],
      [r - 1.24, -8.12],
      [0, -8.12],
    ],
    164,
  )
  // Arc-shaped recess in the rear support shell for the label.
  revolve(
    id,
    [
      [r - (n ? 3.57 : 1.26), -h - 0.06],
      [r - 0.65, -h - 0.06],
      [r - 0.22, -h + 0.38],
      [r - 0.22, -h + 0.68],
      [r - (n ? 3.57 : 1.26), -h + 0.52],
    ],
    164,
  )
  const L = (dy: number) => Math.sqrt((f.wall - 0.208) ** 2 - (y + dy) ** 2)
  const arm = fillet(
    [
      [start, y - w],
      [start + 3.41, y - w - 0.33],
      [start + 5.07, y - w],
      [L(-w) - 2.6, y - w],
      [L(-w - 1.15), y - w - 1.15],
      [L(w + 0.84), y + w + 0.84],
      [L(w) - 2.2, y + w],
      [start + 5.03, y + w],
      [start + 2.41, y + w + 0.21],
      [start, y + w],
    ],
    0.48,
  )
  const v = n ? 25.47 : 18.46
  stamp(id, arm, -9.33, 2.17, 0.136, angle, 4)
  if (n) {
    const upper = fillet(
      [
        [start + 2.14, y - w],
        [L(-w) - 0.05, y - w],
        [L(w) - 0.05, y + w],
        [start + 2.14, y + w],
      ],
      0.43,
    )
    const slot = new Path()
    slot.moveTo(v, y - 1.17)
    slot.lineTo(50.64, y - 1.17)
    slot.absarc(50.64, y, 1.17, -quarter, quarter, false)
    slot.lineTo(v, y + 1.17)
    slot.absarc(v, y, 1.17, quarter, quarter + pi, false)
    slot.closePath()
    upper.holes.push(slot)
    stamp(id, upper, -11.19, 1.89, 0.13, angle, 4)
  } else stamp(id, arm, -11.18, 1.68, 0.104, angle, 4)
  // A low shelf under the wire loom, free space above for the station's
  // routed conductors. It is attached to only one of the four arms.
  const lo = n ? 5.87 : 8.29
  stamp(
    id,
    fillet(
      [
        [start, lo + 0.36],
        [50.17, lo],
        [L(lo - y), lo],
        [L(-w + 0.1), y - w + 0.1],
        [start, y - w + 0.1],
      ],
      0.37,
    ),
    -9.49,
    2.03,
    0.15,
    a,
  )
  stamp(
    id,
    fillet(
      [
        [37.02, lo - 0.42],
        [43.21, lo - 0.42],
        [43.21, lo + 0.46],
        [37.02, lo + 0.46],
      ],
      0.24,
    ),
    -10.93,
    2.52,
    0.16,
    a,
  )
}
export function hub({ revolve }: FanTool, f: CageForm) {
  const n = f.shape === 'noctua',
    r = n ? 20.84 : 19.08,
    z = n ? -12.38 : -12.27,
    t = n ? 0.289 : 0.196
  // Separate outer label substrate. The silk artwork is created in press.
  revolve(
    'fan label',
    [
      [0, z],
      [r - 0.19, z],
      [r, z + 0.078],
      [r, z + t],
      [0, z + t],
    ],
    160,
  )
}
