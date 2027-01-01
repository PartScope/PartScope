import { map3 } from './axes.ts'
import type { CaseFit, Triple, LoopFit, Bounds } from './types.ts'
// Resolve both the nominal rail screws and a clamped (fan/rail/core)
// stack into actual insertion frames. The renderer and the routing
// planner must agree on which side contains the head and the washer.
type ScrewGroup = {
  screws: { at: Triple }[]
  fastener: NonNullable<LoopFit['fastener']>
  into: Triple
  sheet: number
  depth: number
  washer?: LoopFit['washer']
}
export function fastenerSets(fixture?: LoopFit | null): ScrewGroup[] {
  if (
    !fixture?.ok ||
    !fixture.screws?.length ||
    !fixture.fastener ||
    !fixture.into ||
    fixture.sheet == null ||
    fixture.depth == null
  )
    return []
  const { screws, into, fastener, depth } = fixture
  const base = { ...fixture, screws, into, fastener, depth, sheet: fixture.sheet }
  const seats = fixture.fanSets || []
  if (!fixture.sandwich) return [base, ...seats]
  const { sheet } = fixture.sandwich
  const groups = new Map<number, typeof screws>()
  for (const s of fixture.screws) {
    if (s.grip == null || !Number.isFinite(s.grip)) continue
    const at = map3(s.at, (x, i) => x - sheet * into[i])
    if (!groups.has(s.grip)) groups.set(s.grip, [])
    groups.get(s.grip)!.push({ ...s, at })
  }
  return [
    ...seats,
    ...Array.from(groups, ([grip, screws]) => ({
      ...base,
      screws,
      sandwich: null,
      sheet: sheet + grip,
      into: map3(into, (v) => -v),
    })),
  ]
}

export function fastenerBounds(fixture?: LoopFit | null) {
  const bounds: (Bounds & { label: string })[] = []
  for (const { screws, fastener, washer, sheet, into } of fastenerSets(fixture)) {
    if (!fastener) continue
    const append = (at: Triple, offset: number, h: number, w: number, label: string) => {
      const center = map3(at, (x, i) => x - into[i] * (offset + h * 0.5))
      const half = map3(into, (t) => (h * Math.abs(t) + w * Math.sqrt(Math.max(0, 1 - t * t))) * 0.5)
      bounds.push({
        label,
        min: map3(center, (x, i) => x - half[i]),
        max: map3(center, (x, i) => x + half[i]),
      })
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
export function rearScrewMoves(locks: CaseFit['rearLocks'], unplaced: Set<string>) {
  const moves = new Map<string, Triple>()
  for (const [key, reg] of Object.entries(locks || {})) {
    if (unplaced.has(key) || unplaced.has('gpu@' + key) || unplaced.has('aic@' + key)) continue
    for (const lock of reg.locks) {
      if (!lock.seated || !lock.move) continue
      for (const id of lock.screws) moves.set(id, lock.move)
    }
  }
  return moves
}
