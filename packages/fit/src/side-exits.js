// Dimensions are candidate envelopes in mm, not assertions of an included
// adapter. Branches on one moulding must agree on its pose and orientation.
import { Vector3 } from 'three'
import { localBasis } from './conductors.js'

const v = (a) => new Vector3(...a)
const point = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const signals = new Set(['usb19', 'type-e', 'audio', 'panel', 'argb', 'usb2', 'pwm'])
export function sideExits(line, source) {
  const { family, termination, cores, commonPlug: common } = line
  const p = source ? line.plugs?.[0] : common || line.plugs?.at(-1)
  if (
    !p ||
    ![p.at, p.axis, p.up].every(point) ||
    Math.abs(v(p.axis).dot(v(p.up))) > 0.001 ||
    p.elbow ||
    !(p.depth > 0) ||
    !Array.isArray(p.size) ||
    p.size.length !== 2 ||
    !p.size.every((n) => n > 0 && n <= 60)
  )
    return []
  const signal =
    signals.has(termination) && termination === family && !source && !common && line.plugs.length === 1
  const atx = termination === 'atx24' && family === 'atx' && common && [10, 18].includes(cores)
  const twin = termination === 'gpu-twin' && family === 'gpu' && common?.pins === 16 && cores === 8
  const gpu = twin || (!source && termination === 'gpu16' && family === 'gpu' && cores === 16 && p.keyed)
  const modular = source && p.pitch === 3 && (atx || twin || (cores === 8 && ['gpu', 'eps'].includes(family)))
  if (source ? !modular : !signal && !atx && !gpu) return []
  const { x, y, z } = localBasis(p)
  if (!x.lengthSq() || !y.lengthSq() || !z.lengthSq()) return []
  const [w, h] = p.size
  const options = []
  const rises = source
    ? [10, 16, 23, 31, 39]
    : atx
      ? [16, 23, 28, 35, 39, 44]
      : gpu
        ? [8.6, 14]
        : [Math.max(6.5, p.depth * 0.62), p.depth]
  for (const rise of rises) {
    for (const [side, d] of [
      ['+x', x],
      ['-x', x.clone().negate()],
      ['+y', y],
      ['-y', y.clone().negate()],
    ]) {
      const along = side.endsWith('x')
      // Wide two-branch exits fan out across the face for a side turn.
      // For an end turn use two stacked tiers, without changing the key.
      const shared = common && !source
      const reach = (along ? w : h) / 2 + (gpu || signal ? 4 : 6)
      const size = signal
        ? [line.radius * 2 + 1, line.radius * 2 + 0.7]
        : atx
          ? [10.4, 10.4]
          : gpu && !twin
            ? [10.5, 10.5]
            : [8, 7.5]
      const half = shared && along ? (atx ? 6.8 : 4.25) : 0
      if (rise - half - size[1] / 2 < 2) continue
      const offset = new Vector3()
      if (shared) {
        const travel = v(line.to).sub(v(p.at)).dot(x)
        if (along) offset.addScaledVector(z, -Math.sign(travel) * half)
        else offset.addScaledVector(x, travel)
      }
      const at = v(p.at).addScaledVector(z, rise).addScaledVector(d, reach).add(offset)
      const elbow = {
        at: at.toArray(),
        axis: d.toArray(),
        up: z.toArray(),
        size,
        side,
        reach,
        rise,
        top: rise + half + size[1] / 2,
      }
      if (shared) elbow.shared = true
      options.push({ p, elbow, source, signal, gpu: gpu && !source })
    }
  }
  // A flat, edge-exit boot on an inclined 12+4 keeps both eight-wire
  // sections side by side in the panel plane. Only the boot can roll.
  // Its two equal branches share one cap and cannot be mixed with stacked ones.
  if (twin && !source)
    for (const [side, d] of [
      ['+x', x],
      ['-x', x.clone().negate()],
    ]) {
      for (const roll of [-1, 1]) {
        const up = z.clone().addScaledVector(y, roll).normalize()
        const cross = z.clone().addScaledVector(y, -roll).normalize()
        // Two sleeves on the outer shoulder. Even their low corners
        // must be on the cable side of the inclined mating plane.
        const size = [8.3, 7.3],
          pitch = size[0] + 1.6
        const reach = w / 2 + 3.5,
          rise = 9.95
        const near = (size[0] + size[1]) / 2 - rise + 0.15
        const shift = near + (v(line.to).sub(v(p.at)).dot(x) > 0 ? pitch : 0)
        const at = v(p.at).addScaledVector(up, rise).addScaledVector(cross, shift).addScaledVector(d, reach)
        const elbow = {
          at: at.toArray(),
          axis: d.toArray(),
          up: up.toArray(),
          size,
          side,
          reach,
          rise,
          top: 12.1,
          depth: (rise + near + pitch + (size[0] + size[1]) / 2) * Math.SQRT1_2,
          travel: Math.hypot(shift, rise),
          stem: reach - w / 2 + 2.2,
          roll,
          shared: true,
        }
        options.push({ p, elbow, source, signal, gpu: true })
      }
    }
  return options
}

// Flexible insulated leads captured by the edge of a fan frame can be
// dressed sideways at the clip. Never change a keyed connector or a rail.
export function rimOptions(line) {
  if (
    !point(line.rim) ||
    line.family !== 'pwm' ||
    line.module ||
    line.boot ||
    line.fromOwner ||
    !point(line.fromAxis)
  )
    return []
  const rim = v(line.rim).normalize(),
    axis = v(line.fromAxis).normalize()
  if (!rim.lengthSq() || Math.abs(rim.dot(axis)) > 0.001) return []
  const radius = line.radius + 0.35
  return [-1, 1].map((sign) => {
    const dir = rim.clone().multiplyScalar(sign)
    const rise = radius + 0.25,
      reach = radius + 2
    const p = {
      at: line.from,
      axis: line.fromAxis,
      up: rim.toArray(),
      size: [2 * radius, 2 * radius],
      depth: 0,
    }
    const at = v(line.from).addScaledVector(axis, rise).addScaledVector(dir, reach).toArray()
    const elbow = {
      rim: p,
      at,
      axis: dir.toArray(),
      up: axis.toArray(),
      size: p.size,
      rise,
      reach,
      top: rise + radius,
      side: sign > 0 ? '+y' : '-y',
    }
    return { p, elbow, source: true, signal: true }
  })
}
