import type { Triple } from '@partscope/fit/types'
import type { RecipeKit, FanModel } from './types.ts'
import type { Matrix4, Group, Material } from 'three'
import * as T from 'three'
import { TAU } from './kit.ts'

// One radial tooth and its return yoke. The lamination edges, insulator,
// enamelled copper and carrier are separate components in the dismantled motor.
function winding(
  k: RecipeKit,
  p: Group,
  f: FanModel,
  x: number,
  y: number,
  low: number,
  high: number,
  R: number,
) {
  const { row, mat, slab, path, tube } = k,
    mid = (low + high) / 2,
    half = (high - low) / 2,
    step = TAU / f.radial
  const enamel = new T.MeshPhysicalMaterial({
    color: '#d5784a',
    metalness: 0.84,
    roughness: 0.226,
    clearcoat: 0.38,
    clearcoatRoughness: 0.225,
  })
  enamel.userData.nativePhysical = true
  enamel.name = 'Copper · enamel'
  const core = mat('#7d8180', 0.81, 0.41),
    shim = mat('#424446', 0.63, 0.45),
    liner = mat('#302828', 0.06, 0.55)
  const w = f.radial === 4 ? 2.95 : 2.04
  const start = 7.57,
    span = R - start - 2.45,
    turns = Math.max(10, Math.floor(span / 0.374))
  const template: T.TubeGeometry[] = []
  for (let layer = 0; layer < 2; layer++) {
    const r1 = w + 0.461 + 0.366 * layer,
      r2 = half + 0.449 + 0.366 * layer,
      points: number[][] = [],
      r = 0.98
    for (let corner = 0; corner < 4; corner++) {
      const a = (corner * TAU) / 4
      for (let i = 0; i <= 5; i++) {
        const t = a + (i * TAU) / 20
        points.push([
          0,
          Math.sign(Math.cos(a + 0.4)) * (r1 - r) + r * Math.cos(t),
          Math.sign(Math.sin(a + 0.4)) * (r2 - r) + r * Math.sin(t),
        ])
      }
    }
    template.push(
      new T.TubeGeometry(
        new T.CatmullRomCurve3(
          points.map((q) => new T.Vector3(...q)),
          true,
          'centripetal',
        ),
        64,
        0.164,
        12,
        true,
      ),
    )
  }
  const matrices: Matrix4[] = []
  const stamp = (r: number, a: number) =>
    new T.Matrix4().makeRotationZ(a).setPosition(r * Math.cos(a), r * Math.sin(a), mid)
  for (let i = 0; i < f.radial; i++) {
    const a = (i + 0.5) * step
    const r0 = (6.1 + R - 2) / 2
    row(p, core, x + r0 * Math.cos(a), y - r0 * Math.sin(a), low, R - 7.65, 2 * w, high - low, 'bevel', a)
    for (const s of [1, -1])
      row(
        p,
        liner,
        x + r0 * Math.cos(a),
        y - r0 * Math.sin(a),
        s === 1 ? high - 0.05 : low - 0.28,
        R - 7.68,
        2 * w + 0.52,
        0.33,
        'bevel',
        a,
      )
    for (let j = 0; j < turns; j++) matrices.push(stamp(start + ((j + 0.5) * span) / turns, a))
    const pole = (min: number, max: number, angle = 0.384) =>
      path(
        [max, min].flatMap((r, side) =>
          Array.from({ length: 17 }, (_, j): [number, number] => {
            const b = a + (side ? -1 : 1) * angle * step * (j / 8 - 1)
            return [x + r * Math.cos(b), y - r * Math.sin(b)]
          }),
        ),
      )
    slab(p, core, pole(R - 2.23, R - 0.086), low, high - low, 0.085).name = 'Pole shoe'
    for (let j = 1; j < 17; j++) {
      const shift = (j * (high - low)) / 17
      slab(p, shim, pole(R - 0.116, R + 0.013, 0.379), low + shift, 0.056, 0).name = 'Lamination'
    }
    const pos = (r: number, side: number, h: number): [number, number, number] => [
      x + r * Math.cos(a) - Math.sin(a) * side,
      y - r * Math.sin(a) - Math.cos(a) * side,
      h,
    ]
    tube(
      p,
      enamel,
      [
        pos(R - 2.91, w, low),
        pos(R - 2.31, w + 1.2, low - 1),
        pos(R - 1.93, w + 1.96, low - 1.22),
        pos(R - 1.52, w + 2.26, low - 1.79),
      ],
      0.135,
      10,
    )
  }
  for (let i = 0; i < 2; i++) {
    const group = k.instances(p, enamel, template[i]!, matrices, 'Winding ' + (i + 1))
    matrices.forEach((v, j) => {
      group.setColorAt(
        j,
        new T.Color(i && j % 2 ? '#f7e1d7' : i ? '#fffbf8' : '#ce9580').multiplyScalar(
          0.965 + 0.235 * Math.sin(j * 1.876),
        ),
      )
    })
  }
}
function controller(k: RecipeKit, p: Group, f: FanModel, z: number, R: number) {
  const { ring, W, H, row, cap, mat, steel, tin, black, gold } = k,
    x = W / 2,
    y = H / 2
  const solder = mat(f.shape === 'arctic' ? '#126341' : '#1f342e', 0.1, 0.417)
  ring(p, solder, x, y, z, 5.33, R + 0.18, 0.83, 0.07).name = 'Motor PCB'
  const h = z + 0.84
  const place = (r: number, a: number): [number, number] => [x + r * Math.cos(a), y - r * Math.sin(a)]
  // Schematic driver package on board, hidden in normal assembly.
  for (let i = 0; i < 4; i++) {
    const a = (i * TAU) / 4,
      [u, v] = place(R - 2.44, a)
    if (i === 0) {
      row(p, black, u, v, h, 3.87, 5.57, 1.06)
      for (const dir of [-1, 1])
        for (let m = 0; m < 4; m++) row(p, tin, u + dir * 2.09, v + (m - 1.5) * 1.27, h, 0.75, 0.46, 0.66)
    } else for (let m = 0; m < 4; m++) cap(p, ...place(R - 1.6 - m * 0.86, a), h, 0.47, 1.16)
    for (let m = 0; m < 3; m++)
      row(p, gold, ...place(R - 0.56, a + 0.15 + 0.063 * m), h, 0.59, 0.59, 0.023, 'round')
  }
  for (let i = 0; i < f.radial; i++) {
    const a = ((i + 0.5) * TAU) / f.radial
    for (let m = 0; m < 2; m++) {
      const [u, v] = place(R - 2.29, a + 0.122 * m)
      row(p, steel, u, v, h, 1.35, 1.35, 0.09, 'round')
      row(p, tin, u, v, h, 0.86, 0.86, 0.92, 'ball')
    }
  }
}
// The same dimensions drive the closed assembly and a half-section used by
// the bearing close-up. No second bearing or diagram in the physical BOM.
function cartridge(k: RecipeKit, p: Group, f: FanModel, lo: number, hi: number, cut: boolean, axle?: Group) {
  const { mat, ring, cylinder, slab, path, steel, chrome, black, gold, alu, tube, W, H } = k
  const x = W / 2,
    y = H / 2,
    dbb = f.id === 'p12-max-dbb',
    sso = f.shape === 'sterrox',
    vapo = f.shape === 'vapo'
  const inner = (r: number, a: number): [number, number] => [x + r * Math.cos(a), y - r * Math.sin(a)]
  const bearing = (
    m: Material,
    z: number,
    i: number,
    o: number,
    h: number,
    bevel = 0.038,
    name = 'Bearing seat',
  ) => {
    const b = Math.min(bevel, (o - i) * 0.28, h * 0.37)
    if (!cut) {
      ring(p, m, x, y, z, i + b, o - b, h, b).name = name
      return
    }
    const edge = (r: number, s: boolean) =>
      Array.from({ length: 65 }, (_, j) => inner(r, ((s ? 64 - j : j) * Math.PI) / 64))
    slab(p, m, path([...edge(o - b, false), ...edge(i + b, true)]), z, h, b).name = name + ' section'
  }
  const bronze = mat('#bd8a52', 0.77, 0.34),
    race = mat('#a2a6a7', 0.88, 0.249)
  const ferrite = mat('#413f43', 0.37, 0.44)
  const holder = 5.16
  bearing(alu, lo, 4.62, holder, hi - lo, 0.073)
  bearing(steel, lo, 1.86, 4.66, 0.41)
  if (dbb) {
    const z1 = lo + 0.47,
      z2 = hi - 3.8
    for (const z of [z1, z2]) {
      bearing(race, z, 1.58, 2.31, 3.78, 0.13, 'Inner race')
      bearing(race, z, 3.94, 4.62, 3.78, 0.13, 'Outer race')
      for (const d of [0, 1]) bearing(black, z + 0.25 + d * 2.91, 2.36, 3.91, 0.29, 0.054, 'Seal')
      for (const d of [-1, 1]) bearing(bronze, z + 1.831 + d * 0.646, 2.58, 3.64, 0.119, 0.015, 'Cage')
      for (let i = 0; i < 8; i++) {
        const a = (i * TAU) / 8
        if (cut && Math.sin(a) < -0.1) continue
        const [u, v] = inner(3.124, a)
        const q = k.add(p, new T.SphereGeometry(0.802, 32, 16), chrome, u, v, z + 1.889)
        q.name = 'Bearing ball'
      }
    }
    bearing(black, z1 + 3.83, 3.33, 4.41, z2 - z1 - 3.91, 0.068, 'Spacer')
  } else {
    const magnet = sso || vapo || f.reverse
    const start = lo + (magnet ? 2.74 : 1.42)
    if (magnet) {
      bearing(ferrite, lo + 0.47, 1.72, 4.56, 2.03, 0.082, 'Stabilising magnet')
      bearing(steel, lo + 2.46, 1.91, 4.52, 0.25)
    }
    bearing(black, lo + 0.55, 1.56, 1.72, start - lo - 0.61, 0.018, 'Thrust washer')
    bearing(bronze, start, 1.745, 4.61, hi - start - 0.77, 0.07, 'Hydrodynamic sleeve')
    bearing(black, hi - 0.76, 1.76, 4.5, 0.667, 0.08, 'Oil seal')
    bearing(gold, hi - 0.099, 2.26, 3.84, 0.101, 0.022)
    if (cut) {
      // Axially opposed oil grooves, schematic rather than a claimed pattern.
      const oil = mat('#56422c', 0.43, 0.32)
      for (let i = 0; i < 15; i++) {
        const a = (i * Math.PI) / 15
        const h = hi - 0.77 - start
        const run = (t: number, d: number): Triple => [...inner(1.744, a + 0.158 * d), start + h * t]
        tube(
          p,
          oil,
          [run(0.042, 0), run(0.255, 0.58), run(0.47, 1), run(0.53, 1), run(0.745, 0.58), run(0.958, 0)],
          0.051,
          20,
        )
      }
    }
  }
  if (cut) {
    if (!axle) throw Error('Shaft section needs an axle')
    cylinder(axle, chrome, x, y, lo - 0.47, 1.538, hi - lo + 3.87, 96).name = 'Rotor shaft section'
    ring(axle, gold, x, y, hi + 1.96, 1.55, 2.68, 0.93, 0.111)
    ring(p, steel, x, y, lo - 0.48, 1.54, 2.4, 0.358)
  }
}
export function driveTrain(k: RecipeKit, f: FanModel) {
  const { W, H, part, ring, steel, settings } = k
  const x = W / 2,
    y = H / 2,
    z = -f.depth / 2,
    R = f.hub - 5.27
  const motor = part('motor', 12),
    bearing = part('bearing', 23),
    section = part('bearing-section', 0)
  const bottom = z + 2.48,
    cap = f.depth / 2 - 3.52,
    lo = bottom + 0.66,
    hi = cap - 1.53
  motor.userData.target = 0
  bearing.userData.target = 6
  section.userData.inspectOnly = 6
  section.userData.target = 6
  controller(k, motor, f, bottom, R + 2.31)
  ring(motor, steel, x, y, bottom + 1.96, 5.376, 7.37, hi - bottom - 2.13, 0.099)
  winding(k, motor, f, x, y, bottom + 3.51, hi - 0.97, R)
  cartridge(k, bearing, f, lo, hi, false)
  const axle = part('shaft-section', 0)
  axle.userData.inspectOnly = 6
  axle.userData.target = 6
  section.userData.shiftSection = -(hi - lo + 2.94) * 0.5
  axle.userData.shiftSection = (hi - lo + 2.94) * 0.5
  cartridge(k, section, f, lo, hi, true, axle)
  settings.axial = { bottom, cap, lo, hi, R }
  return { motor, bearing, section }
}
export function bell(k: RecipeKit, p: Group, f: FanModel, housing: Material) {
  const { W, H, ring, mat, cylinder, chrome, alu, settings } = k,
    x = W / 2,
    y = H / 2
  const { R, bottom, lo, cap } = settings.axial!
  const lower = bottom + 2.035
  const magnet = mat('#373338', 0.39, 0.462)
  ring(p, magnet, x, y, lower + 0.19, R + 0.77, R + 3.08, cap - lower - 0.32, 0.126).name = 'Magnet ring'
  ring(p, alu, x, y, lower + 0.05, R + 3.27, R + 4.25, cap - lower, 0.103).name = 'Rotor bell'
  ring(p, housing, x, y, lower, R + 4.55, f.hub - 0.27, cap - lower + 0.82, 0.268).name = 'Rotor skirt'
  cylinder(p, housing, x, y, cap, f.hub, 1.31, 128).name = 'Rotor crown'
  cylinder(p, chrome, x, y, lo - 0.51, 1.538, cap - lo + 0.86, 96).name = 'Rotor shaft'
  ring(p, chrome, x, y, cap - 1.27, 1.57, 3.02, 1.37, 0.124).name = 'Shaft collar'
}
