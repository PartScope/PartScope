// SPDX-License-Identifier: AGPL-3.0-only
import { withFlexibleCores } from '../conductors.js'
import { rankOpenings } from './choices.js'
import { chains } from './contact.js'
import { movingScan, solveOne, settle } from './corridor.js'
import { hits } from './native.js'

const branch = (h) => h.family === 'atx' && h.commonPlug && h.bundle
const add = (p, axis, len) => p.map((v, k) => v + axis[k] * len)
const control = (h) => h.requiredWindow || h.routes?.[0]?.via?.at(-1) || ''

// A neighbouring cable need not stay in its first position. Reserve only
// its mating geometry for this trial, then refit its whole length before
// accepting either cable. The copies never become the rendered wire.
function stubs({ line: h, tracks }) {
  return tracks.flatMap((t) =>
    ['from', 'to'].map((side, end) => {
      const a = end ? t.p.at(-1) : t.p[0]
      const length = tracks.length === 1 ? (h[side + 'Straight'] || 2) + 1.8 : 3.5
      return { p: [a, add(a, h[side + 'Axis'], length)], r: t.r + 0.18 }
    }),
  )
}

function conflicts(d, i) {
  const line = d.sol[i].line
  const ctx = movingScan(d, i, true)
  const tracks = ['from', 'to'].map((side) => ({
    p: [line[side], add(line[side], line[side + 'Axis'], line[side + 'Straight'] || 3)],
    r: line.radius,
  }))
  const probes = chains([{ line, tracks }])
  for (const w of probes) {
    w.line = i
    w.id += 10000
  }
  return new Set(ctx.scan(probes, 0.02).flatMap((c) => (c.b && c.b.line !== i ? [c.b.line] : [])))
}
function shift(trial, j, old) {
  const { line: h } = old
  const tracks = old.tracks.map((t) => ({ ...t, p: t.p.map((v) => v.slice()) }))
  if (!settle({ ...movingScan(trial, j, true), i: j, h }, tracks, false, 56).good) return false
  const after = hits(tracks, trial.world.tray)
  if (h.requiredWindow && !after.some((g) => g.id === h.requiredWindow && g.kind !== 'strap')) return false
  if (hits(old.tracks, trial.world.tray).some((g) => g.kind !== 'strap' && !after.some((s) => s.id === g.id)))
    return false
  trial.sol[j] = { ...old, tracks }
  return true
}
function occupied(d, group) {
  const usage = new Map()
  for (const [j, s] of d.sol.entries()) {
    if (group.includes(j) || !s.report.ok || !s.tracks.length) continue
    const area = s.tracks.reduce((n, t) => n + Math.PI * t.r * t.r, 0)
    for (const g of s.report.through || []) usage.set(g.id, (usage.get(g.id) || 0) + area)
  }
  return usage
}
function tryGroup(d, group, blockers, validate, commit, choice) {
  const trial = { world: d.world, sol: d.sol.slice() }
  for (const j of blockers) trial.sol[j] = { ...d.sol[j], tracks: stubs(d.sol[j]) }
  // Remove the previous span of *both* branches before trying a split connector.
  for (const i of group) trial.sol[i] = { ...d.sol[i], tracks: [] }
  for (const i of group) {
    const old = d.sol[i]
    const h = withFlexibleCores(old.line)
    trial.sol[i] = { ...old, line: h, tracks: [] }
    const gate = h.requiredWindow || choice?.id || (!choice ? control(h) : '')
    const rear = h.routes?.[0]?.rear || ['atx', 'eps'].includes(h.family)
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
  for (const j of blockers) if (!shift(trial, j, d.sol[j])) return false
  const failed = validate(trial)
  if ([...group, ...blockers].some((i) => failed.has(i))) return false
  for (const j of blockers) d.sol[j].tracks = trial.sol[j].tracks
  for (const i of group) commit(i, trial.sol[i])
  return true
}
export function repack(d, validate, commit, refinable) {
  const seen = new Set()
  let budget = 6
  const pending = []
  for (const [i, s] of d.sol.entries()) {
    const h = s.line
    if (s.report.ok || seen.has(i) || h.kind !== 'wire') continue
    const shared = branch(h)
    if (
      !shared &&
      !['gpu', 'atx', 'eps', 'sata', 'usb2', 'usb19', 'type-e', 'audio', 'panel', 'pwm'].includes(h.family)
    )
      continue
    const group = shared ? d.sol.flatMap((v, k) => (v.line.bundle === h.bundle ? [k] : [])) : [i]
    if (shared && (group.length !== 2 || group.some((j) => !branch(d.sol[j].line)))) continue
    for (const j of group) seen.add(j)
    if (group.some((j) => !refinable(d.sol[j], shared) || d.sol[j].line.module)) continue
    const blockers = new Set(group.flatMap((j) => [...conflicts(d, j)]).filter((j) => !group.includes(j)))
    if (blockers.size > 2 || [...blockers].some((j) => !d.sol[j].report.ok || !refinable(d.sol[j]))) continue
    if ((blockers.size || shared || h.family === 'eps') && budget >= group.length) {
      budget -= group.length
      if (tryGroup(d, group, blockers, validate, commit)) continue
    }
    pending.push(group)
  }
  let retries = 10
  for (const group of pending) {
    if (retries < group.length) break
    const h = d.sol[group[0]].line
    const blockers = new Set(group.flatMap((j) => [...conflicts(d, j)]).filter((j) => !group.includes(j)))
    if (blockers.size > 2 || [...blockers].some((j) => !d.sol[j].report.ok || !refinable(d.sol[j]))) continue
    const ranked = rankOpenings(withFlexibleCores(h), d.world, occupied(d, group))
    const candidates = ranked.slice(0, 2)
    if (!h.requiredWindow) candidates.push({ id: '' })
    for (const candidate of candidates) {
      if (retries < group.length) break
      retries -= group.length
      // Use a different seed on a congested opening, or try entering
      // from the other chamber. Never change any manually pinned opening.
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
      if (tryGroup(d, order, blockers, validate, commit, choice)) break
    }
  }
}
