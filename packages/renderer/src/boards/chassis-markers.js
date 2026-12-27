// Warehouse component bounds use millimetres from the upper left (+Y down).
// Camera vectors and mechanical datums use the GLB basis (+Y up).
export function chassisMarkers(parts, { groups: g, mounts: m, markerOrigins }) {
  const rows = [],
    seen = new Set()
  const members = (ids) => (ids || []).map((k) => parts.get(k)).filter(Boolean)
  const firstOf = (ids, ...kinds) => members(ids).find((v) => kinds.includes(v.kind))
  function mark(part, axis, sign, modes, uv = {}) {
    const c = parts.get(part)
    if (!c || seen.has(part)) return
    const pos = { ...uv, [axis]: sign },
      hit = Object.hasOwn(markerOrigins ?? {}, part) && markerOrigins[part],
      origin =
        Array.isArray(hit) && hit.length === 3 && hit.every(Number.isFinite)
          ? [...hit]
          : c.center.map((v, i) => v + (pos['xyz'[i]] || 0) * (i === 1 ? -1 : 1) * c.size[i] * 0.5)
    seen.add(part)
    rows.push({ part, owner: part, axis, sign, modes, origin })
  }
  const outer = ['normal', 'back', 'rear', 'inside', 'frame', 'explode'],
    open = ['inside', 'frame', 'explode']
  mark(g.open[0], 'z', 1, outer)
  mark(g.top[0], 'y', 1, outer)
  mark(g.bottom[0], 'y', -1, outer)
  mark(firstOf(g.front, 'cover', 'base', 'shell')?.id, 'x', 1, outer)
  mark(m.board.owner, 'z', -1, outer)
  mark(m.gpu.owner, 'x', -1, outer)
  mark(g.rearBracket[0], 'x', -1, outer, { y: 0.35 })
  mark(
    firstOf(
      g.power.filter((k) => !g.looseCable.includes(k)),
      'socket',
      'connector',
    )?.id,
    'x',
    -1,
    outer,
  )
  mark(g.sideBracket[0], 'z', 1, open, { y: 0.96 })
  mark(m.psu.owner, 'z', 1, open)
  mark(firstOf(g.back, 'fastener')?.id, 'z', 1, ['frame', 'explode'])
  mark(firstOf(g.looseCable, 'socket', 'connector')?.id, 'z', 1, ['frame'])
  return rows
}
export function chassisMarkerVisible(mark, direction, mode, hidden) {
  return direction[mark.axis] * mark.sign > 0.25 && mark.modes.includes(mode) && !hidden?.includes(mark.owner)
}
