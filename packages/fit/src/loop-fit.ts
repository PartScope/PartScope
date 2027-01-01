import type { OBB } from 'three/addons/math/OBB.js'
import { map3 } from './axes.ts'
import type { RouteScene, Wire, RouteSpec, RouteBank } from './routes.ts'
import type { SwivelTools, Barrier, RouteCandidate, HosePose, HoseTools, Triple } from './types.ts'
import type { Vector3 } from 'three'
import { Vector3 as V } from 'three'
import { wireClearance } from './specs-power.ts'
import { straightPlugShell } from './power-elbows.ts'

// A coarse cell map for the iterative hints only. The exact path inspector
// still checks the entire scene, including each outlet's own crimp.
export function nearby(room: RouteScene, h: Wire) {
  const cell = 22
  const radius = h.radius + 1
  const byCell = new Map<number, Barrier[]>(),
    large: Barrier[] = []
  const key = (x: number, y: number, z: number) => x * 65536 + y * 256 + z
  for (const q of room.obstacles) {
    if (q.port && (q.port === h.toOwner || q.port === h.fromOwner)) continue
    const min = map3(q.min, (u) => Math.floor((u - radius) / cell))
    const max = map3(q.max, (u) => Math.floor((u + radius) / cell))
    if (
      min.some((v, i) => !Number.isSafeInteger(v) || !Number.isSafeInteger(max[i]!) || max[i]! - v > 80) ||
      max.reduce((n, v, i) => n * (v - min[i]! + 1), 1) > 4096
    ) {
      large.push(q)
      continue
    }
    for (let x = min[0]; x <= max[0]; x++)
      for (let y = min[1]; y <= max[1]; y++)
        for (let z = min[2]; z <= max[2]; z++) {
          const id = key(x, y, z)
          if (!byCell.has(id)) byCell.set(id, [])
          byCell.get(id)!.push(q)
        }
  }
  if (large.length) for (const bins of byCell.values()) bins.push(...large)
  return (x: number, y: number, z: number) =>
    byCell.get(key(Math.floor(x / cell), Math.floor(y / cell), Math.floor(z / cell))) || large
}

// In a narrow side cavity a fixed-length loop sometimes has to leave the
// block in the direction opposite its final destination. Find proposals
// by least squares, with independent elbow angles and three movable bends.
// The residuals are ONLY search hints. Every proposal goes back through
// the normal exact length, fitting, bend, body and cable tests.
const axis = (p: number[]) => new V(...p)
function solveSystem(A: number[][], b: number[]) {
  if (A.length !== b.length || !A.every((row) => row.length === b.length))
    throw new RangeError('Invalid linear system')
  for (let i = 0; i < b.length; i++) {
    const m = A[i]!,
      d = m[i]!
    for (let j = i + 1; j < b.length; j++) {
      const ratio = A[j]![i]! / d
      for (let k = i; k < b.length; k++) A[j]![k]! -= ratio * m[k]!
      b[j]! -= ratio * b[i]!
    }
  }
  for (let i = b.length - 1; i >= 0; i--) {
    for (let j = i + 1; j < b.length; j++) b[i]! -= A[i]![j]! * b[j]!
    b[i]! /= A[i]![i]!
  }
  return b
}

// With fixed fittings only the straight runs and interior bends can move.
// The optional spatial index accelerates the search, never the final test.
type OccupiedHose = ReturnType<typeof occupied>
type Near = ReturnType<typeof nearby>
type Contact = { i: number; dist: number; x: number; y: number; z: number }
type Solution = { x: number[]; result: RouteCandidate }
export function adjust(
  request: RouteSpec,
  room: RouteScene,
  pose: HosePose | null,
  tools: HoseTools,
  seed: number[],
  others: OccupiedHose[],
  warmup: true,
  near?: Near,
): { x: number[]; loss: number } | null
export function adjust(
  request: RouteSpec | undefined | null,
  room: RouteScene,
  pose: HosePose | null,
  tools: HoseTools,
  seed: number[],
  others?: OccupiedHose[],
  warmup?: false,
  near?: Near,
): Solution | null
export function adjust(
  input: RouteSpec | undefined | null,
  room: RouteScene,
  pose: HosePose | null,
  tools: HoseTools,
  seed: number[],
  others: OccupiedHose[] = [],
  warmup = false,
  near?: Near,
) {
  if (!input || !room.bounds || seed.length < 3 || seed.length % 3 !== 0 || (pose && !input.h.swivel))
    return null
  const request = input
  const { h, minR: r, start: leadIn, end } = request,
    pivot = pose ? axis(h.swivel!.pivot) : request.a
  const k = h.radius,
    joint = pose && axis(h.swivel!.axis).normalize(),
    up = request.ta,
    rest = request.a.clone().sub(pivot),
    out = request.tb,
    bv = request.bv
  // Keep a little margin above the specified radius to allow the final
  // analytic arc length solve to move in either direction.
  const rad = r + 0.72,
    lo = pose ? ((h.swivel!.min * Math.PI) / 180) * r : 0,
    hi = pose ? ((h.swivel!.max * Math.PI) / 180) * r : 0
  const obstacles = room.obstacles.filter((o) => o.port !== h.toOwner)
  const dense = others.length > 0
  const pad = dense ? 0.56 : 0.6,
    arcSteps = pose ? (dense ? 14 : 9) : 20,
    lineSteps = pose ? (dense ? 14 : 8) : 24
  // x = [swivel * radius, lead0, lead1, interior vertices]
  function model(x: number[]) {
    const angle = x[0]! / r,
      n = pose ? up.clone().applyAxisAngle(joint!, angle) : up
    const a = pose ? rest.clone().applyAxisAngle(joint!, angle).add(pivot) : request.a
    const av = a.clone().addScaledVector(n, leadIn)
    const p = [av, av.clone().addScaledVector(n, x[1]!)]
    for (let i = 3; i < x.length; i += 3) p.push(new V(x[i]!, x[i + 1]!, x[i + 2]!))
    p.push(bv.clone().addScaledVector(out, x[2]!), bv)
    const count = p.length - 1
    let excess = end + leadIn - h.length
    const trim = [0],
      dir: Vector3[] = [],
      len: number[] = [],
      pts = [a],
      arcs: { theta: number; side: Vector3 }[] = []
    for (let i = 0; i < count; i++) {
      const d = p[i + 1]!.clone().sub(p[i]!)
      const s = d.length()
      if (s < 1e-5) return null
      dir.push(d.multiplyScalar(1 / s))
      len.push(s)
      excess += s
      if (i) {
        const dot = dir[i - 1]!.dot(d),
          theta = Math.acos(Math.max(-0.99999, Math.min(0.999999999, dot))),
          cut = rad * Math.tan(0.5 * theta)
        trim.push(cut)
        excess += theta * rad - 2 * cut
        arcs.push({
          theta,
          side: d
            .clone()
            .addScaledVector(dir[i - 1]!, -dot)
            .normalize(),
        })
      }
    }
    trim.push(0)
    const err = [
      excess,
      Math.min(0, x[0]! - lo),
      Math.min(0, hi - x[0]!),
      Math.min(0, x[1]! - 5),
      Math.min(0, x[2]! - 5),
    ]
    for (let i = 0; i < count; i++) {
      const straight = len[i]! - trim[i]! - trim[i + 1]!
      err.push(Math.min(0, straight - 0.15))
      const start = p[i]!.clone().addScaledVector(dir[i]!, trim[i]!)
      for (let j = 0; j <= lineSteps; j++)
        pts.push(start.clone().addScaledVector(dir[i]!, (straight * j) / lineSteps))
      if (i < count - 1) {
        const bend = p[i + 1]!.clone().addScaledVector(dir[i]!, -trim[i + 1]!),
          { theta, side } = arcs[i]!
        for (let j = 1; j < arcSteps; j++) {
          const q = (theta * j) / arcSteps
          pts.push(
            bend
              .clone()
              .addScaledVector(dir[i]!, rad * Math.sin(q))
              .addScaledVector(side, rad * (1 - Math.cos(q))),
          )
        }
      }
    }
    return { pts, err, p, rows: [] as Contact[] }
  }
  const { min, max } = room.bounds
  const active = (m: NonNullable<ReturnType<typeof model>>) => {
    const { pts, err } = m,
      rows: { i: number; dist: number; x: number; y: number; z: number }[] = []
    const add = (i: number, dist: number, x: number, y: number, z: number) => {
      if (dist < 0) rows.push({ i, dist, x, y, z })
    }
    for (let i = 0; i < pts.length; i++) {
      const v = pts[i]!,
        { x, y, z } = v
      const R = k + pad
      add(i, x - min[0] - R, 1, 0, 0)
      add(i, y - min[1] - R, 0, 1, 0)
      add(i, z - min[2] - R, 0, 0, 1)
      add(i, max[0] - x - R, -1, 0, 0)
      add(i, max[1] - y - R, 0, -1, 0)
      add(i, max[2] - z - R, 0, 0, -1)
      for (const o of near ? near(x, y, z) : obstacles) {
        if (
          x < o.min[0] - R ||
          x > o.max[0] + R ||
          y < o.min[1] - R ||
          y > o.max[1] + R ||
          z < o.min[2] - R ||
          z > o.max[2] + R
        )
          continue
        const d = [o.min[0] - x, x - o.max[0], o.min[1] - y, y - o.max[1], o.min[2] - z, z - o.max[2]]
        // Use the radial normal near box edges. A face-only hint can
        // trap a fixed outlet at a corner, where no swivel is available.
        if (!pose && d.some((t) => t > 0)) {
          const dx = Math.max(d[1]!, 0) - Math.max(d[0]!, 0)
          const dy = Math.max(d[3]!, 0) - Math.max(d[2]!, 0)
          const dz = Math.max(d[5]!, 0) - Math.max(d[4]!, 0)
          const len = Math.hypot(dx, dy, dz)
          add(i, len - R, dx / len, dy / len, dz / len)
          continue
        }
        const dist = Math.max(...d),
          j = d.indexOf(dist),
          s = j % 2 ? 1 : -1
        add(i, dist - R, j <= 1 ? s : 0, j === 2 || j === 3 ? s : 0, j > 3 ? s : 0)
      }
      for (const other of others) {
        const gap = k + other.r + wireClearance + pad
        for (const seg of other.parts) {
          if (
            x < seg.min[0] - gap ||
            x > seg.max[0] + gap ||
            y < seg.min[1] - gap ||
            y > seg.max[1] + gap ||
            z < seg.min[2] - gap ||
            z > seg.max[2] + gap
          )
            continue
          const diff = v.clone().sub(seg.a)
          diff.addScaledVector(seg.u, -Math.max(0, Math.min(1, diff.dot(seg.u) / seg.sq)))
          const dist = diff.length()
          if (dist < gap && dist > 1e-5) add(i, dist - gap, diff.x / dist, diff.y / dist, diff.z / dist)
        }
      }
    }
    m.rows = rows
    return rows.reduce(
      (sum, d) => sum + d.dist ** 2,
      err.reduce((sum, d) => sum + d * d, 0),
    )
  }
  let x = seed.slice(),
    damping = 0.01,
    m = model(x)
  if (!m) return null
  let loss = active(m)
  let n = 0
  for (; n < (dense ? 30 : 26) && loss > 0.0001; n++) {
    const p = x.length,
      cols: number[][] = []
    for (let j = 0; j < p; j++) {
      const xx = [...x]
      xx[j]! += 0.0002
      const b = model(xx)
      if (!b) return null
      const vec = b.err.map((v, i) => (v - m!.err[i]!) * 5000)
      for (const row of m.rows) {
        const s = b.pts[row.i]!,
          t = m.pts[row.i]!
        vec.push(((s.x - t.x) * row.x + (s.y - t.y) * row.y + (s.z - t.z) * row.z) * 5000)
      }
      cols.push(vec)
    }
    const dot = (u: number[], v: number[]) => {
      let z = 0
      for (let j = 0; j < u.length; j++) z += u[j]! * v[j]!
      return z
    }
    const rhs = [...m.err, ...m.rows.map((o) => o.dist)]
    const H = cols.map((u, i) => cols.map((v, j) => dot(u, v) + (i === j ? damping : 0))),
      g = cols.map((u) => -dot(u, rhs))
    const dx = solveSystem(H, g)
    let trial = false
    const limit = Math.min(1, 26 / Math.max(...dx.map(Math.abs)))
    for (const t of [1, 0.5, 0.2, 0.08]) {
      const xx = x.map((v, i) => v + t * limit * dx[i]!)
      if (Math.min(xx[1]!, xx[2]!) <= 1e-4) continue
      const mm = model(xx)
      if (!mm) continue
      const l = active(mm)
      if (l + 1e-10 < loss) {
        x = xx
        m = mm
        loss = l
        trial = true
        damping = Math.max(1e-5, damping * 0.52)
        break
      }
    }
    if (!trial) {
      damping *= 8
      if (damping > 1e4) break
    }
  }
  if (warmup) return { x, loss }
  const spec = pose ? pose(request, ((x[0]! / r) * 180) / Math.PI) : request
  if (!spec) return null
  const path = tools.skeleton(m.p, spec)
  if (!path) return null
  const result = tools.inspect(path, spec, room, () => null)
  if (!result || others.some((q) => !tools.clearanceTest(result.segments, q.src))) return null
  return { x, result }
}

// Work in the connector frame, not in a case-specific coordinate system.
// A seed sweeps down from the water block towards the panel and returns
// along the radiator. Try both a broad turn and a turn under the block.
function seeds(s: RouteSpec, room: RouteScene, pose: HosePose, mode: number) {
  if (!room.bounds || !s.h.swivel) return []
  const { h, minR: r } = s,
    front = s.ta,
    up = s.tb.clone().negate()
  if (Math.abs(front.dot(up)) > 0.001) return []
  const along = up.clone().cross(front).normalize()
  if (along.dot(s.bv.clone().sub(s.av)) < 0) along.negate()
  const limit = (n: Vector3) =>
    n.toArray().reduce((v, b, i) => v + b * room.bounds![b < 0 ? 'min' : 'max']![i]!, 0) - h.radius
  const outer = limit(front),
    bottom = -limit(s.tb),
    top = s.bv.dot(up) - h.radius
  const sign = axis(h.swivel!.axis).cross(front).dot(s.tb) > 0 ? 1 : -1
  // A quarter turn of the cold plate may align the hinge with the
  // radiator normal. In this pose the elbow sweeps sideways, so begin
  // at rest and let the constrained fit adjust each angle independently.
  const lateral = Math.abs(axis(h.swivel!.axis).dot(up)) > 0.001
  const starts = lateral ? [pose(s, 0)].filter((x) => x != null) : []
  for (let i = 1; i <= 6; i++) {
    const aim = pose(s, sign * i * 10)
    if (aim) starts.push(aim)
  }
  if (!starts.length) return []
  const results: number[][] = []
  let state = 34532
  const random = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296
  const world = (x: number, y: number, z: number) =>
    along.clone().multiplyScalar(x).addScaledVector(up, y).addScaledVector(front, z).toArray()
  for (let i = 0; i < 10; i++) {
    const t = Array.from({ length: 14 }, random)
    const a = starts[Math.floor(t[0]! * starts.length)]!
    const x = a.av.dot(along),
      z = outer - r * 0.33 * t[3]!
    let p: Triple, q: Triple, w: Triple
    if (mode === 0) {
      const u = x + r * (2 + 1.6 * t[9]!)
      p = world(u, bottom + r * 0.4 * t[10]!, z)
      q = world(u - r * (0.9 + 1.7 * t[11]!), top - r * (0.11 + 0.9 * t[12]!), z)
      w = world(a.bv.dot(along) - r * 1.45, top - r * (0.4 + 0.7 * t[13]!), a.bv.dot(front))
    } else {
      p = world(x - r * (0.4 + t[10]!), bottom + r * (0.87 * t[9]! - 0.2), z)
      q = world(x + r * (0.34 + t[11]!), bottom + r * (0.7 * t[12]! + 0.3), z)
      w = world(x + r * (1.3 + 0.8 * t[13]!), top - r * 0.9, z - r * 0.3)
    }
    results.push([
      (((a.h.swivelAngle ?? 0) * Math.PI) / 180) * r,
      r * (0.9 + 0.7 * t[1]!),
      r * 1.14,
      ...p,
      ...q,
      ...w,
    ])
  }
  return results
}

export function occupied(q: RouteCandidate) {
  const parts = q.segments
    .filter((s) => s.u.lengthSq() > 1e-10)
    .map(({ a, b, u }) => ({
      a,
      u,
      sq: u.lengthSq(),
      min: a.clone().min(b).toArray(),
      max: a.clone().max(b).toArray(),
    }))
  return { r: q.spec.h.radius, parts, src: q.segments }
}

// Fit the stiff, high-current harness first. Relax the outermost hose
// against it, then the other hose against both. Leave low-current leads
// free to re-pack around the final pair. Never publish only one tube.
export function fitLoop(
  ids: number[],
  requests: (null | RouteSpec)[],
  banks: RouteBank[],
  room: RouteScene,
  pose: HosePose,
  tools: SwivelTools,
) {
  const pair = ids.map((i) => requests[i])
  if (
    pair.length !== 2 ||
    !pair.every((s): s is RouteSpec => s != null && !!s.h.swivel) ||
    !ids.every((i) => banks[i])
  )
    return
  if (
    pair.some(
      (s) =>
        s.allowSlack ||
        !(s.minR > 0 && s.free > s.minR * 2) ||
        s.distance > s.h.length + 2 * s.a.distanceTo(axis(s.h.swivel!.pivot)),
    )
  )
    return
  // Fan-out at the wide modular connector is not a round bundle yet.
  // Reserve the complete plugs, including the lip before the rows converge.
  const rest = requests.filter((s): s is RouteSpec => !!s && !pair.includes(s))
  const plugs: ((Barrier & { obb: OBB }) | undefined)[] = []
  for (const { h } of rest) {
    const list = Array.isArray(h.plugs) ? h.plugs.slice(0, 4) : []
    if (h.commonPlug) list.push(h.commonPlug)
    for (const [i, p] of list.entries()) {
      const shell = straightPlugShell(p)
      if (!shell) continue
      plugs.push(shell)
      if (i === 0 && h.family === 'atx' && p.pitch != null && p.pitch > 0 && p !== h.commonPlug) {
        plugs.push(
          straightPlugShell({
            ...p,
            at: map3(p.at, (v, j) => v + p.axis[j] * p.depth),
            size: [p.size[0] * 0.96, p.size[1] * 0.92],
            depth: Math.min(7, h.fromStraight || 7),
          }),
        )
      }
    }
  }
  const installed = { ...room, obstacles: [...room.obstacles, ...plugs.filter((x) => x != null)] }
  // First pack the available leads, except the long, flexible pump
  // return and lighting chain, which can change lanes round the water tank.
  const pre = rest.map((s) =>
    s.h.usage === 'pump' || s.h.family === 'argb' ? { choices: [] } : banks[requests.indexOf(s)]!,
  )
  const placed = tools.pack(pre, rest)
  const power = Array.from(placed.values())
    .filter((c) => ['eps', 'atx', 'gpu', 'ac'].includes(c.spec.h.family ?? ''))
    .map(occupied)
  const lower = pair[0]!.av.clone().sub(pair[1]!.av).dot(pair[0]!.tb) >= 0 ? 0 : 1
  const local = pair.map((s) => nearby(installed, s.h))
  const solve = (j: number, mode: number, env = room) => {
    const s = pair[j]!,
      out: Solution[] = []
    const warm = env === installed ? local[j] : nearby(env, s.h)
    for (const seed of seeds(s, room, pose, mode)) {
      const start = adjust(s, env, pose, tools, seed, [], true, warm)
      if (!start) continue
      const c = adjust(s, installed, pose, tools, start.x, power, false, local[j])
      if (c) out.push(c)
      if (out.length === 4) break
    }
    return out
  }
  const match = (low: Solution[], high: Solution[]) => {
    const safe = (a: Solution, b: Solution) => tools.clearanceTest(a.result.segments, b.result.segments)
    for (const a of low)
      for (const b of high) {
        const other = safe(a, b)
          ? b
          : adjust(
              pair[1 - lower]!,
              installed,
              pose,
              tools,
              b.x,
              [...power, occupied(a.result)],
              false,
              local[1 - lower],
            )
        if (!other || !safe(a, other)) continue
        for (const j of [0, 1]) {
          const bank = banks[ids[j]!]!
          bank.terminal = true
          bank.freeChoices = bank.choices = [(j === lower ? a : other).result]
        }
        return true
      }
    return false
  }
  let low = solve(lower, 1)
  if (!low.length) low = solve(lower, 0, installed)
  if (!low.length) return
  let high = solve(1 - lower, 0)
  if (!high.length) high = solve(1 - lower, 0, installed)
  if (match(low, high) || !high.length) return
  // A thin accessory may deflect both trial bends into the same lane.
  // Warm up against the larger solids, then optimise and inspect each
  // candidate against *all* installed parts, connectors and power leads.
  const thickness = Math.min(...pair.map((s) => s.h.radius)) / 2
  const bulk = room.obstacles.filter((o) => o.port || o.max.every((u, k) => u - o.min[k]! >= thickness))
  if (bulk.length === room.obstacles.length) return
  const rough = { ...room, obstacles: bulk }
  const lowerTurns = solve(lower, 1, rough)
  if (match(lowerTurns, high)) return
  const upperTurns = solve(1 - lower, 0, rough)
  match([...low, ...lowerTurns], upperTurns)
}
