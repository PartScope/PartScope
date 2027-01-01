import type { Pair } from '@partscope/fit/types'
import type { RecipeKit } from './types.ts'
import type { Group, Material } from 'three'
import { waterPoleCaps } from './water-power.ts'
import * as T from 'three'
import { fixings, socket, topZ as z } from './water-pcb.ts'
import { waterLayout } from './water-metric.ts'

// One continuous meniscus per observed contact face. The perimeter is
// bounded by the package. The height difference sets shoulder expansion.
// Keep all pads in a single indexed batch, with flat contact-face normals.
function thermalContacts(k: RecipeKit, p: Group, material: Material) {
  const vertices: number[] = [],
    indices: number[] = []
  const sites: NonNullable<typeof k.settings.waterThermal> = (k.settings.waterThermal = [])
  function gel(x: number, y: number, start: number, width: number, height: number, end: number) {
    if (end <= start) throw Error('导热胶接触高度错误')
    sites.push({ x, y, width, height, start, end })
    const w = width / 2,
      h = height / 2,
      r = Math.min(w * 0.23, h * 0.23, 0.841)
    const edge: [number, number, number, number][] = []
    for (let j = 0; j < 4; j++)
      for (let i = 0; i <= 6; i++) {
        const angle = ((j + i / 6) * Math.PI) / 2
        const a = Math.cos(angle),
          b = Math.sin(angle)
        edge.push([(j === 0 || j === 3 ? w - r : r - w) + a * r, (j < 2 ? h - r : r - h) + b * r, a, b])
      }
    const levels: [number, number][] = [
      [0, -0.118],
      [0.073, -0.039],
      [0.19, 0.003],
      [0.46, 0.043],
      [0.74, 0.027],
      [0.932, -0.013],
      [1, -0.091],
    ]
    const n = edge.length,
      offset = vertices.length / 3
    for (const [j, [t, g]] of levels.entries())
      for (const [i, [u, v, a, b]] of edge.entries()) {
        const q = g + 0.029 * Math.sin(Math.PI * t) * Math.cos(1.72 * u + 0.85 * v)
        vertices.push(x + u + a * q, -y + v + b * q, z + start + (end - start) * t)
        if (j) {
          const l = offset + (j - 1) * n + i,
            b = offset + (j - 1) * n + ((i + 1) % n)
          indices.push(l, b, b + n, l, b + n, l + n)
        }
      }
    for (const bottom of [true, false]) {
      const origin = offset + (bottom ? 0 : (levels.length - 1) * n)
      const hub = vertices.length / 3
      vertices.push(x, -y, z + (bottom ? start : end))
      for (let i = 0; i < n; i++) {
        const t = (origin + i) * 3
        vertices.push(vertices[t]!, vertices[t + 1]!, vertices[t + 2]!)
        const a = hub + i + 1,
          b = hub + 1 + ((i + 1) % n)
        indices.push(hub, bottom ? b : a, bottom ? a : b)
      }
    }
  }
  function seal() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(vertices, 3))
    g.setIndex(indices)
    g.computeVertexNormals()
    k.add(p, g, material, 0, 0, 0).name = 'thermal-contact'
  }
  return { gel, seal }
}

// The view from the removed PCB shows the contact side. There is no public
// section drawing of the pump / liquid galleries, so that volume stays shut.
export function waterBlock(k: RecipeKit, b: ReturnType<typeof import('./water-pcb.ts').waterBoard>) {
  const { mat, part, box, rect, slab, bore, slot, ring, steel, rubber } = k
  const p = part('cold-plate', 90)
  p.userData.target = 14
  const alloy = k.surface('aluminium', '#c4c3bd'),
    cu = k.surface('copper')
  const seal = k.surface('rubber', '#342f2c'),
    resin = k.surface('polymer')
  const paste = mat('#b6b6bf', 0.03, 0.833)
  const mirror = new T.MeshPhysicalMaterial({
    color: 0xaca9a3,
    metalness: 1,
    roughness: 0.218,
    clearcoat: 0.38,
    clearcoatRoughness: 0.25,
  })
  mirror.userData.nativePhysical = true
  const [cx, cy] = socket
  // Machine a single stepped shelf. The gaps between fingers leave the
  // four nearby cans and the upper screw ring clear of the copper.
  const carrier = k.path([
    [65.735, 31.57],
    [67.49, 29.78],
    [67.84, 29.78],
    [67.84, 23.35],
    [72.97, 23.35],
    [72.97, 27.66],
    [81.93, 27.66],
    [81.93, 26.74],
    [88.11, 26.74],
    [88.11, 29.78],
    [90.39, 29.78],
    [90.39, 23.07],
    [97.42, 23.07],
    [97.42, 21.15],
    [107.72, 21.15],
    [107.72, 29.78],
    [124.79, 29.78],
    [124.79, 20.56],
    [135.11, 20.56],
    [135.11, 22.44],
    [142.48, 22.44],
    [142.48, 29.78],
    [144.78, 29.78],
    [144.78, 26.64],
    [151.21, 26.64],
    [151.21, 26.78],
    [159.52, 26.78],
    [159.52, 29.03],
    [165.11, 29.03],
    [167.465, 31.385],
    [167.465, 113.01],
    [166.448, 114.03],
    [166.448, 124.87],
    [161.42, 124.87],
    [161.42, 118.57],
    [151.22, 118.57],
    [151.22, 120.72],
    [145.44, 120.72],
    [145.44, 115.02],
    [136.98, 115.02],
    [136.98, 124.51],
    [104.18, 124.51],
    [104.18, 115.02],
    [87.86, 115.02],
    [87.86, 119.93],
    [82.21, 119.93],
    [82.21, 118.98],
    [72.52, 118.98],
    [72.52, 123.87],
    [67.36, 123.87],
    [67.36, 115.02],
    [65.735, 113.39],
  ])
  for (const [x, y] of fixings) bore(carrier, x, y, 2.437)
  // Leave the corners of the ledger relieved at the two pairs of R22s.
  const copper = k.path([
    [67.185, 41.97],
    [69.21, 39.945],
    [89.395, 39.945],
    [89.395, 31.61],
    [91.44, 29.565],
    [141.76, 29.565],
    [143.805, 31.61],
    [143.805, 39.945],
    [163.98, 39.945],
    [166.015, 41.97],
    [166.015, 102.83],
    [163.98, 104.855],
    [143.805, 104.855],
    [143.805, 114.49],
    [141.76, 116.545],
    [91.44, 116.545],
    [89.395, 114.49],
    [89.395, 104.855],
    [69.21, 104.855],
    [67.185, 102.83],
  ])
  slab(p, cu, copper, z + 3.328, 2.718, 0.184)
  const tongue = rect(cx, 73.055, 54.41, 86.98, 1.93)
  slab(p, cu, tongue, z + 3.117, 0.214, 0.072)
  slab(p, cu, carrier, z + 6.04, 3.42, 0.271)
  const insulator = rect(cx, cy, 101.93, 85.49, 2.16)
  for (const [x, y] of fixings) bore(insulator, x, y, 2.276)
  slab(p, resin, insulator, z + 9.417, 6.38, 0.371)
  for (const [x, y] of fixings) {
    ring(p, steel, x, y, z + 0.068, 1.378, 2.15, 9.53, 0.086)
    ring(p, cu, x, y, z + 4.818, 2.146, 3.01, 1.59, 0.118)
  }
  // The bright round details are recessed in the copper. In the contact
  // photograph their rims obscure the inner floors at grazing incidence.
  const pad = rect(cx, cy, 47.27, 48.65, 4.16)
  const seats: Pair[] = [
    [cx, 50.87],
    [cx, 93.93],
  ]
  for (const d of [-1, 1])
    for (const y of [54.55, 60.59, 66.63, 78.17, 84.21, 90.25]) seats.push([cx + d * 19.636, y])
  const seatProfile: [number, number][] = [
    [0, 0.862],
    [1.073, 0.862],
    [1.16, 0.828],
    [1.223, 0.756],
    [1.267, 0.54],
    [1.38, 0.431],
    [1.972, 0.027],
    [2.033, 0],
    [2.118, 0],
    [2.118, 1.08],
    [0, 1.08],
  ]
  const cut = waterPoleCaps(
    new T.LatheGeometry(
      seatProfile.map((a) => new T.Vector2(...a)),
      48,
    ),
  ).rotateX(Math.PI / 2)
  for (const [x, y] of seats) bore(pad, x, y, 2.108)
  slab(p, cu, pad, z + 2.19, 1.148, 0.083)
  k.instances(
    p,
    cu,
    cut,
    seats.map(([x, y]) => new T.Matrix4().makeTranslation(x - k.W / 2, k.H / 2 - y, z + 2.19)),
    'machined recess',
  )
  // Retaining dam and contact island. The liquid layer is confined to the
  // footprint of the exposed die and is fully hidden by the assembled board.
  const lip = rect(cx, cy, 27.76, 33.81, 1.268)
  slot(lip, cx, cy, 25.57, 31.438, 0.649)
  slab(p, seal, lip, z + 1.814, 0.568, 0.093)
  box(p, mirror, cx, cy, z + 2.023, 24.46, 30.46, 0.167, 0.078)
  const { gel, seal: sealContacts } = thermalContacts(k, p, paste)
  for (const { x, y, w, h } of b.memory) gel(x, y, 1.13, w - 0.18, h - 0.19, w > h && y < 106 ? 3.328 : 3.117)
  // The two corrugated saddles follow the two distinct power columns.
  // Their inner ledges follow the 12 + 12 rectangular components, not
  // the staggered pitch of the 12 + 13 chokes or their power stages.
  function rail(first: number, last: number, half: number, floor: number) {
    const [, x, y0, , h0] = waterLayout.components[first]!
    const [, x1, y1, , h1] = waterLayout.components[last]!
    if (x1 !== x) throw Error('WATERFORCE 冷板接触带不共线')
    const low = y0 - h0 / 2 - 0.238,
      high = y1 + h1 / 2 + 0.238
    const strip = rect(x, (low + high) / 2, 2 * half, high - low, 0.33)
    slab(p, alloy, strip, z + floor, 6.45 - floor, 0.141)
  }
  for (const [x, y, w, l] of [
    [51.53, 71.72, 27.58, 108.33],
    [181.13, 73.34, 27.96, 112.12],
  ] as const) {
    box(p, alloy, x, y, z + 6.45, w, l, 3.46, 0.652)
    box(p, resin, x, y, z + 9.794, w, l, 5.16, 0.711)
  }
  rail(18, 51, 3.075, 3.288)
  rail(19, 52, 2.794, 3.582)
  rail(54, 90, 3.065, 3.288)
  rail(55, 91, 2.75, 3.582)
  function island(x: number, y: number, w: number, h: number, bottom: number) {
    box(p, cu, x, y, z + bottom, w + 0.132, h + 0.132, 6.054 - bottom, 0.238)
  }
  for (const [i, [kind, x, y, w, h]] of waterLayout.components.entries()) {
    if (kind === 'choke') gel(x, y, 4.556, w - 0.32, h - 0.21, 6.45)
    if (kind === 'poly' && i !== 181 && i !== 182) {
      if (i >= 92 || i === 85) island(x, y, w, h, 3.582)
      const clearance = waterLayout.components[i]![5] ? 0.3 : 0
      gel(x, y + (i === 85 ? -clearance : clearance), 2.025, w - 0.28, h - 1.21 - 2 * clearance, 3.582)
    }
    if (kind === 'drmos' || i === 150 || i === 151) {
      const outer = x < 50 || x > 185
      if (!outer) island(x, y, w, h, 3.31)
      if (kind === 'auxic') gel(x + 0.131, y + 0.131, 1.16, w * 0.616, h * 0.616, 3.31)
      else gel(x, y, 1.16, w - 0.184, h - 0.192, outer ? 3.288 : 3.31)
    }
    if (kind === 'auxmem') gel(x, y, 4.556, w - 0.251, h - 0.18, 6.04)
    if (i === 145 || i === 146) gel(x, y, 4.09, w * 0.738, h * 0.738, 6.04)
  }
  sealContacts()
  // Join the hose barbs to the end tank inside the carrier.
  box(p, resin, 207.74, 111.85, z + 8.922, 35.11, 32.03, 8.754, 1.95)
  for (const y of [104.56, 120.56]) {
    const o = ring(p, rubber, 225.477, y, 1.39, 3.88, 5.962, 1.784, 0.125)
    o.rotation.y = Math.PI / 2
    o.position.z = 1.39
  }
  k.settings.contactCount = { vram: b.memory.length, power: b.cells.length }
  return p
}
