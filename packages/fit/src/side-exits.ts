import type { Wire, Plug, Pair, Elbow } from './types.ts'
import { SignalPlug, isFrontSignal } from './specs-signal.ts'
import { PowerPlug } from './specs-power.ts'
// Dimensions are candidate envelopes in mm, not assertions of an included
// adapter. Branches on one moulding must agree on its pose and orientation.
import { Vector3 } from 'three'
import { localBasis } from './conductors.ts'

const v = (a: number[]) => new Vector3(...a)
const point = (a?: number[]) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
type Option = { p: Plug; elbow: Elbow & { top: number }; source: boolean; signal: boolean }
export function sideExits(line: Wire, source: boolean): Option[] {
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
    (isFrontSignal(termination) || SignalPlug.is(termination, SignalPlug.PWM)) &&
    SignalPlug.same(termination, family) &&
    !source &&
    !common &&
    line.plugs?.length === 1
  const atx =
    PowerPlug.is(termination, PowerPlug.ATX24) &&
    family === 'atx' &&
    common &&
    cores != null &&
    [10, 18].includes(cores)
  const modular =
    source &&
    p.pitch === 3 &&
    (atx ||
      (cores === 8 &&
        ((family === 'gpu' && PowerPlug.is(termination, PowerPlug.PCIE8)) ||
          (family === 'eps' && PowerPlug.is(termination, PowerPlug.EPS8)))))
  if (source ? !modular : !signal && !atx) return []
  const { x, y, z } = localBasis(p)
  if (!x.lengthSq() || !y.lengthSq() || !z.lengthSq()) return []
  const [w, h] = p.size
  const options: { p: Plug; elbow: Elbow & { top: number }; source: boolean; signal: boolean }[] = []
  const rises = source
    ? [10, 16, 23, 31, 39]
    : atx
      ? [16, 23, 28, 35, 39, 44]
      : [Math.max(6.5, p.depth * 0.62), p.depth]
  for (const rise of rises) {
    for (const [side, d] of [
      ['+x', x],
      ['-x', x.clone().negate()],
      ['+y', y],
      ['-y', y.clone().negate()],
    ] as const) {
      const along = side.endsWith('x')
      // Wide two-branch exits fan out across the face for a side turn.
      // For an end turn use two stacked tiers, without changing the key.
      const shared = common && !source
      const reach = (along ? w : h) / 2 + (signal ? 4 : 6)
      const size: Pair = signal ? [line.radius * 2 + 1, line.radius * 2 + 0.7] : atx ? [10.4, 10.4] : [8, 7.5]
      const half = shared && along ? 6.8 : 0
      if (rise - half - size[1] / 2 < 2) continue
      const offset = new Vector3()
      if (shared) {
        const travel = v(line.to).sub(v(p.at)).dot(x)
        if (along) offset.addScaledVector(z, -Math.sign(travel) * half)
        else offset.addScaledVector(x, travel)
      }
      const at = v(p.at).addScaledVector(z, rise).addScaledVector(d, reach).add(offset)
      const elbow: Option['elbow'] = {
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
      options.push({ p, elbow, source, signal })
    }
  }
  return options
}

// Flexible insulated leads captured by the edge of a fan frame can be
// dressed sideways at the clip. Never change a keyed connector or a rail.
export function rimOptions(line: Wire): Option[] {
  if (
    !line.rim ||
    !point(line.rim) ||
    !SignalPlug.is(line.family, SignalPlug.PWM) ||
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
    const p: Plug = {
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
