import { sample, checked } from '../mesh.ts'
import type { XY } from '../../project-types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// 12V-2x6 H++ *board* header with integral square contact beams. Mating
// geometry is from Intel 613768 rev 2.11, Figs 5-7 ... 5-10 and Table 5-10.
// The PCB entry is a reverse DIP footprint, not a rotation of the normal
// header's tails. The shell behind the pin field is a visual reconstruction.
import { ExtrudeGeometry, Shape, Path } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { solids } from '../solids.ts'
import { need } from '../../util.ts'
import { weld } from '@gltf-transform/functions'
import { io, readGLB } from '../../stock/shape.ts'
import { headerSize } from './power-profile.ts'

const fills: Record<string, SurfaceStyle> = {
  polymer: [[0.013, 0.014, 0.017], 0.015, 0.486],
  pin: [[0.801, 0.783, 0.736], 0.932, 0.251],
  nickel: [[0.548, 0.552, 0.543], 0.873, 0.377],
  steel: [[0.435, 0.449, 0.464], 0.914, 0.329],
}
const pi = Math.PI
function profile(points: XY[], outer: true): Shape
function profile(points: XY[], outer?: false): Path
function profile(points: XY[], outer = false) {
  const p = outer ? new Shape() : new Path()
  p.moveTo(...checked(points[0]))
  for (const pt of points.slice(1)) p.lineTo(...pt)
  p.closePath()
  return p
}
// In the face-on view (+Y looking into the socket), the visible left side
// is +X on the motherboard. Pins 1 and S1 sit at that end of this reverse
// connector. Pin 9 is the only unkeyed POWER cavity.
export const reverseTerminals = Object.freeze([
  ...Array.from({ length: 12 }, (_, i) => {
    const n = i + 1
    return Object.freeze({
      name: String(n),
      signal: n <= 6 ? '+12V' : 'COM',
      x: 7.5 - 3 * (i % 6),
      z: n <= 6 ? 6.4 : 3.4,
      key: n === 9 ? 0 : n === 2 || n === 8 ? -1 : 1,
      tail: n <= 6 ? 3 : 0,
      bar: 0.64,
    })
  }),
  ...Array.from({ length: 4 }, (_, i) =>
    Object.freeze({ name: 'S' + (i + 1), x: 3 - 2 * i, z: 8.85, key: null, tail: 5.64, bar: 0.3 }),
  ),
])
function keyedHole({ x, z, key }: (typeof reverseTerminals)[number]) {
  const r = 1.27,
    c = 0.65
  const p: XY[] = [
    [-r, -r],
    [r, -r],
  ]
  if (key === 1) p.push([r, r - c], [r - c, r])
  else p.push([r, r])
  if (key === -1) p.push([-r + c, r], [-r, r - c])
  else p.push([-r, r])
  return profile(p.map(([u, v]: [number, number]) => [x + u, z + v]))
}
export async function power12v2x6(version: string) {
  need(['covered', 'open'].includes(version), '须指定反向 12V-2x6 的实物外壳版型', 422, 'GAUGE')
  const { add, poly, write } = solids()
  // s measures distance from the connector mouth. Its reference surface is
  // 10 mm in front of the near-row holes. The first drill row is at Y=0.
  const front = (s: Shape, d: number, r: number, _name = 'polymer') => {
    const geo = new ExtrudeGeometry(s, {
      depth: d - 2 * r,
      steps: 1,
      curveSegments: 12,
      bevelEnabled: r > 0,
      bevelSize: r,
      bevelOffset: -r,
      bevelThickness: r,
      bevelSegments: 3,
    })
    return geo.rotateX(pi / 2)
  }
  const face = (shape: Shape, s: number, d: number, r = 0.045, name = 'polymer') =>
    add(name, front(shape, d, r).translate(0, 10 - s - r, 0), fills[name])
  const block = (
    x: number,
    s: number,
    z: number,
    w: number,
    d: number,
    h: number,
    r = 0.06,
    name = 'polymer',
  ) =>
    add(
      name,
      new RoundedBoxGeometry(w, d, h, 2, Math.min(w, d, h, r * 2) / 2).translate(x, 10 - s, z),
      fills[name],
    )
  const shell = profile(
    [
      [-9.425, 0],
      [-4.3, 0],
      [-4.3, 1.5],
      [4.3, 1.5],
      [4.3, 0],
      [9.425, 0],
      [9.425, 11.25],
      [-9.425, 11.25],
    ],
    true,
  )
  for (const p of reverseTerminals.slice(0, 12)) shell.holes.push(keyedHole(p))
  // The four auxiliary contacts share one recessed slot, 9.40 by 1.75.
  shell.holes.push(
    profile([
      [-4.7, 8.275],
      [4.7, 8.275],
      [4.7, 10.025],
      [-4.7, 10.025],
    ]),
  )
  face(shell, 0, 6.6, 0.037)
  block(0, (4.45 + 6.6) / 2, 9.15, 9.4, 6.6 - 4.45, 1.75, 0.015)
  // End wall in the receptacle. The sidewalls carry the two anchoring tabs.
  block(0, 7.16, 5.625, 18.85, 1.12, 11.25, 0.045)
  for (const sign of [-1, 1]) {
    block(sign * 8.956, 9.98, 5.225, 0.938, 4.52, 10.45, 0.071)
    block(sign * 6.7, 5.7, 0.72, 1.33, 2.94, 1.44, 0.083)
    const u = sign * 6.7
    // Through-board retention blade with a narrowed end, seated in an obround.
    const tab: [number, number][] = [
      [-0.865, 0.45],
      [-0.865, -2.22],
      [-0.61, -2.61],
      [0.61, -2.61],
      [0.865, -2.22],
      [0.865, 0.45],
    ]
    const vertices = [u - 0.159, u + 0.159].flatMap((x) =>
      tab.map(([v, z]: [number, number]) => [x, 4.32 + v, z]),
    )
    const faces = [
      [5, 4, 3, 2, 1, 0],
      [6, 7, 8, 9, 10, 11],
    ]
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6
      faces.push([i, j, j + 6, i + 6])
    }
    poly('steel', vertices, faces, fills.steel)
  }
  // Centred locking wedge below the card-facing row. Its flank is visible in
  // the U opening and is independent of the signal receptacle at the top.
  const latch: [number, number][] = [
    [0.41, 1.5],
    [2.08, 0.1],
    [2.95, 0.1],
    [2.95, 1.14],
    [3.11, 1.39],
    [3.31, 1.5],
  ]
  const verts = [-0.7, 0.7].flatMap((x) => latch.map(([s, z]: [number, number]) => [x, 10 - s, z]))
  const faces = [
    [0, 1, 2, 3, 4, 5],
    [11, 10, 9, 8, 7, 6],
  ]
  for (let i = 0; i < 6; i++) {
    const j = (i + 1) % 6
    faces.push([i, i + 6, j + 6, j])
  }
  poly('polymer', verts, faces, fills.polymer)
  if (version === 'covered') {
    // Solid hood and central overhang seen on the J6 sample.
    block(0, 9.98, 10.85, 18.85, 4.52, 0.8, 0.074)
    block(0, 13.55, 10.85, 9.14, 2.64, 0.8, 0.064)
    for (const sign of [-1, 1]) block(sign * 4.318, 13.55, 9.4, 0.504, 2.64, 2.1, 0.046)
  } else {
    // The rear of the WATERFORCE sample exposes the folded conductors.
    for (const sign of [-1, 1]) block(sign * 8.956, 9.98, 10.85, 0.938, 4.52, 0.8, 0.04)
  }
  // Continuous square section conductors. Each end is chamfered in both
  // axes. A curved elbow joins the mating leg to its own solder tail.
  const construct = ({ x, z, bar, tail }: (typeof reverseTerminals)[number]) => {
    const aux = bar < 0.5,
      r = aux ? 0.46 : 0.82
    const h = bar / 2,
      start = aux ? 1.7 : 2.15,
      root = aux ? 4.45 : 6.6,
      tip = aux ? 2.0 : 2.75
    const socket = 10 + tail
    const segment = (name: string, rings: [number, number, number, number][]) => {
      const vertices = rings.flatMap(([s, v, a, b]: [number, number, number, number]) =>
        (
          [
            [-b, -b],
            [b, -b],
            [b, b],
            [-b, b],
          ] as const
        ).map(([u, w]) => [x + u, 10 - s - w * Math.sin(a), v + w * Math.cos(a)]),
      )
      const l = vertices.length - 4
      const faces = [
        [3, 2, 1, 0],
        [l, l + 1, l + 2, l + 3],
      ]
      for (let j = 0; j < l; j += 4)
        for (let i = 0; i < 4; i++) {
          const a = j + i,
            b = j + ((i + 1) % 4)
          faces.push([a, b, b + 4, a + 4])
        }
      poly(name, vertices, faces, fills[name])
    }
    segment('pin', [
      [start, z, 0, h * 0.56],
      [tip, z, 0, h],
      [root, z, 0, h],
    ])
    const path: [number, number, number, number][] = [[root, z, 0, h]]
    for (let j = 0; j <= 10; j++) {
      const a = (j * pi) / 20
      path.push([socket - r + r * Math.sin(a), z - r + r * Math.cos(a), a, h])
    }
    path.push([socket, -2.61, pi / 2, h], [socket, -3.18, pi / 2, h * 0.57])
    segment('nickel', path)
  }
  reverseTerminals.forEach(construct)
  const body = await write()
  need(
    body.size.every((v, i) => Math.abs(sample(headerSize, i) - v) < 0.0002),
    '12V-2x6 总尺寸偏差 ' + body.size,
    422,
    'GAUGE',
  )
  const { doc } = await readGLB(body.bytes)
  await doc.transform(weld())
  return { ...body, bytes: Buffer.from(await io().writeBinary(doc)) }
}
