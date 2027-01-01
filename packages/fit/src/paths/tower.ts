import type { Triple, PathRequest, HintPath } from '../types.ts'
import type { RouteGuide } from '../routes.ts'
import { guidesFor } from '../route-patterns.ts'
import { gap, offset, stationFinder, vector } from './tower-windows.ts'

const V99 = 'eixa-v99'
const HAF = 'cm-haf-ii-500'
const SUMMIT = 'fractal-summit'
const EX6 = 'phanteks-ex6'

// Case references for the inspector. Each actual suggestion below carries
// its own, narrower list. No inference inherits this case-wide citation.
export const sources = {
  [V99]: [
    'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=924',
    'https://www.bilibili.com/video/BV1k9yuBVEZQ/?t=372',
    'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=432',
    'https://www.bilibili.com/video/BV1bc5kzXE1P/?t=481',
    'https://www.bilibili.com/video/BV1PzdMYyEcA/?t=869',
    'https://www.bilibili.com/video/BV1PKbMzpEh5/?t=192',
  ],
  [HAF]: [29, 30, 31, 32, 33].map((n) => 'https://coolermaster.egnyte.com/dl/rK3rRhdJBQbH#page=' + n),
  [SUMMIT]: [33, 54, 55, 57, 58, 59].map(
    (n) =>
      'https://assets.fractal-design.com/files/uxzbxy2o/production/b46bdabb1c2aec5ed5204ad71e31a67f93511697.pdf#page=' +
      n,
  ),
  [EX6]: [1, 2].map((n) => 'https://phanteks.com/manuals/EX6_Manual_v1.0.pdf#page=' + n),
}

function links(pattern: RouteGuide | null) {
  const out = new Set<string>()
  for (const s of pattern?.evidence || []) {
    if (s?.family !== pattern?.family || s.scope !== 'exact' || !s.url) continue
    const base = s.url.split('#')[0]!
    if ('kind' in s && s.kind === 'manual') out.add(base + '#page=' + s.page)
    else if ('start' in s && Number.isFinite(s.start))
      out.add(base + (base.includes('?') ? '&t=' : '?t=') + s.start)
  }
  return [...out]
}

export function suggestions(request: PathRequest) {
  const { chassis, line, world } = request
  if (
    !chassis ||
    !Object.hasOwn(sources, chassis) ||
    !world ||
    !line?.family ||
    line.unavailable ||
    !vector(line.from) ||
    !vector(line.to) ||
    !(line.radius > 0 && Number.isFinite(line.radius))
  )
    return []
  const { family, from, to } = line
  const tray = world.tray
  const compact = chassis === V99
  const haf = chassis === HAF
  const summit = chassis === SUMMIT
  const ex = chassis === EX6
  if (!compact && !tray) return []
  const { passage, clip, zone } = stationFinder(world, line)
  const a = offset(from, line.fromAxis, line.fromStraight || 0)
  const b = offset(to, line.toAxis, line.toStraight || 0)
  const patterns = Array.isArray(world.patterns)
    ? world.patterns.filter(
        (p) =>
          p &&
          p.family === family &&
          !p.inactive &&
          Array.isArray(p.via) &&
          p.via.length &&
          p.via.every(
            (q) => q && !q.hidden && q.frame?.length === 16 && q.inverse?.length === 16 && vector(q.half),
          ),
      )
    : []
  const active = guidesFor(patterns, line).filter((p) => !p.inactive)
  const out: HintPath[] = []
  const add = (
    p: RouteGuide | null,
    gates: ({ id: string } | undefined)[],
    points: (Triple | undefined)[],
    anchors: string[],
    reason?: string,
    rear = !compact,
  ) => {
    if (out.length >= 8 || gates.some((g) => !g) || points.some((q) => !q)) return
    const via = gates.map((g) => g!.id)
    const path = points.filter(vector).filter((q, i) => !i || gap(points[i - 1]!, q) > 0.01)
    if (!path.length && !via.length) return
    if (!reason && !p?.label) return
    const hint: HintPath = { label: reason || p!.label!, evidence: links(p), rear }
    if (via.length) hint.via = via
    if (anchors.length) hint.anchors = anchors
    if (path.length) hint.points = path
    out.push(hint)
  }

  // A4 and BKB use a folded spine. The service opening in the CPU area
  // isn't a cable route. In the direct profile the spacer is absent.
  if (compact) {
    for (const p of active) {
      const points = p.via.map((z, i) =>
        zone(z, family === 'pwm' ? a : i === p.via.length - 1 ? b : undefined),
      )
      add(p, [], points, [])
    }
    for (const id of ['ahead-plate', 'vertical-gap']) {
      const door = passage(id, family === 'eps' ? a : b)
      if (!door) continue
      const k = door.axis
      if (k !== 0 && k !== 1 && k !== 2) continue
      if ((from[k] - door.at[k]) * (to[k] - door.at[k]) >= 0) continue
      add(null, [door], [door.at], [], id === 'vertical-gap' ? '立式中板下沿换舱' : '从中板前沿换舱')
    }
    return out
  }

  if (line.kind === 'hose' || family === 'hose' || family === 'gpu-hose') {
    if (ex) {
      // The two top ports on this bridge are independent. Choose by the
      // fitted radiator nozzle, not the order of the pump's swivel elbows.
      const port = ['hose-port', 'hose-right']
        .map((id) => passage(id, to))
        .filter((x) => x != null)
        .sort((l, r) => gap(l.at, to) - gap(r.at, to))[0]
      if (!port || !(line.toAxis?.[2] > 0.99) || to[2] >= port.at[2]) return []
      const p = active.find((p) => p.id === (port.id === 'hose-port' ? 'regular-hose-a' : 'regular-hose-b'))
      if (!p) return []
      const glass = passage('pump', from)
      const both = glass && from[2] < glass.at[2]
      if (!glass || (both && !(line.fromAxis?.[2] > 0))) return []
      const gates = both ? [glass, port] : [port]
      add(
        p,
        gates,
        gates.map((g) => g.at),
        [],
        both ? undefined : '从玻璃外沿接侧排上方管口',
        false,
      )
    } else {
      for (const p of active)
        add(
          p,
          [],
          p.via.map((z) => zone(z)),
          [],
          undefined,
          false,
        )
    }
    return out
  }

  if (!tray) return out
  const rearPlug = to[2] < tray.plane && line.toAxis?.[2] < -0.5
  for (const p of active) {
    // Changing Summit's drives to RC does not relocate a normal board's
    // front headers. Require an actual rear-facing plug for the RC paths.
    if (summit && ['eps', 'atx', 'usb19'].includes(family ?? '') && p.id.endsWith('-rc') !== rearPlug)
      continue
    if (ex && p.id === 'regular-card-high') {
      add(p, [], [zone(p.via[0], b)], [])
      continue
    }
    const gates: ({ id: string; at: Triple; axis: number } | undefined)[] = [],
      points: (Triple | undefined)[] = [],
      anchors: string[] = []
    for (const z of p.via) {
      if (z.id && tray.windows?.some((w) => w.id === z.id)) {
        if (rearPlug) continue
        const target: Triple = [...b]
        if (p.id === 'su-gpu') target[1] = Math.min(target[1], z.frame[13]! - z.half[1] / 2)
        const w = passage(z.id, target)
        gates.push(w)
        points.push(w?.at)
      } else if (z.id && tray.anchors?.some((w) => w.id === z.id)) {
        anchors.push(z.id)
        points.push(clip(z.id))
      } else {
        const near = z.id === 'bridge' ? b : z.id === 'su-rail-side' ? a : undefined
        points.push(zone(z, near))
      }
    }
    if (p.id === 'panel-lower' && clip('tie')) {
      anchors.push('tie')
      points.splice(1, 0, clip('tie'))
    }
    add(p, gates, points, anchors, undefined, p.id !== 'gpu-hatch')
  }
  if (rearPlug) return out
  // Other openings are geometric choices only. They deliberately carry
  // no citation, even if a mixed loom is visible in the same area.
  const top = haf ? ['eps', 'eps2', 'control'] : ex ? ['eps-pass', 'cap-pass'] : ['eps']
  const right = ex ? ['atx-pass', 'lower-pass'] : ['atx']
  const low = haf ? ['audio', 'panel'] : ex ? ['audio-pass', 'fpio-pass', 'edge-pass'] : ['low', 'right']
  const nearest = (ids: string[], near: Triple) =>
    ids
      .map((id) => passage(id, near))
      .filter((x) => x != null)
      .sort((l, r) => gap(l.at, near) - gap(r.at, near))
  const fan = family === 'pwm' || family === 'argb'
  if (fan && line.owner === 'cooler' && !line.slot?.startsWith('cooler/rad-')) return out
  if (fan && line.hub && !line.control && to[2] < tray.plane) {
    if (from[2] > tray.plane) {
      for (const g of nearest([...top, ...right], a).slice(0, 2))
        add(null, [g], [g.at], [], '就近穿至背面风扇集线器')
    }
    return out
  }
  if (family === 'sata' && line.hubInput) return out
  const groups =
    family === 'eps'
      ? [...top, ...right]
      : family === 'atx'
        ? [...right, ...top]
        : ['gpu', 'pcie'].includes(family ?? '')
          ? [...(haf ? ['peg'] : []), ...right, ...low]
          : ['usb19', 'type-e', 'usb2', 'audio', 'panel', 'sata', 'sata-data'].includes(family ?? '') || fan
            ? [...low, ...right, ...top]
            : []
  const exits = nearest(groups, b).slice(0, 4)
  const entry = fan && a[2] > tray.plane ? nearest([...top, ...right, ...low], a)[0] : null
  for (const g of exits) {
    if (entry && entry.id === g.id) continue
    if (!entry && out.some((h) => h.via?.length === 1 && h.via[0] === g.id)) continue
    const gates = entry ? [entry, g] : [g]
    let anchors: string[] = []
    if (ex && (family === 'eps' || family === 'atx')) {
      anchors = (family === 'eps' ? ['clip-3', 'clip-2'] : ['clip-1', 'clip-0']).filter((id) => clip(id))
    } else if (summit && family === 'atx') anchors = ['clip1', 'clip0'].filter((id) => clip(id))
    const points = [...anchors.map(clip), ...gates.map((w) => w.at)]
    const label = tray.windows?.find((w) => w.id === g.id)?.label || '就近过线孔'
    add(null, gates, points, anchors, entry ? '经背板引至' + label : '按插座位置选择' + label, g.id !== 'peg')
  }
  return out
}
