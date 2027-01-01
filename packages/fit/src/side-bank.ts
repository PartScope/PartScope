import { completeWire } from './wire-state.ts'
import { Vector3 as V } from 'three'
import type {
  RoutedWire,
  RoutingWorld,
  ChainTools,
  RouteSpec,
  Bounds,
  CableTray,
  Requests,
  WireGate,
  OfferPoints,
  ProposedWire,
} from './types.ts'
// Only a failed pair with straight, opposed sockets on opposite sides of
// the tray needs the additional separated pass. Do not retry a wall deficit.
export function needsSideBank(
  lines: ProposedWire[],
  rows: RoutedWire[],
  world: RoutingWorld,
  parse: ChainTools['parse'],
  wallDeficit: (s: RouteSpec, bounds?: Bounds | null) => string | undefined,
) {
  if (world.separateWires != null || !world.tray?.channels?.length || !world.tray.windows?.length)
    return false
  const pair: RouteSpec[] = []
  for (const [i, h] of lines.entries()) {
    if (h?.psuPort && h.family !== 'atx' && !rows[i]?.report.ok) return false
    if (h?.family !== 'atx' || !h.commonPlug || !h.bundle || !h.psuPort) continue
    if (!completeWire(h)) return false
    const s = parse(h)
    if (!s || (world.bounds?.min && world.bounds.max && wallDeficit(s, world.bounds))) return false
    pair.push(s)
    if (rows[i]?.report.ok) return false
  }
  return !!sideFeedGeometry(world.tray, pair)
}

// A split motherboard lead exits toward the cable-side panel. Let the two
// tails use different openings. All coordinates come from this tray, the
// outlet frames and the allowed bend radius. This only emits search seeds.
export function sideFeedGeometry(tray: CableTray, requests: Requests) {
  if (!tray?.windows?.length || !tray.channels?.length || !Number.isFinite(tray.plane)) return
  const pair = requests.filter(
    (s): s is RouteSpec => !!(s?.h.family === 'atx' && s.h.commonPlug && s.h.bundle),
  )
  if (
    pair.length !== 2 ||
    !pair[0] ||
    !pair[1] ||
    pair[0].h.bundle !== pair[1].h.bundle ||
    pair[0].h.commonPlug?.id !== pair[1].h.commonPlug?.id
  )
    return
  if (
    !pair.every(
      ({ h, ta, tb, av, bv, allowSlack }) =>
        allowSlack &&
        h.kind === 'wire' &&
        h.psuPort &&
        h.cores &&
        !h.module &&
        !h.joint &&
        ta.z < -0.999999 &&
        tb.z > 0.999999 &&
        av.z < tray.plane &&
        bv.z > tray.plane,
    )
  )
    return
  const [wide, slim] = pair.sort((p, q) => q.h.radius - p.h.radius || (q.h.cores ?? 0) - (p.h.cores ?? 0))
  if (!wide || !slim) return
  const dy = Math.sign(wide.bv.y - wide.av.y)
  if (!dy || dy * (slim.bv.y - slim.av.y) <= 0) return
  const usable = (s: RouteSpec) => (w: WireGate) =>
    w.axis === 2 && Math.min(...w.size.slice(0, 2)) > 2 * s.h.radius && w.at[2] > s.av.z && w.at[2] < s.bv.z
  const distance = (s: RouteSpec, w: WireGate) => Math.hypot(s.bv.x - w.at[0], s.bv.y - w.at[1])
  const near = (s: RouteSpec) => (u: WireGate, v: WireGate) => distance(s, u) - distance(s, v)
  const edge = tray.windows
    .filter(usable(wide))
    .filter((w) => w.size[1] >= 2 * w.size[0] && dy * (w.at[1] - wide.av.y) > 0)
    .sort(near(wide))[0]
  const top = tray.windows
    .filter(usable(slim))
    .filter((w) => w.size[0] >= 2 * w.size[1] && dy * (w.at[1] - slim.bv.y) > 0)
    .sort(near(slim))[0]
  if (!edge || !top) return
  const dx = Math.sign(edge.at[0] - wide.av.x)
  const rail = tray.channels
    .filter(
      (c) =>
        c.axis === 1 &&
        c.size[1] > c.size[0] &&
        c.depth > 0 &&
        dx * (c.at[0] - wide.av.x) > 0 &&
        dx * (edge.at[0] - c.at[0]) > 0 &&
        dy * (c.at[1] - wide.av.y) > 0,
    )
    .sort((u, v) => v.size[0] - u.size[0])[0]
  if (!rail) return
  return (s: RouteSpec, accept: OfferPoints) => {
    const { av: a, bv: b, minR: R, h } = s
    const r = h.radius
    if (s !== wide && s !== slim) {
      // Hub runs may return behind fixed panel leads. A short remaining
      // budget favours a diagonal, while a reversed take-off needs a loop.
      if (
        s.allowSlack &&
        h.kind === 'wire' &&
        h.hub &&
        !h.control &&
        !h.module &&
        !h.joint &&
        Math.abs(s.ta.x) > 0.999999 &&
        Math.abs(s.tb.y) > 0.999999 &&
        a.z < tray.plane &&
        b.z < tray.plane
      ) {
        if ((b.x - a.x) * s.ta.x < 0) {
          for (const roll of [1, 0.75, 1.25])
            for (const reach of [1.25, 1.5]) {
              const start = a.clone().addScaledVector(s.ta, R * 1.02)
              const over = start
                .clone()
                .addScaledVector(s.tb, -2 * R)
                .setZ(a.z - roll * R)
              accept([a, start, over, b.clone().addScaledVector(s.tb, R * reach), b])
            }
        } else if (s.free - a.distanceTo(b) < 2 * R) {
          for (const roll of [0.75, 1, 1.25])
            for (const reach of [2.5, 2, 3]) {
              const start = a.clone().addScaledVector(s.ta, R / 2)
              const end = b.clone().addScaledVector(s.tb, R / 2)
              const over = b
                .clone()
                .addScaledVector(s.ta, -R * reach)
                .addScaledVector(s.tb, R * reach)
                .setZ(b.z - roll * R)
              accept([a, start, over, end, b])
            }
        }
        return
      }
      // A downward control lead may need to double back through the nearest
      // top opening rather than pass between the rear sheet and the tray.
      if (
        !s.allowSlack ||
        h.kind !== 'wire' ||
        !h.control ||
        h.module ||
        h.joint ||
        s.ta.y * dy > -0.999999 ||
        s.tb.z < 0.999999 ||
        a.z >= tray.plane ||
        b.z <= tray.plane ||
        dy * (b.y - a.y) >= 0
      )
        return
      const gate = tray.windows
        .filter(usable(s))
        .filter((w) => w.size[0] >= 2 * w.size[1] && dy * (w.at[1] - a.y) > 0)
        .sort((p, q) => Math.abs(p.at[0] - a.x) - Math.abs(q.at[0] - a.x))[0]
      if (!gate) return
      const [X, Y] = gate.at,
        [W, H] = gate.size
      for (const turn of [2.15, 2.4, 2.8, 3.2])
        for (const rise of [2, 2.5, 3])
          for (const skip of [0.2, 0]) {
            const x = a.x + Math.sign(X - a.x) * R * turn
            if (Math.abs(x - X) > W / 2 - r) continue
            const y = Y - dy * H * skip,
              z = b.z + R * rise
            const u = a.clone().addScaledVector(s.ta, 1.2 * R)
            accept([
              a,
              u,
              u.clone().setX(x),
              new V(x, y, a.z),
              new V(x, y, z),
              new V(x, b.y, z),
              b.clone().setZ(z),
              b,
            ])
          }
      return
    }
    const through = (z: number, x: number, y: number, run: number, foot?: V) => {
      const end = b.z + R * run
      accept([
        a,
        a.clone().setZ(z),
        ...(foot ? [foot] : []),
        new V(x, y, z),
        new V(x, y, end),
        b.clone().setZ(end),
        b,
      ])
    }
    if (s === wide) {
      // Cross underneath the first strap and ascend outside its latch.
      const [cx, cy] = rail.at,
        [width, height] = rail.size
      const [X, Y] = edge.at,
        [W, H] = edge.size
      for (const rise of [1.02, 1.1])
        for (const side of [2 / 3, 0, -2 / 3])
          for (const up of [1.5, 2, 3])
            for (const reach of [2.2, 1.5, 2.6]) {
              const z = a.z - R * rise
              const foot = new V(cx + dx * (width / 2 + 2 * r), cy - (dy * height) / 2, z)
              const y = Y - dy * Math.max(0, H / 2 - up * r)
              through(z, X + dx * side * (W / 2 - r), y, reach, foot)
            }
    } else {
      // Approach the horizontal opening from the tray side of the strap.
      const [X, Y] = top.at,
        [W, H] = top.size
      const bed = rail.at[2] - rail.depth / 2
      for (const z of [bed, a.z - 1.35 * R, a.z - 1.05 * R])
        for (const side of [0.4, 0, -0.4])
          for (const up of [-0.6, 0, 0.6]) {
            const half = W / 2 - r
            const x = X + Math.max(-half, Math.min(half, b.x - X + side * (X - b.x)))
            through(z, x, Y + dy * up * (H / 2 - r), 1.05)
          }
    }
  }
}
