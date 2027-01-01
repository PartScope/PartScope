import type { Wire, RoutingWorld, Triple, HintPath } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// Additional centreline proposals only. Gate footprints, bracket positions,
// installed PSU and connector poses all come from the actual assembly.
// Dimensions are in mm. The traced segments remain subject to the common
// per-pin, clearance, straight-exit and curvature checks.
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const vector = (p?: Triple): p is Triple => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite)

export function separatedFeeds(line: Wire, lines: Wire[], world: RoutingWorld, first?: HintPath) {
  if (
    line?.family !== 'eps' ||
    !vector(line.from) ||
    !vector(line.to) ||
    !first?.via?.length ||
    line.fromAxis?.[0] < 0.999 ||
    line.toAxis?.[2] < 0.999 ||
    !vector(line.fromAxis) ||
    !vector(line.toAxis) ||
    !Number.isFinite(line.radius) ||
    line.radius <= 0 ||
    !Array.isArray(lines) ||
    !Array.isArray(world?.obstacles) ||
    !Array.isArray(world.tray?.windows) ||
    !Array.isArray(world.tray.channels)
  )
    return []
  const tray = world.tray
  const gate = tray.windows.find((g) => g?.id === first.via!.at(-1))?.gate
  const floor = tray.windows.find((g) => g?.axis === 1)?.gate?.at?.[1]
  const tail = tray.channels.find((c) => c?.id === 'tail-run')?.at
  const trunk = tray.channels.find((c) => c?.id === 'spine')?.at
  if (
    !gate ||
    floor === undefined ||
    !vector(gate?.at) ||
    !vector(gate.size) ||
    !vector(tail) ||
    !vector(trunk) ||
    !Number.isFinite(floor)
  )
    return []
  const [ax, ay, az] = line.from,
    [bx, by, bz] = line.to
  if (
    line.fromStraight === undefined ||
    line.toStraight === undefined ||
    ay >= floor ||
    by <= floor ||
    !Number.isFinite(line.fromStraight) ||
    !Number.isFinite(line.toStraight)
  )
    return []
  const peers = lines
    .filter((h) => h?.family === line.family && vector(h.from) && vector(h.to))
    .sort((a, b) => a.to[0] - b.to[0] || b.to[1] - a.to[1])
  if (peers.length !== 2) return []
  const i = peers.findIndex((h) => h === line || (line.id != null && h.id === line.id))
  if (i < 0) return []
  const half = (k: number) => gate.size[k]! / 2 - line.radius - 2
  if (half(0) <= 0 || half(1) <= 0) return []
  const inset = (v: number, k: number) => clamp(v, gate.at[k]! - half(k), gate.at[k]! + half(k))
  const [gx, gy, gz] = gate.at
  const axisLead = line.radius * 6
  const exit = ax + line.fromStraight + axisLead * 1.05
  const end = bz + line.toStraight + axisLead * 1.1
  const available = world.obstacles.filter((b) => vector(b?.min) && vector(b.max))
  const cover = available.some((b) => b.owner === 'shield' && b.max[1] <= floor)
  const cage = available.filter(
    (b) =>
      b.owner?.startsWith?.('basket-') && b.max[1] < floor && b.min[0] > ax && b.min[2] < az && b.max[2] > az,
  )
  const stop = Math.min(...cage.map((b) => b.min[0])) - line.radius - 2
  const straps = (ids: string[]) =>
    ids.filter((id) => Array.isArray(tray.anchors) && tray.anchors.some((a) => a?.id === id))
  const options: HintPath[] = []
  const guide = (label: string, ids: string[], points: Triple[]) => {
    if (
      points.some(
        (p) =>
          !vector(p) ||
          (vector(world.bounds?.min) &&
            vector(world.bounds?.max) &&
            p.some(
              (v, k) => v < world.bounds!.min[k]! + line.radius || v > world.bounds!.max[k]! - line.radius,
            )) ||
          available.some((b) => p.every((v, k) => v > b.min[k]! && v < b.max[k]!)),
      )
    )
      return
    options.push({ ...first, label, anchors: straps(ids), points })
  }
  // Two EPS tails used to occupy the same run. Use the outer binding for
  // the rear socket, and the inside edge of the main binding for its mate.
  // The PSU exits fan out below the modular bank before turning toward -Z.
  if (
    !cover &&
    first.via.at(-1) === 'eps' &&
    peers.every((h) => Math.abs(h.to[0] - gx) <= gate.size[0] / 2)
  ) {
    const z = gz - (i ? 16.1 : 20)
    const y = ay - (i ? 28 : 24)
    const sx = i ? trunk[0] - 12 : tail[0]
    const Y = inset(gy + 2, 1)
    const label = i ? '副路供电沿主束内侧穿上窗' : '主路供电沿机尾双束带穿上窗'
    for (const alt of [false, true]) {
      const x = Math.min(stop, exit + (i ? (alt ? 16 : 20) : alt ? -15 : -8))
      if (x < ax + line.fromStraight + 2) continue
      const X = inset(bx + (i ? (alt ? 22 : 27) : alt ? -12 : -17), 0)
      const rear: Triple[] = i
        ? [
            [sx, floor + 29.5, z],
            [sx, Y, z],
          ]
        : [
            [sx, y, z],
            [sx, gy - 67.65, z],
          ]
      guide(label, i ? ['tie2', 'tie1', 'tie0'] : ['tie4', 'tie3'], [
        [x, y, az],
        [x, y, z],
        ...rear,
        [X, Y, z],
        [X, Y, gz],
        [X, Y, end],
      ])
    }
  }
  return options
}
