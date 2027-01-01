import type { Wire, RouteReport, RoutingWorld, HintPath } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { gpu16Socket } from '../specs-power.ts'
import { bendLimits } from '../flex.ts'

// A missing *alternative* plug doesn't rule out dressing the same straight
// lead. flex.ts already marks terminal clearance / solid failures separately.
// No other mating frame, split lead, or moulded boot is inferred here.
export function retryStraight(h: Wire, report: RouteReport) {
  if (report.blockedConnector) return false
  if (!report.noVerifiedElbow) return true
  return (
    h.family === 'gpu' &&
    h.cores === 16 &&
    gpu16Socket(h.termination) &&
    h.plugs?.length === 2 &&
    h.plugs[1]?.keyed === true &&
    !h.boot &&
    !h.commonPlug &&
    !h.bundle &&
    !h.deviceGuide &&
    !h.joint &&
    !h.terminal &&
    !h.fixed?.length &&
    !report.elbow &&
    !report.sourceElbow &&
    (h.fromStraight ?? 0) > 0 &&
    (h.toStraight ?? 0) > 0
  )
}

const summitManual =
  'https://assets.fractal-design.com/files/uxzbxy2o/production/b46bdabb1c2aec5ed5204ad71e31a67f93511697.pdf'

// Summit pp. 57–58 show two PCIe leads passing the lower end of the long
// grommet. Only that passage is reused. The positions at both ends follow
// the actual plugs, and every conductor still has to clear the duct and tray.
export function gpuDuctRoute(h: Wire, world: RoutingWorld): HintPath | undefined {
  if (
    world.chassis !== 'fractal-summit' ||
    h.family !== 'gpu' ||
    h.cores !== 16 ||
    !(h.fromAxis?.[0] >= 0.99) ||
    !(h.toAxis?.[0] > 0 && h.toAxis[2] > 0) ||
    (h.requiredWindow && h.requiredWindow !== 'atx')
  )
    return
  const duct = world.obstacles?.find((o) => o.owner === 'scoop')
  const gate = world.tray?.windows?.find((w) => w.id === 'atx' && w.axis === 2)?.gate
  if (
    h.fromStraight === undefined ||
    h.toStraight === undefined ||
    !duct ||
    !gate ||
    !world.bounds ||
    !h.from ||
    !h.to
  )
    return
  const a = h.radius
  const R = bendLimits(h).radius
  const x = gate.at[0]
  const y = gate.at[1] - gate.size[1] / 2 + R - a
  const rear = world.bounds.min[2] + 2 * a
  const front = h.to[2] + h.toAxis[2] * (h.toStraight + R) + a
  if (
    h.from[0] + h.fromStraight >= duct.min[0] - 2.5 * a ||
    rear + a >= duct.min[2] ||
    front + a > world.bounds.max[2] ||
    y + a >= gate.at[1] + gate.size[1] / 2 ||
    y >= h.to[1]
  )
    return
  return {
    via: ['atx'],
    rear: true,
    label: '绕过导风件，从长护圈下段接入显卡',
    evidence: [summitManual + '#page=57', summitManual + '#page=58'],
    points: [
      [duct.min[0] - 2.5 * a, h.from[1], rear],
      [x, duct.max[1] - a, rear],
      [x, y, rear],
      [x, y, h.to[2] - 1.5 * a],
      [x - R, y + 0.6 * R, front],
    ],
  }
}
