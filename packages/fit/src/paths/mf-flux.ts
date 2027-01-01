import { map3 } from '../axes.ts'
import { isPoint } from '../axes.ts'
import type {
  Triple,
  WireGate,
  Bounds,
  Barrier,
  PathRequest,
  HintPath,
  Opening,
  CableTray,
  Wire,
} from '../types.ts'
// Hardware contracts supply the apertures and tie points. These are preferences,
// never clearance exemptions. Vias are ordered from the source to the socket.
type OpeningPick = { id: string; cost: number; p: Triple }
type PowerContext = {
  h: Wire
  board?: Barrier
  solids: Barrier[]
  gates: Map<string, Opening>
  tray: CableTray
  offer: (label: string, path: Partial<HintPath>) => void
  bounds: Bounds
  r: number
  rear: number
}
type Card = ReturnType<typeof graphics>
const frame = 'masterframe-400-mesh-gold'
const flux = 'antec-flux-pro-noctua-edition'
const clip = (id: string, second: number) => 'https://www.bilibili.com/video/' + id + '/?t=' + second
const manual = (page: number) =>
  'https://cdn.noctua.at/media/f370cd72/Antec%20Flux%20Pro%20Noctua%20Edititon%E8%AF%B4%E6%98%8E%E4%B9%A6.pdf?download=true#page=' +
  page
const frameRear = clip('BV1AXNx6hESW', 220)
const frameIo = [frameRear, clip('BV1AXNx6hESW', 20)]
const fluxRear = [manual(29), manual(30), clip('BV1f4wRzgEqp', 597)]
const fluxIo = [manual(12), ...fluxRear]
const evidence = {
  [frame]: {
    ac: ['https://coolermaster.egnyte.com/dd/RqQXFqKkfwCf#page=3', clip('BV1knjR6NEap', 53)],
    atx: [clip('BV1qoGk67Eex', 368), ...frameIo],
    gpu: [clip('BV1AXNx6hESW', 205), clip('BV1qoGk67Eex', 347)],
    eps: frameIo,
    io: frameIo,
    pwm: [clip('BV1iSVG6eE6T', 82), clip('BV1knjR6NEap', 112)],
    cooler: [clip('BV12gjF6WE4B', 313), clip('BV12gjF6WE4B', 344)],
  },
  [flux]: {
    ac: [25, 26, 27, 28].map(manual),
    atx: [clip('BV1f4wRzgEqp', 580), clip('BV1f4wRzgEqp', 531), ...fluxRear],
    gpu: fluxRear,
    eps: fluxRear,
    sata: [...fluxRear, manual(43)],
    io: fluxIo,
    pwm: [manual(2), manual(43), clip('BV1f4wRzgEqp', 386), clip('BV1f4wRzgEqp', 447)],
    cooler: [clip('BV1f4wRzgEqp', 299), clip('BV1f4wRzgEqp', 531)],
  },
}
export const sources = Object.fromEntries(
  Object.entries(evidence).map(([id, groups]) => [id, [...new Set(Object.values(groups).flat())]]),
)

const array = <T>(a?: T[] | null): T[] => (Array.isArray(a) ? a : [])
const vector = isPoint
const box = (b?: Bounds | null): b is Bounds => vector(b?.min) && vector(b?.max)
const clamp = (x: number, a: number, b: number) => Math.min(Math.max(a, x), b)
const advance = (p: Triple, axis: Triple, d: number) => map3(p, (v, i) => v + (axis?.[i] || 0) * d)
const mid = (a: number, b: number) => (a + b) / 2
const distance = (a: Triple, b: Triple) => Math.hypot(...a.map((n, i) => n - b[i]!))
const aperture = (q: WireGate): q is Opening =>
  !!q?.id && q.open !== false && vector(q.gate?.at) && vector(q.gate.size) && [0, 1, 2].includes(q.axis ?? -1)
const block = (b: Bounds, p: number[], r: number) =>
  b.min.every((v, i) => v - r < p[i]! && b.max[i]! + r > p[i]!)

// Clip the free area of a tray window against the INSTALLED board. A long
// vertical return may have only a sliver free, or disappear entirely on mATX.
function opening(ctx: PowerContext, id: string, toward: Triple, margin = ctx.r) {
  const q = ctx.gates.get(id)
  if (!q) return
  const { at, size } = q.gate
  const lo = map3(at, (v, i) => (i === q.axis ? v : v - size[i] / 2 + margin))
  const hi = map3(at, (v, i) => (i === q.axis ? v : v + size[i] / 2 - margin))
  if (lo.some((v, i) => v > hi[i]!)) return
  const p = map3(toward, (v, i) => clamp(v, lo[i], hi[i]!))
  const b = ctx.board
  if (
    q.axis === 2 &&
    b &&
    at[2] < b.max[2] &&
    p[0] > b.min[0] - margin &&
    p[0] < b.max[0] + margin &&
    p[1] > b.min[1] - margin &&
    p[1] < b.max[1] + margin
  ) {
    const edges = ([0, 1] as const).flatMap((i) =>
      [b.min[i] - margin, b.max[i]! + margin]
        .filter((v) => v >= lo[i] && v <= hi[i]!)
        .map((v) => map3(p, (n, j) => (i === j ? v : n))),
    )
    if (!edges.length) return
    edges.sort((a, c) => distance(a, toward) - distance(c, toward))
    return { id, p: edges[0]!, cost: distance(edges[0]!, toward) }
  }
  return { id, p, cost: distance(p, toward) }
}
function nearest(ctx: PowerContext, ids: string[], target: Triple, margin?: number) {
  return ids
    .map((id) => opening(ctx, id, target, margin))
    .filter((x) => x != null)
    .sort((a, b) => a.cost - b.cost)
}
function lane(ctx: PowerContext, name: string) {
  return array(ctx.tray.channels).find((q) => q?.id === name && vector(q.at))?.at
}

// Use the slot housing as one jamb and the installed card's bracket as
// the other. A riser, a vacant slot or a header below the card changes this.
function graphics(ctx: PowerContext) {
  const bodies = ctx.solids.filter(
    (b) => b.host === 'gpu' && b.max[2] > 0 && b.max[2] - b.min[2] > 80 && b.max[0] - b.min[0] > ctx.r * 4,
  )
  if (!bodies.length) return
  return {
    low: Math.min(...bodies.map((b) => b.min[1])),
    cap: Math.max(...bodies.map((b) => b.max[1])),
    wall: Math.min(...bodies.map((b) => b.min[0])),
    edge: Math.min(...bodies.map((b) => b.min[2])),
  }
}
function bracket(ctx: PowerContext, card: Card) {
  const { board, solids, h, r, offer, rear } = ctx
  const t = h.to,
    f = h.from
  if (!board || !card || t[1] <= card.cap || f[1] >= card.cap || !((h.toAxis?.[2] || 0) > 0.5)) return
  const slot = solids
    .filter(
      (b) =>
        /PCIe/i.test(b.label ?? '') &&
        b.max[0] - b.min[0] > 75 &&
        b.min[1] < t[1] &&
        b.min[1] < card.cap &&
        b.max[1] > card.low &&
        b.max[2] > board.max[2],
    )
    .sort((a, b) => b.max[2] - a.max[2])[0]
  if (!slot || slot.min[0] - card.wall < 2 * r || card.edge - board.max[2] < 2 * r) return
  if (t[0] > slot.min[0] + r) return
  const z = mid(card.edge, board.max[2]),
    y = card.low + Math.min(12, (card.cap - card.low) * 0.3)
  const depth = Math.min(rear, ctx.bounds.min[2] + Math.max(r * 3, 12))
  const via = ctx.gates.has('pcie-bracket-gap') ? ['pcie-bracket-gap'] : []
  for (const bend of [r * 3.9, r * 4.7]) {
    const x = t[0] - 2 * bend
    if (x < card.wall + r || x > slot.min[0] - r) continue
    const turn = bend + 2
    const crest = t[2] + (h.toStraight || 0) + bend
    const p: Triple[] = [
      [x + turn * 3 + 4, y, depth],
      [x + turn * 2 + 4, y, z],
      [x, y + turn, z],
      [x, t[1], z],
      [x, t[1], crest],
      [t[0], t[1], crest],
    ]
    const start: Triple[] = [
      [f[0] - 52, f[1] - 3, depth],
      [f[0] - 120, y, depth],
    ]
    if (start.at(-1)![0] > p[0]![0])
      offer('借显卡背部收线，从挡板与 PCIe 插槽间回插（按间隙推定）', { via, points: [...start, ...p] })
    offer('显卡与挡板之间下穿（按间隙推定）', { via, points: p.slice(1, -1) })
  }
}

function harness(ctx: PowerContext) {
  const { h, tray, r, offer, rear } = ctx
  const f = h.from,
    t = h.to
  const deck = lane(ctx, 'bottom-return')
  const lower = ctx.gates.get('lower-bypass')?.gate
  const lowSource = lower && f[1] <= lower.at[1] + lower.size[1] / 2 && f[2] > lower.at[2]
  const top = 'top-horizontal'
  const straps: [string, string, string] = ['spine-low', 'spine-mid', 'spine-high']
  const lowerDoors = ['south-window', 'vga-window']
  const sideDoors = ['upper-window', 'lower-window']
  const upperDoors = ['eps-0-window', 'eps-1-window']
  const destinations = [...lowerDoors, ...sideDoors, ...upperDoors]
  const outboard = ctx.board && t[2] < ctx.board.min[2]
  const fan = h.family === 'pwm' || h.family === 'argb'
  const flow = fan && t[2] < tray.plane && f[2] > tray.plane
  const p = flow ? f : t
  const head = advance(p, flow ? h.fromAxis : h.toAxis, flow ? h.fromStraight || 0 : h.toStraight || 0)
  if (h.family === 'sata' && outboard && lowSource) {
    offer('从下舱绕到理线侧，沿竖向绑带接集线器', { via: ['lower-bypass'], anchors: straps })
    offer('沿下舱侧缘绕往集线器', { anchors: straps })
    return
  }
  if (flow && ctx.board && f[0] > t[0] && f[0] > ctx.board?.max[0]) {
    const rail = lane(ctx, 'hub-front')
    if (rail)
      offer('沿前扇框外侧进入 Hub 理线区', {
        points: [
          [rail[0], f[1], rail[2]],
          [rail[0], t[1], rail[2]],
        ],
      })
    offer('前框翻边与背板之间进入 Hub', { via: ['front-bypass'] })
    return
  }
  if (flow && ctx.board && f[1] >= ctx.board?.max[1]) {
    const rail = lane(ctx, 'high-spine')
    if (rail)
      offer('后风扇沿顶框进入背仓，再走上方横向绑带', {
        via: ['upper-bypass'],
        points: [
          [f[0], rail[1], f[2]],
          [f[0], rail[1], rear],
          [rail[0], rail[1], rear],
        ],
        anchors: [top],
      })
    offer('后风扇沿顶框进入背仓', { via: ['upper-bypass'], anchors: [top] })
    offer('后风扇沿顶部横向理线带接 Hub', { anchors: [top] })
  }
  // For EPS the board header selects the opening, including right-side headers.
  // For USB and fan control a bottom-edge header may be closer to a side exit.
  let ids = destinations
  if (h.family === 'eps') ids = upperDoors.concat(sideDoors)
  else if (h.family === 'atx') ids = sideDoors
  else if (h.family === 'gpu') ids = ['lower-window', 'vga-window', 'upper-window']
  const getCost = (d: OpeningPick) =>
    d.cost +
    (h.family === 'panel' && d.id === 'vga-window' ? -45 : 0) +
    (h.family === 'eps' && !upperDoors.includes(d.id) ? 90 : 0) +
    (h.family === 'gpu' && d.id === 'lower-window' ? -80 : 0)
  const doors = nearest(ctx, ids, head, r + 0.4).sort((a, b) => getCost(a) - getCost(b))
  const [lo, mi, hi] = straps
  for (const d of doors.slice(0, 3)) {
    const via = lowSource ? ['lower-bypass', d.id] : [d.id]
    let anchors: string[] = []
    let reason = '从背侧向靠近插座的开口回插'
    if (h.family === 'eps')
      reason = upperDoors.includes(d.id) ? '沿背板至对应 CPU 供电插座上沿' : '从侧窗绕至 CPU 供电插座'
    else if (h.family === 'atx') {
      anchors = [lo, mi]
      reason = '主供电沿中央理线带向上，经侧窗回插'
    } else if (h.family === 'gpu') reason = '沿显卡下缘回弯，经下方窗口收至电源仓'
    else if (flow) {
      anchors = lowerDoors.includes(d.id) ? [mi, top] : [top]
      reason = '风扇从就近开口入背仓，沿绑带至 Hub'
    } else if (f[1] > d.p[1]) {
      anchors = lowerDoors.includes(d.id) ? [hi, mi, lo] : upperDoors.includes(d.id) ? [top] : [hi]
      reason = lowerDoors.includes(d.id)
        ? '顶置 I/O 随中央理线带下行，从底边回插'
        : '沿背板上缘从就近开口回插'
    }
    if (lowSource && deck) {
      const start = advance(f, h.fromAxis, (h.fromStraight || 0) + r * 2)
      const bypass = opening(ctx, 'lower-bypass', start, r)
      if (bypass) {
        const a = bypass.p,
          b = d.p
        const x = h.family === 'eps' ? b[0] : deck[0]
        const y = mid(a[1], b[1])
        offer(reason, { via, anchors, points: [a, [a[0], a[1], rear], [x, y, rear], [b[0], b[1], rear], b] })
      }
    }
    offer(reason, { via, anchors })
    if (lowSource) offer(reason, { via: [d.id], anchors })
  }
  if (h.family === 'gpu' || h.family === 'usb2')
    offer('从电源隔仓顶部短距上穿', { via: ['deck-pass'], rear: false })
}

// Fan chain records already carry the selected axial rotation. Do not rotate
// them again. Prefer the actual fin undersides and VRM shelf when clear.
function cooler(ctx: PowerContext) {
  const { h, board, solids, r, offer } = ctx
  const f = h.from,
    t = h.to
  const rad = /rad(?:-|\/|$)/i.test(h.slot || '') || array(h.fanTurns).some((q) => q?.part === 'radiator')
  const pump = h.usage === 'pump'
  const a = advance(f, h.fromAxis, (h.fromStraight || 0) + 0.5)
  const b = advance(t, h.toAxis, (h.toStraight || 0) + r * 3)
  if (board && (rad || pump) && a[1] > board.max[1] - 45 && t[1] > board.max[1] - 40) {
    const u = Math.max(t[1] + r * 5, board.max[1] + r * 4)
    const y = rad ? Math.max(a[1], u) : Math.max(a[1], u) + Math.min(Math.abs(a[0] - t[0]) / 2, 18)
    const z = Math.max(a[2], b[2] + r * 2)
    offer('沿冷排背缘与 VRM 外侧折返至主板上沿', {
      points: [
        [a[0], y, z],
        [t[0], y, z],
        [t[0], t[1], z],
      ],
      rear: false,
    })
    offer('从冷排下缘靠近主板的一侧回插', { points: [[mid(a[0], b[0]), u, z]], rear: false })
  }
  if (!board) return
  if (h.family === 'argb' && t[1] < a[1]) {
    const y = board.min[1] - r * 3
    offer('沿散热器下缘收灯线，接至主板下端', {
      points: [
        [a[0], y, b[2]],
        [b[0], y, b[2]],
      ],
      rear: false,
    })
    for (const d of nearest(ctx, ['south-window', 'vga-window', 'bottom-window'], t))
      offer('灯线贴板下沿从下窗回插', { via: [d.id] })
  }
  const inPlane = (b: Barrier) =>
    b.min[0] < Math.max(a[0], t[0]) + r &&
    b.max[0] > Math.min(a[0], t[0]) - r &&
    b.min[1] < Math.max(a[1], t[1]) + r &&
    b.max[1] > Math.min(a[1], t[1]) - r
  const shelves = solids.filter(
    (q) =>
      /供电散热|VRM|MOSFET|鳍片|塔体/i.test(q.label ?? '') &&
      q.min[2] > board.max[2] + 2 * r + 0.8 &&
      inPlane(q) &&
      (q.max[0] - q.min[0] > 14 || q.max[1] - q.min[1] > 14),
  )
  const bottom = board.max[2] + r + 0.4
  const tried = new Set<number>()
  for (const q of shelves.sort((a, b) => a.min[2] - b.min[2])) {
    const z = mid(bottom, q.min[2] - r - 0.4)
    const y = clamp(mid(a[1], t[1]), q.min[1], q.max[1])
    const x = clamp(mid(a[0], t[0]), q.min[0], q.max[0])
    if (tried.has(Math.round(z)) || tried.size >= 3) continue
    const p: Triple = [x, y, z]
    if (solids.some((s) => block(s, p, r))) continue
    tried.add(Math.round(z))
    const leg: Triple = [a[0], y, z]
    const path = solids.some((s) => block(s, leg, r)) ? [p] : [leg, p]
    offer('利用散热片下方实际净空收线，贴板回插', { points: path, rear: false })
  }
  if (rad && (t[1] < board.max[1] - 40 || a[1] < board.min[1] || a[0] > board.max[0] + 20)) {
    const exits = nearest(
      ctx,
      [
        'lower-window',
        'upper-window',
        'south-window',
        'vga-window',
        'over-tray',
        'side-window',
        'bottom-window',
        'eps-0-window',
        'eps-1-window',
      ],
      b,
    )
    const entries = nearest(
      ctx,
      ['front-bypass', 'upper-bypass', 'over-tray', 'vga-window', 'lower-window'],
      a,
    )
    for (const exit of exits.slice(0, 2)) {
      const entry = entries.find((q) => q.id !== exit.id)
      if (entry) offer('沿冷排背缘入背仓，再从主板插座近侧穿出', { via: [entry.id, exit.id] })
      offer('沿冷排背缘至主板近侧开口', { via: [exit.id] })
    }
    offer('沿冷排内框接近主板边缘', {
      points: [
        [a[0], a[1], b[2]],
        [b[0], a[1], b[2]],
      ],
      rear: false,
    })
  }
  if (a[1] < t[1] && t[1] > board.max[1] - 30) {
    const z = Math.max(b[2], a[2])
    const y = board.max[1] + r * 3
    offer('由散热器外沿转向主板上缘，避开风扇扫掠区', {
      points: [
        [a[0], y, z],
        [t[0], y, z],
      ],
      rear: false,
    })
  }
}

function framePower(ctx: PowerContext, card: Card) {
  const { h, r, rear, offer, board } = ctx
  const f = h.from,
    t = h.to
  const start = advance(f, h.fromAxis, (h.fromStraight || 0) + r * 2)
  if (h.family === 'gpu') {
    // The lead must leave the GPU on the connector's normal before curling
    // down. A recessed or angled socket moves the return away from the face.
    const arc = advance(t, h.toAxis, (h.toStraight || 0) + r * 3.2)
    const y = Math.min(start[1], card?.low ?? start[1]) - r * 5
    offer('沿显卡下缘返回，保留显卡供电直出段', {
      points: [
        [start[0] - r * 4, y, start[2]],
        [mid(start[0], arc[0]), y, mid(start[2], arc[2])],
        [arc[0], y, arc[2]],
      ],
      rear: false,
    })
    offer('从电源底部向下回弯', { points: [[mid(start[0], arc[0]), y, mid(start[2], arc[2])]], rear: false })
    return
  }
  const up = h.family === 'eps'
  const doors = nearest(
    ctx,
    up ? ['over-tray', 'tray-top-rear', 'up-window'] : ['side-window', 'tray-right-return', 'up-window'],
    t,
  )
  if (!up) doors.sort((a, b) => Number(b.id === 'side-window') - Number(a.id === 'side-window'))
  for (const d of doors) {
    const { at, size } = ctx.gates.get(d.id)!.gate
    const z = up ? rear - r : rear
    const y = card ? card.low + (card.cap - card.low) * 0.27 : (lane(ctx, 'lower-front')?.[1] ?? start[1])
    const a: Triple = [start[0] - r * 5, start[1] - r * 3, z]
    const route: Triple[] = [a, [mid(a[0], d.p[0]), y, z]]
    const exit: Triple = up
      ? [d.p[0], at[1], at[2]]
      : [d.p[0], clamp(t[1] - size[1], at[1] - size[1] / 2 + r, at[1] + size[1] / 2 - r), at[2]]
    const via = [d.id]
    if (up) {
      const shelf = advance(t, h.toAxis, (h.toStraight || 0) + r * 2)
      const reason = '沿显卡背面收线，贴托盘上沿回插 CPU 供电（分区推定）'
      const points: Triple[] = [
        ...route,
        [exit[0], mid(y, exit[1]), z],
        [exit[0], exit[1], z],
        exit,
        [exit[0], exit[1], shelf[2]],
        [t[0], mid(exit[1], t[1]), shelf[2]],
      ]
      offer(reason, { via, points })
      offer(reason, { via, anchors: ['upper-tie'] })
    } else {
      const reason = '24 针分支收在显卡背侧，侧窗回弯至内存旁'
      const points: Triple[] = [...route, [exit[0], mid(y, exit[1]), z], [exit[0], exit[1], z], exit]
      offer(reason, { via, points })
      offer(reason, { via })
    }
  }
  if (!up && board) {
    const side = board.max[0] + r * 2
    const shoulder = advance(t, h.toAxis, (h.toStraight || 0) + r * 2)
    const y = card ? Math.max(card.cap + r * 2, Math.min(start[1], t[1] - r * 4)) : start[1]
    offer('侧窗被主板遮挡时沿电源架内侧回弯', {
      points: [
        [side, start[1], start[2]],
        [side, y, shoulder[2]],
        [side, t[1], shoulder[2]],
      ],
      rear: false,
    })
  }
}

function frameSignals(ctx: PowerContext, card: Card) {
  const { h, r, rear, offer, board, bounds } = ctx
  const f = h.from,
    t = h.to
  if (h.family === 'audio') bracket(ctx, card)
  const usb = h.family === 'usb19' || h.family === 'type-e'
  const ports = usb ? ['side-window', 'tray-right-return', 'bottom-window'] : ['bottom-window', 'side-window']
  const start = advance(f, h.fromAxis, (h.fromStraight || 0) + r)
  const depth = bounds.min[2] + Math.max(r + 0.8, h.family === 'usb19' ? 7 : 14)
  const low = card ? card.low + (card.cap - card.low) * 0.34 : (lane(ctx, 'lower-front')?.[1] ?? f[1])
  const prefix: Triple[] = [
    [start[0] - 42, f[1], depth],
    [start[0] - 100, low, depth],
  ]
  const end = advance(t, h.toAxis, (h.toStraight || 0) + r * 3)
  if (
    h.family === 'panel' &&
    board &&
    t[1] > board.min[1] &&
    card &&
    t[1] > card.cap &&
    t[0] > mid(board.min[0], board.max[0])
  ) {
    const x = board.max[0] + r * 19
    const returns = ctx.solids.filter(
      (s) => s.min[0] >= t[0] && s.max[0] <= x && s.min[1] < t[1] && s.max[1] > t[1] && !s.host,
    )
    const z = Math.max(end[2], ...returns.map((s) => s.max[2] + r * 3))
    offer('沿显卡背侧回到板角，绕开前置接口上方的扩展模组（推定）', {
      points: [...prefix, [x, low, rear], [x, t[1], rear], [x, t[1], z], [t[0], t[1], z]],
    })
  }
  for (const d of nearest(ctx, ports, end).slice(0, 2)) {
    const via = [d.id]
    const { at, size } = ctx.gates.get(d.id)!.gate
    const exit: Triple = [...d.p]
    if (usb && d.id === 'side-window') {
      const direction = h.family === 'type-e' ? 1 : -1
      exit[0] = at[0] + size[0] / 2 - r - 0.7
      exit[1] = clamp(t[1] + direction * size[1] * 0.35, at[1] - size[1] / 2 + r, at[1] + size[1] / 2 - r)
    }
    const bridge: Triple[] = [
      [exit[0], low, rear],
      [exit[0], exit[1], rear],
      exit,
      [exit[0], exit[1], end[2]],
    ]
    const reason = '前置线由电源架下方转入背仓，从插座近侧回插（分区推定）'
    offer(reason, { via, points: [...prefix, ...bridge] })
    offer(reason, { via })
  }
  if (board) {
    const y = Math.min(board.min[1] - r * 3, f[1])
    const floor = ctx.solids.filter(
      (s) =>
        /底部/.test(s.label ?? '') &&
        s.max[1] + r >= y &&
        s.min[1] - r <= y &&
        s.max[2] > rear &&
        s.min[2] < end[2],
    )
    const edges = floor
      .flatMap((s) => [s.min[0] - r * 2, s.max[0] + r * 2])
      .sort((a, b) => Math.abs(a - t[0]) - Math.abs(b - t[0]))
    const gap = edges.find(
      (x) => x > board.min[0] && x < board.max[0] && floor.every((s) => x < s.min[0] - r || x > s.max[0] + r),
    )
    if (gap !== undefined && Number.isFinite(gap))
      offer('沿板底与底扇框之间的可用间隙回插（推定）', {
        points: [
          [start[0] - 45, y, rear],
          [gap, y, rear],
          [gap, y, end[2]],
          [gap, t[1], end[2]],
        ],
      })
    offer('板底插座就近绕过托盘下沿（推定）', {
      points: [
        [start[0] - 45, y, rear],
        [t[0], y, rear],
        [t[0], y, end[2]],
      ],
    })
    if (t[0] > mid(board.min[0], board.max[0])) {
      const x = Math.max(board.max[0] + r * 3, end[0])
      offer('沿电源架下缘折至主板右侧插座（推定）', {
        points: [
          [x, start[1], start[2]],
          [x, t[1], end[2]],
        ],
        rear: false,
      })
    }
  }
}
function frameFan(ctx: PowerContext, card: Card) {
  const { h, offer, board, rear, r } = ctx
  if (!board) return
  const f = h.from,
    t = h.to
  const z = board.max[2] + r * 4
  if (f[1] < board.min[1] && card) bracket(ctx, card)
  if (f[0] < board.min[0] && t[1] < board.max[1]) {
    if (card && t[1] < card.low)
      offer('后扇沿挡板内缘从显卡下侧回插', {
        points: [
          [board.min[0] - r * 4, t[1], z],
          [t[0], t[1], z],
        ],
        rear: false,
      })
    offer('沿后风扇框内侧就近接入板边插座', {
      points: [[mid(f[0], t[0]), t[1], mid(f[2], t[2])]],
      rear: false,
    })
  }
  for (const d of nearest(ctx, ['bottom-window', 'side-window', 'over-tray'], t).slice(0, 2)) {
    const x = mid(f[0], d.p[0])
    offer('风扇沿框架束线后从主板近侧穿出', {
      via: [d.id],
      points: [[x, f[1], rear], [d.p[0], d.p[1], rear], d.p],
    })
    offer('风扇沿框架束线后从主板近侧穿出', { via: [d.id] })
  }
}

export function suggestions(input: PathRequest) {
  const { chassis, line: h, world } = input
  if (chassis !== frame && chassis !== flux) return []
  const tray = world?.tray,
    bounds = world?.bounds
  if (
    h?.kind !== 'wire' ||
    h.usage === 'link' ||
    !vector(h.from) ||
    !vector(h.to) ||
    !box(bounds) ||
    !tray?.channel ||
    !vector(tray?.channel?.at)
  )
    return []
  const fan = h.family === 'pwm' || h.family === 'argb'
  const cpu = fan && (h.usage === 'cpu' || h.usage === 'pump')
  const category = cpu
    ? 'cooler'
    : fan
      ? 'pwm'
      : ['usb2', 'usb19', 'type-e', 'audio', 'panel'].includes(h.family ?? '')
        ? 'io'
        : h.family
  const links = category ? Object.entries(evidence[chassis]).find(([id]) => id === category)?.[1] : undefined
  if (!Array.isArray(links)) return []
  const solids = array(world.obstacles).filter((o) => box(o))
  const board = solids.find((b) => b.label === '主板')
  const gates = new Map(
    [...array(tray.windows), ...array(tray.passages)].filter(aperture).map((q) => [q.id, q]),
  )
  const ties = new Set(
    array(tray.anchors)
      .filter((q) => vector(q?.at))
      .map((q) => q.id),
  )
  const r = Number.isFinite(h.radius) && h.radius > 0 ? h.radius : 1.5
  const items: HintPath[] = []
  function offer(label: string, { via = [], anchors = [], points = [], rear = true }: Partial<HintPath>) {
    if (!bounds || items.length >= 8 || via.some((id) => !gates.has(id))) return
    if (points.some((p) => !vector(p) || p.some((v, i) => v < bounds.min[i]! + r || v > bounds.max[i]! - r)))
      return
    const path = points.filter(
      (p, i) =>
        distance(p, h.from) > 0.25 && distance(p, h.to) > 0.25 && (!i || distance(p, points[i - 1]!) > 0.25),
    )
    const straps = anchors.filter((id) => ties.has(id))
    if (!via.length && !path.length && !straps.length) return
    const value: HintPath = { label, evidence: links, rear }
    if (via.length) value.via = via
    if (straps.length) value.anchors = straps
    if (path.length) value.points = path
    items.push(value)
  }
  const ctx = { h, board, solids, gates, tray, offer, bounds, r, rear: tray.channel.at[2] }
  if (cpu) cooler(ctx)
  else if (h.family === 'ac') {
    if (chassis === frame)
      offer('AC 延长线沿顶梁引到前置电源', {
        points: [[mid(h.from[0], h.to[0]), mid(h.from[1], h.to[1]), Math.min(h.from[2], h.to[2])]],
        rear: false,
      })
    else
      offer('侧装电源的 AC 延长线沿电源仓后缘折返', {
        points: [[h.from[0], h.to[1], mid(h.from[2], h.to[2])]],
        rear: false,
      })
  } else if (chassis === flux) harness(ctx)
  else {
    const card = graphics(ctx)
    if (fan) frameFan(ctx, card)
    else if (category === 'io') frameSignals(ctx, card)
    else if (['eps', 'atx', 'gpu'].includes(h.family ?? '')) framePower(ctx, card)
  }
  return items
}
