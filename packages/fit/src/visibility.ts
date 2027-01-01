import type {
  Capsule,
  RouteSpec,
  CableTray,
  OfferPoints,
  WireGate,
  RouteScene,
  RouteCandidate,
  SelectedRoutes,
  RouteBank,
  DressTools,
  RouteTools,
  SectionTools,
  Requests,
  Pair,
} from './types.ts'
import type { Vector3 } from 'three'
import { cardReturns } from './card-returns.ts'
// Compare the side projection of validated sweeps. Clip at the installed
// board plane (including the sleeve), so a token dip into the tray cannot
// make a long run across the component side count as hidden.
export function exposure(segments: Capsule[], plane: number) {
  let visible = 0,
    projected = 0
  for (const { a, b, r, s, t } of segments) {
    const hi = Math.max(a.z, b.z) + r - plane,
      lo = Math.min(a.z, b.z) + r - plane
    if (hi <= 0) continue
    const front = lo >= 0 ? 1 : hi / (hi - lo)
    visible += front * (t - s)
    projected += front * Math.hypot(a.x - b.x, a.y - b.y)
  }
  return { visible, projected }
}

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(x, a))

// Look for a drop from the panel rim into a rear spine and a separate
// return near the header. Both tray faces, bend radii and surrounding
// hardware remain solid. Other connector orientations retain the full bank
// of independently generated paths.
function dropRoutes(s: RouteSpec, tray: CableTray, offer: OfferPoints) {
  const {
    av,
    bv,
    ta,
    tb,
    minR: r,
    h: { radius: d },
  } = s
  if (tb.z < 0.999999 || Math.abs(ta.y) < 0.999999 || av.z < tray.plane || (bv.y - av.y) * ta.y < 6 * r)
    return
  const sign = Math.sign(ta.y)
  const p = (x: number, y: number, z: number) => av.clone().set(x, y, z)
  const gates = [...tray.windows, ...(tray.passages || [])]
    .filter((w) => w.axis === 2 && w.gate)
    .flatMap((w) => (w.gate ? [w.gate] : []))
    .filter((g) => Math.min(g.size[0], g.size[1]) > 2 * d)
  const range = (g: WireGate, axis: 0 | 1) => g.size[axis] / 2 - d
  const distance = (g: WireGate, x: number, y: number) =>
    Math.hypot(
      Math.max(0, Math.abs(g.at[0] - x) - range(g, 0)),
      Math.max(0, Math.abs(g.at[1] - y) - range(g, 1)),
    )
  const exits = gates
    .slice()
    .sort((a, b) => distance(a, bv.x, bv.y) - distance(b, bv.x, bv.y))
    .slice(0, 3)
  for (const rail of tray.channels
    .filter((c) => c.axis === 1 && Math.min(c.depth, c.size[0]) > 2 * d)
    .slice(0, 4)) {
    const [cx, , cz] = rail.at
    const entries = gates
      .filter(
        (g) =>
          (g.at[1] - av.y) * sign > r &&
          (bv.y - g.at[1]) * sign > 3 * r &&
          Math.abs(g.at[0] - cx) < range(g, 0) + range(rail, 0),
      )
      .sort((a, b) => distance(a, cx, av.y) - distance(b, cx, av.y))
    for (const entry of entries.slice(0, 2)) {
      const left = Math.max(cx - range(rail, 0), entry.at[0] - range(entry, 0))
      const right = Math.min(cx + range(rail, 0), entry.at[0] + range(entry, 0))
      for (let k = 0; k < 16; k++) {
        const x = left + (right - left) * [0.5, 0.68, 0.22, 0.88, 0.38, 0.78, 0.12, 0.6][k % 8]!
        const z =
          cz +
          (rail.depth / 2 - d) * [0, -0.85, 0.8, -0.4, 0.42, -0.72, 0.65, 0][(k + Math.floor(k / 8) * 3) % 8]!
        const y = entry.at[1] - sign * range(entry, 1) * [0.58, 0, 0.84, 0.28][k % 4]!
        const lead = clamp(
          (y - av.y) * sign * [0.68, 0.86, 0.52, 0.75][(k + Math.floor(k / 8)) % 4]!,
          r,
          Math.abs(y - av.y),
        )
        const inlet = [av, av.clone().addScaledVector(ta, lead), p(x, y, z)]
        for (const out of exits) {
          if (out === entry) continue
          const [ox, oy] = out.at,
            dx = range(out, 0),
            dy = range(out, 1)
          if ((oy - y) * sign + dy < 2 * r) continue
          const nearY = clamp(bv.y, oy - dy, oy + dy)
          const nearX = clamp(bv.x, ox - dx, ox + dx)
          const targets: Pair[] = [
            [nearX, nearY],
            [ox, oy],
            [ox + dx * 0.8, oy - dy * 0.9],
            [ox - dx * 0.8, oy + dy * 0.9],
            [ox + dx * 0.8, oy + dy * 0.9],
            [ox - dx * 0.8, oy - dy * 0.9],
          ]
          for (const [u, v] of targets) {
            if (Math.abs(u - x) < 2 * r || Math.abs(v - y) < 2 * r || Math.hypot(bv.x - u, bv.y - v) < 2 * r)
              continue
            for (const height of [1.3, 2.2, 4.4]) {
              const top = bv.z + r * height
              offer([...inlet, p(x, v, z), p(u, v, z), p(u, v, top), p(bv.x, bv.y, top), bv])
            }
          }
          // A card may cover a horizontal return. Try going under its
          // backplate first, then turn in the board-edge gap. Retain a
          // service loop when two consecutive right angles cannot fit.
          if (dx <= dy || Math.abs(oy - bv.y) < 2 * r || Math.abs(oy - bv.y) > 7 * r) continue
          const shelf = tray.plane + d * 1.6
          if (shelf - z < 2 * r) continue
          for (const side of [-1, 1]) {
            const u = bv.x + side * (r - d * 0.8)
            if (Math.abs(u - ox) > dx || Math.abs(u - x) < 2 * r) continue
            const v = bv.y + Math.sign(oy - bv.y) * d * 0.25
            const bend = bv.x - side * (2 * r + d * 0.25)
            for (const rise of [3.8, 4.75]) {
              const top = bv.z + rise * r
              offer([
                ...inlet,
                p(x, oy, z),
                p(u, oy, z),
                p(u, oy, shelf),
                p(u, v, shelf),
                p(u, v, top),
                p(bend, bv.y - Math.sign(oy - bv.y) * d, top),
                p(bv.x, bv.y, bv.z + 1.65 * r),
                bv,
              ])
            }
          }
        }
      }
    }
  }
}

// When an inward-facing switch and a board header straddle the supply,
// try returning behind the PSU and up its near edge. Work in the existing
// tray frame. An occupied rear gap or a short lead simply rejects the
// candidate through the same swept-volume checks as every other route.
export function supplyReturn(s: RouteSpec, scene: RouteScene, offer: OfferPoints) {
  const { av, bv, ta, tb, minR: r, h } = s
  if (h.owner !== 'chassis' || !h.chassisCircuit || ta.z > -0.99999 || tb.z < 0.99999) return
  const supply = scene.obstacles.find((item) => item.host === 'psu')
  if (!supply || !scene.tray) return
  const { min, max } = supply
  const back = Math.min(min[2], scene.tray.plane) - h.radius
  if (av.z < back + r || bv.z < back) return
  for (const i of [0, 1] as const) {
    const sign = Math.sign(av.getComponent(i) - bv.getComponent(i))
    const near = sign > 0 ? min[i] : max[i]
    const far = sign > 0 ? max[i] : min[i]
    if ((av.getComponent(i) - far) * sign < h.radius) continue
    const gap = (near - bv.getComponent(i)) * sign - h.radius
    if (gap <= 0) continue
    const j = 1 - i
    const lateral = Math.sign(av.getComponent(j) - bv.getComponent(j)) || 1
    for (const depth of [0.25 * h.radius, 0.6 * r, 1.2 * r, 2 * r]) {
      const z = back - depth
      if (scene.bounds && z - h.radius < scene.bounds.min[2]) continue
      const start = av.clone().setZ(z)
      for (const offset of [0.8, 0.55, 0.97, 0.28]) {
        const x = bv.getComponent(i) + gap * sign * offset
        for (const side of [0, 1.6, -1.6, 2.2, -2.2]) {
          const y = bv.getComponent(j) + lateral * side * r
          const bend = bv.clone().setComponent(i, x).setComponent(j, y).setZ(z)
          for (const rise of [r, 1.6 * r]) {
            const end = bv.clone().addScaledVector(tb, rise)
            offer([av, start, bend, bend.clone().setZ(end.z), end, bv])
          }
        }
      }
    }
  }
}

function cost(c: RouteCandidate, plane: number) {
  const { visible, projected } = exposure(c.segments, plane)
  return projected + 0.45 * visible + 0.055 * c.path.length
}

// Keep a complete, collision-free assignment as the incumbent. Changing
// an early lead alone can otherwise block the best return for its peers.
export function dressPanel(
  selected: SelectedRoutes,
  candidates: RouteBank[],
  scene: RouteScene,
  { check, clearanceTest, rearTravel, longestConductor }: DressTools,
) {
  const tray = scene.tray
  if (!tray?.channels?.length || !tray.windows?.length) return
  type Scored = { c: RouteCandidate; score: number }
  const banks: { id: number; old: RouteCandidate; base: number; gain: number; options: Scored[] }[] = [],
    locked: RouteCandidate[] = []
  for (const [id, old] of selected) {
    const { allowSlack, h } = old.spec
    if (
      allowSlack &&
      !h.hub &&
      !h.module &&
      !h.joint &&
      !h.bundle &&
      ((h.family === 'gpu' && !h.deviceGuide && !old.spec.fitting?.elbow) ||
        (h.owner === 'chassis' && h.usage === 'chassis' && (h.chassisCircuit || h.family === 'pwm')))
    ) {
      banks.push({ id, old, gain: 0, options: [], base: cost(old, tray.plane) })
    } else locked.push(old)
  }
  if (!banks.length || banks.length > 16) return
  const clear = (c: RouteCandidate, q: RouteCandidate) => clearanceTest(c.segments, q.segments)
  for (const bank of banks) {
    const { old, id, base } = bank,
      s = old.spec
    const options: Scored[] = []
    const accept = (c?: RouteCandidate | null) => {
      if (!c || c === old || c.spec !== s || (old.guide && !c.guide)) return
      const score = cost(c, tray.plane)
      if (score > base + 2 * s.minR || locked.some((q) => !clear(c, q))) return
      // An arbitrary free candidate can briefly dip behind the tray near
      // the supply, then cross the full card on the display side. Do not
      // spend extra cable on it in place of a real service-channel return.
      if (s.h.family === 'gpu' && c.path.length > old.path.length) {
        const rear = rearTravel(c.segments, tray.plane)
        if (rear < Math.max(2 * s.minR, 0.24 * s.distance, old.backRun || 0)) return
      }
      if (s.h.budget && (longestConductor(c.path, s.h) ?? c.path.length) > s.h.budget) return
      options.push({ c, score })
    }
    for (const c of candidates[id]!.choices) accept(c)
    const offer = (points: Vector3[]) => accept(check(s, points))
    if (s.h.family !== 'gpu') {
      edgeRoutes(s, tray, offer)
      dropRoutes(s, tray, offer)
      if (!scene.separateWires) supplyReturn(s, scene, offer)
    }
    cardReturns(s, scene, offer)
    options.sort((a, b) => a.score - b.score)
    bank.options = [...options.slice(0, 36), { c: old, score: base }].sort((a, b) => a.score - b.score)
    bank.gain = base - bank.options[0]!.score
  }
  banks.sort((a, b) => b.gain - a.gain || a.id - b.id)
  let best = 0,
    choices: RouteCandidate[] | undefined,
    visited = 0
  const picked: RouteCandidate[] = []
  const search = (i: number, delta: number) => {
    if (i === banks.length) {
      if (delta < best - 1e-6) {
        best = delta
        choices = picked.slice()
      }
      return
    }
    const { base, options } = banks[i]!
    const bound = banks.slice(i + 1).reduce((a, b) => a - b.gain, delta - base)
    for (const { c, score } of options) {
      if (bound + score >= best - 1e-6 || ++visited > 12000) return
      if (!picked.every((q) => clear(c, q))) continue
      picked.push(c)
      search(i + 1, delta + score - base)
      picked.pop()
    }
  }
  search(0, 0)
  function applyChoices(list?: RouteCandidate[]) {
    if (!tray) return
    list?.forEach((c, i) => {
      if (c === banks[i]!.old) return
      c.backRun = rearTravel(c.segments, tray.plane)
      selected.set(banks[i]!.id, c)
    })
  }
  applyChoices(choices)
}

// A lead already in the service chamber can run directly behind the
// destination. Try the usable span of each real grommet including its
// ends. A flat riser can occupy most of an otherwise wide opening.
export function edgeRoutes(s: RouteSpec, tray: CableTray, offer: OfferPoints) {
  if (
    !tray?.windows ||
    !s?.allowSlack ||
    s.h.owner !== 'chassis' ||
    s.h.usage !== 'chassis' ||
    s.h.module ||
    s.h.hub ||
    s.h.joint ||
    s.h.bundle
  )
    return
  const {
    av,
    bv,
    ta,
    tb,
    minR: r,
    h: { radius: d },
  } = s
  if (av.z + d > tray.plane || bv.z < tray.plane || tb.z < 0.99999) return
  const p = (x: number, y: number, z: number) => av.clone().set(x, y, z)
  type Entry = WireGate & Required<Pick<WireGate, 'gate'>>
  const holes = tray.windows
    .concat(tray.passages || [])
    .filter((w): w is Entry => w.axis === 2 && !!w.gate && Math.min(...w.gate.size.slice(0, 2)) > 2 * d)
  const dist = (w: Entry) =>
    Math.hypot(
      ...w.gate.at
        .slice(0, 2)
        .map((v, i) => Math.max(0, Math.abs(v - bv.getComponent(i)) - w.gate.size[i]! / 2)),
    )
  for (const w of holes.sort((a, b) => dist(a) - dist(b)).slice(0, 3)) {
    const { at, size } = w.gate
    const major = size[0] > size[1] ? 0 : 1,
      other = major === 0 ? 1 : 0
    const span = size[major] / 2 - d,
      across = size[other] / 2 - d
    for (const delta of [0, -0.4, 0.4, -0.85, 0.85, -0.98, 0.98]) {
      const long = delta
        ? at[major] + span * delta
        : clamp(bv.getComponent(major), at[major] - span, at[major] + span)
      for (const n of [0, -0.77, 0.77]) {
        const short = at[other] + across * n
        const [x, y] = major ? [short, long] : [long, short]
        if (Math.hypot(x - bv.x, y - bv.y) < 2 * r) continue
        for (const t of [1.05, 1.7, 3]) {
          const lead = av.clone().addScaledVector(ta, t * r)
          for (const z of [
            tray.plane - 2.5 * r,
            Math.min(tray.plane - 2 * r, lead.z),
            tray.channel?.at?.[2] ?? tray.plane - 3 * r,
            ...(s.h.looseTail ? [tray.plane - 5 * r, tray.plane - 9 * r] : []),
          ]) {
            const enter = p(x, y, z)
            for (const rise of [1.05, 2, 3.4]) {
              const top = bv.z + rise * r
              const tail = [enter, p(x, y, top), p(bv.x, bv.y, top), bv]
              offer([av, lead, ...tail])
              if (s.h.looseTail && ta.z > 0.999) {
                const start = p(av.x, av.y, z)
                for (const peak of [bv.z + 1.08 * r, bv.z + 1.23 * r]) {
                  offer([av, start, enter, p(x, y, peak), p(x, bv.y, peak), p(bv.x, bv.y, peak), bv])
                  offer([av, start, enter, p(x, y, peak), p(bv.x, y, peak), p(bv.x, bv.y, peak), bv])
                }
              }
              offer([av, lead, p(x, lead.y, lead.z), ...tail])
            }
          }
        }
      }
    }
  }
}

// Split PSU plugs terminate in one 24-pin housing. Choose an opening
// only when every conductor of both branches clears the same aperture.
export function shareOpening(
  selected: SelectedRoutes,
  banks: RouteBank[],
  scene: RouteScene,
  { crossedSections, clearanceTest, longestConductor, rearTravel }: RouteTools & SectionTools,
) {
  const tray = scene.tray
  if (!tray?.windows?.length) return
  const groups = new Map<string, number[]>()
  for (const [i, c] of selected) {
    const { h } = c.spec
    if (!h.bundle || h.family !== 'atx') continue
    const ids = groups.get(h.bundle) || []
    ids.push(i)
    groups.set(h.bundle, ids)
  }
  for (const ids of groups.values()) {
    if (ids.length !== 2) continue
    const locked = [...selected].filter(([i]) => !ids.includes(i)).map(([, c]) => c)
    const windows = (c: RouteCandidate) =>
      crossedSections(c, tray)
        .filter((a) => a.kind === 'window')
        .map((a) => a.id)
    const [u, v] = ids.map((i) => windows(selected.get(i)!))
    if (!u || !v || u.some((x) => v.includes(x))) continue
    const choices = ids.map((i) => {
      const old = selected.get(i)!
      const list = [...new Set([old, ...banks[i]!.choices])].filter((c) => c.spec === old.spec)
      const found: { c: RouteCandidate; gates: (string | undefined)[]; score: number }[] = []
      for (const c of list.sort((a, b) => cost(a, tray.plane) - cost(b, tray.plane))) {
        if (found.length >= 16) break
        if (!locked.every((q) => clearanceTest(c.segments, q.segments))) continue
        const gates = windows(c)
        if (!gates.length) continue
        const { h } = c.spec
        if (h.budget && (longestConductor(c.path, h) || c.path.length) > h.length + 0.001) continue
        found.push({ c, gates, score: cost(c, tray.plane) })
      }
      return found
    })
    let best = Infinity
    for (const a of choices[0]!)
      for (const b of choices[1]!) {
        if (
          a.score + b.score >= best ||
          !a.gates.some((id) => b.gates.includes(id)) ||
          !clearanceTest(a.c.segments, b.c.segments)
        )
          continue
        best = a.score + b.score
        for (const [j, { c }] of [a, b].entries()) {
          c.backRun = rearTravel(c.segments, tray.plane)
          selected.set(ids[j]!, c)
        }
      }
  }
}

// Where the cooler occupies the normal EPS turn, lean the crossing
// outwards above the tray lip. Control vertices may be outside the case,
// but the entire filleted sweep and the individual cores must fit.
export function leanOverRim(
  selected: SelectedRoutes,
  requests: Requests,
  banks: RouteBank[],
  scene: RouteScene,
  { check, clearanceTest, longestConductor, rearTravel }: DressTools,
) {
  if (!scene.tray || ![...selected.values()].some((c) => c.spec.arm)) return
  for (const [i, s] of requests.entries()) {
    if (
      !s ||
      selected.has(i) ||
      !banks[i]!.choices.length ||
      s.h.family !== 'eps' ||
      s.h.bundle ||
      s.h.module ||
      s.h.joint ||
      s.h.unavailable ||
      !s.allowSlack ||
      Math.abs(s.ta.x) < 0.9999 ||
      s.tb.z < 0.9999
    )
      continue
    const { av, bv, minR: r, ta } = s
    const p = (x: number, y: number, z: number) => av.clone().set(x, y, z)
    const sign = Math.sign(bv.y - av.y)
    const head = av.clone().addScaledVector(ta, r * 1.001)
    const tail = bv.clone().addScaledVector(s.tb, r)
    let best: RouteCandidate | undefined,
      loss = Infinity
    for (const depth of [1.45, 1.25, 1.65]) {
      const drop = p(head.x + ta.x * r * 0.02, av.y + sign * r * 2.9, -depth * r)
      for (const side of [1, -1])
        for (const span of [1.1, 1.3, 1.6])
          for (const offset of [0.8, 1, 1.25]) {
            const x = bv.x + side * r * span,
              y = bv.y + sign * r * offset
            const entry = p(x, y, -1.2 * r)
            for (const lean of [0.25, 0, -0.25])
              for (const rise of [1.04, 1.24, 0.85]) {
                const apex = p(x + side * r * lean, y + sign * r * rise, tail.z + 0.12 * r)
                const c = check(s, [av, head, drop, entry, apex, tail, bv])
                if (!c || ![...selected.values()].every((q) => clearanceTest(c.segments, q.segments)))
                  continue
                const length = Math.max(c.path.length, longestConductor(c.path, s.h) || 0)
                if (length > s.h.length) continue
                const score = cost(c, scene.tray.plane) + length * 0.25
                if (score < loss) {
                  best = c
                  loss = score
                }
              }
          }
    }
    if (best) {
      best.backRun = rearTravel(best.segments, scene.tray.plane)
      selected.set(i, best)
    }
  }
}
