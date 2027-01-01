import type {
  RouteSpec,
  WireGate,
  RouteCandidate,
  TrayChannel,
  CheckRoute,
  RouteTools,
  SelectedRoutes,
  RouteScene,
} from './types.ts'
import { rearTravel, sample } from './tray-routes.ts'
import { crossedSections } from './threading.ts'

// Both PSU halves terminate in a single board plug. In a lower chamber,
// the independent short routes can emerge a full window apart. Keep the
// packed (often interleaved) socket ends, pair a vertical run at a real
// retainer and search both oblique turns through the same fitted opening.
function mouth(s: RouteSpec, k: number, gate: WireGate, depth: number, dir: number) {
  const { bv, minR: r, h } = s,
    { at, size } = gate
  const margin = h.radius + 0.1
  const x = at[0] + (sample(k, 2) - 0.5) * (size[0] - 2 * margin)
  const span = (bv.y - at[1]) * dir + size[1] / 2 - margin
  const y = bv.y - dir * sample(k, 3) * Math.min(r * 1.85, span)
  const point = (x: number, y: number, z: number) => bv.clone().set(x, y, z)
  const side = point(x - bv.x, y - bv.y, 0),
    distance = side.length()
  if (distance < 0.01) return
  side.normalize()
  const top = bv.z + r * (1.0001 + 0.168 * sample(k, 5))
  // Both trims of the forward bend must fit between the emerging
  // tangent and the prescribed lead-in: D + slope * dz >= R(1+tan(A/2)).
  const spare = top - at[2] - r
  if (spare <= 1e-6) return
  let slope = 0
  for (let j = 0; j < 9; j++) slope = (r * (1 + Math.hypot(1, slope)) - distance) / spare
  if (!Number.isFinite(slope) || slope > 2) return
  slope = Math.max(0, slope + 0.008 + (sample(k, 11) - 0.05) * 0.25)
  const drift = (sample(k, 13) - 0.5) * 0.35
  const v = point(side.x * slope - drift * side.y, side.y * slope + drift * side.x, 1)
  const window = point(x, y, at[2])
  return [
    window.clone().addScaledVector(v, depth - at[2]),
    window.clone().addScaledVector(v, top - at[2]),
    point(bv.x, bv.y, top),
    bv,
  ]
}

function returns(
  c: RouteCandidate,
  gate: WireGate,
  anchor: WireGate,
  main: TrayChannel,
  dir: number,
  index: number,
  side: number,
  check: CheckRoute,
  locked: RouteCandidate[],
  test: RouteTools['clearanceTest'],
) {
  const s = c.spec,
    { minR: r, h } = s
  const split = c.control.findIndex((p) => p.z + h.radius <= gate.at[2])
  if (split < 2 || split > c.control.length - 3) return []
  const prefix = c.control.slice(0, split + 1)
  const half = main.size[2] / 2 - h.radius
  const width = anchor.size[0] * 0.5
  const out: { q: RouteCandidate; x: number; z: number; cost: number }[] = []
  if (half < 0 || width <= 0) return out
  const near = anchor.at[1] - dir * (anchor.size[1] * 0.5 + 2 * r)
  if ((near - prefix.at(-1)!.y) * dir < r) return out
  for (let k = 0; k < 4800 && out.length < 132; k++) {
    const depth = main.at[2] + (1 - 2 * sample(k, 7)) * half
    const tail = mouth(s, k, gate, depth, dir)
    if (!tail) continue
    const dx = (sample(k, 23) * 2 - 1) * width * 0.85
    const x = anchor.at[0] + side * (index ? width * 1.32 : 0) + dx
    const z = main.at[2] + (sample(k, 29) * 2 - 1) * half * 0.86
    const rise =
      anchor.at[1] +
      dir * Math.min(anchor.size[1] / 2 + 0.5 * r, (tail[0]!.y - anchor.at[1]) * dir - 1.65 * r)
    if ((rise - near) * dir < r) continue
    const p = s.av.clone().set(x, near, z)
    const other = p.clone().setY(rise)
    const q = check(s, [...prefix, p, other, ...tail])
    if (!q || locked.some((a) => !test(q.segments, a.segments))) continue
    q.backRun = rearTravel(q.segments, gate.at[2])
    if (q.backRun < 2 * r) continue
    const forward = tail[1]!.distanceTo(s.bv)
    out.push({ q, x, z, cost: q.score + forward / r + Math.abs(dx) / width + (q.guide ? 0 : 2) })
  }
  return out.sort((a, b) => a.cost - b.cost)
}

export function alignBank(
  selected: SelectedRoutes,
  scene: RouteScene,
  check: CheckRoute,
  { clearanceTest, longestConductor }: RouteTools,
) {
  const tray = scene.tray
  if (!tray?.windows?.length || !tray.anchors?.some((a) => a.axis === 1 && a.tieSlot)) return
  const pairs = new Map<string, [number, RouteCandidate][]>()
  for (const [i, c] of selected) {
    const { h, ta, tb, allowSlack } = c.spec
    if (
      !allowSlack ||
      !c.control ||
      h.family !== 'atx' ||
      !h.bundle ||
      !h.budget ||
      Math.abs(ta.x) < 0.9999 ||
      tb.z < 0.9999
    )
      continue
    const list = pairs.get(h.bundle) || []
    list.push([i, c])
    pairs.set(h.bundle, list)
  }
  for (const list of pairs.values()) {
    if (list.length !== 2 || !list[0] || !list[1]) continue
    const dir = Math.sign(list[0][1].spec.bv.y - list[0][1].spec.av.y)
    list.sort((a, b) => dir * (b[1].spec.bv.y - a[1].spec.bv.y))
    const [i, a] = list[0],
      [j, b] = list[1]
    const { av, bv, minR: r, h, ta } = a.spec,
      span = h.radius + b.spec.h.radius
    const candidates = tray.windows.filter(
      (w) =>
        w.axis === 2 &&
        !w.open &&
        w.gate &&
        w.gate.size[0] > 2 * h.radius &&
        w.gate!.size[1] > 2 * span &&
        [a, b].every(
          (c) =>
            Math.abs(c.spec.bv.y - w.gate!.at[1]) < w.gate!.size[1] / 2 &&
            Math.abs(c.spec.bv.x - w.gate!.at[0]) < 2.2 * r,
        ),
    )
    const anchor = tray.anchors
      .filter(
        (q) =>
          q.axis === 1 &&
          q.tieSlot &&
          q.size[0] > span &&
          (q.at[1] - av.y) * dir > 3 * r &&
          (b.spec.bv.y - q.at[1]) * dir > r * 1.7 &&
          candidates.some((w) => Math.abs(w.at[0] - q.at[0]) < w.size[0]),
      )
      .sort((p, q) => Math.abs(p.at[0] - bv.x) - Math.abs(q.at[0] - bv.x))[0]
    if (!anchor) continue
    const w = candidates.sort(
      (a, b) => Math.abs(a.at[0] - anchor.at[0]) - Math.abs(b.at[0] - anchor.at[0]),
    )[0]
    if (!w?.gate) continue
    const gate = w.gate
    const main = tray.channels
      ?.filter(
        (q) =>
          q.at[2] < w.at[2] &&
          Math.abs(q.at[0] - anchor.at[0]) <= q.size[0] / 2 &&
          Math.abs(q.at[1] - anchor.at[1]) <= q.size[1] / 2,
      )
      .sort((a, b) => b.size[1] - a.size[1])[0]
    if (!main) continue
    const locked = [...selected].filter(([k]) => k !== i && k !== j).map(([, q]) => q)
    const match = (c: RouteCandidate) => {
      if (c.bankVerified != null) return c.bankVerified
      c.longest = longestConductor(c.path, c.spec.h)
      return (c.bankVerified =
        Number.isFinite(c.longest) &&
        c.longest != null &&
        c.spec.h.budget != null &&
        c.longest <= c.spec.h.budget &&
        crossedSections(c, tray).some((x) => x.id === w.id))
    }
    if (match(a) && match(b)) continue
    const options = [a, b].map((c, k) =>
      returns(c, gate, anchor, main, dir, k, Math.sign(ta.x), check, locked, clearanceTest),
    )
    let best: { cost: number; a: RouteCandidate; b: RouteCandidate } | null = null
    for (const p of options[0]!)
      for (const q of options[1]!) {
        const d = Math.hypot(p.x - q.x, p.z - q.z)
        if (d < span || d > 2 * span) continue
        const cost = p.cost + q.cost + (2.5 * d) / span
        if (
          (best && cost >= best.cost) ||
          !clearanceTest(p.q.segments, q.q.segments) ||
          !match(p.q) ||
          !match(q.q)
        )
          continue
        best = { cost, a: p.q, b: q.q }
      }
    if (best) {
      selected.set(i, best.a)
      selected.set(j, best.b)
    }
  }
}
