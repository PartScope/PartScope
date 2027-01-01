import { map3 } from '../axes.ts'
import type { Barrier } from '../routes.ts'
import type {
  Installation,
  Wire,
  RoutingWorld,
  InstalledWire,
  Triple,
  Bounds,
  CommitWire,
  ValidateWires,
  CanRefine,
} from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { norm } from './contact.ts'
import { solveOne } from './corridor.ts'

type Dim = 0 | 1 | 2
type Face = Bounds & { n: Dim } & (
    { card: Barrier; pivot?: never } | { card?: never; pivot: Triple; u: Dim; v: Dim; radius: number }
  )
const planeAxes = [
  [1, 2],
  [2, 0],
  [0, 1],
] as const
const span = (b: Barrier, k: number) => b.max[k]! - b.min[k]!
const middle = (b: Barrier, k: number) => (b.max[k]! + b.min[k]!) * 0.5
const inside = (p: number[], b: Barrier) => p.every((x, k) => x >= b.min[k]! && x <= b.max[k]!)

// These volumes influence candidate order only. Component solids, fan clips,
// other wires and the two mating axes stay in the physical scene throughout.
export function displayFaces(d: Installation) {
  const boxes = d.world.obstacles || []
  const faces: Face[] = []
  const bounds = d.world.bounds
  if (!bounds) return faces
  for (const b of boxes) {
    if (!/^aic\/[^/]+\/pcb$/.test(b.owner || '')) continue
    const n = ([0, 1, 2] as const).find(
      (k) => span(b, k) < 4 && span(b, (k + 1) % 3) > 30 && span(b, (k + 2) % 3) > 30,
    )
    if (n == null) continue
    const [u, v] = planeAxes[n]
    const min: Triple = [...b.min],
      max: Triple = [...b.max]
    // Price both broad faces of the card. Leave a strip along each edge
    // available for the run back to a header, including inverted cases.
    const depth = Math.min(44, Math.min(span(b, u), span(b, v)) * 0.7)
    min[n] -= depth
    max[n] += depth
    for (const k of [u, v]) {
      const edge = Math.min(15, span(b, k) * 0.24)
      min[k] += edge
      max[k] -= edge
    }
    if (n !== 2) {
      // A header-height run in the recess behind the card's outer edge
      // is preferable to an arc above the board and its attached drives.
      min[2] = middle(b, 2)
      max[2] = bounds.max[2]
    }
    faces.push({ min, max, n, card: b })
  }
  const used = new Set<string>()
  for (const { line } of d.sol)
    for (const t of line.fanTurns || []) {
      const n = t.axis?.findIndex((a) => Math.abs(a) > 0.9999)
      if ((n !== 0 && n !== 1 && n !== 2) || !t.pivot || used.has(t.slot)) continue
      const [u, v] = planeAxes[n]
      const b = boxes.find(
        (b) =>
          ((b.zoneId && t.zones?.includes(b.zoneId)) || (t.standalone && inside(t.pivot, b))) &&
          Math.abs(middle(b, u) - t.pivot[u]) < 2 &&
          Math.abs(middle(b, v) - t.pivot[v]) < 2 &&
          Math.min(span(b, u), span(b, v)) > 40 &&
          span(b, n) < Math.min(span(b, u), span(b, v)) * 0.5,
      )
      if (!b) continue
      used.add(t.slot)
      const min: Triple = [...b.min],
        max: Triple = [...b.max]
      const radius = Math.min(span(b, u), span(b, v)) * 0.45
      if (n === 2) {
        min[n] = b.max[n]
        max[n] = bounds.max[n]
      } else {
        min[n] -= radius * 0.4
        max[n] += radius * 0.4
      }
      for (const k of [u, v]) {
        min[k] = t.pivot[k] - radius
        max[k] = t.pivot[k] + radius
      }
      faces.push({ min, max, n, u, v, radius, pivot: t.pivot })
    }
  return faces
}

// Integrate over arc length rather than the number of resampled points.
export function exposure(path: Triple[], faces: Face[] = []) {
  let amount = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!,
      b = path[i]!,
      p = map3(a, (x, k) => (x + b[k]) / 2)
    for (const f of faces) {
      if (!inside(p, f)) continue
      if (f.pivot && (p[f.u] - f.pivot[f.u]) ** 2 + (p[f.v] - f.pivot[f.v]) ** 2 > f.radius ** 2) continue
      amount += norm(a, b)
      break
    }
  }
  return amount
}

// A thin expansion board can sit between a rim outlet and its header. Turn
// around the free end, then run at connector height on the header side.
// All coordinates come from the installed card and the chosen header.
function* edgeGuides(h: Wire, { card: b, n }: Face) {
  if (!b || n === 2 || h.toAxis[2] < 0.99) return
  const u = n === 0 ? 1 : 0,
    dir = Math.sign(h.from[u] - middle(b, u))
  const end = dir > 0 ? b.max[u] : b.min[u]
  const r = Math.max(h.minBendRadius || 0, 4 * h.radius, 5)
  if (
    dir * (h.from[u] - end) < h.radius ||
    dir * (end - h.to[u]) < 3 * r ||
    Math.abs(h.to[n] - middle(b, n)) > Math.min(44, span(b, 2)) ||
    h.to[u] < b.min[u] - r ||
    h.to[u] > b.max[u] + r
  )
    return
  for (const rise of [0.25, 0.8, 1.5]) {
    const point = (x: number, y: number) => {
      const a: Triple = [...h.to]
      a[u] = x
      a[n] = y
      a[2] = h.to[2] + (h.toStraight || 3) + r * rise
      return a
    }
    yield [
      point(end + dir * r * 0.5, h.to[n] * 0.25 + middle(b, n) * 0.75),
      point(end - dir * r * 0.75, h.to[n]),
      point(h.to[u] + dir * 1.35 * r, h.to[n]),
    ]
  }
}

// With a front-mounted supply, run up the free strip between the PSU and
// the PCB before turning towards the EPS socket on the far side of a fan.
// Work in the connector's frame so inverted layouts use the opposite rim.
export function* epsRimGuides(world: RoutingWorld, h: Wire, f: Face) {
  const plane = world.tray?.plane
  if (
    !world.obstacles ||
    plane === undefined ||
    !h.fromStraight ||
    !h.toStraight ||
    !f.pivot ||
    f.n !== 2 ||
    h.toAxis?.[2] !== 1 ||
    !(h.from[2] > plane && h.to[2] > plane && h.radius > 0 && h.fromStraight > 0 && h.toStraight > 0)
  )
    return
  const u = h.fromAxis.findIndex((x) => Math.abs(x) > 0.9999)
  if (u !== 0 && u !== 1) return
  const v = u === 0 ? 1 : 0,
    su = Math.sign(h.fromAxis[u]),
    sv = Math.sign(h.from[v] - h.to[v])
  const a = su * h.from[u],
    b = sv * h.from[v],
    z = h.from[2]
  const x = su * h.to[u],
    y = sv * h.to[v],
    r = h.radius
  if (!sv || x > su * f.pivot[u] - f.radius - 2 * r || a <= x + 8 * r) return
  const pcb = world.obstacles.find(
    (o) =>
      !o.host &&
      Math.abs(o.max[2] - plane) < 0.1 &&
      span(o, 2) <= 3 &&
      ([u, v] as const).every((k) => o.min[k] <= h.to[k] && h.to[k] <= o.max[k]),
  )
  const psu = world.obstacles.find(
    (o) =>
      o.host === 'psu' &&
      ([v, 2] as const).every((k) => o.min[k] <= h.from[k] && h.from[k] <= o.max[k]) &&
      (su > 0 ? o.max[u] : -o.min[u]) < a,
  )
  if (!pcb || !psu) return
  const edge = sv > 0 ? pcb.max[v] : -pcb.min[v]
  const wall = sv > 0 ? psu.min[v] : -psu.max[v]
  if (wall - edge < 6 * r || b - edge < 10 * r || edge <= y + 8 * r) return
  const point = (m: number, n: number, depth: number): Triple =>
    u === 0 ? [su * m, sv * n, depth] : [sv * n, su * m, depth]
  const bend = Math.max(6 * r, 2 * h.fromStraight)
  const turn = (edge + wall) / 2
  for (const depth of [f.min[2] + 2 * r, z]) {
    yield [
      point(a + bend, b, z),
      point(a + bend, turn + bend, z),
      point(a, turn, z),
      point(x + bend, turn, depth),
      point(x, turn - bend, depth),
      point(x, y + bend, depth),
      point(x, y, depth - r),
    ]
  }
}

// Run even without a curated gate sequence. Do not displace a user's
// opening, a factory loom or a connection already proved through the tray.
export function dressFaces(
  d: Installation,
  commit: CommitWire,
  refinable: CanRefine,
  presentationCost: (s: InstalledWire, plane: number) => { cost: number },
  validate: ValidateWires,
) {
  const plane = d.world.tray?.plane
  if (plane === undefined || !Number.isFinite(plane) || d.world.freeRoute) return
  const faces = displayFaces(d)
  if (!faces.length) return
  let budget = 4
  for (const [i, s] of d.sol.entries()) {
    const h = s.line
    const eps = h.family === 'eps' && h.cores === 8 && s.tracks.length === 8
    if (
      !s.report.ok ||
      (!eps && s.tracks.length !== 1) ||
      (eps &&
        (h.routes?.length ||
          h.fixed?.length ||
          h.deviceGuide ||
          h.boot ||
          h.elbow ||
          h.sourceElbow ||
          s.report.routeLabel ||
          s.report.elbow ||
          s.report.sourceElbow)) ||
      !refinable(s) ||
      h.requiredWindow ||
      s.report.through?.length ||
      h.routes?.some((r) => r.rear) ||
      h.module ||
      h.commonPlug ||
      h.bundle
    )
      continue
    const visible = (entry: InstalledWire) => Math.max(...entry.tracks.map((t) => exposure(t.p, faces)))
    const before = visible(s)
    if (before < 15) continue
    const old = presentationCost(s, plane).cost + before * 4
    const attempt = (options: import('./corridor.ts').SolveOptions) => {
      const trial = { world: d.world, sol: d.sol.slice() }
      const result = solveOne(trial, i, '', { count: 1, sag: 0.13, limit: 64, ...options })
      if (!result.success) return false
      const alt = result.solution
      if (alt.tracks.length !== s.tracks.length) return false
      const after = visible(alt)
      if (after > 0.45 * before || presentationCost(alt, plane).cost + after * 4 >= old) return false
      trial.sol[i] = alt
      const failed = validate(trial)
      if (failed.has(i)) return false
      if (eps && failed.size) {
        const existing = validate(d)
        if ([...failed.keys()].some((j) => !existing.has(j))) return false
      }
      commit(i, alt)
      return true
    }
    if (eps) {
      const fan = faces.find((f) => f.pivot && f.n === 2 && s.tracks.some((t) => exposure(t.p, [f]) > 10))
      if (fan && budget > 0) {
        budget--
        for (const points of epsRimGuides(d.world, h, fan))
          if (attempt({ points, seed: 3, sag: 0.08, limit: 72 })) break
      }
      continue
    }
    const around = faces.some(
      (f) =>
        f.card &&
        exposure(s.tracks[0]!.p, [f]) > 10 &&
        [...edgeGuides(h, f)].some((points) => attempt({ points })),
    )
    if (!around && budget > 0) {
      budget--
      attempt({
        front: 1.1,
        steps: 110000,
        pitch: 3.2,
        count: 2,
        scoreField(field) {
          for (const face of faces) field.discourage(face, 190)
        },
      })
    }
  }
}
