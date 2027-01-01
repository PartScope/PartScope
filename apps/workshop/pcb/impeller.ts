import { at } from './coordinates.ts'
// Closed two-sided aerofoil with independently shaded ends. Local coordinates
// are mathematical, with Z towards the intake. The same mesh can be sent to
// either the GLB writer or the catalogue Three.js scene.
interface Blade {
  hub: number
  R: number
  hand?: number
  reverse?: boolean
  profile: (t: number) => {
    sweep: number
    halfWidth: number
    pitch: number
    camber: number
    thickness: number
    rise?: number
  }
}
export function bladeSection(
  { hub, R, profile, hand = 1, reverse = false }: Blade,
  t: number,
  v: number,
  f: number,
): [number, number, number] {
  const { sweep, halfWidth, pitch, camber, thickness, rise = 0 } = profile(t)
  const r = hub - 0.42 + (R - hub + 0.42) * t,
    angle = hand * (sweep + 2 * halfWidth * (v - 0.5))
  return [
    r * Math.cos(angle),
    r * Math.sin(angle),
    (reverse ? -1 : 1) * ((v - 0.5) * pitch + camber * Math.sin(v * Math.PI) + rise + f * thickness),
  ]
}
export function aerofoil(args: Blade, radial = 22, perimeter = 32) {
  const { hand = 1, reverse = false } = args,
    xyz: number[] = [],
    tri: number[] = [],
    uv: number[] = [],
    p = (t: number, a: number) => bladeSection(args, t, 0.5 - 0.5 * Math.cos(a), Math.sin(a)),
    tau = 2 * Math.PI
  for (let j = 0; j <= radial; j++)
    for (let k = 0; k < perimeter; k++) {
      const a = (tau * k) / perimeter
      const u = j * perimeter + k,
        v = j * perimeter + ((k + 1) % perimeter)
      xyz.push(...p(j / radial, a))
      uv.push(j / radial, 0.5 - 0.5 * Math.cos(a))
      if (j !== radial) tri.push(u, u + perimeter, v, v, u + perimeter, v + perimeter)
    }
  // End sections use duplicated vertices. A strip between the upper and
  // lower surfaces accommodates camber without spanning the concave side.
  for (const end of [0, 1]) {
    const s = xyz.length / 3,
      h = perimeter >> 1
    for (let k = 0; k < perimeter; k++) {
      const a = (tau * k) / perimeter
      xyz.push(...p(end, a))
      uv.push(end, 0.5 - 0.5 * Math.cos(a))
    }
    for (let j = 0; j < h; j++) {
      const a = s + j,
        b = a + 1,
        c = s + perimeter - 1 - j,
        d = s + ((perimeter - j) % perimeter)
      if (j !== 0) tri.push(...(end ? [a, d, b] : [a, b, d]))
      if (j < h - 1) tri.push(...(end ? [b, d, c] : [b, c, d]))
    }
  }
  if (hand * (reverse ? -1 : 1) < 0) tri.reverse()
  const normals = Array.from({ length: xyz.length }, () => 0)
  for (let j = 0; j < tri.length; j += 3) {
    const i = 3 * at(tri, j),
      a = 3 * at(tri, j + 1),
      b = 3 * at(tri, j + 2)
    for (let c = 0; c < 3; c++) {
      const m = (c + 1) % 3,
        n = (c + 2) % 3,
        r =
          (at(xyz, a + m) - at(xyz, i + m)) * (at(xyz, b + n) - at(xyz, i + n)) -
          (at(xyz, b + m) - at(xyz, i + m)) * (at(xyz, a + n) - at(xyz, i + n))
      normals[i + c] = at(normals, i + c) + r
      normals[a + c] = at(normals, a + c) + r
      normals[b + c] = at(normals, b + c) + r
    }
  }
  for (let j = 0; j < normals.length; j += 3) {
    const r = Math.hypot(at(normals, j), at(normals, j + 1), at(normals, j + 2)) || 1
    for (let c = 0; c < 3; c++) normals[j + c] = at(normals, j + c) / r
  }
  return { p: xyz, n: normals, uv, i: tri, key: 'foil' }
}
