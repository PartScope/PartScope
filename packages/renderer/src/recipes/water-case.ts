import type { Pair } from '@partscope/fit/types'
import type { RecipeKit, PrintContext } from './types.ts'
import type { Group } from 'three'
import * as T from 'three'
import { screws, fixings, backZ } from './water-pcb.ts'
import { yz } from './gpu-ports.ts'

// Die-cut falcon badge on the stationary plate and on each hub.
export function falcon(g: PrintContext, x: number, y: number, w: number, h: number, c: string, fill = true) {
  if (!g?.beginPath) return
  g.save()
  g.translate(x, y)
  g.scale(w / 100, h / 100)
  g.beginPath()
  for (const [i, [u, v]] of [
    [2, 37],
    [74, 5],
    [81, 8],
    [94, 2],
    [99, 6],
    [96, 17],
    [92, 12],
    [80, 18],
    [52, 54],
    [75, 43],
    [77, 48],
    [46, 78],
    [52, 83],
    [79, 73],
    [54, 97],
    [31, 88],
    [23, 77],
    [32, 44],
    [10, 54],
    [18, 41],
    [2, 37],
  ].entries())
    g[i ? 'lineTo' : 'moveTo'](u!, v!)
  g.closePath()
  g.fillStyle = c
  g.strokeStyle = c
  g.lineWidth = 2.93
  g.lineJoin = 'round'
  if (fill) g.fill()
  else g.stroke()
  g.beginPath()
  g.moveTo(71, 10)
  g.lineTo(53, 21)
  g.lineTo(61, 24)
  g.lineTo(76, 12)
  if (fill) g.fillStyle = '#25252b'
  if (fill) g.fill()
  else g.stroke()
  g.restore()
}

export function optical(k: RecipeKit) {
  const targets: {
      m: T.MeshBasicMaterial | T.MeshStandardMaterial
      c: T.Color
      level: number
      idle: T.Color
      t: number
      group: string
      layer: null | { custom: { value: number }; left: { value: T.Color }; right: { value: T.Color } }
    }[] = [],
    leds: { l: T.PointLight; power: number; group: string; c: T.Color; u: number }[] = []
  let group = 'face'
  const zone = (id: string) => {
    group = id
  }
  function glow<M extends T.MeshBasicMaterial | T.MeshStandardMaterial>(
    m: M,
    color: T.ColorRepresentation,
    level = 0.88,
    idle = '#737179',
    t = 0.5,
  ) {
    m.userData.nativePhysical = true
    const layer =
      m instanceof T.MeshStandardMaterial && m.emissiveMap
        ? { custom: { value: 0 }, left: { value: new T.Color() }, right: { value: new T.Color() } }
        : null
    if (layer) {
      m.customProgramCacheKey = () => 'water-emission-3'
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, { psOverride: layer.custom, psLeft: layer.left, psRight: layer.right })
        s.fragmentShader =
          'uniform float psOverride;uniform vec3 psLeft,psRight;\n' +
          s.fragmentShader
            .replace(
              '#include <map_fragment>',
              [
                '#include <map_fragment>',
                '#ifdef USE_MAP',
                'float plateL=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));',
                'diffuseColor.rgb=mix(diffuseColor.rgb,vec3(plateL*.12),psOverride);',
                '#endif',
              ].join('\n'),
            )
            .replace(
              '#include <emissivemap_fragment>',
              [
                '#ifdef USE_EMISSIVEMAP',
                'vec3 sourceInk=texture2D(emissiveMap,vEmissiveMapUv).rgb;',
                'float strengthInk=max(max(sourceInk.r,sourceInk.b),sourceInk.g);',
                'vec3 tintInk=mix(psLeft,psRight,vEmissiveMapUv.x);',
                'totalEmissiveRadiance*=mix(sourceInk,tintInk*strengthInk,psOverride);',
                '#endif',
              ].join('\n'),
            )
      }
    }
    targets.push({ m, c: new T.Color(color), level, idle: new T.Color(idle), t, group, layer })
    return m
  }
  function neon(color: T.ColorRepresentation, level = 1.5, t = 0.5) {
    return glow(new T.MeshBasicMaterial({ color }), color, level, '#58585e', t)
  }
  function point(p: Group, x: number, y: number, z: number, color: string, radius: number, power: number) {
    const l = new T.PointLight(color, 0, radius, 2)
    l.position.set(x - k.W / 2, k.H / 2 - y, z)
    p.add(l)
    leds.push({ l, power, group, c: l.color.clone(), u: leds.length % 2 ? 0.78 : 0.22 })
  }
  const col = new T.Color()
  k.settings.light = (on, s: number, rig) => {
    for (const { m, c, level, idle, t, group, layer } of targets) {
      if (rig) rig.sample(col, group, t, c)
      else col.copy(c)
      if (m instanceof T.MeshBasicMaterial) m.color.copy(on ? col : idle).multiplyScalar(on ? level : 1)
      else {
        if (layer) {
          layer.custom.value = !on || rig?.active(group) ? 1 : 0
          if (rig?.active(group)) {
            rig.sample(layer.left.value, group, 0)
            rig.sample(layer.right.value, group, 1)
            col.setRGB(1, 1, 1)
          }
        }
        m.emissive.copy(col)
        m.emissiveIntensity = on ? level : 0
      }
    }
    for (const { l, power, c, group, u } of leds) {
      rig?.sample(l.color, group, u, c)
      l.intensity = on ? power * s * s : 0
    }
  }
  return { glow, neon, point, zone }
}
function facePlate(
  k: RecipeKit,
  shell: T.Group,
  glass: T.Group,
  lit: ReturnType<typeof optical>,
  sides: T.Group,
) {
  const { mat, box, path, bore, slab, rect, slot, row, mark, tin, print } = k
  const frame = k.surface('anodized', '#363636'),
    corner = k.surface('blackAnodized', '#282829')
  const dark = k.surface('polymer', '#111111'),
    outline = k.surface('anodized', '#444445'),
    edge = k.surface('nickelBrass', '#d4af74', { roughness: 0.212 })
  // Lower envelope, in mm above W. The x16 toe and face have different
  // magnifications in the product elevation. The face ends at 12.40.
  const rim = rect(127.6045, 68.34, 233.091, 128.6, 3.87)
  // Asymmetric sunken lens, with actual perimeter recess and a gap to the
  // lower left metal face. Underlying louvers are individual prisms.
  const window: [number, number][] = [
    [35.64, 28.95],
    [230.33, 17.62],
    [220.21, 111.58],
    [119.69, 118.81],
  ]
  // A machined shoulder separates the lens from the outer casting.
  // Offset the sloped mitres by their actual normals, not by a scale.
  const offset = (points: Pair[], dist: number) =>
    points.map(([x, y]: [number, number], i): [number, number] => {
      function norm(a: Pair, b: Pair): [number, number] {
        const u = b[0] - a[0],
          v = b[1] - a[1],
          d = Math.hypot(u, v)
        return [v / d, -u / d]
      }
      const u = norm(points.at(i - 1)!, points[i]!),
        v = norm(points[i]!, points[(i + 1) % points.length]!)
      const t = dist / (1 + u[0] * v[0] + u[1] * v[1])
      return [x + t * (u[0] + v[0]), y + t * (u[1] + v[1])]
    })
  rim.holes.push(path(offset(window, 0.596), new T.Path()))
  slab(shell, frame, rim, 10.62, 6.75, 0.369)
  const recess = path([
    [33.47, 27.21],
    [232.17, 15.74],
    [222.15, 113.3],
    [118.64, 120.78],
  ])
  recess.holes.push(path(window, new T.Path()))
  slab(shell, outline, recess, 17.359, 0.308, 0.091)
  const backing = path([
    [32.8, 26.02],
    [233.41, 14.7],
    [222.38, 113.18],
    [119.24, 119.89],
  ])
  slab(glass, dark, backing, 7.93, 1.28, 0.169)
  const bed = path(window)
  const aperture: [number, number][] = [
    [39.13, 30.73],
    [227.86, 19.75],
    [217.89, 109.44],
    [120.81, 116.13],
  ]
  bed.holes.push(path(offset(aperture, 0.374), new T.Path()))
  slab(glass, corner, bed, 9.02, 7.38, 0.146)
  // Clip each band to the four boundaries. This prevents diagonals
  // protruding from the housing or crossing its decorative gold seam.
  function clip(poly: Pair[], A: number, B: number, C: number) {
    const list: Pair[] = []
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i]!,
        q = poly[(i + 1) % poly.length]!
      const a = A * p[0] + B * p[1] - C,
        b = A * q[0] + B * q[1] - C
      if (a >= 0) list.push(p)
      if (a * b < 0) list.push([p[0] + ((q[0] - p[0]) * a) / (a - b), p[1] + ((q[1] - p[1]) * a) / (a - b)])
    }
    return list
  }
  const aqua = new T.Color('#33caf7'),
    purple = new T.Color('#ba4aee')
  for (let i = 0; i < 22; i++) {
    const u = 71 + i * 11.27
    const q = clip(clip(aperture, 1, 1.086, u), -1, -1.086, -u - (i < 12 ? 7.43 : 3.98))
    if (q.length < 3) continue
    const blade = k.surface('blackAnodized', i < 12 ? '#15151a' : '#15151d', { roughness: 0.431 })
    slab(glass, blade, path(q), 9.208, 1.96, 0.108)
    if (i > 10) {
      const t = (i - 10) / 12
      const lamp = lit.glow(
        mat('#292733', 0.52, 0.43),
        aqua.clone().lerp(purple, t),
        0.027 + 0.037 * t,
        undefined,
        t,
      )
      const line = clip(q, -1, -1.086, -u - 1.514)
      if (line.length >= 3) slab(glass, lamp, path(line), 11.139, 0.123, 0.032)
    }
  }
  // Folded eagle outline follows the viewing port. The centre cleave and
  // long, feathered leg are cut off exactly at the sloping metal divider.
  const bird: [number, number][] = [
    [70.43, 62.62],
    [128.92, 39.13],
    [135.17, 40.99],
    [147.93, 35.74],
    [150.42, 36.92],
    [150.24, 44.16],
    [148.06, 40.47],
    [143.51, 42.61],
    [98.12, 88.78],
    [109.28, 80.38],
    [104.93, 95.13],
    [132.01, 84.63],
    [128.49, 82.63],
    [137.52, 80.47],
    [142.39, 84.53],
    [121.7, 110.32],
  ]
  function filament(points: Pair[], r: number) {
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1]!,
        [u, v] = points[i]!,
        len = Math.hypot(u - x, v - y)
      const t = Math.max(0, Math.min(1, ((x + u) * 0.5 - (y + v) * 0.5 + 1) / 107))
      const c = new T.Color('#ea53da').lerp(new T.Color('#65e6ff'), t)
      const m = lit.neon(c, 2.54, t)
      box(glass, m, (x + u) / 2, (y + v) / 2, 12.16, len + 0.273, r, 0.521, 0.215).rotation.z = Math.atan2(
        y - v,
        u - x,
      )
      k.cylinder(glass, m, u, v, 12.16, r / 2, 0.512, 20)
    }
  }
  filament(bird, 0.963)
  filament(
    [
      [135.17, 40.99],
      [129.8, 46.87],
      [122.58, 45.78],
      [132.38, 41.52],
    ],
    0.674,
  )
  const smoky = k.surface('darkWindow', undefined, { thickness: 1.013 })
  smoky.userData.nativePhysical = true
  const lens = slab(glass, smoky, path(aperture), 14.361, 1.013, 0.172)
  lens.renderOrder = 2
  // Split metal face and a hairline outer bevel. We do not use a
  // complete product image for any panel, perforation or label.
  const lower = path([
    [10.85, 8.45],
    [135.29, 132.42],
    [12.14, 132.42],
    [10.85, 130.84],
  ])
  slab(shell, corner, lower, 17.261, 0.521, 0.108)
  const facet = path([
    [31.19, 30.01],
    [118.35, 116.7],
    [21.61, 121.81],
  ])
  slab(shell, outline, facet, 17.782, 0.124, 0.047)
  box(shell, edge, 76.7, 69.783, 17.49, 177.95, 1.337, 0.486, 0.181).rotation.z = -0.782
  print(
    shell,
    92.13,
    111.61,
    17.947,
    43,
    4.62,
    (t, l) => {
      t('アオラス', 8.63, 2.37, 4.06, '#d0d0d0', 17.05, 650)
      l(18.13, 1.07, 0.19, 2.69, '#b1b3bc')
      t('AORUS ORIGINAL', 29.37, 2.36, 1.47, '#bababf', 20.33, 650)
    },
    false,
    63,
  )
  mark(shell, 204.96, 119.26, 17.478, 28, 5.1, 'AORUS', 4.69, '#18191e').rotation.z = 0.048
  for (const s of [-1, 1])
    for (let i = 0; i < 3; i++) {
      // Shallow carbon-patterned relief only on the upper and lower borders.
      const L = s < 0 ? 18 + i * 4.19 : 142.04 + i * 4.65,
        len = s < 0 ? 218 - i * 27 : 80 - i * 11
      box(
        shell,
        outline,
        L + len / 2,
        s < 0 ? 7.76 + i * 3.61 : 130.31 - i * 2.83,
        17.41,
        len,
        1.53,
        0.095,
        0.044,
      ).rotation.z = s < 0 ? 0.017 : 0.024
    }
  const lip = path([
    [-14.47, 5.14],
    [10.457, 5.14],
    [10.457, 131.58],
    [1.02, 131.58],
    [1.02, 41.814],
    [-14.47, 41.814],
  ])
  for (let i = 0; i < 12; i++) slot(lip, -0.47, 8.92 + i * 2.818, 19.61, 1.327, 0.344)
  // The vent skin and recessed filler fit *behind* the 0.835 mm I/O
  // shield. Back-to-front stations are x10.50, 10.69, 11.23, 11.52.
  yz(k, sides, frame, lip, 10.69, 0.54, 0.163)
  box(sides, dark, 11.375, 24.23, -11.51, 0.29, 36.15, 21.942, 0.24)
  for (let i = 0; i < 12; i++) row(sides, outline, 10.602, 9.81 + i * 2.818, -10.38, 0.176, 0.686, 19.74)
  for (const y of [9.02, 39.77]) {
    const f = rect(-12.52, y, 2.683, 2.683, 1.28)
    slot(f, -12.52, y, 1.53, 0.39, 0.072)
    yz(k, sides, tin, f, 10.515, 0.175, 0.034)
  }
  const exit = rect(-2.045, 68.58, 24.617, 127.59, 2.56)
  for (const y of [104.56, 120.56]) bore(exit, 1.39, y, 7.455)
  yz(k, sides, frame, exit, 241.1, 3.57, 0.27)
  const brace = rect(1.41, 112.56, 19.67, 35.69, 2.1)
  for (const y of [104.56, 120.56]) bore(brace, 1.39, y, 7.39)
  yz(k, sides, corner, brace, 244.76, 1.83, 0.156)
  for (const y of [97.94, 127.18])
    for (const z of [-6.47, 9.29]) {
      const cross = rect(z, y, 2.99, 2.99, 1.44)
      k.slot(cross, z, y, 1.51, 0.38, 0.1)
      yz(k, sides, tin, cross, 246.61, 0.25, 0.036)
    }
  // Open undercut for the power latch and a real hose pass-through at the
  // end of the card, separate from P6 and the signal headers.
}
function edgeLighting(k: RecipeKit, shell: T.Group, lit: ReturnType<typeof optical>) {
  const { mat, box, mark, print, row } = k
  const trim = mat('#343438', 0.71, 0.43)
  for (const y of [4.82, 131.7325]) {
    const top = y < 50
    if (top) {
      box(shell, trim, 108.37, y, -11.75, 194.28, 3.56, 22.37, 0.48)
      box(shell, trim, 236.17, y, -11.75, 14.59, 3.56, 22.297, 0.44)
      box(shell, trim, 217.14, y, 2.68, 25.88, 3.56, 7.856, 0.36)
    } else {
      // The rail steps in behind the face. Its inside shoulder stays at
      // the same distance from the bores and the contact field (14.555).
      const width = 1.755
      box(shell, trim, 127.29, y, -0.548, 232.12, width, 11.168, 0.43)
      box(shell, trim, 126.023, y, -8.79, 193.59, width, 8.343, 0.43)
    }
  }
  for (let i = 0; i < 52; i++)
    row(shell, k.alu, 117.16 + i * 1.694, 2.997, -5.81, 0.478, 0.12, 16.032, 'box', 0, 0, 0.435)
  const top = mark(shell, 163.75, 2.775, 3.84, 78.14, 9.61, 'GEFORCE RTX', 9.16, '#dcdddf')
  top.rotation.x = -Math.PI / 2
  // Luminous side logo on a smoked insert.
  k.box(shell, k.black, 72.1, 2.95, 1.39, 79.48, 0.513, 10.2, 0.203)
  const ink = print(shell, 72.06, 2.58, 6.44, 72.16, 11.62, (t, l, g) => {
    if (!g?.createLinearGradient) return
    const gradient = g.createLinearGradient(7.26, 0, 65.16, 0)
    if (!gradient?.addColorStop) return
    gradient.addColorStop(0, '#cf52d4')
    gradient.addColorStop(1, '#43c4ea')
    g.save()
    g.transform(1, 0, -0.26, 1, 3, 0)
    t('AORUS', 34.06, 6.12, 12.86, gradient, 63.3, '900')
    g.restore()
    for (let i = 0; i < 24; i++) {
      g.save()
      g.translate(i * 3.21, 0)
      g.rotate(-0.337)
      l(0, -4, 0.59, 25, '#24242b')
      g.restore()
    }
  })
  ink.rotation.x = -Math.PI / 2
  ink.material.emissiveMap = ink.material.map
  lit.glow(ink.material, '#ffffff', 0.98)
}

// The rear plate is referenced to the four clamp holes, not the card's
// bounding box. Printed layers, cut-outs and the spring are independent.
function rearPlate(k: RecipeKit, p: Group, lit: ReturnType<typeof optical>) {
  const {
    mat,
    rect,
    bore,
    path,
    slot,
    slab,
    box,
    screw,
    cylinder,
    ring,
    mark,
    print,
    rubber,
    black,
    tin,
    steel,
  } = k
  const graphite = k.surface('brushed', '#49494a'),
    satin = mat('#202126', 0.46, 0.4)
  const paint = k.surface('paint'),
    band = k.surface('steel', '#949497'),
    dark = mat('#101115', 0.53, 0.246)
  // Retain the seated inner plane. 1.5 mm is the reconstruction
  // allowance for the sheet, not a measurement of the production part.
  const t = 1.5,
    z = -14.69 - t
  const a = path([
    [8.25, 4.346],
    [207.66, 4.346],
    [207.66, 13.28],
    [229.81, 13.28],
    [229.81, 4.346],
    [242.42, 4.346],
    [244.33, 6.28],
    // 13.55 above W at the lower outer bevel. Keep H14 and the screw
    // seat inside the edge, without moving the inner plane or standoffs.
    [244.33, 130.299],
    [242.23, 131.719],
    [8.25, 131.719],
  ])
  const through = [0, 2, 4, 12, 13, 15]
  for (const i of through) k.settings.bores![i]!.mate = ['backplate', 'backplate-shaft']
  for (const i of [8, 9, 10, 11]) k.settings.bores![i]!.mate = ['backplate', 'spring-shaft']
  // Clearance below the H-shaped stamped spring and the four spring screws.
  slot(a, 116.54, 72.35, 39.18, 35.76, 6)
  for (const i of [...through, 8, 9, 10, 11])
    bore(a, screws[i]![0], screws[i]![1], i >= 8 && i <= 11 ? 2.381 : 2.533)
  for (const y of [53.63, 86.21, 118.6]) bore(a, 11.85, y, 1.416)
  slab(p, graphite, a, z, t, 0.141)
  const trim = rect(59.01, 68.01, 30.01, 127.3, 0.145)
  slab(p, dark, trim, z - 0.204, 0.206, 0.061)
  box(p, satin, 236.41, 68.005, z - 0.237, 11.71, 127.32, 0.273, 0.081)
  box(p, band, 159.71, 72.58, z - 0.316, 10.84, 91.78, 0.354, 0.144)
  function back(
    text: string,
    x: number,
    y: number,
    Z: number,
    w: number,
    h: number,
    size: number,
    c: string,
    tilt = false,
  ) {
    const o = mark(p, x, y, Z, w, h, text, size, c)
    o.rotation.set(Math.PI, 0, tilt ? Math.PI / 2 : 0)
    return o
  }
  back('GEFORCE RTX', 173.15, 72.32, z - 0.115, 91.55, 12.36, 12.47, '#c2c3c4', true)
  back('»    TEAM UP. FIGHT ON.', 159.65, 72.72, z - 0.371, 48.89, 2.54, 2.156, '#e3e4e5', true)
  back('XTREME', 59.52, 20.75, z - 0.296, 17.88, 4.18, 3.038, '#b6b8bb')
  const graphic = print(p, 58.81, 74.4, z - 0.28, 69.62, 91.97, (text, l, g) => {
    if (!g?.rotate) return
    for (let i = 0; i < 130; i++) {
      const angle = (Math.PI * 2 * i) / 130
      const v = 33 + Math.sin(angle * 3) * 6.5 + Math.cos(angle * 6) * 2.1
      g.save()
      g.translate(34, 44)
      g.scale(0.82, 1.021)
      g.rotate(angle)
      l(v, -0.09, 6.85, 0.143, '#84838c')
      g.restore()
    }
    falcon(g, 23.85, 30.25, 23.5, 23.1, '#c2c4c6')
  })
  graphic.rotation.x = Math.PI
  const word = print(p, 236.42, 79.65, z - 0.287, 38.21, 7.08, (t, l, g) => {
    const grad = g?.createLinearGradient?.(0, 0, 38, 0)
    if (!grad?.addColorStop) return
    grad.addColorStop(0, '#f8a4ec')
    grad.addColorStop(1, '#81e9ff')
    g.save()
    g.transform(1, 0, -0.27, 1, 1, 0)
    t('AORUS', 19, 3.6, 7.73, grad, 36.54, 900)
    g.restore()
  })
  word.rotation.set(Math.PI, 0, Math.PI / 2)
  word.material.emissiveMap = word.material.map
  lit.glow(word.material, '#ffffff', 0.86)
  for (const i of through) {
    const [x, y] = screws[i]!
    ring(p, black, x, y, z - 0.113, 1.315, 2.934, 0.713, 0.045)
    screw(p, x, y, z - 0.073, 2.139, true, [2, 13].includes(i) ? steel : tin)
    cylinder(p, tin, x, y, z + 0.236, 1.109, 7.87, 24).name = 'backplate-shaft'
    ring(p, black, x, y, z + t, 1.311, 2.38, backZ - z - t - 0.046, 0.069)
  }
  for (const y of [53.63, 86.21, 118.6]) {
    screw(p, 11.85, y, z, 1.851, true, tin)
    cylinder(p, steel, 11.85, y, z + 0.06, 1.219, 3.71, 20)
  }
  const h = path([
    [80.63, 110.31],
    [80.63, 89.42],
    [84.25, 84.51],
    [84.25, 60.19],
    [80.63, 55.71],
    [80.63, 35.77],
    [82.27, 31.58],
    [86.43, 30.25],
    [90.66, 31.44],
    [92.47, 35.42],
    [92.47, 40.96],
    [96.22, 44.22],
    [136.21, 44.22],
    [140.57, 41.05],
    [140.57, 34.42],
    [142.93, 31.39],
    [146.77, 30.04],
    [153.99, 30.04],
    [153.99, 55.98],
    [150.63, 60.5],
    [150.63, 84.16],
    [153.99, 89.21],
    [153.99, 114.62],
    [146.5, 114.62],
    [142.19, 113.04],
    [140.63, 109.97],
    [140.63, 104.26],
    [137.35, 100.14],
    [96.28, 100.14],
    [92.48, 103.91],
    [92.48, 110.23],
    [90.22, 113.54],
    [86.33, 115.04],
    [82.77, 113.74],
  ])
  slot(h, 116.54, 72.35, 39.96, 36.68, 6.58)
  for (const [x, y] of fixings) bore(h, x, y, 2.481)
  // Lower central pad visible through the spring, no fictitious back LEDs.
  // Keep the exposed face and the spring datum. The concealed compliant
  // surface ends on the back-side MLCC terminations in the W-32GD field.
  const padHeight = backZ - (1.255 * 0.864 + 0.021) + 16.488
  box(p, rubber, 116.54, 72.35, -16.488, 38.66, 35.16, padHeight, 3.46)
  slab(p, paint, h, -17.087, 0.751, 0.086)
  const relief = rect(116.76, 72.36, 64.16, 51.08, 5.24)
  slot(relief, 116.54, 72.35, 40.5, 37.19, 6.62)
  slab(p, black, relief, -17.33, 0.286, 0.089)
  for (const [x, y] of fixings) {
    cylinder(p, black, x, y, z + 0.864, 2.109, 3.55, 32)
    cylinder(p, steel, x, y, -17.19, 1.218, 12.52, 24).name = 'spring-shaft'
    ring(p, black, x, y, -17.306, 1.28, 3.53, 0.48, 0.073)
    screw(p, x, y, -17.01, 2.072, true, k.chrome)
  }
}
// Side pieces with pass-throughs go with the heat exchanger. The outer
// lens and fascia release separately, leaving the hose couplings seated.
export function waterCase(k: RecipeKit) {
  const shell = k.part('shroud', 179)
  const glass = k.part('view-port', 179)
  const back = k.part('backplate', -91)
  const sides = k.part('carrier', 90)
  const lit = optical(k)
  shell.userData.target = glass.userData.target = sides.userData.target = 0
  back.userData.target = 8
  facePlate(k, shell, glass, lit, sides)
  lit.zone('edge')
  edgeLighting(k, sides, lit)
  lit.zone('back')
  rearPlate(k, back, lit)
  return { shell, glass, back, sides, lit }
}
