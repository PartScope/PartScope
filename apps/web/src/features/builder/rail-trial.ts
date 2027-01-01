// SPDX-License-Identifier: AGPL-3.0-only
import type { Bounds, LoopFit, Radiator, Triple, BuildConfig } from '@partscope/fit/types'
import type { TrialReport, Orientation, RailMove } from './types.ts'
import type { MountState } from './mount-trial.ts'
import { fitToWorld } from '@partscope/fit/case-profiles'
import { radiatorChoices } from '@partscope/fit/cooling'
import { sanitize } from '@partscope/fit/selection'
import { readyWiring, sameWiring } from './wiring-draft.ts'
import { blockedLoops, sameSeat } from './mount-trial.ts'

// Probe only measured mounting slots, leaving a margin from the screw-stop
// at each end. A mid-point across two disjoint ranges is not a valid hole.
type Chassis = Parameters<typeof fitToWorld>[0]
type Slide = Pick<LoopFit, 'ok' | 'ranges' | 'slide'>
interface RailSeat {
  id: string
  label?: string
  flip?: boolean
  fixture: Slide
  box: Bounds
}
interface RailState extends MountState {
  fit: { case?: { loop?: RailSeat; gpuLoop?: RailSeat; gpu?: Bounds; cooler?: Bounds }; coolerTurn?: number }
  v: {
    chassis?: Chassis & Parameters<typeof radiatorChoices>[0]
    cooler?: { mountTurns?: number[]; radiator?: Radiator }
    gpu?: { radiator?: Radiator }
  }
}
export function slideOptions(fixture: Slide | undefined) {
  if (!fixture?.ok) return []
  const offsets: number[] = []
  const start = fixture.slide ?? 0
  for (const [lo, hi] of fixture.ranges || []) {
    if (![lo, hi].every(Number.isFinite) || lo > hi) continue
    for (const t of [0.5, 0.12, 0.88]) {
      const value = Math.round((lo + (hi - lo) * t) * 100) / 100
      if (value < lo || value > hi || Math.abs(value - start) < 0.01) continue
      if (!offsets.some((x) => Math.abs(x - value) < 0.5)) offsets.push(value)
    }
  }
  return offsets
}

// Use the installed profile, including cases standing on a different face.
// We do not know the impeller's exact height. Use the entire block (or card)
// as a conservative upper bound and skip any position we cannot establish.
// https://help.corsair.com/hc/en-us/articles/360049358271
export function aboveBlock(
  chassis: Chassis | undefined,
  radiator: Bounds | undefined,
  block: Bounds | undefined,
) {
  if (!chassis || !radiator || !block) return false
  const m = fitToWorld(chassis).elements
  const up: Triple = [m[1], m[5], m[9]]
  const top = (bounds: Bounds) =>
    ([0, 1, 2] as const).reduce<number>(
      (sum, k) => sum + up[k] * (up[k] >= 0 ? bounds.max[k] : bounds.min[k]),
      0,
    )
  return top(radiator) > top(block) + 0.01
}

function positions(result: RailState, gpu: boolean) {
  const installed = result.fit.case
  if (!installed) return []
  const current = gpu ? installed.gpuLoop : installed.loop
  if (!current) return []
  const other = gpu ? installed.loop : installed.gpuLoop
  const loop = (gpu ? result.v.gpu : result.v.cooler)?.radiator
  const rails = radiatorChoices(result.v.chassis, loop)
  const targets = rails
    .filter((r) => r.id !== current?.id && r.id !== other?.id)
    .map((r) => ({ id: r.id, offset: 0, change: true }))
  const offsets = slideOptions(current?.fixture).map((offset) => ({ id: current.id, offset, change: false }))
  return [...targets, ...offsets]
}
export function canMoveRadiator(result: RailState, target: { cpu?: boolean; gpu?: boolean } | undefined) {
  return !!(
    (target?.cpu && positions(result, false).length) ||
    (target?.gpu && positions(result, true).length)
  )
}

// Independent opt-in search. Do not disturb either the turn-only command
// or the unaffected loop. The live worker rechecks each candidate against
// every original endpoint, screw contact, occupied header and manual pin.
export function railTrials(
  config: BuildConfig,
  result: RailState,
  report: TrialReport,
  fitCandidate: (value: BuildConfig) => RailState,
) {
  const target = blockedLoops(result, report)
  if (!target || !result.fit.case || !readyWiring(report, config)) return []
  const trials: (Orientation & { kind: 'rail'; move: RailMove })[] = []
  const current = result.fit.coolerTurn
  for (const gpu of [false, true]) {
    if (!(gpu ? target.gpu : target.cpu)) continue
    const key = gpu ? 'gpuLoop' : 'loop'
    const second = gpu ? 'loop' : 'gpuLoop'
    const original = result.fit.case[key]
    if (!original) continue
    const fixed = result.fit.case[second]
    const turns = [
      current,
      ...new Set(
        (gpu ? [] : result.v.cooler?.mountTurns || []).filter(
          (n) => Number.isInteger(n) && n >= 0 && n < 4 && n !== current,
        ),
      ),
    ]
    for (const { id, offset, change } of positions(result, gpu)) {
      for (const flip of [!!original.flip, !original.flip])
        for (const turn of turns) {
          const next = { ...config }
          if (gpu) {
            next.gpuRail = id
            next.gpuRailOffset = offset || undefined
            next.flipGpuRail = flip
          } else {
            next.rail = id
            next.railOffset = offset || undefined
            next.flipRail = flip
            if (turn !== current) {
              next.pumpTurn = turn
              delete next.coolerTurn
            }
          }
          const candidate = sanitize(next, config)
          if (!sameWiring(config.routing, candidate.routing)) continue
          const alt = fitCandidate(candidate)
          const mounted = alt.fit?.case
          const seat = mounted?.[key]
          if (
            !mounted ||
            !seat?.fixture?.ok ||
            alt.unplaced.size ||
            alt.counts.bad ||
            alt.fit.coolerTurn !== turn
          )
            continue
          if (
            !sameSeat(fixed, mounted[second], !!fixed?.flip) ||
            seat.id !== id ||
            !!seat.flip !== flip ||
            Math.abs((seat.fixture.slide ?? 0) - offset) > 0.001
          )
            continue
          if (!aboveBlock(alt.v.chassis, seat.box, gpu ? mounted.gpu : mounted.cooler)) continue
          const rotated = flip !== !!original.flip
          trials.push({
            candidate,
            kind: 'rail',
            turn: turn === current ? undefined : turn,
            radiator: !gpu && rotated,
            gpu: gpu && rotated,
            move: {
              gpu,
              id,
              label: seat.label || id,
              offset,
              change,
              previous: original.fixture?.slide ?? 0,
            },
          })
        }
    }
  }
  // Cover distinct hole groups before spending more time on orientations
  // of the same one. Limit the number of full 3D rebuilds per user request.
  const visited = new Map<string, number>()
  const order = trials.map((t) => {
    const k = JSON.stringify([t.move.gpu, t.move.id, t.move.offset])
    const rank = visited.get(k) || 0
    visited.set(k, rank + 1)
    return { t, rank }
  })
  return order
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 12)
    .map((x) => x.t)
}
