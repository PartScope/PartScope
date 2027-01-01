// SPDX-License-Identifier: AGPL-3.0-only
import type { TrialReport, Orientation } from './types.ts'
import type { WireRow } from './route-summary.ts'
import type { BuildConfig } from '@partscope/fit/types'
import { sanitize } from '@partscope/fit/selection'
import { readyWiring, sameWiring, wiringFailures } from './wiring-draft.ts'

// Work in the installed frame. Only vary a liquid loop with unresolved hoses.
// The existing model, rail, offset, user-specified holes and fan map stay fixed.
interface Seat {
  id?: string
  flip?: boolean
  fixture?: { slide?: number }
}
export interface MountState {
  fit: { case?: { loop?: Seat; gpuLoop?: Seat }; coolerTurn?: number }
  counts: { bad: number }
  unplaced: { size: number }
  v: { cooler?: { mountTurns?: number[] } }
}
export function blockedLoops(result: MountState, report: TrialReport | null) {
  if (!result.fit?.case || result.counts?.bad || result.unplaced?.size || report?.routingIssues?.length)
    return
  const hoses = report?.hoses || []
  const missed = (kind: string) => hoses.some((h) => h.kind === kind && !h.ok)
  const cpu = !!result.fit.case.loop && missed('hose')
  const gpu = !!result.fit.case.gpuLoop && missed('gpu-hose')
  if (cpu || gpu) return { cpu, gpu }
}
export function sameSeat(a: Seat | undefined, b: Seat | undefined, flip: boolean) {
  if (!a || !b) return !a && !b
  return (
    a.id === b?.id && !!b.flip === flip && Math.abs((a.fixture?.slide ?? 0) - (b.fixture?.slide ?? 0)) < 0.001
  )
}
export function mountTrials(
  config: BuildConfig,
  result: MountState,
  report: TrialReport,
  fitCandidate: (value: BuildConfig) => MountState,
) {
  const target = blockedLoops(result, report)
  if (!target || !result.fit.case || !readyWiring(report, config)) return []
  const { loop, gpuLoop } = result.fit.case
  const current = result.fit.coolerTurn
  const turns = [
    current,
    ...new Set(
      (target.cpu ? result.v.cooler?.mountTurns || [] : []).filter(
        (n) => Number.isInteger(n) && n >= 0 && n < 4 && n !== current,
      ),
    ),
  ]
  const trials: Orientation[] = []
  for (const turn of turns) {
    for (const flip of target.cpu ? [!loop?.flip, !!loop?.flip] : [!!loop?.flip]) {
      if (target.cpu && flip === !!loop?.flip && turn === current) continue
      const gpuFlip = target.gpu ? !gpuLoop?.flip : !!gpuLoop?.flip
      const next = { ...config }
      if (target.gpu) next.flipGpuRail = gpuFlip
      if (target.cpu) next.flipRail = flip
      if (turn !== current) {
        next.pumpTurn = turn
        delete next.coolerTurn
      }
      const candidate = sanitize(next, config)
      if (!sameWiring(config.routing, candidate.routing)) continue
      const alt = fitCandidate(candidate),
        seat = alt.fit?.case
      if (!seat || alt.unplaced.size || alt.counts.bad) continue
      if (
        alt.fit.coolerTurn !== turn ||
        !sameSeat(loop, seat.loop, flip) ||
        !sameSeat(gpuLoop, seat.gpuLoop, gpuFlip)
      )
        continue
      trials.push({
        candidate,
        turn: turn === current ? undefined : turn,
        radiator: flip !== !!loop?.flip,
        gpu: target.gpu,
      })
    }
  }
  return trials
}
// Count duplicates as separate endpoints. A disappearing connection must
// never make the candidate look complete, even without manual constraints.
function identities(rows: readonly WireRow[] | undefined) {
  // Reversing the fan bank swaps the near and far links. The socket ID
  // survives that reversal, while its human-readable role may change.
  return (rows || [])
    .map((r) =>
      JSON.stringify([
        r.kind,
        r.family,
        r.connectionKey,
        r.slot,
        !r.connectionKey && !r.slot ? r.name : null,
      ]),
    )
    .sort()
}
export function completeTrial(before: TrialReport, after: TrialReport, candidate: BuildConfig) {
  if (!readyWiring(after, candidate) || after.screws?.checks?.some((q) => q.basis === 'contact')) return false
  if (wiringFailures(before, after, candidate.routing).length) return false
  if (!before.hoses?.length || !after.hoses?.length) return false
  return (['hoses', 'wires'] as const).every((key) => {
    const old = identities(before[key]),
      fresh = identities(after[key])
    return (
      old.length === fresh.length &&
      old.every((id, i) => id === fresh[i]) &&
      (after[key] || []).every((w) => w.ok && !w.unassessed)
    )
  })
}
