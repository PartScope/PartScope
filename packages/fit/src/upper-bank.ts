import { Vector3 as V } from 'three'
import type {
  CableTray,
  Requests,
  RouteSpec,
  OfferPoints,
  SelectedRoutes,
  RouteBank,
  RouteScene,
  BankTools,
  RouteCandidate,
  CandidateBank,
  WireGate,
} from './types.ts'
import { plugCorner, fitWireGroup } from './wire-group.ts'
import { sideFeedGeometry } from './side-bank.ts'

// A broad horizontal opening over a wide board can serve several circuits.
// Use the actual aperture, centre strap, plug poses and wire radii. These are
// search seeds only; every bend, wall, core length and pair is checked later.
export function bankGeometry(tray: CableTray, requests: Requests) {
  if (!tray?.channels?.length || !tray.windows?.length) return
  const feeds = requests.filter((s): s is RouteSpec => !!s?.h.chassisCircuit && s.ta.y < -0.99)
  if (!feeds.length) return
  const centre = feeds.reduce((x, s) => x + s.av.x, 0) / feeds.length
  const byFeed = (a: WireGate, b: WireGate) => Math.abs(a.at[0] - centre) - Math.abs(b.at[0] - centre)
  const strap = tray.channels.filter((c) => c.axis === 1 && c.size[1] > c.size[0]).sort(byFeed)[0]
  if (!strap || !strap.depth) return
  const gates = tray.windows.filter((w) => w.axis === 2 && w.size[0] >= 2 * w.size[1])
  const top = gates.filter((w) => w.at[1] > Math.max(...feeds.map((s) => s.av.y))).sort(byFeed)[0]
  if (!top) return
  const [X, Y, Z] = top.at,
    [W, H] = top.size
  const [cx, cy, cz] = strap.at,
    [, height] = strap.size
  const bed = cz - strap.depth / 2
  const bottom = gates.filter((w) => w.at[1] < cy - height / 3)
  return (s: RouteSpec, accept: OfferPoints) => {
    const { av: a, bv: b, ta, tb, h, minR: R } = s
    const r = h.radius
    if (!s.allowSlack || h.kind !== 'wire' || h.joint || h.module) return
    if (h.owner === 'cooler' && h.family === 'pwm' && h.nativeLength && ta.x > 0.999 && tb.z > 0.999) {
      // Keep short native fan leads near the header while the trunk passes.
      const neckA = a.clone().addScaledVector(ta, 1.5 * R)
      const neckB = b.clone().addScaledVector(tb, 1.1 * R)
      for (const t of [0.75, 0.5, 0.25]) {
        const mid = a
          .clone()
          .lerp(b, 2 / 3)
          .setY(a.y + t * (b.y - a.y))
          .setZ(a.z + 0.55 * (b.z - a.z))
        accept([a, neckA, mid, neckB, b])
      }
    } else if (
      ta.x > 0.999 &&
      a.y < cy - height / 2 &&
      tb.z > 0.999 &&
      ['eps', 'atx'].includes(h.family ?? '')
    ) {
      // Split the supply into inside, centre and outside tracks in plug order.
      const inner = h.family === 'eps'
      const outer =
        !inner &&
        h.bundle &&
        requests.some((q) => q && q.h.family === h.family && q.h.bundle === h.bundle && q.av.z < a.z)
      for (const step of [0, 1, -1]) {
        const z = bed + r * ((outer ? 1.4 : 0.9) + step * 0.1)
        const lane = a.x + R * (inner ? 1 : outer ? 3.4 : 0.9)
        const foot = new V(lane, a.y + R * (inner ? -0.6 : outer ? 0.5 : 0), z)
        const start = plugCorner(a, ta, foot, R * (outer ? 1.2 : 1.04))
        if (!start) continue
        const spine =
          inner || outer ? [] : [foot.clone().setY(cy - 2 * r), new V(cx - 0.75 * r, cy + height / 5, z)]
        const sx = outer ? 0.3 : 1
        const sy = inner ? 0.05 : outer ? -0.55 : -0.4
        const x = X + (inner ? -0.3 * W : outer ? W / 2 - 1.75 * r : -0.35 * r)
        const y = Y + (inner || outer ? H / 4 : 0.38 * H)
        const pass = (depth: number) => new V(x + sx * (depth - Z), y + sy * (depth - Z), depth)
        const over = pass(b.z + R * (inner ? 1.6 : outer ? -0.05 : 0.9))
        const end = plugCorner(b, tb, over, R * (inner ? 1.01 : 1.03))
        if (end) accept([a, start, foot, ...spine, pass(z), over, end, b])
      }
    } else if (ta.x > 0.999 && tb.y < -0.999 && b.z < Z && a.y < cy - height / 2) {
      const x = a.x + R * 4
      accept([
        a,
        a.clone().setX(x),
        new V(x - 1.25 * R, a.y - r / 2, Z - 2 * r),
        b.clone().setY(b.y - 1.25 * R),
        b,
      ])
    } else if (h.chassisCircuit && ta.y < -0.999 && a.z < Z) {
      if (b.y > cy && tb.z > 0.999) {
        // A downward-facing feed reverses before entering the upper window.
        const z = Z - 2.5 * r
        accept([
          a,
          a.clone().setY(a.y - 2.8 * R),
          new V(a.x - 2.4 * R, a.y - R / 2, z),
          new V(X - R, Y + H / 3, z),
          new V(X + W / 3, Y - (2 * H) / 3, b.z + 2.2 * R),
          b.clone().setZ(b.z + R),
          b,
        ])
      } else if (bottom.length && b.y < cy) {
        const low = [...bottom].sort((p, q) => Math.abs(p.at[0] - b.x) - Math.abs(q.at[0] - b.x))[0]!
        const [lx, ly, lz] = low.at,
          [lw, lh] = low.size
        const side = tb.x > 0.999,
          left = b.x < cx - W
        const z = lz - (side ? 3 : left ? 5.4 : 3.25) * r
        const start = a.clone().setY(a.y - (side ? R / 4 : left ? 2.2 * R : R))
        const guide = new V(
          a.x + (side ? -0.2 : left ? 0.9 : -0.75) * R,
          cy + height * (side ? 0.35 : left ? 0.25 : 0.32),
          z,
        )
        if (side) {
          const x = lx + lw / 12,
            y = ly + lh / 4,
            far = b.x + 1.6 * R
          const back = new V(x, y, bed)
          const front = back.clone().setZ(b.z)
          accept([
            a,
            start,
            guide,
            guide.clone().setY(cy + height / 6),
            new V(x, cy - height / 4, z),
            back,
            front,
            front.clone().setX(far),
            b.clone().setX(far),
            b,
          ])
        } else if (tb.z > 0.999) {
          const back = new V(lx + lw * (left ? 0.28 : 0.2), ly + lh * (left ? 0.28 : 0.16), z)
          const front = back.clone().setZ(b.z + (left ? 1.55 : 1.25) * R)
          accept([a, start, guide, back, front, b.clone().setZ(front.z), b])
        }
      }
    }
  }
}

// Try a complete, strictly separated rear assignment. Failed trials never
// alter an existing route or turn a missing outlet into a working connection.
export function routeBank(
  selected: SelectedRoutes,
  candidates: RouteBank[],
  requests: Requests,
  scene: RouteScene,
  blocked: Map<number, string>,
  tools: BankTools,
) {
  if (!scene.separateWires || blocked.size || !requests.every((s): s is RouteSpec => !!s)) return
  const { tray } = scene
  if (!tray) return
  const supply = (s: RouteSpec) => s.h.kind === 'wire' && ['atx', 'eps'].includes(s.h.family ?? '')
  if (!requests.some((s, i) => supply(s) && !selected.has(i))) return
  const sample = sideFeedGeometry(tray, requests) || bankGeometry(tray, requests)
  if (!sample) return
  const { check, rearTravel } = tools
  const list: CandidateBank = new Map()
  for (const [i, s] of requests.entries()) {
    const current = selected.get(i)
    const choices: RouteCandidate[] = []
    const add = (c?: RouteCandidate | null) => {
      if (!c || c.spec !== s || choices.includes(c)) return
      if (
        s.h.nativeLength &&
        s.h.owner === 'cooler' &&
        c.path.length + (s.h.plugs?.[0]?.depth || 0) > s.h.nativeLength
      )
        return
      const back = rearTravel(c.segments, tray.plane)
      if (supply(s) && back < 0.6 * Math.abs(s.av.y - s.bv.y)) return
      if (current?.backRun && !back) return
      choices.push(c)
    }
    sample(s, (points) => add(check(s, points)))
    if (current && !s.h.fixed) add(current)
    if (s.h.kind === 'wire' && !s.h.joint && !s.h.module) {
      for (const c of candidates[i]!.choices) {
        add(c)
        if (choices.length >= 48) break
      }
    }
    if (current && s.h.fixed) add(current)
    if (!choices.length) return
    list.set(i, choices)
  }
  fitWireGroup(selected, list, requests, scene, tools)
}
