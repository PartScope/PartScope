import type { Triple, Wire, RoutingWorld, ExitVariant, Bounds, ProposedWire } from './types.ts'
import { Vector3 as V, CubicBezierCurve3 } from 'three'
import { map3, axes as indices } from './axes.ts'
const vec = (p: Triple) => new V(...p)
const add = (p: Triple, d: Triple, t = 1) => vec(p).addScaledVector(vec(d), t).toArray()
const diff = (a: Triple, b: Triple) => vec(a).sub(vec(b))
const neg = (a: Triple) => map3(a, (x) => -x)
const proj = (a: Triple, b: Triple) => vec(a).dot(vec(b))
const bezier = (a: Triple, b: Triple, c: Triple, d: Triple, n: number) =>
  new CubicBezierCurve3(...[a, b, c, d].map(vec)).getPoints(n).map((v) => v.toArray())
const guide = (label: string, points: Triple[]) => [{ label, points }]

// These dimensions describe a schematic mated four-pin shell, not the
// maker's harness length or an extra fan controller. A connector has one
// short branch at the front and two opposite bus sockets.
const half: [number, number, number] = [9.25, 4.05, 3.15]
function junction(
  turn: ExitVariant,
  along: Triple,
  across: Triple,
  normal: Triple,
  offset: number,
  depth: number,
) {
  const { pivot, from, slot } = turn
  const side = Math.max(-48, Math.min(48, diff(from, pivot).dot(vec(along))))
  const center = add(add(add(pivot, along, side), normal, offset), across, depth)
  const axes: [Triple, Triple, Triple] = [along, across, normal]
  const size = map3(center, (_, k) => axes.reduce((n, a, i) => n + Math.abs(a[k]) * half[i]!, 0))
  const port = 'pwm-joint/' + slot
  const volume = {
    port,
    min: add(center, size, -1),
    max: add(center, size, 1),
    label: '冷排扇 PWM 对插 · ' + slot,
  }
  return {
    center,
    slot,
    front: add(center, normal, -half[2]),
    left: add(center, along, -half[0]),
    right: add(center, along, half[0]),
    size: map3(half, (n) => 2 * n),
    axes,
    volume,
    datumGrade: 'inferred',
  }
}
function fits(box: Bounds, space: RoutingWorld, used: ReturnType<typeof junction>[]) {
  const overlap = (o: Bounds) =>
    o.min && o.max && indices.every((k) => box.min[k] < o.max[k] + 0.2 && box.max[k] > o.min[k] - 0.2)
  const b = space.bounds
  if (b && indices.some((i) => box.min[i] < b.min[i] || box.max[i] > b.max[i])) return false
  return !space.obstacles?.some(overlap) && !used.some((j) => overlap(j.volume))
}

// The selected header determines which end of the bank carries tach.
// A manual turn can move a single outlet. Keep one bus behind the bank
// and let the flexible solver check each branch from its actual seat.
function arrange(turns: ExitVariant[], to: Triple, space: RoutingWorld) {
  if (turns.length < 2) return
  const bank = turns.slice()
  if (diff(bank[0]!.from, to).lengthSq() > diff(bank.at(-1)!.from, to).lengthSq()) bank.reverse()
  const span = diff(bank.at(-1)!.pivot, bank[0]!.pivot)
  if (!span.lengthSq()) return
  const along = span.normalize().toArray(),
    across = bank[0]!.axis
  if (Math.abs(proj(along, across)) > 0.001) return
  const side = vec(along).cross(vec(across)).normalize().toArray()
  const voted = bank.reduce((sum, t) => sum + proj(t.fromAxis, side), 0)
  const normal = (voted || -side[2]) < 0 ? neg(side) : side
  const radius = Math.abs(diff(bank[0]!.source, bank[0]!.pivot).dot(vec(bank[0]!.dir)))
  const axial = diff(bank[0]!.from, bank[0]!.pivot).dot(vec(across))
  const sign = axial > 0 ? -1 : 1
  for (const offset of [23.6, 18, 28, 34, 40]) {
    for (const inset of [6, 10, 2, 14, 18]) {
      const joins: ReturnType<typeof junction>[] = []
      for (const turn of bank.slice(0, -1)) {
        const j = junction(turn, along, across, normal, radius + offset, axial + sign * inset)
        if (!fits(j.volume, space, joins)) break
        joins.push(j)
      }
      if (joins.length === bank.length - 1) return { joins, bank, along, across, normal }
    }
  }
}

// Keep the header approach tangent to the pin row, then fold along the
// rear edge of the fan bank. This is an optional guide, never a bypass of
// the swept-volume tests. Nonparallel headers use the normal route solver.
type HeaderPath = Pick<Wire, 'from' | 'fromAxis' | 'fromStraight' | 'to' | 'toStraight'> & { toAxis?: Triple }
function headerHint(h: HeaderPath, along: Triple, across: Triple, normal: Triple) {
  const z = h.toAxis,
    y = neg(across),
    x = along
  if (!z || proj(z, normal) > -0.999) return []
  const end = add(h.from, h.fromAxis, (h.fromStraight ?? 0) + 0.5)
  const start = add(h.to, z, (h.toStraight ?? 0) + 0.4)
  const delta = diff(end, start)
  if (delta.dot(vec(x)) < 25 || delta.dot(vec(y)) < 21) return []
  const r = 9.95,
    span = Math.min(18, delta.dot(vec(y)) - r - 1)
  const elbow = add(add(start, z, r), y, r)
  const shoulder = add(elbow, y, delta.dot(vec(y)) - r - span)
  const top = add(add(shoulder, y, span), x, span)
  const dist = diff(end, top).dot(vec(x))
  if (dist <= 3) return []
  const arc = (a: Triple, b: Triple, u: Triple, v: Triple, R: number) =>
    bezier(a, add(a, u, 0.552285 * R), add(b, v, -0.552285 * R), b, 12)
  return guide(
    '冷排后沿至主板风扇插针',
    [
      ...arc(start, elbow, z, y, r),
      ...arc(shoulder, top, y, x, span),
      ...bezier(top, add(top, x, dist * 0.41), add(end, x, -dist * 0.41), end, 32).slice(1),
    ].reverse(),
  )
}
function branchHint(turn: ExitVariant, to: Triple, toAxis: Triple, last: boolean) {
  const a = add(turn.from, turn.fromAxis, 2.75),
    b = add(to, toAxis, 2.25),
    len = diff(a, b).length()
  return guide(
    '冷排风扇 · 扇框背侧串接',
    bezier(
      a,
      add(a, turn.fromAxis, last ? Math.min(29, len * 0.4) : len * 0.36),
      add(b, toAxis, last ? len * 0.57 : len * 0.36),
      b,
      last ? 64 : 24,
    ),
  )
}
function bridgeHint(from: Triple, to: Triple, along: Triple, across: Triple) {
  const length = diff(from, to).length()
  const p = bezier(from, add(from, along, -length * 0.26), add(to, along, length * 0.26), to, 64)
  const points = p.map((v, t) => add(v, across, 2.1 * Math.sin((Math.PI * t) / (p.length - 1)) ** 2))
  return guide('冷排风扇 · 串接桥', points.slice(1, -1))
}

export type FanBankHeader = Partial<Wire> & { to: Triple; fanTurns: ExitVariant[] }
export function connectBank(
  h: ProposedWire | FanBankHeader,
  space: RoutingWorld,
): (ProposedWire | FanBankHeader)[] {
  if (!space?.obstacles || !h.to || !h.fanTurns || h.unavailable) return [h]
  const set = arrange(h.fanTurns, h.to, space)
  if (!set) return [{ ...h, unavailable: '冷排扇对插接头无可用净空，请调整出线方向', unassessed: true }]
  const { bank, joins, along, across, normal } = set
  const root = joins[0]!
  const fanTurns = h.fanTurns.map((t) => {
    const joint = joins.find((j) => j.slot === t.slot)
    return joint ? { ...t, joint } : t
  })
  space.obstacles.push(...joins.map((j) => j.volume))
  const primary = {
    ...h,
    to: h.to,
    fanTurns,
    from: root.left,
    exit: root.left,
    fromOwner: root.volume.port,
    fromAxis: neg(along),
    fromStraight: 3,
    radius: 1.56,
  }
  primary.hints = [...headerHint(primary, along, across, normal), ...(h.hints || [])]
  const rows: (ProposedWire | FanBankHeader)[] = [primary]
  const link = {
    kind: 'wire',
    family: h.family,
    owner: h.owner,
    usage: 'link',
    device: h.device,
    cores: 4,
    radius: 1.56,
    fromStraight: 2.6,
    toStraight: 2.1,
    lengthMode: 'free' as const,
    ratingSource: h.ratingSource,
    datumGrade: 'inferred',
    note: '按相邻风扇串接推定接头位置与支路线形，实际插头与测速支路待核。',
  }
  for (let i = 0; i < bank.length; i++) {
    const t = bank[i]!,
      j = joins[i],
      prev = joins[i - 1]!
    const to = j ? j.front : prev.right,
      toAxis = j ? neg(normal) : along
    rows.push({
      ...link,
      id: t.label + (j ? ' · 近端短线' : ' · 末端串接'),
      slot: t.slot + '/link',
      from: t.from,
      exit: t.exit,
      fromAxis: t.fromAxis,
      to,
      toAxis,
      toOwner: (j || prev).volume.port,
      amps: h.amps == null ? null : h.amps / bank.length,
      feedback: i === 0,
      hints: branchHint(t, to, toAxis, !j),
    })
    if (j && prev)
      rows.push({
        ...link,
        id: '冷排 PWM 串接桥 ' + i,
        slot: t.slot + '/bridge',
        from: j.left,
        exit: j.left,
        fromAxis: neg(along),
        fromOwner: j.volume.port,
        to: prev.right,
        toAxis: along,
        toOwner: prev.volume.port,
        hints: bridgeHint(j.left, prev.right, along, across),
      })
  }
  return rows
}
