import { map3 } from '../axes.ts'
import { isPoint } from '../axes.ts'
import type { RoutingWorld, Wire, Triple, BuildConfig, PathRequest, HintPath } from '../types.ts'
// Layout preferences only. Openings, tie points and clearances come from the fitted case.
// A manual can document one visible segment without showing the complete harness.
const HS = 'havn-hs-360-vgpu'
const SUP = 'lian-li-sup-01'
const B4 = 'lian-li-b4-matx'
const MX = 'phanteks-evolv-x2-matrix'
const hs27 = 'https://havn.global/cdn/shop/files/HAVN_HS_360_Product_Manual.pdf?v=1141798775608700658#page=27'
const sup = (page: number) =>
  'https://drive.google.com/file/d/1piJiFPyGoaqsKZ9iosAd7vpeGuR_1fFQ/view?usp=sharing#page=' + page
const b4 = (page: number) =>
  'https://drive.google.com/file/d/1PiXBC0zS7wMkAis7G1HAfuSAR8uaaXhS/view?usp=drive_link#page=' + page
const mx = (page: number) => 'https://phanteks.com/manuals/Evolv_X2_Manual_v1.2.pdf#page=' + page
const matrixKit = 'https://phanteks.com/manuals/Matrix_Upgrade-Kit_Manual_v1.0.pdf#page=1'
const supReturn = [
  sup(15),
  'https://www.bilibili.com/video/BV1CbdmY9ERd/?t=125',
  'https://www.bilibili.com/video/BV1zS411A79X/?t=312',
]

export const sources = {
  [HS]: [hs27],
  [SUP]: [sup(14), sup(16), ...supReturn],
  [B4]: [21, 25, 26, 27, 28, 30, 33, 53, 54].map(b4),
  [MX]: [mx(20), mx(21), mx(16), mx(17), matrixKit],
}

const vec = isPoint
const list = <T>(a?: T[] | null): T[] => (Array.isArray(a) ? a : [])
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi))
const distance = (a: Triple, b: Triple) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
type PathContext = ReturnType<typeof context>
type Choice = { id: string; at: Triple; score: number }
const io = new Set(['panel', 'type-e', 'usb19', 'usb2', 'argb', 'audio'])

// Check the aperture itself, not its expanded approach zone. Try the end of a
// long slot too: a folded PCIe riser can occupy its centre (SUP-01, window-8).
function context(world: RoutingWorld, line: Wire) {
  const { from, to } = line
  const { tray, bounds } = world
  const pad = (Number.isFinite(line.radius) ? Math.max(0, line.radius) : 1) + 0.35
  const blocked = list(world.obstacles).filter((o) => vec(o?.min) && vec(o?.max))
  function free(p: unknown): p is Triple {
    if (!vec(p)) return false
    if (
      bounds &&
      vec(bounds.min) &&
      vec(bounds.max) &&
      p.some((x, i) => x < bounds.min[i]! + pad || x > bounds.max[i]! - pad)
    )
      return false
    return !blocked.some((o) => p.every((x, i) => x > o.min[i]! - pad && x < o.max[i]! + pad))
  }
  function point(id: string) {
    const channel = list(tray?.channels).find((g) => g?.id === id)
    if (vec(channel?.at)) return channel.at
    for (const p of list(world.patterns)) {
      if (p?.family !== line.family || p.inactive) continue
      const zone = list(p.via).find((q) => q?.id === id && !q.hidden)
      if (Array.isArray(zone?.frame)) {
        const p = zone.frame.slice(12, 15)
        if (vec(p)) return p
      }
    }
  }
  const windows = [...list(tray?.windows), ...list(tray?.passages)]
  function hole(id: string, aim: Triple) {
    const g = windows.find((q) => q?.id === id && !q.hidden)
    if (!g?.gate || g.axis === undefined || g.tieSlot || ![0, 1, 2].includes(g.axis)) return
    const { at, size } = g.gate
    if (!vec(at) || !vec(size) || size.some((v) => v <= 0)) return
    const room = map3(size, (v, i) => (i === g.axis ? 0 : v / 2 - pad))
    if (room.some((v) => v < 0)) return
    const width = room.indexOf(Math.max(...room))
    const best = map3(at, (x, i) => clamp(aim[i], x - room[i], x + room[i]))
    const offsets = [best, at, -0.5, 0.5, -0.9, 0.9].map((n) =>
      vec(n) ? n : map3(at, (x, i) => (i === width ? x + n * room[i] : x)),
    )
    const atGate = offsets.filter(free).sort((a, b) => distance(a, aim) - distance(b, aim))[0]
    if (atGate) return { id, at: atGate, score: distance(atGate, aim) }
  }
  const ranked = (ids: string[], aim = to) =>
    ids
      .map((id) => hole(id, aim))
      .filter((x) => x != null)
      .sort((a, b) => a.score - b.score)
  const routes: HintPath[] = []
  function add(
    label: string,
    evidence: string[],
    gates: Choice[] = [],
    guides: (Triple | undefined)[] = [],
    straps: string[] = [],
    rear = true,
  ) {
    if (routes.length >= 8 || gates.some((g) => !g)) return
    const anchors = straps.filter((id) =>
      list(tray?.anchors).some((a) => a?.id === id && !a.hidden && free(a.at)),
    )
    const points = guides.filter(
      (p): p is Triple => free(p) && distance(p, from) > pad && distance(p, to) > pad,
    )
    if (!points.length && !gates.length && !anchors.length) return
    const candidate: HintPath = { label, evidence: [...evidence], rear }
    if (gates.length) candidate.via = gates.map((g) => g.id)
    if (anchors.length) candidate.anchors = anchors
    if (points.length) candidate.points = [...points, ...gates.map((g) => g.at)].map((p) => [...p])
    routes.push(candidate)
  }
  function exits(
    ids: string[],
    label: string,
    evidence: string[],
    guides: (Triple | undefined)[] = [],
    straps: string[] = [],
    aim = to,
  ) {
    const gates = ranked(ids, aim)
    // Back-connect headers already face the cable compartment. Never double
    // back through the tray to reach a header behind it.
    if (gates.length && to[2] < gates[0]!.at[2] && line.toAxis?.[2] < 0) {
      add('背插板在背仓分支', evidence, [], guides, straps)
      return
    }
    for (const g of gates) add(label, evidence, [g], guides, straps)
  }
  return { line, from, to, free, point, hole, ranked, add, exits, routes }
}

function havn({ line, from, to, point, add, exits }: PathContext) {
  const tree = point('front-tree'),
    header = point('header')
  const family = line.family
  if (family === 'atx') {
    exits(['power'], '沿前束下、中两带上行至主板胶窗', [hs27], [tree], ['strap-5', 'strap-4'])
  } else if (family === 'eps') {
    exits(
      ['eps', 'top'],
      '沿前束上行，顶槽横移至供电口',
      [hs27],
      [tree, header],
      ['strap-5', 'strap-4', 'strap-3'],
    )
  } else if (
    family === 'pwm' &&
    line.usage === 'chassis' &&
    line.hub &&
    !line.control &&
    header &&
    to[2] < header[2] + 10
  ) {
    // p.27 shows a hub. A wire to a front-facing motherboard header is different.
    if (line.slot?.startsWith('top-')) add('沿上缘接后部集线器', [hs27], [], [header], ['strap-1'])
    if (line.slot?.startsWith('rear-')) {
      const upper = line.slot === 'rear-0'
      add('经机尾理线带接集线器', [hs27], [], [], upper ? ['strap-1'] : ['strap-2', 'strap-0'])
    }
  } else if (family === 'gpu') {
    // The riser in the manual is NOT a power harness.
    exits(
      ['card', 'floor'],
      '根据竖卡电源线出口选窗（推算）',
      [],
      [],
      [],
      vec(line.deviceGuide?.exit) ? line.deviceGuide.exit : to,
    )
  } else if (io.has(family ?? '') && tree && from[2] < tree[2] + 12) {
    exits(['power', 'card', 'top', 'floor'], '按实际板边接口就近回穿（推算）', [])
  }
}

function sup01({ line, from, to, point, add, exits }: PathContext, c: BuildConfig) {
  const family = line.family
  const belt = point('sup-belt')
  if (family === 'eps') {
    exits(['window-1', 'window-3'], '沿机尾独立束线通道上行', [sup(14)], [point('sup-eps-rise')])
  } else if (family === 'atx' || family === 'gpu') {
    const card = family === 'gpu'
    exits(
      card ? ['window-11'] : ['window-10'],
      card ? '中束分支接前置竖卡' : '中束分支接主板边缘',
      [sup(14)],
      [belt],
      ['split'],
    )
  } else if (
    family === 'pwm' &&
    line.usage === 'chassis' &&
    /^side-[012]$/.test(line.slot ?? '') &&
    !list(c.removedTrays).includes('rack') &&
    c.rail !== 'rack-360' &&
    from[2] < to[2]
  ) {
    exits(['window-3'], '右前风扇架沿背面上行至顶窗', [sup(16), sup(14)])
  } else if (family === 'hose' && ['side-280', 'side-360'].includes(c.rail ?? '') && !c.flipRail) {
    const p = point('sup-hose-top')
    if (p)
      add(
        '右后冷排朝上，双管绕托盘上沿',
        supReturn,
        [],
        [[clamp(to[0], p[0] - 30, p[0] + 30), p[1], p[2]]],
        [],
        false,
      )
  } else if ((io.has(family ?? '') || family === 'pwm') && from[2] < 0 && to[2] > 0) {
    exits(
      ['window-1', 'window-3', 'window-8', 'window-9', 'window-10', 'window-11'],
      '从副仓就近接板边插座（推算）',
      [],
    )
  }
}

// B4's tower mode rotates the complete frame and the inlet. Use the fitted
// frame for the interior run. There is no modelled tray or conventional rear.
function b4Frame({ line, from, to, point, add, free }: PathContext, c: BuildConfig, world: RoutingWorld) {
  const family = line.family
  const box = world.bounds
  if (!box || !vec(box?.min) || !vec(box?.max)) return
  const mid = (from[0] + to[0]) / 2
  const guide = (label: string, pages: number[], options: (Triple | undefined)[]) => {
    for (const p of options) if (free(p)) add(label, pages.map(b4), [], [p], [], false)
  }
  if (family === 'eps') {
    const beam = point('eps') || [mid, box.max[1] - 15, to[2] - 18]
    guide(
      '拆顶架后沿主板上沿接 CPU 供电',
      [30],
      [
        [mid, beam[1], beam[2]],
        [to[0], beam[1], beam[2]],
        [mid, beam[1], to[2]],
      ],
    )
  } else if (family === 'atx' && line.toAxis?.[2] > 0.8 && from[0] > to[0]) {
    // The straight plug needs room normal to the board before turning.
    const z = to[2] + Math.max(line.toStraight || 0, 2 * (line.radius || 1))
    const turn = Math.min(mid, to[0] + Math.max(line.toStraight || 0, 2 * (line.radius || 1)))
    guide(
      '右侧主供电插头直出再折回',
      [21, 30],
      [
        [turn, to[1], z],
        [mid, to[1], z],
        [turn, (from[1] + to[1]) / 2, z],
      ],
    )
  } else if (family === 'gpu') {
    const gpu = list(world.obstacles).filter((o) => o?.host === 'gpu' && vec(o.min) && vec(o.max))
    if (!gpu.length) return
    const tail = Math.max(...gpu.map((o) => o.max[0]))
    const base = Math.min(...gpu.map((o) => o.min[0]))
    const alongCard = (to[0] - base) / (tail - base)
    if (!(alongCard > 0.2 && alongCard < 0.82) || line.deviceGuide) return
    const edge = point('card')
    if (edge)
      guide(
        '卡身中段出线，向底扇一侧收束',
        [33],
        [[clamp(mid, to[0], tail), Math.min(to[1], edge[1]), edge[2]], edge],
      )
    else guide('卡身中段出线，向底扇一侧收束', [33], [[mid, to[1], to[2] + (line.toStraight || 0)]])
  } else if (family === 'ac') {
    const inlet = c.psuMount === 'atx' ? point('front-atx-ac') : point('before')
    const pages = c.psuMount === 'atx-side' ? [25, 53, 54] : [25, 26, c.psuMount === 'atx' ? 27 : 28]
    guide('按挂架朝向预接机内交流弯头', pages, [inlet, [mid, (from[1] + to[1]) / 2, from[2]]])
  }
}

function matrixFans({ line, from, to, ranked, add }: PathContext) {
  const roof = line.slot?.startsWith('top-') || /(^|\/)rad-/.test(line.slot ?? '')
  if (!roof && !line.slot?.startsWith('bottom-')) return
  const wall = ranked(
    roof
      ? ['web-1', 'web-2', 'web-3', 'web-4']
      : ['bottom-upright-1', 'bottom-upright-2', 'bottom-upright-3', 'bottom-upright-4', 'bottom-upright-5'],
    from,
  )
  const beam = ranked(
    roof
      ? ['upper-rear-1', 'upper-rear-2', 'top-holes', 'top-front-hole']
      : ['lower-rear-1', 'lower-rear-2', 'lower-holes', 'lower-middle', 'lower-front'],
    from,
  )
  const exits = ranked(
    roof
      ? ['eps-window', 'upper-center', 'upper-right', 'main-window']
      : ['floor-a', 'floor-window', 'card-window'],
  )
  const label = roof ? '顶架竖墙回孔收线，穿上梁入背仓' : '底扇线沿底托竖墙孔就近回穿'
  const evidence = [mx(roof ? 17 : 16)]
  for (const w of wall.slice(0, 2)) {
    if (from[2] <= w.at[2]) continue // Rotating a fan may put its lead beyond the wall.
    for (const b of beam.slice(0, 2)) {
      // The lower return openings lie forward of the tray. Their far
      // side is the main chamber; the upper beam reaches the cable bay.
      if (roof && exits.length && to[2] > exits[0]!.at[2]) {
        for (const g of exits.slice(0, 2)) add(label, evidence, [w, b, g])
      } else add(label, evidence, [w, b])
    }
  }
  if (!wall.length || from[2] <= wall[0]!.at[2]) {
    for (const b of beam.slice(0, 2)) {
      if (roof && exits.length && to[2] > exits[0]!.at[2]) add('扇线从上梁入背仓', evidence, [b, exits[0]!])
      else add('扇线就近穿托架回孔', evidence, [b])
    }
  }
}

function matrix(ctx: PathContext) {
  const { line, to, from, point, exits, add, ranked } = ctx
  const family = line.family
  const bundle = point('front-bundle')
  const lower = point('lower-back')
  const ties = ['strap-1', 'strap-2']
  if (family === 'eps') {
    exits(
      ['eps-window', 'upper-center', 'upper-right'],
      '沿三联架机尾侧上行接 CPU 供电',
      [mx(21)],
      [lower, point('rear-upright')],
    )
  } else if (family === 'atx' || family === 'gpu') {
    const card = family === 'gpu'
    const branch: Triple | undefined =
      card && bundle ? [bundle[0], Math.min(bundle[1], to[1]), bundle[2]] : bundle
    exits(
      card ? ['card-window'] : ['main-window'],
      card ? '机头束线带分支至显卡下窗' : '机头束线带上行至主供电窗',
      [mx(21)],
      [branch],
      card ? ties.slice(0, 1) : ties,
    )
  } else if (family === 'panel') {
    exits(['floor-window'], '顶部开关线顺背槽下行至板底', [mx(20)], [bundle], [...ties].reverse())
  } else if (family === 'audio') {
    exits(['floor-a'], '下仓横向回机尾接音频', [mx(20)], [lower])
  } else if (family === 'type-e' || family === 'usb19') {
    exits(['main-window'], '侧置 USB 从下仓沿机头带上行', [mx(20)], [bundle], ties)
  } else if (family === 'pwm') {
    matrixFans(ctx)
  } else if (family === 'usb2' && line.owner === 'chassis') {
    // The Matrix display's connector is confirmed; the bottom opening is an estimate.
    for (const g of ranked(['lower-middle', 'lower-holes', 'lower-front'], from)) {
      add('屏幕 USB 2.0 选邻近底孔（孔位推算）', [matrixKit], [g])
    }
  } else if (family === 'sata' || family === 'sata-data') {
    if (line.owner === 'chassis' || !line.bay) return
    const triple = /^side-[123]$/.test(line.bay)
    if (!triple && !/^(lower-disk|upper-disk|center|pair-a|pair-b)$/.test(line.bay)) return
    const guide = triple ? point('panel-run') : bundle
    if (family === 'sata-data') {
      const gate = ranked(['card-window'])[0]
      if (gate) add('硬盘数据线从下竖窗接主板', [mx(21)], [gate], [guide])
    } else if (triple) add('三联架背面供电支线', [mx(21)], [], [guide])
  }
}

export function suggestions(input: PathRequest) {
  const { chassis, world, line, config } = input
  if (
    ![HS, SUP, B4, MX].includes(chassis ?? '') ||
    !world ||
    !line?.family ||
    !vec(line.from) ||
    !vec(line.to)
  )
    return []
  const ctx = context(world, line)
  if (chassis === HS) havn(ctx)
  if (chassis === SUP) sup01(ctx, config || {})
  if (chassis === B4) b4Frame(ctx, config || {}, world)
  if (chassis === MX) matrix(ctx)
  return ctx.routes
}
