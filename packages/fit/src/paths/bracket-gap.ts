import type { Barrier } from '../routes.ts'
import type { Wire, RoutingWorld, HintPath, Bounds, WireGate, Triple } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
// Installed coordinates: X from the rear bracket to the card tail,
// Y across the PCIe PCB and Z normal to the board. Never infer a tunnel
// from the nominal slot count or drill through a solid proxy.
export const gapLabel = '音频线经 PCIe 插槽与挡板间隙回接（按装配间隙推算）'
export const gapId = 'pcie-bracket-gap'
const span = (q: Bounds, k: number) => q.max[k]! - q.min[k]!
const mid = (q: Bounds, k: number) => (q.max[k]! + q.min[k]!) / 2
const active = (h: Wire) => h.family === 'audio' && h.toAxis?.[2] > 0.5 && h.to && h.from && h.radius > 0

function slotAt(boxes: Barrier[], board: Barrier, h: Wire) {
  const pcb = board.max[2]
  const slots = boxes.filter(
    (q) =>
      !q.host &&
      /PCIe/i.test(q.label ?? '') &&
      q.min[2] <= pcb + 3 &&
      q.max[2] > pcb &&
      span(q, 0) > span(q, 1) * 4 &&
      span(q, 0) > 40 &&
      q.max[1] < h.to[1],
  )
  // An occupied slot has a thin card edge seated in it and a card body
  // projecting away from the PCB. A vacant slot or a riser is insufficient.
  for (const slot of slots.sort((a, b) => b.max[1] - a.max[1])) {
    const parts = boxes.filter((q) => q.host === 'gpu' && q.max[0] > slot.min[0] && q.min[0] < slot.max[0])
    const edge = parts.find(
      (q) =>
        span(q, 0) > 40 &&
        span(q, 1) < 3 &&
        span(q, 1) > 0.5 &&
        q.min[1] >= slot.min[1] &&
        q.max[1] <= slot.max[1] &&
        q.min[2] < slot.max[2] &&
        q.max[2] > pcb,
    )
    if (!edge || !parts.some((q) => span(q, 2) > 40 && q.min[1] < edge.max[1] && q.max[1] > edge.min[1]))
      continue
    if (h.to[0] > slot.min[0] + slot.max[2] - pcb || h.to[0] < board.min[0]) continue
    return { edge, slot }
  }
}

export function bracketGap(world: RoutingWorld, input: Wire[]): WireGate | undefined {
  if (!world.tray || world.gpuOnRiser) return
  const h = input.find(active)
  if (!h) return
  const boxes = world.obstacles || [],
    board = boxes.find((q) => q.label === '主板')
  if (!board) return
  const seat = slotAt(boxes, board, h)
  if (!seat) return
  const { edge, slot } = seat
  const x0 = board.min[0],
    x1 = slot.min[0],
    z0 = board.max[2],
    D = 2 * h.radius
  // Sweep the fitted PCB thickness. The I/O bracket's foot, solder-side
  // overhangs, split slot shells and the latch can all narrow this gap.
  const solids = boxes.filter(
    (q) =>
      q.max[0] > x0 &&
      q.min[0] < x1 &&
      q.max[1] > edge.min[1] &&
      q.min[1] < edge.max[1] &&
      q.max[2] > z0 &&
      q.min[2] < slot.max[2],
  )
  const cuts = [x0, ...solids.flatMap((q) => [q.min[0], q.max[0]]).filter((x) => x > x0 && x < x1), x1].sort(
    (a, b) => a - b,
  )
  let best: { score: number; at: Triple; size: Triple } | undefined
  // Grow each free interval until the next lower lip. Never subtract
  // a component from the collision world to make the eye passable.
  const heights = cuts
    .slice(1)
    .map((x, i) =>
      solids.reduce((z, q) => (q.min[0] < x && q.max[0] > cuts[i]! ? Math.min(z, q.min[2]) : z), slot.max[2]),
    )
  for (let i = 0; i < heights.length; i++) {
    let ceiling = slot.max[2]
    for (let j = i; j < heights.length; j++) {
      ceiling = Math.min(ceiling, heights[j]!)
      if (ceiling - z0 < D) break
      const width = cuts[j + 1]! - cuts[i]!,
        height = ceiling - z0
      if (width < D) continue
      const score = (width - D) * (height - D)
      if (!best || score > best.score)
        best = {
          score,
          at: [(cuts[i]! + cuts[j + 1]!) / 2, mid(edge, 1), z0 + height / 2],
          size: [width, span(edge, 1), height],
        }
    }
  }
  if (!best) return
  const { at, size } = best
  return {
    id: gapId,
    axis: 1,
    label: 'PCIe 插槽与挡板之间',
    owner: 'gpu',
    open: true,
    at,
    size,
    gate: { at, size },
  }
}

// An upper front panel can first descend behind the tray. Keep the
// chassis' own entry point and evidence, then cross the small slot gap
// towards the header. The regular finder still tries non-gap alternatives.
export function bracketRoutes(h: Wire, world: RoutingWorld, routes: HintPath[]): HintPath[] {
  if (!active(h)) return []
  const gap = world.tray?.passages?.find((g) => g.id === gapId)
  if (!gap || routes.some((r) => r.via?.includes(gapId))) return []
  const [x, y, z] = gap.at,
    [width] = gap.size,
    t = h.to
  const r = h.radius,
    margin = width / 2 - r
  if (margin <= 0 || t[1] <= y) return []
  const lower = routes.find(
    (r) =>
      r.points?.length &&
      r.via?.length &&
      r.points.at(-1)![1]! < y &&
      r.points.at(-1)![2]! < z &&
      (!h.requiredWindow || h.requiredWindow === gapId || r.via.includes(h.requiredWindow)),
  )
  if (!lower && h.from[1] >= y) return []
  const via = [...(lower?.via || []), gapId]
  if (h.requiredWindow && !via.includes(h.requiredWindow)) return []
  const paths: HintPath[] = []
  for (const sign of [-1, 1]) {
    const R = Math.max(
      r * 4,
      h.minBendRadius || 0,
      h.maxBendDegPer10 ? 1800 / Math.PI / h.maxBendDegPer10 : 6 * r,
    )
    const flank = Math.min(x + margin, Math.max(x - margin, t[0] + sign * R))
    const peak = t[2] + (h.toStraight || 0) + R * 1.7
    const run = t[0] + sign * (2.2 * R)
    paths.push({
      label: gapLabel,
      evidence: lower?.evidence || [h.partSource].filter((x) => x !== undefined),
      rear: !!lower?.rear,
      via,
      points: [
        ...(lower?.points || []),
        [flank, y - 2 * R, z],
        [flank, y, z],
        [run, t[1] + r * 2, t[2] + R],
        [run, t[1] + r * 2, peak],
        [t[0], t[1], peak],
      ],
    })
  }
  return paths
}
