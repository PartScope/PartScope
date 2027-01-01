import type { Pair } from '@partscope/fit/types'
import type { RecipeKit, PrintDrawing, PrintContext } from './types.ts'
import type { MeshBasicMaterial, Color, Material, Group } from 'three'
import * as T from 'three'
import { rotor } from './rotor.ts'
import { fanXs as X, fanY as Y, motorAt, anchors, coolerZ } from './astral-pcb.ts'
import { yz } from './gpu-ports.ts'
import { TAU } from './kit.ts'

// ROG emblem is a vector ink mask confined to the hub label and nameplates.
function eye(g: PrintContext, x: number, y: number, w: number, h: number, clr: string) {
  if (!g?.beginPath) return
  g.save()
  g.translate(x, y)
  g.scale(w / 100, h / 49)
  g.fillStyle = clr
  g.beginPath()
  g.moveTo(0, 0)
  g.lineTo(13, 25)
  g.quadraticCurveTo(2, 18, 0, 0)
  g.fill()
  g.beginPath()
  g.moveTo(11, 5)
  g.lineTo(24, 15)
  g.quadraticCurveTo(28, 18, 32, 16)
  g.bezierCurveTo(64, 2, 77, 0, 96, 10)
  g.bezierCurveTo(76, 6, 56, 17, 31, 23)
  g.quadraticCurveTo(22, 25, 26, 36)
  g.quadraticCurveTo(13, 23, 11, 5)
  g.fill()
  g.beginPath()
  g.moveTo(98, 18)
  g.quadraticCurveTo(94, 23, 91, 23)
  g.quadraticCurveTo(60, 21, 33, 28)
  g.quadraticCurveTo(47, 40, 56, 41)
  g.quadraticCurveTo(68, 42, 77, 31)
  g.lineTo(50, 31)
  g.quadraticCurveTo(73, 26, 91, 27)
  g.quadraticCurveTo(75, 48, 57, 49)
  g.quadraticCurveTo(43, 46, 27, 27)
  g.quadraticCurveTo(63, 12, 98, 18)
  g.fill()
  g.restore()
}
function revolved(
  k: RecipeKit,
  p: Group,
  m: Material,
  x: number,
  y: number,
  z: number,
  points: Pair[],
  back = false,
  segments = 156,
) {
  const shape = points.map(([r, h]: [number, number]) => new T.Vector2(r, h * (back ? -1 : 1)))
  if (!back) shape.reverse()
  const g = new T.LatheGeometry(shape, segments)
  const o = k.add(p, g, m, x, y, z)
  o.rotation.x = Math.PI / 2
  return o
}
function letterArc(
  k: RecipeKit,
  p: Group,
  x: number,
  y: number,
  z: number,
  r: number,
  s: string,
  start: number,
  length: number,
  isRear: boolean,
) {
  // Lettering is etched on the curved bright edge rather than painted on
  // the blades. Each glyph has its own tangent to the reference circle.
  ;[...s].forEach((c, i) => {
    if (c === ' ') return
    const a = start + (length * i) / (s.length - 1)
    const q = k.mark(p, x + r * Math.cos(a), y - r * Math.sin(a), z, 3.19, 2.74, c, 2.37, '#3a3a3b', isRear)
    q.rotation.order = 'YXZ'
    q.rotation.z = isRear ? Math.PI / 2 - a : a - Math.PI / 2
  })
}
export function astralCase(k: RecipeKit) {
  // Keep meshes in part-local coordinates. Viewer explosion rewrites part
  // positions every frame, and the rotor pivot is always on its local Z axis.
  const at = (z: number) => coolerZ + z
  const {
    part,
    path,
    bore,
    rect,
    slot,
    box,
    ring,
    mat,
    row,
    steel,
    black,
    tin,
    slab,
    cylinder,
    screw,
    mark,
    print,
  } = k
  const frame = part('shroud', 176),
    back = part('backplate', -71),
    tail = part('tail-fan', -71),
    lights = part('aura-bar', 176)
  frame.userData.target = 0
  back.userData.target = 8
  tail.userData.target = 7
  lights.userData.target = 27
  const casting = k.surface('anodized', '#49494a'),
    gasket = k.surface('rubber', '#202021'),
    satin = k.surface('satinAl', '#969595')
  const plate = k.surface('anodized', '#39393b'),
    chamfer = k.surface('cnc', '#909090', { radial: true, roughness: 0.23 }),
    nickel = k.surface('nickel')
  const hub = k.surface('blackAnodized', '#313132'),
    arm = k.surface('polymer', '#171717'),
    finish = k.surface('brushed', '#878684', { radial: true, roughness: 0.29 })
  const fan = k.surface('rotorPA')
  fan.side = T.DoubleSide
  fan.userData.nativePhysical = true
  const rotors: Group[] = []
  const foil = (t: number) => ({
    sweep: 0.095 * t + 0.3 * t * t + 0.176 * t ** 6,
    halfWidth: 0.354 - 0.076 * t + 0.063 * Math.sin(t * Math.PI),
    pitch: 12.69 - 2.74 * t,
    camber: 3.75 - 0.4 * t,
    thickness: 0.635 - 0.235 * t,
    rise: -0.2 + 0.68 * Math.sin(t * Math.PI),
  })
  function mount(x: number, y: number, p: Group, direction: number, reverse = false) {
    const g = reverse ? back : frame
    const R = reverse ? 50.48 : 51.88,
      eyeR = R + 1.96,
      d = reverse ? -1 : 1
    const height = at(reverse ? -27.47 : 27.37)
    // Rotor hoop is bonded to blade tips. The gap outside it stays open.
    rotor(k, p, x, y, height, {
      R,
      hub: 17.36,
      count: 7,
      material: fan,
      hand: direction,
      reverse,
      profile: foil,
      index: direction > 0 ? 0.038 : 0.136,
    })
    revolved(
      k,
      p,
      fan,
      x,
      y,
      height,
      [
        [R - 0.2, -4.98],
        [R + 1.04, -5.28],
        [R + 1.16, 4.94],
        [R + 0.76, 5.53],
        [R - 0.21, 5.68],
        [R - 0.2, -4.98],
      ],
      reverse,
    )
    const zz = (v: number, h: number) => height + (reverse ? -v - h : v)
    cylinder(p, arm, x, y, zz(-6.65, 14.75), 17.87, 14.75, 120)
    revolved(
      k,
      p,
      finish,
      x,
      y,
      height,
      [
        [16.16, 7.83],
        [17.94, 7.83],
        [17.94, 8.16],
        [17.12, 8.91],
        [16.16, 8.91],
        [16.16, 7.83],
      ],
      reverse,
      112,
    )
    ring(p, nickel, x, y, zz(8.784, 0.336), 15.94, 17.13, 0.336, 0.063)
    cylinder(p, hub, x, y, zz(8.09, 0.97), 16.13, 0.97, 116)
    ring(p, nickel, x, y, zz(9.064, 0.052), 15.43, 15.65, 0.052, 0.011)
    const hubInk = print(
      p,
      x,
      y,
      height + 9.133 * d,
      26.23,
      13.71,
      (t, l, g) => eye(g, 0.31, 0.52, 25.35, 12.26, '#d2d1ce'),
      reverse,
      55,
    )
    if (reverse) hubInk.rotation.set(Math.PI, 0, 0)
    const start = at(reverse ? -19.79 : 17.48)
    cylinder(g, arm, x, y, start, 15.77, 2.29, 88)
    const n = reverse ? 3 : 4
    for (let i = 0; i < n; i++) {
      const a = (i * TAU) / n + (reverse ? 0.55 : 0.786)
      for (const s of [-1, 1]) {
        const xx = x + 34.67 * Math.cos(a) - 3.26 * s * Math.sin(a)
        const yy = y - 34.67 * Math.sin(a) - 3.26 * s * Math.cos(a)
        box(g, arm, xx, yy, start, 39.8, 2.5, 1.98, 0.39).rotation.z = a
      }
      box(
        g,
        arm,
        x + 14.33 * Math.cos(a),
        y - 14.33 * Math.sin(a),
        start,
        12.77,
        8.27,
        2.13,
        0.68,
      ).rotation.z = a
      if (i < 3)
        screw(
          g,
          x + 17.94 * Math.cos(a),
          y - 17.94 * Math.sin(a),
          reverse ? start : start + 2.1,
          1.36,
          reverse,
          tin,
        )
    }
    ring(g, gasket, x, y, at(reverse ? -36.42 : 17.33), eyeR, eyeR + (reverse ? 1.14 : 1.39), 19.247, 0.209)
    const hero = x === X[2]
    const lip = reverse ? 52.45 : 53.84,
      top = at(reverse ? -37.787 : hero ? 37.795 : 37.09)
    const end = hero ? lip + 5.89 : lip + 2.77
    const rimBase = reverse ? -1.547 : -3.84
    const profile: [number, number][] = [
      [lip, rimBase],
      [lip + 0.31, -0.91],
      [lip + 0.88, -0.173],
      [lip + 1.58, 0],
      [end - 0.27, 0],
      [end, -0.381],
      [end, rimBase],
      [lip, rimBase],
    ]
    revolved(k, g, hero ? finish : chamfer, x, y, top, profile, reverse)
    if (!hero) {
      const collar: [number, number][] = [
        [55.91, -1.56],
        [55.91, -0.19],
        [56.56, -0.139],
        [56.94, -0.49],
        [57.07, -1.61],
        [55.91, -1.56],
      ]
      revolved(k, g, nickel, x, y, top, collar)
    }
    ring(g, steel, x, y, top - (reverse ? 0.04 : 0.32), lip + 0.851, lip + 1.317, 0.355, 0.065)
    if (hero) {
      const a = reverse ? 0.92 : 2.367,
        b = reverse ? -2.359 : -0.835
      const curve = (r: number, rev: boolean) =>
        Array.from({ length: 88 }, (_, i): [number, number] => {
          const t = a + (b - a) * (rev ? 1 - i / 87 : i / 87)
          return [x + r * Math.cos(t), y - r * Math.sin(t)]
        })
      const s = path([...curve(end - 0.389, false), ...curve(lip + 1.73, true)])
      slab(g, nickel, s, reverse ? top - 0.134 : top - 0.062, 0.179, 0.038)
      letterArc(
        k,
        g,
        x,
        y,
        top + d * 0.159,
        lip + 3.68,
        reverse ? 'REPUBLIC  OF  GAMERS' : "25°07'37.0'' N 121°28'13.6'' E",
        a - 0.124,
        b - a + 0.23,
        reverse,
      )
      for (const t of [a, b])
        box(
          g,
          gasket,
          x + (lip + 3.6) * Math.cos(t),
          y - (lip + 3.6) * Math.sin(t),
          reverse ? top - 0.213 : top - 0.036,
          5.29,
          0.67,
          0.241,
          0.048,
        ).rotation.z = t
    }
  }
  X.forEach((x, i) => {
    const p = part('axial-' + i, 176)
    rotors.push(p)
    mount(x, Y, p, i === 1 ? -1 : 1)
  })
  mount(...motorAt, tail, 1, true)
  // The cast outside rail is a frame with real negative space. Only the
  // first two fans have a full-height bead-blasted silver web.
  const sh = path([
    [9.81, 6.74],
    [16.38, 0.49],
    [350.81, 0.49],
    [357.13, 6.91],
    [357.13, 126.26],
    [350.07, 133.69],
    [16.92, 133.69],
    [9.81, 126.99],
  ])
  const gap = path(
    [
      [14.298, 10],
      [18.72, 6.13],
      [218.03, 6.13],
      [240.34, 28.47],
      [250.36, 38.265],
      [252.64, 35.477],
      [235.56, 16.63],
      [226.04, 6.13],
      [346.86, 6.13],
      [351.49, 10.69],
      [351.49, 123.02],
      [347.52, 127.97],
      [339.16, 127.97],
      [333.81, 121.42],
      [330.38, 124.08],
      [333.78, 127.97],
      [18.25, 127.97],
      [14.298, 124.47],
    ],
    new T.Path(),
  )
  sh.holes.push(gap)
  slab(frame, casting, sh, at(27.11), 8.41, 0.421)
  const arc = Array.from({ length: 65 }, (_, i): [number, number] => {
    const a = 2.502 + ((4.314 - 2.502) * i) / 64
    return [X[2] + 59.793 * Math.cos(a), Y - 59.793 * Math.sin(a)]
  })
  const web = path([
    [12.77, 15.97],
    [16.93, 11.92],
    [228.49, 11.92],
    [248.84, 31.61],
    ...arc,
    [276.4, 122.88],
    [16.72, 122.88],
    [12.77, 118.67],
  ])
  for (const x of X.slice(0, 2)) bore(web, x, Y, 54.12)
  slab(frame, satin, web, at(30.23), 5.51, 0.166)
  for (const [x, y, len] of [
    [125.59, 27.07, 32.66],
    [125.59, 105.49, 32.66],
    [225.9, 26.16, 17.83],
    [230.88, 105.68, 24.74],
  ] as const) {
    box(frame, finish, x, y, at(35.738), len, 0.355, 0.09, 0.044)
    box(frame, nickel, x, y + 0.23, at(35.742), len, 0.117, 0.084, 0.04)
  }
  for (const a of [14.51, 119.91]) {
    const d = a > 50 ? -1 : 1
    box(frame, finish, 27.24, a, at(35.758), 13.83, 0.86, 0.094, 0.039)
    box(frame, finish, 17.49, a + 2.62 * d, at(35.769), 8.45, 0.812, 0.084, 0.034).rotation.z = 0.812 * d
  }
  const badge = path([
    [105.77, 15.68],
    [136.47, 15.68],
    [142.22, 20.84],
    [111.41, 20.84],
  ])
  slab(frame, steel, badge, at(35.725), 0.337, 0.049)
  print(
    frame,
    123.84,
    18.23,
    at(36.09),
    30.1,
    4.61,
    (t, q, g) => {
      eye(g, 2.11, 0.63, 7.19, 3.42, '#343234')
      t('REPUBLIC OF', 17.55, 1.33, 1.64, '#383537', 14.91, 800)
      t('GAMERS', 16.07, 3.18, 1.71, '#383537', 12.31, 800)
    },
    false,
    72,
  )

  // Return flanges close only the two narrow sides. The remaining area
  // has uninterrupted lateral exhaust and an active strip on the top rail.
  for (const y of [2.96, 131.27]) {
    box(frame, casting, 183.71, y, at(23.707), 339.55, 4.61, 6.572, 0.56)
    for (const x of [21.91, 155.67, 276.01, 344.19])
      box(frame, gasket, x, y < 50 ? 7.965 : y, at(17.54), 13, y < 50 ? 2.824 : 4.52, 6.24, 0.57)
  }
  for (const x of [12.51, 353.88])
    for (const y of [9.27, 124.32]) {
      // Relief over the PCB edge and HDMI stacks. The corner stays end
      // on the backplate, while the I/O-side column steps above the sockets.
      const start = x < 20 ? (y < 30 ? -31.86 : 5.08) : -36.23
      box(frame, plate, x, y, at(start), 5.38, 8.35, 29.6 - start, 0.786)
      if (x < 20) box(frame, plate, x, y, at(-36.23), 5.38, 8.35, 1.94, 0.32)
      ring(frame, black, x, y, at(-36.24), 1.2, 2.41, 0.974, 0.08)
    }
  // Three diagonal vents by the bracket, and the tail opening with two
  // threaded brace holes. The third hole is on the bent corner.
  // Lower bracket relief. It opens out to the left rather than enclosing
  // the HDMI stack inside a full-width end wall.
  const endWall = path([
    [-35.87, 8.79],
    [31.33, 8.79],
    [31.33, 125.49],
    [8.02, 125.49],
    [8.02, 41.33],
    [5.19, 39.03],
    [-35.87, 39.03],
  ])
  for (const a of [
    [
      [-28, 14],
      [-21, 14],
      [-8.72, 26.28],
      [-8.72, 33.28],
    ],
    [
      [-15.66, 14],
      [-8.7, 14],
      [5.79, 28.49],
      [5.79, 35.45],
    ],
    [
      [-3.31, 14],
      [3.59, 14],
      [6.31, 16.72],
      [6.31, 23.62],
    ],
  ] satisfies Pair[][])
    endWall.holes.push(path(a, new T.Path()))
  yz(k, frame, casting, endWall, 10.17, 2.312, 0.248).position.z = coolerZ
  const cap = rect(-0.455, 67.2, 70.906, 118.15, 2.41)
  slot(cap, 2.14, 67.2, 29.85, 113.33, 0.735)
  for (const y of [60.93, 92.67, 122.41]) bore(cap, -19.49, y, 1.32)
  yz(k, frame, casting, cap, 354.18, 3.08, 0.234).position.z = coolerZ
  for (const y of [60.93, 92.67, 122.41]) {
    const s = rect(-19.49, y, 4.54, 4.54, 2.12)
    bore(s, -19.49, y, 1.05)
    yz(k, frame, black, s, 351.227, 3.583).position.z = coolerZ
  }
  // Top light guide with separate front windows and reflector channels.
  const strip = mat('#dcdce5', 0.04, 0.33)
  const emitters: { m: MeshBasicMaterial; color: Color; t: number }[] = [],
    ends = [0x3532fb, 0x5d33fa, 0x9143fe, 0xec42f9]
  function lit(t: number) {
    const mix = Math.max(0, Math.min(2.999, t * 3)),
      a = Math.floor(mix)
    const color = new T.Color(ends[a]).lerp(new T.Color(ends[a + 1]), mix - a)
    const m = new T.MeshBasicMaterial({ color })
    m.userData.nativePhysical = true
    emitters.push({ m, color, t })
    return m
  }
  box(lights, black, 182.63, 3.68, at(16.92), 329.14, 5.41, 6.65, 0.816)
  box(lights, strip, 182.65, 2.13, at(18.05), 327.26, 3.29, 4.32, 0.56)
  for (let i = 0; i < 44; i++) {
    const x = 22.29 + i * 7.461
    row(lights, lit(i / 43), x, 0.355, at(18.29), 7.476, 0.49, 3.59, 'box')
  }
  for (const [x, w] of [
    [44.71, 43.32],
    [104.68, 54.75],
    [176.3, 62.08],
  ] as const) {
    const profile = (h: number, margin: number) =>
      path([
        [x - w / 2, 6.853 + margin],
        [x + w / 2, 6.853 + margin],
        [x + w / 2 + h, 6.853 + margin + h],
        [x - w / 2 + h, 6.853 + margin + h],
      ])
    slab(lights, black, profile(4.241, 0), at(26.81), 5.04, 0.125)
    slab(lights, lit((x - 30) / 196), profile(1.83, 0.52), at(31.79), 0.42, 0.132)
  }
  const lightsource: { lamp: T.PointLight; t: number; base: T.Color }[] = []
  for (const [x, y, L, i] of [
    [49, 13, 37, 0],
    [121, 13, 36, 1],
    [189, 13, 37, 2],
    [269, -4, 21, 3],
  ] as const) {
    const lamp = new T.PointLight(ends[i], 0, 77, 2)
    lamp.position.set(x - k.W / 2, k.H / 2 - y, at(L))
    lights.add(lamp)
    lightsource.push({ lamp, t: (x - 22.29) / 321, base: lamp.color.clone() })
  }
  k.settings.light = (on, scale: number, rig) => {
    for (const { m, color, t } of emitters) {
      if (on) {
        rig?.sample(m.color, 'rail', t, color)
        m.color.multiplyScalar(2.17)
      } else m.color.setHex(0x4b4652)
    }
    for (const { lamp, t, base } of lightsource) {
      if (on) rig?.sample(lamp.color, 'rail', t, base)
      lamp.intensity = on ? 687 * scale ** 2 : 0
    }
  }
  const stripe = print(frame, 79.22, 0.034, at(29.27), 118.27, 10.37, (t, l, g) => {
    eye(g, 0.2, 0.89, 18.93, 9.18, '#a8a6a6')
    t('GEFORCE RTX', 67.61, 5.33, 10.31, '#c1c1c4', 94.56, 800)
  })
  stripe.rotation.x = -Math.PI / 2
  box(frame, steel, 264.49, 0.331, at(24.77), 159.51, 0.471, 4.81, 0.19)
  mark(
    frame,
    264.49,
    0.051,
    at(27.09),
    153.66,
    3.74,
    'R  E  P  U  B  L  I  C     O  F     G  A  M  E  R  S',
    2.64,
    '#313034',
  ).rotation.x = -Math.PI / 2
  // Backplate with a profiled relief for the spring, a shared rotor opening
  // and a corner aperture beyond the trailing edge of the circuit board.
  const cut = path([
    [10.24, 8.06],
    [18.04, 0.96],
    [229.48, 0.96],
    [231.75, 3.14],
    [231.75, 11.87],
    [251.46, 11.87],
    [251.46, 3.13],
    [253.62, 0.96],
    [349.17, 0.96],
    [356.58, 7.82],
    [356.58, 126.61],
    [348.8, 132.7],
    // The metal ends about 6.8 mm past the BKT2 centre. The visible
    // strip beside this ear is the PCB, confirmed by both rear views.
    ...Array.from({ length: 9 }, (_, i): [number, number] => {
      const a = (i * Math.PI) / 16
      return [27.69 - Math.sin(a), 133.7 - Math.cos(a)]
    }),
    [26.69, 140.95],
    ...Array.from({ length: 25 }, (_, i): [number, number] => {
      const a = (i * Math.PI) / 48
      return [15.1 - 4.86 * Math.sin(a), 136.09 + 4.86 * Math.cos(a)]
    }),
  ])
  // The complete rear trim seats in the cutout, above the motor cage.
  bore(cut, ...motorAt, 58.5)
  for (const d of [-1, 1]) {
    const corner: [number, number][] = [
      [325.47, 14.1],
      [332.49, 7.62],
      [343.88, 7.62],
      [346.64, 10.55],
      [346.64, 33.5],
    ]
    cut.holes.push(
      path(
        corner.map(([x, y]: [number, number]) => [x, 66.62 + d * (66.62 - y)]),
        new T.Path(),
      ),
    )
  }
  const bracePath = (gap: number) => {
    const half: [number, number][] = [
      [26.51, 35.16],
      [14.87, 35.16],
      [11.51, 24.71],
      [-11.51, 24.71],
      [-14.87, 35.16],
      [-26.51, 35.16],
      [-19.51, 17.21],
      [-19.51, -17.21],
    ]
    return [...half, ...half.map(([u, v]: [number, number]): [number, number] => [-u, -v])].map(
      ([u, v]: [number, number]): [number, number] => [120.38 + u * (1 + gap), 69.95 + v * (1 + gap)],
    )
  }
  cut.holes.push(path(bracePath(0.019), new T.Path()))
  const screwheads: [number, number][] = [
    [20.2, 5.92],
    [89.41, 5.92],
    [169.05, 5.92],
    [210.59, 7.48],
    [347.99, 8.91],
    [347.99, 125.74],
    [237.57, 96.05],
    [237.57, 43.05],
    [167.99, 126.13],
    [89.37, 126.97],
    [51.34, 126.13],
    [20, 137.05],
  ]
  // The recessed screw heads and steel landing rings lie within the skin.
  // iXBT side views 51 and 57 place its outside at 4.8 mm from the PCB
  // centre, with an exposed edge close to 1.5 mm thick. Cutter depth,
  // pad compression and the concealed seats are inferred.
  const outer = -37.74,
    skin = 1.5,
    inner = outer + skin,
    bevel = 0.16
  for (const [x, y] of screwheads) {
    const r = x > 320 ? 1.46 : x > 230 ? 2.6 : x < 22 ? 1.72 : 1.19
    const seat = -37.86 + 1.28 * 0.37 * r
    const radius = 1.09 * r + 0.08
    bore(cut, x, y, radius + bevel)
    ring(back, black, x, y, at(seat), Math.min(1.1, 0.65 * r), radius, inner - seat, 0.03)
    screw(back, x, y, at(seat), r, true, x > 230 ? black : tin)
  }
  slab(back, plate, cut, at(outer), skin, bevel)
  for (const x of [45, 195.54]) {
    box(back, steel, x, 66.73, at(inner), 8.51, 110.37, 0.38, 0.072)
    box(back, k.mat('#92979f', 0.03, 0.75), x, 66.73, at(inner + 0.38), 8.27, 110.32, 0.982, 0.09)
  }
  for (const [x, y, w, h] of [
    [120, 36.21, 27, 8],
    [120, 103.11, 27, 8],
    [150.49, 70.43, 8.86, 57.78],
  ] as const)
    box(back, k.mat('#919ba8', 0.04, 0.79), x, y, at(inner), w, h, 1.362, 0.13)
  // The retainer is a continuous spring cut from sheet stock. Screw arms
  // meet the actual four GPU holes rather than a square bounding box.
  const spring = path(bracePath(-0.019))
  slot(spring, 120.38, 69.95, 24.06, 32.58, 4.63)
  for (const [x, y] of anchors) bore(spring, x, y, 1.89)
  slab(back, black, spring, at(-37.34), 1.4, 0.16)
  const bead = rect(120.38, 69.95, 34.57, 43.16, 5.889)
  slot(bead, 120.38, 69.95, 26.44, 34.12, 5.05)
  slab(back, gasket, bead, at(-37.88), 0.58, 0.099)
  for (const [x, y] of anchors) {
    ring(back, tin, x, y, at(-36.95), 1.41, 2.4, 1.01, 0.12)
    ring(back, black, x, y, at(-35.94), 1.1, 2.64, 1.878)
    screw(back, x, y, at(-36.95), 2.01, true, steel)
  }
  // The inverted PCB view reads from the PCIe edge. Use X rotation rather
  // than baking the back into a mirrored texture.
  const rearPrint = (x: number, y: number, w: number, h: number, draw: PrintDrawing) => {
    const m = print(back, x, y, at(outer - 0.032), w, h, draw)
    m.rotation.x = Math.PI
    return m
  }
  rearPrint(174.49, 69.6, 83.19, 9.13, (t, l, g) => {
    eye(g, 12.61, 1.85, 10.29, 5.041, '#acaeab')
    t('A     S     T     R     A     L', 54.22, 4.64, 3.65, '#c0bdb9', 54.91, 700)
  })
  const ge = rearPrint(16.22, 70.41, 101.85, 10.68, (t) =>
    t('GEFORCE RTX', 51.03, 5.32, 10.06, '#c1bfbb', 95.7, 800),
  )
  ge.rotation.z = Math.PI / 2
  rearPrint(199.77, 3.49, 22.53, 4.03, (t) => {
    t('P MODE ◀', 11, 1.01, 1.66, '#d1cdca')
    t('Q MODE ▶', 11, 2.92, 1.66, '#d1cdca')
  })
  for (const pts of [
    [
      [24, 7.65],
      [205.9, 7.65],
      [240.42, 42.35],
    ],
    [
      [24, 126.88],
      [269.04, 126.88],
    ],
    [
      [23.61, 9.04],
      [23.61, 125.04],
    ],
    [
      [141.5, 87.77],
      [182.69, 87.77],
      [218.67, 123.75],
    ],
    [
      [60.93, 87.65],
      [94.99, 87.65],
    ],
    [
      [79.17, 22.12],
      [101.11, 44.06],
    ],
    [
      [142.51, 51.99],
      [198.33, 51.99],
      [217.12, 33.21],
    ],
  ] satisfies Pair[][]) {
    for (let i = 1; i < pts.length; i++) {
      const [x, y] = pts[i - 1]!,
        [u, v] = pts[i]!
      const az = Math.atan2(y - v, u - x),
        w = Math.hypot(u - x, v - y)
      row(back, gasket, (x + u) / 2, (y + v) / 2, at(outer - 0.09), w, 0.279, 0.113, 'box', az)
      row(back, finish, (x + u) / 2, (y + v) / 2 + 0.214, at(outer - 0.054), w, 0.084, 0.072, 'box', az)
    }
  }
  // A raised rail beside the power socket, and a short return on the
  // fan end. The PCIe edge is exposed in the stripped and assembled views.
  for (const [x, y, w, depth] of [
    [121.59, 2.38, 212.55, 1.4],
    [301.89, 2.38, 94.67, 2.05],
    [312.41, 131.39, 73.82, 8.83],
  ] as const)
    box(back, plate, x, y, at(inner), w, 2.79, depth, 0.22)
  return { frame, tail, lights, rotors, back }
}
