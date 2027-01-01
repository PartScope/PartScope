import { map3 } from '../../../fit/src/axes.ts'
import type {
  AtlasView,
  AtlasScene,
  AtlasParts,
  ModelComponent,
  AtlasMarker,
  Pair,
} from '@partscope/fit/types'
// Extend a displaced cover's travel for the initial exploded view. Project
// socket anchors to its plane in engineering millimetres, then choose the
// closest free offset. Original order, pick points and BOM are immutable.
export function spreadCovers(view: AtlasView, def: AtlasScene, parts: AtlasParts) {
  if (!view.direction || !view.amount || !def.markers?.length) return view
  const [dx, dy, dz] = view.direction
  if (dz < 0.25) return view
  const base = parts.get('PCB')?.center
  const offset = { ...view.offset },
    move = (p: ModelComponent | undefined, i: number) =>
      (p?.explode?.[i] || 0) * view.amount! + (offset[p?.id ?? '']?.[i] || 0)
  const ports = new Set([
    ...(def.drives || []).map((q) => q.part),
    ...Object.values(def.edges || {})
      .filter((q) => /^(peg|lower|m[0-9]|pcie)/.test(q.trace))
      .map((q) => q.part),
  ])
  const anchors: AtlasMarker[] = [
    ...def.markers,
    ...Array.from(ports, (key) => parts.get(key))
      .filter((p): p is ModelComponent => !!p)
      .map((p) => ({ part: p.id, origin: p.center })),
  ]
  for (const p of parts.values()) {
    const [w, h, depth] = p.size
    if (!((p.explode?.[2] ?? 0) >= 25) || w * h < 4200 || w < 28 || h < 28) continue
    const [x, y, z] = map3(p.center, (v, j) => v + move(p, j))
    const a = w * 0.5 + Math.abs(dx / dz) * depth * 0.5 + 12,
      b = h * 0.5 + Math.abs(dy / dz) * depth * 0.5 + 12
    const obstacles: Pair[] = []
    for (const m of anchors) {
      const key = m.owner || m.part
      if (m.rear || key === p.id) continue
      const part = parts.get(key)
      const [u, v, t] = map3(m.origin, (n, i) => n + move(part, i))
      if (t >= z + depth * 0.5) continue
      const along = (z - t) / dz
      obstacles.push([u + along * dx - x, v - along * dy - y])
    }
    const free = (u: number, v: number) =>
      !obstacles.some(([s, t]: [number, number]) => Math.abs(s - u) < a - 0.01 && Math.abs(t - v) < b - 0.01)
    if (free(0, 0)) continue
    const delta = offset[p.id] || [0, 0, 0]
    const candidates = (n: 0 | 1, r: number) => [
      0,
      ...obstacles.flatMap((q) => [q[n] - r, q[n] + r]).filter((v) => Math.abs(v) < 165),
    ]
    let best = Infinity
    for (const u of candidates(0, a))
      for (const v of candidates(1, b)) {
        if (
          base &&
          (((p.center[0] - base[0]) * u < 0 && Math.abs(u) > 24) ||
            ((p.center[1] - base[1]) * v < 0 && Math.abs(v) > 24))
        )
          continue
        if (delta[0] * u < 0 || delta[1] * v < 0 || !free(u, v)) continue
        const cost = u * u + v * v * 1.18
        if (cost < best) {
          offset[p.id] = [delta[0] + u, delta[1] + v, delta[2]]
          best = cost
        }
      }
  }
  return { ...view, offset }
}
