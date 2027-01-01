import type { RecipeKit } from './types.ts'
import type { Group, Material } from 'three'
import * as T from 'three'
import { TAU } from './kit.ts'

// A swept, twisted solid foil. Each radial section is a closed profile,
// with a cambered suction side and a rounded leading edge. Also used for
// the counter-rotating centre fan of the Astral.
export function rotor(
  k: RecipeKit,
  p: Group,
  x: number,
  y: number,
  z: number,
  {
    R,
    hub,
    count,
    material,
    hand = 1,
    reverse = false,
    noctua = false,
    profile = null,
    index = 0,
  }: {
    R: number
    hub: number
    count: number
    material: Material
    hand?: number
    reverse?: boolean
    noctua?: boolean
    index?: number
    profile?:
      | null
      | ((t: number) => {
          sweep: number
          halfWidth: number
          pitch: number
          camber: number
          thickness: number
          rise?: number
        })
  },
) {
  const { add, W, H, tube } = k
  const nr = 32,
    ns = 36,
    xyz: number[] = [],
    uv: number[] = [],
    tri: number[] = []
  function point(t: number, v: number, f: number): [number, number, number] {
    const r = hub - 0.42 + (R - hub + 0.42) * t
    if (profile) {
      const { sweep, halfWidth, pitch, camber, thickness, rise = 0 } = profile(t)
      const a = hand * (sweep + 2 * halfWidth * (v - 0.5))
      return [
        r * Math.cos(a),
        r * Math.sin(a),
        z + (reverse ? -1 : 1) * ((v - 0.5) * pitch + camber * Math.sin(v * Math.PI) + rise + f * thickness),
      ]
    }
    const width = (noctua ? 0.555 : 0.781) * (1 - 0.18 * t + 0.055 * Math.sin(t * Math.PI))
    const a = hand * ((noctua ? 0.43 : 0.58) * t * t - 0.11 * t + width * (v - 0.5))
    const sweep = noctua ? 13.5 - 3.85 * t : 9.4 - 2.15 * t
    const camber = (noctua ? 2.6 : 1.85) * Math.sin(Math.PI * v)
    return [
      r * Math.cos(a),
      r * Math.sin(a),
      z + (reverse ? -1 : 1) * ((v - 0.5) * sweep + camber + f * (noctua ? 0.92 : 0.73) * (1 - 0.39 * t)),
    ]
  }
  for (let i = 0; i <= nr; i++)
    for (let j = 0; j < ns; j++) {
      const a = (TAU * j) / ns
      xyz.push(...point(i / nr, (1 - Math.cos(a)) / 2, Math.sin(a)))
      uv.push(i / nr, (1 - Math.cos(a)) / 2)
      if (i === nr) continue
      const u = i * ns + j,
        v = i * ns + ((j + 1) % ns)
      tri.push(u, u + ns, v, v, u + ns, v + ns)
    }
  // Close each cambered section between opposite samples at the same chord
  // position. A fan from the leading edge crosses the curved pressure face.
  // Duplicate the rim so the cut ends don't bend the blade's shading normals.
  for (const end of [0, nr]) {
    const start = xyz.length / 3
    for (let j = 0; j < ns; j++) {
      const k = end * ns + j
      xyz.push(xyz[3 * k]!, xyz[3 * k + 1]!, xyz[3 * k + 2]!)
      uv.push(uv[2 * k + 1]!, (1 + Math.sin((TAU * j) / ns)) / 2)
    }
    const face = (a: number, b: number, c: number) => {
      if (end) tri.push(a, c, b)
      else tri.push(a, b, c)
    }
    for (let j = 0; j < ns / 2; j++) {
      const a = start + j,
        b = a + 1,
        c = start + ((ns - j) % ns),
        d = start + ns - j - 1
      if (a !== c) face(a, b, c)
      if (b !== d) face(b, d, c)
    }
  }
  if (hand * (reverse ? -1 : 1) < 0) tri.reverse()
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(tri)
  g.computeVertexNormals()
  material.side = T.DoubleSide
  p.userData.spin = { x: x - W / 2, y: H / 2 - y, dir: hand * (reverse ? -1 : 1) }
  for (let i = 0; i < count; i++) {
    const a = (i * TAU) / count + 0.13 + index
    const b = add(p, g, material, x, y, 0)
    b.rotation.z = a
    b.name = 'Airfoil'
    if (noctua)
      for (const t of [0.784, 0.865, 0.935]) {
        const points = Array.from({ length: 14 }, (_, n): [number, number, number] => {
          const v = 0.36 + n * 0.043
          const [u, w, h] = point(t + 0.016 * Math.sin(v * Math.PI), v, Math.sqrt(1 - (1 - 2 * v) ** 2))
          return [x + u * Math.cos(a) - w * Math.sin(a), y - u * Math.sin(a) - w * Math.cos(a), h + 0.025]
        })
        tube(p, material, points, 0.165, 18)
      }
  }
}
