import type { SampledPath, Wire, Pair, Plug } from './types.ts'
// All distances in mm. These are physical routing witnesses, not an electrical pinout.
import { Vector3, Quaternion } from 'three'
import { gpuPlugPins } from './pcie.ts'
const vec = (a: number[]) => new Vector3(...a)
const smooth = (t: number) => t * t * (3 - 2 * t)

export function grid(rows: number[], dx: number, dy = dx, y0 = 0) {
  return rows.flatMap((n, j) =>
    Array.from({ length: n }, (_, i): [number, number] => [
      (i - (n - 1) / 2) * dx,
      (j - (rows.length - 1) / 2) * dy + y0,
    ]),
  )
}
// An injection-moulded 12+4 housing uses the narrow ridge for sense leads.
// The two tails on a 24-position connector converge inside shared boots.
// Branch placement is illustrative, including any doubled terminal entries.
function pins(n: number, sharedEnd = false): readonly (readonly [number, number])[] {
  if (n === 16) return gpuPlugPins
  if (n === 18 && sharedEnd)
    return grid([7, 7], 4.2).flatMap(([x, y]): Pair[] =>
      Math.abs(Math.abs(x) - 8.4) < 0.01
        ? [
            [x - 0.96, y],
            [x + 0.96, y],
          ]
        : [[x, y]],
    )
  return grid([n / 2, n / 2], 4.2)
}

// Six conductors may terminate in an eight-position modular housing.
// Keying and unused positions vary by PSU. End the visible wires inside
// one boot rather than selecting two nominally empty cavities.
export function fitting(n: number, p: Pick<Plug, 'pitch' | 'pins' | 'sata'>) {
  if (n === 5) {
    const count = p.sata ? 15 : p.pins === 6 ? 6 : 5
    const pitch = p.sata ? 1.27 : p.pitch || 4.2
    return { count, pitch, cavities: grid(count === 6 ? [3, 3] : [count], pitch), boot: count !== 5 }
  }
  const count = n === 6 && p.pins === 8 ? 8 : n
  const pitch = [6, 8, 10, 18].includes(n) && p.pitch != null && p.pitch > 0 ? p.pitch : 4.2
  const cavities = n === 16 ? gpuPlugPins : grid([count / 2, count / 2], pitch)
  return { count, pitch, cavities, boot: count !== n }
}
function entries(n: number, p: Pick<Plug, 'tether' | 'pitch' | 'pins' | 'sata'>, sharedEnd: boolean) {
  if (n === 5) {
    if (p.tether || p.pins === 6) return grid([2, 3], 1.89)
    return grid([5], p.sata ? 3.6 : p.pitch || 4.2)
  }
  if (sharedEnd || ![6, 8, 10, 18].includes(n)) return pins(n, sharedEnd)
  const { cavities, boot } = fitting(n, p)
  return boot ? grid([3, 3], 2.12) : cavities
}
// The lead budget reserves the full plug and its exit allowance. Only
// the first part is a moulding. Exposed body length is an estimate based
// on the 15 mm loose plug with the nose seated inside the header.
export const gpuShell = (d: number) => Math.min(d, 8.9)
// The plug depth already includes some exposed lead. A manufacturer
// specifying a straight exit measures from the end of the housing, not
// from the port or from that virtual anchor. Preserve larger clearances.
export function nativeStraight<
  T extends {
    exitGuide?: Wire['exitGuide']
    boot?: Wire['boot'] | boolean
    fromStraight: number
    toStraight: number
  },
>(rule: T, start: number, finish: number): Omit<T, 'exitGuide'> & { exitGuide?: Wire['exitGuide'] } {
  const { exitGuide, ...plain } = rule
  if (
    rule.boot ||
    !exitGuide ||
    !Number.isFinite(exitGuide.mm) ||
    exitGuide.mm <= 0 ||
    typeof exitGuide.source !== 'string' ||
    !exitGuide.source.startsWith('https://') ||
    ![start, finish].every((d) => Number.isFinite(d) && d > 0)
  )
    return plain
  const extra = (depth: number, existing: number) =>
    Math.max(existing || 0, exitGuide.mm + gpuShell(depth) - depth)
  return {
    ...plain,
    exitGuide,
    fromStraight: extra(start, rule.fromStraight),
    toStraight: extra(finish, rule.toStraight),
  }
}
export const gpuWireRadius = (i: number) => (i >= 12 ? 0.54 : 0.95)

export const modelCoreDiameter = (n: number) => (n === 18 ? 1.62 : 1.704)

function pack(n: number) {
  if (n === 16) return [...grid([4, 4, 4], 2.18, 2.18, 0.39), ...grid([4], 1.52, 0, -3.67)]
  const rows = { 5: [2, 3], 6: [3, 3], 8: [3, 2, 3], 10: [3, 4, 3], 18: [3, 4, 4, 4, 3] }[n]
  return rows && grid(rows, 1.89)
}
// A factory side exit keeps the packed bundle all the way into its
// ferrules. The wider keyed pin grid belongs to the mating face only.
export function elbowOutlet(n: number, p: Pick<Plug, 'elbow'>) {
  if (p.elbow?.axis && p.elbow.up && (n === 6 || n === 8 || n === 10 || n === 18))
    return { ...p.elbow, axis: p.elbow.axis, up: p.elbow.up, holes: pack(n), inset: 0.4 }
}

export function localBasis(p: Pick<Plug, 'up' | 'axis'>) {
  const z = vec(p.axis).normalize(),
    x = vec(p.up).cross(z).normalize()
  return { x, y: z.clone().cross(x), z }
}

// Match purely geometric entries to the cross section with a minimum-cost
// assignment. A crossed pair would increase the sum of squared travel.
function assign(section: Pair[], ports: readonly (readonly [number, number])[]) {
  if (section.length > ports.length) throw new Error('Insufficient connector positions')
  // One-based rows and columns. The zero cell is the matching sentinel.
  const n = section.length,
    alloc = () => new Float64Array(n + 1)
  const u = alloc(),
    v = alloc(),
    p = alloc(),
    prev = alloc()
  for (let i = 1; i <= n; i++) {
    p[0] = i
    const best = alloc().fill(Infinity),
      seen = alloc()
    let j = 0
    do {
      seen[j] = 1
      const r = p[j]!,
        [x, y] = section[r - 1]!
      let shift = Infinity,
        next = 0
      for (let k = 1; k <= n; k++)
        if (!seen[k]) {
          const port = ports[k - 1]!
          const d = (x - port[0]) ** 2 + (y - port[1]) ** 2 - u[r]! - v[k]!
          if (d < best[k]!) {
            best[k] = d
            prev[k] = j
          }
          if (best[k]! < shift) {
            shift = best[k]!
            next = k
          }
        }
      for (let k = 0; k <= n; k++) {
        if (seen[k]) {
          u[p[k]!]! += shift
          v[k]! -= shift
        } else best[k]! -= shift
      }
      j = next
    } while (p[j])
    do {
      const k = prev[j]!
      p[j] = p[k]!
      j = k
    } while (j)
  }
  const result: (readonly [number, number])[] = []
  for (let j = 1; j <= n; j++) result[p[j]! - 1] = ports[j - 1]!
  return result
}

export function conductorPaths(path: SampledPath, h: Wire, insideShell = true) {
  const n = h.cores
  if (n == null) return
  const layout = pack(n)
  if (!layout || !h.plugs?.[0]) return
  const plug = h.commonPlug || h.plugs[1] || h.tail
  if (!plug?.up || !h.plugs[0].up) return
  const outlet = elbowOutlet(n, plug)
  const origin = elbowOutlet(n, h.plugs[0])
  const head = localBasis(origin || h.plugs[0]),
    tail = localBasis(outlet || plug)
  // Rotate the whole cross section by parallel transport. Reinitializing
  // the normal at each corner twists the leads at close-to-vertical runs.
  const frames: { p: Vector3; z: Vector3; s: number; x: Vector3; y: Vector3 }[] = [],
    L = path.length,
    q = new Quaternion()
  const knots = new Set([0, L])
  // A sampled centreline has no analytic pieces. Its full span still needs
  // parallel-transport frames, including the section between the two crimps.
  const spans = path.pieces.length ? path.pieces : [{ start: 0, end: L, radius: 1 }]
  for (const piece of spans) {
    const steps = Math.max(1, Math.ceil((piece.end - piece.start) / (piece.radius ? 2.0 : 4)))
    for (let i = 0; i < steps; i++) knots.add(piece.start + ((piece.end - piece.start) * i) / steps)
  }
  // A fixed SATA pigtail fans in from five pins in a single row. Allow
  // the outer wires to converge gradually instead of kinking at the crimp.
  const wideTail = h.tail?.tether && h.family === 'sata' && h.plugs?.[0]?.pins === 5
  const a = wideTail
    ? Math.min(0.29 * L, 24)
    : Math.min(0.29 * L, n === 18 ? 25 : 17, (h.fromStraight ?? 0) + 4)
  const b = Math.min(0.29 * L, n === 18 ? 23 : 16, (h.toStraight ?? 0) + 5)
  for (let i = 1; i <= 14; i++) {
    knots.add((a * i) / 14)
    knots.add(L - (b * i) / 14)
  }
  let last = head.z,
    normal = head.x.clone()
  for (const s of [...knots].sort((x, y) => x - y)) {
    if (frames.length && s - frames.at(-1)!.s < 0.01 && s !== L) continue
    const z = path.getTangent(s / L),
      p = path.getPoint(s / L)
    normal.applyQuaternion(q.setFromUnitVectors(last, z)).normalize()
    frames.push({ p, z, s, x: normal.clone(), y: z.clone().cross(normal) })
    last = z
  }
  // Both ends face into the harness. End-view coordinates are mirrored
  // across the vertical axis of the receiving plug.
  const end = frames.at(-1)!
  const turn = Math.atan2(-tail.x.dot(end.y), -tail.x.dot(end.x))
  const first = assign(layout, origin?.holes || entries(n, h.plugs[0], false))
  const twin = n === 8 && plug.pins === 16 && h.commonPlug
  const offset = twin && !outlet ? vec(h.to).sub(vec(twin.at)).dot(tail.x) : 0
  const endPins = offset
    ? gpuPlugPins.filter(([x]) => x * offset > 0).map(([x, y]): Pair => [x - offset, y])
    : entries(n, plug, !!h.commonPlug)
  const final = assign(
    layout,
    (outlet?.holes || endPins).map(([x, y]) => [-x, y]),
  )
  const radii = layout.map((_, i) => (n === 16 ? gpuWireRadius(i) : modelCoreDiameter(n) / 2))
  const scale = Math.min(
    1,
    h.radius / Math.max(...layout.map(([x, y]: [number, number], i) => Math.hypot(x, y) + radii[i]!)),
  )
  const tracks = layout.map((_, i): { radius: number; points: Vector3[] } => ({
    radius: radii[i]! * scale,
    points: [],
  }))
  for (const { s, p, x, y } of frames) {
    const entrance = s < a,
      amount = entrance ? 1 - smooth(s / a) : s > L - b ? smooth((s - L + b) / b) : 0
    const u = Math.max(0, Math.min(1, (s - a) / (L - b - a)))
    let theta = turn * smooth(u)
    const lay = path.pieces[0]?.roll
    if (lay) {
      const S = (t: number) => smooth(Math.max(0, Math.min(1, t)))
      const middle = S((u - 0.12) / 0.76)
      theta += lay[0]! * (S(u / 0.12) - middle) + lay[1]! * (middle - S((u - 0.88) / 0.12))
    }
    const sn = Math.sin(theta),
      cs = Math.cos(theta)
    for (const [i, [xx, yy]] of layout.entries()) {
      const [px, py] = entrance ? first[i]! : final[i]!
      // Allow the wires to open sideways before two pin rows settle
      // into four or five stacked rows. Linear interpolation pinches the
      // inner diagonals even with a collision-free centreline.
      const loose =
        outlet && !entrance ? 1 : 1 + (n === 16 ? 0.25 : n === 18 ? 0.29 : 0.08) * 4 * amount * (1 - amount)
      const u = xx * scale * (1 - amount) * loose + px * amount,
        v = yy * scale * (1 - amount) * loose + py * amount
      tracks[i]!.points.push(
        p
          .clone()
          .addScaledVector(x, u * cs - v * sn)
          .addScaledVector(y, v * cs + u * sn),
      )
    }
  }
  if (insideShell && origin)
    for (const { points } of tracks) points.unshift(points[0]!.clone().addScaledVector(head.z, -origin.inset))
  if (insideShell && outlet) {
    for (const { points } of tracks)
      points.push(points.at(-1)!.clone().addScaledVector(tail.z, -outlet.inset))
  }
  if (insideShell && 'depth' in plug && typeof plug.depth === 'number' && (n === 16 || twin)) {
    // Extend the insulated conductors inside the rigid exit allowance.
    // These runs are axial, remain within the reserved connector box,
    // and do not extend the solved path or change either bend constraint.
    const start = h.plugs[0].depth,
      finish = plug.depth
    for (const { points } of tracks) {
      if (!origin && n === 16 && start > gpuShell(start))
        points.unshift(points[0]!.clone().addScaledVector(head.z, gpuShell(start) - start - 0.16))
      if (!outlet && finish > gpuShell(finish))
        points.push(
          points
            .at(-1)!
            .clone()
            .addScaledVector(tail.z, gpuShell(finish) - finish - 0.16),
        )
    }
  }
  return tracks
}

// Measure only the portion between the two cable exits. The short
// extensions drawn inside closed GPU plug housings do not consume slack.
// A captive motor pigtail can have three or four wires and just one plug.
// It has a free-run budget, but no second pin grid to map to the first.
export function hasPinFrames(h: Wire) {
  return !!(h.cores && h.plugs?.[0]?.up && (h.commonPlug || h.plugs[1] || h.tail)?.up)
}
export function withFlexibleCores(h: Wire) {
  // Use the existing insulated-wire model only for unsleeved, unrated
  // motherboard leads with physical contacts at both ends.
  if (
    !h?.installed ||
    h.kind !== 'wire' ||
    !['eps', 'atx'].includes(h.family ?? '') ||
    h.cores == null ||
    ![8, 10, 18].includes(h.cores) ||
    !hasPinFrames(h) ||
    h.strandDiameter ||
    h.boot ||
    h.minBendRadius ||
    h.maxBendDegPer10
  )
    return h
  return { ...h, strandDiameter: modelCoreDiameter(h.cores), bendGrade: 'inferred' }
}
export function longestConductor(path: SampledPath, h: Wire) {
  if (!hasPinFrames(h)) return
  const tracks = conductorPaths(path, h, false)
  if (!tracks?.length) return
  let max = 0
  for (const { points } of tracks) {
    let length = 0
    for (let j = 1; j < points.length; j++) length += points[j]!.distanceTo(points[j - 1]!)
    max = Math.max(max, length)
  }
  return max
}
