import type { Vector3 } from 'three'
import type { RouteSpec, RouteScene, OfferPoints } from './types.ts'
// Return from a real tray opening beside or beneath an installed card.
// Control points seed the usual fillet solver. Only the resulting sweep,
// checked against all solids and both terminal axes, may be installed.
import { Vector3 as V } from 'three'

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x))

export function cardReturns(s: RouteSpec, scene: RouteScene, offer: OfferPoints) {
  const { tray } = scene,
    { h, av, bv, ta, tb, minR: r } = s
  if (!tray?.channels?.length || !tray.windows?.length || !s.allowSlack || s.fitting?.elbow || h.deviceGuide)
    return
  const power = h.family === 'gpu'
  if (power ? tb.z < 0.4 || Math.abs(tb.y) > 0.01 : tb.z < 0.999) return
  const margin = h.radius + 0.28
  const cards = scene.obstacles.filter(
    (b) =>
      b.host === 'gpu' &&
      b.max[2] > tray.plane + 2 * margin &&
      b.max[0] - b.min[0] > r &&
      b.max[1] - b.min[1] > r,
  )
  if (!cards.length) return
  const main = cards.filter((b) => bv.x >= b.min[0] - 3 * r && bv.x <= b.max[0] + 3 * r)
  if (!main.length) return
  const floor = Math.min(...main.map((b) => b.min[1]))
  const gap = (tray.plane + Math.min(...main.map((b) => b.min[2]))) / 2
  const spine = tray.channels.find((c) => c.axis === 1 && c.depth > 2 * margin)
  if (!spine) return
  const z = spine.at[2]
  if (z + margin >= tray.plane) return
  const holes = tray.windows
    .filter((w) => w.axis === 2 && w.size[0] > 2 * margin && w.size[1] > 2 * margin)
    .sort((a, b) => Math.hypot(a.at[0] - bv.x, a.at[1] - bv.y) - Math.hypot(b.at[0] - bv.x, b.at[1] - bv.y))
    .slice(0, 3)
  const entry = av.clone().addScaledVector(ta, r * (power ? 1.36 : 1.94))
  const rear = entry.clone().setZ(z)
  // Seed a direct reach and a return via the service channel. A strap
  // or drive plate can obstruct either, even with both windows clear.
  const link = (x: number, y: number, tail: Vector3[]) => {
    const back = new V(x, y, z)
    const start = av.z < tray.plane ? [av, entry] : [av, entry, rear]
    const top = spine.at[1] + Math.sign(entry.y - y) * spine.size[1] * 0.5
    const via = new V(spine.at[0], top, z)
    for (const mids of [[], [new V(x, top, z)], [via, via.clone().setY(y)], [new V(x, entry.y, z)]])
      offer([...start, ...mids, back, ...tail, bv])
  }
  for (const hole of holes) {
    const { at, size } = hole.gate || hole
    const dx = size[0] / 2 - margin,
      dy = size[1] / 2 - margin
    if (dx < 0 || dy < 0) continue
    const edge = (x: number) => clamp(x, at[0] - dx, at[0] + dx)
    if (power) {
      // Keep the bundle below the card, even with a tilted socket. A
      // grommet behind the shroud needs a second turn in the board gap.
      if (at[1] > floor + size[1] || Math.abs(at[0] - bv.x) > size[0] + 4 * r) continue
      for (const run of [1.04, 1.34, 1.85]) {
        const end = bv.clone().addScaledVector(tb, r * run)
        const x = edge(end.x),
          y = at[1]
        const under = Math.min(y - 2.08 * r, floor - margin - 0.82 * r)
        const bottom = end.clone().setY(under)
        const knee = new V(x, under, gap)
        link(x, y, [new V(x, y, gap), knee, bottom, end])
        if (y <= floor - margin) link(x, y, [end.clone().setX(x).setY(y), end])
      }
      continue
    }
    if (Math.hypot(at[0] - bv.x, at[1] - bv.y) > Math.hypot(dx, dy) + 10 * r) continue
    // Beside an expansion card the normal move straight down from a
    // header can hit the backplate. Fold to either side of the header,
    // turn towards the PCB and descend in the slot / bracket clearance.
    if (at[1] < bv.y - 2 * r && dx > dy) {
      for (const sign of [-1, 1])
        for (const offset of [2.1, 2.6, 3.4]) {
          const x = edge(bv.x + sign * offset * r),
            y = at[1]
          if (Math.abs(x - bv.x) < 2 * r) continue
          const end = bv.clone().addScaledVector(tb, 1.55 * r)
          link(x, y, [new V(x, y, gap), new V(x, bv.y, gap), end.clone().setX(x), end])
        }
    }
    // Vertical grommets may end just above a bottom-row header.
    // Try their usable edge and several outboard heights over the DIMM
    // latches or a front-panel daughterboard.
    if (dy >= dx) {
      for (const y of new Set([clamp(bv.y, at[1] - dy * 0.9, at[1] + dy * 0.9), at[1]]))
        for (const lift of [1.1, 2.4, 4.1, 6.4, 8]) {
          const end = bv.clone().addScaledVector(tb, lift * r)
          link(at[0], y, [new V(at[0], y, end.z), end])
        }
    }
  }
}
