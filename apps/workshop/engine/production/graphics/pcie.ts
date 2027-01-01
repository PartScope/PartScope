import { triangle, sample, checked } from '../mesh.ts'
import type { Vector, XY } from '../../project-types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// PCI Express CEM Rev 5.0 v1.0 (2021-06-09), Table 6-1, Figs 6-5,
// 11-17, 11-18, 11-19, 11-22 and 11-23. This is an ADD-IN CARD edge.
// mm: the bracket end is x=0; y=0 is the insertion toe. +Z is side B.
// The host PCB continues from y=7, including its relief above the key.
// The 0.20 finished bore, 0.52 annulus OD and plating stack are choices,
// not PCB measurements. CEM fixes the alignment and clearances, not drill.
import { Path, Shape, CylinderGeometry } from 'three'
import { weld } from '@gltf-transform/functions'
import { io, readGLB } from '../../stock/shape.ts'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'

export const x16Footprint = 'PCIe-CEM-5.0-X16-164P-1.00-32GT-Edge'
export const x16Envelope = Object.freeze([84.3, 7, 1.57])
export const x16Origin = Object.freeze([-42.15, -3.5, 0])
const laneStarts = {
  B: [14, 19, 23, 27, 33, 37, 41, 45, 50, 54, 58, 62, 66, 70, 74, 78],
  A: [16, 21, 25, 29, 35, 39, 43, 47, 52, 56, 60, 64, 68, 72, 76, 80],
}
const signal: Record<'A' | 'B', Record<number, string>> = {
  A: {
    1: 'PRSNT1#',
    2: '+12V',
    3: '+12V',
    4: 'GND',
    5: 'JTAG2',
    6: 'JTAG3',
    7: 'JTAG4',
    8: 'JTAG5',
    9: '+3.3V',
    10: '+3.3V',
    11: 'PERST#',
    13: 'REFCLK+',
    14: 'REFCLK-',
    19: 'MFG',
    32: 'RSVD',
    33: 'RSVD',
    50: 'RSVD',
  },
  B: {
    1: '+12V',
    2: '+12V',
    3: '+12V',
    4: 'GND',
    5: 'SMBCLK',
    6: 'SMBDAT',
    7: 'GND',
    8: '+3.3V',
    9: 'JTAG1',
    10: '+3.3Vaux',
    11: 'WAKE#',
    12: 'CLKREQ#',
    17: 'PRSNT2#',
    30: 'PWRBRK#',
    31: 'PRSNT2#',
    48: 'PRSNT2#',
    81: 'PRSNT2#',
    82: 'RSVD',
  },
}
function pin(side: 'A' | 'B', n: number) {
  const x = n - 0.35 + (n > 11 ? 2 : 0)
  const lane = laneStarts[side].findIndex((first) => n === first || n === first + 1)
  const name =
    lane < 0
      ? signal[side][n] || 'GND'
      : (side === 'B' ? 'PET' : 'PER') + (laneStarts[side][lane] === n ? 'p' : 'n') + lane
  return { number: side + n, side, n, x, signal: name, lane: lane < 0 ? null : lane }
}
export const x16Pinout = Object.freeze(
  (['B', 'A'] as const).flatMap((face) =>
    Array.from({ length: 82 }, (_, i) => Object.freeze(pin(face, i + 1))),
  ),
)
const stack = {
  laminate: [[0.402, 0.231, 0.081], 0.025, 0.54],
  bevel: [[0.529, 0.361, 0.153], 0.03, 0.55],
  mask: [[0.011, 0.012, 0.015], 0.08, 0.39],
  via: [[0.548, 0.314, 0.098], 0.89, 0.316],
  frame: [[0.782, 0.456, 0.142], 0.89, 0.275],
  plate: [[0.871, 0.563, 0.192], 0.91, 0.236],
  copper: [[0.553, 0.222, 0.099], 0.82, 0.35],
} satisfies Record<string, SurfaceStyle>
const rad = Math.PI / 180,
  viaR = 0.26,
  bore = 0.1,
  south = 2.4 - viaR,
  north = 5.9
const columns = Array.from({ length: 70 }, (_, i) => 14.15 + i)
const centers = columns.flatMap((x): XY[] => [
  [x, south],
  [x, north],
])
const cross: [number, number, number, number][] = [
  [0, 3, 2, 1],
  [4, 5, 6, 7],
  [0, 1, 5, 4],
  [1, 2, 6, 5],
  [2, 3, 7, 6],
  [3, 0, 4, 7],
]
const PI = Math.PI
function contour<T extends Path>(
  s: T,
  x: number,
  y: number,
  r: number,
  start = 0,
  end = 2 * PI,
  n = 16,
  initial = false,
) {
  for (let k = 0; k <= n; k++) {
    const a = start + ((end - start) * k) / n
    const h = x + Math.cos(a) * r,
      v = y + Math.sin(a) * r
    if (k === 0 && initial) s.moveTo(h, v)
    else s.lineTo(h, v)
  }
  return s
}
function holes(s: Shape, points: XY[], r = bore) {
  for (const [x, y] of points) s.holes.push(contour(new Path(), x, y, r, 0, -2 * PI, 16, true))
  return s
}
function sheet(l: number, r: number, b: number, t: number) {
  const s = new Shape()
  s.moveTo(l, b)
  s.lineTo(r, b)
  s.lineTo(r, t)
  s.lineTo(l, t)
  s.closePath()
  return s
}
export async function pcieX16() {
  const { solid, poly, write, add } = solids()
  const block = (
    name: string,
    x1: number,
    x2: number,
    y1: number,
    y2: number,
    z1: number,
    z2: number,
    style: SurfaceStyle,
  ) => {
    const v = [z1, z2].flatMap((z) => [
      [x1, y1, z],
      [x2, y1, z],
      [x2, y2, z],
      [x1, y2, z],
    ])
    poly(name, v, cross, style)
  }
  // The edge shoulders are cut first and then skived, so all four 45-degree
  // plan corners follow the same 20-degree thickness bevel as the straight toe.
  const t = 0.75,
    g = 0.035,
    h = 1.3
  // Metal and laminate meet the sleeves at each drilled bore. Suppress
  // buried interfaces to avoid coplanar faces, preserving cut surfaces.
  const facesOrRim =
    (l: number, r: number, low: number, high: number, omitBottom = false) =>
    (face: Vector, a: ArrayLike<number>, n: ArrayLike<number>) => {
      const k = 3 * face[0]
      if (Math.abs(sample(n, k + 2)) > 0.999) return true
      const aligned = (axis: number, bound: number) =>
        face.every((i) => Math.abs(sample(a, 3 * i + axis) - bound) < 1e-4)
      return aligned(0, l) || aligned(0, r) || aligned(1, high) || (!omitBottom && aligned(1, low))
    }
  for (const [l, r] of [
    [0, 11.2],
    [13.1, 84.3],
  ] as const) {
    const section = (y: number) => {
      const z = t - (h - y) * Math.tan(20 * rad),
        ch = Math.max(0.5 - y, 0)
      return [
        [l + ch, y, -z],
        [l + ch, y, z],
        [r - ch, y, z],
        [r - ch, y, -z],
      ]
    }
    poly(
      'FR4 bevel',
      [...section(0), ...section(0.5)],
      cross.filter((_, i) => i !== 1),
      stack.bevel,
    )
    poly('FR4 bevel', [...section(0.5), ...section(h)], cross.slice(2), stack.bevel)
    const points = l > 0 ? centers : []
    // Annular plating spans the thickness, not just printed rings.
    solid(
      'FR4',
      holes(sheet(l, r, h, 7), points, 0.125),
      2 * t,
      0,
      stack.laminate,
      facesOrRim(l, r, h, 7, true),
    )
    for (const face of [-1, 1]) {
      block(
        'Mask',
        l,
        r,
        6.225,
        7,
        face * t - (face < 0 ? 0.018 : 0),
        face * t + (face > 0 ? 0.018 : 0),
        stack.mask,
      )
    }
  }
  for (const [x, y] of centers) {
    const sleeve = new CylinderGeometry(bore, bore, 2 * t, 16, 1, true).rotateX(PI / 2).translate(x, y, 0)
    const normals = sleeve.getAttribute('normal').array,
      indices = checked(sleeve.index).array
    for (let i = 0; i < normals.length; i++) normals[i] = -sample(normals, i)
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b] = triangle(indices, i)
      indices[i] = b
      indices[i + 1] = a
    }
    add('PTH copper', sleeve, stack.copper)
  }
  for (const side of ['A', 'B']) {
    const face = side === 'B' ? 1 : -1
    const zMin = face === 1 ? t : -t - g,
      zMax = face === 1 ? t + g : -t
    // Both deep shielding planes extend under the full finger field. The
    // nearest face is 0.56 mm below the underside of the contact conductor.
    solid(
      'Ground shield ' + side,
      holes(sheet(13.25, 84.15, 1.76, 6.96), centers, 0.125),
      0.018,
      face * 0.181,
      stack.copper,
      facesOrRim(13.25, 84.15, 1.76, 6.96),
    )
    solid(
      'South N-1 ' + side,
      holes(
        sheet(13.25, 84.15, 1.69, 2.4),
        columns.map((x) => [x, south]),
        0.125,
      ),
      0.018,
      face * 0.615,
      stack.copper,
      facesOrRim(13.25, 84.15, 1.69, 2.4),
    )
    const bus = (x1: number, x2: number, y: number, points: number[]) => {
      const s = contour(new Shape(), x1, y, viaR, PI / 2, PI * 1.5, 8, true)
      if (x2 > x1) contour(s, x2, y, viaR, -PI / 2, PI / 2, 8)
      else contour(s, x1, y, viaR, -PI / 2, PI / 2, 8)
      s.closePath()
      solid(
        'Ground I-bar',
        holes(
          s,
          points.map((x) => [x, y]),
        ),
        g,
        face * (t + g / 2),
        stack.frame,
      )
    }
    const used = new Set<number>()
    const pads = x16Pinout.filter((p) => p.side === side)
    for (const p of pads) {
      const { x, n, signal } = p
      block('Contact Au', x - 0.3, x + 0.3, 2.6, 5.6, zMin, zMax, stack.plate)
      if (n < 12 || signal !== 'GND') continue
      block('Ground I-bar', x - 0.28, x + 0.28, 2.4, 2.6, zMin, zMax, stack.frame)
      block('Ground I-bar', x - 0.28, x + 0.28, 5.6, north - viaR, zMin, zMax, stack.frame)
      // A pair of adjacent ground fingers shares a continuous crossbar.
      if (n > 12 && pads[n - 2]?.signal === 'GND') continue
      const last = pads[n]?.signal === 'GND' ? n + 1 : n
      const lo = n - 12,
        hi = last - 12
      const holes = columns.slice(Math.max(0, lo - 1), hi + 1)
      holes.forEach((v) => used.add(v))
      const l = n === 12 ? x - 0.04 : checked(holes[0])
      const r = last === 82 ? checked(pads[last - 1]).x + 0.04 : checked(holes.at(-1))
      for (const y of [south, north]) bus(l, r, y, holes)
    }
    for (const x of columns) if (!used.has(x)) for (const y of [south, north]) bus(x, x, y, [x])
  }
  const result = await write()
  need(
    result.size.every((v, i) => Math.abs(sample(x16Envelope, i) - v) < 1e-4),
    'CEM x16 外形异常',
    422,
    'GAUGE',
  )
  // Weld only identical position + normal tuples, keeping each crease.
  const { doc } = await readGLB(result.bytes)
  await doc.transform(weld())
  return { ...result, bytes: Buffer.from(await io().writeBinary(doc)) }
}
