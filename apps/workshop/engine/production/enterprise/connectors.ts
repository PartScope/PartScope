import type { XY } from '../../project-types.ts'
import type { Solids, SolidInput } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// Device ends only. All dimensions are mm in keyed-face local coordinates.
// The mating tip is x=0, the photo Y axis points down. The physical assembly
// flips Y and Z together to mount an SFF-8639 / SATA plug on the underside.
import { solids } from '../solids.ts'
import { need } from '../../util.ts'

const core: SurfaceStyle = [[0.181, 0.114, 0.048], 0.13, 0.54]
const mask: SurfaceStyle = [[0.012, 0.04, 0.038], 0.1, 0.4]
const dark: SurfaceStyle = [[0.011, 0.013, 0.018], 0.05, 0.46]
const gold: SurfaceStyle = [[0.9, 0.552, 0.166], 0.93, 0.214]
function sweep(
  s: Solids,
  name: string,
  style: SurfaceStyle,
  levels: [[number, XY[]], ...[number, XY[]][]],
  capStart = true,
  capEnd = true,
) {
  // Sections proceed left-to-right. A +Y,+Z profile in image space winds
  // toward -X in object space. The first and last caps are convex.
  const n = levels[0][1].length,
    idx = Array.from({ length: n }, (_, j) => j)
  const v = levels.flatMap(([x, section]) => section.map(([y, z]) => [x, -y, z]))
  const faces = capStart ? [idx] : []
  for (let i = 0; i < v.length - n; i += n)
    for (let j = 0; j < n; j++) {
      const a = i + j,
        b = i + ((j + 1) % n)
      faces.push([a, a + n, b + n, b])
    }
  if (capEnd) faces.push(idx.map((j) => v.length - 1 - j))
  s.poly(name, v, faces, style)
}
const yz = (a: number, b: number, c: number, d: number): XY[] => [
  [a, c],
  [b, c],
  [b, d],
  [a, d],
]
function pad(
  s: Solids,
  y: number,
  width: number,
  face: number,
  z: number,
  height: number,
  start: number,
  end: number,
  bevel: number,
) {
  const a = y - width / 2,
    b = y + width / 2,
    back = z - face * height
  const section = (t: number, dy: number) => yz(a + dy, b - dy, Math.min(back, t), Math.max(back, t))
  const full = section(z, 0),
    tip = section(z - face * bevel, bevel)
  sweep(s, 'gold', gold, [
    [start, tip],
    [start + bevel, full],
    [end - bevel, full],
    [end, tip],
  ])
}

// SFF-TA-1002 1.6a, figures 5-35, 5-36, 5-40. SFF-TA-1009 4.1a
// table 5-3 assigns levels to the pads. No imaginary "M-key" in a 1C.
export async function edge1C() {
  const s = solids(),
    end = 0.75 - 0.62 * Math.tan(Math.PI / 6)
  const base = yz(-9.24, 9.24, -0.75, 0.75),
    lip = yz(-9.11, 9.11, -0.75, 0.75)
  sweep(
    s,
    'FR-4',
    core,
    [
      [-7.5, base],
      [-0.75, base],
      [-0.62, lip],
    ],
    true,
    false,
  )
  sweep(
    s,
    'edge chamfer',
    core,
    [
      [-0.62, lip],
      [0, yz(-8.49, 8.49, -end, end)],
    ],
    false,
  )
  for (const face of [1, -1]) {
    s.rect('solder resist', -5.31, 0, 0.757 * face, 4.38, 18.48, 0.014, 0.005, mask)
    for (let i = 1; i <= 28; i++) {
      const early = (face === 1 && i <= 6) || (i >= 13 && (i - 13) % 3 === 0)
      pad(s, -8.015 + (i - 1) * 0.6, 0.38, face, 0.785 * face, 0.035, -3, early ? -0.88 : -1.28, 0.01)
    }
  }
  return s.write()
}

// C-guide lips and core are separate surfaces. Their openings remain clear
// through the insertion path. These are mating subassemblies, not a claim
// about solder-tail geometry or the exact housing vendor inside a drive.
function guides(s: Solids) {
  s.rect('LCP shoulder', -6, 0, 0, 2.2, 42.73, 5.05, 0.105, dark)
  for (const k of [-1, 1]) {
    s.rect('LCP guides', -2.45, k * 20.965, 0, 4.9, 0.8, 5.05, 0.07, dark)
    for (const t of [-1, 1]) {
      s.rect('LCP guides', -2.45, k * 19.81, t * 2.125, 4.9, 1.65, 0.8, 0.065, dark)
      s.rect('LCP guides', -2.45, k * 19.135, t * 1.385, 4.9, 0.3, 0.71, 0.055, dark)
    }
  }
}
function tongue(s: Solids, a: number, b: number, floor: number, top: number, bevel = 0.3) {
  const base = yz(a, b, floor, top)
  sweep(s, 'LCP blade', dark, [
    [-4.9, base],
    [-bevel, base],
    [0, yz(a + bevel, b - bevel, floor + bevel, top - bevel)],
  ])
}
function sharedContacts(s: Solids) {
  // Mating lengths are measured from Datum C, never from the rear of the
  // component. 0.08 mm proud of the insulator, 0.84 mm stamped width.
  for (let j = 1; j <= 15; j++)
    pad(
      s,
      1.905 - (j - 1) * 1.27,
      0.84,
      1,
      0.65,
      0.08,
      -4.9,
      [3, 4, 5, 6, 7, 10, 12, 13].includes(j) ? -0.5 : -1,
      0.026,
    )
  for (let j = 1; j <= 7; j++)
    pad(s, 15.875 - (j - 1) * 1.27, 0.84, 1, 0.65, 0.08, -4.9, j % 3 === 1 ? -0.5 : -1, 0.026)
}
// SFF-TA-8639 2.2, figures 5-1..5-4 and 6-1, table 6-1. The second
// face is not a mirrored copy: its 40 contacts use 0.80 mm throughout.
export async function sff8639() {
  const s = solids()
  guides(s)
  tongue(s, -16.715, 16.715, -0.5, 0.57)
  const rib = yz(2.655, 7.505, 0.57, 1.59)
  sweep(s, 'LCP key', dark, [
    [-4.9, rib],
    [-0.4, rib],
    [0, yz(3.055, 7.105, 0.23, 1.19)],
  ])
  sharedContacts(s)
  for (let i = 0; i < 6; i++) pad(s, 3.08 + i * 0.8, 0.45, 1, 1.67, 0.08, -4.9, -1, 0.022)
  const long = new Set([
    'E9',
    'E12',
    'E15',
    'S8',
    'S11',
    'S14',
    'S16',
    'S19',
    'S22',
    'S25',
    'S28',
    'E19',
    'E22',
  ])
  for (let i = 0; i < 40; i++) {
    const id = i < 9 ? 'E' + (25 - i) : i < 30 ? 'S' + (37 - i) : 'E' + (46 - i)
    pad(s, -15.72 + i * 0.8, 0.45, -1, -0.58, 0.08, -4.9, long.has(id) ? -0.5 : -1, 0.022)
  }
  return s.write()
}
// FIT LD1122F-S07L6 sheet 1. Only the standard 7+15 device interface.
// In particular, no centre bridge and no conductor on the reverse face.
export async function sata22() {
  const s = solids()
  guides(s)
  tongue(s, -16.695, 3.875, -0.58, 0.57)
  tongue(s, 6.285, 16.695, -0.58, 0.57)
  for (const [a, b] of [
    [2.725, 3.875],
    [6.285, 7.435],
  ] as const) {
    const key = yz(a, b, 0.57, 1.67)
    sweep(s, 'LCP keys', dark, [
      [-4.9, key],
      [-0.3, key],
      [0, yz(a + 0.3, b - 0.3, 0.27, 1.37)],
    ])
  }
  sharedContacts(s)
  return s.write()
}
const plugs: Record<string, { pins: number; pitch: number; make: typeof edge1C }> = {
  'sff-ta-1002-1c': { pins: 56, pitch: 0.6, make: edge1C },
  'sff-8639': { pins: 68, pitch: 1.27, make: sff8639 },
  'sata-22': { pins: 22, pitch: 1.27, make: sata22 },
}
export async function connector({ ctx, f, p }: Omit<SolidInput, 'lib'>) {
  const spec = plugs[p.design],
    g = ctx.plan.gauges.find((t) => t.type === p.design && ctx.parts.get(t.owner)?.family === f.id)
  need(spec && g && g.contacts === spec.pins && g.pitch === spec.pitch, '设备端接口的独立量规或规格不符')
  need(
    f.scope === 'common' &&
      ['contact', 'socket'].includes(f.kind) &&
      f.group === 'connector' &&
      f.pins === spec.pins &&
      f.pitch === spec.pitch,
    '设备端接口必须是公用库中针数与节距相符的连接器',
  )
  need(!p.enterprise, '标准连接器不接受外壳或用户自定义形状参数')
  return spec.make()
}
