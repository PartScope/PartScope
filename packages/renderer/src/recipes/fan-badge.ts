import type { Pair, Triple } from '@partscope/fit/types'
import type { RecipeKit, FanModel, FanPalette, PrintContext } from './types.ts'
import type { Group } from 'three'
import * as T from 'three'
import { TAU } from './kit.ts'

function disk(g: PrintContext, x: number, y: number, r: number, color: string) {
  if (!g.beginPath) return
  g.beginPath()
  g.arc(x, y, r, 0, TAU)
  g.fillStyle = color
  g.fill()
}
function polygon(g: PrintContext, points: Pair[], color: string) {
  if (!g.beginPath) return
  g.beginPath()
  points.forEach(([x, y]: [number, number], i) => g[i ? 'lineTo' : 'moveTo'](x, y))
  g.closePath()
  g.fillStyle = color
  g.fill()
}
export function rotorFace(k: RecipeKit, p: Group, f: FanModel, m: FanPalette) {
  const { W, H, ring, row, cylinder, print, mat, gold, steel, alu, chrome } = k,
    x = W / 2,
    y = H / 2,
    h = k.settings.axial!.cap + 1.31
  const r = f.hub,
    cover = m.hub
  if (f.shape === 'sterrox' || f.shape === 'vapo') {
    const no = f.shape === 'sterrox',
      inner = no ? 9.63 : 3.71
    ring(p, cover, x, y, h - 0.33, inner + 0.122, r - 0.43, 0.9, 0.22)
    ring(p, no ? m.wallBrown : cover, x, y, h + 0.451, r - 5.38, r - 4.86, 0.27, 0.116)
    for (let i = 0; i < f.count; i++) {
      const angle = TAU * (i / f.count + 0.0537),
        u = x + (r - 3.17) * Math.cos(angle),
        v = y - (r - 3.17) * Math.sin(angle)
      row(p, no ? m.wallBrown : m.shade, u, v, h + 0.562, no ? 1.13 : 1.84, no ? 1.13 : 1.84, 0.038, 'round')
      row(p, cover, u, v, h + 0.599, no ? 0.66 : 1.3, no ? 0.66 : 1.3, 0.018, 'round')
    }
    if (no) {
      ring(p, steel, x, y, h - 0.11, 3.62, inner + 0.21, 0.573, 0.056)
      for (let j = 0; j < 9; j++)
        ring(p, j % 2 === 1 ? steel : alu, x, y, h + 0.462, 4 + j * 0.595, 4.12 + j * 0.595, 0.013, 0.002)
    }
    ring(p, gold, x, y, h - 0.11, 2.89, 3.824, 0.686, 0.096)
    ring(p, mat('#ae8134', 0.83, 0.291), x, y, h - 0.11, 1.37, 2.82, 0.85, 0.13)
    cylinder(p, no ? chrome : gold, x, y, h - 0.03, 1.374, 0.835)
    ring(p, steel, x, y, h + 0.802, 0.97, 1.29, 0.03, 0.009)
  } else if (f.shape === 'wings') {
    ring(p, cover, x, y, h - 0.49, r - 1.29, r - 0.29, 0.78, 0.28)
    cylinder(p, m.wall, x, y, h - 0.029, r - 1.24, 0.382, 128)
    k.mark(p, x, y, h + 0.378, 39.4, 9.8, 'be quiet!', 9.38, '#0c0d11').rotation.z = -1.171
  } else if (f.shape === 'arctic') {
    ring(p, cover, x, y, h - 0.41, 18.98, r - 0.37, 1.03, 0.341)
    cylinder(p, m.pad, x, y, h - 0.03, 19.256, 0.343, 128)
    print(p, x, y, h + 0.319, 38.3, 38.3, (t, l, g) => {
      disk(g, 19.15, 19.15, 16.82, '#dddeda')
      disk(g, 19.15, 19.15, 16.26, '#212226')
      polygon(
        g,
        [
          [11.33, 21.86],
          [19.08, 8.36],
          [26.89, 21.87],
          [21.05, 18.32],
          [17.94, 19.97],
          [23.14, 19.26],
          [20.2, 21.21],
          [17.4, 21.93],
        ],
        '#f3f4fa',
      )
      polygon(
        g,
        [
          [14.58, 19.95],
          [19.08, 12.32],
          [22.91, 18.74],
          [20.31, 17.52],
          [17.73, 19.5],
        ],
        '#212226',
      )
      t('ARCTIC', 19.15, 24.43, 4.52, '#e1e3e7', 21.44)
    }).rotation.z = 1.335
  }
}
// Paths measured on the back. Coordinates below are on the front datum.
// First arm carries the cable. Its recessed channel stays open to the rear.
const arms: Record<FanModel['shape'], [number, Pair[]]> = {
  sterrox: [
    9.1,
    [
      [4.45, 21.32],
      [-4.07, 34.54],
      [-10.84, 45.38],
      [-18.62, 57.19],
    ],
  ],
  arctic: [
    5.72,
    [
      [12.1, 13],
      [21.26, 21.43],
      [30.93, 31.73],
      [41.1, 41.27],
    ],
  ],
  vapo: [
    8.66,
    [
      [17.85, -3.42],
      [29.46, 7.76],
      [42.76, 21.01],
      [54.96, 33.27],
    ],
  ],
  wings: [
    6.46,
    [
      [9.28, -22.86],
      [24.45, -28.53],
      [42.16, -30.44],
      [60.66, -29.55],
    ],
  ],
  infinity: [
    5.11,
    [
      [13.88, 5.43],
      [27.84, 9.39],
      [38.68, 19.74],
      [47.5, 30.56],
    ],
  ],
}
function braces(k: RecipeKit, p: Group, f: FanModel, m: FanPalette) {
  const { W, H, slab, path } = k
  const [width, ctrl] = arms[f.shape],
    d = f.depth / 2,
    x = W / 2,
    y = H / 2
  const radial = new T.CatmullRomCurve3(ctrl.map(([a, b]) => new T.Vector3(a, b, 0)))
  for (let j = 0; j < 4; j++) {
    const a = (j * TAU) / 4
    const sl = f.reverse,
      thick = sl ? 2.36 : f.shape === 'sterrox' ? 2.91 : 2.65
    const section = (w: number, t0: number, t1: number) => {
      const edge = (u: number, s: number): [number, number] => {
        const b = radial.getPoint(u),
          n = radial.getTangent(u)
        const r = (0.49 + 0.274 * Math.pow(1 - u, 7) + 0.078 * u * u) * s * w
        const t = b.x - n.y * r,
          c = b.y + n.x * r
        return [x + t * Math.cos(a) - c * Math.sin(a), y + t * Math.sin(a) + c * Math.cos(a)]
      }
      return [-1, 1].flatMap((s) =>
        Array.from({ length: 21 }, (_, i) => edge(t0 + ((t1 - t0) * (s > 0 ? 20 - i : i)) / 20, s)),
      )
    }
    const brace = path(section(!j ? width + 0.71 : width, 0, 1))
    const hollow = !j || f.shape === 'sterrox'
    const offset = !j ? 4.49 : 2.22
    if (hollow) brace.holes.push(path(section(offset, 0.16, 0.87), new T.Path()))
    const arm = slab(p, m.frame, brace, -d + (f.modes ? 0.688 : 0.357), thick - (f.modes ? 0.331 : 0), 0.16)
    arm.name = 'Stator support ' + (j + 1)
    arm.userData.blank = 'stay'
    if (hollow)
      slab(
        p,
        m.wall,
        path(section(offset + 0.057, 0.156, 0.875)),
        -d + 1.746,
        thick - 1.401,
        0.034,
      ).userData.blank = 'floor'
  }
}
function shifter(k: RecipeKit, p: Group, f: FanModel, d: number, y: number) {
  const { W, H, mat, settings, box, slab, slot, rect } = k,
    x = W / 2
  const horizontal = f.shape === 'wings',
    a = horizontal ? 0 : -Math.PI / 6
  // T30 switch is on the rim below the three radial pointers. Silent
  // Wings uses a horizontal slider recessed in the lower label field.
  const w = horizontal ? 22.1 : 7.48,
    h = horizontal ? 4.69 : 2.67
  const aa = horizontal ? x : x - 11.464,
    by = horizontal ? y : H / 2 + 19.869
  const track = mat('#15161a', 0.16, 0.376)
  const button = k.part('speed-switch', 0),
    rail = rect(0, 0, w + 1.35, h + 1.25, horizontal ? 2.71 : 0.716)
  button.userData.target = 7
  slot(rail, 0, 0, w, h, horizontal ? 2.32 : 0.544)
  const frame = slab(p, track, rail, -d + 0.08, 0.31, 0.063, aa, by)
  frame.userData.target = 7
  frame.rotation.z = a
  const groove = box(p, k.rubber, aa, by, -d + 0.496, w, h, 0.16, 0.068)
  groove.userData.target = 7
  groove.rotation.z = a
  const face = box(
    button,
    mat('#42464b', 0.135, 0.51),
    aa,
    by,
    -d + 0.072,
    horizontal ? 8.17 : 2.11,
    horizontal ? 4.23 : 2.45,
    0.399,
    0.155,
  )
  face.rotation.z = a
  for (let i = -2; i <= 2; i++) {
    const u = i * (horizontal ? 1.47 : 0.373)
    box(
      button,
      k.alu,
      aa + u * Math.cos(a),
      by - u * Math.sin(a),
      -d + 0.01,
      horizontal ? 0.45 : 0.155,
      horizontal ? 3.76 : 2.19,
      0.106,
      0.045,
    ).rotation.z = a
  }
  settings.speedSwitch = (index: number) => {
    const step = -(index - 1) * (horizontal ? 6.35 : 2.466)
    button.userData.shift = [Math.cos(a) * step, Math.sin(a) * step]
  }
  settings.speedSwitch(2)
  return { button, location: [aa, by, -d - 0.31] satisfies Triple, horizontal }
}
export function support(k: RecipeKit, f: FanModel, m: FanPalette) {
  const { W, H, part, cylinder, ring, print, mat, chrome } = k,
    x = W / 2,
    y = H / 2,
    d = f.depth / 2
  const p = part('rear-brace', 0),
    r = f.hub + 0.45
  p.userData.target = 3
  const bg = mat('#1c1b20', 0.092, 0.521),
    z = -d + (f.modes ? 0.426 : 0.029),
    labels = '#c8c8ce'
  braces(k, p, f, m)
  cylinder(p, m.frame, x, y, z + 0.194, r, f.modes ? 1.862 : 2.259, 152).userData.blank = 'carrier'
  ring(p, m.wall, x, y, z + 0.044, r - 1.12, r - 0.21, 0.485, 0.139).userData.blank = 'badge-rim'
  let control: ReturnType<typeof shifter> | undefined
  if (f.shape === 'sterrox') {
    cylinder(p, bg, x, y, z, 20.87, 0.243, 128)
    print(
      p,
      x,
      y,
      z - 0.012,
      42,
      42,
      (t, l, g) => {
        disk(g, 21, 21, 20.18, '#502527')
        if (g.beginPath) {
          g.save()
          g.beginPath()
          g.rect(0, 22.05, 42, 21)
          g.clip()
          disk(g, 21, 21, 20.18, '#15224b')
          g.restore()
          polygon(
            g,
            [
              [15.44, 4.26],
              [26.61, 4.26],
              [25.3, 10.4],
              [22.41, 10.4],
              [21, 12.13],
              [19.36, 10.42],
              [16.64, 10.42],
            ],
            '#aaa8a5',
          )
          for (const u of [18.94, 23.08]) disk(g, u, 7.56, 1.58, '#432623')
        }
        t('noctua', 21, 13.92, 3.64, '#c5b7af', 20.3, '500')
        l(2.5, 21.49, 37, 0.24, '#c9a954')
        t('SSO2 SYSTEM WITH METAL BEARING SHELL', 21, 19.61, 1.64, '#e1b641', 37.81)
        t('NF-A12x25 PWM', 21, 26.52, 3.27, labels, 28.36)
        t('DC12V  2000 RPM  1.68W  0.14A', 21, 30.05, 1.94, labels, 29)
        t('www.noctua.at', 21, 34.07, 1.77, labels, 19)
      },
      true,
    )
  } else if (f.shape === 'vapo') {
    cylinder(p, bg, x, y, z + 0.006, 19.868, 0.255, 112)
    const backLabel = print(
      p,
      x,
      y,
      z - 0.007,
      40,
      40,
      (t, l, g) => {
        disk(g, 20, 20, 18.892, '#a0a0a2')
        disk(g, 20, 20, 12.07, '#1d1c22')
        l(1.6, 13.47, 36.8, 11.31, '#1d1c22')
        // Cutout in the printed field follows the vertical three-position slot.
        polygon(
          g,
          [
            [5.6, 30.16],
            [28.19, 23.32],
            [33.84, 32.6],
            [24.53, 38.21],
            [13.24, 38.06],
          ],
          '#1d1c22',
        )
        t('T30', 20, 5.12, 4.65, '#17171b', 14.19, '900')
        t('PHANTEKS', 20, 17.18, 5.11, '#d2d1d7', 32.66, '900')
        t('PH-F120T30    /    DC 12V', 20, 22.11, 1.88, labels, 28.36)
        for (const [i, [name, tpm]] of (f.modes ?? []).entries()) {
          t(name.toUpperCase() + ' ' + tpm, 18.62, 32.13 - 2.44 * i, 1.65, labels, 13.52, '500')
          const h = 32.13 - 2.44 * i,
            u = 25.44 + i * 0.93
          l(25.44, h - 0.113, u - 25.41, 0.142, '#92959c')
          polygon(
            g,
            [
              [u, h - 0.09],
              [u + 0.19, h - 0.09],
              [u + 3.02 + i * 0.94, 37.09 - i * 1.38],
              [u + 2.85 + i * 0.94, 37.09 - i * 1.38],
            ],
            '#96969b',
          )
        }
      },
      true,
    )
    backLabel.geometry.dispose()
    backLabel.geometry = new T.CircleGeometry(19.5, 128)
    control = shifter(k, p, f, d, y + 10.62)
  } else if (f.shape === 'wings') {
    cylinder(p, bg, x, y, z, 24.86, 0.265, 126)
    print(
      p,
      x,
      y - 5.21,
      z - 0.018,
      40,
      28.45,
      (t) => {
        t('be quiet!', 20, 5.19, 5.32, '#dfdfdf', 24.63)
        t('SILENT WINGS PRO 4', 20, 9.52, 3.17, '#dedee4')
        t('140 mm    /    PWM    /    BL099', 20, 13, 2.17, labels)
        t('DC 12 V     ·     2400 RPM', 20, 15.92, 2.45, labels)
        t('M   /   HS   /   UHS', 20, 25.6, 2.22, '#e4e4e4', 17.33)
      },
      true,
    )
    control = shifter(k, p, f, d, y + 17.47)
  } else if (f.reverse) {
    cylinder(p, chrome, x, y, z, r - 1.31, 0.224, 128)
    ring(p, m.wall, x, y, z - 0.02, 16.49, 16.83, 0.136, 0.04)
    print(
      p,
      x,
      y,
      z - 0.021,
      24,
      24,
      (t, l, g) => {
        disk(g, 12, 12, 10.43, '#73797f')
        disk(g, 12, 12, 9.82, '#afb4bd')
        t('LIAN LI', 12, 11.91, 3.67, '#474a51', 17.26, '900')
      },
      true,
    )
  } else {
    cylinder(p, m.wall, x, y, z, r - 1.29, 0.228, 92)
    print(
      p,
      x,
      y,
      z - 0.028,
      33.54,
      32.28,
      (t, l, g) => {
        const ink = '#525154'
        polygon(
          g,
          [
            [10.18, 15.89],
            [16.77, 4.46],
            [23.36, 15.89],
            [16.77, 12.77],
          ],
          ink,
        )
        t('ARCTIC', 16.77, 18.32, 4.67, ink)
        t('P12 Max', 16.77, 22.2, 2.35, ink)
        t('DC 12V  ·  0.29A', 16.77, 25.4, 1.71, ink)
      },
      true,
    )
  }
  return { p, control }
}
