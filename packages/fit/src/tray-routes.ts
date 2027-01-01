import type {
  RouteSpec,
  CableTray,
  RouteScene,
  CheckRoute,
  SelectedRoutes,
  Separation,
  Capsule,
  WireGate,
  ChassisInfo,
  Barrier,
  Pair,
  TrayChannel,
  RouteCandidate,
} from './types.ts'
// Routing space lives in case millimetres. A rear channel must be
// documented on the installed tray. The search is seeded by its usable
// depth, then cuts actual windows out of the installed obstacle set.
import type { Matrix4 } from 'three'
import { Vector3, Box3 } from 'three'

type RoutingSection = NonNullable<ChassisInfo['routing']>['zones'][number]
type TrayCheck = (points: Vector3[]) => RouteCandidate | undefined | null
type Spine = CableTray & { channel: TrayChannel }
type SpineScene = RouteScene & { tray: Spine }
const hasChannel = (scene: RouteScene): scene is SpineScene => !!scene.tray?.channel
function physicalSection(dst: WireGate, z: RoutingSection, move?: Matrix4) {
  const axisAfter = (i?: number) => {
    if (i == null || ![0, 1, 2].includes(i)) return
    if (!move) return i
    const n = new Vector3().setComponent(i, 1).transformDirection(move)
    const k = n.toArray().findIndex((v) => Math.abs(v) > 1 - 1e-9)
    if (k >= 0) return k
  }
  // An oblique aperture's bounding box is not free space. Carry the
  // physical plane only if all three local directions remain axial.
  if (move && [0, 1, 2].some((i) => axisAfter(i) == null)) return
  const axis = axisAfter(z.axis)
  if (axis != null) dst.axis = axis
  if (z.open === true) dst.open = true
  for (const key of ['gate', 'tieSlot'] as const) {
    const p = z[key]
    if (
      !p ||
      !Array.isArray(p.at) ||
      !Array.isArray(p.size) ||
      p.at.length !== 3 ||
      p.size.length !== 3 ||
      !p.at.every(Number.isFinite) ||
      !p.size.every((n) => Number.isFinite(n) && n > 0)
    )
      continue
    const at = new Vector3(...p.at),
      size = new Vector3(...p.size)
    if (move) {
      new Box3().setFromCenterAndSize(at, size).applyMatrix4(move).getSize(size)
      at.applyMatrix4(move)
    }
    const box = { at: at.toArray(), size: size.toArray() }
    if (key === 'tieSlot' && 'axis' in p) {
      const slot = axisAfter(p.axis)
      if (slot != null && [p.maxWidth, p.maxThickness].every((n) => Number.isFinite(n) && n > 0))
        dst.tieSlot = { ...box, axis: slot, maxWidth: p.maxWidth, maxThickness: p.maxThickness }
    } else if (axis != null) dst.gate = box
  }
}

export function traySpace(
  routing: ChassisInfo['routing'],
  moves: Map<string, Matrix4>,
  hidden: Set<string>,
  board?: Vector3,
) {
  if (!board || routing?.version !== 1 || !Array.isArray(routing.zones)) return
  const channels: TrayChannel[] = [],
    windows: WireGate[] = [],
    anchors: WireGate[] = [],
    passages: WireGate[] = []
  const zones = routing.zones.slice(0, 128)
  const extra = Array.isArray(routing.passages) ? routing.passages.slice(0, 192) : []
  for (const [index, z] of [...zones, ...extra].entries()) {
    if (
      !z ||
      // A visible segment near a plug must not become the spine of the
      // wiring tray, a cable tie or a cut in a solid panel.
      z.guideOnly ||
      hidden.has(z.owner) ||
      !['channel', 'window', 'anchor'].includes(z.role) ||
      !Array.isArray(z.at) ||
      !Array.isArray(z.size) ||
      z.at.length !== 3 ||
      z.size.length !== 3 ||
      ![...z.at, ...z.size].every(Number.isFinite) ||
      z.size.some((d) => d <= 0)
    )
      continue
    const at = new Vector3(...z.at)
    const move = moves.get(z.owner)
    const size = new Vector3(...z.size)
    if (move) new Box3().setFromCenterAndSize(at, size).applyMatrix4(move).getSize(size)
    if (move) at.applyMatrix4(move)
    const entry: WireGate = {
      id: z.id,
      owner: z.owner,
      label: z.label,
      at: at.toArray(),
      size: size.toArray(),
    }
    if (z.branch === true) entry.branch = true
    if (z.style) entry.style = z.style
    if (z.thickness != null && Number.isFinite(z.thickness) && z.thickness > 0) entry.thickness = z.thickness
    physicalSection(entry, z, move)
    if (index >= zones.length) {
      if (z.role === 'window' && entry.axis != null) passages.push(entry)
    } else if (z.role === 'anchor') {
      if (z.owner) anchors.push(entry)
    } else if (z.role === 'window') windows.push(entry)
    else if (at.z < board.z && at.z + size.z / 2 < board.z) channels.push({ ...entry, depth: size.z })
  }
  // A chassis can expose measured apertures without a dedicated cable spine.
  // Retain their actual cross sections for the free-space search.
  if (!channels.length && ![...windows, ...passages].some((q) => q.gate)) return
  channels.sort((a, b) => a.at[2] - b.at[2])
  let spine = channels.filter((q) => !q.branch)
  if (!spine.length) spine = channels
  return {
    channel: spine[Math.floor(spine.length / 2)],
    channels,
    windows,
    anchors,
    passages,
    plane: board.z,
  }
}

// Subtract every installed volume across the depth of the opening. Retain
// both open margins and punched passages. The lead must turn through the
// window with its full section; the rounded sweep is tested again later.
function passages(
  obstacles: Barrier[],
  y: number,
  from: number,
  to: number,
  r: number,
  lo: number,
  hi: number,
) {
  const slots: Pair[] = [[lo, hi]]
  for (const { min, max } of obstacles) {
    if (
      y + r < min[1] ||
      y - r > max[1] ||
      to + r < min[2] ||
      from - r > max[2] ||
      min[0] > hi ||
      max[0] < lo
    )
      continue
    for (let i = slots.length - 1; i >= 0; i--) {
      const [left, right] = slots[i]!
      if (left >= max[0] || right <= min[0]) continue
      slots.splice(i, 1)
      if (min[0] - left > 2 * r) slots.push([left, min[0]])
      if (right - max[0] > 2 * r) slots.push([max[0], right])
    }
  }
  return slots.map(([a, b]: [number, number]) => (a + b) / 2)
}

export function sample(k: number, base: number) {
  let n = k + 1,
    v = 0,
    w = 1
  for (; n > 0; n = Math.floor(n / base)) v += (n % base) * (w /= base)
  return v
}
// The PSU faces along the case floor. Find tangent exits to a real
// rear cavity and return through the tray windows. A narrow EPS window
// can be closer to a board socket than the diameter of the return bend:
// intersect it obliquely instead of lowering the bend-radius requirement.

// Thread a marked strap where the backing run crosses its span. The
// finite width of both folded lips matters even for oblique runs. Only
// the area inside the strap can guide a bundle. Owner removal or motion
// changes these points before the search.
function strapPass(
  s: RouteSpec,
  tray: CableTray,
  back: Vector3,
  turn: Vector3,
  propose: (ps: Vector3[]) => void,
) {
  const r = s.minR,
    rho = s.h.radius
  const delta = turn.clone().sub(back)
  for (const a of tray.anchors) {
    const [w, h, d] = a.size
    const cross = w > h ? 'y' : 'x',
      along = w > h ? 'x' : 'y'
    const width = Math.max(w, h),
      length = Math.min(w, h)
    if (d < 2 * rho || width < 2 * rho || Math.abs(delta[cross]) <= length + 2 * r) continue
    const mid = new Vector3(...a.at)
    const k = (mid[cross] - back[cross]) / delta[cross]
    if (k <= 0 || k >= 1 || Math.min(k, 1 - k) * Math.abs(delta[cross]) < length / 2 + 0.9 * r) continue
    const point = back.clone().lerp(turn, k)
    if (Math.abs(point.z - mid.z) > d || Math.abs(point[along] - mid[along]) > width * 0.5 + r * 0.55)
      continue
    const dir = Math.sign(delta[cross])
    const height = d * 0.5 - rho - 0.28
    if (height < 0) continue
    mid.z = Math.max(mid.z - height, Math.min(mid.z + height, point.z))
    const side = Math.sign(point[along] - mid[along]) || 1
    const room = width * 0.5 - rho - 0.42
    if (room < 0) continue
    const start = mid[along]
    for (const lane of [side * room, side * room * 0.44, 0, -side * room]) {
      mid[along] = start + lane
      const v = mid.clone(),
        u = mid.clone()
      u[cross] -= dir * (length * 0.5 + 0.48 * r)
      v[cross] += dir * (length * 0.5 + 0.48 * r)
      propose([u, v])
    }
  }
}
// A long window beyond the board edge can be reached from the floor by
// an S bend between parallel tangents. For offset D <= 2R two opposite
// arcs give D = 2R(1-cos theta). Larger offsets add a straight middle.
// This preserves the connector lead-ins and the entire U turn above the
// socket, even when a plane change has to fit through two narrow ribs.
function floorTransition(s: RouteSpec, y: number, z: number, run: number, radius: number) {
  const { av, ta } = s
  const d = Math.hypot(y - av.y, z - av.z)
  if (d < 0.01) return
  const theta = Math.acos(Math.max(0, 1 - d / (2 * radius)))
  const cut = Math.tan(theta / 2) * radius
  const q = av.clone().addScaledVector(ta, run + cut)
  const e = new Vector3(av.x + ta.x * (run + 2 * radius * Math.sin(theta) - cut), y, z)
  return [av, q, e]
}

function outerRise(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, h, minR: r } = s,
    { tray } = scene,
    found: RouteCandidate[] = []
  const dx = Math.sign(ta.x),
    dy = Math.sign(bv.y - av.y),
    wire = h.radius
  const rear = tray.channel.at[2],
    half = tray.channel.depth / 2 - wire
  if (half <= 0 || r <= 0 || Math.abs(bv.y - av.y) < 4 * r) return found
  const windows = tray.windows.filter(
    (w) =>
      w.size[0] > 2 * r &&
      w.size[1] > 3 * r &&
      Math.abs(w.at[2] - tray.plane) < w.size[2] &&
      dx * (w.at[0] - bv.x) > 0 &&
      Math.abs(w.at[1] - bv.y) < w.size[1] * 0.5 + r,
  )
  for (const { at, size } of windows) {
    const lip = at[0] - dx * size[0] * 0.5
    const lane = dx * (lip - av.x)
    if (lane < 2.6 * r || lane > s.free || dx * (lip - bv.x) > 1.65 * r) continue
    for (let k = 0; k < (deep ? 1640 : 420); k++) {
      const x = lip + dx * r * (-0.04 + sample(k, 2) * 0.52)
      const y = av.y + dy * r * (0.76 + sample(k, 3) * 1.35)
      const z = rear + half * (-0.17 + sample(k, 5) * 1.1)
      const prefix = floorTransition(s, y, z, sample(k, 7) * r, r * 1.003)
      if (!prefix) continue
      const top = bv.z + r * (1.001 + 0.081 * sample(k, 19))
      const outer = bv.x + dx * r * (1.17 + 0.47 * sample(k, 11))
      const forward = bv.y - dy * r * (0.71 + 0.95 * sample(k, 13))
      const rise = bv.y - dy * r * (2.36 + 2.8 * sample(k, 17))
      const depth = rear + half * (-0.16 + 1.1 * sample(k, 23))
      const c = check([
        ...prefix,
        new Vector3(x, y, z),
        new Vector3(x, rise, depth),
        new Vector3(outer, forward, top),
        new Vector3(bv.x, bv.y, top),
        bv,
      ])
      if (!c) continue
      const behind = rearTravel(c.segments, tray.plane)
      if (behind < Math.max(2 * r, 0.24 * s.distance)) continue
      c.backRun = behind
      c.score += wire / Math.max(0.45, c.clearance + 0.25)
      found.push(c)
      if (found.length >= (deep ? 170 : 52)) return found
    }
  }
  return found
}

// A floor-mounted modular supply needs two independent turns: cross the
// deck before the long climb and return at an exposed window or over a
// free upper lip. The actual deck, board, rails and fans remain obstacles.
function deckClimb(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, minR: r, h } = s
  const { plane, channel, windows } = scene.tray
  const dy = Math.sign(bv.y - av.y)
  if (Math.abs(bv.y - av.y) < 6 * r || channel.at[2] >= plane || !windows.length) return []
  const top = h.family === 'eps',
    margin = h.radius + 0.55
  const outside = top ? Math.max(...windows.map((w) => dy * w.at[1] + w.size[1] / 2)) : 0
  const exits = top
    ? [null]
    : windows.filter(
        ({ at, size }) =>
          size[1] > 2 * r &&
          size[0] > margin * 2 &&
          Math.abs(at[0] - bv.x) < 2.5 * r &&
          Math.abs(at[1] - bv.y) < size[1] / 2 + r,
      )
  if (!exits.length || (top && Math.abs(dy * bv.y - outside) > 2 * r)) return []
  const found: RouteCandidate[] = []
  // Some top openings share their cross-section with radiator fittings.
  // Return between adjacent hoses, pitching toward the headers only after
  // clearing the rim. A single long diagonal on the rear can save enough
  // of the lead for the last bend.
  if (top) {
    for (const sign of [1, -1])
      for (const side of [1.86, 2.06, 2.17, 2.34])
        for (const pitch of [0, 0.68, 0.9])
          for (const height of [0.49, 0.61, 0.36])
            for (const lane of [0.57, 0.62, 0.38, 0.1]) {
              const y = dy * (outside + height * r)
              const x = bv.x + sign * r * side
              const z = channel.at[2] - channel.depth * lane
              const high = bv.z + 1.004 * r
              const start = av.clone().addScaledVector(ta, r * 1.01)
              for (const [shift, run] of [
                [0, 2.48],
                [0.41, 2.55],
                [0.04, 2.32],
                [-0.28, 2.02],
                [0.55, 2.69],
              ] as const) {
                const lift = new Vector3(start.x + ta.x * shift * r, av.y + dy * run * r, z)
                const c = check([
                  av,
                  start,
                  lift,
                  new Vector3(x, y, z),
                  new Vector3(x, y - dy * pitch * r, high),
                  new Vector3(bv.x, bv.y, high),
                  bv,
                ])
                if (!c) continue
                c.backRun = rearTravel(c.segments, plane)
                if (c.backRun < 0.6 * Math.abs(bv.y - av.y)) continue
                c.score += h.radius / Math.max(0.5, c.clearance + 0.25)
                found.push(c)
              }
            }
  }
  // Two ATX tails approaching the same grommet must clear each other
  // at both the deck and the socket. Sweep independent lateral lanes
  // and slanted returns, with the wider turn starting farther up the tray.
  if (!top)
    for (const entry of exits) {
      if (!entry) continue
      for (const start of [1.28, 2.12, 1.52, 1.9]) {
        for (const lead of [1.67, 1.22, 0.88]) {
          for (const gap of [1.73, 2.38, 1.95]) {
            for (const lane of [-0.12, 0.12, 0]) {
              const x = entry.at[0] + lane * entry.size[0]
              const y = Math.max(entry.at[1] - entry.size[1] / 2 + margin, bv.y - dy * r * gap)
              if (Math.abs(y - entry.at[1]) + margin > entry.size[1] / 2) continue
              const high = bv.z + 1.05 * r
              const rise = av.x + ta.x * start * r
              const depth = channel.at[2]
              const win = new Vector3(x, y, entry.at[2])
              for (const pitch of [0.15, 0, 0.36]) {
                const axis = new Vector3(x - bv.x, y - bv.y, 0).normalize().multiplyScalar(pitch).setZ(1)
                const c = check([
                  av,
                  av.clone().addScaledVector(ta, r * 1.03),
                  new Vector3(rise, av.y + dy * r * lead, depth),
                  new Vector3(rise, av.y + dy * r * 2.72, depth),
                  win.clone().addScaledVector(axis, depth - win.z),
                  win.clone().addScaledVector(axis, high - win.z),
                  new Vector3(bv.x, bv.y, high),
                  bv,
                ])
                if (!c) continue
                c.backRun = rearTravel(c.segments, plane)
                if (c.backRun < 0.6 * Math.abs(bv.y - av.y)) continue
                c.score += h.radius / Math.max(0.5, c.clearance + 0.25)
                found.push(c)
              }
            }
          }
        }
      }
    }
  const max = deep ? 1280 : 256
  for (let k = 0; k < max && found.length < (deep ? 64 : 20); k++) {
    const entry = exits[k % exits.length]
    const z = channel.at[2] + (sample(k, 5) - 0.64) * channel.depth
    if (z > plane - margin) continue
    const dz = av.z - z
    const launch = av.clone().addScaledVector(ta, r * (1.01 + sample(k, 7) * 0.23))
    const rise = launch.x + ta.x * r * (sample(k, 3) * 1.13 - (top ? 0.35 : 0.1))
    const yy = av.y + dy * r * (0.42 + sample(k, 11) * 1.53)
    const lift = new Vector3(rise, yy, z)
    const deck = new Vector3(rise, av.y + dy * r * (2.49 + sample(k, 13) * 1.04), z)
    if (Math.hypot(dz, yy - av.y) < r * 0.75) continue
    const x = entry
      ? entry.at[0] + (sample(k, 2) * 2 - 1) * (entry.size[0] / 2 - margin)
      : bv.x + (k % 2 ? 1 : -1) * (1.94 + sample(k, 17) * 0.5) * r
    const y = entry
      ? bv.y + (k % 2 ? 1 : -1) * r * (1.33 + sample(k, 17) * 0.8)
      : dy * (outside + margin + sample(k, 2) * 0.59 * r)
    if (entry && Math.abs(y - entry.at[1]) > entry.size[1] / 2 - margin) continue
    const high = bv.z + r * (1.002 + 0.19 * sample(k, 19))
    const c = check([
      av,
      launch,
      lift,
      deck,
      new Vector3(x, y, z),
      new Vector3(x, y, high),
      new Vector3(bv.x, bv.y, high),
      bv,
    ])
    if (!c) continue
    c.backRun = rearTravel(c.segments, plane)
    if (c.backRun < 0.6 * Math.abs(bv.y - av.y)) continue
    c.score += h.radius / Math.max(0.5, c.clearance + 0.25)
    found.push(c)
  }
  return found
}

// A rear fan lead must turn inward below the support ear before climbing
// over the tray. Keep the long leg on the rear side, clear of the fan bank.
function rearFanRim(s: RouteSpec, scene: SpineScene, check: TrayCheck) {
  const { av, bv, ta, tb, minR: r, h } = s
  const { plane, windows, channel } = scene.tray
  if (
    h.family !== 'pwm' ||
    av.z >= plane ||
    bv.z <= plane ||
    Math.abs(ta.x) < 0.999 ||
    tb.z < 0.999 ||
    Math.abs(bv.y - av.y) < 8 * r
  )
    return []
  const dy = Math.sign(bv.y - av.y),
    dx = Math.sign(bv.x - av.x)
  if (!dx) return []
  const edge = Math.max(...windows.map((w) => dy * w.at[1] + w.size[1] / 2))
  if (Math.abs(edge - dy * bv.y) > 5 * r) return []
  const result: RouteCandidate[] = []
  for (const step of [1.16, 1.4])
    for (const level of [0.85, 1.21, 0.65])
      for (const depth of [0, 0.5, 0.72, 0.29])
        for (const offset of [-2.5, 2.5, 4.1, -4.1]) {
          const x = av.x + ta.x * step * r,
            y = dy * (edge + level * r),
            z = channel.at[2] - depth * channel.depth
          const through = bv.x + offset * r,
            high = bv.z + r * 1.12
          const c = check([
            av,
            new Vector3(x, av.y, av.z),
            new Vector3(x, av.y, z),
            new Vector3(x, y - dy * r * 8, z),
            new Vector3(x + dx * r * 3.5, y - dy * r * 3.2, z),
            new Vector3(through - dx * r * 2.7, y - dy * r * 3.2, z),
            new Vector3(through, y, z),
            new Vector3(through, y, high),
            new Vector3(bv.x, bv.y, high),
            bv,
          ])
          if (!c) continue
          c.backRun = rearTravel(c.segments, plane)
          result.push(c)
        }
  return result
}
// On wide boards the two nearest vertical slots may both be behind PCB.
// Retain the original nearest paths and one aperture beyond the CPU edge.
export function supplyOpenings(
  tray: CableTray,
  bv: Vector3,
  av: Vector3,
  margin: number,
  radius: number,
  family?: string,
) {
  const distance = ({ at }: WireGate) => Math.hypot(at[0] - bv.x, at[1] - bv.y)
  const ranked = tray.windows
    .filter((w) => {
      const { at, size } = w
      return (
        Math.abs(at[2] - tray.plane) <= size[2] &&
        size[0] > 2 * margin &&
        size[1] > 2 * margin &&
        distance(w) < 5 * radius + Math.hypot(size[0], size[1]) * 0.5
      )
    })
    .sort((a, b) => distance(a) - distance(b))
  const openings = ranked.slice(0, 2)
  if (family === 'eps') {
    const upper = ranked.find(
      (w) => w.axis === 2 && w.size[0] > w.size[1] && (w.at[1] - bv.y) * (bv.y - av.y) > 0,
    )
    if (upper && !openings.includes(upper)) openings.push(upper)
  }
  return openings
}
function floorPower(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene,
    wire = h.radius
  const { plane, channel } = tray,
    rear = channel.at[2],
    span = channel.depth / 2 - wire
  const margin = wire + 0.33
  const result: RouteCandidate[] = []
  if (span <= 0 || rear + wire >= plane || !tray.windows?.length) return result
  if (h.family === 'sata') return toHub(s, scene, check, deep)
  if (tb.z < 0.9999 || !['atx', 'eps'].includes(h.family ?? '')) return result
  result.push(...deckClimb(s, scene, check, deep))
  if (h.family === 'atx') result.push(...outerRise(s, scene, check, deep))
  if (result.length >= (deep ? 40 : 16)) return result
  const openings = supplyOpenings(tray, bv, av, margin, r, h.family)
  const extremeY = Math.sign(bv.y - av.y) || 1
  const edge = tray.windows.length
    ? Math.min(...tray.windows.map((q) => (q.at[1] - av.y) * extremeY).filter((y) => y > 0))
    : Infinity

  // A fan-out at a row of adjacent modular sockets needs a second
  // shoulder before it can reach the tray. Give the upper bank a lane
  // towards the board and the lower bank one towards the case floor.
  // The direction, pitch, reach and through point all follow the real
  // sockets, opening and minimum bend radius. Never assume a case SKU.
  const count = deep ? (h.family === 'eps' ? 6200 : 4096) : 192
  for (let k = 0; k < count; k++) {
    const u = sample(k, 2),
      v = sample(k, 3),
      w = sample(k, 5),
      l = sample(k, 7)
    for (const { at, size } of openings) {
      const tight = Math.hypot(at[0] - bv.x, at[1] - bv.y) < 2 * r && Math.min(size[0], size[1]) < r
      const lateral = Math.sign(bv.x - at[0]) || -Math.sign(ta.x)
      const shoulder = tight && Math.abs(at[0] - bv.x) < size[0] * 0.3
      const edgeLane = shoulder || (!tight && Math.abs(at[0] - bv.x) > size[0] * 0.5)
      const x = at[0] + (size[0] * 0.5 - margin) * (edgeLane ? lateral * (0.1 + 0.84 * u) : u * 2 - 1)
      const y = at[1] + (size[1] * 0.5 - margin) * (v * 2 - 1)
      const d = Math.hypot(x - bv.x, y - bv.y)
      const depth = rear + span * (tight ? 0.44 - w * 1.38 : -0.96 + w * 1.7)
      const high = bv.z + r * (1.003 + l * (tight ? 0.033 : 0.57))
      // Leave at least one socket radius before the terminus. Solve
      // d + m*dz >= R*(1 + hypot(1,m) + m) for an oblique return
      // of slope m. The exact rounded sweep remains authoritative.
      const tangent = r * (1.0005 + sample(k, 11) * (tight ? 0.038 : 0.14))
      let slope = 0
      if (d < 2 * tangent) {
        if (high - at[2] < 2 * tangent) continue
        for (let j = 0; j < 7; j++)
          slope = (tangent * (1 + Math.hypot(1, slope)) - d) / (high - at[2] - tangent)
      }
      if (slope > 1.1) continue
      const axis = new Vector3(x - bv.x, y - bv.y, 0).normalize().multiplyScalar(slope)
      const win = new Vector3(x, y, at[2])
      const front = win.clone().addScaledVector(axis, high - at[2])
      front.z = high
      const turn = win.clone().addScaledVector(axis, depth - at[2])
      turn.z = depth
      const delta = Math.abs(depth - av.z)
      const roll =
        (tight
          ? shoulder
            ? -0.56 - 1.12 * sample(k, 13)
            : 0.47 - 1.34 * sample(k, 13)
          : -0.25 + 4.15 * sample(k, 13)) * r
      const swing =
        extremeY *
        Math.min(
          tight
            ? edge - r * (shoulder ? 0.05 + sample(k, 17) * 0.87 : -0.035 + sample(k, 17) * 1.23)
            : delta * (-0.46 + sample(k, 17) * 1.04),
          Math.abs(y - av.y) * 0.63,
        )
      const back = av.clone().add(new Vector3(ta.x * roll, swing, depth - av.z))
      const end = new Vector3(bv.x, bv.y, high)
      const append = (points: Vector3[]) => {
        const c = check(points)
        if (!c) return
        const behind = rearTravel(c.segments, plane)
        if (behind < Math.max(2 * r, 0.24 * s.distance)) return
        c.backRun = behind
        c.score += d / r + wire / Math.max(0.45, c.clearance + 0.25)
        result.push(c)
      }
      function collect(points: Vector3[]) {
        append(points)
        if (!tight && deep && tray.anchors.length) {
          strapPass(s, tray, back, turn, (ps) =>
            append([...points.slice(0, -4), ...ps, turn, front, end, bv]),
          )
        }
      }
      if (shoulder || !tight) {
        const reach = shoulder ? 0.28 + 0.7 * sample(k, 23) : 0.82 + 1.78 * sample(k, 23)
        const spread = shoulder ? 0.41 + 0.17 * sample(k, 29) : -0.19 - 1.11 * sample(k, 29)
        const cut = shoulder ? 0.43 + 0.26 * sample(k, 31) : 0.02 + 0.53 * sample(k, 31)
        const mid = new Vector3(
          av.x + ta.x * r * reach,
          av.y + extremeY * r * spread,
          av.z + (depth - av.z) * cut,
        )
        const neck = tangentStart(av, ta, mid, r * (shoulder ? 1.012 : 1.001 + 0.035 * sample(k, 37)))
        if (neck) collect([av, neck, mid, back, turn, front, end, bv])
      }
      const head = tangentStart(av, ta, back, r)
      if (head) {
        head.lerp(av, -(0.001 + sample(k, 19) * (tight ? 0.055 : 0.44)))
        collect([av, head, back, turn, front, end, bv])
      }
    }
  }
  return result
}
// A front-bay controller faces the modular PSU across the main chamber.
// With oppositely keyed, horizontal ports, leave the PSU along the floor,
// rise behind the tray and come forward through a real window. Every
// proposal still passes through the common fillet and collision checks.
function bayHubReturns(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene,
    rho = h.radius
  const result: RouteCandidate[] = []
  if (
    Math.abs(ta.x) < 0.99999 ||
    ta.dot(tb) > -0.99999 ||
    !(r > 0) ||
    Math.abs(av.y - bv.y) < 2 * r ||
    Math.min(av.z, bv.z) < tray.plane + rho
  )
    return result
  const span = tray.channel.depth / 2 - rho,
    rear = tray.channel.at[2]
  if (span <= 0) return result
  const windows = tray.windows.filter(
    (w) =>
      w.axis === 2 &&
      w.size[0] > 2 * rho &&
      Math.abs(w.at[1] - bv.y) < w.size[1] / 2 - rho &&
      Math.abs(w.at[2] - tray.plane) <= w.size[2],
  )
  for (const { at, size } of windows) {
    const w = size[0] / 2 - rho
    const min = ta.x > 0 ? Math.max(at[0] - w, av.x + r) : Math.max(at[0] - w, bv.x + r)
    const max = ta.x > 0 ? Math.min(at[0] + w, bv.x - r) : Math.min(at[0] + w, av.x - r)
    if (max <= min) continue
    for (let k = 0; k < (deep ? 220 : 72); k++) {
      const x = min + (max - min) * sample(k, 2)
      const z = rear + span * (1.94 * sample(k, 3) - 0.97)
      const low = av.clone()
      low.x = x
      const rise = low.clone()
      rise.z = z
      const high = rise.clone()
      high.y = bv.y
      const turn = high.clone()
      turn.z = bv.z
      const c = check([av, low, rise, high, turn, bv])
      if (c) {
        c.backRun = rearTravel(c.segments, tray.plane)
        result.push(c)
        if (result.length >= (deep ? 18 : 8)) return result
      }
    }
  }
  return result
}

function toHub(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  if (Math.abs(s.tb.x) > 0.99999 && s.ta.dot(s.tb) < -0.99999) return bayHubReturns(s, scene, check, deep)
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene,
    wire = h.radius
  const { plane, channel } = tray,
    rear = channel.at[2],
    span = channel.depth / 2 - wire,
    result: RouteCandidate[] = []
  if (bv.z + wire > plane || Math.abs(tb.y) < 0.9999) return result
  for (let i = 0; i < (deep ? 156 : 60); i++) {
    const u = sample(i, 2),
      v = sample(i, 3),
      w = sample(i, 5),
      l = sample(i, 7)
    const depth = rear + (u * 1.86 - 0.95) * span
    const low = av.clone().addScaledVector(ta, r * (1.05 + v * 3))
    const back = low.clone().addScaledVector(ta, r * (1.7 * w - 0.38))
    back.z = depth
    const end = bv.clone().addScaledVector(tb, r * (1.08 + l * 2.65))
    const stop = back.clone()
    stop.y = end.y
    stop.x += ta.x * Math.min(Math.abs(end.x - back.x) * 0.91, r * 7) * sample(i, 13)
    const c = check([av, low, back, stop, end, bv])
    if (c) {
      c.backRun = rearTravel(c.segments, plane)
      result.push(c)
    }
    if (result.length >= (deep ? 25 : 12)) return result
  }
  return result
}

// Route the control lead from the rear hub through a real opening to
// the motherboard. The two end arcs are tangent to their straight
// departures. Sampling the passage instead of two random elbows also
// finds near-taut returns without relaxing the supplied cable length.
function tangentStart(point: Vector3, axis: Vector3, target: Vector3, r: number) {
  const d = target.clone().sub(point),
    axial = d.dot(axis),
    l = d.addScaledVector(axis, -axial).length()
  const disc = axial * axial + l * (l - 2 * r)
  if (disc <= 0 || axial + Math.sqrt(disc) <= 0) return
  return point.clone().addScaledVector(axis, (r * l) / (axial + Math.sqrt(disc)))
}
function controlReturn(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene,
    wire = h.radius
  const { plane, channel } = tray,
    rear = channel.at[2],
    span = channel.depth / 2 - wire,
    margin = wire + 0.22,
    result: RouteCandidate[] = []
  const holes = tray.windows
    .filter(
      ({ at, size }) => Math.abs(at[2] - plane) <= size[2] && size[0] > margin * 2 && size[1] > 2 * margin,
    )
    .sort((a, b) => Math.hypot(a.at[0] - bv.x, a.at[1] - bv.y) - Math.hypot(b.at[0] - bv.x, b.at[1] - bv.y))
    .slice(0, 2)
  for (let k = 0; k < (deep ? 1200 : 180); k++)
    for (const { at, size } of holes) {
      const u = sample(k, 2),
        v = sample(k, 3),
        w = sample(k, 5)
      const x = at[0] + (size[0] * 0.5 - margin) * (u * 2 - 1)
      const y = at[1] + (size[1] * 0.5 - margin) * (v * 2 - 1)
      const win = new Vector3(x, y, at[2])
      const front = tangentStart(bv, tb, win, r * 1.006)
      if (!front) continue
      const d = win.clone().sub(front),
        dep = rear + span * (2 * w - 1)
      if (Math.abs(d.z) < 1e-5) continue
      const back = win.clone().addScaledVector(d, (dep - win.z) / d.z)
      const start = tangentStart(av, ta, back, r * 1.006)
      if (!start) continue
      const c = check([av, start, back, front, bv])
      if (c) result.push(c)
      if (result.length >= 18) return result
    }
  // A tray window can be behind the hub outlet. Turn back in the rear
  // channel, pass squarely through the opening and return over the board.
  const run = Math.abs(ta.x) > 0.999999 ? 0 : Math.abs(ta.y) > 0.999999 ? 1 : -1
  if (!result.length && run !== -1 && tb.z > 0.999999 && av.z < plane && bv.z > plane) {
    const across = run === 0 ? 1 : 0
    const start = av.clone().addScaledVector(ta, 1.6 * r)
    for (const hole of holes) {
      const { at, size } = hole.gate || hole
      if (hole.axis !== 2 || !at || !size || (at[run] - av.getComponent(run)) * ta.getComponent(run) >= 0)
        continue
      const span = size[across] / 2 - margin
      if (span <= 0 || size[run] <= 2 * margin) continue
      const x = at[across] + (Math.sign(av.getComponent(across) - at[across]) * span) / 2
      const turn = start.clone().setComponent(across, x)
      const back = turn.clone().setComponent(run, at[run])
      for (const height of [2.6, 3.4, 4.2]) {
        const front = bv.clone().addScaledVector(tb, height * r)
        const c = check([
          av,
          start,
          turn,
          back,
          back.clone().setZ(front.z),
          front.clone().setComponent(across, x),
          front,
          bv,
        ])
        if (c) result.push(c)
      }
    }
  }
  return result
}

// A rear / lower fan feeds a side port on the hub via the closest
// reachable tray cutouts. Include a dogleg to clear the lower rim.
function fanThroughTray(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene,
    wire = h.radius
  const { plane, channel } = tray,
    rear = channel.at[2],
    span = channel.depth / 2 - wire,
    margin = wire + 0.22,
    result: RouteCandidate[] = []
  const holes = tray.windows
    .filter(
      ({ at, size }) =>
        Math.abs(at[2] - plane) <= size[2] &&
        size[0] > margin * 2 &&
        size[1] > 2 * margin &&
        Math.hypot(at[0] - av.x, at[1] - av.y) < 12 * r + Math.hypot(size[0], size[1]) * 0.5,
    )
    .sort((a, b) => Math.hypot(a.at[0] - av.x, a.at[1] - av.y) - Math.hypot(b.at[0] - av.x, b.at[1] - av.y))
    .slice(0, 3)
  for (let k = 0; k < (deep ? 276 : 78); k++)
    for (const { at, size } of holes) {
      const u = sample(k, 2),
        v = sample(k, 3),
        w = sample(k, 5),
        l = sample(k, 7)
      const x = at[0] + (size[0] * 0.5 - margin) * (u * 2 - 1)
      const y = at[1] + (size[1] * 0.5 - margin) * (v * 2 - 1)
      const depth = rear + span * (w * 1.84 - 0.93)
      const low = av.clone().addScaledVector(ta, r * (1.015 + 0.4 * l))
      const next = new Vector3(x, y, low.z),
        back = new Vector3(x, y, depth)
      const n = bv.clone().addScaledVector(tb, r * (1.1 + sample(k, 11) * 6))
      const list = [av, low, next, back]
      if (k % 2)
        list.push(
          new Vector3(x + sample(k, 13) * r * 4, y + (bv.y - y) * (0.21 + sample(k, 17) * 0.59), depth),
        )
      list.push(n, bv)
      const c = check(list)
      if (c) result.push(c)
      if (result.length >= (deep ? 34 : 8)) return result
    }
  return result
}

// The bank along the far edge can turn behind the tray without
// crossing it. Sweep different levels so bundled leads can coexist.
function edgeToHub(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r } = s
  const result: RouteCandidate[] = []
  const dy = Math.sign(bv.y - av.y)
  for (let i = 0; i < (deep ? 480 : 84); i++) {
    const x = sample(i, 2),
      y = sample(i, 3),
      z = sample(i, 5),
      w = sample(i, 7)
    const start = av.clone().addScaledVector(ta, r * (0.8 + 0.98 * w))
    const a = av.clone().addScaledVector(tb, r * (x * 3.48 - 1.29))
    a.y += dy * r * (1.75 + sample(i, 13) * 3.4)
    a.z = bv.z + r * (2.15 * z - 1.02)
    const b = bv.clone().addScaledVector(tb, r * (1.32 + 4.98 * y))
    const pts = [av, start, a]
    if (i % 3 > 0) {
      const t = a.clone().lerp(b, 0.15 + 0.69 * sample(i, 11))
      t.z += r * (sample(i, 17) - 0.5) * 1.45
      t.x += r * (sample(i, 19) - 0.5) * 3.3
      pts.push(t)
    }
    const c = check([...pts, b, bv])
    if (c) result.push(c)
    if (result.length >= (deep ? 22 : 7)) return result
  }
  return result
}

// Clearance-driven return bend. The mating axis at a top-entry motherboard
// plug is +Z. A side PSU can feed the rear loom either upwards or downwards.
// No model names, absolute route coordinates or angle overrides here.
// The graphics lead may leave the lower chamber through a horizontal
// opening. Cross its plane between the two rounded bends, before turning
// outward towards the keyed plug. Offsets scale with the bend radius.
// If a deck opening lies directly above or behind a PSU outlet, a
// forward dogleg cannot reach it. Reserve two tangent trims for a
// return below the steel. A diagonal card socket may also need to turn
// immediately towards the front to skirt a support or cable guard.
function deckReturn(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, h, minR: r, ta, tb } = s,
    { tray } = scene
  const dy = Math.sign(bv.y - av.y),
    dx = Math.sign(ta.x),
    w = h.radius + 0.16,
    out: RouteCandidate[] = []
  if (!dy || tb.z < 0.05 || !(r > 0)) return out
  const turn = Math.acos(Math.min(1, dx * tb.x)),
    bend = r * Math.tan(turn / 2)
  const ports = [...tray.windows, ...tray.passages].filter(
    (z): z is WireGate & Required<Pick<WireGate, 'gate'>> => z.axis === 1 && !!z.gate,
  )
  for (const {
    gate: { at, size },
  } of ports) {
    const dz = Math.sign(at[2] - av.z)
    const available = Math.abs(at[2] - av.z) + size[2] / 2 - w - 2 * r
    if (
      !dz ||
      size[0] <= 2 * w ||
      size[2] <= 2 * w ||
      dx * (at[0] - av.x) > r ||
      (at[1] - av.y) * dy < r * 0.55 ||
      (bv.y - at[1]) * dy < 2 * r ||
      at[2] < tray.plane + w ||
      at[2] > bv.z - r
    )
      continue
    const before = out.length
    const under = !scene.bounds ? NaN : dy > 0 ? av.y - scene.bounds.min[1] : scene.bounds.max[1] - av.y
    const room = Number.isFinite(under) ? under - w : 2 * r
    if (Math.hypot(2 * r + available, room) < 2 * r) continue
    const space = size[2] - 2 * w
    for (let k = 0; k < (deep ? 380 : 82); k++) {
      const x = at[0] + (size[0] - 2 * w) * (sample(k, 2) - 0.5)
      const z = at[2] + dz * (size[2] / 2 - w - space * (0.06 + 0.93 * sample(k, 3)))
      const drop = Math.sqrt(Math.max(0, 4 * r * r - (z - av.z) ** 2))
      const level = av.y - dy * (drop || k % 3 ? drop + (room - drop) * (0.003 + 0.937 * sample(k, 17)) : 0)
      if (drop > room) continue
      const fold = dx * (Math.max(av.x * dx + r, x * dx + 2 * r) + r * (0.006 + sample(k, 5) * 0.71))
      const cross = at[1] + dy * r * (0.98 + sample(k, 11) * 1.38)
      const prefix = [
        av,
        new Vector3(fold, av.y, av.z),
        new Vector3(fold, level, z),
        new Vector3(x, level, z),
        new Vector3(x, cross, z),
      ]
      const side = k % 3 !== 2 && turn < 1.56 && Math.abs(tb.y) < 0.01
      const end = bv
        .clone()
        .addScaledVector(tb, side ? bend * (1.001 + 0.12 * sample(k, 7)) : r * (1.001 + 0.63 * sample(k, 7)))
      const lead = side ? end.clone().addScaledVector(ta, bend + r * (1.004 + sample(k, 13) * 0.87)) : end
      const p = [...prefix, new Vector3(lead.x, cross, lead.z), lead]
      if (side) p.push(end)
      const c = check([...p, bv])
      if (!c) continue
      c.score += w / Math.max(0.45, c.clearance + 0.25)
      out.push(c)
      if (out.length - before >= (deep ? 55 : 11)) break
    }
  }
  return out
}

// A lead exiting the rim of a fan can run along that edge until it
// turns behind the tray. Bring it back through the opening nearest the
// installed header. Keep the turn clear of the header's straight tail.
function rimReturn(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene,
    wire = h.radius + 0.18,
    out: RouteCandidate[] = []
  if (tb.z < 0.999 || Math.abs(ta.z) > 0.001 || av.z < tray.plane || !(r > 0)) return out
  const { channel } = tray
  const windows = tray.windows
    .filter(
      (w): w is WireGate & Required<Pick<WireGate, 'gate'>> =>
        w.axis === 2 && !!w.gate && !w.open && w.gate.size[0] > 2 * wire && w.gate.size[1] > 2 * wire,
    )
    .sort((a, b) => Math.hypot(a.at[0] - bv.x, a.at[1] - bv.y) - Math.hypot(b.at[0] - bv.x, b.at[1] - bv.y))
  for (const {
    gate: { at, size },
  } of windows.slice(0, 3)) {
    const before = out.length
    if (Math.hypot(at[0] - bv.x, at[1] - bv.y) > size[1] + r * 12) continue
    const edge = size[1] / 2 - wire
    const y0 = Math.max(at[1] - edge, Math.min(at[1] + edge, bv.y))
    for (let k = 0; k < (deep ? 238 : 38); k++) {
      const first = av.clone().addScaledVector(ta, r * (1.02 + sample(k, 2) * 1.52))
      const tail = bv.clone().addScaledVector(tb, r * (1.01 + sample(k, 7) * 1.31))
      const z = channel.at[2] + (sample(k, 3) - 0.42) * (channel.depth - 2 * wire)
      const x = at[0] + (size[0] - 2 * wire) * (sample(k, 5) - 0.5)
      const y = Math.max(at[1] - edge, Math.min(at[1] + edge, y0 + r * (sample(k, 11) - 0.5) * 3.6))
      const rear = first.clone().setZ(z),
        exit = new Vector3(x, y, z)
      const pts = [av, first, rear]
      if (k % 3 < 2) pts.push(new Vector3(k % 3 === 0 ? x : first.x, k % 3 === 0 ? first.y : y, z))
      pts.push(exit, new Vector3(x, y, tail.z), tail, bv)
      const c = check(pts)
      if (!c) continue
      out.push(c)
      if (out.length - before >= (deep ? 24 : 7)) break
    }
  }
  return out
}
function deckExit(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, h, minR: r, ta, tb } = s,
    tray = scene.tray
  const dy = Math.sign(bv.y - av.y),
    w = h.radius,
    dx = Math.sign(ta.x),
    out: RouteCandidate[] = []
  if (!dy || tb.z < 0.05 || !r) return out
  const width = 2 * w + 0.4,
    span = (bv.y - av.y) * dy
  const ports = tray.windows.filter(
    ({ at, size }) =>
      size[0] > width &&
      size[2] > width &&
      (at[1] - av.y) * dy > r &&
      (bv.y - at[1]) * dy > 2.3 * r &&
      dx * (at[0] - av.x) > r &&
      at[2] > tray.plane + w &&
      at[2] < bv.z - r &&
      size[1] < 1.1 * r,
  )
  ports.sort((a, b) => Math.abs(a.at[0] - bv.x) - Math.abs(b.at[0] - bv.x))
  for (const { at, size } of ports) {
    const before = out.length
    const face = (scene.bounds?.max[2] ?? bv.z + 3 * r) - w - 0.5
    const maxTilt = (face - bv.z) / tb.z
    if (maxTilt < 0.15 * r) continue
    for (let k = 0; k < (deep ? 430 : 68); k++) {
      const x = at[0] + (size[0] - width) * 0.45 * (sample(k, 2) - 0.5)
      const z = at[2] + (size[2] - width) * 0.7 * (sample(k, 3) - 0.5)
      const elbow = av.y + dy * r * (sample(k, 29) - 0.4) * 1.54
      const prefix = floorTransition(s, elbow, z, r * 0.74 * sample(k, 5), r * (1.004 + 0.09 * sample(k, 7)))
      if (!prefix) continue
      const rise = at[1] + dy * r * (1.04 + sample(k, 11) * 0.72)
      const turn = Math.min(maxTilt, (0.9 + 0.57 * sample(k, 13)) * r)
      const end = bv.clone().addScaledVector(tb, turn)
      const lead = new Vector3(
        x + dx * r * (sample(k, 17) - 0.32),
        rise + dy * Math.min(0.2 * span, r * (0.25 + sample(k, 19) * 0.92)),
        Math.min(face, end.z + r * (sample(k, 23) - 0.43) * 0.52),
      )
      const c = check([...prefix, new Vector3(x, elbow, z), new Vector3(x, rise, z), lead, end, bv])
      if (!c) continue
      c.score += w / Math.max(0.45, c.clearance + 0.25)
      out.push(c)
      if (out.length - before >= (deep ? 92 : 21)) break
    }
  }
  return out
}

// A captive lead may already start behind the tray. It needs one exit
// window, whereas a conventional front-to-back lead needs two transitions.
// Sweep actual apertures and rear-channel depths. The ordinary curve test
// still enforces bend, casing, plug, length and other cable clearance.
function rearSignal(s: RouteSpec, scene: SpineScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene,
    out: RouteCandidate[] = []
  const margin = h.radius + 0.3
  const holes = tray.windows
    .filter((w) => w.axis === 2 && w.size[0] > 2 * margin && w.size[1] > 2 * margin)
    .sort((a, b) => Math.hypot(a.at[0] - bv.x, a.at[1] - bv.y) - Math.hypot(b.at[0] - bv.x, b.at[1] - bv.y))
  for (const hole of holes.slice(0, 6)) {
    const { at, size } = hole.gate || hole
    const initial = out.length
    for (let i = 1; i <= (deep ? 460 : 100); i++) {
      const x = at[0] + (sample(i, 2) - 0.5) * (size[0] - 2 * margin)
      const y = at[1] + (sample(i, 3) - 0.5) * (size[1] - 2 * margin)
      const z = tray.channel.at[2] + (sample(i, 5) - 0.5) * (tray.channel.depth - 2 * margin)
      const end = bv.clone().addScaledVector(tb, r * (1.01 + sample(i, 7) * 1.8))
      const back = new Vector3(x, y, z),
        front = new Vector3(x, y, end.z)
      const points = [av]
      if (av.z < tray.plane) {
        const aim =
          i % 3 === 0
            ? new Vector3(av.x + (x - av.x) * sample(i, 13), y, z)
            : i % 3 === 1
              ? new Vector3(x, av.y, z)
              : back
        if (i > 280 && i % 3 === 1) {
          const first = av.clone().addScaledVector(ta, r * (0.3 + sample(i, 17) * 0.8))
          const second = first.clone().addScaledVector(ta, r * 2.7)
          second.z = av.z + (sample(i, 19) - 0.5) * r * 2
          second.x += r * (sample(i, 11) - 0.5) * 2.7
          points.push(first, second)
        } else {
          const start =
            i % 4 === 1 || i % 4 === 2
              ? av.clone().addScaledVector(ta, r + (Math.abs(av.y - y) * 0.72 + r) * sample(i, 17))
              : tangentStart(av, ta, aim, r * 1.02)
          if (!start) continue
          points.push(start)
          if (aim !== back) points.push(aim)
        }
      } else {
        const first = av.clone().addScaledVector(ta, r * (1.02 + sample(i, 13) * 1.52))
        const lane = first.clone().setZ(z)
        if (i % 3 !== 0) {
          // Fan adjacent leads out along the top/bottom rim. Break out
          // at different offsets before converging on the selected window.
          lane.x += (x - first.x) * sample(i, 17)
          lane.y += ta.y * r * sample(i, 19)
        }
        points.push(first, lane)
        if (i % 2) points.push(new Vector3(lane.x, y, z))
      }
      // A lateral lead on a cover (e.g. a light strip) can enter one
      // window, run along the back, then return through a second window.
      if (av.z > tray.plane && Math.abs(ta.x) > 0.99) {
        const inlet = holes.filter((w) => w !== hole && (w.at[0] - av.x) * ta.x + w.size[0] / 2 > r * 1.1)
        if (inlet.length) {
          const e = inlet[i % inlet.length]!
          const entry = e.gate || e
          const u = entry.at[0] + (sample(i, 17) - 0.5) * (entry.size[0] - margin * 2)
          const v = entry.at[1] + (sample(i, 19) - 0.5) * (entry.size[1] - margin * 2)
          const inner = new Vector3(u, v, z)
          const pivot = tangentStart(av, ta, inner, r * 1.02)
          if (pivot) {
            const via = i % 2 ? [new Vector3(u, y, z)] : []
            const path = check([av, pivot, inner, ...via, back, front, end, bv])
            if (path) out.push(path)
          }
        }
      }
      points.push(back, front)
      if (i % 4 === 0) points.push(new Vector3(end.x, y, end.z))
      points.push(end, bv)
      const c = check(points)
      if (!c) continue
      c.backRun = rearTravel(c.segments, tray.plane)
      out.push(c)
      if (out.length - initial >= (deep ? 30 : 8)) break
    }
  }
  return out
}
// Short folded returns and parallel runs in the plane of the tray. Let
// each connector escape before joining the common routing plane. This
// leaves room for power tails crossing the same rim in compact layouts.
function panelReturns(s: RouteSpec, scene: RouteScene, check: TrayCheck, deep: boolean) {
  const { av, bv, ta, tb, minR: r } = s,
    out: RouteCandidate[] = []
  const normal = new Vector3(0, 0, 1)
  const side = normal.clone().cross(ta)
  if (side.lengthSq() < 0.95) return out
  side.normalize()
  const span = bv.distanceTo(av)
  const channel = scene.tray?.channel
  const rear = scene.tray && channel && av.z < scene.tray.plane
  for (let i = 1; i <= (deep ? 1600 : 260); i++) {
    const end = bv.clone().addScaledVector(tb, r * (1.02 + sample(i, 3) * 2.7))
    const start = av
      .clone()
      .addScaledVector(ta, r * (i <= 800 ? 1.01 + sample(i, 5) * 1.6 : 0.26 + sample(i, 5) * 1.65))
    const sideStep = (i % 2 ? 1 : -1) * r * (1.8 + sample(i, 7) * 3.5)
    const offset = start.clone().addScaledVector(side, sideStep)
    if (rear)
      offset.z = channel.at[2] + (sample(i, 11) - 0.5) * Math.max(0, channel.depth - 2 * s.h.radius - 1)
    else offset.z += r * (sample(i, 11) - 0.5) * 4
    const reach = offset
      .clone()
      .addScaledVector(ta, end.clone().sub(offset).dot(ta) * (0.25 + 0.7 * sample(i, 13)))
    const elbow = offset.clone().lerp(end, 0.35 + 0.4 * sample(i, 17))
    elbow.z = offset.z
    const approach = end.clone().setZ(offset.z)
    const variants = [
      [offset],
      [offset, elbow],
      [offset, reach],
      [offset, approach],
      [offset, reach, approach],
    ]
    const bend = start.clone().addScaledVector(ta, 2.8 * r)
    bend.z += r * (sample(i, 13) - 0.5) * 2.8
    bend.addScaledVector(side, sideStep * 0.32)
    if (i > 800) variants.push([bend], [bend, approach], [bend, elbow])
    if (!rear && span > 5 * r) {
      // Rotate around the exit normal to explore the space above and
      // below adjacent plugs as well as its two lateral sides.
      const lane = av.clone().lerp(end, sample(i, 7) * 0.55 + 0.2)
      const angle = sample(i, 3) * Math.PI * 2
      lane
        .addScaledVector(side, Math.cos(angle) * sideStep)
        .addScaledVector(normal, Math.sin(angle) * sideStep)
      variants.push([lane])
    }
    const c = check([av, start, ...variants[i % variants.length]!, end, bv])
    if (c) out.push(c)
    if (out.length >= (deep ? 60 : 10)) break
  }
  return out
}
export function trayRoutes(s: RouteSpec, scene: RouteScene, check: TrayCheck, deep: boolean) {
  const paths = standardRoutes(s, scene, check, deep)
  if (hasChannel(scene) && scene.tray.windows?.length && s.allowSlack)
    paths.push(...rearFanRim(s, scene, check))
  if (!s.allowSlack || s.h.owner !== 'chassis' || s.h.usage !== 'chassis' || (s.h.hub && !s.h.control))
    return paths
  return [...paths, ...panelReturns(s, scene, check, deep)]
}
function standardRoutes(s: RouteSpec, scene: RouteScene, check: TrayCheck, deep: boolean) {
  if (!hasChannel(scene)) return []
  const { av, bv, ta, tb, minR: r, h } = s,
    { tray } = scene
  if (tray?.windows?.length && s.allowSlack && h.family === 'gpu' && Math.abs(ta.x) > 0.99999)
    return [...deckExit(s, scene, check, deep), ...deckReturn(s, scene, check, deep)]
  if (
    tray?.windows?.length &&
    s.allowSlack &&
    (h.chassisCircuit || ['pwm', 'usb', 'argb'].includes(h.family ?? '')) &&
    !h.hub &&
    h.usage === 'chassis' &&
    tray.channel.depth > h.radius * 2
  )
    return [
      ...rimReturn(s, scene, check, deep),
      ...(h.owner === 'chassis' ? rearSignal(s, scene, check, deep) : []),
    ]
  if (
    tray?.windows?.length &&
    s.allowSlack &&
    h.family === 'pwm' &&
    h.hub &&
    tray.channel.depth > h.radius * 2
  ) {
    if (h.control) return controlReturn(s, scene, check, deep)
    if (ta.z < -0.999 && Math.abs(tb.x) > 0.999)
      return tb.x > 0 ? edgeToHub(s, scene, check, deep) : fanThroughTray(s, scene, check, deep)
  }
  if (tray && s.allowSlack && Math.abs(ta.x) > 0.999999 && ['atx', 'eps', 'sata'].includes(h.family ?? ''))
    return floorPower(s, scene, check, deep)
  if (
    !tray ||
    !s.allowSlack ||
    !['atx', 'eps'].includes(h.family ?? '') ||
    tb.z < 0.9999 ||
    Math.abs(ta.y) < 0.9999
  )
    return []
  const wire = h.radius,
    { channel, plane } = tray
  const rear = channel.at[2],
    span = channel.depth / 2 - wire
  if (span <= 0 || rear + wire >= plane) return []
  const sign = Math.sign(ta.y),
    dx = Math.sign(av.x - bv.x)
  const reach = Math.min(Math.abs(av.x - bv.x), 4 * r + wire * 4)
  if (!dx || reach <= 2 * r) return []
  const start = bv.x - dx * r,
    stop = bv.x + dx * reach
  const base = [
    bv.y,
    bv.y + sign * r,
    bv.y + sign * 2 * r,
    bv.y - sign * r,
    ...tray.windows.flatMap((p) => [
      p.at[1],
      p.at[1] + Math.max(0, p.size[1] * 0.5 - 1.4 * wire),
      p.at[1] - Math.max(0, p.size[1] * 0.5 - 1.4 * wire),
    ]),
  ]
  const lanes: { x: number; y: number; d: number }[] = []
  for (const y of base) {
    if ((av.y - y) * sign < r || Math.abs(y - bv.y) > r * 5) continue
    const openings = passages(
      scene.obstacles,
      y,
      rear,
      plane + wire,
      wire + 0.08,
      Math.min(start, stop),
      Math.max(start, stop),
    )
    for (const x of openings) {
      const d = Math.hypot(x - bv.x, y - bv.y)
      if (d < 2 * r || d > r * 5 || lanes.some((p) => Math.hypot(p.x - x, p.y - y) < wire)) continue
      lanes.push({ x, y, d })
    }
  }
  lanes.sort((a, b) => a.d - b.d)
  const found: RouteCandidate[] = [],
    counts = new Map<(typeof lanes)[number], number>(),
    limit = deep ? 9 : 5
  const count = deep ? 65 : 31
  for (let i = 0; i < count; i++) {
    for (const lane of lanes.slice(0, 10)) {
      const n = counts.get(lane) || 0
      if (n >= limit) continue
      const { x, y } = lane
      const z = rear + span * [-0.76, 0.74, 0, -0.32, -0.96, 0.44, 0.91][i % 7]!
      const low = av.y + sign * (r + wire * (0.48 + ((i * 7) % 13) * 0.49))
      const front = bv.z + r + wire * [1.07, 0.44, 1.52, 1.05, 2.8, 0.72, 1.22, 2.27][i % 8]!
      const points = [av, new Vector3(av.x, low, av.z)]
      // Approaching a rail behind the graphics card may require dropping
      // to the rear plane before turning across the width of the case.
      if (i % 4 > 1 && Math.abs(av.x - x) > r * 2.75) {
        const lean = dx * r * (i % 4 === 2 ? 1.24 : 0.65)
        points.push(new Vector3(av.x - lean, low, z))
      }
      points.push(
        new Vector3(x, low, z),
        new Vector3(x, y, z),
        new Vector3(x, y, front),
        new Vector3(bv.x, bv.y, front),
        bv,
      )
      const c = check(points)
      if (!c) continue
      const behind = rearTravel(c.segments, plane)
      if (behind < Math.max(2 * r, 0.24 * s.distance)) continue
      c.backRun = behind
      c.score += (lane.d + Math.abs(bv.y - y) * 0.8) / r + wire / Math.max(0.28, c.clearance + 0.25)
      found.push(c)
      counts.set(lane, n + 1)
    }
  }
  return found
}
// Refine already connected leads locally, after fixed-length hoses and
// the full cable set have been packed. Keep all unrelated curves intact.
export function refinePowerRoutes(
  selected: SelectedRoutes,
  scene: RouteScene,
  check: CheckRoute,
  separation: Separation,
  gap: number,
) {
  if (!hasChannel(scene) || !scene.tray.windows?.length) return
  const tray = scene.tray
  const pairs = new Map<string, number[]>()
  for (const [i, c] of selected) {
    const { h, ta, tb, allowSlack, guides } = c.spec
    if (!allowSlack || tb.z < 1 - 1e-10 || Math.abs(ta.y) < 1 - 1e-10 || !guides.some((g) => !g.inactive))
      continue
    if (h.family !== 'eps') continue
    if (c.guide && c.backRun) continue
    const key = h.family
    if (!pairs.has(key)) pairs.set(key, [])
    pairs.get(key)!.push(i)
  }
  for (const indices of pairs.values()) {
    if (indices.length > 2) continue
    const locked = [...selected].filter(([id]) => !indices.includes(id)).map(([, c]) => c)
    const variants = indices.map((i) => {
      const current = selected.get(i)!,
        s = current.spec
      const accept = (points: Vector3[]) => {
        const c = check(s, points)
        if (!c?.guide || locked.some((other) => separation(c, other) < gap)) return
        return c
      }
      return [current, ...edgeReturns(s, tray, accept)]
    })
    const [i, j] = indices
    if (i == null) continue
    let best = 0,
      penalty = Infinity
    for (const a of variants[0] || [])
      for (const b of variants[1] || [null]) {
        const sep = b ? separation(a, b) : Infinity
        if (sep < gap) continue
        const score = Number(!!a.guide && !!a.backRun) + Number(!!b?.guide && !!b.backRun)
        const cost = a.score + (b?.score || 0) + 4 / (1 + sep)
        if (score > best || (score && score === best && cost < penalty)) {
          selected.set(i, a)
          if (b && j != null) selected.set(j, b)
          best = score
          penalty = cost
        }
      }
  }
}

// The last fillet starts immediately after the socket's straight sleeve.
// A longer tangent can hit the underside of a radiator before the bend.
// Solve t = tan(angle / 2) at a fixed R: (d - 2R)t² + 2*z*t - d = 0.
function returnKnee(mid: Vector3, end: Vector3, r: number) {
  const d = Math.hypot(mid.x - end.x, mid.y - end.y),
    z = mid.z - end.z
  const disc = z * z + d * (d - 2 * r)
  if (disc < 0 || d < 1e-6 || z + Math.sqrt(disc) <= 0) return
  return new Vector3(end.x, end.y, end.z + (r * d) / (z + Math.sqrt(disc)))
}

// Reach a top-edge opening from behind, descend between the board and
// the fan frame, then return to the socket with a U-bend. Alternate the
// depth and departure distance so adjacent plugs can use separate lanes.
// These are only search seeds: the full rounded sweep still has to pass
// the same length, curvature, case, neighbour and guide checks.
function edgeReturns(s: RouteSpec, tray: Spine, check: TrayCheck) {
  const { av, bv, ta, minR: r, h } = s,
    wire = h.radius
  const { channel, plane } = tray,
    span = channel.depth / 2 - wire,
    rear = channel.at[2]
  const dx = Math.sign(av.x - bv.x),
    found: RouteCandidate[] = []
  if (!dx || span <= 0 || rear + wire >= plane) return found
  const windows = tray.windows
    .filter(({ at, size }) => {
      const dy = Math.abs(at[1] - bv.y)
      return (
        dy >= r &&
        dy <= 4 * r &&
        Math.abs(at[2] - plane) < size[2] / 2 &&
        size.every((v) => v > 2 * wire) &&
        Math.abs(bv.x + dx * 2.7 * r - at[0]) <= size[0] / 2 + r
      )
    })
    .slice(0, 4)
  if (!windows.length) return found
  const aim = 1.025 * r
  for (let k = 0; k < 24; k++)
    for (const { at, size } of windows) {
      const up = Math.sign(at[1] - bv.y)
      const x = bv.x + dx * r * [2.4, 2.75, 3.15, 2.5, 2.9][k % 5]!
      const y = bv.y - up * r * [1.68, 1.58, 1.72][k % 3]!,
        z = bv.z + wire * [0.94, 0.7, 1.2][k % 3]!
      const high = at[1] + up * (size[1] / 2 - wire) * [-0.45, 0.22, 0.81, 0.02][k % 4]!
      const front = z + 2 * aim + 0.55 * wire
      const mid = new Vector3((x + bv.x) / 2, bv.y - up * r * [0.9, 1.05, 0.86][k % 3]!, front)
      const knee = returnKnee(mid, bv, aim)
      if (!knee) continue
      const low = av.y + ta.y * r * (k % 2 ? 1.77 : 1.26)
      const depth = rear + span * [-0.78, 0.26, -0.62, 0.7][k % 4]!
      const lead = av.x - dx * r * [1.22, 2.1, 1.53, 1.43][k % 4]!
      const c = check([
        av,
        new Vector3(av.x, low, av.z),
        new Vector3(lead, low, depth),
        new Vector3(x + dx * 0.45 * r, high, depth),
        new Vector3(x, high, z),
        new Vector3(x, y, z),
        new Vector3(x, y, front),
        mid,
        knee,
        bv,
      ])
      if (!c) continue
      const behind = rearTravel(c.segments, plane)
      if (behind < Math.max(2 * r, 0.24 * s.distance)) continue
      c.backRun = behind
      found.push(c)
      if (found.length >= 10) return found
    }
  return found
}
export function rearTravel(segments: Capsule[], z: number) {
  let longest = 0,
    run = 0
  for (const s of segments) {
    if (Math.max(s.a.z, s.b.z) + s.r <= z) run += s.t - s.s
    else run = 0
    longest = Math.max(longest, run)
  }
  return longest
}
