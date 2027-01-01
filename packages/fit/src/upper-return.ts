import type { CableTray, RouteSpec, Requests, StopAtPath } from './types.ts'
// A tray-fed EPS harness can be too short to fold a straight plug over
// the upper rim. A keyed side exit can finish that turn behind the board.
// Build both shoulders from the mounted socket frames and the nearest
// opening. The caller checks all fillets, plug bodies and individual cores.
import { Vector3 } from 'three'
export function upperReturn(s: RouteSpec, tray: CableTray, outlets: Requests, visit: StopAtPath) {
  const { av, bv, ta, tb, h, minR: r } = s
  const rise = Math.sign(bv.y - av.y)
  if (tb.y * rise < 0.99999 || Math.abs(ta.x) < 0.99999 || Math.abs(av.y - bv.y) < r * 6) return
  const wire = h.radius
  const window = tray.windows
    .filter(
      ({ at, size, axis }) =>
        axis === 2 &&
        Math.abs(bv.x - at[0]) + wire <= size[0] / 2 &&
        Math.abs(bv.y - at[1]) < r * 2 &&
        Math.abs(at[2] - tray.plane) < size[2],
    )
    .sort((a, b) => Math.abs(bv.y - a.at[1]) - Math.abs(bv.y - b.at[1]))[0]
  if (!window) return
  const rim = window.at[1] + (rise * window.size[1]) / 2
  const channel = tray.channel
  if (!channel) return
  const room = channel.depth / 2 - wire
  if (room < 0 || channel.at[2] >= tray.plane) return
  const edge = tray.windows
    .filter((p) => p.axis === 1 && (p.at[1] - av.y) * rise > 0)
    .reduce((v, p) => Math.min(v, (p.at[1] - av.y) * rise), r * 2.7)
  const travel = Math.sign(bv.x - av.x) || -ta.x
  // Sweep past the adjacent occupied modular row before entering the
  // cable channel. A single diagonal would run through that row's wires.
  const crossings = outlets
    .filter(
      (p): p is RouteSpec =>
        p?.h.plugs?.length === 2 &&
        Math.abs(p.a.y - s.a.y) < edge &&
        p.ta.dot(ta) > 0.999 &&
        Math.abs(p.a.x - s.a.x) < r &&
        (p.a.y - s.a.y) * rise > wire &&
        p.a.z < av.z &&
        p.a.z > channel.at[2],
    )
    .sort((a, b) => a.a.z - b.a.z)
  const other = crossings[0]
  const shifts = other ? [0.76, -0.23, 0.8, -0.9] : []
  for (const beyond of [2.43, 2.7, 2.2]) {
    const y = rise * Math.max(rise * bv.y + 1.004 * r, rise * rim + wire * beyond)
    for (const depth of [1.58, 1.15, 0.69, 0]) {
      const z = channel.at[2] - depth * room
      if (bv.z - z < 2 * r) continue
      const end = [new Vector3(bv.x, y, z), new Vector3(bv.x, y, bv.z), bv]
      for (const cross of [-0.99, 0.9, 0, 0.45, -1.22]) {
        const shoulder = new Vector3(av.x + travel * cross * r, av.y + rise * (edge - wire * 0.4), z)
        for (const lead of [1.16, 1.35, 1.03]) {
          const start = av.clone().addScaledVector(ta, r * lead)
          if (other)
            for (const shift of shifts)
              for (const flank of [0.94, 0, 0.45])
                for (const pad of [1.7, 1.64, 2.2]) {
                  const lane = new Vector3(
                    av.x + ta.x * flank * r,
                    other.a.y + rise * (wire + other.h.radius) * pad,
                    other.a.z + shift * r,
                  )
                  if (visit([av, start, lane, shoulder, ...end])) return
                }
          if (visit([av, start, shoulder, ...end])) return
        }
      }
    }
  }
}

/** A powered accessory behind the tray may share the EPS bundle's bend.
 * Try a second lane from the modular bank to the accessory, leaving the
 * narrowest section clear. All bends and solids are checked by the caller. */
export function accessoryReturn(s: RouteSpec, tray: CableTray, visit: StopAtPath) {
  const { av, bv, ta, tb, minR: r, h } = s
  const c = tray.channel
  if (
    h.family !== 'sata' ||
    !h.chassisCircuit ||
    Math.abs(ta.x) < 0.99999 ||
    Math.abs(tb.y) < 0.99999 ||
    bv.z >= tray.plane ||
    av.z <= tray.plane ||
    !c ||
    c.axis !== 0 ||
    (av.y - bv.y) * tb.y < 4 * r
  )
    return
  for (const distance of [6.2, 4.3, 5, 4, 3]) {
    const x = av.x + ta.x * distance * r
    if (Math.abs(x - c.at[0]) > c.size[0] / 2 - h.radius) continue
    for (const depth of [1, 0, -1]) {
      const z = c.at[2] + depth * Math.max(0, c.depth / 2 - h.radius) * 0.7
      for (const run of [2.6, 4, 6]) {
        const y = bv.y + tb.y * r * run
        const start = av.clone().addScaledVector(ta, r * distance * 0.91)
        if (visit([av, start, new Vector3(x, av.y, z), new Vector3(x, y, z), new Vector3(bv.x, y, bv.z), bv]))
          return
      }
    }
  }
}
export function headerReturn(s: RouteSpec, tray: CableTray, visit: StopAtPath) {
  const { av, bv, ta, tb, minR: r, h } = s
  if (!h.control || ta.z < 0.99999 || tb.z < 0.99999 || av.z < tray.plane || Math.abs(av.x - bv.x) < 3 * r)
    return

  for (const extension of [1.43, 1.6, 1.25, 2, 2.5, 3.5]) {
    const z = Math.max(bv.z, av.z) + r * extension
    for (const fraction of [0.93, 1, 0.78, 1.15, 1.33]) {
      const y = bv.y + (av.y - bv.y) * fraction

      if (visit([av, new Vector3(av.x, av.y, z), new Vector3(bv.x, y, z), new Vector3(bv.x, bv.y, z), bv]))
        return
    }
  }
}
