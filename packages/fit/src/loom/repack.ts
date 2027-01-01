import { map3 } from '../axes.ts'
import type { InstalledWire } from '../routes.ts'
import type { Wire, Installation, Triple, Conductor, CommitWire, ValidateWires, CanRefine } from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import { withFlexibleCores } from '../conductors.ts'
import { rankOpenings } from './choices.ts'
import { chains } from './contact.ts'
import { movingScan, solveOne, settle } from './corridor.ts'
import { hits } from './native.ts'

const branch = (h: Wire) => h.family === 'atx' && h.commonPlug && h.bundle
const add = (p: Triple, axis: Triple, len: number) => map3(p, (v, k) => v + axis[k] * len)
const control = (h: Wire) => h.requiredWindow || h.routes?.[0]?.via?.at(-1) || ''

// A neighbouring cable need not stay in its first position. Reserve only
// its mating geometry for this trial, then refit its whole length before
// accepting either cable. The copies never become the rendered wire.
function stubs({ line: h, tracks }: InstalledWire): Conductor[] {
  return tracks.flatMap((t) =>
    (['from', 'to'] as const).map((side, end) => {
      const a = end ? t.p.at(-1)! : t.p[0]!
      const length = tracks.length === 1 ? (h[`${side}Straight`] || 2) + 1.8 : 3.5
      return { p: [a, add(a, h[`${side}Axis`], length)], r: t.r + 0.18 }
    }),
  )
}

function conflicts(d: Installation, i: number) {
  const line = d.sol[i]!.line
  const ctx = movingScan(d, i, true)
  const tracks = (['from', 'to'] as const).map((side) => ({
    p: [line[side], add(line[side], line[`${side}Axis`], line[`${side}Straight`] || 3)],
    r: line.radius,
  }))
  const probes = chains([{ line, tracks }])
  for (const w of probes) {
    w.line = i
    w.id += 10000
  }
  return new Set(ctx.scan(probes, 0.02).flatMap((c) => (c.b && c.b.line !== i ? [c.b.line] : [])))
}
export function shiftNeighbor(trial: Installation, j: number, old: InstalledWire) {
  const { line: h } = old
  const tracks = old.tracks.map((t) => ({ ...t, p: t.p.map((v): Triple => [...v]) }))
  if (!settle({ ...movingScan(trial, j, true), i: j, h }, tracks, false, 56).good) return false
  const after = hits(tracks, trial.world.tray)
  if (h.requiredWindow && !after.some((g) => g.id === h.requiredWindow && g.kind !== 'strap')) return false
  if (hits(old.tracks, trial.world.tray).some((g) => g.kind !== 'strap' && !after.some((s) => s.id === g.id)))
    return false
  trial.sol[j]! = { ...old, tracks }
  return true
}
function occupied(d: Installation, group: number[]) {
  const usage = new Map<string, number>()
  for (const [j, s] of d.sol.entries()) {
    if (group.includes(j) || !s.report.ok || !s.tracks.length) continue
    const area = s.tracks.reduce((n, t) => n + Math.PI * t.r * t.r, 0)
    for (const g of s.report.through || []) {
      if (g.id !== undefined) usage.set(g.id, (usage.get(g.id) || 0) + area)
    }
  }
  return usage
}
// If moving a neighbour in place fails, solve it again with the contested
// path occupied. Start at its own opening, then use its actual endpoints.
// The trial retains every connector and is discarded if any wire goes missing.
export function reroute(trial: Installation, j: number, old: InstalledWire) {
  const h = withFlexibleCores(old.line)
  const prior = old.report.through?.filter((g) => g.kind !== 'strap').at(-1)?.id
  const openings = h.requiredWindow
    ? [h.requiredWindow]
    : [
        ...new Set([
          prior || '',
          '',
          ...rankOpenings(h, trial.world)
            .slice(0, 2)
            .map((g) => g.id),
        ]),
      ]
  trial.sol[j]! = { ...old, line: h, tracks: [] }
  for (const [n, id] of openings.entries()) {
    const result = solveOne(trial, j, id, {
      steps: 110000,
      limit: 65,
      count: 2,
      sag: 0.3,
      turn: 1.25,
      strap: 0.1,
      fieldScale: 0.82,
      behindAccess: true,
      pitch: n === 0 ? 3.55 : 3.1,
      front: 0.8,
      bias: 1.7,
      firstSide: ['eps', 'atx'].includes(h.family ?? '') ? -1 : undefined,
    })
    if (result.success) return true
  }
  return false
}

function tryGroup(
  d: Installation,
  group: number[],
  blockers: Set<number>,
  validate: ValidateWires,
  commit: CommitWire,
  choice?: {
    id?: string
    reflow?: boolean
    firstSide?: number
    options?: import('./corridor.ts').SolveOptions
  },
) {
  const trial = { world: d.world, sol: d.sol.slice() }
  for (const j of blockers) trial.sol[j]! = { ...d.sol[j]!, tracks: stubs(d.sol[j]!) }
  // Remove the previous span of *both* branches before trying a split connector.
  for (const i of group) trial.sol[i]! = { ...d.sol[i]!, tracks: [] }
  for (const i of group) {
    const old = d.sol[i]!
    const h = withFlexibleCores(old.line)
    trial.sol[i]! = { ...old, line: h, tracks: [] }
    const gate = h.requiredWindow || choice?.id || (!choice ? control(h) : '')
    const rear = h.routes?.[0]?.rear || ['atx', 'eps'].includes(h.family ?? '')
    const result = solveOne(trial, i, gate, {
      pitch: 3.8,
      count: 3,
      steps: 105000,
      sag: 0.2,
      limit: 60,
      front: 0.53,
      turn: 1.2,
      firstSide: choice ? choice.firstSide : rear ? -1 : undefined,
      strap: 0.1,
      bias: 1.9,
      behindAccess: true,
      // This only sizes the grid used to propose a corridor. Every core,
      // with its full jacket radius, goes through settle() and validate().
      fieldScale: 0.86,
      ...choice?.options,
    })
    if (!result.success || !result.solution.tracks.length) return false
  }
  const moved = new Set<number>()
  for (const j of blockers) {
    if (shiftNeighbor(trial, j, d.sol[j]!)) continue
    if (!choice?.reflow || !reroute(trial, j, d.sol[j]!)) return false
    moved.add(j)
  }
  const failed = validate(trial)
  if ([...group, ...blockers].some((i) => failed.has(i))) return false
  for (const j of blockers) {
    if (moved.has(j)) commit(j, trial.sol[j]!)
    else d.sol[j]!.tracks = trial.sol[j]!.tracks
  }
  for (const i of group) commit(i, trial.sol[i]!)
  return true
}
const families = new Set([
  'gpu',
  'atx',
  'eps',
  'sata',
  'usb2',
  'usb19',
  'type-e',
  'audio',
  'panel',
  'pwm',
  'argb',
])
export function neighbours(d: Installation, group: number[], refinable: CanRefine) {
  const blockers = new Set(group.flatMap((j) => [...conflicts(d, j)]).filter((j) => !group.includes(j)))
  if (blockers.size > 2 || [...blockers].some((j) => !d.sol[j]!.report.ok || !refinable(d.sol[j]!))) return
  return blockers
}

// Resolve intact leads first. Only the remaining conflicts may displace a
// neighbour, and only in a transaction covering all affected connections.
export function repack(
  d: Installation,
  validate: ValidateWires,
  commit: CommitWire,
  refinable: CanRefine,
  failed: Map<number, string>,
  onLine: (i: number) => void,
) {
  const seen = new Set<number>(),
    pending: { group: number[]; extra: boolean; done?: boolean }[] = []
  let budget = 6
  for (const [i, s] of d.sol.entries()) {
    const h = s.line
    if ((s.report.ok && !failed.has(i)) || seen.has(i) || h.kind !== 'wire' || !families.has(h.family ?? ''))
      continue
    const shared = !!branch(h)
    const group = shared ? d.sol.flatMap((v, k) => (v.line.bundle === h.bundle ? [k] : [])) : [i]
    if (shared && (group.length !== 2 || group.some((j) => !branch(d.sol[j]!.line)))) continue
    for (const j of group) seen.add(j)
    if (group.some((j) => !refinable(d.sol[j]!, shared) || d.sol[j]!.line.module)) continue
    const blockers = neighbours(d, group, refinable)
    if (!blockers) continue
    // A second power lead may share a narrow window with the first.
    // Reserve space for individual strands on the search lattice. The
    // final contact pass still tests both housings and every conductor.
    if (
      h.family === 'gpu' &&
      h.cores === 16 &&
      !h.bundle &&
      !s.report.ok &&
      !blockers.size &&
      control(h) &&
      budget > 0
    ) {
      budget--
      if (
        tryGroup(d, group, blockers, validate, commit, {
          id: control(h),
          firstSide: -1,
          options: {
            pitch: 3.4,
            count: 3,
            steps: 235000,
            fieldScale: 0.45,
            seed: 2,
            sag: 0.1,
            limit: 108,
            front: 0.12,
            bias: 1.1,
            turn: 1.25,
            strap: 0.55,
          },
        })
      )
        continue
    }
    const extra = h.family === 'argb' || s.report.ok
    if (!extra && (blockers.size || shared || h.family === 'eps') && budget >= group.length) {
      budget -= group.length
      if (tryGroup(d, group, blockers, validate, commit)) continue
    }
    pending.push({ group, extra })
  }
  let retries = 10
  for (const item of pending) {
    const { group, extra } = item
    if (extra || retries < group.length) continue
    const h = d.sol[group[0]!]!.line
    onLine?.(group[0]!)
    const blockers = neighbours(d, group, refinable)
    if (!blockers) continue
    const ranked = rankOpenings(withFlexibleCores(h), d.world, occupied(d, group))
    const candidates = ranked.slice(0, 2)
    if (!h.requiredWindow) candidates.push({ id: '' })
    for (const candidate of candidates) {
      if (retries < group.length) break
      retries -= group.length
      const choice = {
        ...candidate,
        options: {
          seed: candidate.id === control(h) ? 3 : 0,
          pitch: 3.25,
          steps: 87000,
          count: 2,
          front: 1.3,
          limit: 63,
          bias: 1.35,
        },
      }
      const order = group.length > 1 && candidate.id === control(h) ? group.slice().reverse() : group
      if (tryGroup(d, order, blockers, validate, commit, choice)) {
        item.done = true
        break
      }
    }
  }
  // Keep a bounded second pass. A closed or heavily occupied aperture can
  // be bypassed by a fresh lattice search, never by dropping a pinned hole.
  let remaining = 9
  for (const item of pending) {
    const { group, done } = item
    if (done || remaining < group.length) continue
    const h = d.sol[group[0]!]!.line
    const blockers = neighbours(d, group, refinable)
    if (!blockers) continue
    const id = control(h)
    const rear = h.routes?.[0]?.rear || ['atx', 'eps'].includes(h.family ?? '')
    const trials: {
      id: string
      firstSide?: number
      reverse?: boolean
      pitch?: number
      seed?: number
      fieldScale?: number
    }[] = []
    if (blockers.size) trials.push({ id, firstSide: rear ? -1 : undefined })
    if (!h.requiredWindow) trials.push({ id: '' })
    if (group.length > 1) {
      if (!h.requiredWindow) trials.push({ id: '', reverse: true, pitch: 3 })
      trials.push({
        id,
        reverse: true,
        firstSide: rear ? -1 : undefined,
        pitch: 3,
        seed: 1,
        fieldScale: 0.55,
      })
    }
    if (h.requiredWindow && !trials.length) trials.push({ id })
    for (const { id, reverse, firstSide, pitch = 3.8, seed = 0, fieldScale = 0.82 } of trials) {
      if (remaining < group.length) break
      remaining -= group.length
      const choice = {
        id,
        reflow: true,
        firstSide,
        options: {
          pitch,
          seed,
          fieldScale,
          count: 2,
          steps: 110000,
          limit: 65,
          sag: 0.3,
          turn: 1.25,
          strap: 0.1,
          front: 0.52,
          bias: 1.65,
        },
      }
      if (tryGroup(d, reverse ? group.slice().reverse() : group, blockers, validate, commit, choice)) {
        item.done = true
        break
      }
    }
  }

  // Several adjacent cut-outs can lead into the same obstruction. Reserve
  // a fine search for the next documented crossing and a different opening
  // ranked from the actual endpoints. Explicit pins are always exclusive.
  let alternatives = 3
  for (const { group, done } of pending) {
    if (done || group.length !== 1 || !alternatives) continue
    const h = d.sol[group[0]!]!.line
    if (h.requiredWindow) continue
    const blockers = neighbours(d, group, refinable)
    if (!blockers || blockers.size) continue
    const ranked = rankOpenings(h, d.world, occupied(d, group))
      .slice(2)
      .filter((g) => g.id !== control(h))
    const guide = ranked.find((g) => h.routes?.some((t) => t.evidence?.length && t.via?.includes(g.id)))
    const other = ranked.find((g) => g !== guide)
    for (const g of [guide, other]) {
      if (!g || !alternatives) continue
      alternatives--
      const options = {
        pitch: 3,
        seed: 0,
        fieldScale: 0.82,
        count: 2,
        steps: 110000,
        limit: 65,
        sag: 0.3,
        turn: 1.25,
        strap: 0.1,
        front: 0.52,
        bias: 1.65,
      }
      if (tryGroup(d, group, blockers, validate, commit, { id: g.id, reflow: true, options })) break
    }
  }
}
