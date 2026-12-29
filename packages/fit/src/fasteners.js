// Resolve both the nominal rail screws and a clamped (fan/rail/core)
// stack into actual insertion frames. The renderer and the routing
// planner must agree on which side contains the head and the washer.
export function fastenerSets(fixture) {
  if (!fixture?.ok || !fixture.screws?.length) return []
  const seats = fixture.fanSets || []
  if (!fixture.sandwich) return [fixture, ...seats]
  const { sheet } = fixture.sandwich
  const groups = new Map()
  for (const s of fixture.screws) {
    if (!Number.isFinite(s.grip)) continue
    const at = s.at.map((x, i) => x - sheet * fixture.into[i])
    if (!groups.has(s.grip)) groups.set(s.grip, [])
    groups.get(s.grip).push({ ...s, at })
  }
  return seats.concat(
    Array.from(groups, ([grip, screws]) => ({
      ...fixture,
      screws,
      sandwich: null,
      sheet: sheet + grip,
      into: fixture.into.map((v) => -v),
    })),
  )
}

export function fastenerBounds(fixture) {
  const bounds = []
  for (const { screws, fastener, washer, sheet, into } of fastenerSets(fixture)) {
    if (!fastener) continue
    const append = (at, offset, h, w, label) => {
      const center = at.map((x, i) => x - into[i] * (offset + h * 0.5))
      const half = into.map((t) => (h * Math.abs(t) + w * Math.sqrt(Math.max(0, 1 - t * t))) * 0.5)
      bounds.push({ label, min: center.map((x, i) => x - half[i]), max: center.map((x, i) => x + half[i]) })
    }
    for (const { at } of screws) {
      if (washer) append(at, sheet, washer.height, washer.outside, '冷排安装垫片')
      append(at, sheet + (washer?.height || 0), fastener.height, fastener.head, '冷排安装钉头')
    }
  }
  return bounds
}

// PCIe receivers retain only the screws that can actually clamp a mounted
// bracket. The map uses instance keys (g1, c1); rejection uses asset keys.
export function rearScrewMoves(locks, unplaced) {
  const moves = new Map()
  for (const [key, reg] of Object.entries(locks || {})) {
    if (unplaced.has(key) || unplaced.has('gpu@' + key) || unplaced.has('aic@' + key)) continue
    for (const lock of reg.locks) {
      if (!lock.seated || !lock.move) continue
      for (const id of lock.screws) moves.set(id, lock.move)
    }
  }
  return moves
}
