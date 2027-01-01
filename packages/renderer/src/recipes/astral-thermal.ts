import type { RecipeKit } from './types.ts'
import * as T from 'three'
import { surface as z, anchors, coolerZ } from './astral-pcb.ts'

export function astralThermal(k: RecipeKit, b: ReturnType<typeof import('./astral-pcb.ts').astralBoard>) {
  const { part, path, bore, rect, slab, ring, box, mat, copper, tube, steel, tin, black, row, settings } = k
  const sink = part('sink', 92),
    chamber = part('vapor', 48)
  chamber.userData.target = 26
  sink.userData.target = 1
  const plate = k.surface('brushed', '#353537'),
    fin = k.surface('pressedAl', '#222224', { angle: 90 }),
    fold = k.surface('pressedAl', '#363638'),
    metal = k.surface('blackAnodized')
  const pad = mat('#8896a4', 0.05, 0.86),
    pcm = mat('#989995', 0.25, 0.65)
  // A shallow contact land, corner collars and a separate backing platen.
  const spread = rect(121.83, 69.52, 88.71, 91.02, 5.49)
  for (const [x, y] of anchors) bore(spread, x, y, 2.41)
  slab(chamber, plate, spread, z + 2.34, 7.38, 0.41)
  const padMask = rect(121.83, 69.52, 87.9, 90.53, 5.39)
  for (const [x, y] of anchors) bore(padMask, x, y, 2.29)
  // Keep the die, GDDR7, power pads and screws on the board plane. Only
  // the steps leading up to the brazed pipe bed follow the front housing.
  slab(chamber, metal, padMask, z + 9.71, 4.08 + coolerZ, 0.33)
  for (const [x, y] of anchors) {
    ring(chamber, tin, x, y, z - 1.91, 1.17, 1.603, 5.98, 0.084).name = 'anchor-sleeve'
    ring(chamber, black, x, y, z + 0.123, 1.72, 2.23, 5.64, 0.088)
  }
  box(chamber, copper, 120.38, 69.95, z + 2.164, 29.45, 31.85, 0.222, 0.098)
  box(chamber, pcm, 120.38, 69.95, z + 2.034, 16.44, 25.74, 0.146, 0.042)
  for (const { x, y, w, h } of b.dram) box(chamber, pad, x, y, z + 1.15, w - 0.14, h - 0.16, 1.2, 0.29)
  // Two long thermal bridges register with the actual SiC654A rows.
  for (const [x, y, h] of [
    [44.974, 59.36, 105.57],
    [195.67, 74.32, 96.49],
  ] as const) {
    box(chamber, metal, x, y, z + 3.21, 7.01, h, 10.66 + coolerZ, 0.47)
    box(chamber, pad, x, y, z + 1.05, 6.55, h - 0.43, 2.184, 0.37)
  }
  // End caps on the near and far edge of the stack. Tubes begin in one
  // level at the cold plate and end in alternating rows at the far side.
  const y = (i: number) => 19.11 + i * 13.78
  const zo = coolerZ - 8.26,
    zt = (i: number) => coolerZ + (i % 2 ? -8.39 : 8.14)
  const across = (x: number, i: number) => {
    const v = Math.min(1, Math.max(0, (x - 199) / 46))
    return zo + (zt(i) - zo) * (v * v * (3 - 2 * v))
  }
  function finPack(start: number, stop: number, step: number, kind: number) {
    const positions: number[] = []
    for (let x = start; x < stop; x += step) positions.push(x)
    const each = (xs: number[], x: number) => {
      const bottom = coolerZ + (kind === 0 ? -12.78 : kind === 1 ? -12.73 : -13.09)
      const top = coolerZ + 16.15
      // Cross section is perpendicular to the pipes. All eight openings are
      // true holes through every lamination, including the transition pieces.
      const s = path([
        [bottom, 7.4],
        [bottom, 127.21],
        [bottom + 1.64, 129.31],
        [top - 1.51, 129.31],
        [top, 127.27],
        [top, 72.35],
        [top - 0.93, 72.35],
        [top - 0.93, 62.51],
        [top, 62.51],
        [top, 7.45],
        [top - 1.67, 5.61],
        [bottom + 1.77, 5.61],
      ])
      for (let j = 0; j < 8; j++) {
        const radius = kind === 1 && j % 2 === 0 ? 4.217 : 4.079
        const aperture = bore(s, across(x, j), y(j), radius)
        // On the rising portion account for the oblique intersection.
        if (kind === 1 && j % 2 === 0)
          (aperture.curves[0] as T.EllipseCurve).xRadius *= Math.hypot(
            1,
            across(x + 0.5, j) - across(x - 0.5, j),
          )
      }
      const thickness = 0.37
      const g = new T.ExtrudeGeometry(s, { depth: thickness, bevelEnabled: false, curveSegments: 10 })
      g.rotateY(-Math.PI / 2)
      const matrix = xs.map((u) => new T.Matrix4().makeTranslation(u + thickness / 2 - k.W / 2, k.H / 2, 0))
      k.instances(sink, fin, g, matrix, 'Punched fins ' + kind)
      for (const u of xs) {
        for (const v of [6.62, 128.24])
          row(sink, fold, u + 0.46, v, bottom + 1.74, step * 0.66, 0.37, top - bottom - 3.52, 'box')
        for (const v of [14.31, 120.26])
          row(sink, fold, u + 0.55, v, top - 0.31, step * 0.71, 4.18, 0.311, 'box')
      }
    }
    if (kind === 1) for (const x of positions) each([x], x)
    else each(positions, positions[0]!)
    return positions.length
  }
  settings.finPitches = [1.8, 1.4]
  settings.finCounts = [
    finPack(36.74, 199, 1.8, 0),
    finPack(199.72, 244.92, 1.8, 1),
    finPack(246.11, 344.82, 1.4, 2),
  ]
  settings.heatPipes = 8
  for (let i = 0; i < 8; i++) {
    // The lowest pipe ends behind the taller HDMI housing. Keep the
    // ferrule on the end plate and use the available compressed length.
    const short = i === 7
    const points = [
      short ? 34.9 : 31.65,
      36,
      61.4,
      118.6,
      172,
      192,
      198,
      ...Array.from({ length: 17 }, (_, n) => 200 + n * 2.75),
      247,
      251,
      278,
      318,
      343,
      349.17,
    ]
    tube(
      chamber,
      plate,
      points.map((x): [number, number, number] => [x, y(i), across(x, i)]),
      4,
      108,
    )
    // Turned end steps, braze fillet and compressed closure at each end.
    for (const [x, dir] of [
      [short ? 35.07 : 33.27, -1],
      [347.46, 1],
    ] as const) {
      const end = across(x, i)
      const stops: [number, number, number, T.Material][] =
        short && dir < 0
          ? [
              [0, 4.015, 0.65, fold],
              [0.43, 3.55, 0.47, plate],
              [0.86, 2.71, 0.45, metal],
              [1.16, 1.84, 0.34, plate],
            ]
          : [
              [0, 4.315, 1.63, fold],
              [1.51, 3.55, 1.69, plate],
              [2.86, 2.71, 1.35, metal],
              [3.93, 1.84, 1.07, plate],
            ]
      for (const [d, r, len, material] of stops) {
        const tip = k.cylinder(chamber, material, x + dir * d, y(i), end - len / 2, r, len, 36)
        tip.rotation.set(0, 0, Math.PI / 2)
      }
    }
  }
  for (const [x, kind] of [
    [35.36, 0],
    [345.71, 1],
  ] as const) {
    const s = rect(coolerZ + 1.68, 67.32, 30.04, 123.51, 1.09)
    for (let i = 0; i < 8; i++) bore(s, kind ? zt(i) : zo, y(i), 4.18)
    const q = slab(sink, metal, s, 0, 1.08, 0.076, x + 0.52, 0)
    q.rotation.y = -Math.PI / 2
    q.position.z = 0
  }
  // Crimped mounting rails bridge the stacks, flush in the fin relief.
  box(sink, metal, 187.09, 67.43, coolerZ + 15.24, 317.91, 9.23, 1.05, 0.29)
  for (const v of [8.845, 126.49])
    box(sink, plate, 187.09, v, coolerZ + 16.15, 318.39, v < 15 ? 4.625 : 5.54, 1.02, 0.31)
  for (const x of [87.44, 274.56])
    for (const v of [8.17, 126.49]) k.screw(sink, x, v, coolerZ + 17.13, 1.44, true, steel)
  return { sink, chamber }
}
