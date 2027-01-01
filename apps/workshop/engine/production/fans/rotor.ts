import { sample, checked, triangle } from '../mesh.ts'
import type { FanTool, RotorForm } from './types.ts'
import type { Vector } from '../../project-types.ts'
import { profiles } from './profiles.ts'
import { pi, TAU, rad, xy, indexed } from './tooling.ts'

const lerp = (a: number, b: number, t: number) => a + (b - a) * t
function bladeSurface(f: RotorForm) {
  const rows = f.profile || checked(Object.entries(profiles).find(([key]) => key === f.shape)?.[1]),
    last = rows.length - 1
  const start = sample(checked(rows[0]), 0),
    end = sample(checked(rows[last]), 0)
  const root = f.hub - 0.24,
    tip = f.hoop ? sample(f.hoop, 0) + 0.23 : f.tip
  const profile = (r: number) => {
    const s = ((r - start) / (end - start)) * last
    const i = Math.min(last - 1, Math.max(0, Math.floor(s)))
    const edge = (k: number) =>
      lerp(sample(checked(rows[i]), k), sample(checked(rows[i + 1]), k), s - i) * rad
    return [edge(1), edge(2)] as const
  }
  // Chord and sweep originate from the projected edges. Section pitch,
  // camber and wall thickness are fits from the oblique views, not CFD data.
  function point(r: number, u: number, side: number, phase: number): Vector {
    const s = (r - root) / (tip - root),
      [a, b] = profile(r)
    const halfWidth = lerp(sample(f.section, 0), sample(f.section, 1), s)
    const direction = f.reverse ? -1 : 1
    const z =
      lerp(0.62, 1.32, s) + direction * ((u - 0.5) * halfWidth + 4 * u * (1 - u) * lerp(2.08, 1.64, s))
    const thickness = (0.825 - 0.21 * s) * (1.13 - 0.31 * u) * 2 * Math.sqrt(Math.max(0, u * (1 - u)))
    const relief = f.relief ? f.relief(r, u, side) : 0
    return [...xy(lerp(a, b, u) + phase, r), z + side * thickness + relief]
  }
  return { root, tip, point }
}
export function impeller(d: FanTool, f: RotorForm) {
  const { push, revolve } = d
  const { root, tip, point } = bladeSurface(f)
  const p: number[] = [],
    q: number[] = [],
    N = f.stations || 58,
    K = 56
  for (let blade = 0; blade < f.count; blade++) {
    const phase = (blade * TAU) / f.count
    const first = p.length / 3
    for (let j = 0; j <= N; j++) {
      const r = lerp(root, tip, j / N)
      for (let i = 0; i < K; i++) {
        const u = (1 - Math.cos((TAU * i) / K)) * 0.5
        const skin = point(r, u, i < K / 2 ? 1 : -1, phase)
        // Ease the two faces into the moulded tip instead of a knife edge.
        if (j === N && !f.hoop) skin[2] -= 0.21 * Math.sin((TAU * i) / K)
        p.push(...skin)
      }
    }
    const ix = (j: number, i: number) => first + j * K + ((i + K) % K)
    for (let j = 0; j < N; j++)
      for (let i = 0; i < K; i++) {
        const a = ix(j, i),
          b = ix(j + 1, i),
          c = ix(j + 1, i + 1),
          e = ix(j, i + 1)
        q.push(a, b, c, c, e, a)
      }
    // End faces close across the thickness, not a fan of coplanar chords.
    // Split normals at the tip to preserve the mould line.
    for (const j of [0, N]) {
      const base = p.length / 3
      for (let i = 0; i < K; i++) {
        const a = ix(j, i) * 3
        p.push(...triangle(p, a))
      }
      const cap = (a: number, b: number, c: number) => {
        if (a === b || b === c || c === a) return
        if (j === N) q.push(a, c, b)
        else q.push(a, b, c)
      }
      for (let i = 0; i < K / 2; i++) {
        const a = base + i,
          b = a + 1,
          c = base + ((K - i - 1) % K),
          e = base + ((K - i) % K)
        cap(a, b, c)
        cap(c, e, a)
      }
    }
    if (f.shape === 'noctua') {
      // Measured in HWCooling figure 02 on the intake face. The three fins
      // diverge in r as they run across a curved blade, with tapered ends.
      for (const [r, run, sweep] of [
        [48.68, 0.67, 4.88],
        [44.34, 0.55, 4.77],
        [39.43, 0.45, 4.98],
      ] as const) {
        const a: number[] = [],
          b: number[] = [],
          n = 30
        for (let k = 0; k <= n; k++) {
          const t = k / n,
            u = 0.025 + run * t,
            R = r + u * sweep
          const h = 0.06 + 0.37 * Math.sin(pi * (0.05 + 0.945 * t)) ** 0.65
          for (const [w, z] of [
            [-0.155, -0.1],
            [-0.083, h * 0.79],
            [0, h],
            [0.083, h * 0.79],
            [0.155, -0.1],
          ] as const) {
            const v = point(R + w, u, 1, phase)
            v[2] += z
            a.push(...v)
          }
        }
        for (let k = 0; k < n; k++)
          for (let i = 0; i < 5; i++) {
            const j = k * 5 + i,
              t = k * 5 + ((i + 1) % 5)
            b.push(j, t, t + 5, t + 5, j + 5, j)
          }
        for (let i = 1; i < 4; i++) b.push(0, i + 1, i, 5 * n, 5 * n + i, 5 * n + i + 1)
        push('Sterrox ribs', indexed(a, b, false))
      }
    }
  }
  push(f.blade, indexed(p, q, true))
  if (f.bell) return f.bell(d, f)
  const h = f.hub
  if (f.hoop) {
    const a = sample(f.hoop, 0),
      b = sample(f.hoop, 1)
    revolve(
      f.blade,
      [
        [b - 0.18, -6.93],
        [b, -6.77],
        [b, 9.82],
        [b - 0.18, 9.98],
        [a + 0.16, 9.98],
        [a, 9.81],
        [a, -6.78],
        [a + 0.16, -6.93],
      ],
      224,
    )
  }
  // Only the closed exterior of the motor bell is modelled. No invented
  // pole geometry, windings, bearing races or screws inside the bell.
  const z = f.shape === 'noctua' ? 11.82 : 11.61
  revolve(
    f.blade,
    [
      [0, -7.82],
      [h - 0.34, -7.82],
      [h - 0.1, -7.57],
      [h, -7.22],
      [h, z - 1.33],
      [h - 0.16, z - 0.71],
      [h - 0.48, z - 0.19],
      [h - 0.96, z],
      [h - 1.21, z],
      [h - 1.51, z - 0.24],
      [h - 1.63, z - 0.45],
      [h - 1.97, z - 0.63],
      [0, z - 0.63],
    ],
    184,
  )
  if (f.shape === 'noctua') {
    revolve(f.blade, [
      [18.92, 11.18],
      [19.34, 11.18],
      [19.47, 11.32],
      [19.34, 11.47],
      [19, 11.47],
      [18.82, 11.34],
    ])
    revolve('rotor collar', [
      [0, 11.19],
      [9.91, 11.19],
      [9.91, 11.34],
      [9.73, 11.5],
      [4.26, 11.5],
      [4.2, 11.42],
      [0, 11.42],
    ])
    revolve(
      'brass insert',
      [
        [1.94, 11.405],
        [4.14, 11.405],
        [4.14, 11.54],
        [4.02, 11.65],
        [3.15, 11.65],
        [3.04, 11.55],
        [2.94, 11.55],
        [2.86, 11.76],
        [2.2, 11.76],
        [1.94, 11.54],
      ],
      96,
    )
    revolve(
      'steel',
      [
        [0, 11.415],
        [1.87, 11.415],
        [1.87, 11.56],
        [1.71, 11.66],
        [0, 11.66],
      ],
      64,
    )
  } else {
    revolve('rotor label', [
      [0, z - 0.63],
      [18.87, z - 0.63],
      [18.87, z - 0.46],
      [18.77, z - 0.4],
      [0, z - 0.4],
    ])
    revolve('embossed ink', [
      [15.49, z - 0.4],
      [16.24, z - 0.4],
      [16.24, z - 0.37],
      [15.49, z - 0.37],
    ])
  }
}
