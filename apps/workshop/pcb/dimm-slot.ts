import type { Vector } from '../engine/project-types.ts'
import type { Body, Face, Drawing, BoardDimensions } from './solids.ts'
import { at, clip, xyz } from './coordinates.ts'
import { packedMeshes } from './packed.ts'

interface Slot {
  id: string
  x: number
  y: number
  z?: number
  angle?: number
  reverse?: boolean
}
// DDR5 288-contact socket for the production D5 UDIMM fixture.
// Origin on the board surface, long axis local X, +Z away from the PCB.
// The card is inserted along -Z. By default pin 1 is at negative X and
// the key centre is +1.425. 'reverse' rotates the key and both arrays.
// Latches are assigned to physical ends [-X,+X] after this choice.
// Housing and latch heights are visual estimates, not a specified MPN.
import { specification } from '../engine/production/dram/card.ts'
const pair = [-1, 1]
const profile = specification('d5-udimm')
const key = profile.key - profile.W / 2,
  seat = 5.1
const banks: number[] = profile.banks
const leftBank = at(banks, 0),
  rightBank = at(banks, 1)
const grid = Array.from({ length: leftBank + rightBank }, (_, i) =>
  i < leftBank
    ? profile.first + i * profile.pitch - profile.W / 2
    : profile.resume + (i - leftBank) * profile.pitch - profile.W / 2,
)
if (
  grid.length !== 144 ||
  Math.abs(key - 1.425) > 1e-6 ||
  profile.banks.join('/') !== '75/69' ||
  profile.pitch !== 0.85
)
  throw Error('Check new DDR5 fixture drawing before manufacture')
// Opposing formed beams with convex wiping contacts. These are solids,
// including radial return edges and two end caps, not two-sided cards.
const path: [number, number][] = [
  [1.677, 1.645],
  [1.462, 3.855],
  [1.146, 5.28],
  [0.726, 6.171],
  [0.652, 6.362],
  [0.635, 6.57],
  [0.659, 6.742],
  [0.754, 6.92],
  [1.314, 7.645],
  [1.499, 8.464],
]
function contact(f: Face, x: number, s: number) {
  const q = (u: number, v: number, i: number, r = 0): Vector => [x + u, v * s + r * s, at(path, i)[1]]
  const width = 0.149,
    wall = 0.073
  for (let j = 1; j < path.length; j++) {
    const a = j - 1,
      b = j,
      u = at(path, a)[0],
      v = at(path, b)[0],
      h = at(path, b)[1] - at(path, a)[1],
      d = Math.hypot(v - u, h)
    const normal: [number, number, number] = [0, (-s * h) / d, (v - u) / d]
    const P = q(-width, u, a),
      Q = q(width, u, a),
      R = q(width, v, b),
      S = q(-width, v, b)
    const A = q(-width, u, a, wall),
      B = q(width, u, a, wall),
      C = q(width, v, b, wall),
      D = q(-width, v, b, wall)
    f.quad(P, Q, R, S, normal)
    f.quad(A, B, C, D, [-normal[0], -normal[1], -normal[2]])
    f.quad(P, S, D, A, [-1, 0, 0])
    f.quad(Q, R, C, B, [1, 0, 0])
    if (a === 0) f.quad(P, Q, B, A, [0, 0, -1])
    if (b === path.length - 1) f.quad(S, R, C, D, [0, 0, 1])
  }
}
export function dimmFixture({ rect, frame }: Pick<Drawing, 'rect' | 'frame'>) {
  const spec = structuredClone(profile)
  function build(p: Body, { reverse = false, latches = [true, true], color = 'white', steel = true } = {}) {
    if (!Array.isArray(latches) || latches.length !== 2 || latches.some((q) => typeof q !== 'boolean'))
      throw Error('DDR5 latch pair')
    if (!['white', 'black'].includes(color)) throw Error('DDR5 polymer colour')
    const body = color === 'white' ? 'white' : 'nylon',
      trim = color === 'white' ? 'ivory' : 'carbon'
    const sign = reverse ? -1 : 1,
      length = spec.W + 0.92
    const contactFace = p.mesh('gold2')
    p.box(body, 0, 0, 0.107, length, 6.21, 3.12, 0.16)
    p.box('shadow', 0, 0, 3.21, length - 0.34, 3.78, 0.22)
    p.box('hard', 0, 0, 3.425, length - 0.36, 1.596, seat - 3.425, 0.065)
    for (const s of pair) {
      p.box(body, 0, s * 2.32, 3.075, length, 1.68, 8.32, 0.095)
      if (steel) {
        p.box('steel', 0, s * 3.152, 0.216, length, 0.244, 10.43, 0.06)
        p.box('mirror', 0, s * 2.78, 10.52, length, 0.98, 0.96, 0.098)
      }
      p.box(trim, 0, s * 1.77, 9.807, length, 0.498, 1.77, 0.069)
      for (const [i, a] of grid.entries()) {
        const x = sign * a
        contact(contactFace, x, s)
        p.box('tin', x, s * 3.176, 0.109, 0.443, 0.91, 0.237, 0.065)
        p.box('nickel', x, s * 1.796, 7.46, 0.281, 0.43, 2.786, 0.056)
        p.box(body, x + sign * 0.424, s * 1.22, 5.232, 0.112, 0.93, 6.234, 0.035)
        if (steel && i % 5 === 0) p.box('nickel', x, s * 3.305, 1.21, 0.436, 0.177, 5.85, 0.049)
      }
    }
    p.box(body, sign * key, 0, seat - 0.241, 1.16, 4.14, 3.26, 0.134)
    for (const [i, s] of pair.entries()) {
      const x = s * 69.36,
        moving = latches[i]
      p.box(body, x, 0, 0.094, 4.778, 6.64, 11.423, 0.314)
      for (const t of pair) p.box(body, s * 68.669, t * 2.817, 6.376, 6.442, 1.227, 8.347, 0.193)
      if (moving)
        p.at(frame([x, 3.644, 7.913], [1, 0, 0], [0, 0, 1], [0, -1, 0]), () =>
          p.cyl('nickel', 0, 0, 0, 0.811, 7.288, 18, 0.074),
        )
      p.plate(body, rect(s * 69.521, 0, 5.341, 5.242, 0.689, 4), 10.537, moving ? 5.41 : 5.661, 0.255)
      if (moving) {
        p.plate(trim, rect(s * 70.117, 0, 6.435, 6.247, 0.492, 4), 15.731, 1.21, 0.163)
        for (let j = 0; j < 5; j++)
          p.box(body, s * (67.561 + j * 1.195), 0, 16.916, 0.532, 5.798, 0.351, 0.134)
      }
      // Tip sits in the lower side window, 8–11 mm above the seated edge.
      p.box(body, s * 66.216, 0, seat + 8.619, 2.487, 2.548, 1.711, 0.159)
    }
    return { count: grid.length * 2, key: sign * key, seat, grid: grid.map((x) => sign * x), latches }
  }
  return { spec, key, grid: [...grid], seat, build }
}
export default dimmFixture

// Independent post-export gauge. Read actual indexed geometry in board
// coordinates, count each gold spring, and clip triangle faces against the
// DIMM seating volume. Nominal dimensions are transcribed independently
// from Advantech AQD-D5V32GN56-HB p.3 and Kingston KF584CU40RSK2-48 p.2.
export function gaugeDimm(
  bytes: Buffer,
  { dimensions, slots }: { dimensions: BoardDimensions; slots: Slot[] },
) {
  const { ww, hh, zShift, L, T } = dimensions
  const { nodes, meshes, read, materials, translation } = packedMeshes(bytes)
  if (!Array.isArray(slots) || !slots.length) throw Error('Missing DDR5 fixture')
  return slots.map(({ id, x, y, z = 0, angle = 0, reverse = false }) => {
    const node = nodes.find((n) => (n.extras?.partscopeId || n.name) === id)
    if (!node || node.mesh === undefined || node.rotation || node.scale || node.matrix)
      throw Error('Missing DDR5 mesh ' + id)
    const [tx, ty, tz] = translation(node),
      ca = Math.cos(angle),
      sa = Math.sin(angle)
    const point = (u: number, v: number, w: number): [number, number, number] => {
      const a = (tx + u) * 1e3 + ww / 2 - L - x,
        b = hh / 2 - T - (ty + v) * 1e3 - y
      return [a * ca + b * sa, b * ca - a * sa, (tz + w) * 1e3 - zShift - z]
    }
    const sign = reverse ? -1 : 1,
      defect = (t: string) => {
        throw Error(id + ' · ' + t)
      }
    const gold = new Map<number, { min: number; max: number; inner: number; tip: number; tris: number }>(),
      keyPoints: Vector[] = []
    let count = 0
    for (const prim of at(meshes, node.mesh).primitives) {
      if (!materials || prim.material === undefined) throw Error('Missing DDR5 material')
      const raw = read(prim.attributes.POSITION),
        idx = read(prim.indices),
        mat = at(materials, prim.material).name
      const P = Array.from({ length: raw.length / 3 }, (_, i) => point(...xyz(raw, i * 3)))
      for (let t = 0; t < idx.length; t += 3) {
        const tri: [Vector, Vector, Vector] = [
          at(P, at(idx, t)),
          at(P, at(idx, t + 1)),
          at(P, at(idx, t + 2)),
        ]
        count++
        if (mat === 'gold2') {
          const u = tri.reduce((n, p) => n + p[0] * sign, 0) / 3,
            s = tri[0][1] > 0 ? 1 : -1
          const n = u < 2.55 ? Math.round((u + 63.325) / 0.85) : 75 + Math.round((u - 5.525) / 0.85)
          const k = n + (s > 0 ? 144 : 0)
          if (n < 0 || n >= 144 || tri.some((p) => p[1] * s < 0.63)) defect('触针越界')
          const x0 = n < 75 ? -63.325 + n * 0.85 : 5.525 + (n - 75) * 0.85
          const body = gold.get(k) || {
            min: Infinity,
            max: -Infinity,
            inner: Infinity,
            tip: Infinity,
            tris: 0,
          }
          for (const [x, v, h] of tri) {
            const d = x * sign - x0
            if (Math.abs(d) > 0.169) defect('第 ' + (k + 1) + ' 触针偏移')
            body.min = Math.min(body.min, d)
            body.max = Math.max(body.max, d)
            if (Math.abs(v) < body.inner) {
              body.inner = Math.abs(v)
              body.tip = h
            }
          }
          body.tris++
          gold.set(k, body)
        }
        if (
          tri.every((p) => p[2] <= 5.11) ||
          tri.every((p) => p[1] > 0.626) ||
          tri.every((p) => p[1] < -0.626)
        )
          continue
        const q = clip(
          clip(clip(clip(clip(tri, 2, 5.113, 1), 1, 0.626, -1), 1, -0.626, 1), 0, 66.657, -1),
          0,
          -66.657,
          1,
        )
        if (!q.length) continue
        const K = 1.425 * sign
        if (q.every((p) => Math.abs(p[0] - K) < 0.73 && p[2] < 8.25)) {
          for (const p of q) keyPoints.push(p)
        } else if (!q.every((p) => Math.abs(p[0]) > 64.63 && p[2] > 13.12 && p[2] < 16.08))
          defect(
            '座内干涉 ' +
              mat +
              ' ' +
              at(q, 0)
                .map((v) => v.toFixed(3))
                .join(' / '),
          )
      }
    }
    if (gold.size !== 288) defect('触针总数 ' + gold.size)
    for (const [k, v] of gold)
      if (
        v.tris < 40 ||
        v.min > -0.13 ||
        v.max < 0.13 ||
        Math.abs(v.inner - 0.635) > 0.004 ||
        v.tip < 5.92 ||
        v.tip > 7.63
      )
        defect('第 ' + (k + 1) + ' 触针未触及金手指')
    if (!keyPoints.length) defect('缺防呆键')
    const a = Math.min(...keyPoints.map((p) => p[0])),
      b = Math.max(...keyPoints.map((p) => p[0]))
    if (
      Math.abs((a + b) / 2 - 1.425 * sign) > 0.019 ||
      b - a < 1.07 ||
      b - a > 1.31 ||
      Math.max(...keyPoints.map((p) => p[2])) < 8
    )
      defect('防呆键位置')
    return {
      id,
      contacts: gold.size,
      pitch: 0.85,
      banks: reverse ? [69, 75] : [75, 69],
      key: +((a + b) / 2).toFixed(3),
      keyWidth: +(b - a).toFixed(3),
      touchMM: 1.27,
      triangles: count,
    }
  })
}
