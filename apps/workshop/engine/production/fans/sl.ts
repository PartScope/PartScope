import type { XY } from '../../project-types.ts'
import type { FanTool, RotorForm } from './types.ts'
import type { Shape } from 'three'
import { Path } from 'three'
import { slKeys, slKeyGeometry, slSlideGeometry, slideCaps } from '@partscope/renderer/recipes/fan-slide'
import { dieTool, paint, fillet, circlePath, xy, rad, pi } from './tooling.ts'
import { impeller } from './rotor.ts'
import { faceAndPrint } from './assembly.ts'
import { slProfile } from './sl-profile.ts'
import { need } from '../../util.ts'

// Wired reverse blade only. +Z is the mirror/exhaust side, the braced
// rear is the INTAKE. The 140 mm, forward and wireless versions differ.
export const slForm = {
  shape: 'infinity',
  name: 'UNI FAN SL-INF 120 Reverse',
  sku: 'UF-RSLIN120-1B',
  reverse: true,
  width: 120,
  height: 122,
  total: 25,
  count: 9,
  hub: 20.16,
  tip: 50.31,
  wall: 50.97,
  section: [14.67, 16.45],
  blade: 'SL translucent PC',
  label: '#a9adb2',
  profile: slProfile,
  bell,
}
const styles = {
  'SL opaque frame': paint('#25262b', 0.471),
  'SL mould seam': paint('#15171b', 0.441),
  'SL motor housing': paint('#202329', 0.483),
  'SL translucent PC': paint('#cacee1', 0.385),
  'SL dark glass': paint('#10121d', 0.13, 0.469),
  'SL brushed rim': paint('#959aa2', 0.343, 0.82),
  'SL front guide': paint('#a3a7b2', 0.391),
  'SL edge lens': paint('#25273a', 0.164, 0.427),
  'SL side guide': paint('#9a9cae', 0.334),
  'SL annular guide': paint('#aab1c4', 0.363),
  'SL internal mirror': paint('#798492', 0.126, 0.9),
  'SL silver washer': paint('#63686f', 0.271, 0.84),
  'fan silicone': paint('#202127', 0.712),
  'fan label': paint('#dddfe2', 0.344, 0.836),
  'hard contact': paint('#dcb261', 0.269, 0.907),
}
function bell({ revolve }: FanTool, f: RotorForm) {
  // Retaining shoulder around the mirror and black annular well.
  const h = f.hub
  revolve(
    f.blade,
    [
      [0, -7.67],
      [h - 0.61, -7.67],
      [h - 0.19, -7.41],
      [h, -6.99],
      [h, 10.39],
      [h - 0.11, 10.91],
      [h - 0.43, 11.41],
      [h - 0.85, 11.71],
      [18.24, 11.71],
      [17.91, 11.48],
      [17.81, 11.12],
      [17.81, 8.03],
      [0, 8.03],
    ],
    176,
  )
}
function center({ revolve }: FanTool) {
  // Functional model of the optical stack, not a set of duplicate glow rings.
  // Order is reflector, annular light guide, lens and retaining lip.
  revolve(
    'SL internal mirror',
    [
      [0, 8.13],
      [17.51, 8.13],
      [17.51, 8.36],
      [17.44, 8.41],
      [0, 8.41],
    ],
    160,
  )
  revolve(
    'SL annular guide',
    [
      [15.39, 8.61],
      [16.98, 8.61],
      [17.15, 8.76],
      [17.15, 10.85],
      [16.93, 11.06],
      [15.52, 11.06],
      [15.32, 10.89],
      [15.32, 8.73],
    ],
    176,
  )
  revolve(
    'SL dark glass',
    [
      [0, 11.16],
      [15.67, 11.16],
      [15.92, 11.29],
      [15.92, 11.72],
      [15.81, 11.91],
      [15.61, 11.99],
      [0, 11.99],
    ],
    176,
  )
  revolve(
    'SL mould seam',
    [
      [15.98, 11.12],
      [17.64, 11.12],
      [17.64, 11.71],
      [17.51, 11.93],
      [17.19, 12.02],
      [16.15, 12.02],
      [15.98, 11.88],
    ],
    176,
  )
}
const SLOT_X = 53.175,
  SLOT_Y = 52.5
function slot(x: number, y: number, r: number, extra = 0.675) {
  const s = new Path()
  s.moveTo(x - extra, y + r)
  s.lineTo(x + extra, y + r)
  s.absarc(x + extra, y, r, pi / 2, -pi / 2, true)
  s.lineTo(x - extra, y - r)
  s.absarc(x - extra, y, r, -pi / 2, -1.5 * pi, true)
  s.closePath()
  return s
}
function corners(callback: (x: number, y: number) => void) {
  for (const x of [-1, 1]) for (const y of [-1, 1]) callback(x * SLOT_X, y * SLOT_Y)
}
function core({ revolve, stamp, push }: FanTool, legacy = false) {
  const id = 'SL opaque frame',
    bevel = 0.12
  // The two side rails are real apertures, clear of the screw slots.
  // Separate keys keep their own mounted pose when the frame is inspected.
  const shell = legacy
    ? fillet(
        [
          [-59.88, -59.05],
          [-58.07, -60.88],
          [-56.85, -60.88],
          [-56.85, -58.44],
          [56.85, -58.44],
          [56.85, -60.88],
          [58.07, -60.88],
          [59.88, -59.05],
          [59.88, 59.05],
          [58.07, 60.88],
          [56.85, 60.88],
          [56.85, 58.44],
          [-56.85, 58.44],
          [-56.85, 60.88],
          [-58.07, 60.88],
          [-59.88, 59.05],
          [-59.88, 11.59],
          [-59.37, 11.41],
          [-59.37, -3.34],
          [-59.88, -3.52],
        ],
        0.16,
      )
    : fillet(
        [
          [-56.78, -58.44],
          [56.78, -58.44],
          [56.78, 58.44],
          [-56.78, 58.44],
        ],
        0.16,
      )
  shell.holes.push(circlePath(0, 0, 53.47))
  corners((x, y) => shell.holes.push(slot(x, y, 2.21)))
  stamp(id, shell, 0, 20.82, bevel, 0, 1, 26, legacy ? null : slideCaps)
  // Airway uses the photographed 101.94 mm throat with a broad filleted lip.
  revolve(
    id,
    [
      [53.94, -11.93],
      [54.77, -11.69],
      [54.97, -11.49],
      [54.97, -10.48],
      [53.64, -10.04],
      [53.64, 10.18],
      [54.96, 10.4],
      [54.96, 11.38],
      [54.86, 11.68],
      [54.5, 11.93],
      [53.73, 11.93],
      [52.91, 11.82],
      [52.19, 11.47],
      [51.57, 10.89],
      [51.15, 10.13],
      [50.97, 9.14],
      [50.97, -9.33],
      [51.06, -9.99],
      [51.39, -10.62],
      [51.93, -11.27],
      [52.91, -11.64],
    ],
    256,
  )
  // Octagonal cheek on each face, alongside the two recessed light guides.
  for (const z of [-11.04, 11.04]) {
    const flange = fillet(
      [
        [-59.69, 27.91],
        [-31.28, 56.28],
        [31.28, 56.28],
        [59.69, 27.91],
        [59.69, -27.91],
        [31.28, -56.28],
        [-31.28, -56.28],
        [-59.69, -27.91],
      ],
      0.86,
    )
    flange.holes.push(circlePath(0, 0, 54.39))
    stamp(id, flange, z, 1.51, 0.058, 0, 1, 34, legacy ? null : slideCaps)
  }
  if (legacy) {
    // Isolated gold lands visible on the -X slide. Six areas are measured
    // in the oblique pack view, with no electrical pinout deduced.
    stamp(
      'SL mould seam',
      fillet(
        [
          [-9.3, -3],
          [9.3, -3],
          [9.3, 11.23],
          [-9.3, 11.23],
        ],
        0.68,
      ),
      59.66,
      0.28,
      0.052,
      0,
      1,
      10,
      (g) => g.rotateY(-pi / 2),
    )
    for (let i = 0; i < 6; i++) {
      const x = (i - 2.5) * 2.54
      stamp(
        'hard contact',
        fillet(
          [
            [x - 0.733, -1.18],
            [x + 0.733, -1.18],
            [x + 0.733, 9.28],
            [x - 0.733, 9.28],
          ],
          0.169,
        ),
        59.861,
        0.115,
        0.022,
        0,
        1,
        4,
        (g) => g.rotateY(-pi / 2),
      )
    }
  } else {
    // Use the same receiver, latched pin height and land locations as the
    // removable keys on the 120 mm recipe. No electrical numbering is implied.
    slSlideGeometry((kind, g) =>
      push(
        kind === 'pin' || kind === 'land'
          ? 'hard contact'
          : kind === 'rim' || kind === 'rail'
            ? id
            : 'SL mould seam',
        g,
      ),
    )
  }
  // Two silver extrusion edges inset on the upper and lower faces.
  for (const z of [-10.13, 10.13])
    stamp(
      'SL brushed rim',
      fillet(
        [
          [-31.64, 58.66],
          [31.64, 58.66],
          [31.64, 60.77],
          [-31.64, 60.77],
        ],
        0.29,
      ),
      z,
      0.31,
      0.051,
      0,
      2,
    )
}
function pads({ stamp }: FanTool) {
  for (const z of [-11.49, 11.49]) {
    for (const sx of [1, -1]) {
      const triangle = fillet(
        (
          [
            [33.24, 60.56],
            [57.8, 60.56],
            [59.52, 58.78],
            [59.52, 32.42],
            [58.79, 31.97],
            [32.7, 58.21],
          ] satisfies XY[]
        ).map(([x, y]: [number, number]) => [sx * x, y]),
        0.51,
      )
      triangle.holes.push(slot(sx * SLOT_X, SLOT_Y, 3.848, 0.65))
      stamp('fan silicone', triangle, z, 2.02, 0.135, 0, 2, 20)
      const grommet = fillet(
        [
          [sx * 48.27, 52.5],
          [sx * 49.23, 54.67],
          [sx * 51.51, 56.14],
          [sx * 54.89, 56.14],
          [sx * 57.31, 54.66],
          [sx * 57.58, 52.5],
          [sx * 57.31, 50.34],
          [sx * 54.88, 48.86],
          [sx * 51.51, 48.86],
          [sx * 49.21, 50.33],
        ],
        1.25,
      )
      grommet.holes.push(slot(sx * SLOT_X, SLOT_Y, 2.166))
      stamp('SL mould seam', grommet, z - 0.21 * Math.sign(z), 1.584, 0.061, 0, 2, 18)
    }
  }
}
function guides({ stamp }: FanTool) {
  const v = fillet(
    [
      [-58.64, 31.19],
      [-32.02, 57.94],
      [32.02, 57.94],
      [58.64, 31.19],
      [57.75, 30.32],
      [31.49, 56.79],
      [-31.49, 56.79],
      [-57.75, 30.32],
    ],
    0.313,
  )
  for (const z of [11.31, -11.21]) {
    stamp('SL front guide', v, z, 1.37, 0.084, 0, 2, 12)
  }
}
const sideContour = (b = 0) => {
  const a = 54.1 + b,
    f = 42.26 + 0.4 * b,
    g = 39.45 + 0.4 * b,
    p = 5.52 + b,
    q = 8.13 + b
  return [
    [-a, -p],
    [-f, -p],
    [-g, -q],
    [g, -q],
    [f, -p],
    [a, -p],
    [a, p],
    [f, p],
    [g, q],
    [-g, q],
    [-f, p],
    [-a, p],
  ]
}
function mirrors({ stamp }: FanTool) {
  for (const s of [-1, 1]) {
    const plane = (name: string, shape: Shape, y: number, d: number, b = 0.055) => {
      stamp(name, shape, y, d, b, 0, 1, 10, (g) => g.rotateX((-s * pi) / 2).translate(0, 0, -0.143))
    }
    const cover = fillet(
      [
        [-56.48, -9.49],
        [56.48, -9.49],
        [56.48, 9.49],
        [-56.48, 9.49],
      ],
      0.37,
    )
    cover.holes.push(fillet(sideContour(0.395), 0.198, Path))
    plane('SL mould seam', cover, 59.869, 2.262, 0.064)
    // The two C-shaped facets are separate apertures on +Y and -Y. In
    // the unlit state only the lens and the perimeter trim are exposed.
    plane('SL internal mirror', fillet(sideContour(0.19), 0.224), 58.934, 0.177, 0.035)
    const channel = fillet(sideContour(0.19), 0.237)
    channel.holes.push(fillet(sideContour(-0.64), 0.137, Path))
    plane('SL side guide', channel, 59.641, 1.056, 0.041)
    plane('SL edge lens', fillet(sideContour(0.196), 0.202), 60.552, 0.46, 0.057)
  }
}

// The arm sweep was sampled on the mirrored rear elevation. Different
// angular widths describe the hub fillet and the narrow rim end.
const armCurve: [number, number, number][] = [
  [18.54, 49, 7.24],
  [20.67, 59.57, 8.13],
  [23, 72.56, 7.37],
  [26, 82.2, 6.28],
  [29, 89.5, 5.81],
  [32, 95.33, 5.46],
  [35, 100.02, 5.38],
  [38, 104, 5.12],
  [41, 107.37, 4.99],
  [44, 110.71, 4.84],
  [47, 113.71, 4.7],
  [50.7, 117.2, 4.1],
]
const rails = (offset: number, width: number) => {
  const path = (sign: number) =>
    armCurve.map(([r, a, w]: [number, number, number]) =>
      xy(pi - a * rad + (offset + (w * sign * width) / 2) / r, r),
    )
  return fillet([...path(1), ...path(-1).reverse()], 0.38)
}
function brace({ revolve, stamp }: FanTool) {
  const id = 'SL motor housing'
  revolve(
    id,
    [
      [0, -11.721],
      [18.92, -11.721],
      [19.26, -11.57],
      [19.72, -11.25],
      [19.91, -10.52],
      [19.91, -8.58],
      [19.33, -8.24],
      [0, -8.24],
    ],
    156,
  )
  revolve(
    'SL silver washer',
    [
      [16.69, -12.15],
      [17.05, -12.15],
      [18.48, -11.96],
      [18.76, -11.77],
      [18.76, -11.69],
      [16.64, -11.68],
      [16.64, -12.07],
    ],
    156,
  )
  stamp(id, rails(0, 1), -9.674, 2.72, 0.135, 0, 4, 8)
  stamp('SL opaque frame', rails(0.589, 0.61), -11.338, 0.732, 0.077, 0, 4, 8)
  // The curved wire shelf follows only the lower right arm in front view.
  stamp(id, rails(-4.41, 1.023), -9.16, 1.59, 0.082, -pi / 2, 1, 8)
  const clip = fillet(
    [
      [-2.26, -0.97],
      [6.41, -0.97],
      [6.41, 1.31],
      [-2.26, 1.31],
    ],
    0.24,
  )
  stamp('SL opaque frame', clip, -11.679, 0.86, 0.097, 0, 1, 8, (g) =>
    g.rotateZ(-0.55).translate(36.03, -18.32, 0),
  )
}
function badge({ revolve }: FanTool) {
  revolve(
    'fan label',
    [
      [0, -12.242],
      [16.11, -12.242],
      [16.31, -12.11],
      [16.31, -11.84],
      [0, -11.84],
    ],
    192,
  )
}
const pieces: Record<string, (tool: FanTool, form: RotorForm) => void> = {
  frame: (d) => core(d),
  impeller,
  brace,
  cushion: pads,
  hub: badge,
  'center-mirror': center,
  'frame-strips': guides,
  'side-mirrors': mirrors,
}
export const slSides: Record<string, 'front' | 'back'> = {
  frame: 'front',
  impeller: 'front',
  brace: 'back',
  cushion: 'back',
  hub: 'back',
  'center-mirror': 'front',
  'frame-strips': 'front',
  'side-mirrors': 'front',
}
for (const { id, y } of slKeys) {
  slSides[id] = 'back'
  pieces[id] = ({ push }) =>
    slKeyGeometry(y, (kind, g) => push(kind === 'key' ? 'SL opaque frame' : 'SL mould seam', g))
}
// Rebuilding an archived stock lock must reproduce its original GLB.
export async function buildSLFrameV1() {
  const d = dieTool(styles)
  core(d, true)
  return d.write()
}
export async function buildSL(role: string) {
  const d = dieTool(styles)
  const build = pieces[role]
  need(Object.hasOwn(pieces, role) && build, '没有对应的有线反叶结构')
  build(d, slForm)
  return faceAndPrint(await d.write(), { rear: slSides[role] === 'back', part: role, f: slForm })
}
