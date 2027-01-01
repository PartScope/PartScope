import type { Pair } from '@partscope/fit/types'
import type { RecipeKit, WaterBank, StandardPart } from './types.ts'
import type { Group } from 'three'
import { waterDisplay } from './water-display.ts'
import { waterSupply, registerWaterArtwork, waterRear, waterPoleCaps } from './water-power.ts'
import { twoSlotBracket } from './pcie-bracket.ts'
import { drawings } from '@partscope/fit/pcie'
import * as T from 'three'
import { waterLayout } from './water-metric.ts'
import { boardStack, cardShoulders, installCardEdge, mountStock } from './stock-part.ts'
import { yz, powerSocket, headerCut, connectorDrills, viaSleeve } from './gpu-ports.ts'
import { logicPackage, gddr7, smdBank, supplyKit } from './gpu-silicon.ts'
import { guideCorners } from './package-focus.ts'

const drawing = drawings.waterforce
export const topZ = drawing.surface,
  backZ = topZ - boardStack
export const screws = waterLayout.holes
export const socket: [number, number] = [116.6, 72.4]
export const fixings = screws.slice(8, 12)
export const vram = waterLayout.components
  .filter((c) => c[0] === 'ddr')
  .map((c) => ({ name: c[5], x: c[1], y: c[2], w: c[3], h: c[4] }))
function ioplate(k: RecipeKit, p: Group, port: typeof waterLayout.components) {
  const { slab, bore, tin, gold, box, steel, path } = k
  const satin = k.surface('steel')
  const { x, plate: s, thickness, z: mid } = twoSlotBracket(k, p, satin)
  const z = -5.18
  for (const [, , y, , h, t] of port) {
    const hdmi = t === 'HDMI'
    k.slot(s, z, y, hdmi ? 7.61 : 8.64, hdmi ? 16.71 : 18.61, 0.71)
    waterDisplay(k, p, x - 0.73, y, z, topZ, hdmi, hdmi ? 17.2 : 18.45)
    box(p, tin, 20.15, y, topZ, 13.13, h - 0.33, hdmi ? 1.24 : 0.86, 0.12)
    for (const j of [-1, 1])
      box(p, gold, 17.565, y + j * (h / 2 - 0.711), topZ + 0.04, 13.93, 0.542, 2.43, 0.134)
  }
  for (let i = 0; i < 8; i++) {
    const y = 48.08 + i * 11.42
    s.holes.push(
      path(
        [
          [mid + 16.9, y + 6.45],
          [mid + 34.98, y],
          [mid + 34.98, y + 6.29],
          [mid + 16.9, y + 12.74],
        ],
        new T.Path(),
      ),
    )
  }
  const fixZ = mid + 12.66
  for (const y of [53.63, 86.21, 118.6]) bore(s, fixZ, y, 1.11)
  yz(k, p, satin, s, x, thickness, 0.045).name = 'pcie-io-shield'
  for (const y of [53.63, 86.21, 118.6]) {
    const a = k.rect(fixZ, y, 3.66, 3.66, 1.68)
    k.slot(a, fixZ, y, 1.94, 0.527, 0.12)
    yz(k, p, tin, a, x - 0.61, 0.61)
  }
  for (const n of [7, 16]) {
    const [u, y] = screws[n]!
    // The lower folded foot ends at the cropped land of H17. The hole and
    // the two-slot bracket face stay fixed. Concealed shanks are estimates.
    const left = x + thickness + 0.086,
      right = u + 3.21
    const low = n === 16 ? y + 2.245 : y + 3.115
    const high = y - 3.115
    const foot = k.rect((left + right) / 2, (high + low) / 2, right - left, low - high, 0.86)
    bore(foot, u, y, 1.402)
    slab(p, steel, foot, backZ - 1.24, 1.194, 0.086).name = 'folded-io-foot'
    k.cylinder(p, steel, u, y, backZ - 1.24, 1.266, topZ + 0.051 - backZ + 1.24, 32).name = 'io-foot-shank'
    k.screw(p, u, y, topZ + 0.051, n === 16 ? 2.08 : 2.12, false, tin)
  }
}

// Use the locked stock geometry once, then place identical metal and
// polymer draws as GPU instances. Per-placement proof remains inspectable.
const batches = new WeakMap<RecipeKit, Map<string, { stock: StandardPart; templates: T.Mesh[] }>>()
function mountSet(
  k: RecipeKit,
  p: Group,
  id: string,
  locations: [number, number, number, number][],
  ferrite?: T.MeshStandardMaterial,
) {
  let local = batches.get(k)
  if (!local) batches.set(k, (local = new Map()))
  if (!local.has(id)) {
    const templates: T.Mesh[] = []
    const probe: RecipeKit = {
      ...k,
      settings: {},
      add<G extends T.BufferGeometry, M extends T.Material>(_p: Group, geometry: G, material: M) {
        if (typeof material === 'string' || Array.isArray(material))
          throw Error('A stock part requires one material')
        const q = new T.Mesh(geometry, material)
        templates.push(q)
        return q
      },
    }
    if (ferrite)
      probe.surface = (finish: string, ...args) =>
        finish === 'ferrite' ? ferrite : k.surface(finish, ...args)
    const stock = mountStock(probe, p, k.standard[id], id, 0, 0, 0)
    if (id === 'can-smd-d63-h71') for (const item of templates) waterPoleCaps(item.geometry)
    local.set(id, { stock, templates })
  }
  const { stock, templates } = local.get(id)!
  const matrices = locations.map(([x, y, z, turn]) => {
    const m = new T.Matrix4().makeRotationZ((-turn * Math.PI) / 180)
    m.setPosition(x - k.W / 2, k.H / 2 - y, z)
    ;(k.settings.standardParts ??= []).push({ ...stock, at: [x, y, z], turn })
    return m
  })
  for (const item of templates) {
    const mesh = k.instances(
      p,
      (item.name === 'ferrite' && ferrite) || item.material,
      item.geometry,
      matrices,
      item.name,
    )
    Object.assign(mesh.userData, item.userData)
  }
}

// W-32GD. The long edge in both stripped-card views is also the datum of
// the installed x16 component. Keep its origin, key and 7 mm join unchanged.
// Distances are from key X and physical toe W, per CEM 4.0 figs. 61F / 64B.
function southOutline(X: number, W: number): Pair[] {
  const bevel = 0.046
  const arc = (cx: number, h: number, radius: number, from: number, to: number, n: number) =>
    Array.from({ length: n + 1 }, (_, i): [number, number] => {
      const t = ((from + ((to - from) * i) / n) * Math.PI) / 180
      return [cx + radius * Math.cos(t), h + radius * Math.sin(t)]
    })
  // The board extruder expands the side wall by bevel. Offset only the
  // outline being extruded so the finished external profile is nominal.
  function finish(points: Pair[]) {
    return points.slice(1, -1).map(([x, y]: [number, number], i): [number, number] => {
      const normal = (a: Pair, b: Pair): [number, number] => {
        const dx = b[0] - a[0],
          dy = b[1] - a[1],
          d = Math.hypot(dx, dy)
        return [dy / d, -dx / d]
      }
      const a = normal(points[i]!, points[i + 1]!)
      const b = normal(points[i + 1]!, points[i + 2]!)
      const e = bevel / (1 + a[0] * b[0] + a[1] * b[1])
      return [X + x + e * (a[0] + b[0]), W - y - e * (a[1] + b[1])]
    })
  }
  const hook = finish([
    [171.911, 20],
    [171.911, 12.8],
    ...arc(83.65, 11.05, 1.75, 90, 180, 12),
    ...arc(83.65, 9.75, 1.75, 180, 270, 12),
    [87.6, 8],
    [87.6, 3 + 1.4 * Math.sqrt(3)],
    [86.2, 3],
    [75.4, 3],
    [74.9, 3.5],
    ...arc(73.525, 7.675, 1.375, 0, 180, 24),
    [72.15, 7],
  ])
  const lugs = finish([
    [-12.15, 7],
    ...arc(-13.975, 10.975, 1.825, 0, 180, 24),
    [-15.8, 4.55],
    [-23.8, 4.55],
    ...arc(-24.3, 12.3, 0.5, 0, 90, 8),
    ...arc(-41.65, 12.3, 0.5, 90, 180, 8),
    ...arc(-42.65, 5.05, 0.5, 0, -90, 8),
    ...arc(-56.65, 5.05, 0.5, -90, -180, 8),
    [-57.15, 20],
  ])
  return [...hook, ...cardShoulders(X, W, bevel), ...lugs]
}

export function waterBoard(k: RecipeKit) {
  registerWaterArtwork(k)
  const { part, pcb, rect, path, bore, box, mat, ring, slab, tin, gold, mask, row, settings } = k
  const z = topZ,
    Z = backZ
  const site = waterSupply(k, z)
  const group = (name: string, index: number, lift = 0, x = 0, y = 0) => {
    const p = part(name, lift, x, y)
    p.userData.target = index
    return p
  }
  const edge = group('x16', 2),
    io = group('ports', 6, -5, -27),
    gpu = group('processor', 3, 10)
  const vrm = group('vrm', 9),
    power = group('12v', 5),
    ctrl = group('mps-control', 10),
    led = group('rgb-control', 11)
  const spare = group('P6-blank', 12),
    pwm = group('pump-fan-connectors', 13),
    memory: ((typeof vram)[number] & { p: Group })[] = [],
    cells: Pair[] = []
  // Keep existing pick indices (0…31). Both the legend and the solid
  // inherit the section pick, including the terminal and the shoulder.
  const inductorParts = ['left', 'right', 'north', 'south', 'tail'].map((name, i) =>
    group('inductor-' + name, 32 + i),
  )
  const inductorSites: WaterBank['inductorSites'] = inductorParts.map(() => [])
  const solder = k.surface('solder'),
    bronze = k.surface('copperRing')
  const white = k.surface('ink', '#d5d3c7'),
    chipMat = k.surface('ferrite', '#4d4b49')
  const shimMetal = k.surface('nickel', '#c9bca5')
  const silk = (p: Group, x: number, y: number, w: number, h: number) =>
    row(p, white, x, y, z + 0.007, w, h, 0.017, 'box')
  const frame = (p: Group, x: number, y: number, w: number, h: number, t = 0.121) => {
    const a = rect(x, y, w, h, 0.155)
    k.slot(a, x, y, w - 2 * t, h - 2 * t, 0.067)
    slab(p, white, a, z + 0.005, 0.022, 0.005)
  }
  // Component-side legend positions are registered in the print job.
  // A missing imprint stays blank. Never fall back to a guessed device code.
  const boardPrint = (p: Group, id: string, x: number, y: number, w: number, h: number) =>
    k.imprint?.(p, id, x, y, z + 0.031, w, h)
  const equipment: WaterBank = {
    can: [],
    holes: [],
    slots: [],
    pads: [],
    headers: [],
    marks: [],
    inductorSites,
    terminals: [],
  }
  settings.waterBank = equipment
  // Real edge notch through the P6 contact field. It is beside two small
  // vertical headers. No second power connector is fitted on this product.
  const s = path([
    [drawing.key - 57.15 + 0.046, 11.96],
    [13.94, 9.63],
    ...headerCut(k, 0.046),
    [236.99, 9.63],
    [240.58, 13.18],
    [240.58, 106.51],
    [232.76, 106.51],
    [232.76, 116.42],
    [240.58, 116.42],
    ...southOutline(drawing.key, drawing.south),
  ])
  settings.bores = []
  for (const [n, [x, y, r]] of screws.entries()) {
    const hole = n >= 8 && n <= 11 ? 1.84 : 1.54
    bore(s, x, y, hole)
    site.registration(x, y, r, hole, Z, n)
    settings.bores.push({ x, y, r, hole, name: 'H' + (n + 1), lo: Z, hi: z })
  }
  site.finishRings()
  // P6 is vacant, including the two obround retention cutouts. Pin one
  // uses a square annulus. Other vacant connector sites use separate holes.
  const plated = (x: number, y: number, r: number, R: number, tag: string, square = false, finish = gold) => {
    equipment.holes.push({ x, y, r, R, tag, square })
    if (!square) return viaSleeve(k, spare, s, x, y, Z, z, r, R, finish)
    bore(s, x, y, r + 0.102)
    ring(spare, finish, x, y, Z - 0.006, r + 0.004, r + 0.047, z - Z + 0.012, 0.006)
    for (const v of [Z - 0.036, z + 0.002]) {
      const q = rect(x, y, R * 2, R * 2, 0.048)
      bore(q, x, y, r + 0.003)
      slab(spare, finish, q, v, 0.034, 0.008)
    }
  }
  const dnp = [
    ...Array.from({ length: 12 }, (_, i): [number, number, number, number] => [
      228.02 + 3 * (i % 2),
      104.26 + 3 * Math.floor(i / 2),
      0.36,
      0.798,
    ]),
    ...Array.from({ length: 4 }, (_, i): [number, number, number, number] => [
      225.32,
      108.78 + 2 * i,
      0.235,
      0.52,
    ]),
  ]
  for (const [i, [x, y, r, R]] of dnp.entries()) plated(x, y, r, R, 'p6', i === 10)
  for (const y of [105.17, 118.39]) {
    const x = 235.31,
      w = 2.31,
      h = 0.78
    k.slot(s, x, y, w + 0.176, h + 0.176, h / 2 + 0.088)
    equipment.slots.push({ x, y, w, h })
    for (const [W, H, start, t] of [
      [w + 0.098, h + 0.098, Z, z - Z],
      [2.83, 1.32, Z - 0.039, 0.039],
      [2.83, 1.32, z, 0.039],
    ] as const) {
      const q = rect(x, y, W, H, H / 2)
      k.slot(q, x, y, w, h, h / 2)
      slab(spare, gold, q, start, t, 0.008)
    }
  }
  for (const [index, [kind, x, y, w, h, ref]] of waterLayout.components.entries()) {
    if (kind === 'pads') {
      const count = Number(ref),
        u = w > h,
        cols = count === 12 ? 6 : count
      for (let j = 0; j < count; j++) {
        const a = ((j % cols) - (cols - 1) / 2) * 2
        const b = count === 12 ? (j >= 6 ? 1 : -1) : 0
        plated(
          x + (u ? a : b),
          y + (u ? b : a),
          0.34,
          0.741,
          'vacancy-' + index,
          j === 11 || (count === 5 && j === 4),
        )
      }
    }
    if (kind === 'tpair')
      for (const d of [-1, 1]) plated(x + d * 1.11, y, 0.44, 0.865, 'pair-' + index, false, bronze)
    for (const [u, v, r] of waterLayout.empty[index]?.holes || []) {
      bore(s, u, v, r + 0.046)
      equipment.holes.push({ x: u, y: v, r, R: r, tag: 'clear-' + index })
    }
  }
  connectorDrills(k, s, waterLayout.components, Z, z)
  slab(pcb, [mask, k.edge], s, Z, z - Z, 0.046)
  settings.p6 = dnp
  installCardEdge(k, edge, drawing.key, drawing.south, Z, z)
  // White outline stays clear of the unplated latch cutout. The left edge
  // wraps around four sense lands. Use narrow print-height geometry.
  for (const y of [102.03, 121.45]) silk(spare, 232.34, y, 15.09, 0.141)
  const bar = (a: number, b: number) => silk(spare, 224.86, (a + b) / 2, 0.134, b - a)
  bar(102.03, 108.09)
  bar(115.48, 121.45)
  for (let j = 0; j < 4; j++) {
    const y = 108.78 + 2 * j
    const line = new T.Shape()
    line.absarc(225.32, -y, 0.916, 2.12, 4.16, false)
    line.absarc(225.32, -y, 0.774, 4.16, 2.12, true)
    line.closePath()
    slab(spare, white, line, z + 0.006, 0.019, 0.004)
    if (j < 3) bar(y + 0.68, y + 1.32)
  }
  for (const [id, x, y, w, h] of [
    ['gigabyte', 118.12, 134.96, 15.27, 2.57],
    ['hdmi', 93.61, 135.82, 13.53, 2.51],
    ['stamp202', 49.6, 137.94, 3.23, 1.8],
    ['p6', 228.11, 101.16, 1.4, 1.01],
    ['mt2', 232.35, 101.33, 3.83, 1.03],
    ['s1', 223.78, 114.92, 0.8, 1.16],
    ['s4', 224.07, 107.17, 0.79, 1.18],
    ['p1', 224.89, 122.17, 1.22, 1.03],
    ['bank11', 208.06, 130.75, 1.03, 0.91],
    ['bank12', 208.1, 124.02, 1.02, 0.92],
    ['bank2', 220.87, 124.03, 0.45, 0.87],
  ] as const) {
    boardPrint(['gigabyte', 'hdmi', 'stamp202'].includes(id) ? edge : spare, id, x, y, w, h)
    equipment.marks.push({ id, x, y, w, h })
  }
  ioplate(
    k,
    io,
    waterLayout.components.filter((c) => c[0] === 'port'),
  )
  const supply = supplyKit(k)
  const record = (
    p: Group,
    kind: string,
    x: number,
    y: number,
    w: number,
    h: number,
    back = false,
    name = '',
  ) => (settings.placements ??= []).push({ part: p.name, kind, x, y, w, h, back, name })
  const r10 = k.surface('ferrite', '#888a76'),
    r22 = k.surface('ferrite', '#aaa298')
  // Geometry comes from the common library, while an individual Y/X turn
  // puts the crescent and the two clipped base corners on the observed side.
  const canSites = waterLayout.components.flatMap<[number, number, number, number]>(([kind, x, y], i) =>
    kind === 'can' ? [[x, y, z + 3.55, waterLayout.canTurns[i]!]] : [],
  )
  mountSet(k, vrm, 'can-smd-d63-h71', canSites)
  const folded = 'choke-window-951-734',
    foot = k.standard[folded]?.fit
  if (!foot) throw Error('Missing inductor footprint: ' + folded)
  const chokes = new Map<string, { p: Group; ref: string; at: [number, number, number, number][] }>()
  for (const [index, [kind, x, y, w, h, ref]] of waterLayout.components.entries()) {
    let p = pcb
    const ink = (top: number, a = w, b = h) => k.imprint?.(p, index, x, y, z + top + 0.006, a, b)
    switch (kind) {
      case 'gpu': {
        p = gpu
        const shim = rect(x, y, w, h, 1.35)
        k.slot(shim, x, y, 35.91, 42.72, 0.76)
        // The photo resolves the exposed frame and carrier only. A thin bonding
        // ledge closes the stand-off without inventing a buried GPU ball map.
        const bond = rect(x, y, w - 0.72, h - 0.72, 1.19)
        k.slot(bond, x, y, 36.22, 43.05, 0.85)
        slab(p, k.encap, bond, z, 0.174, 0.029)
        slab(p, shimMetal, shim, z + 0.174, 1.464, 0.128)
        logicPackage(k, p, {
          index,
          x,
          y,
          z,
          w: 35.51,
          h: 42.27,
          dw: 24.44,
          dh: 30.47,
          code: ref,
          shims: false,
        })
        break
      }
      case 'ddr': {
        p = group('gddr7-' + ref, 16 + memory.length, 5.3)
        const rot = h > w ? 1 : x < 100 ? 2 : 0
        gddr7(k, p, { index, x, y, z, rotate: rot })
        memory.push({ ...vram[memory.length]!, p })
        break
      }
      case 'aux':
      case 'choke':
      case 'auxmem': {
        if (kind === 'aux' && ref !== 'R22') {
          p = vrm
          supply.inductor(p, x, y, z, w, h, index)
          break
        }
        const region = kind === 'choke' ? (x < 100 ? 0 : 1) : kind === 'auxmem' ? (y < 75 ? 2 : 3) : 4
        p = inductorParts[region]!
        inductorSites[region]!.push({ index, x, y, w, h, code: ref })
        if (region === 4) {
          // At the two board-tail sites a copper lip is visible beneath the
          // package. The photographs do not show the long folded shoulders.
          for (const d of [-1, 1]) row(p, k.copper, x + d * (w / 2 - 0.49), y, z, 1.18, h - 0.46, 0.283)
          box(p, chipMat, x, y, z + 0.23, w - 0.143, h - 0.144, 4.17, 0.327)
          box(p, r22, x, y, z + 4.356, w - 0.139, h - 0.14, 0.2, 0.088)
          ink(4.556, w - 0.139, h - 0.14)
          break
        }
        const turn = h > w ? 90 : region === 1 ? 180 : 0
        const u = turn === 0 ? 1 : turn === 180 ? -1 : 0,
          v = turn === 90 ? 1 : 0
        const batch = region + '-' + ref
        if (!chokes.has(batch)) chokes.set(batch, { p, ref, at: [] })
        chokes
          .get(batch)!
          .at.push([x - u * foot.bodyCenter[0], y - v * foot.bodyCenter[0], z + foot.height / 2, turn])
        for (const j of [0, 1]) {
          const ext = foot.exposedX[j]!,
            step = (foot.body[0] / 2 + ext / 2) * (j ? 1 : -1)
          site.tab(p, index, x + step * u, y + step * v, v ? foot.tabWidth : ext, v ? ext : foot.tabWidth)
          equipment.terminals.push({
            index,
            x: x + step * u,
            y: y + step * v,
            w: v ? foot.tabWidth : ext,
            h: v ? ext : foot.tabWidth,
            turn,
            long: !!j,
          })
        }
        const [width, depth] = foot.body
        ink(foot.height, v ? depth : width, v ? width : depth)
        break
      }
      case 'can': {
        p = vrm
        site.can(p, index, x, y, waterLayout.canTurns[index]!)
        ink(7.1, 5.63, 5.63)
        equipment.can.push({ index, x, y, top: z + 7.1, turn: waterLayout.canTurns[index]!, label: ref })
        break
      }
      case 'poly': {
        p = vrm
        site.polymer(p, index, x, y, w, h, Boolean(ref), ink)
        break
      }
      case 'socket':
        p = power
        powerSocket(k, p, x, z)
        break
      case 'dnp':
      case 'tpair':
        p = spare
        break
      case 'port':
        p = io
        break
      case 'header':
      case 'wafer': {
        p = pwm
        const single = kind === 'header',
          right = h > w,
          id = single ? 'header-3p-p20-window' : 'header-2x6-p20-keyed'
        const u = x + (right ? 0.2275 : 0),
          v = y - (right || !single ? 0 : 0.2275),
          rot = right ? 90 : 0
        const item = mountStock(k, p, k.standard[id], id, u, v, z + 2.985, rot)
        equipment.headers.push({
          index,
          x,
          y,
          rot,
          poles: item.contacts,
          guide: single ? (right ? '+X' : '-Y') : '-Y',
        })
        if (single) frame(pcb, x, y, right ? 5.57 : 10.42, right ? 10.13 : 5.31, 0.134)
        break
      }
      case 'pads': {
        p = spare
        if (index === 168) {
          frame(p, x + 0.53, y, 4.66, 9.58)
          frame(p, x + 0.64, y, 5.72, 10.53)
        } else frame(p, x, y, w - 0.145, h - 0.076)
        break
      }
      case 'smt-dnp':
      case 'mixed-dnp': {
        p = spare
        const a = waterLayout.empty[index]
        if (!a) throw Error('No empty solder site for ' + index)
        frame(p, ...a.frame)
        for (const [u, v, width, height] of a.smd) {
          row(p, gold, u, v, z + 0.006, width, height, 0.032)
          equipment.pads.push({ index, x: u, y: v, w: width, h: height })
        }
        break
      }
      case 'shunt': {
        p = vrm
        const across = w > h
        box(p, tin, x, y, z, w, h, 0.359, 0.07)
        box(p, k.encap, x, y, z + 0.353, across ? w - 0.995 : w, across ? h : h - 0.995, 0.367, 0.083)
        for (const d of [-1, 1])
          row(
            p,
            tin,
            x + (across ? d * (w / 2 - 0.257) : 0),
            y + (across ? 0 : d * (h / 2 - 0.257)),
            z + 0.336,
            across ? 0.49 : w,
            across ? h : 0.49,
            0.435,
          )
        if (ref) ink(0.72)
        break
      }
      case 'mcu': {
        p = led
        const id = 'lqfp48-7x7-p050'
        mountStock(k, p, k.standard[id], id, x, y, z + 0.75)
        for (let i = 0; i < 12; i++)
          for (const d of [-1, 1]) {
            const off = (i - 5.5) * 0.5
            row(p, solder, x + off, y + 4.2 * d, z - 0.006, 0.282, 0.587, 0.071)
            row(p, solder, x + 4.2 * d, y + off, z - 0.006, 0.587, 0.282, 0.071)
          }
        ink(1.5, 6.71, 6.71)
        break
      }
      case 'rom': {
        // The macro shows two opposing banks of four formed legs. Use the
        // SO-8 branch of the shared package kit without a fabricated legend.
        supply.qfn(p, x, y, z, w, h, 'ROM', false, 1.42)
        break
      }
      case 'sot3':
      case 'so8': {
        const chip = index === 149 || index === 184
        p = chip ? vrm : led
        const small = kind === 'sot3',
          n = small ? 2 : 4,
          turned = index === 184
        const a = turned ? h : w,
          b = turned ? w : h,
          t = chip ? 0.698 : 1
        const pos = (u: number, v: number): Pair => (turned ? [x + v, y - u] : [x + u, y + v])
        const xy = (u: number, v: number): Pair => (turned ? [v, u] : [u, v])
        box(p, k.encap, x, y, z + 0.087, ...xy(a - 0.259 * t, b - 1.192 * t), chip ? 0.843 : 0.93, 0.132 * t)
        for (const d of [-1, 1]) {
          const m = small && d < 0 ? 1 : n
          for (let i = 0; i < m; i++) {
            const offset = (i - (m - 1) * 0.5) * (small ? 1.91 * t : 0.65)
            row(
              p,
              solder,
              ...pos(offset, d * (b / 2 - 0.258 * t)),
              z,
              ...xy(small ? 0.44 * t : 0.291, 0.497 * t),
              0.17 * t,
            )
            row(
              p,
              tin,
              ...pos(offset, d * (b / 2 - 0.417 * t)),
              z + 0.143 * t,
              small ? 0.364 * t : 0.237,
              0.634 * t,
              0.137 * t,
              'bevel',
              turned ? Math.PI / 2 : 0,
              -d * 0.657,
            )
          }
        }
        break
      }
      default: {
        p = { pwm: ctrl, drmos: vrm, auxic: vrm }[kind] || pcb
        if (kind === 'pwm' || kind === 'drmos') site.qfn(p, index, x, y, kind === 'pwm')
        else supply.qfn(p, x, y, z, w, h, '', false, 1.16)
        if (kind === 'drmos') cells.push([x, y])
      }
    }
    record(p, kind, x, y, w, h, false, ref)
  }
  site.printCodes(vrm)
  waterRear(k, vrm, pwm, Z)
  for (const { p, ref, at } of chokes.values()) mountSet(k, p, folded, at, ref === 'R10' ? r10 : r22)
  // Measured marks, reconstructed footprint shoulders and polarity symbols.
  // Keep the solder-mask layer clear of the exposed plated contacts.
  settings.waterBank.outlineCount = waterLayout.outlines.length
  for (const [a, b, c, d, t] of waterLayout.outlines) {
    row(
      pcb,
      white,
      (a + c) / 2,
      (b + d) / 2,
      z + 0.004,
      Math.hypot(a - c, b - d) + t * 0.27,
      t,
      0.013,
      'box',
      -Math.atan2(d - b, c - a),
    )
  }
  const bands = waterLayout.passives.map<[string, number, number, number, number[]]>(([kind, x, y, w, h]) => [
    kind,
    w,
    h,
    0,
    [x, y],
  ])
  smdBank(k, pcb, bands, z, Z, record)
  // The microscope pass also resolves metal-to-body-to-metal pairs. Neutral
  // encapsulant colours record the observation without assigning a circuit role.
  for (const [x, y, radius] of waterLayout.fiducials) {
    row(pcb, bronze, x, y, z, 2 * radius, 2 * radius, 0.034, 'round')
    ring(pcb, k.edge, x, y, z, radius + 0.051, radius + 0.501, 0.011, 0)
  }
  const tones = {
    tan: mat('#917050', 0.053, 0.54),
    slate: mat('#313039', 0.037, 0.572),
    ash: mat('#93918a', 0.051, 0.62),
  }
  for (const [tone, x, y, w, h] of waterLayout.micro) {
    const horizontal = w > h,
      long = Math.max(w, h),
      t = Math.min(w, h) * (tone === 'slate' ? 0.395 : 0.591)
    row(
      pcb,
      tones[tone],
      x,
      y,
      z + 0.023,
      w * (horizontal ? 0.663 : 0.961),
      h * (horizontal ? 0.961 : 0.663),
      t - 0.023,
      'box',
    )
    for (const d of [-1, 1]) {
      const step = d * long * 0.414,
        u = x + (horizontal ? step : 0),
        v = y + (horizontal ? 0 : step)
      row(pcb, solder, u, v, z, w * (horizontal ? 0.172 : 1), h * (horizontal ? 1 : 0.172), t + 0.012, 'box')
    }
    record(pcb, 'paired-smd', x, y, w, h)
  }
  for (const [x, y, w, h] of waterLayout.lands) {
    row(pcb, bronze, x, y, z, w, h, 0.024, 'box')
    row(pcb, solder, x, y, z + 0.024, w * 0.912, h * 0.912, 0.047, 'box')
    record(pcb, 'land', x, y, w, h)
  }
  settings.memoryGrid = memory.map(({ x, y, name }) => [name, x, y])
  guideCorners(k, memory, 4, 16, { z: z + 1.17 })
  const line = new T.MeshBasicMaterial({
    color: 0x62d9ca,
    transparent: true,
    opacity: 0.91,
    depthWrite: false,
  })
  line.userData.nativePhysical = true
  for (const [i, sites] of inductorSites.entries()) {
    const p = part('inductor-guide-' + i, 0)
    Object.assign(p.userData, { inspectOnly: true, showFor: [32 + i], target: 32 + i })
    for (const { x, y, w, h } of sites)
      for (const dx of [-1, 1])
        for (const dy of [-1, 1]) {
          const u = x + dx * (w * 0.5 + 0.024),
            v = y + dy * (h * 0.5 + 0.024)
          row(p, line, u - dx * 0.55, v, z + 4.627, 1.2, 0.123, 0.034, 'box')
          row(p, line, u, v - dy * 0.55, z + 4.627, 0.123, 1.2, 0.034, 'box')
        }
  }
  return { edge, io, gpu, vrm, power, spare, pwm, ctrl, led, memory, cells, inductorParts }
}
