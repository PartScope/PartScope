import { completeWire } from './wire-state.ts'
import { map3 } from './axes.ts'
import type {
  Wire,
  RouteSpec,
  RouteScene,
  RouteBank,
  RouteCandidate,
  Capsule,
  RoutedWire,
  BendSkeleton,
  SelectedRoutes,
  Barrier,
  Bounds,
  CheckRoute,
  RoutingWorld,
  Requests,
  GradeRoute,
  CandidateTest,
  Pair,
  Junction,
  CandidateBank,
  RouteReport,
  ProposedWire,
  LightLead,
} from './types.ts'
import type { Vector3, Matrix4 } from 'three'
import { obstacleTree } from './bounds-tree.ts'
import { routeLowerBank } from './lower-bank.ts'
import { rearLane } from './rear-lane.ts'
import { routePairedEPS } from './paired-eps.ts'
import { needsSideBank } from './side-bank.ts'
import { routeBank } from './upper-bank.ts'
import { swivelPair } from './swivel.ts'
import { fitLightChain } from './light-chain.ts'
import { dressPanel, edgeRoutes, shareOpening, leanOverRim, supplyReturn } from './visibility.ts'
import { upperReturn, accessoryReturn, headerReturn } from './upper-return.ts'
import { arcWallGap, tryUpperHoses } from './upper-hoses.ts'
import { crossedHoseRoutes } from './crossed-hose-routes.ts'
import { SignalPlug } from './specs-signal.ts'
import { gpu16Lead, wireClearance as gap } from './specs-power.ts'
import { compactRoutes, perimeterRoutes } from './compact-routes.ts'
import { bankReturns, inletReturns, reserveBank, bridgeBank } from './routing-bank.ts'
import { elbowOptions, pairedOutlets, fittedLine, straightBoardShell } from './power-elbows.ts'
export { fittedLine, fittedProposal } from './power-elbows.ts'
export { completeWire } from './wire-state.ts'
import { axialSpace, gpuPlugIssue, supplyBlocked } from './routing-plug.ts'
import { crossedSections } from './threading.ts'
import { packSplitPower } from './split-power.ts'
import { alignBank } from './align-bank.ts'
import { strapRoutes } from './strap-routes.ts'
import { dressRoutes, returnAtEdge } from './rear-branches.ts'
import { settleHoses } from './hose-gravity.ts'
import { refineEnds } from './cable-relief.ts'
import { fanApproaches } from './fan-leads.ts'
import { towerLeadPaths } from './tower-egress.ts'
import { longestConductor, withFlexibleCores } from './conductors.ts'
import { trayRoutes, refinePowerRoutes, rearTravel } from './tray-routes.ts'
// Dimensions are in mm. Departure axes point out of BOTH fittings. A bend
// limit is a rotation per 10 mm of centreline, never per tessellation step.
import { Curve, Vector3 as V } from 'three'

import { advice, guidesFor, passesThrough } from './route-patterns.ts'
const epsilon = 1e-6
const radians = Math.PI / 180
const point = (p: number[]) => new V(...p)
const valid = (a?: number[]) =>
  Array.isArray(a) && a.length === 3 && a.every((x) => Number.isFinite(x) && Math.abs(x) < 1e5)
const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n))
const roundFinite = (x: number) => +x.toFixed(3)
const round = (x: number) => (Number.isFinite(x) ? +x.toFixed(3) : null)

// When spare length permits a wider turn, allocation and the final
// fillets should reserve the same space after the straight departure.
export const preferredLeadRadius = (minimum: number) => minimum * 1.4

export function bendLimits(
  line: Pick<Wire, 'radius' | 'minBendRadius' | 'strandDiameter' | 'maxBendDegPer10' | 'bendGrade'> & {
    boot?: Wire['boot'] | boolean
  },
) {
  const maxAngle = line.maxBendDegPer10
  const given = maxAngle != null && Number.isFinite(maxAngle) && maxAngle > 0 && maxAngle <= 180
  const fromRadius =
    line.minBendRadius != null && Number.isFinite(line.minBendRadius) && line.minBendRadius > 0
      ? line.minBendRadius
      : 0
  // Unbound power leads bend strand by strand. Allow five diameters for
  // the inner strand, plus its offset from the bundle axis. Clearance and
  // conductor length checks still use the entire loom. Explicit ratings
  // (and the user's angular limit) always take precedence.
  const d = line.strandDiameter
  const loose = !line.boot && d != null && Number.isFinite(d) && d > 0 && d <= line.radius * 2
  const inferred = loose ? line.radius + 4.5 * d : line.radius * 6
  const limit = given ? 10 / (maxAngle * radians) : fromRadius || inferred
  const r = Math.max(limit, line.radius * 1.05)
  return {
    radius: r,
    angle: 10 / (r * radians),
    estimated: (!given && !fromRadius) || line.bendGrade !== 'verified',
  }
}

// Analytic lines and circular fillets parametrised by arc length. The same
// curve drives collision checks and the final TubeGeometry at every LOD.
export interface PathPiece {
  roll?: number[]
  start: number
  end: number
  at: Vector3
  dir: Vector3
  radius?: number
  side?: Vector3
}
export class FlexPath extends Curve<Vector3> {
  readonly pieces: PathPiece[]
  readonly transform?: Matrix4
  readonly length: number
  constructor(segments: PathPiece[], transform?: Matrix4) {
    super()
    this.pieces = segments
    this.transform = transform
    this.length = segments.at(-1)!.end
  }
  local(matrix: Matrix4) {
    return new FlexPath(this.pieces, matrix)
  }
  getLength() {
    return this.length
  }
  getUtoTmapping(u: number, distance?: number) {
    return distance == null ? u : clamp(distance / this.length)
  }
  sample(t: number, out: Vector3, tangent: boolean) {
    const s = clamp(t) * this.length
    const e = this.pieces.find((p) => s <= p.end) || this.pieces.at(-1)!
    const d = s - e.start
    if (e.radius) {
      const a = d / e.radius
      if (tangent) out.copy(e.dir).multiplyScalar(Math.cos(a)).addScaledVector(e.side!, Math.sin(a))
      else
        out
          .copy(e.at)
          .addScaledVector(e.dir, e.radius * Math.sin(a))
          .addScaledVector(e.side!, e.radius * (1 - Math.cos(a)))
    } else if (tangent) out.copy(e.dir)
    else out.copy(e.at).addScaledVector(e.dir, d)
    if (this.transform) {
      if (tangent) out.transformDirection(this.transform)
      else out.applyMatrix4(this.transform)
    }
    return out
  }
  getPoint(t: number, out = new V()) {
    return this.sample(t, out, false)
  }
  getTangent(t: number, out = new V()) {
    return this.sample(t, out, true)
  }
}

function parse(h: ProposedWire): RouteSpec | null {
  if (
    !h ||
    !completeWire(h) ||
    ![h.from, h.to, h.fromAxis, h.toAxis].every(valid) ||
    !Number.isFinite(h.length) ||
    !Number.isFinite(h.radius) ||
    !(h.length > 0 && h.length <= 10000 && h.radius > 0 && h.radius < 100)
  )
    return null
  const a = point(h.from),
    b = point(h.to),
    ta = point(h.fromAxis).normalize(),
    tb = point(h.toAxis).normalize()
  if (!ta.lengthSq() || !tb.lengthSq()) return null
  const lead = (x?: number) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? x : 0)
  const start = lead(h.fromStraight),
    end = lead(h.toStraight)
  const av = a.clone().addScaledVector(ta, start),
    bv = b.clone().addScaledVector(tb, end)
  const limits = bendLimits(h)
  return {
    a,
    b,
    ta,
    tb,
    start,
    end,
    av,
    bv,
    h,
    limits,
    guides: [],
    minR: limits.radius,
    distance: a.distanceTo(b),
    free: h.length - start - end,
    allowSlack: h.lengthMode === 'maximum',
  }
}

// For each turn of angle theta, replacing a vertex by a fillet removes
// R (2 tan(theta/2) - theta) from the polygon. Thus a proposed skeleton
// has an exact length solution, or can be rejected before meshing.
export function skeleton(points: Vector3[], spec: RouteSpec, solve: false): number | null
export function skeleton(points: Vector3[], spec: RouteSpec, solve?: true): BendSkeleton | null
export function skeleton(points: Vector3[], spec: RouteSpec, solve = true): BendSkeleton | number | null {
  const { minR, free, start, end, allowSlack } = spec
  const dirs: Vector3[] = [],
    lens: number[] = [],
    turn = [0],
    trim = [0]
  let length = 0,
    loss = 0,
    upper = Infinity
  for (let i = 0; i < points.length - 1; i++) {
    const dir = new V().subVectors(points[i + 1]!, points[i]!)
    const len = dir.length()
    if (len < epsilon) return null
    dirs.push(dir.multiplyScalar(1 / len))
    lens.push(len)
    length += len
    if (i) {
      const dot = clamp(dirs[i - 1]!.dot(dir), -1, 1)
      if (dot < -0.999999) return null
      const angle = Math.acos(dot),
        cut = Math.tan(angle / 2)
      turn.push(angle)
      trim.push(cut)
      loss += 2 * cut - angle
      upper = Math.min(upper, lens[i - 1]! / (trim[i - 1]! + cut))
    }
  }
  trim.push(0)
  upper = Math.min(upper, lens.at(-1)! / trim.at(-2)!)
  const excess = length - free - minR * loss
  if (!solve) return excess
  if (upper + epsilon < minR) return null
  let radius = minR
  if (loss < 1e-10) {
    if (length > free + epsilon || (!allowSlack && length < free - epsilon)) return null
  } else {
    radius = (length - free) / loss
    if (allowSlack)
      radius = Math.max(
        radius,
        Math.min(upper, spec.fitting ? minR : (spec.targetRadius ?? preferredLeadRadius(minR))),
      )
    if (radius + epsilon < minR || radius > upper + epsilon) return null
    radius = clamp(radius, minR, upper)
  }
  const pieces: PathPiece[] = []
  let travel = 0
  const append = (at: Vector3, dir: Vector3, len: number, side?: Vector3) => {
    if (len < epsilon) return
    pieces.push({ at, dir, side, radius: side ? radius : 0, start: travel, end: travel + len })
    travel += len
  }
  for (let i = 0; i < lens.length; i++) {
    const dir = dirs[i]!,
      p = points[i]!
    const at = i ? p.clone().addScaledVector(dir, trim[i]! * radius) : spec.a
    if (i && turn[i]! > 1e-8) {
      const prev = dirs[i - 1]!
      const side = dir.clone().addScaledVector(prev, -prev.dot(dir)).normalize()
      append(p.clone().addScaledVector(prev, -trim[i]! * radius), prev, turn[i]! * radius, side)
    }
    append(
      at,
      dir,
      lens[i]! -
        (trim[i]! + trim[i + 1]!) * radius +
        (i === 0 ? start : 0) +
        (i === lens.length - 1 ? end : 0),
    )
  }
  if (!pieces.length || travel > spec.h.length + 0.001 || (!allowSlack && travel < spec.h.length - 0.001))
    return null
  return {
    path: new FlexPath(pieces),
    control: points,
    radius: loss > 1e-10 ? radius : Infinity,
    turn: turn.reduce((a, b) => a + b, 0),
  }
}

// A curve is covered by capsules. The sagitta is included in each bound,
// so narrow obstructions cannot disappear between two sample points.
function capsules(c: BendSkeleton, r: number) {
  const pieces: Capsule[] = []
  for (const arc of c.path.pieces) {
    const step = arc.radius ? Math.min(12, Math.sqrt(0.32 * arc.radius)) : 25
    const count = Math.max(1, Math.ceil((arc.end - arc.start) / step))
    const d = (arc.end - arc.start) / count
    const pad = arc.radius ? arc.radius * (1 - Math.cos((0.5 * d) / arc.radius)) : 0
    let a = arc.at
    for (let i = 1; i <= count; i++) {
      const s = arc.start + i * d,
        b = c.path.getPoint(s / c.path.length)
      // A straight sleeve ends at the fitting plane. Do not inflate the
      // connector backwards with a fictitious hemispherical cap.
      const tail = !arc.radius && (s - d < epsilon || s > c.path.length - epsilon)
      pieces.push({
        a,
        b,
        arc: arc.radius ? arc : null,
        u: b.clone().sub(a),
        s: s - d,
        t: s,
        r: r + pad,
        flat: tail ? arc.dir : null,
      })
      a = b
    }
  }
  return pieces
}
function axisGap(a: number, b: number, min: number, max: number) {
  return Math.max(Math.min(a, b) - max, min - Math.max(a, b))
}
// Slab intersection with a radius-inflated box, including the long straight
// runs. The indicated clearance is a lower bound in the box's local axes.
type ContactSegment = Pick<Capsule, 'a' | 'b' | 'u' | 'r' | 'flat'>
function boxGap({ a, b, u, r, flat }: ContactSegment, box: Barrier): number {
  const { min, max } = box
  const x = axisGap(a.x, b.x, min[0], max[0]),
    y = axisGap(a.y, b.y, min[1], max[1]),
    z = axisGap(a.z, b.z, min[2], max[2])
  const quick = Math.max(x, y, z) - r
  if (quick >= 0) return quick
  // The AABB of a tilted ferrule protrudes beyond its mating plane.
  // Its axial slab is an additional separating test, also for other runs.
  if (box.collarPlane) {
    const { center, axis, half } = box.collarPlane
    const n = point(axis)
    const mid = n.dot(point(center))
    const radial = flat ? r * Math.sqrt(Math.max(0, 1 - flat.dot(n) ** 2)) : r
    const gap = axisGap(a.dot(n), b.dot(n), mid - half, mid + half) - radial
    if (gap >= -epsilon) return Math.max(0, gap)
  }
  if (box.inverse && box.obb && box.local) {
    const { obb, inverse } = box
    const local = (p: Vector3) => p.clone().sub(obb.center).applyMatrix3(inverse)
    return boxGap(
      {
        a: local(a),
        b: local(b),
        u: u.clone().applyMatrix3(box.inverse),
        r,
        flat: flat?.clone().applyMatrix3(box.inverse) ?? null,
      },
      box.local,
    )
  }
  if (flat) {
    // A straight strain relief is a finite cylinder. Its radial support
    // along each box axis is r*sin(theta), including at angled sockets.
    const radial = (d: number) => r * Math.sqrt(Math.max(0, 1 - d * d))
    const cap = Math.max(x - radial(flat.x), y - radial(flat.y), z - radial(flat.z))
    if (cap >= 0) return cap
    const near = Math.min(a.dot(flat), b.dot(flat)),
      far = Math.max(a.dot(flat), b.dot(flat))
    let low = 0,
      high = 0
    for (let i = 0; i < 3; i++) {
      const d = flat.getComponent(i)
      low += d * (d > 0 ? min[i]! : max[i]!)
      high += d * (d > 0 ? max[i]! : min[i]!)
    }
    // A support plane is a separating axis even on a non-axial seat.
    const sep = Math.max(near - high, low - far)
    if (sep >= -0.02) return sep
  }
  // A round lead can clear the corner of a box even when all three
  // inflated slabs overlap. Between consecutive crossings of box planes,
  // squared Euclidean distance to the box is a single convex quadratic.
  // Minimize on each closed interval, including both segment end caps.
  const cuts = [0, 1]
  for (let k = 0; k < 3; k++) {
    const d = u.getComponent(k)
    if (!d) continue
    const p = a.getComponent(k)
    const lo = (min[k]! - p) / d,
      hi = (max[k]! - p) / d
    if (lo > 0 && lo < 1) cuts.push(lo)
    if (hi > 0 && hi < 1) cuts.push(hi)
  }
  if (cuts.length > 2) cuts.sort((s, t) => s - t)
  let best = Infinity
  for (let i = 1; i < cuts.length; i++) {
    const lo = cuts[i - 1]!,
      hi = cuts[i]!
    if (lo === hi) continue
    const mid = (lo + hi) / 2
    let aa = 0,
      ab = 0
    for (let k = 0; k < 3; k++) {
      const p = a.getComponent(k),
        d = u.getComponent(k),
        q = p + d * mid
      if (q >= min[k]! && q <= max[k]!) continue
      aa += d * d
      ab += d * (p - (q < min[k]! ? min[k]! : max[k]!))
    }
    const t = aa ? Math.max(lo, Math.min(hi, -ab / aa)) : lo
    let distance2 = 0
    for (let k = 0; k < 3; k++) {
      const q = a.getComponent(k) + t * u.getComponent(k)
      const d = Math.max(0, min[k]! - q, q - max[k]!)
      distance2 += d * d
    }
    if (distance2 === 0) return -r
    best = Math.min(best, distance2)
  }
  return Math.sqrt(best) - r
}
function spacing(p: ContactSegment, q: ContactSegment, margin: number) {
  const limit = p.r + q.r + margin
  const lower = Math.max(
    axisGap(p.a.x, p.b.x, Math.min(q.a.x, q.b.x), Math.max(q.a.x, q.b.x)),
    axisGap(p.a.y, p.b.y, Math.min(q.a.y, q.b.y), Math.max(q.a.y, q.b.y)),
    axisGap(p.a.z, p.b.z, Math.min(q.a.z, q.b.z), Math.max(q.a.z, q.b.z)),
  )
  if (lower >= limit) return lower - p.r - q.r
  const u = p.u,
    v = q.u,
    w = p.a.clone().sub(q.a)
  const a = u.lengthSq(),
    b = u.dot(v),
    c = v.lengthSq(),
    d = w.dot(u),
    e = w.dot(v)
  const denom = a * c - b * b
  let s = denom > 1e-10 ? clamp((b * e - c * d) / denom) : 0
  const t = clamp((s * b + e) / c)
  s = clamp((t * b - d) / a)
  return w.addScaledVector(u, s).addScaledVector(v, -t).length() - p.r - q.r
}
// Unlike a sliding fan tap, each elbow candidate occupies different space.
// Carry its two housings with this route through packing and refinement.
const arms = new WeakMap<Capsule[], ContactSegment>()
const flexibleLeads = new WeakSet<Capsule[]>()
const housings = new WeakMap<Capsule[], Barrier[]>()
const sharedHeads = new WeakMap<Capsule[], { id: string; pose: string }>()
function housingGap(p: Capsule[], q: Capsule[]) {
  const head = sharedHeads.get(p),
    otherHead = sharedHeads.get(q)
  if (head && otherHead && head.id === otherHead.id && head.pose !== otherHead.pose) return -1
  const a = housings.get(p),
    b = housings.get(q)
  const common = head?.pose === 'straight' && head.id === otherHead?.id
  let d = Infinity
  const arm = arms.get(p),
    other = arms.get(q)
  if (arm && other) d = Math.min(d, spacing(arm, other, 10))
  if (arm) for (const segment of q) d = Math.min(d, spacing(arm, segment, 10))
  if (other) for (const segment of p) d = Math.min(d, spacing(other, segment, 10))
  if (arm && b) for (const box of b) d = Math.min(d, boxGap(arm, box))
  if (other && a) for (const box of a) d = Math.min(d, boxGap(other, box))
  if (a)
    for (const box of a) {
      for (const t of q) if (!(common && box.shared && t === q.at(-1))) d = Math.min(d, boxGap(t, box))
      if (
        b &&
        b.some(
          (other) =>
            !(head && head.id === otherHead?.id && (box.shared || other.shared)) &&
            box.obb &&
            other.obb &&
            box.obb.intersectsOBB(other.obb),
        )
      )
        return -1
    }
  if (b)
    for (const box of b)
      for (const t of p) if (!(common && box.shared && t === p.at(-1))) d = Math.min(d, boxGap(t, box))
  return d
}
function between(p: Capsule[], q: Capsule[], skipAdjacent = false) {
  let min = skipAdjacent ? Infinity : housingGap(p, q)
  if (!skipAdjacent && flexibleLeads.has(p) && flexibleLeads.has(q)) return min
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!
    for (let j = skipAdjacent ? i + 1 : 0; j < q.length; j++) {
      const b = q[j]!
      if (skipAdjacent && b.s - a.t < Math.PI * a.r) continue
      const dist = spacing(a, b, Math.min(min, 10))
      if (dist < gap) return dist
      min = Math.min(min, dist)
    }
  }
  return min
}

// Free cable ends mate within a straight section. Check each half's
// individual reach, not just their sum. Circumscribe the plug pair by a
// capsule, then also reserve that capsule in the global inter-line search.
function inlineFitting(path: FlexPath, segments: Capsule[], spec: RouteSpec, scene: RouteScene) {
  if (!spec.h.joint) return
  const { size, before, after, label, atRoot } = spec.h.joint
  if (
    !valid(size) ||
    size.some((v) => v <= 0) ||
    [before, after].some((x) => x != null && (!Number.isFinite(x) || x <= 0))
  )
    return null
  const [width, height, depth] = size
  const r = Math.hypot(width, height) * 0.5
  const margin = depth * 0.5 + 2
  const len = path.length
  if (atRoot && (!before || !after || len - before > after + epsilon || len < before + depth + spec.end))
    return null
  const target = before && after ? (len * before) / (before + after) : len / 2
  let best: { cost: number; segment: Capsule; wall: number; clearance: number; pose: Junction } | undefined
  for (const piece of path.pieces) {
    if (piece.radius) continue
    // For a fixed tail, the first contact face is at the end of the
    // native lead. The full housing and relief must precede the first arc.
    const low = atRoot
      ? before! + depth / 2
      : Math.max(piece.start + margin, after ? len - after : 0, spec.start + margin)
    const high = atRoot ? low : Math.min(piece.end - margin, before ?? len, len - spec.end - margin)
    if (atRoot && (piece.start > epsilon || low < margin || low + margin > piece.end + epsilon)) continue
    if (high < low) continue
    const samples = new Set([
      clamp(target, low, high),
      low,
      high,
      (low + high) / 2,
      (2 * low + high) / 3,
      (low + 2 * high) / 3,
    ])
    for (const station of samples) {
      const center = path.getPoint(station / len),
        axis = piece.dir
      const a = center.clone().addScaledVector(axis, -depth / 2),
        b = center.clone().addScaledVector(axis, depth / 2)
      const joint: Capsule = {
        arc: null,
        a,
        b,
        u: b.clone().sub(a),
        s: station - depth / 2,
        t: station + depth / 2,
        r,
        flat: axis,
      }
      let clearance = Infinity,
        wall = Infinity
      const bounds = scene.bounds
      if (bounds) {
        for (let k = 0; k < 3; k++)
          wall = Math.min(
            wall,
            Math.min(a.getComponent(k), b.getComponent(k)) - bounds.min[k]! - r,
            bounds.max[k]! - Math.max(a.getComponent(k), b.getComponent(k)) - r,
          )
        if (wall < 0) continue
      }
      for (const obstacle of scene.obstacles) {
        clearance = Math.min(clearance, boxGap(joint, obstacle))
        if (clearance < 0) break
      }
      if (clearance < 0) continue
      // Only the adjacent strain relief and cable are allowed through.
      const away = segments.filter(
        (q) => q.t < joint.s - r - spec.h.radius - gap || q.s > joint.t + r + spec.h.radius + gap,
      )
      if (between([joint], away) < gap) continue
      const cost = Math.abs(station - target) / Math.max(20, len) + 1 / (1 + Math.min(80, clearance, wall))
      if (!best || cost < best.cost) {
        const up = Math.abs(axis.z) < 0.9 ? new V(0, 0, 1) : new V(0, 1, 0)
        up.addScaledVector(axis, -up.dot(axis)).normalize()
        best = {
          cost,
          segment: joint,
          wall,
          clearance,
          pose: {
            label,
            at: a.toArray(),
            axis: axis.toArray(),
            up: up.toArray(),
            depth,
            size: [width, height] satisfies Pair,
            start: roundFinite(atRoot ? before! : station),
            end: roundFinite(len - (atRoot ? before! : station)),
            before,
            after,
          },
        }
      }
    }
  }
  return best
}
// Capsules extend backwards past the start of a bend. For a tube of radius
// r < R the two projected surfaces x ± r sqrt(1 - tangent.x²) are monotone
// wherever x is monotone. Use endpoint disks there, keeping the conservative
// capsule on axes that can turn around within this short arc.
function arcSeparation(part: Capsule, box: Barrier) {
  const { arc, a, b, s, t } = part
  if (!arc?.radius || !arc.side) return -Infinity
  const start = (s - arc.start) / arc.radius,
    end = (t - arc.start) / arc.radius
  const r = part.r - arc.radius * (1 - Math.cos((end - start) / 2))
  if (r >= arc.radius || end - start >= Math.PI) return -Infinity
  let gap = -Infinity
  for (let k = 0; k < 3; k++) {
    const x = arc.dir.getComponent(k),
      y = arc.side.getComponent(k)
    const u = x * Math.cos(start) + y * Math.sin(start),
      v = x * Math.cos(end) + y * Math.sin(end)
    if (u * v <= 0) continue
    const ra = r * Math.sqrt(Math.max(0, 1 - u * u)),
      rb = r * Math.sqrt(Math.max(0, 1 - v * v))
    const p = a.getComponent(k),
      q = b.getComponent(k)
    gap = Math.max(gap, Math.min(p - ra, q - rb) - box.max[k]!, box.min[k]! - Math.max(p + ra, q + rb))
  }
  return gap
}
function ownFanSeam(box: Barrier, spec: RouteSpec) {
  const { h, a } = spec
  if (
    !box.fanSeam ||
    h.owner !== 'cooler' ||
    h.slot !== box.fanSeam ||
    h.kind !== 'wire' ||
    !SignalPlug.is(h.family, SignalPlug.PWM)
  )
    return false
  // Do not let a misplaced witness exempt a piece further along the run.
  // Each seam must be local to the departure point, even for a tilted lead.
  return box.min.every((n, k) => {
    const x = a.getComponent(k)
    return (
      n >= x - 3 * h.radius &&
      box.max[k]! <= x + 3 * h.radius &&
      n <= x + h.radius &&
      box.max[k]! >= x - h.radius
    )
  })
}
function inspect(
  c: BendSkeleton,
  spec: RouteSpec,
  scene: RouteScene,
  blocked: (name: string) => null,
): RouteCandidate | null {
  const tree = obstacleTree(scene.obstacles)
  const segments = capsules(c, spec.h.radius)
  let clearance = Infinity,
    wall = Infinity
  const hose = spec.h.kind === 'hose' || spec.h.kind === 'gpu-hose'
  const bounds = (hose && scene.hoseBounds) || scene.bounds
  let measuredArc: PathPiece | undefined
  for (const part of segments) {
    if (bounds && (!part.arc || part.arc !== measuredArc)) {
      const { a, b, r } = part
      if (part.arc && hose) {
        measuredArc = part.arc
        wall = Math.min(wall, arcWallGap(part.arc, spec.h.radius, bounds))
      } else {
        wall = Math.min(
          wall,
          Math.min(a.x, b.x) - r - bounds.min[0],
          bounds.max[0] - Math.max(a.x, b.x) - r,
          Math.min(a.y, b.y) - r - bounds.min[1],
          bounds.max[1] - Math.max(a.y, b.y) - r,
          Math.min(a.z, b.z) - r - bounds.min[2],
          bounds.max[2] - Math.max(a.z, b.z) - r,
        )
      }
      if (bounds.floor && !(part.arc && hose)) {
        const { normal, level } = bounds.floor
        wall = Math.min(
          wall,
          a.dot({ x: normal[0], y: normal[1], z: normal[2] }) - r - level,
          b.dot({ x: normal[0], y: normal[1], z: normal[2] }) - r - level,
        )
      }
      if (wall < -epsilon) return blocked('机箱内壁')
    }
    const x0 = Math.min(part.a.x, part.b.x),
      x1 = Math.max(part.a.x, part.b.x),
      y0 = Math.min(part.a.y, part.b.y),
      y1 = Math.max(part.a.y, part.b.y),
      z0 = Math.min(part.a.z, part.b.z),
      z1 = Math.max(part.a.z, part.b.z)
    for (let i = 0; i < tree.length;) {
      const { min, max, box, after } = tree[i++]!
      const pad = part.r + Math.max(0, clearance)
      if (
        x1 < min[0] - pad ||
        x0 > max[0] + pad ||
        y1 < min[1] - pad ||
        y0 > max[1] + pad ||
        z1 < min[2] - pad ||
        z0 > max[2] + pad
      ) {
        i = after
        continue
      }
      if (!box || (part.flat && part.s === 0 && (box.outlet === spec.h || ownFanSeam(box, spec)))) continue
      // A fitted sleeve can meet its own mating face within export
      // precision. Keep the ferrule solid for all turns and other lines.
      let dist = boxGap(part, box)
      if (dist < 0 && part.arc) dist = Math.max(dist, arcSeparation(part, box))
      if (
        part.flat &&
        box.port &&
        dist >= -0.02 &&
        ((part.s === 0 && box.port === spec.h.fromOwner) ||
          (part === segments.at(-1) && box.port === spec.h.toOwner))
      )
        continue
      if (dist < -0.0001) return blocked(box.label || '邻件')
      clearance = Math.min(clearance, dist)
    }
  }
  if (spec.arm) {
    for (const segment of segments)
      if (segment.s >= spec.arm.r + segment.r && spacing(spec.arm, segment, 10) < gap)
        return blocked('自身回折')
    arms.set(segments, spec.arm)
  }
  if (!scene.separateWires && spec.h.kind === 'wire' && !spec.h.joint && !spec.h.module)
    flexibleLeads.add(segments)
  if (between(segments, segments, true) < gap) return blocked('自身回折')
  if (spec.h.commonPlug && spec.h.bundle) {
    const e = spec.fitting?.elbow
    sharedHeads.set(segments, {
      id: spec.h.bundle,
      pose: e ? [e.side, e.rise].join('/') : 'straight',
    })
  }
  if (spec.fitting) {
    const { bodies, wall: room } = spec.fitting
    for (const box of bodies)
      for (const part of segments) {
        // The final straight is anchored on its own exit face.
        if (part === (box.source ? segments[0] : segments.at(-1))) continue
        if (boxGap(part, box) < -epsilon) return blocked('弯头')
      }
    wall = Math.min(wall, room)
    housings.set(segments, bodies)
  }
  if (scene.separateWires && !spec.fitting?.elbow && spec.h.commonPlug) {
    const shell = (spec.boardShell ??= straightBoardShell(spec.h))
    if (shell) housings.set(segments, [...(housings.get(segments) || []), shell])
  }
  const split = spec.h.joint
  if (split && (!split.optional || c.path.length > (split.before ?? 0))) {
    const fitted = inlineFitting(c.path, segments, spec, scene)
    if (!fitted) return blocked((split.label || '对接头') + '缺少可达的直段或净空')
    clearance = Math.min(clearance, fitted.clearance)
    wall = Math.min(wall, fitted.wall)
    segments.push(fitted.segment)
    c.joint = fitted.pose
  }
  const score =
    (spec.allowSlack ? Math.max(0, c.path.length - spec.distance) / Math.max(10, spec.distance * 0.12) : 0) +
    (c.turn + 1) * (1 + spec.minR / c.radius) +
    0.8 / (1 + Math.min(clearance, wall)) +
    // Prefer the middle of a narrow fan-lead passage over a shorter path
    // grazing a memory stick. Tight candidates remain available to packing.
    (scene.tower && spec.h.owner === 'cooler' && SignalPlug.is(spec.h.family, SignalPlug.PWM)
      ? Math.max(0, 1 - Math.min(clearance, wall) / (0.2 * spec.h.radius)) ** 2
      : 0)
  return { ...c, spec, segments, score, clearance, wall }
}

// Low discrepancy directions in a chord-local frame. No fixed world axes,
// products, connector names or order-specific bends enter the search.
function halton(n: number, base: number) {
  let step = 1 / base,
    x = 0
  while (n > 0) {
    x += (n % base) * step
    step /= base
    n = Math.floor(n / base)
  }
  return x
}
// Seed a second, bounded search with the case corridors. Never reserve
// candidate slots at the expense of the free search or waive a physical test.
function tryGuides(
  spec: RouteSpec,
  inspectCandidate: (curve: BendSkeleton | null) => RouteCandidate | null,
  budget: number,
) {
  const { av, bv, ta, tb, minR, free } = spec
  const options = spec.guides.filter((g) => !g.inactive)
  if (!options.length) return []
  const found: RouteCandidate[] = []
  const tested = options.slice(0, 8)
  const tries = Math.floor((budget > 1000 ? 820 : 230) / tested.length)
  for (const guide of tested) {
    const base = found.length
    for (let i = 0; i < tries && found.length - base < (budget > 1000 ? 8 : 4); i++) {
      const via = guide.via.map((area, k) => {
        const coord = area.half.map((width, j) =>
          i ? (width - spec.h.radius) * 0.91 * (2 * halton(i + 37 * k, [5, 7, 11][j]!) - 1) : 0,
        )
        return new V(...coord).applyMatrix4(area.toWorld)
      })
      const arm = (n: number, d: number) =>
        minR * 0.65 + halton(i + 1, n) * Math.min(free * 0.38, Math.max(d * 0.6, minR * 2))
      const left = av.clone().addScaledVector(ta, arm(2, av.distanceTo(via[0]!)))
      const right = bv.clone().addScaledVector(tb, arm(3, bv.distanceTo(via.at(-1)!)))
      const points = [av, left, ...via, right, bv]
      if (!spec.allowSlack && i % 5 === 0) {
        let lo = 0,
          hi = free * 0.7
        for (let k = 0; k < 11; k++) {
          const n = (lo + hi) * 0.5
          right.copy(bv).addScaledVector(tb, n)
          if ((skeleton(points, spec, false) ?? 0) > 0) hi = n
          else lo = n
        }
      }
      const c = inspectCandidate(skeleton(points, spec))
      if (c?.guide) found.push(c)
    }
  }
  return found
}
// A pair of closed-loop hoses needs a lane on either side of the direct
// chord. Vary the departure length and the lateral sag, solving for the
// return length at the requested curvature. Fillets and all final clearance
// checks are the same as for the unconstrained search.
function spreadHoses(spec: RouteSpec, side: Vector3, collect: GradeRoute, deep: boolean) {
  const { av, bv, ta, tb, minR, free, h } = spec
  const n = deep ? 25 : 13
  const left = new V(),
    right = new V(),
    mid = new V()
  const controls = [av, left, mid, right, bv]
  const step = (length: number, amount: number) => {
    right.copy(bv).addScaledVector(tb, length)
    mid.copy(left).lerp(right, 0.23).addScaledVector(side, amount)
  }
  const room = Math.sqrt(Math.max(0, free ** 2 - av.distanceToSquared(bv)))
  for (const edge of deep ? [2.25, -2.25, 4, -4] : [2.25, -2.25]) {
    const amount = Math.sign(edge) * Math.min(room * 0.14, Math.abs(edge) * h.radius)
    for (let i = 0; i < n; i++) {
      const reach = minR * 0.3 + ((i + 0.5) / n) * Math.min(free * 0.6, minR * 3)
      left.copy(av).addScaledVector(ta, reach)
      const aim = { ...spec, minR: minR * (1 + 0.085 * (i % 2)) }
      let lo = 0,
        hi = free * 0.7
      for (let k = 0; k < 15; k++) {
        const t = (lo + hi) * 0.5
        step(t, amount)
        if ((skeleton(controls, aim, false) ?? 0) > 0) hi = t
        else lo = t
      }
      step(hi, amount)
      collect(skeleton(controls, spec))
    }
  }
}
// If an outlet points at a wall and the far port is on the inboard
// side, the tangent must become parallel to that wall. Even the tightest
// permitted circular turn advances R(1-cos(theta)) before that can happen.
function wallDeficit(s: RouteSpec, bounds?: Bounds | null) {
  if (!bounds) return
  let result: { short: number; side: string } | undefined
  for (const [origin, dir, target] of [
    [s.av, s.ta, s.bv],
    [s.bv, s.tb, s.av],
  ] as const) {
    for (let k = 0; k < 3; k++) {
      const d = dir.getComponent(k),
        sign = Math.sign(d)
      if (Math.abs(d) < 1e-7 || (target.getComponent(k) - origin.getComponent(k)) * sign > 0) continue
      const room = sign * ((d > 0 ? bounds.max : bounds.min)[k]! - origin.getComponent(k))
      const need = s.minR * (1 - Math.sqrt(Math.max(0, 1 - d * d))) + s.h.radius
      const short = need - room
      if (short > 0.0001 && (!result || result.short < short))
        result = { short, side: k === 2 ? '侧板' : '机箱内壁' }
    }
  }
  if (result)
    return (
      '接头朝向' +
      result.side +
      '，直出段和转弯净空还差约 ' +
      Math.max(1, Math.round(result.short * 10)) / 10 +
      ' mm'
    )
}
// A round envelope can predict an impossible turn where the independent
// wires can fan out. Re-test that bound at the same two physical exits.
export function installedExit(h: Wire, bounds?: Bounds | null) {
  const flexible = withFlexibleCores(h)
  if (flexible === h || !bounds || !valid(bounds.min) || !valid(bounds.max)) return h
  const spec = parse(h)
  return spec && wallDeficit(spec, bounds) ? flexible : h
}
// Equal-facing fittings in shallow cases can use a return bend parallel
// to the panel. Reserve both exit radii first, then solve the lateral bow
// for the actual tube length. The usual arc, clearance and pair tests apply.
function panelReturns(spec: RouteSpec, collect: GradeRoute) {
  const { av, bv, ta, tb, minR, free } = spec
  const offset = bv.clone().sub(av).dot(ta)
  const side = bv.clone().sub(av).cross(ta)
  if (side.length() < 2 * minR) return
  side.normalize()
  for (const reach of [1.001, 1.025, 1.1, 1.25, 1.5, 2]) {
    const left = av.clone().addScaledVector(ta, minR * reach + Math.max(0, offset))
    const right = bv.clone().addScaledVector(tb, minR * reach - Math.min(0, offset))
    for (const fraction of [0.5, 0.35, 0.65, 0.2, 0.8, 0, 1]) {
      const mid = new V()
      const points = [av, left, mid, right, bv]
      const step = (d: number) => mid.copy(left).lerp(right, fraction).addScaledVector(side, d)
      let lo = 0,
        hi = free / 2
      step(hi)
      if ((skeleton(points, spec, false) ?? 0) <= 0) continue
      for (let i = 0; i < 24; i++) {
        const d = (lo + hi) / 2
        step(d)
        if ((skeleton(points, spec, false) ?? 0) > 0) hi = d
        else lo = d
      }
      for (const d of [hi, -hi]) {
        step(d)
        collect(skeleton(points, spec))
      }
    }
  }
}
// Extend the search out of the device along its registered cable channel.
// Each candidate is refitted from plug to plug as a single analytic curve.
// No spline, clipped wire or substitute connector sits at the channel exit.
function channelPaths(spec: RouteSpec, scene: RouteScene, budget: number): RouteCandidate[] {
  const guide = spec.h.deviceGuide
  if (!spec.allowSlack || spec.fitting?.elbow || !guide || !valid(guide.corner) || !valid(guide.exit))
    return []
  const { b, bv, tb, minR } = spec
  const outlet = point(guide.exit)
  const approach = point(guide.corner).sub(b).dot(tb)
  const length = point(guide.corner).distanceTo(outlet)
  if (approach <= 0 || length < minR || length > 500) return []
  const picks: RouteCandidate[] = []
  // A deeper backshell or a stiffer cable may require a wider tangent.
  // Retain the exit and let the hard channel surfaces reject a wide bend.
  for (const run of new Set([approach - spec.end, minR, minR * 1.2, minR * 1.5]))
    for (const slide of [0, 1]) {
      const target = outlet.clone().addScaledVector(tb, slide * (run + spec.end - approach))
      if (run <= 0) continue
      const corner = bv.clone().addScaledVector(tb, run)
      const aim = target.clone().sub(corner).normalize()
      const cos = tb.dot(aim)
      if (Math.abs(cos) > 0.8 || run + epsilon < minR * Math.sqrt((1 - cos) / (1 + cos))) continue
      const gate = target.clone().lerp(corner, 0.5)
      const proxy = {
        ...spec,
        b: gate,
        bv: gate,
        tb: aim,
        end: 0,
        free: spec.free,
        distance: spec.a.distanceTo(gate),
      }
      const channel = { spec, corner }
      const result = findPaths(proxy, scene, Math.min(budget, 400), channel)
      for (const c of result.choices) {
        c.channel = { corner: map3(corner.toArray(), roundFinite), exit: map3(target.toArray(), roundFinite) }
        picks.push(c)
      }
      if (picks.length >= 4) return picks
    }
  return picks
}
function findPaths(
  spec: RouteSpec,
  scene: RouteScene,
  budget: number,
  channel?: { spec: RouteSpec; corner: Vector3 },
): RouteBank {
  if (scene.hoseBounds && (spec.h.kind === 'hose' || spec.h.kind === 'gpu-hose'))
    scene = { ...scene, bounds: scene.hoseBounds }
  const { av, bv, ta, tb, minR, allowSlack } = spec
  // The search samples cover the volume of the build. The geometric length
  // test still uses spec.free, independently of the random sample envelope.
  const free = spec.h.installed
    ? Math.min(spec.free, spec.distance * 1.75 + Math.max(110, minR * 12))
    : spec.free
  const chord = bv.clone().sub(av),
    dist = chord.length()
  if (dist > free + epsilon) return { choices: [], reason: '长度不足' }
  if (spec.h.installed && (spec.h.family === 'eps' || spec.h.family === 'atx')) budget = Math.min(budget, 920)
  const choices: RouteCandidate[] = []
  const wall = wallDeficit(spec, scene.bounds)
  if (wall) return { choices, terminal: true, exitWall: true, reason: wall }
  const hits = new Map<string, number>()
  // Discard volumes outside the ellipsoid reachable with this length.
  const delta =
    Math.max(
      spec.h.radius,
      spec.h.joint && valid(spec.h.joint.size) ? Math.hypot(...spec.h.joint.size.slice(0, 2)) / 2 : 0,
    ) + 0.05
  const obstacles = scene.obstacles.filter(({ min, max }) => {
    const distance = (p: Vector3) =>
      Math.hypot(
        Math.max(0, min[0] - p.x - delta, p.x - max[0] - delta),
        Math.max(0, min[1] - p.y - delta, p.y - max[1] - delta),
        Math.max(0, min[2] - p.z - delta, p.z - max[2] - delta),
      )
    return distance(spec.a) + distance(channel?.spec.b ?? spec.b) <= spec.h.length + epsilon
  })
  if (obstacles.length !== scene.obstacles.length) scene = { ...scene, obstacles }
  for (const [a, b] of [
    [spec.a, av],
    [spec.b, bv],
  ] as const) {
    const port = { a, b, u: b.clone().sub(a), r: spec.h.radius, flat: a === spec.a ? ta : tb }
    const bounds = scene.bounds
    if (
      bounds &&
      [a, b].some((p) =>
        p
          .toArray()
          .some((x, i) => x - port.r < bounds.min[i]! - epsilon || x + port.r > bounds.max[i]! + epsilon),
      )
    )
      return { choices, terminal: true, reason: '接头朝向超出机箱内壁' }
    for (const box of obstacles)
      if (
        !(a === spec.a && ownFanSeam(box, spec)) &&
        boxGap(port, box) < (a === spec.a && box.port && box.port === spec.h.fromOwner ? -0.02 : -0.0001)
      )
        return { choices, terminal: true, reason: '接头出口遇到' + (box.label || '邻件') }
  }
  const blocked = (label: string) => {
    hits.set(label, (hits.get(label) || 0) + 1)
    return null
  }
  const guidedHits = new Map<string, number>()
  const evaluate = (curve: BendSkeleton | null, isGuide = false) => {
    if (curve && channel) {
      if (!curve.control) return null
      const ctl = curve.control.slice(0, -1).map((q) => q.clone())
      if (ctl.length < 2 || Math.abs(ctl.at(-1)!.clone().sub(channel.corner).normalize().dot(tb) - 1) > 1e-6)
        return null
      curve = skeleton([...ctl, channel.corner, channel.spec.bv], channel.spec)
    }
    if (!curve) return null
    const c = inspect(
      curve,
      channel?.spec ?? spec,
      scene,
      isGuide
        ? (label: string) => {
            guidedHits.set(label, (guidedHits.get(label) || 0) + 1)
            return null
          }
        : blocked,
    )
    if (c) c.guide = spec.guides.find((g) => !g.inactive && passesThrough(c.segments, g.via))
    return c
  }
  // The case assembler already dressed this branch. Recheck the actual plugs,
  // bend limit and current solids before spending a free-routing search on it.
  const via = spec.h.factoryHarness?.via
  if (allowSlack && spec.h.hub && via && via.length >= 2 && via.length <= 32 && via.every(valid)) {
    const points = via.map(point)
    const aligned = (v: Vector3, p: Vector3, dir: Vector3) => v.clone().sub(p).normalize().dot(dir) > 1 - 1e-9
    if (aligned(points[0]!, av, ta) && aligned(points.at(-1)!, bv, tb)) {
      const installed = evaluate(skeleton([av, ...points, bv], spec))
      if (
        installed &&
        (!spec.h.budget ||
          (longestConductor(installed.path, spec.h) ?? installed.path.length) <= spec.h.length)
      ) {
        installed.factory = true
        if (scene.tray) installed.backRun = rearTravel(installed.segments, scene.tray.plane)
        if (budget <= 1000) return { choices: [installed], prewired: true }
        choices.push(installed)
      }
    }
  }
  const collect = (curve: BendSkeleton | null) => {
    const c = evaluate(curve)
    if (c) choices.push(c)
  }
  // The case profile nominates corridors using the installed endpoints. They
  // enter the same socket, bend, swept-volume and joint checks as free paths.
  if (!channel && spec.h.installed && allowSlack) {
    const routes = [...(spec.h.hints || []), ...(spec.h.routes || [])]
    for (const route of routes) {
      if (!route.points?.length || !route.points.every(valid)) continue
      if (spec.h.requiredWindow && route.via?.length && !route.via.includes(spec.h.requiredWindow)) continue
      const middles = route.points.map(point).filter((p, j, w) => !j || p.distanceTo(w[j - 1]!) > 0.001)
      for (const n of [0, 1.55, 2.5, 1.03]) {
        const via = n
          ? [av.clone().addScaledVector(ta, minR * n), ...middles, bv.clone().addScaledVector(tb, minR * n)]
          : middles
        const c = evaluate(skeleton([av, ...via, bv], spec), true)
        if (!c) continue
        if (route.via?.length) {
          const touched = crossedSections(c, scene.tray)
          let k = 0
          for (const t of touched) if (t.id === route.via[k]) k++
          if (k !== route.via.length) continue
        }
        c.route = route
        c.score -= 18
        choices.push(c)
        break
      }
    }
  }
  if (!channel && spec.h.deviceGuide) {
    const leads = channelPaths(spec, scene, budget)
    if (leads.length)
      return { choices: leads.sort((a, b) => Number(!!b.guide) - Number(!!a.guide) || a.score - b.score) }
  }
  choices.push(
    ...compactRoutes(
      spec,
      scene,
      (points, targetRadius) =>
        evaluate(skeleton(points, targetRadius ? { ...spec, targetRadius } : spec), true),
      budget,
    ),
  )
  const tryHose = (points: Vector3[]) => {
    const candidate = evaluate(skeleton(points, spec))
    if (candidate) choices.push(candidate)
    return !!candidate
  }
  crossedHoseRoutes(spec, scene, tryHose)
  tryUpperHoses(spec, scene, skeleton, tryHose)
  const panelLead = spec.h.owner === 'chassis' && spec.h.usage === 'chassis'
  const finish = () => {
    // An isolated wire needs its rear return before joint selection. A
    // blocked lead will no longer be available in the later dressing pass.
    if (
      panelLead &&
      scene.separateWires &&
      scene.tray &&
      allowSlack &&
      !spec.h.hub &&
      !spec.h.module &&
      !spec.h.joint &&
      !spec.h.bundle
    )
      supplyReturn(spec, scene, (points) => collect(skeleton(points, spec)))
    const freeChoices = [...choices].sort((a, b) => a.score - b.score)
    choices.push(
      ...trayRoutes(spec, scene, (points) => evaluate(skeleton(points, spec), true), budget > 1000),
    )
    choices.push(...tryGuides(spec, (curve) => evaluate(curve, true), budget))
    const panel = scene.tray && panelLead
    if (panel && scene.tray)
      for (const c of choices) {
        const run = rearTravel(c.segments, scene.tray.plane)
        if (run > Math.min(60, dist * 0.25)) c.backRun = run
      }
    choices.sort(
      (a, b) =>
        Number(!!b.factory) - Number(!!a.factory) ||
        Number(!!b.route) - Number(!!a.route) ||
        (panel && Number(!!b.backRun) - Number(!!a.backRun)) ||
        Number(!!b.guide) - Number(!!a.guide) ||
        a.score - b.score,
    )
    const label = [...guidedHits].sort((a, b) => b[1] - a[1])[0]?.[0]
    spec.guideReason = choices.some((c) => c.guide)
      ? '与其他管线共同排布后改道'
      : label
        ? '建议方向受阻 · ' + label
        : '建议区域内未找到满足长度和弯曲的路线'
    return { choices, freeChoices }
  }
  const axis = dist > epsilon ? chord.clone().normalize() : ta.clone()
  if (dist > epsilon && axis.dot(ta) > 0.99999999 && axis.dot(tb) < -0.99999999) {
    collect(skeleton([av, bv], spec))
    if (choices.length && (!allowSlack || budget <= 1000)) return finish()
  }
  if (allowSlack && scene.bounds && ta.dot(tb) > 0.99999 && spec.fitting) {
    let distance = Infinity
    for (let k = 0; k < 3; k++) {
      const d = ta.getComponent(k)
      if (Math.abs(d) < 1e-6) continue
      const wall = (d > 0 ? scene.bounds.max : scene.bounds.min)[k]! - Math.sign(d) * spec.h.radius
      distance = Math.min(distance, (wall - av.getComponent(k)) / d)
    }
    for (const inset of [0.01, 0.05, 0.12, 0.25, 0.5, 1, 2]) {
      const t = distance - minR * inset,
        other = t - chord.dot(ta)
      if (t > 0 && other > 0) {
        const curve = skeleton(
          [av, av.clone().addScaledVector(ta, t), bv.clone().addScaledVector(tb, other), bv],
          spec,
        )

        collect(curve)
      }
    }
  }
  if (!allowSlack && ta.dot(tb) > 1 - 1e-10) panelReturns(spec, collect)
  const side = axis.clone().cross(ta)
  if (side.lengthSq() < 1e-6) side.crossVectors(axis, tb)
  if (side.lengthSq() < 1e-6)
    side.crossVectors(axis, Math.abs(axis.z) > 0.8 ? new V(0, 1, 0) : new V(0, 0, 1))
  side.normalize()
  const up = side.clone().cross(axis).normalize()
  const band = Math.sqrt(Math.max(0, free * free - dist * dist)) * 0.5
  const compact = !scene.tray?.windows?.length && spec.h.family === 'atx'
  const goal = panelLead || compact ? (budget > 1000 ? 110 : 26) : budget > 1000 ? 26 : 10
  // Between coaxial ports, a clover of three tangent arcs gives an
  // exact symmetric offset, even when both straight tails are prescribed.
  // D=4R sin(a); L=4Ra. A single bow has no need for a made-up waypoint.
  if (dist > epsilon && axis.dot(ta) > 1 - 1e-12 && axis.dot(tb) < -1 + 1e-12 && free - dist > epsilon) {
    let lo = 0,
      hi = Math.asin(Math.min(0.999999, dist / (4 * minR)))
    for (let k = 0; k < 28; k++) {
      const a = (lo + hi) / 2
      if (dist * a > free * Math.sin(a)) hi = a
      else lo = a
    }
    if (lo > epsilon && (allowSlack || Math.abs((dist * lo) / Math.sin(lo) - free) < 0.0005)) {
      for (let step = 1; step <= (allowSlack ? 9 : 1) && choices.length < goal; step++) {
        const a = allowSlack ? (lo * step) / 9 : lo
        const arm = (dist * Math.tan(a / 2)) / (4 * Math.sin(a))
        const height = (dist * 0.5 - arm) * Math.tan(a)
        for (let i = 0; i < 12; i++) {
          const phi = (i * Math.PI) / 6
          const mid = av
            .clone()
            .lerp(bv, 0.5)
            .addScaledVector(up, height * Math.cos(phi))
            .addScaledVector(side, height * Math.sin(phi))
          collect(
            skeleton(
              [av, av.clone().addScaledVector(ta, arm), mid, bv.clone().addScaledVector(tb, arm), bv],
              spec,
            ),
          )
        }
      }
    }
  }
  for (let i = 1; i <= budget && choices.length < goal; i++) {
    const u = halton(i, 2),
      v = halton(i, 3),
      w = halton(i, 5)
    const left = av.clone().addScaledVector(ta, minR * 0.38 + u * free * 0.54)
    const right = bv.clone().addScaledVector(tb, minR * 0.38 + v * free * 0.54)
    if (allowSlack && i % 5 === 1) {
      const reach = Math.min(free * 0.5, Math.max(minR * 2.6, dist * 0.4))
      left.copy(av).addScaledVector(ta, minR * 0.5 + u * reach)
      right.copy(bv).addScaledVector(tb, minR * 0.5 + v * reach)
    }
    const basic = [av, left, right, bv]
    if (i < 128 || i % 4 === 0) collect(skeleton(basic, spec))
    if (choices.length >= goal) break
    if (i <= 48 && !allowSlack) {
      // Solve for a departure length when the admissible radius interval
      // is too narrow to hit by sampling both handles independently.
      let lo = 0,
        hi = free * 0.8
      for (let k = 0; k < 11; k++) {
        const n = (lo + hi) * 0.5
        right.copy(bv).addScaledVector(tb, n)
        const residual = skeleton(basic, spec, false)
        if (residual != null && residual > 0) hi = n
        else lo = n
      }
      right.copy(bv).addScaledVector(tb, hi)
      collect(skeleton(basic, spec))
    }
    if (i <= 36 && choices.length && !allowSlack) continue
    const alpha = 2 * Math.PI * w
    const offset = side.clone().multiplyScalar(Math.cos(alpha)).addScaledVector(up, Math.sin(alpha))
    const mid = av.clone().lerp(bv, 0.15 + 0.7 * halton(i, 7))
    const gain =
      (allowSlack && i % 5 === 1 ? Math.min(band, Math.max(dist * 0.65, minR * 2)) : band) *
      (0.1 + halton(i, 11) * 0.95)
    if (i % 3 === 0) {
      const first = mid.clone().addScaledVector(offset, gain).addScaledVector(chord, -0.15)
      const second = mid.clone().addScaledVector(offset, gain).addScaledVector(chord, 0.15)
      collect(skeleton([av, left, first, second, right, bv], spec))
    } else {
      mid.addScaledVector(offset, gain)
      collect(skeleton([av, left, mid, right, bv], spec))
    }
  }
  if (!allowSlack && spec.h.bundle) spreadHoses(spec, side, collect, budget > 1000)
  if (allowSlack && SignalPlug.is(spec.h.family, SignalPlug.PWM) && (!choices.length || budget > 1000)) {
    if (scene.tower && spec.h.owner === 'cooler' && !channel)
      towerLeadPaths(spec, scene.tower, (points: Vector3[]) => collect(skeleton(points, spec)))
    fanApproaches(spec, (points: Vector3[]) => collect(skeleton(points, spec)), budget > 1000)
  }
  if (!choices.length && budget > 1000)
    perimeterRoutes(spec, scene.bounds, (points) => collect(skeleton(points, spec)))
  if (scene.bank && budget > 1000) bankReturns(spec, halton, (points) => collect(skeleton(points, spec)))
  if (spec.h.family === 'ac' && budget > 1000 && !choices.length)
    inletReturns(spec, halton, (points) => collect(skeleton(points, spec)))
  const result = finish()
  const label = [...hits].sort((a, b) => b[1] - a[1])[0]?.[0]
  return { ...result, reason: label ? '未避开' + label : '未满足弯曲限制或端口方向' }
}

// Broad phase for repeated cable-to-cable comparisons. Consecutive
// capsules form a short run; the bounds include each capsule's own
// chord error and radius, including any inline plug. Keep exact spacing
// for every run which can be within the required clearance.
type RunBox = {
  i: number
  end: number
  x0: number
  x1: number
  y0: number
  y1: number
  z0: number
  z1: number
}
const spanBoxes = new WeakMap<Capsule[], RunBox[]>()
function runBoxes(segs: Capsule[]) {
  let groups = spanBoxes.get(segs)
  if (groups) return groups
  groups = []
  for (let i = 0; i < segs.length; i += 6) {
    let x0 = Infinity,
      y0 = Infinity,
      z0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity,
      z1 = -Infinity
    const end = Math.min(i + 6, segs.length)
    for (let j = i; j < end; j++) {
      const { a, b, r } = segs[j]!
      x0 = Math.min(x0, Math.min(a.x, b.x) - r)
      x1 = Math.max(x1, Math.max(a.x, b.x) + r)
      y0 = Math.min(y0, Math.min(a.y, b.y) - r)
      y1 = Math.max(y1, Math.max(a.y, b.y) + r)
      z0 = Math.min(z0, Math.min(a.z, b.z) - r)
      z1 = Math.max(z1, Math.max(a.z, b.z) + r)
    }
    groups.push({ i, end, x0, x1, y0, y1, z0, z1 })
  }
  spanBoxes.set(segs, groups)
  return groups
}
function clearanceTest(a: Capsule[], b: Capsule[], margin = gap) {
  if (housingGap(a, b) < margin) return false
  if (flexibleLeads.has(a) && flexibleLeads.has(b)) return true
  const p = runBoxes(a),
    q = runBoxes(b)
  for (const u of p)
    for (const v of q) {
      if (
        u.x0 > v.x1 + margin ||
        v.x0 > u.x1 + margin ||
        u.y0 > v.y1 + margin ||
        v.y0 > u.y1 + margin ||
        u.z0 > v.z1 + margin ||
        v.z0 > u.z1 + margin
      )
        continue
      for (let i = u.i; i < u.end; i++)
        for (let j = v.i; j < v.end; j++) if (spacing(a[i]!, b[j]!, margin) < margin) return false
    }
  return true
}

// Try to seat all lines before spending time on partial layouts. Choosing
// the most constrained lead first avoids the Cartesian product of paired
// harness tails. A branch can be returned only when every pair is complete.
function completeBundle(choices: RouteBank[], requests: Requests, clear: CandidateTest) {
  const count = new Map<string, number>()
  const all = choices.map(({ choices: paths }, i) => {
    const key = requests[i]?.h.bundle
    if (typeof key === 'string') count.set(key, (count.get(key) || 0) + 1)
    return { i, paths }
  })
  if (all.some((r) => !r.paths.length) || [...count.values()].some((c) => c !== 2)) return
  // Enforce arc consistency on the densest power tails before
  // branching. A path unsupported by a single other lead cannot be
  // part of a full bundle. Shrinking the sets also exposes forced exits.
  let tests = 400000
  for (let pass = 0; pass < 3 && tests > 0; pass++) {
    let removed = 0
    all.sort((a, b) => a.paths.length - b.paths.length)
    for (const x of all) {
      for (const y of all) {
        if (x === y || tests <= 0) continue
        const ok = y.paths.filter((b) => x.paths.some((a) => --tests < 0 || clear(a, b)))
        if (!ok.length) return
        removed += y.paths.length - ok.length
        y.paths = ok
      }
    }
    if (!removed) break
  }
  const taken: SelectedRoutes = new Map()
  let remaining = 400
  function visit(rows: typeof all): boolean {
    if (!rows.length) return true
    const [row, ...rest] = rows.sort((a, b) => a.paths.length - b.paths.length || a.i - b.i)
    if (!row) return true
    for (const candidate of row.paths) {
      if (--remaining < 0) return false
      const next: { i: number; paths: RouteCandidate[] }[] = []
      for (const { i, paths } of rest) {
        const subset = paths.filter((c) => clear(candidate, c))
        if (!subset.length) break
        next.push({ i, paths: subset })
      }
      if (next.length !== rest.length) continue
      taken.set(row.i, candidate)
      if (visit(next)) return true
      taken.delete(row.i)
    }
    return false
  }
  if (visit(all)) return taken
}
// A line with no feasible exit (or the other half of an unseatable
// pair) must not force a Cartesian search among all *other* cables.
function viableRows(choices: RouteBank[], requests: Requests) {
  const groups = new Map<string | number, number[]>()
  for (let i = 0; i < choices.length; i++) {
    const key = requests[i]?.h.bundle ?? i
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(i)
  }
  const rows: number[] = []
  for (const [key, ids] of groups) {
    if ((typeof key === 'string' && ids.length !== 2) || ids.some((i) => !choices[i]!.choices.length))
      continue
    rows.push(...ids)
  }
  return rows.sort((a, b) => a - b)
}

// Reserve high-ranking routes and representatives of different lanes.
// This bound applies only to the partial-layout fallback, after the
// whole-set search has tried the original unabridged candidates.
function diversePaths(all: RouteCandidate[], limit = 64) {
  if (all.length <= limit) return all
  const keep = new Set(all.slice(0, Math.floor(limit / 3)))
  const seen = new Set<string>()
  for (const c of all) {
    const step = Math.max(3, c.spec.h.radius * 1.6)
    const key = [
      c.guide?.id,
      !!c.backRun,
      c.spec.h.exitIndex,
      c.spec.fitting?.elbow?.side,
      c.spec.fitting?.sourceElbow?.side,
      c.path.pieces.length,
    ]
    for (const t of [0.25, 0.63, 0.84])
      for (const v of c.path.getPoint(t).toArray()) key.push(Math.round(v / step))
    const name = key.join('/')
    if (!seen.has(name)) {
      keep.add(c)
      seen.add(name)
    }
    if (keep.size >= limit * 0.82) break
  }
  for (let j = 0; keep.size < limit && j < limit; j++) keep.add(all[Math.floor((all.length * j) / limit)]!)
  return all.filter((c) => keep.has(c))
}
function pack(choices: RouteBank[], requests: Requests): SelectedRoutes {
  const viable = viableRows(choices, requests)
  if (!viable.length) return new Map<number, RouteCandidate>()
  if (viable.length !== choices.length) {
    const active = pack(
      viable.map((i) => choices[i]!),
      viable.map((i) => requests[i] ?? null),
    )
    return new Map([...active].map(([i, c]) => [viable[i]!, c]))
  }
  const preferRear = (i: number) => {
    const h = requests[i]?.h
    return h?.family === 'atx' || h?.family === 'eps' || (h?.owner === 'chassis' && h.usage === 'chassis')
  }
  // Prefer a complete set behind the tray. Keep front exits for cases
  // where a rear assignment cannot be made for the whole assembly.
  if (
    choices.some(
      ({ choices: c }, i) => preferRear(i) && c.some((v) => v.backRun) && c.some((v) => !v.backRun),
    )
  ) {
    const rear = choices.map(({ choices: c }, i) => ({
      choices: preferRear(i) && c.some((v) => v.backRun) ? c.filter((v) => v.backRun) : c,
    }))
    const full = packSet(rear, requests)
    if (full.size === choices.length) return full
  }
  return packSet(choices, requests)
}
function packSet(choices: RouteBank[], requests: Requests) {
  // Couple both runs of a sealed loop, or both PSU tails of a 24-pin
  // harness, before competing for space. A half-connected assembly is
  // never eligible, even when the mate failed local clearance checks.
  const memo = new Map<RouteCandidate, Map<RouteCandidate, boolean>>()
  function clear(a: RouteCandidate, b: RouteCandidate) {
    let known = memo.get(a)
    if (known?.has(b)) return known.get(b)!
    if (memo.get(b)?.has(a)) return memo.get(b)!.get(a)!
    if (!known) memo.set(a, (known = new Map()))
    const ok = clearanceTest(a.segments, b.segments)
    known.set(b, ok)
    return ok
  }
  // Keep the small-set scoring order on everyday builds.
  if (choices.some((c) => c.choices.length > 80)) {
    const complete = completeBundle(choices, requests, clear)
    if (complete) return complete
    choices = choices.map(({ choices: list }) => ({ choices: diversePaths(list) }))
  }
  const rows: {
      i: number
      paths: { picks: [number, RouteCandidate][]; penalty: number }[]
      weight: number
    }[] = [],
    groups = new Map<string | number, number[]>(),
    m = choices.length + 1
  for (const [i, s] of requests.entries()) {
    const group = s?.h.bundle ?? i
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(i)
  }
  const hand = (i: number, a: RouteCandidate, j: number | null, b: RouteCandidate | null, sep: number) => {
    const picks: [number, RouteCandidate][] =
      b && j != null
        ? [
            [i, a],
            [j, b],
          ]
        : [[i, a]]
    return {
      picks,
      penalty:
        picks.reduce((sum, [, c]) => sum + c.score - (c.guide ? 35 : 0) - (c.backRun ? 120 : 0), 0) +
        4 / (1 + sep),
    }
  }
  for (const [key, indices] of groups) {
    const [i, j] = indices
    if (i == null) continue
    if (!choices[i]!.choices.length || (typeof key === 'string' && indices.length !== 2)) continue
    const paths: { picks: [number, RouteCandidate][]; penalty: number }[] = []
    for (const a of choices[i]!.choices) {
      if (j === undefined) paths.push(hand(i, a, null, null, Infinity))
      else
        for (const b of choices[j]!.choices) {
          if (!clear(a, b)) continue
          const sep = between(a.segments, b.segments)
          if (sep >= gap) paths.push(hand(i, a, j, b, sep))
        }
    }
    if (!paths.length) continue
    paths.sort((a, b) => a.penalty - b.penalty)
    const weight = indices.reduce((n, id) => n + 1 + (requests[id]!.allowSlack ? 0 : m), 0)
    rows.push({ i, paths, weight })
  }
  type Hand = ReturnType<typeof hand>
  type ChoiceRow = { i: number; paths: Hand[]; weight: number }
  const sort = (a: ChoiceRow, b: ChoiceRow) =>
    b.weight - a.weight || a.paths.length - b.paths.length || a.i - b.i
  const compatible = (p: Hand, q: Hand) => p.picks.every(([, a]) => q.picks.every(([, b]) => clear(a, b)))
  const best: SelectedRoutes = new Map(),
    selected: SelectedRoutes = new Map()
  const total = rows.reduce((n, r) => n + r.weight, 0)
  let score = 0,
    budget = 1700
  function visit(remaining: ChoiceRow[], value: number) {
    if (--budget < 0 || score === total) return
    if (value > score) {
      score = value
      best.clear()
      for (const [i, c] of selected) best.set(i, c)
    }
    const bound = remaining.reduce((n, r) => n + r.weight, value)
    if (!remaining.length || bound <= score) return
    const [row, ...rest] = remaining.sort(sort)
    if (!row) return
    for (const choice of row.paths) {
      if (budget <= 0 || bound <= score) break
      const available: {
        paths: { picks: [number, RouteCandidate][]; penalty: number }[]
        i: number
        weight: number
      }[] = []
      for (const r of rest) {
        const paths = r.paths.filter((q) => compatible(choice, q))
        if (paths.length) available.push({ ...r, paths })
      }
      for (const [i, c] of choice.picks) selected.set(i, c)
      visit(available, value + row.weight)
      for (const [i] of choice.picks) selected.delete(i)
    }
    visit(rest, value)
  }
  visit(rows, 0)
  return best
}
// Improve length only after a complete geometric assignment. Move tangent
// intersections in the three installed axes; the end controls slide along
// the prescribed connector axes. A trial must clear the same solids and
// every other accepted lead, and preserve the back-of-tray run.
function trimLead(current: RouteCandidate, scene: RouteScene, locked: RouteCandidate[]) {
  const s = current.spec,
    h = s.h
  if (
    !current.control ||
    !s.allowSlack ||
    !['eps', 'pcie', 'gpu', 'atx'].includes(h.family ?? '') ||
    !h.budget
  )
    return current
  let pts = current.control,
    n = pts.length
  let cap = longestConductor(current.path, h) ?? NaN
  if (!Number.isFinite(cap)) return current
  const target = h.length - 1.2
  const backMin = current.backRun ? current.backRun * 0.86 : 0
  // The last two controls locate the device channel entrance and tangent.
  const indices = [...pts.keys()].slice(1, current.channel ? n - 3 : n - 1)
  const proposal = (p: Vector3[], shorten = 0) => {
    const candidate = skeleton(p, shorten ? { ...s, free: s.free - shorten } : s)
    if (!candidate || candidate.path.length > current.path.length + 0.01) return
    const q = inspect(candidate, s, scene, () => null)
    if (!q || locked.some((other) => !clearanceTest(q.segments, other.segments))) return
    if (scene.tray && current.backRun) {
      q.backRun = rearTravel(q.segments, scene.tray.plane)
      if (q.backRun < backMin) return
    }
    const d = longestConductor(q.path, h)
    if (d == null || !(d < cap - 0.00001)) return
    q.guide = s.guides.find((g) => !g.inactive && passesThrough(q.segments, g.via))
    if (current.channel) q.channel = current.channel
    current = q
    cap = d
    pts = p
  }
  for (const step of [5.6, 2.8, 1.4, 0.7, 0.35, 0.175]) {
    if (cap <= target) break
    for (let cycle = 0; cycle < 4; cycle++) {
      const mark = cap
      for (const j of cycle % 2 === 0 ? indices : [...indices].reverse()) {
        const dirs =
          j === 1 ? [s.ta] : j === n - 2 ? [s.tb] : [new V(0, 1, 0), new V(0, 0, 1), new V(1, 0, 0)]
        for (const dir of dirs)
          for (const sign of [-1, 1]) {
            const p = [...pts]
            p[j] = p[j]!.clone().addScaledVector(dir, step * sign)
            if (
              (j === 1 && p[j].clone().sub(s.av).dot(s.ta) < 0.001) ||
              (j === n - 2 && p[j].clone().sub(s.bv).dot(s.tb) < 0.001)
            )
              continue
            proposal(p)
          }
      }
      if (mark - cap < step * 0.01) break
    }
  }
  current.longest = cap
  return current
}

function report(
  spec: RouteSpec,
  c: RouteCandidate | undefined,
  reason: string | undefined,
  selected: SelectedRoutes,
): RouteReport {
  const { h, limits } = spec
  const base = {
    name: h.id,
    family: h.family,
    advice: advice(spec, c, reason),
    kind: h.kind || 'hose',
    lengthLimit: h.length,
    distance: roundFinite(spec.distance),
    maxBendDegPer10: roundFinite(limits.angle),
    minBendRadius: roundFinite(limits.radius),
    ...(h.strandDiameter && { strandDiameter: h.strandDiameter }),
    estimated: limits.estimated,
    ...(c && h.compactTail
      ? { compactTail: { minBendRadius: h.minBendRadius, toStraight: h.toStraight } }
      : {}),
  }
  if (!c) return { ok: false, ...base, reason }
  let sep = Infinity
  for (const other of selected.values())
    if (other !== c) sep = Math.min(sep, between(c.segments, other.segments))
  return {
    ...base,
    ok: true,
    ...(spec.arm &&
      h.swivel &&
      h.swivelAngle != null && {
        swivel: { ...h.swivel, angle: h.swivelAngle, from: h.from, fromAxis: h.fromAxis },
      }),
    ...(c.channel ? { deviceGuide: c.channel } : {}),
    length: roundFinite(c.path.length),
    ...(c.gravity ? { gravity: c.gravity } : {}),
    ...(c.backRun ? { backRun: roundFinite(c.backRun) } : {}),
    ...(c.joint ? { joint: c.joint } : {}),
    ...(c.longest ? { longest: roundFinite(c.longest), cores: h.cores } : {}),
    slack: round(h.length - Math.max(c.path.length, c.longest || 0)),
    side: round(c.wall),
    clearance: round(c.clearance),
    separation: round(sep),
    bendDegPer10: roundFinite(10 / (c.radius * radians)),
    tightestRadius: round(c.radius),
  }
}

// Optional cable exits are connector-local poses supplied by the part.
// Score them alongside all other routes, with the entire fitting reserved.
function fitModules(lines: ProposedWire[], scene: RouteScene) {
  const blocked = new Map<number, string>(),
    modules: (Barrier & { index: number; port: string })[] = []
  for (const [i, line] of lines.entries()) {
    const b = line?.module
    if (!b || !valid(b.min) || !valid(b.max)) continue
    const label = '滑轨供电模块'
    const hit = (q: Bounds) =>
      q.min.every((v, k) => Math.min(b.max[k]!, q.max[k]!) - Math.max(b.min[k]!, v) > 0.001)
    const bounds = scene.bounds
    if (
      bounds &&
      b.min.some((v, k) => v < bounds.min[k]! - epsilon || b.max[k]! > bounds.max[k]! + epsilon)
    ) {
      blocked.set(i, label + '超出机箱内壁')
      continue
    }
    const obstacle = scene.obstacles.find(hit)
    if (obstacle) {
      blocked.set(i, label + '遇到' + (obstacle.label || '邻件'))
      continue
    }
    for (const other of modules)
      if (hit(other)) {
        blocked.set(i, label + '与邻组重叠')
        blocked.set(other.index, label + '与邻组重叠')
      }
    modules.push({ ...b, label, index: i, port: 'cable-adapter:' + i })
  }
  for (const b of modules) if (!blocked.has(b.index)) scene.obstacles.push(b)
  for (const [i, line] of lines.entries()) {
    const reason = completeWire(line) && gpuPlugIssue(line, scene)
    if (reason) blocked.set(i, reason)
  }
  return blocked
}

function exitPaths(
  spec: RouteSpec | null | undefined,
  scene: RouteScene,
  budget: number,
  reason?: string,
): RouteBank {
  if (reason) return { choices: [], terminal: true, reason }
  if (!spec) return { choices: [], reason: '端点或尺寸缺失' }
  if (!spec.exits?.length) return findPaths(spec, scene, budget)
  const solutions = [spec, ...spec.exits].map((s) => findPaths(s, scene, budget))
  const choices = solutions
    .flatMap((s) => s.choices)
    .sort((a, b) => Number(!!b.guide) - Number(!!a.guide) || a.score - b.score)
  const freeChoices = solutions.flatMap((s) => s.freeChoices || []).sort((a, b) => a.score - b.score)
  const failure =
    solutions.find((s) => !s.terminal && s.reason !== '长度不足') ||
    solutions.find((s) => !s.terminal) ||
    solutions[0]!
  return { choices, freeChoices, terminal: solutions.every((s) => s.terminal), reason: failure.reason }
}

// Try the stock cable first, including the normal deeper whole-build search.
// Only unresolved lines with a known connector family offer another shape.
function recoverPower(
  selected: SelectedRoutes,
  candidates: RouteBank[],
  requests: Requests,
  scene: RouteScene,
  blocked: Map<number, string>,
) {
  const extras: CandidateBank = new Map()
  for (const [i, s] of requests.entries()) {
    if (!s?.h.termination || selected.has(i) || s.exits) continue
    const straightIssue =
      blocked.get(i) || (!candidates[i]!.choices.length ? candidates[i]!.reason : '与其他管线间距不足')
    const exits: RouteCandidate[] = []
    const supplyIssue = (s.h.commonPlug || s.h.plugs?.length === 2) && supplyBlocked(s.h, scene)
    const deviceIssue = gpuPlugIssue(s.h, scene, true)
    for (const fitting of elbowOptions(s.h, scene)) {
      if ((supplyIssue && !fitting.sourceElbow) || (deviceIssue && !fitting.elbow)) continue
      const alt = parse(fitting.h)
      if (!alt) continue
      Object.assign(alt, { guides: s.guides, fitting, straightIssue })
      const trial = fitting.sourceElbow
        ? { ...scene, obstacles: scene.obstacles.filter((b) => b.outlet !== s.h) }
        : scene
      const found = findPaths(alt, trial, 2600)

      for (const c of diversePaths(found.choices, 20)) {
        // Keep some slack for the longest of the separated conductors.
        const longest = longestConductor(c.path, alt.h)
        if (
          (alt.h.commonPlug || (alt.h.plugs?.length === 2 && !fitting.sourceElbow?.rim)) &&
          (longest == null || !(longest <= alt.h.length + epsilon))
        )
          continue
        c.longest = longest
        c.score += fitting.sourceElbow && fitting.elbow ? 40 : 0
        exits.push(c)
      }
    }
    if (exits.length)
      extras.set(
        i,
        exits.sort((a, b) => Number(!!b.guide) - Number(!!a.guide) || a.score - b.score),
      )
  }

  if (!extras.size) return selected
  const next = candidates.map((row, i) =>
    extras.has(i) ? { choices: [...row.choices, ...extras.get(i)!] } : row,
  )
  for (const [i, c] of selected) {
    if (c.spec.h.usage === 'chassis' && c.spec.h.chassisCircuit) {
      const options = findPaths(c.spec, scene, 6000)
      next[i] = { choices: [...next[i]!.choices, ...options.choices] }
    }
  }
  let fit = pack(next, requests)

  // A previously successful signal lead can be occupying the only viable
  // exit. Re-sample only those neighbours and keep their original choices.
  if (fit.size < viableRows(next, requests).length) {
    let retry = false
    for (const [i, c] of selected) {
      if (
        !c.spec.allowSlack ||
        c.spec.h.bundle ||
        c.spec.h.module ||
        ![...extras.values()].some((list) => list.every((alt) => !clearanceTest(alt.segments, c.segments)))
      )
        continue
      const bodies = [...extras.values()].flatMap((list) => list[0]?.spec.fitting?.bodies ?? [])
      const deeper = findPaths(c.spec, { ...scene, obstacles: [...scene.obstacles, ...bodies] }, 12000)
      if (!deeper.choices.length) continue
      next[i] = { choices: [...next[i]!.choices, ...deeper.choices] }
      retry = true
    }
    if (retry) {
      const joint = pack(next, requests)
      if (joint.size > fit.size) fit = joint
    }
  }
  // Never trade a connected line or a sealed pair for an optional plug.
  if (fit.size <= selected.size || [...selected.keys()].some((k) => !fit.has(k))) return selected
  for (const [i, c] of fit) {
    if (!c.spec.fitting) continue
    requests[i] = c.spec
    candidates[i] = { choices: extras.get(i)!.filter((q) => q.spec === c.spec) }
  }
  return fit
}

function initialRoutes(lines: ProposedWire[], world: RoutingWorld) {
  // Split supplies often share a tray opening with panel leads. Prefer
  // separated runs with their original plugs whenever a full set fits.
  // An explicit request for shared channels or separation takes precedence.
  let separated: RoutedWire[] | undefined
  if (
    world.separateWires == null &&
    world.tray?.windows?.length &&
    lines.some((h) => h?.kind === 'wire' && h.commonPlug && h.bundle)
  ) {
    const rearFeed = lines.some(
      (h) =>
        h?.kind === 'wire' &&
        h.psuPort &&
        h.cores &&
        completeWire(h) &&
        h.from[2] > world.tray!.plane &&
        h.to?.[2] < world.tray!.plane &&
        Math.abs(h.fromAxis?.[0]) > 0.999999 &&
        Math.abs(h.toAxis?.[1]) > 0.999999,
    )
    const crossing = lines.some(
      (h) =>
        h?.kind === 'wire' &&
        h.chassisCircuit &&
        completeWire(h) &&
        h.from[2] < world.tray!.plane &&
        h.to?.[2] > world.tray!.plane,
    )
    if (rearFeed || crossing) {
      separated = solveRoutes(lines, { ...world, separateWires: true })
      if (separated.every(({ report }) => report.ok && (rearFeed || (!report.elbow && !report.sourceElbow))))
        return separated
    }
  }
  const rows = solveRoutes(lines, world)
  if (needsSideBank(lines, rows, world, parse, wallDeficit)) {
    const strict = separated ?? solveRoutes(lines, { ...world, separateWires: true })
    if (strict.every((row) => row.report.ok)) return strict
  }
  return rows
}

// A coarse envelope can miss a valid route for the individual conductors.
// Try the assigned sockets through the installed pass before solving a
// whole new assembly. Keep both the original coarse and final connections
// when accepting a socket exchange.
export function solveFlexible(
  lines: ProposedWire[],
  world: RoutingWorld = {},
  finish: (rows: RoutedWire[]) => RoutedWire[] = (rows) => rows,
): RoutedWire[] {
  const first = initialRoutes(lines, world)
  const connected = first.map((row) => row.report.ok)
  const rows = finish(first)
  const failed = rows.flatMap((row, i) =>
    !connected[i] && !row.report.ok && lines[i]?.outletBank ? [i] : [],
  )
  let attempts = 0
  const retain = (next: RoutedWire[], i: number, j = i) => {
    if (!next[i]?.report.ok || !next[j]?.report.ok || connected.some((ok, k) => ok && !next[k]?.report.ok))
      return
    const fit = finish(next)
    if (fit[i]?.report.ok && fit[j]?.report.ok && rows.every((row, k) => !row.report.ok || fit[k]?.report.ok))
      return fit
  }
  for (const i of failed) {
    for (const outlet of lines[i]?.spareOutlets?.slice(0, 3) || []) {
      if (
        !outlet.psuPort ||
        lines.some((l) => l?.psuPort === outlet.psuPort) ||
        ![outlet.at, outlet.from, outlet.fromAxis].every(valid)
      )
        continue
      const trial = lines.slice()
      const current = lines[i]!
      if (!completeWire(current)) continue
      trial[i] = fittedLine(current, { outlet })
      const next = solveRoutes(trial, world)
      next[i]!.report.outlet = outlet
      const fit = retain(next, i)
      if (fit) return fit
    }
    for (let j = 0; j < lines.length; j++) {
      if (i === j) continue
      const pair = pairedOutlets(lines, i, j)
      if (!pair) continue
      if (++attempts > 4) return rows
      const next = solveRoutes(pair.trial, world)
      for (const [k, outlet] of pair.outlets) {
        next[k]!.report.outlet = outlet
        next[k]!.report.psuPort = outlet.psuPort
      }
      const fit = retain(next, i, j)
      if (fit) return fit
    }
  }
  return rows
}

// Dressing can lengthen the outer conductors even when the centreline
// fits. Recheck the final path and try shorter, collision-free alternatives
// before releasing a whole paired cable. Never report negative spare length
// on a connected wire with a documented budget.
function checkLoomLength(selected: SelectedRoutes, candidates: RouteBank[]) {
  const failed = new Set<number>()
  const over = (c: RouteCandidate) => {
    const { h } = c.spec
    if (!h.cores || !h.budget || !c.spec.allowSlack) return false
    c.longest = longestConductor(c.path, h)
    return Math.max(c.path.length, c.longest || 0) > h.length + epsilon
  }
  for (const [i, c] of selected) {
    if (!over(c)) continue
    const locked = [...selected].filter(([j]) => j !== i).map(([, v]) => v)
    const next = candidates[i]!.choices.filter((p) => p.spec === c.spec && p.path.length < c.path.length)
      .sort((a, b) => Number(!!b.backRun) - Number(!!a.backRun) || a.path.length - b.path.length)
      .find((p) => locked.every((q) => clearanceTest(p.segments, q.segments)) && !over(p))
    if (next) selected.set(i, next)
    else failed.add(i)
  }
  for (const i of failed) {
    const bundle = selected.get(i)?.spec.h.bundle
    if (bundle) for (const [j, c] of selected) if (c.spec.h.bundle === bundle) failed.add(j)
  }
  for (const i of failed) selected.delete(i)
  return failed
}
// The ordinary solver can prefer a short display-side crossing when a
// different wire is unrouteable. Try an isolated rear assignment as well.
// Never displace another successful plug, sealed loop or paired harness.
function backfeed(
  selected: SelectedRoutes,
  candidates: RouteBank[],
  requests: Requests,
  scene: RouteScene,
  blocked: Map<number, string>,
  check: CheckRoute,
) {
  const tray = scene.tray
  if (!tray?.channel || !tray.windows?.length) return
  const banks: CandidateBank = new Map()
  for (const [i, s] of requests.entries()) {
    if (
      !s ||
      s.h.family !== 'eps' ||
      !s.allowSlack ||
      s.h.bundle ||
      blocked.has(i) ||
      Math.abs(s.ta.x) < 0.99999 ||
      s.tb.z < 0.99999
    )
      continue
    const rear = (c: RouteCandidate) => rearTravel(c.segments, tray.plane) >= 0.6 * Math.abs(s.bv.y - s.av.y)
    if (selected.has(i) && rear(selected.get(i)!)) continue
    const rows: RouteCandidate[] = []
    const append = (c?: RouteCandidate | null) => {
      if (!c || !rear(c)) return
      const { h } = c.spec
      c.longest = longestConductor(c.path, h)
      if (!c.longest || c.longest > h.length + epsilon) return
      c.backRun = rearTravel(c.segments, tray.plane)
      rows.push(c)
    }
    for (const c of candidates[i]!.choices) append(c)
    for (const fitting of elbowOptions(s.h, scene)) {
      if (!fitting.elbow || fitting.sourceElbow) continue
      const alt = parse(fitting.h)
      if (!alt) continue
      Object.assign(alt, { guides: s.guides, fitting, straightIssue: '直头无法在背线通道内完成转弯' })
      upperReturn(alt, tray, requests, (points) => {
        append(check(alt, points))
        return rows.length >= 64
      })
    }
    if (rows.length) banks.set(i, rows)
  }
  if (!banks.size) return
  const required = [...selected.keys()].filter((i) => !banks.has(i))
  const active = new Set(banks.keys())
  // Re-pack neighbours only where their current path blocks a rear exit.
  for (const i of required) {
    const c = selected.get(i)!
    if (
      !c.spec.h.bundle &&
      c.spec.allowSlack &&
      [...banks.values()].some((list) => list.some((q) => !clearanceTest(q.segments, c.segments)))
    ) {
      active.add(i)
      const extra: RouteCandidate[] = []
      const alternate = c.spec.h.control ? headerReturn : accessoryReturn
      alternate(c.spec, tray, (points) => {
        const q = check(c.spec, points)
        if (
          !q ||
          q.path.length > c.spec.h.length ||
          (longestConductor(q.path, c.spec.h) ?? q.path.length) > c.spec.h.length
        )
          return
        q.backRun = rearTravel(q.segments, tray.plane)
        extra.push(q)
        return extra.length >= 16
      })
      banks.set(i, [
        c,
        ...extra,
        ...candidates[i]!.choices.filter(
          (q) =>
            q !== c &&
            q.spec === c.spec &&
            (!c.backRun || q.backRun) &&
            (!q.spec.h.budget || (longestConductor(q.path, q.spec.h) ?? q.path.length) <= q.spec.h.length),
        ),
      ])
    }
  }
  const locked = required.filter((i) => !active.has(i)).map((i) => selected.get(i)!)
  for (const [i, list] of banks) {
    banks.set(
      i,
      list.filter((c) => locked.every((other) => clearanceTest(c.segments, other.segments))),
    )
  }
  const keys = [...banks.keys()]
  const next = packSet(
    [...banks.values()].map((choices) => ({ choices })),
    keys.map((i) => requests[i] ?? null),
  )
  if (keys.some((id, k) => selected.has(id) && !next.has(k))) return
  for (const [j, c] of next) selected.set(keys[j]!, c)
}
function solveRoutes(lines: ProposedWire[], world: RoutingWorld): RoutedWire[] {
  const order = lines
  const chain = lines.filter(
    (h): h is Wire | LightLead =>
      !!h?.lightChain && !!h.from && !!h.fromAxis && h.length != null && h.radius != null,
  )
  if (chain.length) lines = lines.filter((h) => !h?.lightChain)
  const bounds = world.bounds
  const scene: RouteScene = {
    tray: world.tray,
    tower: world.tower,
    gravity: world.gravity,
    separateWires: world.separateWires === true,
    bounds: bounds && valid(bounds.min) && valid(bounds?.max) ? bounds : null,
    hoseBounds: world.hoseBounds,
    obstacles: (world.obstacles || []).filter((box) => valid(box?.min) && valid(box.max)),
  }
  const blocked = fitModules(lines, scene)
  const requests: Requests = lines.map((line, i) => {
    const make = (h: ProposedWire) => {
      const s = parse(h)
      if (s) s.guides = guidesFor(world.patterns, s.h)
      return s
    }
    if (!line?.module || !Array.isArray(line.outlets) || !line.outlets.length) return make(line)
    const [primary, ...exits] = line.outlets
      .slice(0, 4)
      .map((o, j) =>
        make({
          ...line,
          fromOwner: 'cable-adapter:' + i,
          from: o?.from,
          fromAxis: o?.fromAxis,
          exitIndex: j,
        }),
      )
      .filter((s) => s != null)
    if (primary) primary.exits = exits
    return primary ?? null
  })
  scene.bank = reserveBank(requests, scene)
  const candidates: RouteBank[] = requests.map((s, i) => {
    const bank = exitPaths(s, scene, 480, blocked.get(i))
    if (!s || bank.choices.length || bank.terminal || blocked.get(i)) return bank
    const edge = (model: RouteSpec) => {
      const tray = scene.tray
      if (!tray) return
      const found: RouteCandidate[] = []
      edgeRoutes(model, tray, (points) => {
        if (found.length >= 96) return
        const path = skeleton(points, model)
        const alt = path && inspect(path, model, scene, () => null)
        if (alt) {
          alt.backRun = rearTravel(alt.segments, tray.plane)
          found.push(alt)
        }
      })
      if (found.length) {
        bank.choices = found.sort((a, b) => a.path.length - b.path.length).slice(0, 12)
        // Keep the edge corridor for coarse packing. A valid departure
        // can still be seated strand by strand if another lead wins it.
        bank.edgeOnly = true
      }
    }
    edge(s)
    // Static loose cores can turn independently once clear of the plug.
    // Only relax an inferred tail, never a specified boot or bend limit.
    const { h } = s
    if (
      !bank.choices.length &&
      h.looseTail &&
      h.kind === 'wire' &&
      !h.boot &&
      !h.joint &&
      !h.module &&
      !h.minBendRadius &&
      !h.maxBendDegPer10 &&
      ['pwm', 'argb', 'panel'].includes(h.family ?? '')
    ) {
      const coreDiameter = Math.min(1.3, h.radius * 0.75)
      const compact = parse({
        ...h,
        compactTail: true,
        minBendRadius: 4 * coreDiameter,
        bendGrade: 'inferred',
        toStraight: Math.min(1, s.end),
      })
      if (!compact) return bank
      compact.guides = s.guides
      edge(compact)
    }
    return bank
  })
  swivelPair(requests, candidates, scene.hoseBounds ? { ...scene, bounds: scene.hoseBounds } : scene, {
    parse,
    point,
    skeleton,
    inspect,
    clearanceTest,
    boxGap,
    valid,
    pack,
  })
  let selected = pack(candidates, requests)
  // If every circuit already fits, spend extra samples only on panel
  // leads still crossing the display side. Keep the complete set on failure.
  const panel = (s?: RouteSpec | null) =>
    s?.h.owner === 'chassis' && s.h.chassisCircuit && s.h.usage === 'chassis'
  const needsRear = (s?: RouteSpec | null) => panel(s) || ['eps', 'atx'].includes(s?.h.family ?? '')
  const rearCount = (m: SelectedRoutes) =>
    [...m].filter(([i, c]) => needsRear(requests[i]) && c.backRun).length
  if (
    selected.size === lines.length &&
    scene.tray?.windows?.length &&
    [...selected].some(([i, c]) => needsRear(requests[i]) && !c.backRun)
  ) {
    const alternatives = candidates.map((entry, i) =>
      needsRear(requests[i]) ? exitPaths(requests[i], scene, 4000, blocked.get(i)) : entry,
    )
    const next = pack(alternatives, requests)
    if (next.size === selected.size && rearCount(next) > rearCount(selected)) selected = next
  }
  if (selected.size < lines.length) {
    for (const [i, s] of requests.entries()) {
      if (
        !s ||
        candidates[i]!.reason === '长度不足' ||
        candidates[i]!.terminal ||
        candidates[i]!.edgeOnly ||
        (candidates[i]!.prewired &&
          selected.has(i) &&
          !candidates.some(
            (entry, j) =>
              !selected.has(j) &&
              entry.choices.length &&
              entry.choices.every((c) => !clearanceTest(selected.get(i)!.segments, c.segments)),
          )) ||
        (selected.has(i) && !candidates.some((a, j) => a.choices.length && !selected.has(j)))
      )
        continue
      candidates[i] = exitPaths(s, scene, 4000, blocked.get(i))
    }
    const expanded = pack(candidates, requests)
    if (expanded.size >= selected.size) selected = expanded
  }
  // The larger choice set can exhaust a bounded joint search sooner.
  // Fall back to the unguided set if that connects more lines.
  if (selected.size < requests.filter(Boolean).length && requests.some((r) => r?.guides.length)) {
    const baseline = pack(
      candidates.map((c) => ({ choices: c.freeChoices || c.choices })),
      requests,
    )
    const quality = (m: SelectedRoutes) =>
      m.size + [...m.values()].filter((c) => !c.spec.allowSlack).length * (lines.length + 1)
    if (quality(baseline) > quality(selected)) selected = baseline
  }
  // If a panel lead prevents a complete assignment, find a feasible
  // backbone first. A peripheral must not displace power or a sealed loop.
  if (
    requests.some(panel) &&
    requests.some((s, i) => s && !panel(s) && candidates[i]!.choices.length && !selected.has(i))
  ) {
    // Drop a peripheral that cannot coexist with a fixed, scarce exit.
    // Keep the original candidate lists for diagnostics.
    const scarce = candidates.filter(
      (c, i) => !panel(requests[i]) && c.choices.length > 0 && c.choices.length <= 12,
    )
    const skip = new Set<number>()
    const viable = viableRows(candidates, requests)
    for (const i of viable) {
      if (!panel(requests[i])) continue
      if (
        scarce.some(
          (bank) =>
            !bank.choices.some((a) =>
              candidates[i]!.choices.some((b) => clearanceTest(a.segments, b.segments)),
            ),
        )
      )
        skip.add(i)
    }
    const subset = skip.size
      ? pack(
          candidates.map((c, i) => (skip.has(i) ? { choices: [] } : c)),
          requests,
        )
      : null
    if (subset && subset.size === viable.length - skip.size) selected = subset
    else {
      const reduced = candidates.map((c, i) => (panel(requests[i]) ? { choices: [] } : c))
      const core = pack(reduced, requests)
      if (core.size > [...selected.keys()].filter((i) => !panel(requests[i])).length) {
        const locked = [...core.values()]
        const open = candidates.map((c, i) =>
          !panel(requests[i])
            ? { choices: [] }
            : {
                choices: c.choices.filter((p) => locked.every((q) => clearanceTest(p.segments, q.segments))),
              },
        )
        selected = new Map([...core, ...pack(open, requests)])
      }
    }
  }
  const tools = { skeleton, inspect, clearanceTest, rearTravel, passesThrough, longestConductor }
  // Try a return along the rear wall before substituting an angled plug.
  if (scene.separateWires && selected.size < requests.length) {
    for (const [i, spec] of requests.entries()) {
      if (!spec || selected.has(i) || blocked.has(i) || !candidates[i]!.choices.length) continue
      const c = rearLane(spec, candidates[i]!.choices, scene, [...selected.values()], tools)
      if (!c) continue
      selected.set(i, c)
      candidates[i]!.choices.push(c)
    }
  }
  if (selected.size < requests.length) selected = recoverPower(selected, candidates, requests, scene, blocked)
  const check: CheckRoute = (s: RouteSpec, points: Vector3[]) => {
    const curve = skeleton(points, s)
    if (!curve) return
    const c = inspect(curve, s, scene, () => null)
    if (c) c.guide = s.guides.find((g) => !g.inactive && passesThrough(c.segments, g.via))
    return c ?? undefined
  }
  const separation = (a: RouteCandidate, b: RouteCandidate) => between(a.segments, b.segments)
  refinePowerRoutes(selected, scene, check, separation, gap)
  packSplitPower(selected, candidates, scene, check, tools, gap)
  alignBank(selected, scene, check, tools)
  for (const [i, c] of selected) {
    const locked = [...selected].filter(([k]) => k !== i).map(([, q]) => q)
    selected.set(i, trimLead(c, scene, locked))
  }
  refineEnds(selected, scene, tools)
  settleHoses(selected, candidates, scene, tools)
  dressRoutes(selected, scene, check, separation, gap, longestConductor)
  strapRoutes(selected, scene, tools)
  returnAtEdge(selected, requests, scene, check, clearanceTest)
  leanOverRim(selected, requests, candidates, scene, { ...tools, check })
  shareOpening(selected, candidates, scene, { ...tools, crossedSections })
  const tooLong = checkLoomLength(selected, candidates)
  backfeed(selected, candidates, requests, scene, blocked, check)
  dressPanel(selected, candidates, scene, { ...tools, check })
  if (scene.separateWires && selected.size < requests.length)
    for (const [i, s] of requests.entries()) {
      if (!s || selected.has(i) || blocked.has(i)) continue
      const c = bridgeBank(s, scene, check, selected, tools)
      if (c) selected.set(i, c)
    }
  // Prefer the rear trunk. Retry only unresolved groups and commit each
  // replacement atomically, keeping already connected equipment intact.
  if (scene.separateWires && selected.size < requests.length && !blocked.size) {
    const bank = { ...tools, check, completeBundle, crossedSections }
    routeBank(selected, candidates, requests, scene, blocked, bank)
    routePairedEPS(selected, candidates, requests, scene, blocked, bank)
    routeLowerBank(selected, requests, scene, blocked, bank)
  }
  const split = lines.length
  const chainFit = chain.length
    ? fitLightChain(chain, scene, selected, { valid, parse, boxGap, clearanceTest, pack, exitPaths })
    : undefined
  if (chain.length) {
    lines = lines.concat(chain)
    for (const j of chain.keys()) {
      const c = chainFit?.solution.get(j)
      if (c) selected.set(split + j, c)
      requests.push(c?.spec ?? null)
      candidates.push({ choices: c ? [c] : [], reason: '灯线对接头和所有支线未能同时就位' })
    }
  }
  const results = requests.map((s, i) => {
    const candidate = selected.get(i)
    const reason =
      !candidate && tooLong.has(i)
        ? '最长芯线超出线长预算'
        : !candidates[i]!.choices.length
          ? candidates[i]!.reason
          : s?.h.bundle
            ? s.allowSlack
              ? '两条分支未能同时接通'
              : '进回水管未能同时接通'
            : '与其他管线间距不足'
    const line = lines[i]!
    const row: RouteReport = s
      ? report(candidate?.spec || s, candidate, reason, selected)
      : {
          ok: false,
          name: line?.id,
          kind: line?.kind,
          family: line?.family,
          unassessed: !!line?.unassessed,
          reason: line?.unavailable || reason,
        }
    // Preserve hard connector and placement failures for the strand solver.
    if (world.installed && !candidate && (candidates[i]!.terminal || !s || blocked.has(i)))
      row.blockedConnector = true
    if (row.blockedConnector && !blocked.has(i) && candidates[i]!.exitWall) row.exitWall = true
    // A wire can have a geometric solution with no documented cable length.
    // Keep electrical evidence on failed and pending rows as well.
    if (candidate && scene.tray && line.kind === 'wire') {
      const through = crossedSections(candidate, scene.tray)
      if (through.length) row.through = through
      if (candidate.route) {
        row.routeLabel = candidate.route.label
        row.routeEvidence = candidate.route.evidence || []
      }
    }
    if (candidate && Number.isInteger(candidate.spec.h.exitIndex)) {
      row.exitIndex = candidate.spec.h.exitIndex
      if (typeof line.module?.source === 'string') row.moduleSource = line.module.source
      row.exit = candidate.spec.h.from
      row.exitAxis = candidate.spec.h.fromAxis
    }
    // The card-local key defines insertion, independent of case rotation
    // or where the cable leaves the back of the plug.
    if (line?.family === 'gpu' && line.toAxis) {
      const plug = line.commonPlug || line.plugs?.at(-1)
      if (plug?.keyed) {
        row.matingAxis = plug.axis
        if (!candidate && gpu16Lead(line.termination)) {
          row.noVerifiedElbow = true
          if (line.angledReferences?.length) row.angledReferences = line.angledReferences
          const wall = scene.bounds && axialSpace(plug, scene.bounds)
          if (wall != null && wall < plug.depth) {
            row.axisToWall = roundFinite(wall)
            row.straightDepth = plug.depth
          }
        }
        if (line.socketTilt != null && line.socketTilt > 0.01 && line.socketTilt < 89.99)
          row.socketTilt = roundFinite(line.socketTilt)
      }
    }
    if (line?.outletBank || line?.psuPort) row.psuPort = line.psuPort
    if (line?.chassisCircuit)
      Object.assign(row, {
        chassisCircuit: line.chassisCircuit,
        note: line.note,
        psuPort: line.psuPort,
        partSource: line.partSource,
      })
    if (SignalPlug.is(line?.family, SignalPlug.PWM)) {
      row.hub = line.hub
      if (line.factoryHarness) {
        row.prewired = true
        row.factoryRoute = !!candidate?.factory
        row.factoryGrade = line.factoryHarness.grade
      }
      row.control = line.control
      const {
        slot,
        slots,
        usage,
        device,
        location,
        header,
        headerAmps,
        sharedControl,
        defaultSpeed,
        amps,
        ratedAmps,
        ampBasis,
        ledAmps,
        startingCurrent,
        note,
        datumGrade,
        headerSource,
        ratingSource,
        labelSource,
        source,
        budget,
        nativeLength,
      } = line
      Object.assign(row, {
        slot,
        slots,
        usage,
        device,
        location,
        header,
        headerAmps,
        sharedControl,
        defaultSpeed,
        amps,
        ratedAmps,
        ampBasis,
        ledAmps,
        startingCurrent,
        note,
        datumGrade,
        headerSource,
        ratingSource,
        labelSource,
        leadSource: source,
        available: budget,
        nativeLength,
        trialTurn: !row.ok && reason !== '长度不足' ? line.trialTurn : undefined,
        lengthLimit: budget,
        slack: budget ? row.slack : null,
      })
    }
    // An expansion card's auxiliary USB lead is a mechanical route only.
    // Carry the relevant instance and evidence through failures as well.
    if (line?.family === 'pcie' && line.owner === 'aic') {
      const {
        slot,
        location,
        port,
        device,
        psuPort,
        cardSource,
        note,
        leadNote,
        sampleSource,
        source,
        overall,
        budget,
      } = line
      Object.assign(row, {
        slot,
        location,
        port,
        device,
        psuPort,
        cardSource,
        note,
        leadNote,
        sampleSource,
        leadSource: source,
        overall,
        available: budget,
      })
    }
    if (candidate?.spec.fitting) {
      const { h, straightIssue } = candidate.spec
      Object.assign(row, {
        elbow: candidate.spec.fitting.elbow,
        sourceElbow: candidate.spec.fitting.sourceElbow,

        straightIssue,
        ...(h.overall ? { overall: h.overall, leadSource: h.source } : {}),
        available: h.budget,
        lengthLimit: h.length,
      })
    }
    if (line?.lightChain) {
      Object.assign(row, {
        header: line.header,
        slot: line.slot,
        usage: line.usage,
        leadSource: line.source,
        note: line.note,
        available: line.budget,
        datumGrade: line.datumGrade,
      })
      if (candidate) {
        row.chainEnd = { to: candidate.spec.h.to, toAxis: candidate.spec.h.toAxis }
        if (i === split && chainFit) row.lightLoom = { plugs: chainFit.plugs, forks: chainFit.forks }
      }
    }
    return { path: candidate?.path, report: row }
  })
  if (!chain.length) return results
  let regular = 0,
    aux = split
  return order.map((h) => results[h?.lightChain ? aux++ : regular++]!)
}

export type ChainTools = {
  valid: typeof valid
  parse: typeof parse
  boxGap: typeof boxGap
  clearanceTest: typeof clearanceTest
  pack: typeof pack
  exitPaths: typeof exitPaths
}
export type SwivelTools = Omit<ChainTools, 'exitPaths'> & {
  point: typeof point
  skeleton: typeof skeleton
  inspect: typeof inspect
}
