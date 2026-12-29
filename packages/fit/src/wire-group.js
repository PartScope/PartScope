import { hasPinFrames } from './conductors.js'

// Intersection of the two legs of a fillet at the end of a straight plug
// relief. Solve for the tangent along the connector axis. An infeasible or
// collinear corner cannot supply a nonzero-radius bend.
export function plugCorner(p, axis, target, radius) {
  const d = target.clone().sub(p)
  const along = d.dot(axis)
  const across = d.addScaledVector(axis, -along).length()
  const disc = along * along + across * (across - 2 * radius)
  if (!(across > 1e-6 && disc > 0)) return
  const span = along + Math.sqrt(disc)
  if (span <= 1e-6) return
  return p.clone().addScaledVector(axis, (radius * across) / span)
}

// A retry can rearrange only the specified circuits. Match the whole group
// against the fixed neighbours, then verify individual conductor lengths
// on the final curves. Never commit half a plug or drop a previous lead.
export function fitWireGroup(selected, bank, requests, scene, tools) {
  if (!scene.separateWires || !bank.size || requests.some((s, i) => !s || (!bank.has(i) && !selected.has(i))))
    return
  const { clearanceTest, completeBundle, longestConductor, rearTravel } = tools
  const indices = [...bank.keys()]
  const fixed = [...selected].filter(([i]) => !bank.has(i)).map(([, c]) => c)
  const clear = (a, b) => clearanceTest(a.segments, b.segments)
  const groups = indices.map((i) => ({
    choices: bank.get(i).filter((c) => c.spec === requests[i] && fixed.every((q) => clear(c, q))),
  }))
  const next = completeBundle(
    groups,
    indices.map((i) => requests[i]),
    clear,
  )
  if (next?.size !== indices.length) return
  const verified = []
  for (const [j, c] of next) {
    const { h } = c.spec
    const wire = h.kind === 'wire'
    const pinned = wire && hasPinFrames(h)
    const longest = pinned ? longestConductor(c.path, h) : undefined
    if (pinned && h.budget && !Number.isFinite(longest)) return
    if (Math.max(c.path.length, longest ?? 0) > h.length + 1e-6) return
    const final = wire ? { ...c, longest, backRun: rearTravel(c.segments, scene.tray.plane) } : c
    verified.push([indices[j], final])
  }
  for (const [i, c] of verified) selected.set(i, c)
}
