import type { RouteCandidate } from './routes.ts'
import type {
  RouteScene,
  Requests,
  RouteSpec,
  CheckRoute,
  SelectedRoutes,
  OfferPoints,
  RouteTools,
  ModelComponent,
  OutletBuilder,
  Triple,
} from './types.ts'
import type { Bounds } from './hardware.ts'
import { Box3, Ray, Vector3 } from 'three'

const vector = (a: number[]) => new Vector3(...a)
const triple = (a: unknown): a is Triple => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite)
const unitAxis = (v: Vector3) => v.toArray().some((x) => Math.abs(x) > 0.999999)

// A PSU with a row of equivalent CPU outlets can face a fan bank. Keep
// the usual order when the first outlet allows a quarter turn. Otherwise
// maximise space at the first bend among free, like-for-like connectors.
export function preferClearOutlet(
  ports: ModelComponent[],
  count: number,
  outlet: OutletBuilder,
  target: Vector3,
  boxes: Bounds[],
  rule: { fromStraight: number; radius: number },
  radius: number,
) {
  if (count < 2 || !boxes.length) return
  const walls = boxes.map((b) => new Box3(vector(b.min), vector(b.max)))
  function room(p: ModelComponent) {
    const { at, axis, depth } = outlet(p)
    const aim = target.clone().sub(at).projectOnPlane(axis)
    if (aim.lengthSq() < radius * radius) return Infinity
    const turn = at
      .clone()
      .addScaledVector(axis, depth + rule.fromStraight + radius)
      .addScaledVector(aim.normalize(), radius)
    return Math.min(...walls.map((box) => box.distanceToPoint(turn)))
  }
  let best = room(ports[0]!),
    index = 0
  if (best >= rule.radius) return
  for (let i = 1; i < count; i++) {
    if (ports[i]!.size.some((x, j) => Math.abs(x - ports[0]!.size[j]!) > 0.05)) continue
    const gap = room(ports[i]!)
    if (gap > best) {
      best = gap
      index = i
    }
  }
  if (index) [ports[0], ports[index]] = [ports[index]!, ports[0]!]
}

// For perpendicular connectors, the cross product is the direction of
// travel along the board. Orient it towards the destination in any mount.
function axes(s: RouteSpec) {
  const { ta, tb, av, bv, minR } = s
  if (Math.abs(ta.dot(tb)) > 1e-5) return
  const along = tb.clone().cross(ta).normalize()
  const span = bv.clone().sub(av).dot(along)
  if (Math.abs(span) < 4 * minR) return
  if (span < 0) along.negate()
  return { along, span: Math.abs(span) }
}

function blockedTurn(s: RouteSpec, scene: RouteScene) {
  const frame = axes(s)
  if (!frame) return false
  const { av, ta, minR, h } = s
  const origin = av.clone().addScaledVector(ta, minR)
  const ray = new Ray(origin, frame.along)
  const hit = new Vector3()
  return scene.obstacles.some((b) => {
    const box = new Box3(vector(b.min), vector(b.max)).expandByScalar(h.radius)
    return (
      box.containsPoint(origin) || (ray.intersectBox(box, hit) && hit.distanceTo(origin) < frame.span / 2)
    )
  })
}

// A return can run past its own DC socket or a neighbouring plug. Include
// those occupied plug bodies throughout the solve, including refinement.
// An axis-aligned envelope is exact only for square-on socket frames.
export function reserveBank(requests: Requests, scene: RouteScene) {
  const board = requests.filter(
    (s): s is RouteSpec => s?.allowSlack === true && s.h.family === 'atx' && !!s.h.commonPlug,
  )
  if (board.length !== 2 || !board.some((s) => blockedTurn(s, scene))) return false
  for (const s of requests) {
    if (!s || !['eps', 'atx'].includes(s.h.family ?? '')) continue
    const p = s.h.plugs?.[0]
    if (
      !p ||
      !triple(p.at) ||
      !triple(p.axis) ||
      !triple(p.up) ||
      !Array.isArray(p.size) ||
      p.size.length !== 2 ||
      ![...p.size, p.depth].every((n) => Number.isFinite(n) && n > 0)
    )
      continue
    const z = vector(p.axis).normalize(),
      y = vector(p.up).normalize()
    if (!unitAxis(z) || !unitAxis(y) || Math.abs(z.dot(y)) > 1e-6) continue
    const x = y.clone().cross(z)
    const center = vector(p.at).addScaledVector(z, p.depth / 2)
    const size = new Vector3(
      ...[0, 1, 2].map(
        (i) =>
          p.size[0] * Math.abs(x.getComponent(i)) +
          p.size[1] * Math.abs(y.getComponent(i)) +
          p.depth * Math.abs(z.getComponent(i)),
      ),
    )
    const box = new Box3().setFromCenterAndSize(center, size)
    scene.obstacles.push({ label: s.h.id, min: box.min.toArray(), max: box.max.toArray(), outlet: s.h })
  }
  return true
}

// A right-angle IEC connector can sit almost directly above the case
// entry. Turn in the entry plane first, lifting across the divider only
// after the bend has returned to the plug's side of the supply.
export function inletReturns(s: RouteSpec, sample: (k: number, base: number) => number, submit: OfferPoints) {
  const { av, bv, ta, tb, minR: r } = s
  if (!s.allowSlack || Math.abs(ta.dot(tb)) > 1e-5) return
  const across = tb.clone().cross(ta).normalize()
  const delta = bv.clone().sub(av)
  if (delta.dot(across) < 0) across.negate()
  if (delta.dot(across) < 2 * r || Math.abs(delta.dot(ta)) > 2 * r || Math.abs(delta.dot(tb)) > 2 * r) return
  for (let i = 1; i <= 256; i++) {
    const first = av.clone().addScaledVector(ta, r * (3 + 4 * sample(i, 2)))
    const last = bv.clone().addScaledVector(tb, r * (3 + 5 * sample(i, 3)))
    const knee = av
      .clone()
      .addScaledVector(ta, -2 * r * sample(i, 5))
      .addScaledVector(tb, -r * (2 + 1.5 * sample(i, 7)))
      .addScaledVector(across, r * (0.8 * sample(i, 11) - 0.1))
    submit([av, first, knee, last, bv])
  }
}

// In a narrow aisle the ordinary quarter turn points into a fan or rail.
// Propose tangent polygons in the two outlet frames. These are search
// intervals in bend radii and angles, never installed waypoints. All arcs,
// straight departures, lengths, solids and pair clearances are still
// evaluated by the same solver that handles the unrestricted search.
export function bankReturns(s: RouteSpec, sample: (k: number, base: number) => number, submit: OfferPoints) {
  const { av, bv, ta, tb, h, minR: r } = s
  if (!s.allowSlack || !['atx', 'eps'].includes(h.family ?? '')) return
  const frame = axes(s)
  if (!frame) return
  const { along, span } = frame
  if (h.family === 'eps') {
    if (bv.clone().sub(av).dot(ta) > -r) return
    // Turn back across the top of the board after clearing its heatsink.
    for (let i = 1; i <= 1024; i++) {
      const start = av.clone().addScaledVector(ta, r * (1.25 + sample(i, 2) / 2))
      const end = bv.clone().addScaledVector(tb, r * (1 + sample(i, 3) / 4))
      const turn = end
        .clone()
        .addScaledVector(ta, r * (2.5 + sample(i, 5) / 4))
        .addScaledVector(along, (r * (sample(i, 7) - 0.5)) / 2)
      const pass = av
        .clone()
        .addScaledVector(along, span * (0.3 + sample(i, 11) * 0.2))
        .addScaledVector(ta, (r * sample(i, 13)) / 3)
        .addScaledVector(tb, r * (0.85 + sample(i, 17) / 2))
      submit([av, start, pass, turn, end, bv])
    }
    return
  }
  if (!h.commonPlug || !triple(h.commonPlug.at)) return
  // Loop the far tail away from the board. Roll the near one into the
  // depth of the aisle. The two distinct planes avoid a crossover where
  // the halves meet the shared housing.
  const outer = bv.clone().sub(vector(h.commonPlug.at)).dot(along) > 0
  const rad = Math.PI / 180
  for (let i = 1; i <= 1024; i++) {
    const roll = rad * (outer ? 210 + 15 * sample(i, 2) : 255 + 30 * sample(i, 2))
    const sweep = rad * (outer ? 130 + 20 * sample(i, 3) : 115 + 30 * sample(i, 3))
    const next = ta
      .clone()
      .multiplyScalar(Math.cos(sweep))
      .addScaledVector(along, Math.sin(sweep) * Math.cos(roll))
      .addScaledVector(tb, Math.sin(sweep) * Math.sin(roll))
    // Each circular fillet consumes R*tan(angle/2) on both tangents.
    const trim = Math.tan(sweep / 2)
    const leave = outer ? 0.1 + 0.15 * sample(i, 5) : sample(i, 5) ** 2 / 4
    const start = av.clone().addScaledVector(ta, r * (trim + leave))
    const end = bv.clone().addScaledVector(tb, r * (1 + sample(i, 7) * (outer ? 0.15 : 0.125)))
    const run = outer ? 0.5 + 0.5 * sample(i, 11) : 0.75 * sample(i, 11)
    const turn = start.clone().addScaledVector(next, r * (trim + Math.tan(next.angleTo(along) / 2) + run))
    const side = outer ? (sample(i, 17) - 0.5) * 0.2 * r : (sample(i, 17) / 2 - 2.5) * h.radius
    const pass = end
      .clone()
      .addScaledVector(along, -r * (1.5 + sample(i, 13) * (outer ? 1.25 : 0.5)))
      .addScaledVector(ta, side)
    submit([av, start, turn, pass, end, bv])
  }
}

// Offset a modular feed across the outlet bank before returning behind the
// tray. Both straight departures, the bend limit, and all existing leads
// are fixed. This search never replaces a route which already fits.
export function bridgeBank(
  s: RouteSpec,
  scene: RouteScene,
  check: CheckRoute,
  selected: SelectedRoutes,
  { clearanceTest, longestConductor, rearTravel }: RouteTools,
) {
  const { h, av, bv, ta, tb, minR: r, allowSlack } = s
  const tray = scene.tray
  if (
    !tray ||
    !allowSlack ||
    h.kind !== 'wire' ||
    !h.psuPort ||
    !h.cores ||
    h.bundle ||
    h.module ||
    h.joint ||
    Math.abs(ta.x) < 0.999999 ||
    Math.abs(tb.y) < 0.999999 ||
    !(bv.z < tray.plane && av.z > tray.plane) ||
    (av.y - bv.y) * tb.y < 4 * r
  )
    return
  const locked = [...selected.values()]
  const approach = bv.clone().addScaledVector(tb, 2 * r)
  let best: RouteCandidate | undefined
  for (const lead of [1.25, 1.5, 1.75, 2]) {
    const first = av.clone().addScaledVector(ta, r * lead)
    for (const reach of [1, 1.25, 1.5, 1.75])
      for (const offset of [0.75, 1, 1.25])
        for (const crossing of [0.25, 0.5])
          for (const rise of [-0.25, 0, 0.25]) {
            const bend = first
              .clone()
              .addScaledVector(ta, r * reach)
              .addScaledVector(tb, r * offset)
            const mid = bend.clone().setZ(av.z + (bv.z - av.z) * crossing)
            const rear = first
              .clone()
              .addScaledVector(tb, r * rise)
              .setZ(bv.z)
            const c = check(s, [av, first, bend, mid, rear, approach, bv])
            if (
              !c ||
              (best && c.score >= best.score) ||
              locked.some((o) => !clearanceTest(c.segments, o.segments))
            )
              continue
            c.longest = longestConductor(c.path, h)
            if (c.longest == null || !Number.isFinite(c.longest) || c.longest > h.length + 1e-6) continue
            c.backRun = rearTravel(c.segments, tray.plane)
            best = c
          }
  }
  return best
}
