import type { LoomTrack } from './types.ts'
import type { Elbow, Junction, RouteReport, Plug } from '@partscope/fit/types'
// Insulated conductors share one solved centreline and one indexed geometry.
// The sockets describe mechanical cavities only. No electrical pin map can
// be inferred from this view; modular cables are specific to each PSU.
import type { MeshStandardMaterial, Material } from 'three'
import {
  Vector3,
  Vector2,
  Quaternion,
  BufferGeometry,
  BufferAttribute,
  LatheGeometry,
  Group,
  CatmullRomCurve3,
  TubeGeometry,
  Mesh,
  Matrix4,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gpuPlugPins, gpuPlugSize } from '@partscope/fit/pcie'

import { elbowOutlet, fitting, gpuShell, grid, localBasis } from '@partscope/fit/conductors'
export { conductorPaths } from '@partscope/fit/conductors'

type AddSolid = (w: number, h: number, d: number, x: number, y: number, z: number, radius?: number) => void
type AddBlock = (
  w: number,
  h: number,
  start: number,
  end: number,
  x?: number,
  y?: number,
  radius?: number,
) => void
type Cavities = readonly (readonly [number, number])[]
const vec = (a: number[]) => new Vector3(...a)
const twoPi = Math.PI * 2

// Front-facing rings share vertices along the tube. The two ends terminate
// inside the connector wells. One draw call per cable, independent of count.
export function loomMesh(tracks: LoomTrack[], sides = 10) {
  if (!tracks.length) throw new Error('A loom needs at least one conductor')
  const rows = tracks[0]!.points.length
  const vertices = rows * sides * tracks.length
  const pos = new Float32Array(vertices * 3),
    norm = new Float32Array(vertices * 3)
  const ix = new (vertices > 65535 ? Uint32Array : Uint16Array)((rows - 1) * sides * tracks.length * 6)
  const q = new Quaternion(),
    z = new Vector3(),
    x = new Vector3(),
    y = new Vector3(),
    radial = new Vector3()
  const circle = Array.from({ length: sides }, (_, i): [number, number] => [
    Math.cos((i * twoPi) / sides),
    Math.sin((i * twoPi) / sides),
  ])
  let vertex = 0,
    face = 0
  for (const { points, radius } of tracks) {
    const last = new Vector3()
    for (let k = 0; k < rows; k++) {
      // Preserve the tangent through tightly spaced bend and tie samples.
      // A chord spanning both sides biases the normal toward the longer segment.
      if (!k || k === rows - 1) {
        z.subVectors(points[Math.min(k + 1, rows - 1)]!, points[Math.max(0, k - 1)]!).normalize()
      } else {
        const before = points[k - 1]!,
          point = points[k]!,
          after = points[k + 1]!
        const a = point.distanceTo(before),
          b = point.distanceTo(after)
        z.subVectors(point, before)
          .multiplyScalar(b / Math.max(a, 1e-9))
          .addScaledVector(radial.subVectors(after, point), a / Math.max(b, 1e-9))
          .normalize()
      }
      if (!k)
        x.set(Math.abs(z.x) > 0.8 ? 0 : 1, Math.abs(z.x) > 0.8 ? 1 : 0, 0)
          .cross(z)
          .normalize()
      else x.applyQuaternion(q.setFromUnitVectors(last, z))
      y.crossVectors(z, x).normalize()
      last.copy(z)
      for (let i = 0; i < sides; i++) {
        const [c, s] = circle[i]!
        radial.copy(x).multiplyScalar(c).addScaledVector(y, s)
        radial.toArray(norm, 3 * vertex)
        radial
          .multiplyScalar(radius)
          .add(points[k]!)
          .toArray(pos, 3 * vertex)
        if (k) {
          const b = vertex + (i + 1 === sides ? 1 - sides : 1),
            a = vertex - sides
          ix[face++] = a
          ix[face++] = b - sides
          ix[face++] = vertex
          ix[face++] = b - sides
          ix[face++] = b
          ix[face++] = vertex
        }
        vertex++
      }
    }
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new BufferAttribute(pos, 3))
  geometry.setAttribute('normal', new BufferAttribute(norm, 3))
  geometry.setIndex(new BufferAttribute(ix, 1))
  geometry.userData.cores = tracks.length
  return geometry
}

// Raised ferrules at the rear plane. Each lip surrounds its wire. The
// annular section is shared in the same draw call as the rest of the shell.
const lipHeight = 0.43
function ferrule(parts: BufferGeometry[], x: number, y: number, z: number, r: number, wall = 0.19) {
  const h = lipHeight
  const bevel = Math.min(1, wall / 0.19)
  const profile = [
    [r, 0],
    [r + wall, 0],
    [r + wall, h - 0.065],
    [r + wall - 0.055 * bevel, h],
    [r + 0.035 * bevel, h],
    [r, h - 0.055],
    [r, 0],
  ].map((q) => new Vector2(...q))
  const ring = new LatheGeometry(profile, 14).rotateX(Math.PI / 2).translate(x, y, z)
  parts.push(ring.toNonIndexed())
  ring.dispose()
}
function gpuHousing(add: AddSolid, parts: BufferGeometry[], d: number) {
  const [width, height] = gpuPlugSize
  const body = 18.85,
    clip = 3.85
  // The 6+6 body and the narrower sense ridge have different shoulders.
  // Local +Y always points to the release tab.
  const z = gpuShell(d),
    scale = z / 8.9
  const block = (w: number, h: number, t: number, x: number, y: number, s: number, r: number) =>
    add(w, h, t * scale, x, y, s * scale, r)
  block(body - 0.16, 6.64, 1.05, 0, 0, 0.525, 0.15)
  block(body, 6.85, 7.42, 0, 0, 4.39, 0.21)
  block(9.36, 1.91, 8.02, 0, -4.045, 4.05, 0.14)
  block(10.07, 1.83, 0.98, 0, -4.085, 8.41, 0.135)
  block(width, 7.55, 1.05, 0, 0, 8.375, 0.14)
  // Release lever and its two supports. Keep the unseen tongue inside
  // the socket out of this external visual, so the face stays at z=0.
  const top = height - 5
  for (const sign of [-1, 1]) {
    block(0.71, 1.65, 2.48, sign * 1.44, 4.09, 3.52, 0.11)
    block(0.85, 0.92, 4.52, sign * 1.43, top - 1.68, 2.49, 0.13)
  }
  block(clip, 1.2, 4.24, 0, top - 0.94, 6.32, 0.21)
  for (let i = 0; i < 4; i++) block(clip - 0.37, 0.43, 0.35, 0, top - 0.215, 5.08 + i * 0.84, 0.095)
  for (const [x, y] of gpuPlugPins) ferrule(parts, x, y, z - 0.03, y < -3 ? 0.58 : 1)
}
function modularBoot(add: AddSolid, cavities: Cavities, pitch: number, d: number, w: number, h: number) {
  // Moulded ribs show the full 2x4 housing at the PSU. The opaque
  // transition covers every exit; no cable-to-terminal map is assumed.
  add(w - 0.6, h - 0.96, d * 0.33, 0, -0.1, d * 0.165, 0.29)
  add(w, h - 0.68, d * 0.29, 0, -0.22, d * 0.45, 0.32)
  const cell = pitch - 0.31
  for (const [x, y] of cavities) add(cell, cell, 0.17 * d, x, y, d * 0.645, 0.22)
  add(w - 0.24, h - 0.49, 0.103 * d, 0, 0, d * 0.758, 0.3)
  add(Math.min(w - 0.67, 9.54), Math.min(h - 0.38, 5.46), 0.22 * d, 0, 0, d * 0.9, 0.4)
  for (let i = 0; i < 2; i++) add(8.82, 5.58, 0.51, 0, 0, d * (0.918 + 0.058 * i), 0.16)
  const clip = Math.min(w * 0.36, 5.6)
  add(clip - 0.92, 1.04, 2.52, 0, h / 2 - 0.49, d * 0.38, 0.13)
  add(clip, 1.16, d * 0.56, 0, h / 2 + 0.11, d * 0.36, 0.235)
  add(clip - 0.46, 0.77, 2.28, 0, h / 2 + 0.72, d * 0.595, 0.21)
  for (let i = 0; i < 3; i++) add(clip - 0.38, 0.32, 0.36, 0, h / 2 + 1.13, d * 0.595 + (i - 1) * 0.72, 0.07)
}

function elbowHousing(
  add: AddSolid,
  parts: BufferGeometry[],
  p: Plug,
  outlet: NonNullable<ReturnType<typeof elbowOutlet>>,
  cavities: Cavities,
  pitch: number,
  base: Matrix4,
) {
  const [w, h] = p.size
  const {
    rise,
    reach,
    side,
    size: [ew, eh],
    inset,
    holes,
  } = outlet
  const neck = rise - eh / 2
  // The stepped nose and the spring tab retain the original mating frame.
  // Keep the end of the tab below the cap, even on a latch-side exit.
  add(w - 0.6, h - 0.9, neck * 0.48, 0, -0.12, neck * 0.24, 0.29)
  add(w, h - 0.82, neck * 0.34, 0, -0.36, neck * 0.61, 0.3)
  for (const [x, y] of cavities) add(pitch - 0.36, pitch - 0.36, neck * 0.28, x, y, neck * 0.89)
  const clip = Math.min(w * 0.36, 5.6)
  for (const sign of [-1, 1])
    add(0.83, 1.35, neck * 0.24, sign * (clip / 2 - 0.56), h / 2 - 0.57, neck * 0.4, 0.14)
  add(clip, 0.84, neck * 0.7, 0, h / 2 + 0.16, neck * 0.44, 0.2)
  add(clip - 0.36, 0.87, neck * 0.22, 0, h / 2 + 0.56, neck * 0.7, 0.17)
  for (let i = -1; i <= 1; i++) add(clip - 0.68, 0.27, 0.26, 0, h / 2 + 1.04, neck * 0.7 + i * 0.52, 0.07)
  const top = rise + eh / 2
  add(w, h, eh - 1.14, 0, 0, rise - 0.57, 0.65)
  add(w - 0.75, h - 0.75, 0.66, 0, 0, top - 1.18, 0.2)
  add(w - 0.08, h - 0.08, 1, 0, 0, top - 0.5, 0.43)

  // Build the strain relief in the solver's side frame, then merge it
  // into the socket-local mesh. Only the visible stem receives grip ribs.
  const first = parts.length
  const stem = reach - (side.endsWith('x') ? w : h) / 2
  const start = -stem - 1.2,
    end = -inset - 0.4
  add(ew - 0.61, eh - 0.82, end - start, 0, 0, (start + end) / 2, 0.5)
  add(ew, eh, 0.78, 0, 0, -inset - 0.39, 0.26)
  for (let i = 1; i <= 2; i++) add(ew - 0.08, eh - 0.15, 0.44, 0, 0, -1 - ((stem - 1) * i) / 3, 0.17)
  for (const [x, y] of holes || []) ferrule(parts, x, y, -lipHeight, 0.89, 0.05)
  const { x, y, z } = localBasis(outlet)
  const pose = new Matrix4().makeBasis(x, y, z).setPosition(vec(outlet.at).sub(vec(p.at)))
  pose.premultiply(base.clone().transpose())
  for (let i = first; i < parts.length; i++) parts[i]!.applyMatrix4(pose)
}

// Moulding seams, the release tab and the individual rear strain reliefs.
// Keep these in the same frame as the termination used by the fit solver.
function strainStem(parts: BufferGeometry[], p: Plug, e: Elbow) {
  const { x, y, z } = localBasis(e),
    base = localBasis(p)
  const pose = new Matrix4()
    .makeBasis(x, y, z)
    .setPosition(vec(e.at).sub(vec(p.at)))
    .premultiply(new Matrix4().makeBasis(base.x, base.y, base.z).transpose())
  const [w, h] = e.size
  const add = (inset: number, len: number, d: number) =>
    parts.push(
      new RoundedBoxGeometry(w - inset, h - inset, len, 1, Math.min(0.42, len * 0.36))
        .translate(0, 0, -d)
        .applyMatrix4(pose),
    )
  const length = e.reach
  add(0.4, length, length / 2)
  for (const d of [0.42, 1.6, 2.8]) if (d + 0.4 < length) add(0, 0.65, d)
}

export function powerHousing<M extends Material>(p: Plug, n: number, mat: M, branches?: Elbow[]) {
  const { x, y, z } = localBasis(p),
    [w, h] = p.size,
    d = p.depth
  const parts: BufferGeometry[] = []
  const add = (a: number, b: number, c: number, i: number, j: number, k: number, r = 0.19) =>
    parts.push(new RoundedBoxGeometry(a, b, c, 1, r).translate(i, j, k))
  const { count, pitch, cavities, boot } = fitting(n, p)
  const base = new Matrix4().makeBasis(x, y, z)
  const outlet = elbowOutlet(n, p)
  if (n === 16) gpuHousing(add, parts, d)
  else if (p.elbow?.shared) {
    const top = p.elbow.top ?? p.elbow.rise + p.elbow.size[1] / 2
    modularBoot(add, cavities, pitch, Math.min(d, top * 0.72), w, h)
    add(w, h, top * 0.45, 0, 0, top * 0.775, 0.62)
    add(w - 0.2, h - 0.2, 1, 0, 0, top - 0.55, 0.25)
    for (const e of branches?.length ? branches : [p.elbow]) strainStem(parts, p, e)
  } else if (outlet) elbowHousing(add, parts, p, outlet, cavities, pitch, base)
  else if (n === 5 && p.sata) {
    add(w - 1, h - 1, d * 0.4, 0, 0, d * 0.2, 0.32)
    add(w, h, d * 0.35, 0, 0, d * 0.56, 0.36)
    add(w - 0.8, h - 0.6, d * 0.21, 0, 0, d * 0.822, 0.27)
    for (const [x, y] of grid([5], 3.6)) add(3.1, 3.1, d * 0.21, x, y, d * 0.91, 0.35)
  } else if (boot) modularBoot(add, cavities, pitch, d, w, h)
  else {
    add(w - 0.62, h - 1, d * 0.32, 0, -0.15, d * 0.16, 0.32)
    add(w, h - 0.66, d * 0.55, 0, -0.33, d * 0.58, 0.29)
    add(w - 0.36, h - 0.85, d * 0.084, 0, -0.34, d * 0.894)
    const clip = Math.min(w * 0.4, 7.5)
    if (n === 6) add(clip - 0.92, 1.18, 2.46, 0, h / 2 - 0.5, d * 0.385, 0.13)
    add(clip, 1.16, d * 0.63, 0, h / 2 + 0.19, d * 0.43, 0.235)
    add(clip - 0.67, 0.82, 2.3, 0, h / 2 + 0.7, d * 0.716)
    for (let i = 0; i < 3; i++) add(clip - 0.39, 0.32, 0.36, 0, h / 2 + 0.83, d * 0.55 - i * 0.86, 0.07)
    for (const [xx, yy] of cavities) {
      const s = pitch - 0.47
      add(s, s, 1.84, xx, yy, d - 0.84, 0.195)
    }
  }
  const geo = mergeGeometries(parts)
  for (const g of parts) g.dispose()
  const mesh = new Mesh(geo, mat)
  mesh.position.copy(vec(p.at))
  mesh.quaternion.setFromRotationMatrix(base)
  mesh.name = 'connector-' + count
  mesh.userData = { pins: count, cores: n, pitch: n === 16 ? 3 : pitch, boot, unused: count - n }
  if (p.elbow && n !== 16 && (outlet || p.elbow.shared)) mesh.userData.elbow = p.elbow.side
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

// The joint was admitted only on a straight section of the route. Its
// centre, width, depth and direction use the same retained collision volume.
// Reliefs for a 2.54 mm keyed four-pin guide in the local pin frame.
function pwmNose(addBlock: AddBlock) {
  return (width: number, height: number, a: number, b: number, u = 0, v = 0, r = 0.15) => {
    const low = v - height / 2,
      high = v + height / 2
    if (a >= 5.52 || b > 7.61 || high <= 0.94) return addBlock(width, height, a, b, u, v, r)
    const x0 = u - width / 2,
      x1 = u + width / 2
    for (const [lo, hi, top] of [
      [-Infinity, -4.85, 1.6],
      [-4.85, -4.14, 0.94],
      [-4.14, 1.9, 1.6],
      [1.9, 2.62, 0.94],
      [2.62, Infinity, 1.6],
    ] as const) {
      const left = Math.max(x0, lo),
        right = Math.min(x1, hi),
        upper = Math.min(high, top)
      if (right > left + 0.001 && upper > low + 0.001)
        addBlock(right - left, upper - low, a, b, (right + left) / 2, (upper + low) / 2, r)
    }
  }
}

// Model the inserted nose independently of the overmould. PWM guide walls
// sit beside the contact row; USB headers surround two rows on all sides.
export function signalHousing(
  p: Plug,
  family: string | undefined,
  radius: number,
  mat: MeshStandardMaterial,
) {
  const { x, y, z } = localBasis({ ...p, up: p.up || [0, 1, 0] })
  const blocks: RoundedBoxGeometry[] = [],
    [w, h] = p.size,
    d = p.depth
  const addBlock = (width: number, height: number, a: number, b: number, u = 0, v = 0, r = 0.15) => {
    if (!(width > 0 && height > 0 && b > a)) return
    blocks.push(
      new RoundedBoxGeometry(
        width,
        height,
        b - a,
        1,
        Math.min(r, width * 0.48, height * 0.48, (b - a) * 0.48),
      ).translate(u, v, (a + b) / 2),
    )
  }
  const add = family === 'pwm' && w >= 10 && h >= 4.6 && d > 9 ? pwmNose(addBlock) : addBlock
  if (p.elbow) {
    const top = p.elbow.top ?? p.elbow.rise + p.elbow.size[1] / 2
    addBlock(w, h, 0, top * 0.85, 0, 0, 0.3)
    addBlock(w - 0.25, h - 0.25, top * 0.8, top, 0, 0, 0.23)
    strainStem(blocks, p, p.elbow)
  } else if (family === 'boot') {
    // A soft sleeve is compressed where it meets the side of the pump.
    add(w * 0.91, h * 0.9, 0, d * 0.67, 0, 0, 0.6)
    add(w * 0.85, h * 0.86, d * 0.67, d, 0, 0, 0.56)
  } else {
    const pwm = family === 'pwm',
      usb = family === 'usb2'
    if ((pwm || usb) && w >= 10 && h >= 4.6 && d > 9) {
      const tip = pwm ? 7.6 : 6.28,
        noseW = pwm ? w - 0.18 : Math.min(12.65, w),
        noseH = pwm ? h - 1.5 : Math.min(5.55, h)
      const rows = usb ? 2 : 1,
        cols = usb ? 5 : 4,
        lead = pwm ? 0.36 : 0
      const aperture = 1.38,
        pitch = 2.54,
        bottom = usb ? 0.16 : 0.09
      const span = (cols - 1) * pitch + aperture
      add((noseW - span) / 2, noseH, bottom, tip, -(span + noseW) / 4)
      add((noseW - span) / 2, noseH, bottom, tip, (span + noseW) / 4)
      for (let i = 1; i < cols; i++) add(pitch - aperture, noseH, bottom, tip, (i - cols / 2) * pitch)
      for (let i = 0; i < cols; i++) {
        const u = (i - (cols - 1) / 2) * pitch
        const occupied = aperture + (rows - 1) * pitch
        for (const sign of [-1, 1]) {
          const wall = (noseH - occupied) / 2 - sign * lead
          add(aperture, wall, bottom, tip, u, (sign * (noseH - wall)) / 2, 0.09)
        }
        if (usb) add(aperture, pitch - aperture, bottom, tip, u, 0, 0.09)
      }
      // Keep clearance for the guide and contact tips behind the nose.
      add(w, h, tip, d * 0.797, 0, 0, 0.25)
    } else add(w, h, 0, d * 0.8, 0, 0, 0.39)
    add(Math.max(w * 0.68, radius * 2), Math.max(h * 0.8, radius * 2), d * 0.786, d, 0, 0, 0.35)
  }
  const mesh = new Mesh(mergeGeometries(blocks), mat)
  for (const piece of blocks) piece.dispose()
  mesh.position.copy(vec(p.at))
  mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
  if (p.elbow) mesh.userData.elbow = p.elbow.side
  mesh.name = 'signal-' + family
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}

export function lightHarness(
  { plugs, forks }: NonNullable<RouteReport['lightLoom']>,
  mat: MeshStandardMaterial,
) {
  const bank = new Group()
  bank.name = 'ARGB chain'
  for (const p of plugs) bank.add(inlineHousing(p, mat))
  for (const { radius, arms } of forks) {
    for (const arm of arms) {
      const curve = new CatmullRomCurve3(arm.map(vec))
      const lead = new Mesh(new TubeGeometry(curve, arm.length * 2, radius, 10), mat)
      lead.name = 'ARGB branch'
      lead.castShadow = lead.receiveShadow = true
      bank.add(lead)
    }
  }
  return bank
}

export function inlineHousing(
  p: Pick<Junction, 'at' | 'axis' | 'up' | 'depth' | 'label'> & { size: number[] },
  mat: MeshStandardMaterial,
) {
  const { x, y, z } = localBasis(p)
  const [w, h] = p.size,
    d = p.depth
  if (w == null || h == null) throw new Error('Missing inline housing dimensions')
  const blocks: RoundedBoxGeometry[] = []
  const add = (a: number, b: number, c: number, u: number, v: number, t: number, r = 0.24) =>
    blocks.push(new RoundedBoxGeometry(a, b, c, 2, r).translate(u, v, t))
  add(w - 1.3, h - 0.65, d * 0.44, 0, 0, d * 0.26)
  add(w - 0.4, h - 0.21, d * 0.12, 0, 0, d * 0.411)
  add(w - 1.8, h - 1.05, d * 0.08, 0, 0, d * 0.49)
  add(w, h, d * 0.34, 0, 0, d * 0.679)
  add(w - 1.1, h - 0.52, d * 0.11, 0, 0, d * 0.893)
  for (const sign of [-1, 1]) {
    add(w * 0.65, h - 0.7, d * 0.14, 0, 0, d * (0.5 + 0.43 * sign), 0.4)
    for (let j = 0; j < 2; j++)
      add(w - 0.75, h - 0.27, d * 0.024, 0, 0, d * (0.5 + (0.22 + j * 0.065) * sign), 0.12)
  }
  const mesh = new Mesh(mergeGeometries(blocks), mat)
  blocks.forEach((geometry) => geometry.dispose())
  mesh.name = 'inline-' + p.label
  mesh.position.copy(vec(p.at))
  mesh.quaternion.setFromRotationMatrix(new Matrix4().makeBasis(x, y, z))
  mesh.castShadow = mesh.receiveShadow = true
  return mesh
}
