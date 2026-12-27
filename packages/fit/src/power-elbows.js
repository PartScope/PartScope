// A side exit is a different, pre-terminated cable. Never bend a straight
// lead at its crimp, rotate the key, or reinterpret a PSU-side pinout.
// These two generic envelopes are estimates in mm, not bundled accessories.
import { Box3, Matrix3, Vector3 } from 'three'
import { OBB } from 'three/addons/math/OBB.js'
import { localBasis } from './conductors.js'

const profiles = {
  pcie6: { cores: 6, family: 'pcie', reach: 12 },
  pcie8: { cores: 8, family: 'gpu', reach: 14 },
  eps8: { cores: 8, family: 'eps', reach: 14 },
}
const finite3 = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const v = (a) => new Vector3(...a)

export function fittedLine(h, report) {
  if (report?.outlet) {
    const { from, fromAxis, psuPort, at } = report.outlet
    h = { ...h, from, fromAxis, psuPort, plugs: [{ ...h.plugs[0], at }, h.plugs[1]] }
  }
  const e = report?.elbow
  if (!e) return h
  const [source, device] = h.plugs
  return {
    ...h,
    to: e.at,
    toAxis: e.axis,
    plugs: [source, { ...device, elbow: e }],
    budget: report.available,
    length: report.lengthLimit,
  }
}

function hull(p, offset, w, h, start, end) {
  const { x, y, z } = localBasis(p)
  const rotation = new Matrix3().fromArray([...x.toArray(), ...y.toArray(), ...z.toArray()])
  const center = v(p.at)
    .addScaledVector(y, offset)
    .addScaledVector(z, (start + end) / 2)
  const half = new Vector3(w, h, end - start).multiplyScalar(0.5)
  const obb = new OBB(center, half, rotation)
  const span = [0, 1, 2].map(
    (i) =>
      Math.abs(x.getComponent(i)) * half.x +
      Math.abs(y.getComponent(i)) * half.y +
      Math.abs(z.getComponent(i)) * half.z,
  )
  return {
    obb,
    min: center.toArray().map((n, i) => n - span[i]),
    max: center.toArray().map((n, i) => n + span[i]),
  }
}

function fittingRoom(bodies, scene) {
  let room = Infinity
  const box = new Box3()
  for (const { obb, min, max } of bodies) {
    if (scene.bounds) {
      for (let i = 0; i < 3; i++)
        room = Math.min(room, min[i] - scene.bounds.min[i], scene.bounds.max[i] - max[i])
      if (room < -0.01) return
    }
    // Discount only the seating tolerance. The rest of the card (including
    // a different connector or a populated slot) remains a real obstacle.
    const fitted = obb.clone()
    fitted.halfSize.addScalar(-0.01)
    for (const b of scene.obstacles) {
      box.min.fromArray(b.min)
      box.max.fromArray(b.max)
      if (fitted.intersectsBox3(box)) return
    }
  }
  return Math.max(0, room)
}

export function elbowOptions(line, scene) {
  const p = line?.plugs?.[1]
  const profile = profiles[line?.termination]
  if (
    !profile ||
    line.cores !== profile.cores ||
    line.family !== profile.family ||
    line.kind !== 'wire' ||
    line.lengthMode !== 'maximum' ||
    line.plugs?.length !== 2 ||
    !p ||
    ![p.at, p.axis, p.up].every(finite3) ||
    !Number.isFinite(p.depth) ||
    p.depth <= 0 ||
    !Array.isArray(p.size) ||
    p.size.length !== 2 ||
    !p.size.every((n) => Number.isFinite(n) && n > 0 && n <= 25) ||
    Math.abs(v(p.up).dot(v(p.axis))) > 0.001 ||
    p.elbow ||
    line.commonPlug ||
    line.joint
  )
    return []
  const { x, y, z } = localBasis(p)
  if (!x.lengthSq() || !y.lengthSq() || !z.lengthSq()) return []
  const options = []
  const { reach } = profile
  const [w, h] = p.size,
    size = [9, 7.5]
  const key = v(p.at)
  // Two stock shapes per family. Insertion depth and rigid lateral travel
  // are both reserved before testing flexible length and strain relief.
  for (const rise of [12, 20]) {
    const length = line.length + p.depth - rise - reach
    if (!(length > 0)) continue
    const main = hull(p, 0.6, w, h + 1.2, 0, rise + size[1] / 2)
    for (const [side, axis] of [
      ['+x', x],
      ['-x', x.clone().negate()],
      ['+y', y],
      ['-y', y.clone().negate()],
    ]) {
      const at = key.clone().addScaledVector(z, rise).addScaledVector(axis, reach).toArray()
      const elbow = { side, axis: axis.toArray(), at, up: z.toArray(), size, rise, reach }
      const bodies = [main, hull(elbow, 0, ...size, -reach, 0)]
      const wall = fittingRoom(bodies, scene)
      if (wall === undefined) continue
      const available = line.budget == null ? null : length
      const h = fittedLine(line, { elbow, available, lengthLimit: length })
      options.push({ h, bodies, wall })
    }
  }
  return options
}

// Exchange socket locations, never leads. Identical insertion frames and
// depth are required so neither length allowance nor latch roll changes.
export function pairedOutlets(lines, i, j) {
  const a = lines[i],
    b = lines[j]
  if (
    !a?.outletBank ||
    a.outletBank !== b?.outletBank ||
    !a.psuPort ||
    !b.psuPort ||
    a.psuPort === b.psuPort ||
    !a.termination ||
    !b.termination ||
    a.plugs?.length !== 2 ||
    b.plugs?.length !== 2
  )
    return
  const p = a.plugs[0],
    q = b.plugs[0]
  if (
    !p ||
    !q ||
    !Number.isFinite(p.depth) ||
    p.depth !== q.depth ||
    !Number.isFinite(p.pitch) ||
    p.pitch !== q.pitch ||
    ![p.at, q.at, a.from, b.from, a.fromAxis, b.fromAxis].every(finite3)
  )
    return
  for (const key of ['size', 'axis', 'up']) {
    const value = p[key]
    if (
      !Array.isArray(value) ||
      value.length !== q[key]?.length ||
      value.some(
        (x, k) => !Number.isFinite(x) || !Number.isFinite(q[key][k]) || Math.abs(x - q[key][k]) > 0.001,
      )
    )
      return
  }
  const swap = (h) => ({ from: h.from, fromAxis: h.fromAxis, at: h.plugs[0].at, psuPort: h.psuPort })
  const outlets = new Map([
    [i, swap(b)],
    [j, swap(a)],
  ])
  const trial = lines.map((line, k) => (outlets.has(k) ? fittedLine(line, { outlet: outlets.get(k) }) : line))
  return { trial, outlets }
}
