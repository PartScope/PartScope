// Reusable 1851 mechanical mating interface. Based on the form tooling used for
// the XTREME fixture. The caller must provide its own mounting and orientation,
// evidence, measured contact field and material palette. No board geometry,
// package internals or board-side component placements are part of this tool.
import type { Body, Drawing } from '../pcb/solids.ts'
import type { Palette } from '../pcb/surfaces.ts'
import type { XY, Vector } from '../engine/project-types.ts'
import { at, mapVector } from '../engine/coordinates.ts'

type SocketPart = Parameters<Drawing['create']> extends [string, ...infer Rest] ? Rest : never
interface SocketInput {
  solid: Drawing
  material: Palette['material']
  middle: XY
  rotation: number
  anchor: XY[]
  span: XY[][]
  info: Record<'ILM_BASE' | 'ILM' | 'ILM_LEVER' | 'LGA1851', SocketPart>
}
export function buildSocket({ solid, material, info, middle, rotation, anchor, span }: SocketInput) {
  const { create, unit, arc, rect, plane, left } = solid
  const signs = [-1, 1]
  const axes: { lever: XY; plate: XY } = { lever: [-35.59, 4.55], plate: [34.12, 4.05] }
  const s2 = [-1, 1]
  const c = () => plane(...middle, 0, rotation)
  function bearing(body: Body, x: number, [y, z]: XY, length: number, od: number, id: number, mat = 'ilm') {
    body.at(left(x + length / 2, y, z), () =>
      body.plate(mat, arc(0, 0, od, 38), 0, length, 0.076, [arc(0, 0, id, 38)]),
    )
  }
  function buildILM(anchor: XY[]) {
    material('ilm', 'dedbda', 0.9, 0.228, { detail: 'brushed', repeat: 9, strength: 0.138 })
    material('stamped', 'cfccca', 0.864, 0.288, { detail: 'brushed', repeat: 16, strength: 0.183 })
    material('satinSteel', 'a6a5a2', 0.932, 0.17, { detail: 'brushed', repeat: 8, strength: 0.134 })
    const base = create('ILM_BASE', ...info.ILM_BASE)
    base.at(c(), () => {
      const under = [rect(0, -0.1, 43.43, 50.41, 1.39, 6), ...anchor.map(([x, y]) => arc(x, y, 1.788, 24))]
      const shoe = rect(0, 0, 49.52, 69.35, 3.61, 6)
      // Central relief below the tongue, visible between the folded ears.
      shoe.splice(
        7,
        0,
        [2.492, 34.675],
        [2.111, 34.27],
        [2.111, 31.506],
        [1.589, 30.991],
        [-1.589, 30.991],
        [-2.111, 31.506],
        [-2.111, 34.27],
        [-2.492, 34.675],
      )
      base.plate('satinSteel', shoe, 0.168, 1.788, 0.21, under)
      for (const [x, y] of anchor) {
        base.cyl('nickel', x, y, 1.936, 3.247, 0.718, 30, 0.16, 1.294)
        base.cyl('ilm', x, y, 2.602, 3.214, 0.628, 30, 0.145, 1.294)
        base.screw(x, y, 3.145, 2.913, 1.899, 'ilm', 'hex', 0.37)
      }
      // The lower hinge pin sits between the screw flanges. The two
      // independent rolled knuckles on the moving frame wrap around it.
      base.tube(
        'satinSteel',
        [
          [-23.92, 34.12, 4.05],
          [23.92, 34.12, 4.05],
        ],
        1.04,
        22,
      )
      for (const sign of s2) {
        bearing(base, sign * 20.04, axes.plate, 5.05, 1.754, 1.068)
        base.box('satinSteel', sign * 20.04, 33.84, 1.684, 5.084, 1.992, 0.981, 0.231)
        bearing(base, sign * 11.713, axes.lever, 3.299, 2.037, 1.251)
        base.box('stamped', sign * 11.713, -34.335, 1.754, 3.087, 3.861, 1.216, 0.192)
      }
      // The narrow lip catches the wire when the lever is lowered.
      base.box('nickel', 24.181, 26.357, 1.944, 1.505, 2.44, 4.211, 0.22)
      base.box('ilm', 25.164, 26.357, 5.811, 3.521, 2.535, 1.027, 0.295)
      base.tube(
        'satinSteel',
        [
          [-24.221, -26.12, 2.038],
          [-25.86, -29.13, 3.278],
          [-26.232, -31.77, 4.49],
          [-26.182, -35.39, 5.027],
        ],
        0.784,
        14,
      )
    })
    frame()
    lever()
  }
  function frame() {
    const p = create('ILM', ...info.ILM)
    p.at(c(), () => {
      const rim: [number, number][] = [
        [-23.574, -25.281],
        [-20.7, -25.624],
        [-18.25, -26.73],
        [-16.25, -26.43],
        [-14.504, -26.53],
        [-13.671, -27.401],
        [-12.325, -27.931],
        [-7.191, -27.931],
        [-5.849, -29.521],
        [-4.53, -31.895],
        [4.53, -31.895],
        [5.849, -29.521],
        [7.191, -27.931],
        [12.325, -27.931],
        [13.671, -27.401],
        [14.504, -26.53],
        [16.25, -26.43],
        [18.25, -26.73],
        [20.7, -25.624],
        [23.574, -25.281],
        [23.574, 24.018],
        [21.72, 24.018],
        [19.921, 24.74],
        [18.103, 25.367],
        [16.802, 26.624],
        [16.112, 28.242],
        [15.37, 31.04],
        [9.06, 31.04],
        [8.336, 28.131],
        [6.791, 27.521],
        [2.411, 27.521],
        [1.259, 29.212],
        [-1.259, 29.212],
        [-2.411, 27.521],
        [-6.791, 27.521],
        [-8.336, 28.131],
        [-9.06, 31.04],
        [-15.37, 31.04],
        [-16.112, 28.242],
        [-16.802, 26.624],
        [-18.103, 25.367],
        [-19.921, 24.74],
        [-21.72, 24.018],
        [-23.574, 24.018],
      ]
      const opening: [number, number][] = [
        [-13.68, -22.984],
        [13.68, -22.984],
        [15.491, -22.494],
        [17.07, -21.427],
        [18.049, -20.22],
        [18.517, -18.536],
        [18.517, -13.156],
        [19.62, -11.807],
        [20.107, -10.104],
        [20.107, -6.27],
        [19.272, -4.972],
        [17.524, -4.056],
        [16.036, -3.67],
        [15.531, -2.372],
        [15.531, 2.372],
        [16.036, 3.67],
        [17.524, 4.056],
        [19.272, 4.972],
        [20.107, 6.27],
        [20.107, 10.104],
        [19.62, 11.807],
        [18.517, 13.156],
        [18.517, 17.705],
        [18.24, 19.246],
        [17.121, 20.672],
        [15.928, 21.345],
        [13.756, 21.774],
        [-13.756, 21.774],
        [-15.928, 21.345],
        [-17.121, 20.672],
        [-18.24, 19.246],
        [-18.517, 17.705],
        [-18.517, 13.156],
        [-19.62, 11.807],
        [-20.107, 10.104],
        [-20.107, 6.27],
        [-19.272, 4.972],
        [-17.524, 4.056],
        [-16.036, 3.67],
        [-15.531, 2.372],
        [-15.531, -2.372],
        [-16.036, -3.67],
        [-17.524, -4.056],
        [-19.272, -4.972],
        [-20.107, -6.27],
        [-20.107, -10.104],
        [-19.62, -11.807],
        [-18.517, -13.156],
        [-18.517, -18.536],
        [-18.049, -20.22],
        [-17.07, -21.427],
        [-15.491, -22.494],
      ]
      p.plate('stamped', rim, 4.857, 1.285, 0.29, [opening])
      for (const s of s2) {
        p.box('satinSteel', s * 23.05, -0.72, 2.221, 1.007, 48.92, 3.357, 0.22)
        p.box('ilm', s * 21.466, -0.704, 6.077, 1.485, 46.23, 0.5, 0.197)
        p.box('satinSteel', s * 16.527, 0, 4.203, 1.566, 5.936, 0.744, 0.17)
        p.box('ilm', s * 17.769, 0, 6.074, 0.657, 6.229, 0.158, 0.058)
        // A drawn metal web connects each folded eye to the flat pressing.
        bearing(p, s * 12.222, axes.plate, 6.287, 1.718, 1.151, 'stamped')
        p.at(left(s * 12.222 + 3.146, 0, 0), () =>
          p.plate(
            'stamped',
            [
              [28.481, -6.142],
              [31.081, -6.142],
              [33.958, -5.728],
              [33.381, -5.367],
              [30.13, -4.857],
              [28.481, -4.857],
            ],
            0,
            6.292,
            0.146,
          ),
        )
      }
      p.box('stamped', 0, 31.19, 5.947, 2.408, 7.039, 0.937, 0.294)
      p.at(left(1.208, 0, 0), () =>
        p.plate(
          'ilm',
          [
            [31.34, -5.967],
            [34.44, -5.967],
            [36.824, -5.233],
            [37.394, -4.418],
            [37.174, -3.945],
            [36.589, -3.882],
            [34.434, -5.325],
            [31.34, -4.922],
          ],
          0,
          2.416,
          0.129,
        ),
      )
      p.plate(
        'satinSteel',
        [
          [-20.86, 19.276],
          [-17.419, 22.716],
          [-20.86, 22.716],
        ],
        6.147,
        0.039,
        0.008,
        [
          [
            [-20.5, 20.157],
            [-18.28, 22.384],
            [-20.5, 22.384],
          ],
        ],
      )
    })
  }
  function lever() {
    const p = create('ILM_LEVER', ...info.ILM_LEVER)
    p.at(c(), () => {
      const arm: [number, number, number][] = [
        [-24.04, -35.59, 4.55],
        [-9.094, -35.59, 4.55],
        [-8.216, -35.433, 4.682],
        [-7.184, -34.718, 5.716],
        [-5.427, -31.711, 7.413],
        [-4.224, -30.811, 7.512],
        [-3.336, -30.659, 7.407],
        [3.336, -30.659, 7.407],
        [4.224, -30.811, 7.512],
        [5.427, -31.711, 7.413],
        [7.184, -34.718, 5.716],
        [8.216, -35.433, 4.682],
        [9.094, -35.59, 4.55],
        [22.623, -35.59, 4.55],
        [23.841, -35.448, 4.55],
        [25.221, -34.916, 4.55],
        [26.271, -34.082, 4.55],
        [27.063, -32.743, 4.55],
        [27.312, -31.614, 4.55],
        [27.374, -29.12, 4.55],
        [27.374, 30.912, 4.321],
        [27.513, 33.316, 4.228],
        [28.929, 36.906, 4.305],
        [29.266, 38.846, 4.565],
        [29.046, 40.291, 4.872],
        [28.105, 41.654, 5.367],
        [26.697, 42.644, 5.839],
        [25.099, 43.125, 6.347],
        [23.711, 42.981, 6.758],
        [22.583, 42.484, 7.026],
        [17.843, 38.563, 8.146],
      ]
      p.tube('ilm', arm, 1.085, 26)
    })
  }
  function spring(o: Body, x: number, y: number, dir: number) {
    // Formed strip, direction changes at the stepped split visible in the
    // raking-light close-up. A short rolled contact sits above each pocket.
    const u = dir * 0.456,
      v = dir * 0.89,
      h = 0.074
    const profile: Vector[] = [
      [0.342, 1.408, 0.083],
      [0.32, 1.813, 0.074],
      [0.208, 2.041, 0.079],
      [-0.154, 2.213, 0.086],
      [-0.219, 2.324, 0.071],
      [-0.158, 2.412, 0.059],
      [-0.073, 2.439, 0.049],
    ]
    const out = o.mesh('land')
    const data: [number, number, number, number][] = []
    for (const [i, [d, z, b]] of profile.entries()) {
      const next = at(profile, Math.min(i + 1, profile.length - 1)),
        prev = at(profile, Math.max(i - 1, 0))
      const dx = next[0] - prev[0],
        dz = next[1] - prev[1],
        R = Math.hypot(dx, dz),
        n: Vector = [(u * dz) / R, (v * dz) / R, -dx / R]
      const p: Vector = [x + u * d, y + v * d, z],
        nu: Vector = [-v, u, 0]
      const corner = (s: number, t: number) => {
        const point = mapVector(p, (q, j) => q + s * n[j] * h * 0.36 + t * nu[j] * b)
        const normal = mapVector(n, (q, j) => 0.8944 * q * s + 0.4472 * nu[j] * t)
        return out.v(point, unit(normal))
      }
      data.push([corner(1, 1), corner(1, -1), corner(-1, -1), corner(-1, 1)])
    }
    for (let i = 1; i < data.length; i++) {
      const p = at(data, i - 1),
        q = at(data, i)
      for (const [j, t] of [
        [0, 1],
        [1, 2],
        [2, 3],
        [3, 0],
      ] as const) {
        out.idx.push(p[j], q[j], p[t], p[t], q[j], q[t])
      }
    }
    const a = at(data, 0),
      b = at(data, data.length - 1)
    out.idx.push(a[0], a[1], a[2], a[0], a[2], a[3], b[0], b[2], b[1], b[0], b[3], b[2])
    // Contact lip with a separate gold highlight on the convex bend.
    const center: [number, number, number] = [x - 0.074 * u, y - 0.074 * v, 2.443],
      tip = o.mesh('contact')
    const q = (d: number, t: number): [number, number, number] => [
      center[0] + d * u - v * t,
      center[1] + d * v + u * t,
      center[2] + 0.026 * d,
    ]
    tip.quad(q(-0.064, -0.056), q(0.038, -0.053), q(0.038, 0.053), q(-0.064, 0.056), [0, 0, 1])
  }
  function seat() {
    const p = create('LGA1851', ...info.LGA1851)
    const marks: [number, number, number, number, number][] = []
    p.at(c(), () => {
      const well = rect(0.77, 0, 12.06, 23.81, 0.48, 4)
      p.plate('hard', rect(0, 0, 40.56, 48.93, 1.23, 5), 0.143, 1.252, 0.093, [well])
      // The contact wells are separate dark recesses under narrow ribs.
      for (const [row, limits] of span.entries())
        for (const [a, b] of limits) {
          const y = (row - 26.5) * 0.8,
            u = (a + b - 44) * 0.4,
            len = (b - a) * 0.8
          p.box('shadow', u, y, 1.396, len, 0.796, 0.082)
          p.box('socket', u, y - 0.358, 1.42, len, 0.078, 0.238)
          for (let col = a; col < b; col++) {
            const x = (col - 21.5) * 0.8,
              dir = (col < 15 ? row < 11 : col < 31 ? row < 27 : row < 41) ? 1 : -1
            p.box('socket', x - 0.344, y, 1.417, 0.111, 0.717, 0.235)
            spring(p, x, y, dir)
            marks.push([col, row, +x.toFixed(2), +y.toFixed(2), dir])
          }
        }
      // Ribs, seating ledges and opposed registration keys. The rectangular
      // array has two perimeter testing columns on the CPU, not in this seat.
      const lip = rect(0, 0, 41.11, 49.27, 1.04, 4)
      // Short inward bevel clears the nearly square 37.5 x 45 mm substrate corners.
      const pocket = rect(0, 0, 37.74, 45.28, 0.435, 5)
      p.plate('nylon', lip, 1.354, 1.913, 0.113, [pocket])
      p.plate('socket', pocket, 1.378, 0.584, 0.041, [rect(0, 0, 35.47, 43.43, 0.273)])
      const edge = rect(0.779, 0, 12.57, 24.56, 0.295)
      p.plate('socket', edge, 1.393, 0.449, 0.056, [well])
      for (const k of signs) {
        // LGA1851: one guide on each short edge. X = +15.0 mm when the lid reads upright.
        // SRQD2 calibrated front/back pairs show ~0.56 mm recesses, no opposing X<0 keys.
        // See products/21-intel-ultra-5-225f/study/guide-fit.json for measurements and fit.
        p.cyl('nylon', 15, k * 22.65, 2.025, 0.58, 1.132, 24, 0.085)
        for (const j of signs) p.cyl('hard', k * 19.49, j * 23.47, 3.244, 0.435, 0.071, 14)
        for (let j = 0; j < 26; j++) {
          const y = (j - 12.5) * 1.699
          if (Math.abs(y) > 2.06) p.box('shadow', k * 19.782, y, 3.271, 1.127, 0.84, 0.044)
        }
        for (let j = 0; j < 43; j++) p.box('shadow', (j - 21) * 0.795, k * 23.86, 3.271, 0.415, 1.113, 0.031)
        for (let j = 0; j < 5; j++) p.box('socket', k * 20.51, (j - 2) * 9.56, 0.09, 1.84, 6.65, 2.36, 0.137)
      }
      p.plate(
        'gold2',
        [
          [-18.42, 20.7],
          [-18.42, 22.16],
          [-16.97, 22.16],
        ],
        2.002,
        0.048,
      )
    })
    if (marks.length !== 1851 || new Set(marks.map((q) => q.slice(0, 2).join())).size !== 1851)
      throw Error('Contact census')
    return marks
  }
  const marks = seat()
  buildILM(anchor)
  return { marks, axes }
}
