import type { RoutePlan } from './classic-types.ts'
import type { Pair } from '@partscope/fit/types'
import type { StageProject } from './studio/types.ts'

// Project from the registered PCB frame. Every vertex follows the perspective
// camera, including the first/last pads on top of the connector housings.
export function projectLanes(root: HTMLElement, plan: RoutePlan, project: StageProject) {
  const svg = root.querySelector('.laneDrawing')
  if (!svg || !plan) return
  const at: (point: Parameters<StageProject>[0]) => Pair | null = (point) => project(point)
  const a = at([110, 150, -16]),
    b = at([142.5, 150, -16])
  const px = a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) / 100 : 0.67
  const small = root.clientWidth < 650 || root.clientHeight < 490
  for (const row of svg.querySelectorAll<SVGGElement>('.laneBundle')) {
    const link = plan.links[Number(row.dataset.i)]
    if (!link) continue
    const bundle = plan.frameKeys && link.paths.length > 1
    const weight = bundle
      ? 1.16
      : link.bus
        ? 3.5
        : link.speed === 'SATA'
          ? 3.3
          : link.paths.length === 16
            ? 1.0
            : 2.1
    const line =
      link.spaced && link.paths.length > 1
        ? Math.min(2.7, Math.max(0.78, px * (link.paths.length > 7 ? 1.84 : 2.42)))
        : Math.min(
            bundle ? 2.9 : 4,
            Math.max(bundle ? 0.54 : link.paths.length === 16 ? 0.65 : 0.84, px * weight),
          )
    row.style.setProperty('--track', line + 'px')
    row.style.setProperty('--outline', line + Math.min(2.6, line * 1.15) + 'px')
    for (const item of row.children) {
      if (!(item instanceof SVGElement)) continue
      const path = link.paths[Number(item.dataset.index)]?.map((v) => at(v))
      const visible = path && path.every((p) => p !== null)
      item.style.display = visible ? '' : 'none'
      if (!visible) continue
      const d = 'M' + path.map((v) => v.join(',')).join('L')
      for (const p of item.querySelectorAll('path')) p.setAttribute('d', d)
      const r = bundle
        ? Math.max(0.59, Math.min(2.1, line * 0.78))
        : link.spaced && link.paths.length > 1
          ? Math.min(2.4, Math.max(0.62, line * 0.72))
          : Math.max(1.2, Math.min(5, line * 1.15))
      for (const pad of item.querySelectorAll('circle')) {
        const end = path.at(Number(pad.dataset.point))
        if (!end) continue
        const [x, y] = end
        pad.setAttribute('cx', String(x))
        pad.setAttribute('cy', String(y))
        pad.setAttribute('r', String(r))
      }
    }
  }
  const occupied: Pair[] = [],
    factor = small ? 0.76 : 1
  const routes = plan.tags.some((t) => t.leader)
    ? plan.links
        .filter((l) => !l.muted)
        .flatMap((l) => l.paths.map((path) => path.map(at).filter((p) => p !== null)))
    : []
  const anchors = plan.tags.map((t) => (t.leader ? at([t.x, t.y, t.z]) : null)).filter((p) => p !== null)
  const width = root.clientWidth,
    height = root.clientHeight
  const panel = anchors.length && root.querySelector<HTMLElement>('.tracePanel')
  const panelTop = panel ? panel.offsetTop : 0
  const compact = width < 865 || height < 480
  // A dense connector bank along one edge needs a stable sequence. Keep
  // labels in projected order, preserving the same order as their leaders.
  const labels = Array.from(svg.querySelectorAll<SVGGElement>('.routeTag'))
  const bank = labels
    .flatMap((el) => {
      const t = plan.tags[Number(el.dataset.index)],
        p = t?.connector && at([t.x, t.y, t.z])
      return p
        ? [{ el, p, w: (Number(el.querySelector('rect')?.getAttribute('width') ?? 0) * factor) / 2 }]
        : []
    })
    .sort((a, b) => a.p[1] - b.p[1])
  const fixed = new Map<SVGGElement, Pair>()
  if (bank.length >= 2) {
    const xs = bank.map((o) => o.p[0]),
      lo = Math.min(...xs),
      hi = Math.max(...xs)
    const start = Math.max(62, (root.querySelector<HTMLElement>('.stageTop')?.offsetHeight || 0) + 24)
    const end = (compact && panel ? panelTop : height) - 18
    const gap = 29 * factor,
      space = Math.max(...bank.map((o) => o.w))
    if (hi - lo < width * 0.25 && lo > width * 0.46 && end - start >= (bank.length - 1) * gap) {
      const x = Math.min(width - 8 - space, hi + space + 19)
      let prev = start - gap
      for (const [i, o] of bank.entries()) {
        const y = Math.min(end - (bank.length - 1 - i) * gap, Math.max(prev + gap, o.p[1]))
        fixed.set(o.el, [x, y])
        prev = y
        occupied.push([x, y])
      }
    }
  }
  for (const label of labels) {
    const tag = plan.tags[Number(label.dataset.index)]
    const pos = tag && at([tag.x, tag.y, tag.z])
    label.style.display = pos ? '' : 'none'
    if (!pos || !tag) continue
    let point = pos
    if (tag.leader) {
      const w = Number(label.querySelector('rect')?.getAttribute('width') ?? 0) * 0.5 * factor
      const sign = pos[0] > width * 0.6 ? -1 : 1
      let best = Infinity
      const pinned = fixed.get(label)
      if (pinned) point = pinned
      else
        for (const [dx, dy] of [
          [sign * (w + 17), -22],
          [-sign * (w + 17), -22],
          [0, -34],
          [0, 34],
          [sign * (w + 22), 29],
          [-sign * (w + 22), 29],
          [0, -55],
          [0, 55],
        ] as const) {
          const x = Math.max(w + 8, Math.min(width - w - 10, pos[0] + dx)),
            y = Math.max(19, Math.min(height - 22, pos[1] + dy))
          let score = Math.abs(x - pos[0] - dx) + Math.abs(y - pos[1] - dy)
          if (panel && (compact ? y > panelTop - 16 : x - w < panel.offsetLeft + panel.offsetWidth + 5))
            score += 300
          if (anchors.some((q) => Math.abs(q[0] - x) < w + 8 && Math.abs(q[1] - y) < 17)) score += 160
          if (
            routes.some((points) =>
              points.some((p, i) => {
                if (!i) return false
                const prev = points[i - 1]!,
                  vx = p[0] - prev[0],
                  vy = p[1] - prev[1]
                const t = Math.min(
                  1,
                  Math.max(0, ((x - prev[0]) * vx + (y - prev[1]) * vy) / (vx * vx + vy * vy || 1)),
                )
                return Math.abs(x - prev[0] - t * vx) < w + 5 && Math.abs(y - prev[1] - t * vy) < 17
              }),
            )
          )
            score += 60
          if (occupied.some((q) => Math.abs(q[0] - x) < w + 50 && Math.abs(q[1] - y) < 29)) score += 400
          if (y < 62 && x < 435) score += plan.frameKeys ? 340 : 40
          if (score < best) {
            best = score
            point = [x, y]
          }
          if (score === 0) break
        }
      label
        .querySelector('path')
        ?.setAttribute('d', 'M0 0 L' + (pos[0] - point[0]) / factor + ' ' + (pos[1] - point[1]) / factor)
    }
    label.setAttribute('transform', 'translate(' + point.join(' ') + ') scale(' + factor + ')')
    occupied.push(point)
  }
  for (const el of svg.querySelectorAll<SVGGElement>('.viaMux')) {
    const m = plan.gates[Number(el.dataset.gate)]
    if (!m) continue
    const points: Pair[] = []
    for (const frame of el.querySelectorAll('polygon')) {
      const slot = Number(frame.dataset.package)
      const pack = m.packages[slot]
      if (!pack) continue
      const {
        center: [x, y, z],
        size: [w, h],
      } = pack
      const rect = (
        [
          [-1, -1],
          [-1, 1],
          [1, 1],
          [1, -1],
        ] as const
      ).map(([a, b]) => at([x + w * a * 0.51, y + h * b * 0.51, z]))
      const pt = at([x, y, z]),
        ok = pt && rect.every((p) => p !== null)
      frame.style.display = ok ? '' : 'none'
      if (!ok) continue
      frame.setAttribute('points', rect.map((x) => x.join(',')).join(' '))
      if (m.slots.includes(slot)) points.push(pt)
    }
    const flag = el.querySelector<SVGGElement>('.gateFlag')
    if (!flag) continue
    const anchor = m.labelAt || m.packages[0]?.center
    const ideal = anchor && at(anchor)
    flag.style.display = points.length && ideal ? '' : 'none'
    if (!points.length || !ideal) continue
    const src = points.reduce<Pair>(
      (p, q) => [p[0] + q[0] / points.length, p[1] + q[1] / points.length],
      [0, 0],
    )
    const mul = small ? 0.83 : 1
    let xy = ideal
    for (const off of [0, 23, -23, 46, -46, 69]) {
      const candidate: Pair = [ideal[0], ideal[1] + off * mul]
      if (
        ![...occupied, ...points].some(
          (p) => Math.abs(p[0] - candidate[0]) < mul * 80 && Math.abs(p[1] - candidate[1]) < mul * 24,
        )
      ) {
        xy = candidate
        break
      }
    }
    occupied.push(xy)
    flag.querySelector('path')?.setAttribute('d', 'M' + src.join(',') + 'L' + xy.join(','))
    flag
      .querySelector('.gateLabel')
      ?.setAttribute('transform', 'translate(' + xy.join(' ') + ') scale(' + mul + ')')
  }
}
