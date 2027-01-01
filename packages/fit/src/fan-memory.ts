import type { Wire, RoutingWorld, Triple } from './types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { Vector3 } from 'three'

const vector = (p: number[]) => new Vector3(...p)
const xyz = (p: number[]) => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)

// The aperture of the pump sleeve and the tip of the board header are
// immutable. DIMM clearance is measured along the installed outlet axis,
// and the header normal supplies the up direction on inverted boards.
function nearbyBank(h: Wire, space: RoutingWorld, axis: Vector3, up: Vector3) {
  const tip = h.from
  const side = axis.clone().cross(up)
  let gap = Infinity
  for (const box of space.obstacles || []) {
    if (!h.boot && !/^(?:DDR\d|DIMM)/i.test(box.label || '')) continue
    const mid = vector(box.min).lerp(vector(box.max), 0.5).sub(vector(tip))
    const half = vector(box.max).sub(vector(box.min)).multiplyScalar(0.5)
    const extent = (dir: Vector3) =>
      Math.abs(half.x * dir.x) + Math.abs(half.y * dir.y) + Math.abs(half.z * dir.z)
    if (Math.abs(side.dot(mid)) > extent(side) + h.radius || up.dot(mid) + extent(up) < -h.radius) continue
    const d = axis.dot(mid) - extent(axis)
    if (d > 0.01) gap = Math.min(d, gap)
  }
  return gap
}

// Only for a loose, inferred four-core signal tail after a registered
// sleeve. Never shorten a hard boot, change an endpoint, edit an obstacle
// or override an explicit cable bend limit. Each guide still passes the
// swept-volume, bend and neighbouring-wire checks in the regular solver.
export function pumpMemoryGuides(h: Wire, space: RoutingWorld) {
  if (
    h.usage !== 'pump' ||
    h.owner !== 'cooler' ||
    h.cores !== 4 ||
    h.family !== 'pwm' ||
    (!h.looseTail && !h.boot) ||
    !xyz(h.from) ||
    !xyz(h.to) ||
    !xyz(h.fromAxis) ||
    !xyz(h.toAxis) ||
    !h.fromOwner ||
    h.datumGrade !== 'inferred' ||
    h.minBendRadius ||
    h.maxBendDegPer10 ||
    h.module ||
    h.joint ||
    h.unavailable ||
    !space?.obstacles ||
    !(h.radius > 0) ||
    !h.fromStraight ||
    !(h.fromStraight > 0)
  )
    return h
  const axis = vector(h.fromAxis).normalize(),
    up = vector(h.toAxis).normalize()
  if (Math.abs(axis.dot(up)) > 0.001) return h
  if (h.boot) {
    // The inlet and rigid section are part of the installed pose. Only
    // its free cable, beyond the end of the registered relief, may turn.
    const { at, axis: bootAxis, depth } = h.boot
    if (
      !xyz(at) ||
      !xyz(bootAxis) ||
      depth !== h.fromStraight ||
      vector(at).distanceTo(vector(h.from)) > 0.01 ||
      vector(bootAxis).dot(axis) < 0.9999
    )
      return h
  } else {
    const sleeve = space.obstacles.find((b) => b.port === h.fromOwner && b.zoneId === 'pump-boot')
    if (!sleeve || !h.from.every((x, i) => x >= sleeve.min[i]! - 0.01 && x <= sleeve.max[i]! + 0.01)) return h
    if (
      !h.from.some(
        (x, i) =>
          Math.abs(h.fromAxis[i]!) > 0.9999 &&
          Math.abs(x - (h.fromAxis[i]! > 0 ? sleeve.max[i]! : sleeve.min[i]!)) < 0.01,
      )
    )
      return h
  }
  const gap = nearbyBank(h, space, axis, up)
  if (h.boot && gap <= h.fromStraight + h.radius) return h
  if (gap > h.fromStraight + 8 * h.radius) return h
  // Same loose-core diameter estimate as flex.ts. Keep five diameters
  // for the centreline, with full jacket radius for every collision test.
  const coreDiameter = Math.min(1.3, h.radius * 0.75)
  const minBendRadius = 5 * coreDiameter
  const fromStraight =
    !h.boot && gap < h.fromStraight + minBendRadius + h.radius
      ? Math.min(h.fromStraight, coreDiameter)
      : h.fromStraight
  const hints: { label: string; points: Triple[] }[] = []
  const start = vector(h.from),
    end = vector(h.to)
  for (const reach of [minBendRadius + 0.05, minBendRadius * 1.23, minBendRadius * 1.54]) {
    const pivot = start.clone().addScaledVector(axis, fromStraight + reach)
    for (const height of h.boot ? [16, 20, 24] : [14, 18, 25]) {
      const rise = pivot.clone().addScaledVector(up, height)
      const drop = end.clone().addScaledVector(up, rise.clone().sub(end).dot(up))
      const dx = drop.clone().sub(rise).dot(axis)
      const shoulder = drop.clone().addScaledVector(axis, -dx)
      const across = rise.clone().addScaledVector(axis, dx)
      for (const guide of [[shoulder], [across], []]) {
        hints.push({
          label: h.boot ? '泵线沿护套直出后绕过邻件' : '泵线沿内存上缘接主板',
          points: [pivot, rise, ...guide, drop].map((p) => p.toArray()),
        })
      }
    }
  }
  return {
    ...h,
    hints: [...(h.hints || []), ...hints],
    fromStraight,
    minBendRadius,
    bendGrade: 'inferred',
    note: [
      h.note,
      h.boot
        ? '保留整段刚性护套，仅护套外的四芯线按柔性导线估计弯曲半径。'
        : '泵线在护套外沿避让内存，直段及弯曲半径按柔性四芯线估计。',
    ]
      .filter(Boolean)
      .join(' '),
  }
}
