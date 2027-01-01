interface CableFocus {
  point: Triple
  angles: Triple
  size: Pair
}
import type { Pair, Triple } from '@partscope/fit/types'
import type { RecipeKit, FanModel, FanPalette } from './types.ts'
import type { Group, Shape, Material, BufferGeometry } from 'three'
import * as T from 'three'
import { TAU } from './kit.ts'
import { wiredSlide, slKeys, slKeyGeometry, slSlideGeometry } from './fan-slide.ts'

// Both sides use the same 2.54 mm contact grid. The downstream shroud
// carries supply, return and PWM only. Tacho comes from the first fan.
function plug(
  k: RecipeKit,
  p: Group,
  x: number,
  y: number,
  z: number,
  s: number,
  male = false,
  long = false,
): [number, number, number] {
  const { box, slab, slot, rect, mat, tube, tin, black, rubber } = k
  const therm = mat('#222429', 0.05, 0.483),
    l = male ? 12.48 : 15.34
  function stamp(shape: Shape, offset: number, h: number, b: number) {
    const skin = slab(p, therm, shape, 0, h, b, x, y + s * offset)
    skin.rotation.x = (s * Math.PI) / 2
    skin.position.z = z
    skin.position.y -= s * b
    return skin
  }
  const shell = rect(0, 0, male ? 12.94 : 11.31, male ? 7.68 : 5.36, 0.51)
  if (male) {
    slot(shell, 0, 0, 11.72, 6.43, 0.22)
    box(p, therm, x, y + s * 1.877, z - 3.36, 12.41, 3.81, 6.72, 0.21)
  } else {
    for (let i = 0; i < 4; i++) slot(shell, (i - 1.5) * 2.54, 0, 2.07, 2.46, 0.19)
    for (const offset of [-4.92, 2.539])
      box(p, black, x + offset, y + s * 8.756, z + 2.62, 0.851, 12.86, 1.69, 0.142)
  }
  const q = stamp(shell, 0, l, 0.118)
  q.name = male ? 'PWM downstream hood' : '4-pin PWM socket'
  for (let i = 0; i < 4; i++) {
    const u = x + (i - 1.5) * 2.54
    if (male) {
      if (i !== 2) box(p, tin, u, y + s * 7.24, z - 0.32, 0.64, 7.28, 0.64, 0.048).name = 'PWM blade pin'
    } else {
      box(p, rubber, u, y + s * 4.5, z - 1.26, 2.085, 8.76, 2.52, 0.09)
      for (const dir of [-1, 1])
        box(p, tin, u + dir * 0.656, y + s * 11.08, z - 0.99, 0.27, 6.31, 1.98, 0.081).name = 'Crimp contact'
      rowLatch(u, y + s * 6)
    }
    if (!male || i !== 2)
      tube(
        p,
        black,
        [
          [x + (i - 1.5) * 0.6, y - s * 7.07, z],
          [x + 0.65 * (u - x), y - s * 4.19, z],
          [u, y - s * 1.38, z],
          [u, y + s * 0.754, z],
        ],
        0.638,
        13,
      )
  }
  function rowLatch(x: number, y: number) {
    box(p, rubber, x, y, z + 2.66, 1.34, 2.83, 0.061, 0.022)
    box(p, k.steel, x, y + s * 0.54, z + 2.716, 1.064, 1.404, 0.062, 0.018)
  }
  box(p, therm, x, y - s * 7, z - 2.21, 5.81, 4.64, 4.42, 0.61)
  if (long) {
    box(p, therm, x, y - s * 7.57, z - 3.59, 12.55, 16.05, 7.18, 0.86)
    k.mark(p, x, y - s * 7, z + 3.602, 14.23, 5.25, 'be quiet!', 3.3, '#555860').rotation.z = Math.PI / 2
  }
  return [x, y + s * l - 0.963, z]
}
// Historical recipe packages include the unrelieved 1.0.0 rail castings.
function legacyJoin(k: RecipeKit, f: unknown, p: Group, m: FanPalette): CableFocus {
  const { box, W, H, row, gold } = k
  for (const sign of [-1, 1]) {
    const px = sign === 1 ? W : 0,
      v = H / 2
    box(p, m.wall, px - sign * 2.26, v, -10.93, 4.344, 108.86, 21.86, 0.483).name = 'Link rail'
    box(p, m.frame, px - sign * 0.283, v, -9.16, 0.41, 14.07, 18.32, 0.154)
    for (let j = 0; j < 6; j++) {
      const z = (j - 2.5) * 2.53
      box(p, gold, px - sign * 0.072, v, z - 0.816, 0.31, 10.77, 1.632, 0.126).name = 'Slide contact'
      if (sign > 0)
        for (const d of [-1, 1]) row(p, gold, px + 0.054, v + d * 3.7, z - 0.452, 0.772, 1.347, 0.904, 'ball')
    }
    for (const d of [-1, 1]) {
      const y = v + d * 46.54
      box(p, k.black, px - sign * 0.211, y, -7.68, 0.445, 8.37, 15.36, 0.208)
      if (sign > 0) {
        box(p, m.wall, px + 0.612, y, -6.98, 1.275, 4.68, 13.96, 0.222)
        box(p, m.frame, px + 1.772, y, -7.42, 1.106, 7.46, 14.84, 0.212)
      } else {
        for (const edge of [-1, 1])
          box(p, m.frame, px - 0.289, y + edge * 3.478, -7.49, 0.62, 1.81, 14.98, 0.177)
      }
    }
  }
  return { point: [W, H / 2, 0], angles: [-0.35, -1.11, -0.19], size: [34, 39] }
}
function join(k: RecipeKit, p: Group, m: FanPalette): CableFocus {
  const { W, H, add, part, gold, black } = k
  // Slide details use the same centre as the four nominal 105 mm holes.
  // The removable keys do not change that centre or the array pitch.
  const draw = (owner: Group) => (kind: string, geo: BufferGeometry) => {
    const contact = kind === 'pin' || kind === 'land'
    const material = contact
      ? gold
      : kind === 'rim' || kind === 'key'
        ? m.frame
        : kind === 'rail'
          ? m.wall
          : black
    const mesh = add(owner, geo, material, W / 2, H / 2, 0)
    mesh.name = contact ? 'Slide contact' : 'Link rail'
    mesh.userData.slideRole = kind
  }
  slSlideGeometry(draw(p))
  for (const { id, y } of slKeys) {
    const key = part(id, 0, -13)
    key.userData.target = p.userData.target
    slKeyGeometry(y, draw(key))
  }
  // End the two cheeks before the bores, with a backing under each socket.
  for (const sign of [-1, 1]) {
    k.box(p, m.wall, W / 2 + sign * 56.83, H / 2, -10.33, 0.14, 116.8, 20.66, 0.046)
    k.box(p, m.wall, W / 2 + sign * 55.9, H / 2, -10.33, 1.72, 86, 20.66, 0.34)
  }
  return { point: [W, H / 2, 0], angles: [-0.35, -1.11, -0.19], size: [34, 39] }
}
// A rounded folded cable kept outside the swept disk. Solve the return
// bend position against the rated free length. The two passes occupy
// different depth planes, with slack in the bend rather than stretched UVs.
function harness(k: RecipeKit, f: FanModel, p: Group, material: Material, exit: Triple): CableFocus {
  const { H, settings, tube } = k
  const no = f.shape === 'sterrox',
    sw = f.shape === 'wings',
    short = f.shape === 'vapo',
    ribbon = f.shape === 'arctic'
  const [sx, y0, z0] = exit,
    sign = no ? -1 : 1
  const direction = sw ? -1 : 1
  const toZ = (u: number, v: number, z: number): Triple => [sx + sign * u, sw ? H - v : v, z]
  function shape(offset: number) {
    const pack = sw || ribbon,
      y1 = sw ? H - y0 : y0
    const points: Triple[] = [
      [0, y1, z0],
      [6.73, y1, z0],
      [14.87, y1 - 3.99, z0],
      [17, y1 - 12.64, z0],
    ]
    const bend = (u: number, v: number, r: number, d: number, la: number, lb: number, shift = 0) => {
      for (let j = 0; j <= 10; j++) {
        const t = j / 10,
          a = t * Math.PI
        points.push([u + shift * t - d * r * Math.cos(a), v - d * r * Math.sin(a), la + t * (lb - la)])
      }
    }
    const hi = offset + 10,
      lo = H - hi
    bend(27, hi, 10, 1, z0, z0 + 0.48)
    if (pack) {
      bend(27, lo, 10, -1, z0 + 0.48, 0.83, 1.11)
      bend(29.61, hi - 0.88, 11.5, 1, 0.83, 4.27)
    }
    const end = pack ? (sw ? 89 : 73) : short ? 56 : 88
    const u = pack ? 45.2 : 37.84,
      z = pack ? 4.61 : -3.58
    points.push([u, end - 13, z], [u, end, z])
    const pts = points.map((a) => toZ(...a))
    const curve = new T.CatmullRomCurve3(pts.map((q) => new T.Vector3(...q)))
    curve.arcLengthDivisions = 1250
    return { pts, curve, length: curve.getLength(), end: pts.at(-1)! }
  }
  let a = short ? 7.73 : 0,
    b = short ? 39.84 : 26.16
  for (let i = 0; i < 27; i++) {
    const mid = (a + b) / 2
    if (shape(mid).length > f.cable) a = mid
    else b = mid
  }
  const { curve, pts, length, end } = shape((a + b) / 2),
    [x, y, z] = end
  settings.cable = { length, nominal: f.cable, clearance: [], points: pts }
  if (ribbon) {
    for (let i = 0; i < 4; i++) {
      const v = (i - 1.5) * 1.1
      tube(
        p,
        material,
        pts.map(([x, y, z]) => [x, y, z + v]),
        0.562,
        364,
      ).name = 'PWM ribbon'
    }
  } else {
    const braid = tube(p, material, pts, 1.95, 382)
    braid.name = 'Mesh sleeve'
    const jacket = braid.geometry
    const uv = jacket.getAttribute('uv')
    for (let j = 0; j < uv.count; j++) uv.setX(j, (uv.getX(j) * length) / 12.25)
  }
  if (short) {
    const at = (n: number) => curve.getPointAt(n).toArray()
    const [u, v, w] = at(0.516)
    tube(
      p,
      material,
      [
        at(0.42),
        [u + 1.13, v - 0.09, w - 0.3],
        [u + 12.57, v - 3.86, w + 1.75],
        [x + 13.7, y - 18.48, z + 2.19],
        [x + 14.78, y - 6.4, z + 3.22],
      ],
      1.44,
    )
    plug(k, p, x + 14.78, y - 3.71, z + 3.22, direction, true)
  }
  const point = plug(k, p, x, y, z, direction, false, sw)
  return {
    point,
    angles: [-direction * 1.116, 0.225, direction > 0 ? 0.146 : -0.2],
    size: short ? [49, 44] : sw ? [36, 49] : [35, 32],
  }
}
function sleeving(k: RecipeKit) {
  const n = 128,
    data = new Uint8Array(n * n * 4)
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const a = (TAU * (x - y)) / 16,
        b = (TAU * (x + y)) / 16
      const n1 =
        0.5 +
        0.45 *
          Math.sqrt(
            (1 + Math.cos((Math.floor((x - y + 256) / 16) + Math.floor((x + y) / 16)) % 2 ? a : b)) * 0.5,
          )
      const l = Math.round(234 * n1)
      data.set([l, l, l, 255], (x + y * n) * 4)
    }
  const map = new T.DataTexture(data, n, n, T.RGBAFormat)
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = true
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.anisotropy = 8
  map.needsUpdate = true
  k.textures.push(map)
  const v = new T.MeshPhysicalMaterial({
    color: '#26252a',
    map,
    metalness: 0.01,
    bumpMap: map,
    bumpScale: 0.135,
    roughness: 0.69,
    ior: 1.49,
  })
  v.userData.nativePhysical = true
  return v
}
export function harnesses(k: RecipeKit, f: FanModel, m: FanPalette) {
  const { W, H, part, mat, black, tube } = k,
    x = W / 2,
    y = H / 2
  const p = part('pwm', 0)
  p.userData.target = 4
  if (f.reverse) {
    const registered = wiredSlide(f)
    for (let i = 0; i < 6; i++)
      tube(
        p,
        k.rubber,
        [
          [x + 16, y + 6 + i * 0.78, -10.82],
          [x + 27, y + 9 + i * 0.67, -10.82],
          [x + 41, y + 22 + i * 0.6, -10.82],
          [x + 48, y + 31 + i * 0.585, -10.82],
          ...(registered
            ? [
                [x + 55.25, y + 19, -9 + i * 0.97],
                [x + 55.55, y + 4.7, (i - 2.5) * 2.54],
                [W - 3.1, y, (i - 2.5) * 2.54],
              ]
            : ([
                [x + 57, y + 19, -9 + i * 0.97],
                [W - 2, y, -6.4 + i * 2.47],
              ] as Triple[])),
        ] as Triple[],
        0.456,
      ).name = 'Loom'
    return { p, ...(registered ? join(k, p, m) : legacyJoin(k, f, p, m)) }
  }
  const no = f.shape === 'sterrox',
    sw = f.shape === 'wings',
    t = f.shape === 'vapo',
    a = f.shape === 'arctic'
  const z = -f.depth / 2 + 0.63
  const points: Pair[] = no
    ? [
        [-3, 23],
        [-11, 35],
        [-21, 50],
        [-26.5, 56],
        [-32, 58],
        [-43, 58],
        [-60, 58],
      ]
    : sw
      ? [
          [14, -24],
          [29, -28.53],
          [42, -30.7],
          [58, -30.7],
          [63, -30.38],
          [70, -30.38],
        ]
      : t
        ? [
            [22.854, 1.68],
            [30, 8.5],
            [41, 19.5],
            [51.1, 29.9],
            [55, 33],
            [60, 33.8],
          ]
        : [
            [14.2, 14.31],
            [24, 24.27],
            [38.6, 38.95],
            [43.93, 42.66],
            [49.07, 40.28],
            [55.76, 33.44],
            [60, 30],
          ]
  const jacket = a ? black : sleeving(k)
  const route = points.map(([u, v]: [number, number], i): [number, number, number] => [
    u + x,
    v + y,
    z + (i === points.length - 2 ? 2.51 : i === points.length - 1 ? 4.44 : 0),
  ])
  const colors = no
    ? ['#1c191c', '#d5a239', '#158456', '#3681b4'].map((c) => mat(c, 0.034, 0.479))
    : [black, black, black, black]
  for (let i = 0; i < 4; i++) {
    const stride = (i - 1.5) * 1.11
    tube(
      p,
      colors[i]!,
      route.map(([u, v, z]: [number, number, number], j): [number, number, number] => {
        const end = j >= route.length - 2
        return [
          u + (end || sw ? 0 : stride * 0.812),
          v + (end ? 0 : sw ? stride : no ? stride * 0.55 : -stride * 0.581),
          z + (end ? stride : 0),
        ]
      }),
      0.533,
      42,
    ).name = 'Loom'
  }
  // Keep the permanent internal loom separate from the loose, folded cable
  // photographed for the catalog. That loose pose is not a routed PC harness.
  const start = p.children.length
  const cable = harness(k, f, p, jacket, route.at(-1)!)
  for (const node of p.children.slice(start)) node.userData.fitLoose = true
  return { p, ...cable }
}
