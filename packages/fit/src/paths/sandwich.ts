import { map3 } from '../axes.ts'
import { isPoint } from '../axes.ts'
import type { RouteGuide } from '../routes.ts'
import type {
  Wire,
  Barrier,
  RoutingWorld,
  ExitClearance,
  Triple,
  PathRequest,
  HintPath,
  Bounds,
  Opening,
  WayPoint,
} from '../types.ts'
import { guidesFor } from '../route-patterns.ts'

// Scope is the specific revision, not every product using this family name.
// Source timestamps describe visible portions only. Connect the unseen sections
// against this build's fitted solids, headers and feed-throughs.
const ref = 'formd-t1-reference'
const t1 = 'formd-t1-sandwich'
const a4 = 'lian-li-a4-h2o-x5'
const ridge = 'ridge-pcie4-black'
const nano = 'fractal-torrent-nano'
const formd = 'https://cdn.shopify.com/s/files/1/0829/9839/5198/files/'
const a4Manual = 'https://drive.google.com/file/d/1Ak5UimPIHmOuHhRNz-derkqw_d_U3P_9/view?usp=sharing'
const ridgeManual =
  'https://assets.fractal-design.com/files/uxzbxy2o/production/0a6542fc4e029baba7a480306ede3adf7153470a.pdf'
const nanoManual = 'https://www.fractal-design.cn/app/uploads/2024/10/Torrent-Nano-Manual-V1.1_2024-10-28.pdf'
const film = (id: string, t: number) => 'https://www.bilibili.com/video/' + id + '/?t=' + t
export const sources = {
  [ref]: [formd + '20250415_FT2.1_REFManual_V2_HY_C.pdf?v=1744687965#page=8', film('BV1EicXzYED7', 285)],
  [t1]: [formd + '20240613_T1_2.1_Assembly_Manual_V8_HY.pdf?v=1718276180#page=13', film('BV1rXpvzVEDy', 224)],
  [a4]: [a4Manual + '#page=14', a4Manual + '#page=15'],
  [ridge]: [ridgeManual + '#page=40', ridgeManual + '#page=41'],
  [nano]: [nanoManual + '#page=14', film('BV18N4y1R7qc', 215)],
}

const vec = isPoint
const dist = (a: Triple, b: Triple) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
const mix = (a: Triple, b: Triple, t: number) => map3(a, (v, i) => v + (b[i]! - v) * t)
const clip = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))
const shift = (p: Triple, axis: number, delta: number) => map3(p, (n, i) => (axis === i ? n + delta : n))
type PathContext = {
  r: number
  start: Triple
  end: Triple
  world: RoutingWorld & { bounds: Bounds }
  line: Wire
  lines: Wire[]
  chassis: string
  out: HintPath[]
  patterns: RouteGuide[]
}
function neck(h: Wire, end: 'from' | 'to') {
  const axis = end === 'from' ? h.fromAxis : h.toAxis
  const d = (end === 'from' ? h.fromStraight : h.toStraight) || 0
  return vec(axis) ? map3(h[end], (n, i) => n + axis[i] * d) : h[end]
}
function outside(p: Triple, r: number, box: Barrier) {
  let d = 0
  for (let k: 0 | 1 | 2 = 0; k < 3; k++) {
    const v = Math.max(0, p[k]! - box.max[k]!, box.min[k]! - p[k]!)
    if (v > r) return true
    d += v * v
  }
  return d > r * r
}
function clear({ world, r }: PathContext, p: Triple) {
  const { min, max } = world.bounds
  return (
    vec(p) &&
    p.every((n, i) => n >= min[i]! + r && n <= max[i]! - r) &&
    !(world.obstacles || []).some((o) => o?.min && o.max && !outside(p, r, o))
  )
}

// A hint is a point sampled *inside* an oriented area, not a permission
// to cross a panel. Only a real, fitted gate can grant a passage.
function sample(
  ctx: PathContext,
  c: Triple,
  half: Triple,
  aim: Triple,
  frame: number[] | null,
  axis?: number,
) {
  const { r } = ctx
  const span = map3(half, (n, i) => (i === axis ? 0 : n - r - 0.35))
  if (span.some((n) => n < 0)) return null
  const project = (a: Triple, i: number) =>
    frame
      ? frame[i * 4]! * (a[0] - c[0]) + frame[i * 4 + 1]! * (a[1] - c[1]) + frame[i * 4 + 2]! * (a[2] - c[2])
      : a[i]! - c[i]!
  const selected = map3(span, (n, i) => clip(project(aim, i), -n, n))
  const point = (p: Triple) =>
    map3(c, (n, i) => n + (frame ? frame[i]! * p[0] + frame[4 + i]! * p[1] + frame[8 + i]! * p[2] : p[i]!))
  const targets: Triple[] = [selected, map3(selected, (d) => d * 0.55), [0, 0, 0]]
  for (let i: 0 | 1 | 2 = 0; i < 3; i++)
    if (i !== axis) {
      for (const sign of [-1, 1]) targets.push(shift(selected, i, sign * span[i]! - selected[i]!))
    }
  for (const local of targets) {
    const p = point(local)
    if (clear(ctx, p)) return p
  }
  return null
}

const guidePoint = (ctx: PathContext, z: WayPoint, aim: Triple) =>
  sample(ctx, [z.frame[12]!, z.frame[13]!, z.frame[14]!], z.half, aim, z.frame)
const qualified = (p: RouteGuide, h: Wire) =>
  p.evidence
    ?.filter(
      (e) =>
        e.scope === 'exact' &&
        e.family === h.family &&
        typeof e.url === 'string' &&
        e.url.startsWith('https://'),
    )
    .map((e) =>
      'kind' in e
        ? e.url.split('#')[0] + '#page=' + e.page
        : e.url + (e.url.includes('?') ? '&' : '?') + 't=' + e.start,
    ) || []

function add(
  ctx: PathContext,
  label: string | undefined,
  points: (Triple | null | undefined)[],
  via: Opening[] = [],
  evidence: string[] = [],
  anchors: string[] = [],
) {
  const { out, chassis, world, line } = ctx
  if (!label || out.length >= 8 || points.some((p) => !p || !clear(ctx, p))) return
  const filtered = points
    .filter(isPoint)
    .filter(
      (p, i) => dist(p, line.from) > 0.5 && dist(p, line.to) > 0.5 && (!i || dist(p, points[i - 1]!) > 0.5),
    )
  if (!filtered.length && !via.length) return
  const item: HintPath = { label, evidence, rear: chassis === nano }
  if (filtered.length) item.points = filtered
  if (via.length) item.via = via.map((w) => w.id)
  const ties = anchors.filter((id) => world.tray?.anchors?.some((a) => a.id === id))
  if (ties.length) item.anchors = ties
  if (!out.some((q) => JSON.stringify([q.points, q.via]) === JSON.stringify([item.points, item.via])))
    out.push(item)
}

function openings(ctx: PathContext) {
  const tray = ctx.world.tray
  return [...(tray?.windows || []), ...(tray?.passages || [])].filter(
    (w): w is Opening =>
      !!w?.id &&
      w.open !== false &&
      [0, 1, 2].includes(w.axis ?? -1) &&
      vec(w.gate?.at) &&
      vec(w.gate.size) &&
      w.gate.size.every((n, i) => i === w.axis || n > ctx.r * 2 + 0.7),
  )
}
function gatePoint(ctx: PathContext, w: Opening, aim: Triple) {
  return sample(
    ctx,
    w.gate.at,
    map3(w.gate.size, (n) => n / 2),
    aim,
    null,
    w.axis,
  )
}
function through(ctx: PathContext, w: Opening) {
  const {
    axis: k,
    gate: { at },
  } = w
  return (ctx.start[k] - at[k]) * (ctx.end[k] - at[k]) < 0
}
function tipInside(ctx: PathContext, w: Opening, at: Triple, sign: number) {
  const d = w.gate.size[w.axis] * 0.5 + ctx.r + 1
  const p = shift(at, w.axis, sign * d)
  return clear(ctx, p) ? [p] : []
}

function gateHints(ctx: PathContext, choices: Opening[], label: string, evidence: string[] = []) {
  for (const w of choices.slice(0, 3)) {
    const aim = mix(ctx.start, ctx.end, 0.5)
    const p = gatePoint(ctx, w, aim)
    if (!p) continue
    const side = Math.sign(ctx.start[w.axis] - p[w.axis])
    add(ctx, label, [...tipInside(ctx, w, p, side), p, ...tipInside(ctx, w, p, -side)], [w], evidence)
    add(ctx, label, [], [w], evidence)
  }
}

function inGuides(ctx: PathContext) {
  const { line, world } = ctx
  // Connector orientation matters. A downward FE plug isn't a lateral
  // outlet. A dual 8-pin example can't establish the route of a single 16-pin.
  return guidesFor(world.patterns, line).filter(
    (p) =>
      !p.inactive &&
      qualified(p, line).length &&
      (p.id !== 'sw-fe-seat' || line.toAxis?.[1] < -0.5) &&
      (p.id !== 'ref-gpu-pair' ||
        (line.cores === 8 && ctx.lines.filter((l) => l?.family === 'gpu' && l.cores === 8).length === 2)) &&
      (!['tn-gpu-under', 'tn-gpu-over'].includes(p.id) || line.toAxis?.[2] > 0.5),
  )
}

function guideHints(ctx: PathContext) {
  const { start, end, line, patterns } = ctx
  for (const pattern of patterns) {
    const evidence = qualified(pattern, line)
    const zones = pattern.via.filter((z) => {
      const center = z.frame.slice(12, 15)
      // Don't force the corner opposite a right-hand EPS socket.
      return z.id !== 'eps-corner' || Math.abs(center[0]! - end[0]) <= z.half[0] + 20
    })
    const points = zones.map((z, i) => {
      const aim = mix(start, end, (i + 1) / (zones.length + 1))
      if (z.id === 'eps-base' || z.id === 'board-top') aim[0] = end[0]
      return guidePoint(ctx, z, aim)
    })
    if (points.every(Boolean)) add(ctx, pattern.label, points, [], evidence)
    // Only claim a visible section if its points fit. Do not claim that a
    // skipped, obstructed part of a photographed run has been reproduced.
    if (points.length > 1)
      for (const p of points) if (p) add(ctx, pattern.label + '（局部）', [p], [], evidence)
  }
}

// T1 Sandwich uses the moving centre spine, the A4 a roof/floor rack.
// A board-side wire never has to enter the graphics chamber just to hide it.
function splitChamber(ctx: PathContext) {
  const { chassis, line, start, end, patterns } = ctx
  const holes = openings(ctx).filter((w) => through(ctx, w))
  const cross = holes.filter((w) => w.axis === 2)
  const f = line.family
  const profile = patterns[0]
  const evidence = profile ? qualified(profile, line) : []
  const suffix = evidence.length ? '（局部）' : '（结构推算）'
  if (f === 'hose' || f === 'gpu-hose') {
    if (profile) guideHints(ctx)
    if (chassis === a4 && profile?.id === 'a4-rad-front-arc') {
      gateHints(
        ctx,
        holes.filter((w) => w.id === 'rad-in'),
        '沿内存外缘接顶排' + suffix,
        evidence,
      )
    }
    return
  }
  if (f === 'pwm' && line.owner === 'cooler' && !line.slot?.startsWith('cooler/rad-')) return
  if (f === 'pwm' && chassis === a4 && line.slot?.startsWith('roof-')) {
    // Only the Y-normal roof interface belongs to this local transition.
    // Neither rad-in nor a virtual fan lip is a general spine opening.
    gateHints(
      ctx,
      holes.filter((w) => w.id === 'fan-top'),
      '顶架内侧下线（结构推算）',
    )
    return
  }
  if (cross.length) {
    const preferred =
      chassis === a4
        ? f === 'ac'
          ? 'over-psu'
          : 'floor-gate'
        : f === 'ac'
          ? 'spine-void'
          : f === 'gpu'
            ? 'sfx-roof'
            : 'board-flank'
    const score = (w: Opening) =>
      dist(start, w.gate.at) + dist(end, w.gate.at) - (w.id === preferred ? 40 : 0)
    cross.sort((a, b) => score(a) - score(b))
    const title = chassis === a4 ? (f === 'ac' ? '电源架上沿换面' : '从底架换面') : '沿中脊开口换面'
    gateHints(ctx, cross, title + suffix, evidence)
    return
  }
  guideHints(ctx)
}

// On Ridge the PCIe crossbar runs across the two compartments in the
// same plane, and the mounting feet may move without rotating the tray.
// Front-panel leads share the PSU/board gap; avoid the fan sweep at the
// graphics end. Treat this as a geometric preference, not a cable opening.
function sideBySide(ctx: PathContext) {
  guideHints(ctx)
  if (!['panel', 'audio', 'type-e', 'usb19'].includes(ctx.line.family ?? '')) return
  const zones = ctx.world.patterns?.find((p) => !p.inactive && p.family === 'atx')?.via || []
  const column = zones.find((z) => z.id === 'atx-column')
  if (!column) return
  const high = guidePoint(ctx, column, ctx.start)
  const low = guidePoint(ctx, column, ctx.end)
  if (high && low) add(ctx, '主板与电源间收束（结构推算）', [high, low])
}

// The top-mounted ATX option in Torrent Nano really has a rear tray.
// Candidate exits are ranked by the installed socket, including EPS on
// opposite sides of the board, never by a fixed upper-left location.
function topSupply(ctx: PathContext) {
  const { world, line, start, end, patterns } = ctx
  if (line.kind === 'hose') {
    guideHints(ctx)
    return
  }
  if (line.usage === 'cpu' || line.usage === 'pump' || line.owner === 'cooler') return
  const gates = openings(ctx).filter((w) => w.axis === 2)
  const entry = gates.find((w) => w.id === 'upper-edge')
  if (!entry) return
  const power = ['atx', 'gpu', 'eps'].includes(line.family ?? '')
  const onRear = (p: Triple) => p[2] < entry.gate.at[2]
  const sorted = (p: Triple, omit?: Opening) =>
    gates.filter((w) => w !== omit).sort((a, b) => dist(p, a.gate.at) - dist(p, b.gate.at))
  if (onRear(start) !== onRear(end)) {
    gateHints(ctx, sorted(onRear(start) ? end : start), '就近穿主板托盘（结构推算）')
    return
  }
  if (!power || onRear(start)) return
  if (!world.tray) return
  const ties = world.tray.anchors || []
  const back = world.tray.channels?.find((c) => c.id === 'upper')?.at?.[2]
  if (back === undefined || !Number.isFinite(back) || back >= entry.gate.at[2]) return
  const exits = sorted(end, entry).slice(0, 3)
  const input = gatePoint(ctx, entry, start)
  for (const exit of exits) {
    const target = gatePoint(ctx, exit, end)
    if (!input || !target) continue
    const nick =
      line.family === 'eps' && exit.id === 'eps-pass'
        ? '先穿 CPU 供电'
        : line.family === 'gpu'
          ? '沿前柱藏显卡线'
          : '上仓出线，托盘背面收束'
    const contact = patterns.find(
      (p) =>
        (p.id === 'tn-eps-pre' && exit.id === 'eps-pass') ||
        (p.id === 'tn-dimm-turn' && exit.id === 'atx-pass') ||
        (p.id === 'tn-gpu-under' && exit.id === 'gpu-pass') ||
        (p.id === 'tn-gpu-over' && exit.id === 'front-pass'),
    )
    const ev = contact ? qualified(contact, line) : []
    const title = nick + (ev.length ? '（局部）' : '（结构推算）')
    const anchors = ties
      .filter(
        (tie) =>
          tie.id?.startsWith('vertical-') &&
          tie.at[1] < input[1] &&
          tie.at[1] > target[1] &&
          target[0] > entry.gate.at[0] - entry.gate.size[0] / 2,
      )
      .sort((a, b) => b.at[1] - a.at[1])
    const pa: Triple = [input[0], input[1], back]
    const pb: Triple = [target[0], target[1], back]
    const sequence = [entry, exit]
    const path = [input, pa, ...anchors.map((a) => a.at), pb, target]
    add(
      ctx,
      title,
      path,
      sequence,
      ev,
      anchors.map((a) => a.id!),
    )
    add(ctx, title, [input, pa, pb, target], sequence, ev)
    add(
      ctx,
      title,
      [],
      sequence,
      ev,
      anchors.map((a) => a.id!),
    )
  }
}

export function suggestions({ line, world, lines = [], chassis }: PathRequest) {
  if (
    !chassis ||
    !Object.hasOwn(sources, chassis) ||
    line?.unavailable ||
    !vec(line?.from) ||
    !vec(line?.to) ||
    !vec(world?.bounds?.min) ||
    !vec(world.bounds.max) ||
    !(line.radius > 0)
  )
    return []
  const ctx: PathContext = {
    line,
    patterns: [],
    world: { ...world, bounds: world.bounds },
    lines: Array.isArray(lines) ? lines : [],
    chassis,
    start: neck(line, 'from'),
    end: neck(line, 'to'),
    r: line.radius,
    out: [],
  }
  ctx.patterns = inGuides(ctx)
  if (chassis === nano) topSupply(ctx)
  else if (chassis === t1 || chassis === a4) splitChamber(ctx)
  else if (chassis === ridge) sideBySide(ctx)
  else guideHints(ctx)
  return ctx.out
}

// The T1 assembly reference shows the harness curling toward the front
// panel, then climbing beside the card. Locations are derived from the
// actual card, socket, front skin and floor, not the reference GPU's SKU.
// The two branches stay on their respective sides of the shared plug.
export function frontRise(world: RoutingWorld, h: Wire, end: Wire, space: ExitClearance, variant: number) {
  if (
    world.chassis !== t1 ||
    world.freeRoute ||
    h.requiredWindow ||
    !world.bounds ||
    h.fromStraight === undefined ||
    space.axis !== 1 ||
    space.sign !== -1 ||
    end.toAxis[0] < 0.99 ||
    h.fromAxis[1] < 0.99 ||
    !h.commonPlug
  )
    return
  const shells = world.obstacles || []
  const card = shells.filter((b) => b.host === (h.owner || 'gpu') && b.max[0] > end.to[0])
  if (!card.length) return
  const edge = Math.max(...card.map((b) => b.max[0]))
  const floor = h.commonPlug.at[1] - space.travel
  const bottom = Math.min(...card.map((b) => b.min[1]))
  const skin = Math.min(
    world.bounds.max[0],
    ...shells
      .filter(
        (b) => b.min[0] > edge && b.max[2] - b.min[2] > 0.6 * (world.bounds!.max[2] - world.bounds!.min[2]),
      )
      .map((b) => b.min[0]),
  )
  const r = h.radius,
    pad = 2 * r + 1
  if (skin - edge < 2 * r || bottom - floor < 2 * r || edge - end.to[0] < r * 5) return
  const [sx, sy, sz] = h.from,
    [tx, , tz] = end.to
  const side = Math.sign(tz - h.commonPlug.at[2])
  const x = clip(edge + pad + (variant > 0 ? 2 : 0), edge + r, skin - r)
  const y = (floor + bottom) / 2
  const z = tz + side * 0.55 * r
  const crest = sy + h.fromStraight + 4 * r - side * 0.85 * r
  const dz = sz - h.commonPlug.at[2]
  const bend = pad * 1.2
  const toe = Math.min(crest - 2 * pad, Math.max(...card.map((b) => b.max[1])) - r)
  const points: Triple[] = [
    [sx, crest, sz - dz * 0.26],
    [x - bend, crest, sz + (z - sz) * 0.62],
    [x, toe, z * 0.93],
    [x, (toe + y) / 2, z],
    [x, y + 2 * bend, z],
    [x - bend, y, z],
    [tx + (x - tx) * 0.62, y, z],
    [tx + (x - tx) * 0.3, y, z],
  ]
  return {
    points,
    edge,
    label: '沿显卡下沿向前，绕过卡端回接电源',
    evidence: [
      'https://www.eiga.works/builds/formd-t1-5090-air/assembly/',
      'https://www.eiga.works/builds/formd-t1-5090-air/',
    ],
  }
}
