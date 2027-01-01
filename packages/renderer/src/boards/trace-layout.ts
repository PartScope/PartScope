import type {
  BoardProfile,
  TraceLink,
  Triple,
  BoardHop,
  BoardSession,
  TracePlan,
  TraceChoice,
  TraceTag,
  Pair,
} from '@partscope/fit/types'
import { routePlan, routeChain, hasPhysicalGate } from './board.ts'
import { slimKeys, expansionKeys, portCaption, connectorName } from './connector-view.ts'

// The block diagram and the measured PCB are different coordinate systems.
// Preserve the registered component / bank anchors. Construct only the
// illustrative interconnects here, never a component location.
const delta = (a: Triple, b: Triple): Triple => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const average = (points: Triple[]): Triple => {
  const mean = (i: 0 | 1 | 2) => points.reduce((s, p) => s + p[i], 0) / points.length
  return [mean(0), mean(1), mean(2)]
}
const length = (a: Pair | Triple, b: Pair | Triple) => Math.hypot(a[0] - b[0], a[1] - b[1])
const near = (a: Pair | Triple, b: Pair | Triple) => length(a, b) < 1e-5
function distance(p: Pair | Triple, a: Pair | Triple, b: Pair | Triple) {
  const x = b[0] - a[0],
    y = b[1] - a[1]
  const t = Math.max(0, Math.min(1, ((p[0]! - a[0]) * x + (p[1] - a[1]) * y) / (x * x + y * y || 1)))
  return Math.hypot(a[0] + t * x - p[0]!, a[1] + t * y - p[1])
}
const compact = <P extends Pair | Triple>(path: P[]) => path.filter((v, i) => !i || !near(v, path[i - 1]!))
function spine(a: Triple, b: Triple, pad: number, holes: Triple[], shift = 0, incoming?: Triple) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    sx = Math.sign(dx),
    sy = Math.sign(dy)
  const diag = Math.min(Math.abs(dx), Math.abs(dy)),
    ax = dx - diag * sx,
    ay = dy - diag * sy
  let best: (Pair | Triple)[] | undefined,
    cost = Infinity
  // Prefer long parallel sections with 45° turns. Score an entire corridor
  // against the board's actual mounting holes, including the outer lanes.
  const consider = (path: (Pair | Triple)[], preference: number) => {
    path = compact(path)
    let score = preference
    if (incoming && path.length > 1) {
      const [x, y] = incoming,
        next = path[1]!
      const cos = ((next[0] - a[0]) * x + (next[1] - a[1]) * y) / (Math.hypot(x, y) * length(a, next) || 1)
      if (cos < -0.15) score += -cos * 7
    }
    for (let i = 1; i < path.length; i++) {
      const u = path[i - 1]!,
        v = path[i]!
      if (path.length > 2 && length(u, v) < pad * 0.55) score += 5
      for (const hole of holes) {
        const clearance = distance(hole, u, v) - pad
        if (clearance < 5) score += 1000 * (5 - clearance)
      }
    }
    if (score < cost) {
      cost = score
      best = path
    }
  }
  for (const t of [0.46, 0.25, 0.73, 0.12, 0.87, 0, 1]) {
    consider(
      [a, [a[0] + t * ax, a[1] + t * ay], [b[0] - (1 - t) * ax, b[1] - (1 - t) * ay], b],
      Math.abs(t - 0.46 - shift) * 2,
    )
    const x = diag * sx,
      y = diag * sy
    consider(
      [a, [a[0] + t * x, a[1] + t * y], [b[0] - (1 - t) * x, b[1] - (1 - t) * y], b],
      1.2 + Math.abs(t - 0.45),
    )
  }
  if (diag > 8) {
    const c = Math.min(24, diag * 0.58)
    consider([a, [a[0], b[1] - sy * c], [a[0] + sx * c, b[1]], b], 1.7)
    consider([a, [b[0] - sx * c, a[1]], [b[0], a[1] + sy * c], b], 1.9)
  }
  if (cost > 100) {
    for (const delta of [9, -9, 14, -14, 20, -20]) {
      const v = Math.abs(dx) > Math.abs(dy) ? 0 : 1,
        w = v === 1 ? 0 : 1
      const s = Math.sign(b[v] - a[v]),
        p: Triple = [...a],
        q: Triple = [...b]
      const height = a[w] + delta,
        span = Math.abs(height - b[w])
      if (Math.abs(b[v] - a[v]) <= Math.abs(delta) + span) continue
      p[v] += s * Math.abs(delta)
      p[w] = height
      q[v] -= s * span
      q[w] = height
      consider([a, p, q, b], 3 + Math.abs(delta) / 10)
    }
  }
  if (!best || best.length < 2) return [a, b]
  return best.map(([x, y], i): Triple => [
    x,
    y,
    i === 0 ? a[2] : i === best!.length - 1 ? b[2] : (a[2] + b[2]) / 2,
  ])
}
function parallel(path: Triple[], offset: number) {
  const normal = path.slice(1).map(([x, y]: Pair | Triple, i): Pair | Triple => {
    const a = path[i]!,
      d = length([x, y], a) || 1
    return [(a[1] - y) / d, (x - a[0]) / d]
  })
  return path.map(([x, y, z]: Triple, i): Triple => {
    const m = normal[i - 1] || normal[i]!,
      n = normal[i] || m
    const f = offset / Math.max(0.1, 1 + m[0] * n[0] + m[1] * n[1])
    return [x + (m[0] + n[0]) * f, y + (m[1] + n[1]) * f, z]
  })
}
// A diverging fan uses equally spaced ports. Each leg enters its registered
// package separately. A switch with unknown XY stays in the logical path only.
function viaGroup(def: BoardProfile, link: TraceLink, paths: Triple[][], hops: BoardHop[], holes: Triple[]) {
  const sorted = [...hops].sort((u, v) => u.input - v.input)
  const physical = sorted.map((h) => {
    const point = h.at == null ? undefined : paths[h.lane]?.[h.at]
    if (!point) throw Error('Missing switch coordinates for ' + h.gate)
    return point
  })
  const horizontal =
    Math.abs(physical.at(-1)![0] - physical[0]![0]) >= Math.abs(physical.at(-1)![1] - physical[0]![1])
  const i = horizontal ? 0 : 1,
    j = i === 1 ? 0 : 1
  const sign = Math.sign(physical.at(-1)![i] - physical[0]![i]) || 1
  const ports = sorted.map((h) => paths[h.lane]!)
  const from = average(ports.map((p) => p[0]!)),
    to = average(ports.map((p) => p.at(-1)!))
  const mid = average(physical)
  const hasDirect = link.paths.length > sorted.length
  const bank = def.muxes[hops[0]!.gate],
    total = bank!.width
  const group = sorted.map(({ input }) => input - (total - 1) / 2)
  const sweep = Math.sign(mid[j] - from[j]),
    returning = sweep * (to[j] - mid[j]) < 0
  const turn = Math.max(...physical.map((p) => sweep * p[j])) + 6
  const left = (to[i] - mid[i]) * sign < 0
  const fan = (a: Triple, b: Triple, lead: number) => {
    const x = b[i] - a[i],
      y = b[j] - a[j]
    if (Math.abs(y) <= Math.abs(x) + 1.5) return spine(a, b, 0.5, holes)
    const v = Math.sign(y),
      c = Math.min(lead, Math.abs(y) - Math.abs(x) - 0.4)
    const u: Triple = [...a],
      w: Triple = [...b]
    u[j] += v * c
    w[j] = u[j] + v * Math.abs(x)
    return compact([a, u, w, b])
  }
  sorted.forEach((h, k) => {
    const v = physical[k]!,
      a: Triple = [...from],
      b: Triple = [...to],
      off = group[k]! * sign
    a[i] += (hasDirect ? 7.2 : 0) + off * 1.78
    const first = fan(a, v, hasDirect ? 31 + k * 0.95 : 15 + k * 0.91)
    let second: Triple[]
    if (returning) {
      // On a hairpin the outside lane must wrap around the inside one, not
      // retrace the incoming segment. Keep the pad itself as a hard waypoint.
      const n = left ? h.input : total - 1 - h.input,
        dir = (left ? -1 : 1) * sign
      const row = (turn + 2.18 * n) * sweep,
        lead = Math.min(4, Math.abs(row - v[j]) * 0.74)
      b[i] -= off * 1.88
      const span = Math.min(Math.abs(b[i] - v[i]) - lead - 2, Math.abs(row - b[j]) * 0.44, 20)
      const u: Triple = [...v],
        w: Triple = [...v],
        x: Triple = [...b],
        y: Triple = [...b]
      u[j] = row - lead * sweep
      w[j] = x[j] = row
      w[i] += dir * lead
      x[i] -= dir * span
      y[j] = row - span * sweep
      second = span > 1 ? compact([v, u, w, x, y, b]) : spine(v, b, 0.5, holes)
    } else {
      // Use the length of the expansion slot rather than converging the
      // individual traces onto one point just beyond the switch array.
      b[i] += hasDirect ? mid[i] - to[i] + 0.9 * (v[i] - mid[i]) : off * 1.85
      second = fan(v, b, hasDirect ? 4.8 : 20 + (left ? k : total - 1 - k) * 0.75)
    }
    h.at = first.length - 1
    paths[h.lane]! = first.concat(second.slice(1))
  })
}
const geometry = new WeakMap<Triple[][], Pick<TraceLink, 'paths' | 'hops' | 'spaced'>>()
function layoutLink(def: BoardProfile, link: TraceLink, parents: Map<string, Triple>): TraceLink {
  if (
    link.junction != null ||
    ['DDR', 'D4', 'D5', 'DP'].includes(link.speed) ||
    link.paths.some((p) => p.length > 3)
  )
    return link
  const parent = def.edges[link.key]?.parent || def.hubs.find((h) => h.key === link.key)?.parent
  const incoming = (parent && parents.get(parent)) || undefined
  const cached = geometry.get(link.paths)
  if (cached) return { ...link, ...cached }
  const holes = (def.mounts || []).map((m) => m.origin).filter(Boolean)
  const paths = link.paths.slice(),
    hops = link.hops?.map((h) => ({ ...h })) || []
  const direct = paths.map((p, i) => i).filter((i) => !hops.some((h) => h.lane === i))
  if (direct.length) {
    const a = average(direct.map((i) => paths[i]![0]!)),
      b = average(direct.map((i) => paths[i]!.at(-1)!))
    const n = direct.length,
      pitch = n > 8 ? 1.06 : n > 4 ? 1.55 : 1.86
    if (hops.length && n >= 4) {
      a[0] -= 6.5
      b[0] -= 9
    }
    const trunk = spine(a, b, 0.4 + (pitch * (n - 1)) / 2, holes, hops.length ? -0.34 : 0, incoming)
    direct.forEach((id, i) => {
      paths[id] = parallel(trunk, (i - (n - 1) / 2) * pitch)
    })
  }
  if (hops.length) viaGroup(def, link, paths, hops, holes)
  const shape = { paths, hops, spaced: true }
  geometry.set(link.paths, shape)
  return { ...link, ...shape }
}
export const nameOf = (s: BoardSession, k: string) =>
  s.edges[k]?.title || s.def.hubs.find((q) => q.key === k)?.label || k
export function chainLabels(s: BoardSession, keys: string[]) {
  return keys.flatMap((k) => {
    const item = s.edges[k],
      mux = item?.mux,
      via = item?.logicalVia
    const tags: string[] = []
    if (mux)
      tags.push(
        (mux.direct ? '直连 ×' + mux.direct + ' + ' : '') +
          (hasPhysicalGate(mux) ? 'MUX' : '共享') +
          ' ×' +
          mux.sw,
      )
    if (via) tags.push(via)
    tags.push(nameOf(s, k))
    return tags
  })
}
function choicesFor(s: BoardSession, kind: string, ports: string[]) {
  const { def: d, edges } = s
  const hubs = d.hubs.slice(1).map((q) => q.key)
  const result: TraceChoice[] = []
  const route = d.routes[kind] || []
  if (!['cpu', 'pch'].includes(kind)) return result
  if (kind === 'cpu' && ports.length) {
    const direct = ports.filter((k) => edges[k]?.parent === d.hubs[0]!.key && route.includes(k))
    if (direct.length) {
      result.push({
        value: 'expansion',
        label: '扩展与存储总览',
        group: '通道分配',
        keys: expansionKeys(d, direct),
        aggregate: true,
      })
      result.push({
        value: 'slim',
        label: 'SlimSAS · ' + direct.length + ' 口',
        group: '通道分配',
        keys: direct,
        aggregate: true,
      })
    }
  }
  if (kind === 'pch')
    result.push({ value: 'trunk', label: hubs.length > 1 ? '双桥级联' : '上行链路', keys: hubs })
  for (const edge of Object.values(edges)) {
    if ((edge.off && !ports.includes(edge.key)) || !d.wires[edge.key]?.length) continue
    const chipset = hubs.some((k) => edge.chain.includes(k))
    if (kind === 'pch' ? !chipset : chipset || edge.channel || edge.trace === 'ram') continue
    const keys = edge.chain.slice(1)
    const parent = keys.filter((k) => hubs.includes(k)).at(-1)
    result.push({
      value: edge.key,
      label: edge.title,
      keys,
      group: ports.includes(edge.key) ? 'SlimSAS' : parent ? nameOf(s, parent) : nameOf(s, 'cpu'),
    })
  }
  if (kind === 'cpu' && hubs.length)
    result.push({ value: 'trunk', label: '芯片组上行', keys: hubs.slice(0, 1) })
  if (route.length > 1)
    result.push({ value: 'all', label: kind === 'pch' ? '扩展链路总览' : '处理器总览', keys: route })
  return result
}
function traceTags(s: BoardSession, links: TraceLink[], keys: string[]) {
  const pins: (TraceTag & { key: string })[] = []
  for (const k of keys) {
    const start = links.find((l) => l.key === k),
      end = links.find(
        (l) => s.edges[l.key]?.parent === k || s.def.hubs.some((h) => h.key === l.key && h.parent === k),
      )
    const link = start || end
    if (!link) continue
    const [x, y, z] = average(link.paths.map((p) => p[start ? -1 + p.length : 0]!))
    const edge = s.edges[k]
    const label = nameOf(s, k).split(' · ')[0]!
    pins.push({
      key: k,
      label,
      x,
      y,
      z,
      speed: link.speed,
      leader: true,
      inferred: edge?.placementUnknown || s.def.hubs.find((h) => h.key === k)?.placementUnknown,
    })
  }
  return pins
}
// Also support older profiles whose logic-only gates once used artificial
// coordinates. Cache endpoint pairs, independent of camera and interaction.
const spans = new WeakMap<Triple[][], Triple[][]>()
function separateAllocation(d: BoardProfile, plan: TracePlan): TracePlan {
  const allocations = plan.gates.filter((g) => !hasPhysicalGate(g))
  if (!allocations.length) return plan
  const keys = new Set(allocations.map((g) => g.id))
  const entries = new Map<string, Triple>()
  const links = plan.links.map((l) => {
    if (!l.hops?.some((h) => keys.has(h.gate))) return l
    let paths = spans.get(l.paths)
    if (!paths) {
      paths = l.paths.map((p) => [p[0]!, p.at(-1)!])
      spans.set(l.paths, paths)
    }
    return layoutLink(d, { ...l, hops: [], paths, junction: undefined }, entries)
  })
  return {
    ...plan,
    links,
    allocations,
    gates: plan.gates.filter(hasPhysicalGate),
    tags: plan.tags.filter((t) => !/MUX|Q-SW/i.test(t.label)),
  }
}
export function planForView(s: BoardSession, kind: string, size = 0, requested = '') {
  const d = s.def
  if (!d.ioProof && !d.traceLayout) return separateAllocation(d, routePlan(s, kind, size))
  const ports = slimKeys(d)
  const choices = choicesFor(s, kind, ports)
  let branch = choices.find((o) => o.value === requested)
  if (
    !branch &&
    requested &&
    s.edges[requested] &&
    !s.edges[requested].off &&
    !choices.length &&
    !['ram', 'm2all'].includes(kind)
  ) {
    branch = { value: requested, label: nameOf(s, requested), keys: s.edges[requested].chain.slice(1) }
  }
  if (!branch && choices.length) branch = choices[0]
  if (kind === 'pch' && s.loads) branch = choices.find((o) => o.value === 'all')
  // Some profiles use 'sata' as a view of the switchable SlimSAS sockets,
  // others have a separate group of native ports alongside the SlimSAS bank.
  const route = d.routes[kind] || []
  const slimSata = kind === 'sata' && route.some((k) => ports.includes(k))
  const keys = branch?.keys || (slimSata ? route.filter((k) => ports.includes(k)) : route)
  const scoped = { ...s, def: { ...d, routes: { ...d.routes, [kind]: keys } } }
  const base = separateAllocation(d, routePlan(scoped, kind, size))
  const entries = new Map<string, Triple>()
  const links =
    kind === 'ram'
      ? base.links
      : base.links.map((l) => {
          const drawn = l.spaced ? l : layoutLink(d, l, entries)
          const points = drawn.paths[0]
          if (points && points.length > 1) entries.set(l.key, delta(points.at(-1)!, points.at(-2)!))
          return drawn
        })
  const single = branch && !branch.aggregate && branch.value !== 'all'
  const candidate = single && branch ? (branch.keys.at(-1) ?? kind) : kind
  const chain = routeChain(d, candidate)
  const actual = new Set(links.map((l) => l.key))
  const tagged =
    kind !== 'ram' && kind !== 'm2all' && chain.length > 1 && actual.has(candidate) && actual.size <= 5
  const labelKeys = tagged ? chain : []
  let tags = tagged ? traceTags(s, links, labelKeys) : base.tags
  const group = branch?.aggregate || (ports.length && kind === 'slim') || slimSata
  if (group) {
    tags = traceTags(s, links, keys).map((t) => {
      const e = s.edges[t.key]
      if (!e) return t
      return { ...t, connector: ports.includes(t.key), label: connectorName(e) + ' ' + portCaption(d, e) }
    })
  }
  const selectedLink = tagged || ports.includes(candidate) ? candidate : ''
  return {
    ...base,
    links,
    slimSata,
    choices,
    branch,
    chain: labelKeys,
    tags,
    scoped: !!single,
    selectedLink,
    frameKeys: group || ports.includes(candidate) ? keys : null,
  }
}
