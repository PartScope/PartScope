import type { FanModel } from './types.ts'
import type { Pair } from '@partscope/fit/types'
import type { BufferGeometry } from 'three'
// UF-RSLIN120-1B in the latched pose. Millimetres from the screw pattern,
// +Z toward the mirror. The keyed edge faces -X and the power shoe fits +X.
// LIAN LI G50.12RSLIN1.01, pp. 1–2 and 2023/06/0001.jpg, 008.jpg.
// The 7.5 mm stroke and six-land pitch are image estimates. The undercuts
// describe a working sliding fit, not a mould drawing or electrical pinout.
import { CylinderGeometry, ExtrudeGeometry, Matrix4, Path, Shape } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js'

export const wiredSlide = (f: FanModel) => f.sku === 'UF-RSLIN120-1B' && f.slideVersion === 2

const stroke = 7.5
const side = new Matrix4().set(0, 0, 1, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1)
const half = 58.5
const high = 10.34
export const slKeys = [
  { id: 'key-top', y: 49.3 },
  { id: 'key-bottom', y: -51.3 },
]

function profile<P extends Path>(path: P, points: Pair[], radius: number) {
  const n = points.length
  points.forEach(([x, y]: [number, number], i) => {
    const edge = ([u, v]: Pair): [number, number] => {
      const t = Math.min(0.47, radius / Math.hypot(u - x, v - y))
      return [x + t * (u - x), y + t * (v - y)]
    }
    path[i ? 'lineTo' : 'moveTo'](...edge(points[(i + n - 1) % n]!))
    path.quadraticCurveTo(x, y, ...edge(points[(i + 1) % n]!))
  })
  path.closePath()
  return path
}

const rect = (lo: number, hi: number, z: number): Pair[] => [
  [lo, -z],
  [hi, -z],
  [hi, z],
  [lo, z],
]

// A wide pocket behind a narrower lip retains the head after the fan has
// moved along +Y. The lower entry opens out of the end, as on p. 2.
function slot(y: number, width: number, head: number, throat: number, cap: boolean): Pair[] {
  const start = y - stroke - width
  const shoulder = y - stroke + width
  const end = y + width
  if (!cap) return rect(start, end, head)
  return [
    [start, -head],
    [shoulder, -head],
    [shoulder, -throat],
    [end, -throat],
    [end, throat],
    [shoulder, throat],
    [shoulder, head],
    [start, head],
  ]
}

function receiver(cap: boolean) {
  const [upper, lower] = slKeys.map(({ y }) => slot(y, 3.56, 7.69, 4.97, cap))
  const shell = profile(
    new Shape(),
    [...rect(-half, half, high), [-half, 7.69], ...lower!.slice(1, -1).reverse(), [-half, -7.69]],
    0.14,
  )
  // The adapter has unlike feet. Their spacing and order are visible in the
  // underside drawing. Only its cable lid turns, never the contact shoe.
  for (const points of [upper!, slot(11.4, 1.82, 3.48, 2.47, cap), slot(-7.7, 1.82, 3.84, 2.82, cap)]) {
    shell.holes.push(profile(new Path(), points, 0.14))
  }
  for (let i = 0; i < 6; i++) {
    shell.holes.push(new Path().absarc(0, (i - 2.5) * 2.54, 0.745, 0, Math.PI * 2, true))
  }
  return shell
}

// toCreasedNormals averages the shallow edge bevel into the large planar
// end faces. Keep the bevel smooth but decouple its normals at the caps.
export function slideCaps(g: BufferGeometry, axis = 2) {
  const p = g.getAttribute('position')
  const n = g.getAttribute('normal')
  for (let i = 0; i < p.count; i += 3) {
    const x = p.getComponent(i, axis)
    if (p.getComponent(i + 1, axis) !== x || p.getComponent(i + 2, axis) !== x) continue
    const normal = Math.sign(n.getComponent(i, axis))
    if (!normal) continue
    for (let j = i; j < i + 3; j++) {
      n.setXYZ(j, 0, 0, 0)
      n.setComponent(j, axis, normal)
    }
  }
  return g
}

function panel(shape: Shape, x0: number, x1: number) {
  const bevel = 0.055
  const blank = new ExtrudeGeometry(shape, {
    depth: x1 - x0 - 2 * bevel,
    curveSegments: 5,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelThickness: bevel,
    bevelSize: bevel,
  })
    .applyMatrix4(side)
    .translate(x0 + bevel, 0, 0)
  const result = toCreasedNormals(blank, 0.9)
  blank.dispose()
  return slideCaps(result, 0)
}

function box(x: number, y: number, z: number, a: number, b: number, c: number, radius: number) {
  return new RoundedBoxGeometry(a, b, c, 2, radius).translate(x, y, z)
}

function post(x0: number, x1: number, y: number, z: number, radius: number) {
  return new CylinderGeometry(radius, radius, x1 - x0, 28)
    .rotateZ(-Math.PI / 2)
    .translate((x0 + x1) / 2, y, z)
}

export function slKeyGeometry(y: number, emit: (name: string, geometry: BufferGeometry) => void) {
  // Stud, narrowed neck and transverse locking head. Keep both keys
  // separately removable without moving the frame or its screw datum.
  emit('stud', post(-60.04, -57.79, y, 0, 2.37))
  emit('neck', box(-60.81, y, 0, 1.54, 5.86, 9.34, 0.17))
  emit('key', box(-62.19, y, 0, 1.22, 6.52, 14.8, 0.22))
}

export function slSlideGeometry(emit: (name: string, geometry: BufferGeometry) => void) {
  // Female rail, spring tips shown compressed against the mating pads.
  emit('rail', panel(receiver(false), 56.9, 58.65))
  emit('rim', panel(receiver(true), 58.65, 59.96))
  for (let i = 0; i < 6; i++) {
    const z = (i - 2.5) * 2.54
    emit('ferrule', post(56.9, 59.86, 0, z, 0.61))
    emit('pin', post(59.86, 60.08, 0, z, 0.43))
  }
  // On the opposite side the long gold lands allow the same spring to
  // travel from y = 7.5 to y = 0 without a second row of contacts.
  const body = profile(new Shape(), rect(-half, half, high), 0.32)
  for (const { y } of slKeys) body.holes.push(new Path().absarc(y, 0, 2.64, 0, Math.PI * 2, true))
  body.holes.push(profile(new Path(), rect(-3.35, 11.45, 9.47), 0.76))
  emit('rail', panel(body, -60, -56.9))
  for (const { y } of slKeys) emit('seat', post(-57.79, -56.9, y, 0, 2.48))
  emit('seat', box(-58.35075, 4.05, 0, 2.9015, 14.48, 18.62, 0.25))
  // The corner cheeks stop either side of the open lower entry.
  for (const sign of [-1, 1]) {
    emit('rim', box(-58.24, sign * 59.75, 0, 2.7, 2.5, 20.68, 0.6))
    if (sign > 0) emit('rim', box(58.24, 59.75, 0, 2.7, 2.5, 20.68, 0.6))
    else
      for (const z of [-9.11, 9.11]) {
        emit('rim', box(58.24, -59.75, z, 2.7, 2.5, 2.46, 0.54))
      }
  }
  for (let i = 0; i < 6; i++) {
    emit('land', box(-59.86, 4.05, (i - 2.5) * 2.54, 0.117, 10.46, 1.466, 0.054))
  }
}
