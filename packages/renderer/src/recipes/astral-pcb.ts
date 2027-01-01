import type { HardwareProduct, Pair } from '@partscope/fit/types'
import type { RecipeKit } from './types.ts'
import type { Group } from 'three'
import { drawings } from '@partscope/fit/pcie'
import * as T from 'three'
import { layout } from './astral-metric.ts'
import { boardStack, cardShoulders, installCardEdge } from './stock-part.ts'
import { astralBracket, powerSocket, headerCut, connectorDrills } from './gpu-ports.ts'
import { logicPackage, gddr7, smdBank, supplyKit } from './gpu-silicon.ts'

const drawing = drawings.gpu
export const surface = drawing.surface,
  pcbDepth = boardStack,
  plateZ = surface - pcbDepth
export const socketCenter: [number, number] = [120.38, 69.95],
  asic = [...socketCenter, surface + 2.04]
export const fanXs: [number, number, number] = [68.3, 182.6, 296.9],
  fanY = 67.21
export const motorAt: [number, number] = [296.9, 66.62]
export const anchors = layout.bores.filter((q) => q[3].startsWith('HG'))

// Local Z of the cooler's median plane. In both side views of CG14745BS
// the PCB centre is 4.8 mm from the rear skin, with about 0.25 mm left
// for the rim. Keep the installed x16, bracket and socket in board space.
export const coolerZ = (surface + plateZ) / 2 + 38 - 5.08
const logo: [number, number, number, number] = [151.31, 139.74, 11.62, 2.44]
export function astralInk(book: HardwareProduct['inkBook']) {
  // Legacy 1.0.1 artwork is the same glyph. Its transfer box extended past
  // the lower-right chamfer. Only register that known site on older inputs.
  if (!book || book.product !== 'gpu') return book
  const placements = book.placements.map((site): typeof site => {
    if (site[0] === 'asus' && site[1] === 151.35 && site[2] === 140.13)
      return [site[0], ...logo, site[5], site[6], site[7], site[8]]
    return site
  })
  return { ...book, placements }
}

// Distances from the key and the toe. The two iXBT 5080 OC PCB scans
// show a single routed semicircle (measured R2.42/2.44), not a squared
// pocket. Both 8.25 mm lugs end 4.75 mm above the toe on this board.
// Use CEM fig. 61F/64B for widths, nose chamfers and minimum key relief.
function lowerEdge(X: number, W: number, bevel: number): Pair[] {
  const arc = (x: number, h: number, r: number, a: number, b: number, n: number) =>
    Array.from({ length: n + 1 }, (_, i): [number, number] => {
      const t = ((a + ((b - a) * i) / n) * Math.PI) / 180
      return [x + r * Math.cos(t), h + r * Math.sin(t)]
    })
  // ExtrudeGeometry grows each side by bevel. Intersect adjacent inset
  // lines so the widest section, where a lock or socket bears, is nominal.
  function side(a: Pair, b: Pair): [number, number] {
    const x = b[0] - a[0],
      y = b[1] - a[1],
      length = Math.hypot(x, y)
    return [y / length, -x / length]
  }
  function inset(points: Pair[]) {
    return points.slice(1, -1).map(([x, h]: [number, number], i): [number, number] => {
      const a = side(points[i]!, points[i + 1]!),
        b = side(points[i + 1]!, points[i + 2]!)
      const r = bevel / (1 + a[0] * b[0] + a[1] * b[1])
      return [X + x + r * (a[0] + b[0]), W - h - r * (a[1] + b[1])]
    })
  }
  const latch = inset([
    [202.46, 15.7],
    [199.65, 13],
    ...arc(83.675, 10.575, 2.425, 90, 270, 32),
    [87.6, 8.15],
    [87.6, 3.2 + 1.4 * Math.sqrt(3)],
    [86.2, 3.2],
    [75.4, 3.2],
    [74.9, 3.7],
    ...arc(73.525, 7.775, 1.375, 0, 180, 24),
    [72.15, 7],
  ])
  const front = inset([
    [-12.15, 7],
    ...arc(-13.975, 11.175, 1.825, 0, 180, 24),
    [-15.8, 4.75],
    [-23.8, 4.75],
    ...arc(-24.3, 12.5, 0.5, 0, 90, 8),
    ...arc(-41.6, 12.5, 0.5, 90, 180, 8),
    [-42.1, 4.75],
    ...arc(-52.9, 9, 4.25, -90, -180, 28),
    [-57.15, 20],
  ])
  return [...latch, ...cardShoulders(X, W, bevel), ...front]
}

export function astralBoard(k: RecipeKit) {
  const {
    pcb,
    part,
    slab,
    bore,
    box,
    rect,
    slot,
    mark,
    mat,
    row,
    tube,
    ring,
    settings,
    black,
    rubber,
    tin,
    steel,
  } = k
  const z = surface,
    Z = plateZ,
    depth = pcbDepth
  const group = (name: string, index: number, lift = 0, x = 0, y = 0) => {
    const p = part(name, lift, x, y)
    p.userData.target = index
    return p
  }
  const io = group('ports', 6, -4, -24),
    edge = group('x16', 2),
    core = group('processor', 3, 9)
  const power = group('12v', 5),
    vrm = group('vrm', 9),
    controller = group('mp29816', 10)
  const fb = group('up9529', 11),
    bios = group('vbios', 12),
    ext = group('fanconnect', 13),
    ec = group('it8915', 14)
  const aura = group('aura', 15),
    sense = group('telemetry', 16),
    rear = group('decoupling', 17)
  const parts = {
    io,
    edge,
    core,
    power,
    vrm,
    controller,
    fb,
    bios,
    ext,
    ec,
    aura,
    sense,
    rear,
    dram: new Array<{ p: Group; x: number; y: number; w: number; h: number; name: string }>(),
    contacts: [],
    pads: new Array<Pair>(),
  }
  const record = (
    p: Group,
    kind: string,
    x: number,
    y: number,
    w: number,
    h: number,
    back: boolean,
    name = '',
  ) => (settings.placements ??= []).push({ part: p.name, kind, x, y, w, h, back, name })
  const alpha = k.surface('copperRing'),
    white = mat('#bdb9ac', 0.24, 0.54)
  const paint = k.mask
  // Tail trace follows the relieved edge in the two scans, never a rectangle
  // extending under the fourth rotor. Bottom profile includes the retention
  // tabs on both sides of CN1 and the keyed contact break.
  const outline = new T.Shape()
  outline.moveTo(12.81, -5.95)
  for (const [x, y] of [
    [17.58, 1.17],
    [229.71, 1.17],
    [229.71, 5.7],
    [230.38, 6.12],
    ...headerCut(k, 0.049),
    [270.9, 6.12],
    [272.42, 7.41],
    [272.42, 16.23],
  ] as const)
    outline.lineTo(x, -y)
  outline.bezierCurveTo(254.05, -26.1, 242.86, -44.93, 242.86, -65.31)
  outline.bezierCurveTo(242.86, -85.35, 252.1, -104.28, 272.42, -115.07)
  for (const [u, v] of [[272.42, 130.17], ...lowerEdge(drawing.key, drawing.south, 0.049)] as const)
    outline.lineTo(u, -v)
  outline.closePath()
  settings.bores = []
  for (const [x, y, r, name] of layout.bores) {
    const hole = name.startsWith('HG') ? 1.81 : name.startsWith('BKT') ? 1.647 : 1.478
    bore(outline, x, y, hole)
    ring(pcb, alpha, x, y, Z - 0.062, hole + 0.04, r, depth + 0.117, 0.033)
    ring(pcb, k.edge, x, y, Z + 0.058, hole - 0.042, hole + 0.024, depth - 0.125, 0.012)
    settings.bores.push({
      x,
      y,
      r,
      hole,
      name,
      lo: Z,
      hi: z,
      mate: name.startsWith('HG') ? ['vapor', 'anchor-sleeve'] : null,
    })
  }
  connectorDrills(k, outline, layout.components, Z, z)
  slab(pcb, [paint, k.edge], outline, Z, depth, 0.049)
  installCardEdge(k, edge, drawing.key, drawing.south, Z, z)
  k.imprint?.(edge, 'asus', logo[0], logo[1], z + 0.03, logo[2], logo[3])
  // Rectified frame [661,953]–[949,982]. Only the model string and
  // visible bars were resolved. Leave the lot number blank.
  box(edge, k.surface('foil', '#2f3032'), 106.21, 134.98, z + 0.002, 40.2, 4, 0.063, 0.027)
  k.imprint?.(edge, 'board-id', 106.21, 134.98, z + 0.07, 40.2, 4)
  // Any supported trace relief is sampled by the solder-mask shader.
  for (const [x, y, vertical, B] of layout.pads) {
    const d = B ? Z - 0.07 : z + 0.013
    for (const sign of [-1, 1]) {
      row(
        pcb,
        tin,
        x + (vertical ? 0 : 3.1) * sign,
        y + (vertical ? 3.1 : 0) * sign,
        d,
        vertical ? 3.85 : 1.68,
        vertical ? 1.68 : 3.85,
        0.061,
        'box',
      )
    }
    row(pcb, white, x, y - 2.44, d, 8.47, 0.085, 0.071, 'box')
    row(pcb, white, x, y + 2.44, d, 8.47, 0.085, 0.071, 'box')
  }
  astralBracket(k, io, z)
  const supply = supplyKit(k)
  function wafer(p: Group, x: number, y: number, n: number, ivory: boolean) {
    const w = 2 * (n - 1) + 5.83
    const m = ivory ? white : black
    const sh = rect(x, y, w, 5.86, 0.39)
    slot(sh, x, y, w - 1.66, 4.41, 0.36)
    for (const s of [-1, 1]) box(p, tin, x + s * (w / 2 - 0.52), y, z, 0.93, 4.45, 1.12, 0.055)
    slab(p, m, sh, z + 0.66, 4.47, 0.094)
    box(p, m, x, y, z, w - 1.44, 5.41, 0.93, 0.215)
    box(p, m, x, y + 2.43, z + 2.17, w * 0.48, 1.41, 1.25, 0.155)
    for (let j = 0; j < n; j++) {
      const u = x + 2 * (j - (n - 1) * 0.5)
      box(p, steel, u, y, z + 0.69, 0.51, 0.51, 3.55, 0.062)
      box(p, steel, u, y + 2.36, z, 0.7, 2.51, 0.37, 0.05)
    }
  }
  function pwm(x: number, y: number) {
    const sh = rect(0, 0, 10.41, 5.93, 0.267)
    slot(sh, 0, 0.12, 9.62, 4.72, 0.183)
    const a = slab(ext, black, sh, 0, 7.97, 0.08, x, y - 0.11)
    a.position.z = z + 3.25
    a.rotation.x = -Math.PI / 2
    box(ext, rubber, x, y + 0.014, z + 0.38, 10.27, 1.37, 5.69, 0.267)
    box(ext, black, x - 1.28, y - 2.22, z + 5.93, 7.46, 2.14, 0.951, 0.108)
    for (let i = 0; i < 4; i++) {
      const u = x + (i - 1.5) * 2.54
      tube(
        ext,
        steel,
        [
          [u, y - 6.93, z + 3.18],
          [u, y - 0.71, z + 3.18],
          [u, y, z + 2.67],
          [u, y, z + 0.591],
          [u, y, Z - 0.25],
          [u, y, Z - 0.96],
        ],
        0.344,
        14,
      )
      row(ext, tin, u, y, Z - 0.684, 1.178, 1.178, 0.625, 'ball')
    }
  }
  for (const [index, [type, x, y, w, h, B, code, name]] of layout.components.entries()) {
    const b = !!B,
      base = b ? Z : z
    let g = pcb
    switch (type) {
      case 'socket':
        g = power
        powerSocket(k, g, x, z)
        break
      case 'fanheader':
        g = ext
        pwm(x, y)
        break
      case 'video':
        g = io
        break
      case 'switch':
        g = bios
        box(g, black, x, y, z, 7.37, 3.18, 1.47, 0.165)
        box(g, steel, x, y, z + 1.23, 7.31, 3.15, 0.29, 0.054)
        box(g, rubber, x - 0.72, y - 1.94, z + 0.33, 2.47, 3.13, 0.79, 0.079)
        for (let i = -1; i <= 1; i++) row(g, tin, x + i * 2, y + 1.65, z, 0.72, 1.26, 0.21)
        break
      case 'wafer':
        g = ec
        wafer(g, x, y, name === 'J8' ? 7 : 4, name === 'SCON1')
        mark(g, x - w / 2 + 1.54, y - 3.57, z + 0.047, 3.855, 0.82, name, 0.748, '#c4c3b8')
        break
      case 'gpu':
        g = core
        logicPackage(k, g, { index, x, y, z, w, h, dw: 16.16, dh: 25.42, cornerX: 15.67, cornerY: 20.54 })
        break
      case 'ddr': {
        const n = +name.slice(1)
        g = group('gddr7-' + name, 17 + n, 4.67)
        gddr7(k, g, { index, x, y, z, rotate: n < 3 ? -1 : n > 6 ? 1 : 0, position: name })
        parts.dram[n - 1] = { p: g, x, y, w, h, name }
        break
      }
      case 'can':
        g = vrm
        supply.can(g, x, y, z, code, 6.3, index)
        for (const a of [-1, 1])
          row(g, white, x + (x > 120 ? -3.15 : 3.15), y + a * 0.391, z + 0.013, 0.163, 0.82, 0.038, 'box')
        row(g, white, x + (x > 120 ? -3.15 : 3.15), y, z + 0.013, 1.52, 0.146, 0.038, 'box')
        break
      case 'poly':
        g = rear
        supply.polymer(g, x, y, Z, w, h, true, index)
        break
      case 'choke':
        g = vrm
        supply.inductor(g, x, y, z, w, h, index)
        mark(g, x, y + 3.966, z + 0.075, 5.51, 0.86, name, 0.75, '#c7c4b2')
        break
      case 'aux':
        g = vrm
        supply.inductor(g, x, y, z, w, h, index)
        break
      case 'clock':
        g = core
        box(g, steel, x, y, z, w, h, 1.06, 0.234)
        k.imprint?.(g, index, x, y, z + 1.066, w, h)
        break
      default: {
        g =
          {
            drmos: vrm,
            pwm: code === 'MP29816' ? controller : fb,
            flash: bios,
            aura,
            ec,
            volt: sense,
            temp: sense,
            monitor: rear,
            imu: sense,
            fanctl: ext,
            auxic: vrm,
          }[type] || pcb
        const n = {
          drmos: 28,
          pwm: code === 'MP29816' ? 56 : 20,
          ec: 48,
          volt: 16,
          monitor: 32,
          temp: 8,
          aura: 32,
        }[type]
        supply.qfn(g, x, y, base, w, h, code, b, /flash|fanctl/.test(type) ? 1.46 : 1.02, n, index)
        if (type === 'drmos') parts.pads.push([x, y])
        if (w > 3.4)
          mark(
            g,
            x,
            y + h / 2 + 0.474,
            b ? Z - 0.034 : z + 0.034,
            Math.min(6, w),
            0.774,
            name,
            0.617,
            '#bcbdb0',
            b,
          )
      }
    }
    record(g, type, x, y, w, h, b, name)
  }
  smdBank(k, pcb, layout.passives, z, Z, record)
  // Cluster of BGA decouplers visible through the spring plate.
  k.imprint?.(rear, 'asus-reg', 160.07, 23.39, Z - 0.052, 27.46, 5.92)
  mark(rear, 141.3, 123.77, Z - 0.06, 28.22, 3.34, 'CG14745BS', 2.48, '#b9b8a8', true)
  settings.rails = [16, 4, 3]
  settings.memoryGrid = parts.dram.map(({ x, y, name }): [string, number, number] => [name, x, y])
  return parts
}
