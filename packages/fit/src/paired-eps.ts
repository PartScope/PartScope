import { Vector3 as V } from 'three'
import type {
  RouteSpec,
  WireGate,
  OfferPoints,
  RouteCandidate,
  CableTray,
  BankTools,
  SelectedRoutes,
  RouteBank,
  Requests,
  RouteScene,
  CandidateBank,
} from './types.ts'
import { plugCorner, fitWireGroup } from './wire-group.ts'

// Route paired EPS leads above and below the GPU cable's straight boot.
// Seed the change of direction from the boot, the shroud and the upper
// tray window. Only a complete, certified separation is eligible.
function paths(
  s: RouteSpec,
  gpu: RouteSpec,
  gate: WireGate,
  floor: WireGate,
  high: boolean,
  accept: OfferPoints,
) {
  const { av: a, bv: b, ta, tb, minR: R, h } = s
  const { av: g } = gpu,
    r = h.radius
  const [x, y, z] = gate.at,
    [w] = gate.size
  // Split the boot throat vertically, then stagger the two rear elbows.
  // These dimensionless offsets are search seeds, never clearance waivers.
  const turn = new V(
    g.x + (high ? 0.6 : 1.85) * r,
    high ? g.y + R / 2 : g.y - ((g.y - a.y) * 3) / 8,
    g.z + (high ? 0.6 : -2.5) * r,
  )
  const aim = plugCorner(a, ta, turn, R * 1.00001)
  if (!aim) return
  const back = new V(high ? g.x - 0.75 * r : gpu.a.x + 0.5 * r, floor.at[1] - 0.32 * R, z - 0.79 * R)
  const rise = new V(
    x + w / 2 - (high ? 2 * r : 1.1 * R),
    y - (high ? 0.75 : 1) * r,
    z - (high ? 0.58 : 0.7) * R,
  )
  const crown = new V(
    b.x + 2 * R - (high ? 0.25 : 0.5) * r,
    y - (high ? 0.4 : 1 / 3) * r,
    b.z + R + (high ? 0.1 : 0.5) * r,
  )
  const end = plugCorner(b, tb, crown, R * 1.00001)
  if (end) accept([a, aim, turn, back, rise, crown, end, b])
}

function dress(c: RouteCandidate, gate: WireGate, tray: CableTray, tools: BankTools) {
  const { h } = c.spec
  const { longestConductor, rearTravel, crossedSections } = tools
  const first = c.path.pieces[0],
    right = Math.PI / 2
  const tries =
    c.path.length > 460 && h.budget && h.cores === 8
      ? [null, [right, right], [-right, -right], [right, 0.75 * right], [-right, -0.75 * right]]
      : [null]
  // A free span may turn as in cable-relief. Never move a connector or
  // count an eye unless every original conductor traverses both faces.
  if (!first) return
  let best = h.length,
    roll: null | number[] | undefined,
    found = false
  for (const value of tries) {
    if (value) first.roll = value
    const measured = longestConductor(c.path, h)
    if (
      measured == null ||
      !Number.isFinite(measured) ||
      measured > best ||
      !crossedSections(c, tray).some((x) => x.id === gate.id && x.count === h.cores)
    )
      continue
    best = measured
    roll = value
    found = true
  }
  if (roll) first.roll = roll
  else delete first.roll
  if (!found) return
  c.longest = best
  c.backRun = rearTravel(c.segments, tray.plane)
  return c
}

export function routePairedEPS(
  selected: SelectedRoutes,
  candidates: RouteBank[],
  requests: Requests,
  scene: RouteScene,
  blocked: Map<number, string>,
  tools: BankTools,
) {
  const { tray } = scene
  if (
    !scene.separateWires ||
    !tray?.windows?.length ||
    blocked.size ||
    requests.length === selected.size ||
    !requests.every((s): s is RouteSpec => !!s)
  )
    return
  const pair = requests.flatMap((s, i) =>
    s.h.kind === 'wire' &&
    s.h.family === 'eps' &&
    s.h.cores === 8 &&
    s.allowSlack &&
    !s.h.bundle &&
    !s.h.joint &&
    !s.h.module &&
    (s.h.budget ?? 0) > 0 &&
    s.ta.x > 0.999 &&
    s.tb.z > 0.999
      ? [i]
      : [],
  )
  if (pair.length !== 2 || requests.some((s, i) => !selected.has(i) && !pair.includes(i))) return
  pair.sort((i, j) => requests[i]!.av.z - requests[j]!.av.z)
  const [inner, outer] = pair.map((i) => requests[i]!)
  if (!inner || !outer) return
  const gpu = requests.find(
    (s) =>
      s.h.kind === 'wire' &&
      s.h.family === 'gpu' &&
      s.ta.x > 0.999 &&
      s.av.z < inner.av.z &&
      s.av.y > inner.av.y &&
      pair.every((i) => Math.abs(s.a.x - requests[i]!.a.x) < s.minR),
  )
  if (!gpu) return
  const nearest = (axis: number, predicate: (w: WireGate) => boolean, target: number) =>
    tray.windows
      .filter((g) => g.axis === axis && g.at && g.size && predicate(g))
      .sort((a, b) => Math.abs(a.at[0] - target) - Math.abs(b.at[0] - target))[0]
  const gate = nearest(
    2,
    (g) => !!g.gate && g.at[1] > Math.max(inner.bv.y, outer.bv.y) && g.size[0] > g.size[1],
    (inner.bv.x + outer.bv.x) / 2,
  )
  const floor = nearest(1, (g) => g.at[1] > gpu.av.y && g.at[1] < inner.bv.y, gpu.av.x)
  if (!gate || !floor) return
  const { check, clearanceTest, rearTravel } = tools
  const clear = (a: RouteCandidate, b: RouteCandidate) => clearanceTest(a.segments, b.segments)
  const banks: CandidateBank = new Map()
  for (const i of pair) {
    const s = requests[i]!,
      list: RouteCandidate[] = []
    paths(s, gpu, gate, floor, s === outer, (points) => {
      const c = check(s, points)
      if (c && dress(c, gate, tray, tools)) list.push(c)
    })
    if (!list.length) return
    banks.set(i, list)
  }
  // Keep all cooling loops, power leads and unrelated headers exactly in
  // place. Reconsider only the hub return and any obstructing hub lead.
  for (const [i, c] of selected) {
    if (banks.has(i)) continue
    const s = requests[i]!
    if (
      !s.allowSlack ||
      s.h.kind !== 'wire' ||
      s.h.owner !== 'chassis' ||
      !s.h.hub ||
      s.h.factoryHarness ||
      s.h.family !== 'pwm' ||
      s.h.joint ||
      s.h.module ||
      s.h.bundle ||
      (!s.h.control && pair.every((j) => banks.get(j)!.every((q) => clear(q, c))))
    ) {
      continue
    }
    const extra = candidates[i]!.choices.filter((q) => q.spec === s && q.path.length <= s.h.length)
    const run = (q: RouteCandidate) => rearTravel(q.segments, tray.plane)
    extra.sort((a, b) => (s.h.control ? run(b) - run(a) : b.clearance - a.clearance || a.score - b.score))
    banks.set(i, [...extra, c])
  }
  fitWireGroup(selected, banks, requests, scene, tools)
}
