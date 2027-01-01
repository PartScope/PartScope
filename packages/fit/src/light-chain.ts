import { map3 } from './axes.ts'
import type { Bounds } from './hardware.ts'
import type { Barrier, RouteCandidate } from './routes.ts'
import type { Triple, Wire, RouteScene, SelectedRoutes, ChainTools, LightLead, Pair } from './types.ts'
import { Vector3 } from 'three'
import { straightPlugShell } from './power-elbows.ts'
import { wireClearance } from './specs-power.ts'

const vec = (x: Triple) => new Vector3(...x)
const width = 10.8,
  thick = 6,
  pitch = thick + 1.8,
  depth = 22
const unit = (p?: Triple): p is Triple =>
  Array.isArray(p) && p.length === 3 && p.every(Number.isFinite) && Math.abs(vec(p).length() - 1) < 0.001

// Stack alternating mating pairs in parallel, as when tying up the
// pass-through plugs under a rail. Each captive lead ends in a Y. Its
// female stub goes to the previous output, its male stub to the next
// input. The last (unused) output stays with the other plugs.
type Lamp = LightLead & { lightChain: { tail: number } }
function stack(at: Vector3, along: Vector3, across: Vector3, devices: Lamp[]) {
  const n = devices.length
  const local = (x: number, y: number) => at.clone().addScaledVector(along, x).addScaledVector(across, y)
  const box = (x0: number, x1: number, y0: number, y1: number, w: number) => {
    const m = local((x0 + x1) / 2, (y0 + y1) / 2)
    const span = along.clone().cross(across)
    const radius = along
      .toArray()
      .map(
        (v, i) =>
          (Math.abs(v * (x1 - x0)) +
            Math.abs(across.getComponent(i) * (y1 - y0)) +
            Math.abs(span.getComponent(i) * w)) *
          0.5,
      )
    return {
      min: map3(m.toArray(), (c, i) => c - radius[i]!),
      max: map3(m.toArray(), (c, i) => c + radius[i]!),
      label: 'ARGB',
    }
  }
  const reach = (n * pitch + thick) / 2
  const half = depth / 2,
    start = (-n * pitch) / 2,
    plugs: { at: Triple; axis: Triple; up: Triple; depth: number; size: Pair; label: string }[] = [],
    forks: { radius: number; arms: Triple[][] }[] = [],
    ends: { to: Triple; toAxis: Triple; bendRadius?: number }[] = []
  const boxes = [box(-half, half, -reach, reach, width)]
  for (let i = 0; i <= n; i++) {
    const sign = i % 2 ? -1 : 1,
      y = start + i * pitch
    const cap = i === n
    const axis = along.clone().multiplyScalar(sign)
    const size = cap ? depth * 0.64 : depth
    plugs.push({
      at: local(-sign * half, y).toArray(),
      axis: axis.toArray(),
      up: across.toArray(),
      depth: size,
      size: [width, thick],
      label: cap ? 'ARGB end' : 'ARGB',
    })
    if (cap) break
    const tail = devices[i]!.lightChain.tail,
      rise = pitch / 2,
      mid = y + rise
    // Smooth lateral offset with zero slope at the plug and fork.
    // Reserve a conservative arc-length budget for each short stub.
    const length = tail - (1.3 * rise * rise) / tail
    const x = half + length
    const bendRadius = (length * length) / (6 * rise)
    ends.push({ to: local(sign * x, mid).toArray(), toAxis: axis.toArray(), bendRadius })
    boxes.push(box(sign * half, sign * x, y - 1.5, y + pitch + 1.5, 3))
    const arms = [-1, 1].map((side) =>
      Array.from({ length: 15 }, (_, j) => {
        const u = j / 14,
          f = u * u * (3 - 2 * u)
        return local(sign * (x - length * u), mid + side * rise * f).toArray()
      }),
    )
    forks.push({ radius: devices[i]!.radius, arms })
  }
  ends.push({ to: local(-half, start).toArray(), toAxis: along.clone().negate().toArray() })
  return { plugs, forks, ends, boxes }
}

function available(
  box: Bounds,
  bounds: Bounds | null,
  obstacles: Barrier[],
  previous: RouteCandidate[],
  tools: ChainTools,
) {
  if (bounds && box.min.some((p, k) => p < bounds.min[k]! || box.max[k]! > bounds.max[k]!)) return false
  if (obstacles.some((o) => o.min.every((x, k) => x - 0.1 < box.max[k]! && o.max[k]! > box.min[k]! - 0.1)))
    return false
  return previous.every(
    (c) =>
      (!c.spec.arm || tools.boxGap(c.spec.arm, box) >= wireClearance) &&
      c.segments.every((s) => tools.boxGap(s, box) >= wireClearance),
  )
}

export function fitLightChain(
  lines: (Wire | LightLead)[],
  scene: RouteScene,
  selected: SelectedRoutes,
  tools: ChainTools,
) {
  const adapter = lines.at(-1),
    a = adapter?.lightChain
  const devices = lines.slice(0, -1)
  if (
    !adapter ||
    !a?.adapter ||
    !unit(a.along) ||
    !unit(a.into) ||
    !unit(a.front) ||
    !devices.length ||
    devices.length > 4 ||
    !lines.every(
      (h) =>
        h.kind === 'wire' &&
        h.family === 'argb' &&
        h.radius > 0 &&
        h.radius <= 1.5 &&
        tools.valid(h.from) &&
        unit(h.fromAxis) &&
        h.header === adapter.header,
    ) ||
    !devices.every(
      (h): h is Lamp => h.lightChain?.tail != null && h.lightChain.tail >= 15 && h.lightChain.tail <= 100,
    )
  )
    return
  const along = vec(a.along),
    across = vec(a.into).negate(),
    front = vec(a.front)
  if (Math.abs(along.dot(across)) > 0.001 || Math.abs(along.clone().cross(across).dot(front)) < 0.999) return
  const fitted = [...selected.values()]
  const moving = new Set(fitted.filter((c) => c.spec.arm).map((c) => c.spec.h.fromOwner))
  // The moving collars are already checked in their solved poses by
  // clearanceTest. Their unrotated display boxes are no longer obstacles.
  const plugs = fitted.flatMap(({ spec: { h } }) =>
    [...(h.plugs || []), h.commonPlug].map(straightPlugShell).filter((p) => p != null),
  )
  const obstacles = scene.obstacles.filter((o) => !moving.has(o.port)).concat(plugs)
  const header = straightPlugShell(adapter.plugs?.[0])
  if (!header || !available(header, scene.bounds, [], fitted, tools)) return
  const start = vec(devices[0]!.from)
  const limit = scene.bounds
    ? front.toArray().reduce((p, d, i) => p + d * scene.bounds![d < 0 ? 'min' : 'max'][i]!, 0)
    : start.dot(front) + devices[0]!.lightChain.tail
  const rowY = vec(adapter.from).dot(across)
  const reach = devices[0]!.lightChain.tail + depth / 2
  let best:
      | ({ cost: number; solution: SelectedRoutes; room: RouteScene } & Pick<
          ReturnType<typeof stack>,
          'plugs' | 'forks'
        >)
      | undefined,
    trials = 0

  // Slidable placement sampled in the actual installed radiator frame.
  // Try the outer cable aisle first, then progressively deeper planes.
  for (const setback of [1, 0.75, 1.65, 2.5, 3.5])
    for (const fraction of [0, 0.5, -0.5, 1, -1, 2, -2, 3, -3, 5, 8, 12])
      for (const step of [1, 0.5, 0, -0.5, -1, -1.5, 2, 3]) {
        const x = start.dot(along) - reach - step * pitch
        const y = rowY - pitch * (devices.length + fraction)
        const z = limit - setback * pitch
        const at = along.clone().multiplyScalar(x).addScaledVector(across, y).addScaledVector(front, z)
        const rack = stack(at, along, across, devices)
        if (!rack.boxes.every((b) => available(b, scene.bounds, [...obstacles, header], fitted, tools)))
          continue
        const specs = lines.map((h, i) => {
          const v = tools.parse({ ...h, ...rack.ends[i]! })
          if (v) v.guides = []
          return v
        })
        if (
          specs.some(
            (s, i) => !s || (rack.ends[i]!.bendRadius ?? Infinity) < s.minR || s.distance > s.h.length,
          )
        )
          continue
        const room = { ...scene, separateWires: true, obstacles: obstacles.concat(rack.boxes) }
        const choices: { choices: RouteCandidate[] }[] = []
        for (const [i, s] of specs.entries()) {
          const row = tools.exitPaths(s, room, 1200)
          const valid = row.choices.filter(
            (c) =>
              fitted.every((p) => tools.clearanceTest(c.segments, p.segments)) &&
              (i === specs.length - 1 || c.segments.every((p) => tools.boxGap(p, header) >= wireClearance)),
          )
          if (!valid.length) break
          choices.push({ choices: valid })
        }
        if (choices.length === lines.length) {
          const solution = tools.pack(choices, specs)
          if (solution.size === lines.length) {
            const cost = [...solution.values()].reduce((v, q) => v + q.path.length / q.spec.h.length, 0)
            if (!best || cost < best.cost)
              best = { cost, solution, room, plugs: rack.plugs, forks: rack.forks }
            if (++trials >= 3) return best
          }
        }
        if (++trials >= (best ? 9 : 38)) return best
      }
  return best
}
