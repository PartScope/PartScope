import type { Pair } from '@partscope/fit/types'
import type { RecipeKit } from './types.ts'
import type { Shape, Group, Material } from 'three'
import { twoSlotBracket } from './pcie-bracket.ts'
import * as T from 'three'
import { mountStock } from './stock-part.ts'

// Port profiles are drawn in Z/Y as seen from the display-cable end.
// x denotes the outer face and the material extends into the card.
export function yz(k: RecipeKit, g: Group, m: Material, s: T.Shape, x: number, depth: number, r = 0.065) {
  const o = k.slab(g, m, s, 0, depth, r, x + depth - Math.min(depth * 0.43, r), 0)
  o.rotation.y = -Math.PI / 2
  o.position.z = 0
  return o
}
export function displayPlug(
  k: RecipeKit,
  p: Group,
  x: number,
  y: number,
  z: number,
  hdmi = false,
  length = 18.14,
  boardZ: number,
) {
  const { path, box, rect, row, chrome, tin, black, rubber, gold } = k
  const a = hdmi ? 7.63 : 8.41,
    b = hdmi ? 3.11 : 3.54
  const socket = rect(z, y, b * 2 + 0.78, a * 2 + 0.74, 0.54)
  const aperture: Pair[] = hdmi
    ? [
        [-b, -a + 1.53],
        [-b, a - 1.53],
        [-b + 1.46, a],
        [b, a],
        [b, -a],
        [-b + 1.46, -a],
      ]
    : [
        [-b, -a],
        [-b, a],
        [b - 2.33, a],
        [b, a - 2.33],
        [b, -a],
      ]
  socket.holes.push(
    path(
      aperture.map(([u, v]: [number, number]): [number, number] => [u + z, v + y]),
      new T.Path(),
    ),
  )
  yz(k, p, chrome, socket, x, length, 0.064)
  box(p, rubber, x + length - 0.27, y, z - b - 0.18, 0.98, a * 2 + 0.3, b * 2 + 0.36, 0.33)
  // The insulating tongue and both rows of staggered, inset contacts are
  // separate objects. A HDMI receptacle has 19 and a DP connector has 20.
  const tongue = hdmi ? 11.05 : 12.05,
    stop = hdmi ? 2.4 : 1.15
  box(p, black, x + (length + stop) / 2, y, z - 0.72, length - stop, tongue, 1.44, 0.17)
  for (const side of [-1, 1]) {
    const count = hdmi && side < 0 ? 9 : 10,
      step = hdmi ? 1 : 1.06
    for (let i = 0; i < count; i++) {
      const Y = y + (i - (count - 1) / 2) * step + (hdmi ? 0 : side * step * 0.25)
      row(p, gold, x + stop + 4.4, Y, z + side * 0.729 - 0.077, 8.14, 0.31, 0.154, 'bevel')
      if (boardZ === undefined) {
        row(p, tin, x + length + 0.47, Y, z + side * 0.83 - 0.16, 1.21, 0.35, 0.32)
      } else {
        // Fold each contact down to a separate solder land. The upper
        // HDMI exits behind the lower connector, keeping the two arrays
        // clear of each other. Heel shape under the covers is inferred.
        const reach = side > 0 ? 1.12 : 0.56
        const bend = x + length + reach,
          level = z + side * 0.83
        row(p, tin, x + length + (reach - 0.12) / 2, Y, level - 0.11, reach + 0.12, 0.3, 0.22)
        row(p, tin, bend, Y, boardZ + 0.08, 0.22, 0.3, level - boardZ + 0.03)
        row(p, tin, bend + 0.17, Y, boardZ, 0.56, 0.34, 0.17)
      }
    }
    for (const s of [-1, 1])
      box(p, tin, x + 3.64, y + a * 0.56 * s, z + side * (b - 0.17) - 0.16, 4.64, 1.94, 0.32, 0.08)
  }
  const clamp = hdmi ? 0.95 : 1.14
  const base = z - b - 0.93,
    foot = boardZ !== undefined && base - boardZ < 1 ? boardZ : base
  for (const d of [-1, 1])
    box(p, tin, x + length - 2.11, y + d * (a + 0.22), foot, 4.93, 0.41, clamp + base - foot, 0.08)
}
export function astralBracket(k: RecipeKit, p: Group, zBase: number) {
  const { rect, slot, bore, box, steel, black, tin, rubber, row, mat, mark, slab } = k
  const matte = mat('#8b8f94', 0.86, 0.39)
  const { x, plate, thickness: l } = twoSlotBracket(k, p, matte)
  const ports: [number, number, number?][] = [
    [-22.39, 57.87],
    [-22.39, 79.07],
    [-22.39, 100.28],
    [-22.68, 121.98, 1],
    [-2.53, 121.98, 1],
  ]
  for (const [z, y, h] of ports) slot(plate, z, y, h ? 7.64 : 8.48, h ? 16.78 : 18.2, 0.94)
  for (let j = 0; j < 8; j++) slot(plate, -1.83, 53.95 + j * 7.19, 17.58, 4.98, 0.81)
  slot(plate, -1.74, 135.38, 16.51, 5.22, 0.86)
  const screws: [number, number][] = [
    [-25.08, 44.94],
    [-14.81, 46.3],
    [0.49, 46.3],
    [-14.62, 57.87],
    [-14.62, 79.07],
    [-14.62, 100.28],
    [-14.62, 121.98],
    [-5.2, 110.98],
    [3.87, 121.98],
  ]
  for (const [z, y] of screws) bore(plate, z, y, 1.34)
  yz(k, p, matte, plate, x, l, 0.045).name = 'pcie-io-shield'
  for (const [z, y] of screws) {
    const s = new T.Shape()
    s.absarc(z, -y, 2.21, 0, 2 * Math.PI, false)
    slot(s, z, y, 0.69, 2.1, 0.1)
    yz(k, p, tin, s, x - 0.56, 0.57, 0.058)
    box(p, rubber, x - 0.01, y, z - 0.4, 0.075, 2.41, 0.8, 0.024)
  }
  ports.forEach(([z, y, h]) => {
    // CG14745BS front scan. Measured back folds end around X25 for the
    // DP stack, X26–29 for HDMI. Keep the mouths, tongue stops and gold
    // contacts in place. The nearest passives start at X26.56 / 30.33.
    const length = h ? (z < -5 ? 15.64 : 17.57) : 14.35
    displayPlug(k, p, x - 0.23, y, z, !!h, length, zBase)
    const top = z + (h ? 3.43 : 3.88)
    if (z < -5) box(p, black, 18.64, y, zBase, 12.84, h ? 18.01 : 16.4, z - (h ? 3.45 : 3.9) - zBase, 0.07)
    const label = mark(p, x - 0.02, y + (h ? 9.31 : 9.65), z, 5.61, 1.16, h ? 'HDMI' : 'DP', 1.12, '#464746')
    label.rotation.y = -Math.PI / 2
    if (!h)
      for (const dy of [-1, 1]) {
        row(p, steel, 20.44, y + dy * 5.93, top, 8.82, 1.33, 0.23)
        row(p, black, 20.66, y + dy * 5.93, top + 0.235, 2.54, 0.68, 0.025, 'box')
      }
  })
  const webStart = x + l,
    webEnd = 28.35
  for (const s of [-1, 1])
    box(p, tin, (webStart + webEnd) / 2, 121.98 + 8.09 * s, -19.15, webEnd - webStart, 0.71, 13.29, 0.16)
  const emblem = mark(p, x - 0.02, 142.35, -13.92, 20.2, 2.35, 'Stainless Steel 304', 1.86, '#4b4e51')
  emblem.rotation.y = -Math.PI / 2
  for (const y of [43.65, 137.05]) {
    const lug = rect((x + l + 22.565) / 2, y, 22.565 - x - l, 5.65, 0.77)
    bore(lug, 20, y, 1.57)
    // The two mounting ears meet the rear web below the PCB.
    slab(p, tin, lug, zBase - 3.02, 1.4, 0.095)
    k.screw(p, 20, y, zBase + 0.061, 2.05, false, steel)
    k.ring(p, steel, 20, y, zBase - 3.63, 0.99, 2.49, 0.65)
  }
}

function header(k: RecipeKit) {
  const id = k.id === 'waterforce' ? 'power-12v2x6-open' : 'power-12v2x6-covered'
  const socket = k.standard[id]
  if (!socket?.fit || socket.fit.id !== id || socket.proof?.pins !== 16 || socket.proof.pitch !== 3)
    throw Error('未核实 12V-2×6 孔表')
  return { ...socket, fit: socket.fit }
}
// Route the U shaped latch window into the outline, compensating for the
// actual outward extrusion bevel. The two internal corners are router radii.
export function headerCut(k: RecipeKit, b: number): Pair[] {
  const { left, right, top, bottom, fillet: r } = header(k).fit.cut
  const arc = (x: number, start: number) =>
    Array.from({ length: 9 }, (_, i): [number, number] => {
      const a = start - (i * Math.PI) / 16
      return [x + (r + b) * Math.cos(a), bottom - r + (r + b) * Math.sin(a)]
    })
  return [[left - b, top], ...arc(left + r, Math.PI), ...arc(right - r, Math.PI / 2), [right + b, top]]
}
export function powerSocket(k: RecipeKit, p: Group, x: number, base: number) {
  const socket = header(k),
    fit = socket.fit,
    [u, v, z] = fit.center
  if (Math.abs(x - u) > 0.25) throw Error('电源插座与照片定位不匹配')
  mountStock(k, p, socket, fit.id, u, v, base + z)
  // Small solder meniscus at the exit of each plated hole. The barrel
  // belongs to the board, the formed tail to the detachable header.
  const back = base - (k.settings.supplyStack || 1.536)
  for (const { x, y, bore, land } of [...fit.power, ...fit.signals]) {
    const d = bore * 0.5
    const profile: [number, number][] = [
      [d * 0.55, 0],
      [d * 0.73, 0.035],
      [d * 0.81, 0.14],
      [d * 0.965, 0.233],
      [land * 0.43, 0.334],
      [land * 0.45, 0.36],
      [d * 0.55, 0.36],
      [d * 0.55, 0],
    ]
    const g = new T.LatheGeometry(
      profile.map(([r, h]: [number, number]) => new T.Vector2(r, h)),
      24,
    ).rotateX(Math.PI / 2)
    k.add(p, g, k.tin, x, y, back - 0.389)
  }
}
// Plate the drill, not the entire copper land. A through pin passes through
// FR-4 in the assembled state; top and bottom pads sit on the outer faces.
export function viaSleeve(
  k: RecipeKit,
  pcb: Group,
  s: Shape,
  x: number,
  y: number,
  back: number,
  top: number,
  drill: number,
  outer: number,
  metal: Material,
  tag = '',
) {
  k.bore(s, x, y, drill + 0.102)
  const h = top - back
  k.ring(pcb, metal, x, y, back - 0.006, drill + 0.004, drill + 0.047, h + 0.012, 0.006)
  for (const z of [back - 0.036, top + 0.002]) k.ring(pcb, metal, x, y, z, drill + 0.003, outer, 0.034, 0.008)
  if (tag) (k.settings.pinBores ??= []).push({ x, y, drill, tag })
}
export function connectorDrills(
  k: RecipeKit,
  outline: T.Shape,
  rows: [string, number, number, ...(string | number)[]][],
  back: number,
  top: number,
) {
  const { fit } = header(k)
  k.settings.supply = fit
  k.settings.supplyStack = top - back
  for (const [kind, x, y] of rows)
    if (kind === 'fanheader')
      for (let i = 0; i < 4; i++)
        viaSleeve(k, k.pcb, outline, x + (i - 1.5) * 2.54, y, back, top, 0.421, 0.728, k.tin, kind)
  for (const { x, y, bore, land } of [...fit.power, ...fit.signals])
    viaSleeve(k, k.pcb, outline, x, y, back, top, bore / 2, land / 2, k.tin, 'socket')
  for (const {
    x,
    y,
    bore: [w, h],
    land: [W, H],
  } of fit.tabs) {
    k.slot(outline, x, y, w + 0.16, h + 0.16, w / 2 + 0.08)
    const plate = (a: number, b: number, z: number, d: number, m: Material) => {
      const g = k.rect(x, y, a, b, a / 2)
      k.slot(g, x, y, w + 0.01, h + 0.01, w / 2)
      k.slab(k.pcb, m, g, z, d, 0.005)
    }
    plate(w + 0.088, h + 0.088, back, top - back, k.copper)
    for (const z of [back - 0.035, top]) plate(W, H, z, 0.035, k.tin)
  }
}
