import { sample, checked } from '../mesh.ts'
import type { Solids } from '../types.ts'
import type { SurfaceStyle } from '../../stock/shape.ts'
// Actual add-in card interfaces, in mm. They are generated independently of
// the board and are accepted only after reading back the public stock bytes.
import { LatheGeometry, Vector2, Shape, ExtrudeGeometry } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { weld } from '@gltf-transform/functions'
import { solids } from '../solids.ts'
import { need, sha } from '../../util.ts'
import { readGLB, io } from '../../stock/shape.ts'
import { x16Pinout } from './pcie.ts'
import { power12v2x6 } from './power.ts'
import { ad103 } from './survey.ts'

async function pack(f: Solids) {
  const v = await f.write()
  const { doc } = await readGLB(v.bytes)
  await doc.transform(weld())
  return { ...v, bytes: Buffer.from(await io().writeBinary(doc)) }
}

// PCIe CEM 4.0 §9.2.6, Figure 78. Reuse only the numbered x16 pin
// datums. There is no 32 GT/s I-bar fence on this 16 GT/s specimen.
export async function cem4() {
  const f = solids(),
    core: SurfaceStyle = [[0.35, 0.245, 0.089], 0.035, 0.537],
    cut: SurfaceStyle = [[0.542, 0.378, 0.153], 0.03, 0.516]
  const crease: [number, number, number, number][] = [
    [0, 3, 2, 1],
    [4, 5, 6, 7],
    [0, 1, 5, 4],
    [1, 2, 6, 5],
    [2, 3, 7, 6],
    [3, 0, 4, 7],
  ]
  for (const [l, r] of [
    [0, 11.2],
    [13.1, 84.3],
  ] as const) {
    const section = (y: number) => {
      const z = 0.75 - Math.max(1.3 - y, 0) * Math.tan(Math.PI / 9)
      const c = Math.max(0.5 - y, 0)
      return [
        [l + c, y, -z],
        [l + c, y, z],
        [r - c, y, z],
        [r - c, y, -z],
      ]
    }
    for (const [a, b] of [
      [0, 0.5],
      [0.5, 1.3],
      [1.3, 7],
    ] as const) {
      const faces = crease.filter((_, i) => i > 1 || (i === 0 && a === 0) || (i === 1 && b === 7))
      f.poly(a < 1.3 ? 'FR4 bevel' : 'FR4', [...section(a), ...section(b)], faces, a < 1.3 ? cut : core)
    }
    for (const d of [-1, 1])
      f.rect('Mask', (l + r) / 2, -6.314, d * 0.759, r - l, 1.372, 0.018, 0.007, [
        [0.01, 0.014, 0.017],
        0.03,
        0.53,
      ])
  }
  const m: SurfaceStyle = [[0.864, 0.548, 0.154], 0.938, 0.213]
  for (const { number, x, side } of x16Pinout) {
    const from = ['A1', 'B81'].includes(number) ? 2.4 : 1.69
    const z = side === 'B' ? 0.7675 : -0.7675
    // Individual polished contact with a rounded entry. Round-over of
    // the stamping silhouette is visible in DE-14, radii are fitted.
    const s = new Shape(),
      l = x - 0.35,
      r = x + 0.35,
      t = 5.6
    s.moveTo(l, from + 0.18)
    s.quadraticCurveTo(l, from, l + 0.18, from)
    s.lineTo(r - 0.18, from)
    s.quadraticCurveTo(r, from, r, from + 0.18)
    s.lineTo(r, t - 0.034)
    s.quadraticCurveTo(r, t, r - 0.034, t)
    s.lineTo(l + 0.034, t)
    s.quadraticCurveTo(l, t, l, t - 0.034)
    s.closePath()
    f.add(
      'Contact Au',
      new ExtrudeGeometry(s, { bevelEnabled: false, depth: 0.035, curveSegments: 5 }).translate(
        0,
        0,
        z - 0.0175,
      ),
      m,
    )
  }
  return pack(f)
}

// H+ and H++ share the reverse keyed cavity layout. Build the already
// validated socket body and through-hole elbows, then put the CEM 5.0
// tapered contact sections at their H+ stations. Do this at fabrication,
// never stretch or modify a checked-in stock model in the viewer.
export async function twelveVHPWR() {
  const source = await power12v2x6('covered')
  const { doc } = await readGLB(source.bytes)
  const gs = checked(doc.getRoot().listMeshes()[0])
    .listPrimitives()
    .filter((p) => p.getMaterial()?.getName() === 'pin')
  need(gs.length === 1, 'H+ family socket must retain a distinct contact group', 422, 'GAUGE')
  const attr = checked(gs[0]?.getAttribute('POSITION')),
    v = checked(attr.getArray())
  let main = 0,
    signal = 0
  for (let i = 0; i < v.length; i += 3) {
    const y = sample(v, i + 1),
      s = 7.895 - 1000 * y,
      z = 4.035 + 1000 * sample(v, i + 2)
    if (s > 2.8) continue
    if (z > 8) {
      v[i + 1] = y + 0.00125
      signal++
    } else {
      v[i + 1] = y - 0.00025
      main++
    }
  }
  need(main > 0 && signal > 0, 'Missing H+ blade groups', 422, 'GAUGE')
  attr.setArray(v)
  return { ...source, bytes: Buffer.from(await io().writeBinary(doc)) }
}

export async function kpa() {
  const f = solids()
  // KPA nominal 180-contact case. Use physical 0.47 mm solder spheres
  // flattened at the two lands to a 0.34 mm finished stand-off.
  const joint: [number, number][] = [
    [0, 0],
    [0.183, 0],
    [0.202, 0.012],
    [0.227, 0.084],
    [0.235, 0.17],
    [0.227, 0.256],
    [0.202, 0.328],
    [0.183, 0.34],
    [0, 0.34],
  ]
  const q = new LatheGeometry(
    joint.map((t) => new Vector2(...t)),
    16,
  ).rotateX(Math.PI / 2)
  for (const x of [-6.5, -5.5, -4.5, -3.5, -2.5, 2.5, 3.5, 4.5, 5.5, 6.5])
    for (let n = 0; n < 18; n++)
      f.add('post-reflow alloy', q.clone().translate(x * 0.75, (n - 8.5) * 0.75, 0), [
        [0.649, 0.63, 0.606],
        0.919,
        0.283,
      ])
  q.dispose()
  f.rect('organic substrate', 0, 0, 0.425, 12, 14, 0.17, 0.052, [[0.012, 0.038, 0.028], 0.015, 0.48])
  f.rect('mould compound', 0, 0, 0.805, 11.935, 13.935, 0.59, 0.083, [[0.026, 0.026, 0.032], 0.019, 0.622])
  return pack(f)
}

export async function processor() {
  const f = solids(),
    [w, h] = ad103.size,
    [a, b] = ad103.die
  need(
    ad103.digest === sha(Buffer.from(JSON.stringify(ad103.hits))) && ad103.hits.length === 85,
    'AD103 sample changed',
    422,
    'SURVEY',
  )
  const board: SurfaceStyle = [[0.01, 0.091, 0.143], 0.061, 0.463]
  f.rect('package edge', 0, 0, 0.46, w, h, 0.92, 0.15, [[0.01, 0.143, 0.17], 0.02, 0.552])
  f.rect('blue carrier', 0, 0, 1.01, w - 0.099, h - 0.099, 0.18, 0.053, board)
  f.rect('die shoulder', 0, 0, 1.185, a + 1.29, b + 1.29, 0.17, 0.071, [[0.195, 0.191, 0.175], 0.73, 0.368])
  f.rect('silicon', 0, 0, 1.5075, a, b, 0.475, 0.084, [[0.012, 0.011, 0.019], 0.37, 0.19])
  const small = (
    name: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r: number,
    style: SurfaceStyle,
  ) => f.add(name, new RoundedBoxGeometry(w, h, d, 1, r).translate(x, -y, z + d / 2), style)
  for (const [, x, y, w, h] of ad103.hits) {
    const dx = w > h ? 0.248 : 0,
      dy = h > w ? 0.248 : 0
    small('micro ceramic', x, y, 1.12, w > h ? 0.36 : 0.316, h > w ? 0.36 : 0.316, 0.25, 0.024, [
      [0.468, 0.381, 0.27],
      0.021,
      0.472,
    ])
    for (const t of [-1, 1])
      small(
        'post-reflow alloy',
        x + t * dx,
        y + t * dy,
        1.1,
        w > h ? 0.144 : 0.321,
        h > w ? 0.144 : 0.321,
        0.289,
        0.029,
        [[0.626, 0.608, 0.584], 0.91, 0.249],
      )
  }
  const m: SurfaceStyle = [[0.838, 0.583, 0.195], 0.914, 0.27],
    name = 'package index'
  for (const [type, x, y, d] of ad103.landmarks) {
    if (type === 'corner') {
      const p = new Shape()
      p.moveTo(x - d / 2, -y + d / 2)
      p.lineTo(x + d / 2, -y + d / 2)
      p.lineTo(x - d / 2, -y - d / 2)
      p.closePath()
      f.solid(name, p, 0.014, 1.107, m)
    } else if (type === 'square') small(name, x, y, 1.1, d, d, 0.014, 0.005, m)
    else if (type === 'cross') {
      small(name, x, y, 1.1, d, 0.16, 0.014, 0.005, m)
      for (const t of [-1, 1])
        small(name, x, y + (t * (d + 0.16)) / 4, 1.1, 0.16, (d - 0.16) / 2, 0.014, 0.005, m)
    } else f.circle(name, x, y, 1.107, d, 0.014, m)
  }
  return pack(f)
}
