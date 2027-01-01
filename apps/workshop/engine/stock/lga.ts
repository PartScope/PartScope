import { at } from '../coordinates.ts'
import type { StockMesh } from './shape.ts'
import { ExtrudeGeometry, Path, Shape } from 'three'
import { need } from '../util.ts'

// TE 2397198, sheets 4 (contact tips) and 5 (population). The terminal tails
// are displaced outwards relative to the tips. Values in mm; pin 1 at lower
// right. Masks are inclusive half-row spans starting at the centre seam.
// https://www.te.com/commerce/DocumentDelivery/DDEController?Action=srchrtrv&DocFormat=pdf&DocLang=English&DocNm=2397198&DocType=Customer+Drawing&PartCntxt=1-2397198-1
// Height of the insert, well shape and leaf profile are visual estimates.
// The machined bracket and the cap are separate members of the assembly.
function left(i: number) {
  if (i < 13)
    return i % 2
      ? [1, 37, 53, 63, 79, i === 1 ? 113 : 115]
      : [i === 0 ? 2 : 0, 36, 52, 62, 78, i === 0 ? 112 : 114]
  if (i >= 41)
    return [
      [3, 113],
      [6, 110],
      [5, 109],
      [6, 50, 64, 108],
    ][i - 41]
  return i % 2 ? [1, i >= 23 && i <= 33 ? 113 : 115] : [(i >= 26 && i <= 30) || i === 40 ? 2 : 0, 114]
}
function right(i: number) {
  if (i < 19)
    return i % 2
      ? [i === 1 ? 2 : 0, 36, 52, 62, 78, 114]
      : [i === 0 ? 3 : 1, 37, 53, 63, 79, i === 0 ? 113 : 115]
  if (i >= 40)
    return [
      [1, 113],
      [2, 112],
      [5, 109],
      [6, 110],
      [7, 53, 61, 109],
    ][i - 40]
  return i % 2 ? [0, 114] : [1, 115]
}
function e2() {
  const pins: { x: number; y: number; side: number }[] = []
  for (const side of [-1, 1])
    for (let i = 0; i < 45; i++) {
      const rows = (side < 0 ? left : right)(i)
      need(rows, 'Unknown contact row')
      for (let k = 0; k < rows.length; k += 2)
        for (let row = at(rows, k); row <= at(rows, k + 1); row += 2) {
          pins.push({
            x: side * (0.767891 + 0.81389 * i),
            y: (side < 0 ? 26.92425 : 27.11425) - row * 0.4699,
            side,
          })
        }
    }
  return {
    pins,
    windows: [
      [2.44146, 6.108, 25.61, 4.622],
      [2.44146, -6.109, 25.61, 4.622],
    ] as const,
  }
}
export const inserts: Record<
  string,
  {
    title: string
    w: number
    h: number
    d: number
    tip: number
    pitch: number
    count: number
    create: typeof e2
  }
> = {
  'LGA4710-2': {
    title: 'LGA4710-2 · E2 双窗针床',
    w: 78.6,
    h: 58,
    d: 3.45,
    tip: 0.45,
    pitch: 0.81389,
    count: 4710,
    create: e2,
  },
}
export function pinPattern(format: string) {
  const rule = inserts[format]
  need(rule, 'Unknown socket format')
  const data = rule.create()
  need(data.pins.length === rule.count, '针床阵列与公称触点数不同')
  return { ...rule, ...data }
}
function contour<T extends Path>(C: new () => T, cx: number, cy: number, w: number, h: number, r: number) {
  const a = new C(),
    l = cx - w / 2,
    b = cy - h / 2,
    t = cy + h / 2,
    f = cx + w / 2
  a.moveTo(l + r, b)
  a.lineTo(f - r, b)
  a.quadraticCurveTo(f, b, f, b + r)
  a.lineTo(f, t - r)
  a.quadraticCurveTo(f, t, f - r, t)
  a.lineTo(l + r, t)
  a.quadraticCurveTo(l, t, l, t - r)
  a.lineTo(l, b + r)
  a.quadraticCurveTo(l, b, l + r, b)
  return a
}
// Rounded rectangular sections follow the folded spring. Each tip and its
// folded root form a single indexed island. Flat rectangular pads can't
// reproduce the opposed glints across the seam, even in a distant view.
function spring(m: StockMesh, x: number, y: number, side: number, z: number, height: number) {
  const sections: [number, number, number, number][] = [
    [0.566, -0.22, 0.17, 0.17],
    [0.555, 0.04, 0.164, 0.14],
    [0.472, 0.24, 0.145, 0.084],
    [0.255, 0.54, 0.12, 0.073],
    [0.085, 0.87, 0.112, 0.068],
    [0.018, 0.94, 0.108, 0.065],
    [-0.047, 0.86, 0.092, 0.059],
    [-0.096, 0.68, 0.068, 0.048],
  ]
  const p: number[] = [],
    n: number[] = [],
    tri: number[] = [],
    K = 6
  for (const [i, section] of sections.entries()) {
    const [dx, dz, w, t] = section
    const a = sections[i - 1] ?? section,
      b = sections[i + 1] ?? section
    const vx = b[0] - a[0],
      vz = (b[1] - a[1]) * height,
      inv = 1 / Math.hypot(vx, vz)
    const nx = vz * inv,
      nz = -vx * inv
    for (let k = 0; k < K; k++) {
      const phi = (2 * Math.PI * k) / K,
        u = Math.sin(phi),
        v = Math.cos(phi)
      p.push(x + side * (dx + (nx * v * t) / 2), y + side * w * u * 0.5, z + height * dz + (nz * v * t) / 2)
      n.push(side * nx * v, side * u, nz * v)
      if (i) {
        const q = i * K + k,
          r = i * K + ((k + 1) % K)
        tri.push(q - K, r - K, r, q - K, r, q)
      }
    }
  }
  const last = (sections.length - 1) * K
  for (let j = 1; j < K - 1; j++) tri.push(0, j + 1, j, last, last + j, last + j + 1)
  m.add('gold', p, n, tri)
}
export function insertMesh(
  format: string,
  m: StockMesh,
  solid: (key: string, g: import('three').BufferGeometry, x: number, y: number, z: number) => void,
) {
  const { w, h, d, tip, pins, windows } = pinPattern(format),
    z = d - tip
  const face = contour(Shape, 0, 0, w - 0.12, h - 0.12, 0.7)
  for (const [x, y, a, b] of windows) face.holes.push(contour(Path, x, y, a + 0.12, b + 0.12, 0.34))
  const base = new ExtrudeGeometry(face, {
    depth: z - 0.12,
    steps: 1,
    curveSegments: 4,
    bevelThickness: 0.06,
    bevelSize: 0.06,
    bevelSegments: 2,
  })
  solid('polymer', base, 0, 0, 0.06)
  for (const { x, y, side } of pins) {
    const root = x + side * 0.52
    // The land is dark around the stamped terminal, with a narrow chamfer.
    const offsets: [number, number][] = [
      [-0.24, -0.18],
      [-0.16, -0.28],
      [0.23, -0.28],
      [0.23, 0.16],
      [0.14, 0.28],
      [-0.24, 0.28],
    ]
    const well = offsets.flatMap(([dx, dy]: [number, number]) => [root + side * dx, y + side * dy, z + 0.004])
    m.add(
      'cavity',
      well,
      offsets.flatMap(() => [0, 0, 1]),
      [0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 5],
      [[0.003, 0.003, 0.004], 0.01, 0.67],
    )
    spring(m, x, y, side, z, tip)
  }
}
