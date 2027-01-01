import { isPoint } from '../axes.ts'
import type { Bounds } from '../hardware.ts'
import type { Wire, RoutingWorld, Triple, PathRequest, HintPath, Opening, WireGate } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { separatedFeeds } from './define-geometry.ts'

// Define 7 XL and FLP02. Source footage identifies corridors, not the positions
// of arbitrary board headers. Project the fitted endpoints onto the actual gates.
// No cable-length budget, absolute pin map, or precomputed build key is used.
type PathContext = NonNullable<ReturnType<typeof context>>
type Choice = { p: Triple; axis: number; id: string }
const define = 'define-7-xl-black-solid'
const flp = 'silverstone-flp02'
const fractal =
  'https://assets.fractal-design.com/files/uxzbxy2o/production/7ce020c5e180e631bda32a8b0343dfb000022af6.pdf#page='
const silver = 'https://www.silverstonetek.com/downloads/Manual/case/Multi-FLP02-Manual.pdf#page='
const boris = 'https://www.bilibili.com/video/BV1Wz4y1o7ye/?t='
const uncle = 'https://www.bilibili.com/video/BV1iPQMBVEvP/?t='
const io = 'https://www.bilibili.com/video/BV1VSzDB8Ect/?t=329'
const disks = 'https://www.bilibili.com/video/BV1XtkfB4Ejg/?t=176'
export const sources = {
  [define]: [
    boris + 12,
    boris + 18,
    boris + 21,
    fractal + 19,
    fractal + 20,
    fractal + 21,
    fractal + 35,
    fractal + 53,
  ],
  [flp]: [
    uncle + 274,
    uncle + 319,
    uncle + 352,
    uncle + 373,
    uncle + 394,
    io,
    disks,
    silver + 19,
    silver + 20,
    silver + 32,
  ],
}
const xyz = isPoint
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x))
const list = <T>(a?: T[] | null): T[] => (Array.isArray(a) ? a : [])
const box = (b?: Bounds | null): b is Bounds => xyz(b?.min) && xyz(b?.max)
const near = (p: Triple, q: Triple) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
const axisDist = (p: Triple, q: Triple, axis: number) =>
  Math.hypot(...p.map((v, k) => (k === axis ? 0 : v - q[k]!)))

// Reserve a transverse track for each nearby fitted endpoint. Sorting by
// projection keeps split connectors together without co-locating their leads.
// This is a routing preference, not a capacity proof or a rigid bundle.
function spread(
  g: Opening,
  along: 0 | 1 | 2,
  target: Triple,
  line: Wire,
  lines: Wire[],
  datum: number,
  isD: boolean,
) {
  const { at, size } = g.gate
  const span = size[along] / 2
  const group: { own: boolean; aim: number; r: number; center: number }[] = []
  for (const raw of lines) {
    if (!raw) continue
    const own = raw === line || (line.id != null && line.id === raw.id)
    const h = own ? line : raw
    if (h.kind === 'hose' || h.usage === 'cpu' || h.usage === 'pump' || !xyz(h.to) || !xyz(h.from)) continue
    const hub =
      !isD &&
      g.id === 'main-window' &&
      h.from[2] > datum &&
      (h.family === 'panel' || String(h.slot || '').startsWith('hub/'))
    const p = own ? target : hub ? h.from : h.to
    if (!own) {
      if (g.axis === 1 && h.family !== line.family) continue
      if (g.axis === 2 && p[2] < datum) continue
      if (g.axis === 2 && along === 1 && h.family === 'eps') continue
      if (g.axis === 2 && along === 0 && h.family === 'gpu') continue
      if (g.axis === 2 && along === 0 && at[1] < 0 && ['atx', 'eps'].includes(h.family ?? '')) continue
      // Reserve room for neighbouring sockets, not remote headers belonging
      // to a different part of the board.
      if (Math.abs(p[along] - at[along]) > span + 100) continue
    }
    group.push({
      center: 0,
      own,
      aim: p[along] - at[along],
      r: Math.max(1, Number.isFinite(h.radius) ? h.radius : 2),
    })
  }
  const here = group.find((q) => q.own)
  const fallback = target[along] - at[along]
  if (!here || group.reduce((w, q) => w + q.r * 2 + 1.4, 0) > span * 2) return fallback
  group.sort((a, b) => a.aim - b.aim)
  let left = -span
  for (const q of group) {
    q.center = Math.max(q.aim, left + q.r + 0.7)
    left = q.center + q.r + 0.7
  }
  let right = span
  for (const q of group.reverse()) {
    q.center = Math.min(q.center, right - q.r - 0.7)
    right = q.center - q.r - 0.7
  }
  return here.center
}

function context(chassis: string, world: RoutingWorld, line: Wire, lines: Wire[]) {
  const t = world.tray
  if (!t) return null
  const isD = chassis === define
  const holes = [...list(t.windows), ...list(t.passages)].filter(
    (g): g is Opening =>
      !!g?.id && g.axis !== undefined && [1, 2].includes(g.axis) && xyz(g.gate?.at) && xyz(g.gate.size),
  )
  const datum = holes.find((g) => g.axis === 2)?.gate.at[2]
  const floor = holes.find((g) => g.axis === 1)?.gate.at[1]
  if (datum === undefined || floor === undefined || !Number.isFinite(datum) || !Number.isFinite(floor))
    return null
  const obstacles = list(world.obstacles).filter(box)
  const channels = list(t.channels).filter((c) => xyz(c?.at))
  const anchors = list(t.anchors).filter((c) => xyz(c?.at))
  const channel = (id: string) => channels.find((c) => c.id === id)?.at
  const trunk = channel(isD ? 'spine' : 'rear-trunk')
  if (!trunk) return null
  const r = Number.isFinite(line.radius) ? Math.max(1, line.radius) : 2
  const { from, to, family } = line
  const same = list(lines).filter((h) => h?.family === family && xyz(h.to) && xyz(h.from))
  const rank = same.findIndex((h) => h === line || (line.id != null && h.id === line.id))
  const lane = rank < 0 ? 0 : clamp(rank - (same.length - 1) / 2, -1.5, 1.5)
  const bounds = box(world.bounds) ? world.bounds : null
  const clear = (p: Triple, axis = -1, reach = 0) => {
    if (bounds && p.some((v, k) => v < bounds.min[k]! + r || v > bounds.max[k]! - r)) return false
    // Check the throat and both lips. This also rejects a vertical grommet
    // covered by a wide motherboard and a shroud hole resting on the PSU.
    return !obstacles.some((b) =>
      p.every(
        (v, k) =>
          v + r + (k === axis ? reach : 0) > b.min[k]! && v - r - (k === axis ? reach : 0) < b.max[k]!,
      ),
    )
  }
  const gate = (id: string, target: Triple) => {
    const g = holes.find((w) => w.id === id)
    if (!g) return null
    const { at, size } = g.gate
    const cross: [0, 1 | 2] = [0, g.axis === 2 ? 1 : 2]
    const along = size[cross[0]] >= size[cross[1]] ? cross[0] : cross[1]
    const across = along === 0 ? cross[1] : 0
    const half = (k: 0 | 1 | 2) => size[k] / 2 - r - 0.7
    if (half(across) < 0) return null
    const center = spread(g, along, target, line, list(lines), datum, isD)
    const offsets = [center, 0, -half(along) * 0.6, half(along) * 0.6, -half(along), half(along)]
    for (const side of [0, half(across) * 0.8, -half(across) * 0.8]) {
      for (const offset of offsets) {
        const p: Triple = [...at]
        p[along] += clamp(offset, -half(along), half(along))
        p[across] += side
        if (clear(p, g.axis, g.axis === 2 ? 8 : 5)) return { id, p, axis: g.axis }
      }
    }
    return null
  }
  const ranked = (ids: string[], target: Triple) =>
    ids
      .map((id) => gate(id, target))
      .filter((x) => x != null)
      .sort((a, b) => axisDist(a.p, target, a.axis) - axisDist(b.p, target, b.axis))
  const result: HintPath[] = []
  const tie = (id: string) => anchors.find((a) => a.id === id)
  const push = (
    label: string,
    evidence: string[],
    path: (Triple | Choice | null | undefined)[],
    strapIds: string[] = [],
    rear = true,
  ) => {
    if (result.length >= 8 || path.some((x) => !x)) return
    const via = path.flatMap((x) => (x && 'id' in x ? [x.id] : []))
    const points = path
      .flatMap((x): Triple[] => (x ? ['p' in x ? x.p : x] : []))
      .filter(
        (p, i, a) =>
          xyz(p) && clear(p) && near(p, from) > 1 && near(p, to) > 1 && (!i || near(p, a[i - 1]!) > 1),
      )
    const ids = strapIds.filter((id) => tie(id))
    if (!via.length && !points.length && !ids.length) return
    result.push({
      label,
      evidence,
      rear,
      ...(via.length ? { via } : {}),
      ...(points.length ? { points } : {}),
      ...(ids.length ? { anchors: ids } : {}),
    })
  }
  const z = trunk[2] - (isD ? 4 : 0)
  const back = (x: number, y: number): Triple => [x, y, z]
  const side = (p: Triple) => p[2] < datum
  // Avoid penetrating the solid foot of a strap when leaving it sideways.
  // Feed the trunk first, exit below or above the foot, then approach the
  // grommet from the rear. Anchor centres are not mandatory stops.
  const turn = (sx: number, x: number, y: number) => {
    if (!isD || Math.abs(x - sx) < 15) return y
    const foot = anchors.find(
      (a) => a.style === 'strap' && Math.abs(a.at[0] - sx) < 21 && Math.abs(y - a.at[1]) < 16 + r,
    )
    return foot ? foot.at[1] + Math.sign(y - foot.at[1] || 1) * (18 + r) : y
  }
  // Non-SHIFT builds can retain the rear shroud cover. Its lip pinches
  // the gap below the tray. There is a wider return at the rear post,
  // outside the cover and the preinstalled hub SATA connector.
  const ingress = (sx: number, tailRun = false) => {
    const y = floor - 22
    if (!isD) return [back(sx, y)]
    const edge = channel('tail-run')
    const lip = obstacles.find(
      (b) =>
        b.min[0] < sx &&
        b.max[0] > sx &&
        b.max[2] >= z - r &&
        b.min[2] <= z + r &&
        b.max[1] > y &&
        b.min[1] < floor + 2,
    )
    if (!edge || (!tailRun && !lip)) return [back(sx, y)]
    const x = edge[0] - 17
    const lead = from[0] + (line.fromAxis?.[0] || 0) * Math.max((line.fromStraight || 0) + 10, 21)
    const start = back(lead, Math.min(from[1], y))
    const edgeY = floor + 38
    return [start, back(x, Math.min(from[1], y)), back(x, edgeY), back(sx, edgeY)]
  }
  const run = (x: number, first: number, last: number, ids: string[]) => {
    const anchors = ids
      .map(tie)
      .filter(
        (a): a is WireGate & { id: string } =>
          !!a?.id && a.at[1] > Math.min(first, last) + 5 && a.at[1] < Math.max(first, last) - 5,
      )
      .sort((a, b) => (a.at[1] - b.at[1]) * Math.sign(last - first))
    return { points: anchors.map((a) => back(x, a.at[1])), ids: anchors.map((a) => a.id) }
  }
  return {
    isD,
    from,
    to,
    family,
    line,
    lane,
    trunk,
    floor,
    datum,
    z,
    back,
    channel,
    gate,
    ranked,
    side,
    run,
    push,
    result,
    turn,
    ingress,
  }
}

// Power always starts in the basement. The tray rear is open behind the
// horizontal deck; its -Y holes and the tray's -Z grommets are different cuts.
function boardPower(c: PathContext) {
  const { isD, to, from, family, lane, trunk, back, channel, ranked, run, push } = c
  const cpu = family === 'eps'
  const top = isD ? ['eps', 'top-core', 'top-high'] : ['eps-window', 'aux-window']
  const edge = isD ? ['atx', 'atx-low'] : ['main-window', 'sub-window']
  const gates = ranked(cpu ? top : [...edge, ...top], to)
  const evidence = isD
    ? [boris + 12, boris + 18]
    : cpu
      ? [uncle + 274, uncle + 352]
      : [uncle + 319, uncle + 343]
  const tail = channel('tail-run')
  const header = channel('header')
  for (const g of gates.slice(0, 3)) {
    const [x, y] = g.p
    const outer = isD && cpu && g.id === 'eps' && tail
    const sx = outer ? tail[0] : trunk[0] + lane * 12
    const hy = !isD && cpu && header ? header[1] : c.turn(sx, x, y)
    const straps = outer
      ? ['tie4', 'tie3']
      : isD
        ? ['tie2', 'tie1', 'tie0']
        : ['tie-bridge-3', 'tie-bridge-1']
    const vertical = run(sx, from[1], hy, straps)
    const path: (Triple | Choice)[] = [...c.ingress(sx, !!outer), ...vertical.points, back(sx, hy)]
    if (hy !== y) path.push(back(x, hy))
    path.push(back(x, y), g)
    push(
      outer
        ? '机尾双束带上行至后上窗'
        : cpu
          ? '沿背槽上行至供电口邻近顶窗'
          : edge.includes(g.id)
            ? '主束带并行至板侧竖窗'
            : '避开板边遮挡由上窗回接',
      evidence,
      path,
      vertical.ids,
    )
  }
}

function gpu(c: PathContext) {
  const { isD, to, ranked, push, back, trunk, lane } = c
  // The FLP02 video shows the load-end drop, not the hidden PSU port.
  const deck = ranked(isD ? ['shroud-main', 'shroud-end'] : ['psu-hole', 'deck-hole-3'], to)
  const side = ranked(isD ? ['atx-low', 'atx'] : ['sub-window', 'main-window'], to)
  const evidence = isD ? [boris + 12, boris + 21] : [uncle + 292, uncle + 394]
  const rise = () => {
    for (const h of deck) push('电源仓开口上引至显卡', evidence, [h], [], false)
  }
  const rear = () => {
    for (const h of side) {
      const sx = trunk[0] + lane * 11,
        [x, y] = h.p
      const hy = c.turn(sx, x, y)
      const v = c.run(sx, c.from[1], hy, isD ? ['tie2', 'tie1', 'tie0'] : ['tie-bridge-3'])
      push(
        '从显卡邻近竖窗回接',
        evidence,
        [...c.ingress(sx), ...v.points, back(sx, hy), back(x, hy), back(x, y), h],
        v.ids,
      )
    }
  }
  if (isD) {
    rear()
    rise()
  } else {
    rise()
    rear()
  }
}

function defineRear(c: PathContext) {
  const { from, to, family, trunk, channel, back, push } = c
  const evidence = [fractal + 21, fractal + 53]
  if (family === 'sata') {
    const y = Math.min(from[1], to[1]) - 12
    push('背舱下沿接 Nexus SATA 固定引线', evidence, [back(from[0], y), back(to[0], y)])
    return
  }
  const roof = channel('ceiling')
  if (!roof) return
  // The factory fan tails are already behind the tray. Do not send them
  // through a second window or run them through the front storage column.
  if (from[0] > trunk[0]) {
    push('前扇沿背舱上缘接 Nexus 三针排', evidence, [
      back(from[0] - 17, roof[1]),
      back(trunk[0], roof[1]),
      back(to[0], to[1] - 15),
    ])
    push(
      '前扇从背槽并线至集线器',
      evidence,
      [back(trunk[0], from[1]), back(trunk[0], to[1] - 15), back(to[0], to[1] - 15)],
      ['tie0'],
    )
  } else {
    push('后扇沿上窗背面接 Nexus', evidence, [back(from[0] - 12, from[1] + 10), back(to[0], to[1] - 15)])
  }
}

function silverFront(c: PathContext) {
  const { from, to, family, floor, trunk, gate, ranked, back, push, side } = c
  const evidence = [silver + 20, silver + 32]
  const inlet = gate('main-window', to)
  if (from[1] < floor || side(from)) {
    push(
      '由盘笼背侧绕至控制板',
      evidence,
      [
        back(Math.max(trunk[0], from[0]), floor - 21),
        back(trunk[0], floor - 19),
        back(trunk[0], to[1]),
        inlet,
      ],
      ['tie-bridge-3'],
    )
    if (from[1] < floor) push('前仓口绕开底笼接控制板', evidence, [gate('deck-hole-3', to)], [], false)
  } else if (from[0] < trunk[0]) {
    for (const g of ranked(['eps-window', 'aux-window'], from)) {
      push(
        '后扇沿顶缘回背舱至前控制板',
        evidence,
        [g, back(g.p[0], g.p[1]), back(trunk[0], g.p[1]), back(trunk[0], to[1]), inlet],
        ['tie-bridge-1'],
      )
    }
  } else if (family === 'pwm') {
    // Keep same-side intake leads at the back edge of the intake bracket.
    const z = c.datum + 9,
      y = to[1] - 23
    push(
      '前扇贴前框边缘绕开组合盘托',
      evidence,
      [
        [from[0], from[1], z],
        [from[0] - 6, y, z],
        [to[0] - 15, y, z],
        [to[0] - 15, y, to[2]],
      ],
      [],
      false,
    )
  }
}

function small(c: PathContext) {
  const { isD, from, to, family, trunk, ranked, gate, back, run, push, side } = c
  const hub = family === 'pwm'
  const evidence = isD
    ? hub
      ? [fractal + 21]
      : [fractal + 20, boris + 18]
    : hub
      ? [silver + 20]
      : [silver + 19, io]
  const ids = isD
    ? ['bottom-io', 'bottom-mid', 'bottom-end', 'atx-low', 'atx', 'top-core', 'eps']
    : ['sub-window', 'main-window', 'aux-window', 'eps-window']
  const feed = !isD && !side(from) ? gate('main-window', from) : null
  if (!isD && !side(from) && !feed) return
  const gates = ranked(ids, to).filter((g) => g.id !== feed?.id)
  const start = feed?.p || from
  const sx = trunk[0]
  const straps = isD ? ['tie0', 'tie1', 'tie2'] : ['tie-bridge-1', 'tie-bridge-3']
  const steps = feed ? [feed, back(feed.p[0], feed.p[1])] : []
  const deck = () => {
    if (!isD)
      for (const g of ranked(['deck-hole-0', 'deck-hole-1', 'deck-hole-2'], to).slice(0, 2)) {
        const v = run(sx, start[1], g.p[1], straps)
        push(
          '后束下行经电源仓底窗回板边',
          evidence,
          [...steps, ...v.points, back(sx, g.p[1] - 13), back(g.p[0], g.p[1] - 13), g],
          v.ids,
        )
      }
  }
  if (family === 'audio') deck()
  for (const g of gates.slice(0, 3)) {
    const [x, y] = g.p,
      hy = c.turn(sx, x, y)
    const v = run(sx, start[1], hy, straps)
    push(
      hub ? '集线器回线贴背槽至主板接口' : '前置线并入背束由邻近孔回接',
      evidence,
      [...steps, ...v.points, back(sx, hy), back(x, hy), back(x, y), g],
      v.ids,
    )
  }
  if (family === 'panel') deck()
}

export function suggestions(input: PathRequest) {
  const { line, world, chassis, lines } = input
  if ((chassis !== define && chassis !== flp) || !world?.tray || !xyz(line?.from) || !xyz(line.to)) return []
  if (line.kind === 'hose' || line.usage === 'cpu' || line.usage === 'pump') return []
  const c = context(chassis, world, line, lines ?? [])
  if (!c) return []
  const { family, isD, from, to, side } = c
  if (family === 'eps' || family === 'atx') boardPower(c)
  else if (family === 'gpu') gpu(c)
  else if (isD && side(to) && (family === 'pwm' || family === 'sata')) defineRear(c)
  else if (
    !isD &&
    (family === 'sata' ||
      (family === 'pwm' &&
        !String(line.slot || '').startsWith('hub/') &&
        line.usage === 'chassis' &&
        to[0] > c.trunk[0] &&
        !side(to)))
  )
    silverFront(c)
  else if (
    ['panel', 'usb19', 'type-e', 'audio', 'usb2'].includes(family ?? '') ||
    (family === 'pwm' && (side(from) || String(line.slot || '').startsWith('hub/')))
  )
    small(c)
  if (isD && family === 'eps') {
    const feeders = separatedFeeds(line, lines ?? [], world, c.result[0])
    if (feeders.length) return [...feeders, ...c.result].slice(0, 8)
  }
  return c.result
}
