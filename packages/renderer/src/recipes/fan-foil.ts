import type { Triple } from '@partscope/fit/types'
import type { Group, Material } from 'three'
import type { FanModel, RecipeKit } from './types.ts'
import * as T from 'three'
import { TAU } from './kit.ts'

// Section measurements on the blade side. Hole pitch fixes the image scale.
// Each tuple is radius fraction, mid-angle and half-angle (degrees measured
// CCW from +X). Median over the repeated sectors suppresses the four braces.
// Refit at the root where the blade fillet merges into the rotor housing.
// Z pitch and section thickness are estimated from oblique product views.
const sections: Record<FanModel['shape'], Triple[]> = {
  sterrox: [
    [0, -6.17, 15.82],
    [0.06, -2.51, 15.12],
    [0.2, 4.87, 14.73],
    [0.4, 14.31, 14.42],
    [0.6, 23.08, 14.5],
    [0.8, 31.55, 14.82],
    [0.93, 37.08, 15.06],
    [0.988, 39.58, 15.03],
    [1, 39.98, 14.59],
  ],
  vapo: [
    [0, 15.84, 20.4],
    [0.1, 20.59, 20.87],
    [0.2, 26.08, 21.2],
    [0.35, 34.06, 20.91],
    [0.55, 43.47, 20.93],
    [0.74, 52.65, 20.63],
    [0.89, 59.56, 20.48],
    [0.979, 63.17, 20.1],
    [1, 64.16, 19.14],
  ],
  arctic: [
    [0, 55.2, 30.34],
    [0.09, 63.16, 29.32],
    [0.2, 72.26, 28.43],
    [0.34, 82.12, 27.38],
    [0.5, 92.94, 26.76],
    [0.66, 103.24, 26.19],
    [0.81, 113.47, 26.1],
    [0.93, 122.05, 25.68],
    [0.984, 126.23, 25.77],
    [1, 127.6, 26.42],
  ],
  wings: [
    [0, 19.41, 17.02],
    [0.1, 25.32, 15.75],
    [0.23, 32.01, 15.32],
    [0.4, 39.97, 14.69],
    [0.6, 48.57, 14.65],
    [0.84, 59.06, 14.72],
    [0.895, 62.03, 14.35],
    [0.941, 64.6, 13.52],
    [0.975, 66.29, 11.53],
    [0.993, 66.7, 10.01],
    [1, 67.04, 8.17],
  ],
  infinity: [
    [0, 1.42, 14.86],
    [0.07, 6.36, 16.99],
    [0.17, 11.05, 18.04],
    [0.36, 19.28, 17.79],
    [0.6, 28.43, 17.88],
    [0.78, 34.39, 18.06],
    [0.91, 38.25, 17.53],
    [0.96, 39.04, 16.14],
    [0.983, 38.53, 14.72],
    [0.994, 36.98, 12.32],
    [1, 35.44, 10.73],
  ],
}
function estimate(s: Triple[], t: number, d: 1 | 2) {
  let i = 0
  while (i + 2 < s.length && s[i + 1]![0] < t) i++
  const a = s[i]!,
    b = s[i + 1]!,
    before = s[i - 1] || a,
    after = s[i + 2] || b
  const l = b[0] - a[0],
    u = (t - a[0]) / l,
    v = 1 - u
  const grad = (p: Triple, q: Triple) => (l * (q[d] - p[d])) / (q[0] - p[0])
  return a[d] + (b[d] - a[d]) * (1 + 2 * v) * u * u + u * v * (v * grad(before, b) - u * grad(a, after))
}
const airfoils: Record<FanModel['shape'], [number, number, number, number, number]> = {
  // root chord drop, tip chord drop, camber, root half-thickness, teardrop offset
  sterrox: [16.5, 12.7, 2.74, 1.22, 0.42],
  vapo: [20.77, 16.3, 3.26, 1.38, 0.51],
  arctic: [16.97, 15.88, 3.81, 1.08, 0.34],
  wings: [16.03, 11.84, 2.82, 1.08, 0.33],
  infinity: [15.06, 12.5, 2.25, 1.03, 0.25],
}
export function section(f: FanModel, t: number, v: number, sign: number): [number, number, number] {
  const [p0, p1, camber, thickness, taper] = airfoils[f.shape]
  const hub = f.hub - 0.28,
    r = hub + (f.tip - hub) * t,
    s = sections[f.shape]
  const angle = ((estimate(s, t, 1) + (2 * v - 1) * estimate(s, t, 2)) * Math.PI) / 180
  const u = Math.sin(v * Math.PI),
    envelope = Math.sqrt(Math.max(0, 1 - (1 - 2 * v) ** 2))
  const wave =
    f.shape === 'wings'
      ? 0.142 *
        Math.sin(TAU * (18.3 * t + 2.8 * v * (t - 0.16) + 0.19 * Math.sin(v * 3.9))) *
        Math.min(1, 10 * t, 28 * (1 - t), 6 * u)
      : 0
  const pitch = p0 + (p1 - p0) * t + 0.68 * Math.sin(Math.PI * t)
  const depth =
    (v - 0.5) * pitch +
    camber * (1 - 0.12 * t) * u * (1 + 0.12 * (1 - 2 * v)) +
    wave +
    sign * thickness * (1 - 0.46 * t) * envelope * (1 + taper * (v - 0.5))
  return [r * Math.cos(angle), r * Math.sin(angle), 1.64 + (f.reverse ? -1 : 1) * depth]
}
function foil(f: FanModel) {
  const nr = f.shape === 'wings' ? 224 : 72,
    nc = 56,
    verts: number[] = [],
    uv: number[] = [],
    tri: number[] = []
  for (let i = 0; i <= nr; i++)
    for (let j = 0; j < nc; j++) {
      const phi = (j * TAU) / nc,
        t = i / nr,
        v = (1 - Math.cos(phi)) / 2
      verts.push(...section(f, t, v, j <= nc * 0.5 ? 1 : -1))
      uv.push(t, v)
      if (i < nr) {
        const a = i * nc + j,
          b = i * nc + ((j + 1) % nc)
        tri.push(a, a + nc, b, b, a + nc, b + nc)
      }
    }
  // Close both ends with strips across the thickness. Duplicate the cap
  // rims so normals stay independent from the glossy pressure faces.
  for (const end of [0, nr]) {
    const base = verts.length / 3
    for (let j = 0; j < nc; j++) {
      const key = end * nc + j
      verts.push(...verts.slice(key * 3, key * 3 + 3))
      uv.push(uv[key * 2 + 1]!, j > nc / 2 ? 0 : 1)
    }
    for (let j = 0; j < nc / 2; j++) {
      const a = base + j,
        b = base + ((nc - j) % nc),
        c = a + 1,
        d = base + nc - j - 1
      const ts: number[] = []
      if (a !== b) ts.push(a, b, c)
      if (c !== d) ts.push(c, b, d)
      tri.push(...(end ? ts : ts.reverse()))
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(verts, 3))
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  g.setIndex(f.reverse ? tri.reverse() : tri)
  g.computeVertexNormals()
  return g
}
// Injection moulded LCP has a faint, directional fleck visible at grazing
// angles. One procedural tile, no image of a blade projected onto the mesh.
export function polymer(k: RecipeKit, color: string, type: string, strength = 0.35) {
  const size = 512,
    data = new Uint8Array(size * size * 4)
  let seed = 32528
  function rand() {
    seed = (1664525 * seed + 1013904223) >>> 0
    return seed / 4294967296
  }
  const noise = Float32Array.from({ length: size * size }, () => rand() - 0.5)
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const i = y * size + x,
        diag = (j: number) => noise[((y - j + size) % size) * size + ((x + j * 2) % size)]!
      const q = noise[i]! + 0.47 * diag(1) + 0.38 * diag(2) + 0.32 * diag(3) + 0.22 * diag(4)
      const value = Math.max(26, Math.min(255, (1 + q * strength) * 194))
      data.set([value, value, value, 255], i * 4)
    }
  const micro = new T.DataTexture(data, size, size, T.RGBAFormat)
  micro.magFilter = T.LinearFilter
  micro.minFilter = T.LinearMipMapLinearFilter
  micro.generateMipmaps = true
  micro.wrapS = micro.wrapT = T.RepeatWrapping
  micro.anisotropy = 12
  micro.needsUpdate = true
  k.textures.push(micro)
  const m = new T.MeshPhysicalMaterial({
    color: new T.Color(color).multiplyScalar(1.314),
    map: micro,
    bumpMap: micro,
    bumpScale: 0.018,
    metalness: 0.016,
    roughness: 0.534,
    roughnessMap: micro,
    ior: 1.55,
    clearcoat: 0.06,
    clearcoatRoughness: 0.39,
  })
  m.userData.nativePhysical = true
  m.name = type + ' · LCP'
  return m
}
export function blades(k: RecipeKit, p: Group, f: FanModel, m: Material) {
  const { add, tube, ring, W, H } = k,
    x = W / 2,
    y = H / 2
  p.userData.spin = { x: 0, y: 0, dir: 1 }
  const shell = foil(f)
  const guides: T.Mesh[] = []
  if (f.shape === 'sterrox')
    for (let j = 0; j < 3; j++) {
      // Three raised flow channels taper towards the middle of the chord.
      const pts: Triple[] = []
      for (let i = 0; i <= 30; i++) {
        const v = 0.36 - 0.092 * j + (i / 30) * (0.59 + 0.079 * j),
          t = 0.716 + 0.098 * j + 0.049 * Math.sin(v * 2.7)
        const [a, b, h] = section(f, t, v, 1)
        pts.push([x + a, y - b, h - 0.021])
      }
      const z = tube(p, m, pts, 0.146, 32)
      guides.push(z)
      z.name = 'Flow acceleration channel'
    }
  for (let i = 0; i < f.count; i++) {
    const angle = (i * TAU) / f.count
    const q = add(p, shell, m, x, y, 0)
    q.name = 'Airfoil'
    q.rotation.z = angle
    if (i)
      for (const guide of guides) {
        const ridge = add(p, guide.geometry, m, 0, 0, 0)
        ridge.name = guide.name
        ridge.position.applyAxisAngle(new T.Vector3(0, 0, 1), angle)
        ridge.rotation.z = angle
      }
  }
  if (f.band) ring(p, m, x, y, -7.44, f.tip - 0.056, f.band - 0.096, 18.4, 0.096).name = 'Rotating tip ring'
}
