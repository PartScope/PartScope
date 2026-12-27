// Centres and UI plans use top-left drawing coordinates in millimetres.
// Skill GLBs carry upward-positive displacements. Older manifests use Y down.
export const drawingMotion = (model, v) => (model?.skill?.explodeSpace === 'world' ? [v[0], -v[1], v[2]] : v)
// An optional [start, end] in the normalized assembly-to-exploded interval.
// It gates this part's own vector only. Inherited motion keeps its own timing.
export const validExplodeWindow = (w) =>
  Array.isArray(w) && w.length === 2 && w.every(Number.isFinite) && 0 <= w[0] && w[0] < w[1] && w[1] <= 1
export const stagedExplosion = (model) =>
  Array.isArray(model?.components) && model.components.some((p) => validExplodeWindow(p.explodeWindow))

export function explodeTimeline(model) {
  const byId = new Map(model.components.map((p) => [p.id, p]))
  const world = new Map(),
    tracks = new Map()
  for (const part of model.components) {
    const d = [0, 0, 0],
      visited = new Set()
    let steps
    for (let p = part; p && !visited.has(p.id); p = byId.get(p.parent)) {
      visited.add(p.id)
      const v = drawingMotion(model, p.explode || [0, 0, 0])
      if (validExplodeWindow(p.explodeWindow)) {
        steps ??= []
        steps.push({ vector: v, window: p.explodeWindow })
      } else {
        d[0] += v[0]
        d[1] -= v[1]
        d[2] += v[2]
      }
    }
    if (steps) tracks.set(part.id, steps)
    world.set(part.id, d)
  }
  function at(id, amount = 1) {
    const base = world.get(id)
    if (!base) return
    if (amount === 0) return [0, 0, 0]
    const d = base.map((v) => v * amount)
    const steps = tracks.get(id)
    if (steps)
      for (const {
        vector,
        window: [start, end],
      } of steps) {
        const t = Math.min(1, Math.max(0, (amount - start) / (end - start)))
        d[0] += vector[0] * t
        d[1] -= vector[1] * t
        d[2] += vector[2] * t
      }
    return d
  }
  return { at, staged: tracks.size > 0, breaks: (id) => tracks.get(id)?.flatMap((s) => s.window) || [] }
}

export function displacements(model, amount = 1) {
  const motion = explodeTimeline(model)
  return new Map(model.components.map(({ id }) => [id, motion.at(id, amount)]))
}
