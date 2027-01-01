import type { Pair } from '@partscope/fit/types'
import type { RecipeKit } from './types.ts'
import type { Group } from 'three'
import * as T from 'three'
import { rotor } from './rotor.ts'
import { falcon } from './water-case.ts'

import { fanCenters as xs, drawingY as Y, drawingZ as Z, tankX } from '@partscope/fit/recipe-loop'
export const radiatorCentre: [number, number, number] = [95, Y, Z + 10.5]
const LEFT = -85,
  RIGHT = 275
function core(k: RecipeKit, rad: Group) {
  const { box, row, rect, bore, slab } = k
  const anthracite = k.surface('paint', '#202022'),
    anodise = k.surface('blackAnodized'),
    solder = k.surface('pressedAl', '#3a3a3b')
  // Thin metal folded around an empty channel. Vertical faces have
  // genuine relief. 360 denotes the fan span, not the length over tanks.
  for (const d of [-1, 1]) {
    const x = d < 0 ? LEFT - 7.526 : RIGHT + 10.62
    const width = d < 0 ? 15.06 : 21.24
    box(rad, anthracite, x, Y, Z - 26.63, width, 119.29, 26.6, 1.459)
    box(rad, anodise, d < 0 ? LEFT - 1 : RIGHT + 1, Y, Z - 26.77, 1.86, 119.56, 26.82, 0.251)
    box(rad, anthracite, 95, Y + d * 59.211, Z - 26.63, 359.99, 1.56, 26.67, 0.254)
    for (const h of [Z - 1.31, Z - 26.67]) {
      const strip = rect(95, Y + d * 53.927, 359.77, 11.91, 0.37)
      for (const u of xs) for (const dir of [-1, 1]) bore(strip, u + dir * 52.5, Y + d * 52.5, 1.72)
      slab(rad, anodise, strip, h, 1.314, 0.123)
      if (h > Z - 2)
        for (const u of xs)
          for (const dir of [-1, 1])
            k.ring(rad, anodise, u + dir * 52.5, Y + d * 52.5, Z - 2.296, 1.58, 2.282, 0.987, 0.053)
    }
  }
  const n = 13,
    pitch = 8.69,
    step = 357.77 / 428
  for (let j = 0; j <= n; j++) {
    const y = Y + (j - n / 2) * pitch
    row(rad, solder, 95, y, Z - 23.86, 358, 1.277, 21.22)
    if (j === n) continue
    const dy = pitch - 1.169,
      L = Math.hypot(step, dy)
    for (let i = 0; i < 428; i++)
      row(
        rad,
        anthracite,
        LEFT + 1.13 + (i + 0.5) * step,
        y + pitch * 0.5,
        Z - 23.54,
        0.115,
        L,
        20.51,
        'box',
        Math.atan2(i % 2 ? step : -step, dy),
      )
  }
}
function frame(
  k: RecipeKit,
  group: T.Group,
  x: number,
  rotorPart: Group,
  index: number,
  lit: ReturnType<typeof import('./water-case.ts').optical>,
) {
  const { mat, rect, path, bore, slab, ring, cylinder, print, row, black, tin, rubber } = k
  const poly = k.surface('polymer', '#202022'),
    stamped = k.surface('paint', '#373737')
  const rim = mat('#2c2e32', 0.31, 0.435)
  const tip = mat('#b99c73', 0.72, 0.277)
  const face = rect(x, Y, 119.75, 119.75, 5.418)
  bore(face, x, Y, 57.98)
  ring(group, poly, x, Y, Z + 0.479, 58.096, 59.385, 22.14, 0.214)
  for (const s of [-1, 1])
    for (const d of [-1, 1]) {
      const X = x + s * 52.5,
        V = Y + d * 52.5
      bore(face, X, V, 2.496)
      const patch = path(
        (
          [
            [59.66, 34.29],
            [59.66, 54.01],
            [54.01, 59.66],
            [34.27, 59.66],
            [34.27, 57.75],
            [57.76, 34.29],
          ] satisfies Pair[]
        ).map(([a, b]: [number, number]): [number, number] => [x + a * s, Y + b * d]),
      )
      bore(patch, X, V, 2.38)
      slab(group, stamped, patch, Z + 23.41, 1.368, 0.186)
      ring(group, rubber, X, V, Z, 2.222, 4.129, 23.58, 0.147)
      cylinder(group, tin, X, V, Z - 2.198, 1.455, 27.018, 24)
      k.screw(group, X, V, Z + 24.674, 3.186, false, rim)
      for (let i = 0; i < 3; i++)
        row(
          group,
          stamped,
          x + s * (47.33 - i * 0.883),
          Y + d * (37.69 + i * 0.347),
          Z + 23.54,
          12.35,
          0.318,
          0.221,
          'bevel',
          s * d * 0.819,
        )
      for (const [x1, y1, x2, y2] of [
        [54.65, 54.65, 40.57, 42.73],
        [56.2, 51.9, 58.65, 27.4],
      ] as const) {
        row(
          group,
          poly,
          x + s * (x1 + x2) * 0.5,
          Y + d * (y1 + y2) * 0.5,
          Z + 1.64,
          Math.hypot(x2 - x1, y2 - y1),
          1.31,
          19.88,
          'box',
          Math.atan2((y1 - y2) * d, (x2 - x1) * s),
        )
      }
      // Injection-moulded support behind the blades. It stays stationary
      // during rotation, including the motor and cable channel.
      const arm = path(
        (
          [
            [7.28, 16.06],
            [18.76, 34.61],
            [49.77, 36.27],
            [47.21, 31.63],
            [22.28, 30.36],
            [10.16, 13.95],
          ] satisfies Pair[]
        ).map(([u, v]: [number, number]): [number, number] => [x + u * s, Y + d * v]),
      )
      slab(group, poly, arm, Z + 0.529, 2.584, 0.227)
    }
  for (const h of [Z + 0.086, Z + 21.69]) slab(group, poly, face, h, 1.92, 0.126)
  cylinder(group, rubber, x, Y, Z + 0.37, 19.438, 2.785)
  cylinder(group, rim, x, Y, Z + 2.899, 15.923, 5.15)
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12
    row(group, tin, x + 17.47 * Math.cos(a), Y - 17.47 * Math.sin(a), Z + 3.19, 2.89, 2.52, 1.04, 'bevel', a)
  }
  const colors = [0x9181e9, 0x85d8ff, 0x847fff, 0xff86ed]
  const temp = new T.Color(),
    palette = colors.map((c) => new T.Color(c))
  // Color is measured in rotor coordinates. Beam geometry stays opaque,
  // with reduced transmission simulated by a gradient behind the diffuser.
  const n = 256,
    data = new Uint8Array(n * 4)
  for (let i = 0; i < n; i++) {
    const t = (i / (n - 1)) * 3,
      j = Math.min(Math.floor(t), 2)
    temp
      .copy(palette[j]!)
      .lerp(palette[j + 1]!, t - j)
      .multiplyScalar(0.86 - 0.42 * (i / n))
      .convertLinearToSRGB()
    data.set([temp.r * 255, temp.g * 255, temp.b * 255, 255], i * 4)
  }
  const map = new T.DataTexture(data, n, 1, T.RGBAFormat, T.UnsignedByteType)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = map.minFilter = T.LinearFilter
  map.needsUpdate = true
  k.textures.push(map)
  const blade = lit.glow(
    new T.MeshPhysicalMaterial({
      color: 0xb7b8c9,
      roughness: 0.325,
      metalness: 0.018,
      ior: 1.53,
      clearcoat: 0.126,
      emissiveMap: map,
    }),
    '#ffffff',
    1.04,
  )
  const halo = lit.glow(mat('#c8c8ce', 0.05, 0.43), index === 1 ? '#af90ff' : '#9b9fff', 1.216)
  const section = (t: number) => ({
    sweep: -0.181 * t + 1.071 * t * t,
    halfWidth: 0.439 - 0.254 * t - 0.137 * t ** 6,
    pitch: 15.44 - 5.56 * t,
    camber: 3.457 - 1.471 * t,
    thickness: 0.967 - 0.443 * t,
    rise: -0.53 * t,
  })
  rotor(k, rotorPart, x, Y, Z + 13.02, {
    R: 56.9,
    hub: 19.318,
    count: 9,
    material: blade,
    profile: section,
    hand: 1,
    index: 0.072 * index,
  })
  ring(rotorPart, halo, x, Y, Z + 4.994, 16.681, 19.61, 16.22, 0.417)
  cylinder(rotorPart, halo, x, Y, Z + 20.86, 19.61, 2.39)
  cylinder(rotorPart, black, x, Y, Z + 23.097, 17.487, 0.608)
  ring(rotorPart, tip, x, Y, Z + 23.647, 16.17, 16.59, 0.142, 0.056)
  print(
    rotorPart,
    x,
    Y,
    Z + 23.753,
    25.346,
    24.19,
    (t, l, g) => falcon(g, 0.76, 1.32, 23.65, 22.32, '#eed5a5', false),
    false,
    38,
  )
  for (const s of [-1, 1])
    lit.point(group, x + s * 11.54, Y + 9.29, Z + 18.29, s === 1 ? '#d670ff' : '#6183ff', 68, 148.07)
}
// Tile of interleaved yarn. TubeGeometry UV.x is distance along the hose,
// UV.y wraps the circumference. Pitch is independent of camera distance.
function sleeve(k: RecipeKit) {
  const n = 128,
    rgba = new Uint8Array(n * n * 4),
    normal = new Uint8Array(n * n * 4),
    gloss = new Uint8Array(n * n * 4)
  function h(x: number, y: number) {
    const u = (x + y) / n,
      v = (x - y) / n
    const a = Math.sin(Math.PI * u),
      b = Math.sin(Math.PI * v)
    return a * b >= 0
      ? Math.abs(a) * (0.838 + 0.136 * Math.cos(10 * Math.PI * u))
      : Math.abs(b) * (0.848 + 0.144 * Math.cos(10 * Math.PI * v))
  }
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = h(x, y),
        dx = h(x + 1, y) - h(x - 1, y),
        dy = h(x, y + 1) - h(x, y - 1)
      const l = 12 + 43 * a,
        ofs = (x + y * n) * 4
      const r = 169 - 72 * a
      gloss.set([r, r, r, 255], ofs)
      rgba.set([l, l + 1, l + 5, 255], ofs)
      const v = new T.Vector3(-dx * 4, -dy * 4, 1).normalize()
      normal.set([127 + v.x * 127, 127 + v.y * 127, 127 + v.z * 127, 255], ofs)
    }
  function pack(data: Uint8Array, s = false) {
    const t = new T.DataTexture(data, n, n)
    if (s) t.colorSpace = T.SRGBColorSpace
    t.wrapS = t.wrapT = T.RepeatWrapping
    t.repeat.set(207.4, 18)
    t.anisotropy = 12
    t.generateMipmaps = true
    t.minFilter = T.LinearMipmapLinearFilter
    t.magFilter = T.LinearFilter
    t.needsUpdate = true
    k.textures.push(t)
    return t
  }
  const skin = new T.MeshPhysicalMaterial({
    map: pack(rgba, true),
    normalMap: pack(normal),
    normalScale: new T.Vector2(1.12, 1.12),
    roughness: 1,
    roughnessMap: pack(gloss),
    metalness: 0,
    sheen: 0.39,
    sheenRoughness: 0.53,
    sheenColor: 0x4e5057,
  })
  skin.userData.nativePhysical = true
  return skin
}
function umbilicals(k: RecipeKit, group: Group, rad: Group) {
  const bend: ((e: number) => void)[] = []
  let opening = 0
  const { rubber, mat, ring, add, settings } = k
  const graphite = mat('#212227', 0.59, 0.36)
  const braids = sleeve(k)
  settings.tubes = []
  for (let i = 0; i < 2; i++) {
    const y = 104.56 + 16 * i,
      z = 1.39,
      fy = Y + 34.31 - i * 68.62
    const ax = tankX
    function path(span: number, e: number) {
      const ay = fy - e * 26,
        offset = 106 * e,
        end = Z + 6.91 + offset
      const V = (x: number, v: number, t: number) => new T.Vector3(x, -v, t)
      // Two independent centre lines share the same 460 mm target. Keep the
      // three Beziers tangent as the radiator moves. The last 13.3 mm enters
      // the compression fitting along its axis, even at full explosion.
      const mix = (a: number, b: number) => a + (b - a) * e
      const a = V(244.73, y, z)
      const b = V(
        301 + span,
        (y + ay) * 0.5 + (i ? mix(12, -25) : mix(-8, -3.843)),
        i ? mix(7, 78.465) : mix(-68, -20.334),
      )
      const c = V(ax + 48, ay, i ? mix(-8, 87.609) : mix(7, 92.758))
      const h = y - (i ? mix(34, 59.542) : mix(28, 34.842)),
        g = ay + (i ? mix(28.32, 43.9) : mix(27.32, 5.216))
      const slope = i ? mix(0, 0.1863) : mix(0.103, 0.2355)
      const pts = new T.CubicBezierCurve3(
        a,
        V(mix(311, 290), y, z),
        V(b.x, h, b.z - (h + b.y) * slope),
        b,
      ).getPoints(70)
      pts.push(
        ...new T.CubicBezierCurve3(
          b,
          V(b.x, g, b.z - (b.y + g) * slope),
          V(c.x + mix(42, i ? 35.987 : 56), ay, c.z),
          c,
        )
          .getPoints(64)
          .slice(1),
      )
      const landing = end + 13.3
      pts.push(
        ...new T.CubicBezierCurve3(
          c,
          V(ax + mix(21.491, i ? 16.067 : 18.743), ay, c.z),
          V(ax, ay, landing + mix(0.552285, i ? 0.5236 : 0.5518) * (c.z - landing)),
          V(ax, ay, landing),
        )
          .getPoints(59)
          .slice(1),
      )
      for (let n = 0; n < 12; n++) pts.push(V(ax, ay, end + (13.3 * (11 - n)) / 12))
      const curve = new T.CatmullRomCurve3(pts)
      curve.arcLengthDivisions = e ? 360 : 1200
      return curve
    }
    function route(e: number) {
      let lo = -12,
        hi = 184
      for (let j = 0; j < (e ? 15 : 22); j++) {
        const m = (hi + lo) * 0.5
        if (path(m, e).getLength() < 460) lo = m
        else hi = m
      }
      return path((lo + hi) * 0.5, e)
    }
    const c = route(0),
      centre = c.getSpacedPoints(198)
    settings.tubes.push({ length: c.getLength(), outer: 12.47, centre })
    const tube = add(group, new T.TubeGeometry(c, 320, 6.235, 32, false), braids, 0, 0, 0)
    tube.name = 'FEP ' + (i + 1)
    bend.push((e) => {
      const active = e ? route(e) : c
      const g = new T.TubeGeometry(active, 320, 6.235, 32, false)
      for (const attr of ['position', 'normal']) {
        const a = tube.geometry.attributes[attr]!
        a.array.set(g.attributes[attr]!.array)
        a.needsUpdate = true
      }
      tube.geometry.computeBoundingSphere()
      tube.geometry.computeBoundingBox()
      g.dispose()
      settings.tubes![i]!.deployed = active.getLength()
      settings.tubes![i]!.path = active.getSpacedPoints(198)
    })
    for (const [x, r, h] of [
      [227.391, 6.91, 18.979],
      [246.78, 6.95, 5.41],
      [252.21, 6.653, 5.46],
    ] as const) {
      const collar = ring(group, rubber, x, y, z, 3.197, r, h, 0.144)
      collar.rotation.y = Math.PI / 2
      collar.position.z = z
    }
    for (const [d, r, h] of [
      [-0.05, 9.21, 2.57],
      [2.46, 8.04, 4.353],
      [6.805, 7.168, 9.565],
      [16.21, 6.986, 2.178],
    ] as const) {
      ring(rad, graphite, ax, fy, Z + d, d > 6 ? 6.535 : 3.89, r, h, d > 6 ? 0.119 : 0.195)
    }
  }
  settings.articulate = (e: number) => {
    if (e === opening) return
    opening = e
    for (const fn of bend) fn(e)
  }
}
export function loop(k: RecipeKit, lit: ReturnType<typeof import('./water-case.ts').optical>) {
  const rad = k.part('radiator', 196, 0, -26),
    hoses = k.part('hoses', 90)
  const fans = k.part('fan-frames', 265, 0, -26)
  rad.userData.target = 1
  fans.userData.target = 7
  hoses.userData.target = 15
  core(k, rad)
  const rotors = xs.map((x, i) => {
    const p = k.part('impeller-' + (i + 1), 265, 0, -26)
    p.userData.target = 7
    lit.zone('fan' + i)
    // One physical frame per axis, nested in the movable bank. A
    // replacement must not hide its two neighbours or the coolant ports.
    const seat = new T.Group()
    seat.name = 'fan-frame-' + (i + 1)
    fans.add(seat)
    frame(k, seat, x, p, i, lit)
    return p
  })
  umbilicals(k, hoses, rad)
  return { rad, fans, rotors, hoses }
}
