import { completeWire } from '../wire-state.ts'
import { map3, axes } from '../axes.ts'
import type {
  Wire,
  RouteReport,
  Installation,
  InstalledWire,
  RoutingWorld,
  RoutedWire,
  RouteProgress,
  UpdateProgress,
  Triple,
  GateVisit,
  Conductor,
  ProposedWire,
} from '../types.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import {
  slantedAllowance,
  supplyTurns,
  cableFit,
  flatReturn,
  gpuClearances,
  exitMessage,
  pairedReturn,
} from './flat-exit.ts'
import { withFlexibleCores } from '../conductors.ts'
import { rearFeed, rearArrival } from './rear-feed.ts'
import { pairedOpenings, rearReturns, epsGuidePair, guideRims } from './choices.ts'
import { repack, shiftNeighbor, neighbours, reroute } from './repack.ts'
import { gapId, gapLabel } from '../paths/bracket-gap.ts'
import { compactSupply } from './compact-supply.ts'
import { displayFaces, dressFaces, exposure } from './frontage.ts'
import { dressCompactEps } from '../paths/compact-eps.ts'
import { repairVertical } from '../paths/vertical-eps.ts'
import { returnFold } from './return-fold.ts'
import { gpuDuctRoute, retryStraight } from './gpu-straight.ts'
import { solveFlexible, fittedLine, installedExit } from '../flex.ts'
import { hits, wires } from './native.ts'
import { chains, scan, fixedContacts, obstacles, polylen, norm } from './contact.ts'
import { bendFloor, curvature, resample, freeze, bending, push } from './relax.ts'
import { curve, solveOne, shape, movingScan, settle } from './corridor.ts'

// Upper bound of the analytic search domain in flex.ts. Never use catalogue
// lengths to reject a wire. The coolant circuit retains its measured length.
type Commit = (i: number, alt: InstalledWire) => void
function free(h: ProposedWire): ProposedWire {
  if (h.kind !== 'wire') return h
  const a = { ...h, installed: true, lengthMode: 'maximum', length: 10000 }
  for (const key of ['budget', 'overall', 'nativeLength', 'plugBudget', 'referenceEndpoints'] as const)
    delete a[key]
  if (h.joint?.optional) a.joint = undefined
  else if (h.joint) a.joint = { ...h.joint, before: h.joint.atRoot ? h.joint.before : 10000, after: 10000 }
  return a
}
export function sampledPath(points: Triple[]) {
  const path = curve(points)
  path.getPointAt = path.getPoint
  path.getLength = () => path.length
  path.getTangentAt = path.getTangent
  path.pieces = []
  return path
}
function ordered(steps: GateVisit[], route: { via?: string[] }) {
  const expected = route.via || []
  let i = 0
  for (const t of steps) if (expected[i] === t.id) i++
  return i === expected.length
}
function offer(d: Installation, i: number, required: boolean) {
  const sol = d.sol[i]!,
    h = sol.line
  if (h.terminal || h.joint || h.lightChain || h.kind !== 'wire' || !h.from || !h.to) return
  let fixed: ReturnType<typeof movingScan> | undefined
  const duct = sol.report.noVerifiedElbow && gpuDuctRoute(h, d.world)
  const routes = h.routes?.slice(0, required ? 4 : 2) || []
  if (duct) routes.unshift(duct)
  for (const route of routes) {
    if (!route.points?.length || (h.requiredWindow && !route.via?.includes(h.requiredWindow))) continue
    const p = shape(h, d.world, route.points, 0)
    if (!p) continue
    fixed ??= movingScan(d, i)
    const path = sampledPath(p),
      tracks = wires(path, h)
    if (tracks.length > 1) lay(d, { line: h, tracks, constrained: true })
    if (!ordered(hits(tracks, d.world.tray), route)) continue
    const ctx = { ...fixed, i, h }
    const result = settle(ctx, tracks, false, required ? 24 : 10)
    if (!result.good) continue
    const through = hits(tracks, d.world.tray)
    if (!hasWindow(h, through) || !ordered(through, route)) continue
    const report = {
      ...sol.report,
      ok: true,
      through,
      routeLabel: route.label,
      routeEvidence: route.evidence || [],
      reason: undefined,
      advice: undefined,
      length: path.length,
      clearance: undefined,
    }
    return { line: h, report, tracks, center: p, path, constrained: true }
  }
}
function physical(world: RoutingWorld, lines: Wire[], solved: RoutedWire[]): Installation {
  const sol = solved.map(({ path, report }, i) => {
    const line = fittedLine(lines[i]!, report)
    return { line, report, tracks: path ? wires(path, line) : [], pieces: path?.pieces }
  })
  return { world, sol }
}
// Dress the span between physical supports. The first mode is perpendicular
// to the chord and clamped at both ends so the initial tangent is preserved.
function lay(d: Installation, entry: Pick<InstalledWire, 'line' | 'tracks' | 'constrained'>) {
  const { line: h, tracks } = entry
  if (h.kind !== 'wire' || !tracks.length) return
  if (tracks.length > 1) {
    const N = Math.max(6, Math.ceil(Math.max(...tracks.map((t) => polylen(t.p))) / 1.65))
    for (const t of tracks) {
      const p = (t.p = resample(t.p, 1.65, N))
      for (const back of [false, true]) {
        const j = back ? N : 0,
          k = back ? j - 1 : 1,
          axis = back ? h.toAxis : h.fromAxis
        const len = norm(p[j]!, p[k]!)
        p[k]! = map3(p[j]!, (v, a) => v + len * axis[a])
      }
    }
  }
  if (
    entry.constrained ||
    h.factoryHarness ||
    h.joint ||
    h.terminal ||
    h.fixed?.length ||
    h.slot?.endsWith('/link')
  )
    return
  const p = tracks[0]!.p
  const N = p.length - 1
  const s = polylen(p) / N
  if (N * s < 58) return
  const support = [
    ...(d.world.tray?.anchors || []),
    ...(d.world.tray?.windows || []),
    ...(d.world.tray?.passages || []),
  ]
    .map((g) => g.gate || g)
    .filter((g) => g.at && g.size)
  const r = h.radius + 1.5
  let a = -1
  for (let i = 0; i < p.length; i++) {
    const v = p[i]!
    const free =
      i * s > (h.fromStraight || 0) + 10 &&
      (N - i) * s > (h.toStraight || 0) + 10 &&
      !support.some((g) => v.every((x, k) => Math.abs(x - g.at[k]!) < g.size[k]! / 2 + r))
    if (free) {
      if (a < 0) a = i
      continue
    }
    const b = i - 1
    if (a >= 0 && (b - a) * s > 46) {
      const start = p[a]!,
        end = p[b]!
      const span = norm(start, end)
      const depth = d.world.tray?.plane
      const back = depth != null && p[(a + b) >> 1]![2] < depth
      const dose = Math.min(back ? 3.5 : 9, Math.max(0, span - 29) * (tracks.length > 1 ? 0.035 : 0.055))
      if (dose > 0) {
        const axis = map3(end, (x, k) => (x - start[k]) / span)
        const force = map3(axis, (u, k) => axis[1] * u - Number(k === 1))
        for (let j = a + 1; j < b; j++) {
          const ds = dose * Math.sin((Math.PI * (j - a)) / (b - a)) ** 2
          for (const track of tracks) for (const k of axes) track.p[j]![k] += force[k]! * ds
        }
      }
    }
    a = -1
  }
}
function dress(d: Installation) {
  for (const entry of d.sol) lay(d, entry)
  const ws = chains(d.sol),
    boxes = obstacles(d)
  for (const w of ws) {
    freeze(w, d.sol[w.line]!.report?.joint)
    w.R = bendFloor(w) * 1.022
    w.dx = new Float64Array(w.p.length * 3)
    w.mass = new Float64Array(w.p.length)
    if (w.h.kind === 'wire') bending(w, w.bundle > 1 ? 66 : 12)
  }
  let last = Infinity
  const frame = fixedContacts(boxes, [])
  for (let k = 0; k < 49; k++) {
    const contacts = scan(ws, boxes, 0.016, frame)
    const deficit = contacts.reduce((n, e) => n + Math.max(0, -e.gap), 0)
    if (deficit < 0.00003) break
    if (k % 8 === 0) {
      if (k >= 16 && Math.abs(last - deficit) < 1e-4) break
      last = deficit
    }
    const changed = push(ws, contacts, 0.016, k < 28 ? 1 : 0.76, k < 28 ? 1.12 : 1.3)
    if (!changed.size) break
    for (const w of changed) {
      for (let j = 1; j < w.p.length; j++) w.arc[j]! = w.arc[j - 1]! + norm(w.p[j]!, w.p[j - 1]!)
      w.L = w.arc.at(-1)!
      bending(w, k < 19 ? 8 : 14)
    }
  }
}
function validate(d: Installation, target?: number, neighbors?: Set<number>) {
  const ws = chains(d.sol),
    failed = new Map<number, string>()
  const fail = (i: number, issue: string) => {
    if (!failed.has(i)) failed.set(i, issue)
  }
  for (const [i, e] of d.sol.entries()) {
    if (e.report.ok && !rearArrival(rearFeed(e.line, d.world.tray), e.tracks))
      fail(i, 'CPU 供电未从电源仓沿背面到达主板穿线孔')
  }
  for (const w of ws) {
    const r = curvature(w).r,
      minimum = bendFloor(w)
    if (r < minimum * 0.997) fail(w.line, '弯曲半径不足')
  }
  for (const c of scan(ws, obstacles(d)))
    if (c.gap < -0.0001) {
      if (c.box) fail(c.a.line, '干涉 · ' + c.box.label)
      else if (c.a.line === c.b.line) fail(c.a.line, '同束导线相交')
      else {
        if (neighbors && c.a.line === target) neighbors.add(c.b.line)
        if (neighbors && c.b.line === target) neighbors.add(c.a.line)
        fail(c.a.line, '干涉 · ' + c.b.h.id)
        fail(c.b.line, '干涉 · ' + c.a.h.id)
      }
    }
  return failed
}
function polish(d: Installation, failed: Map<number, string>) {
  for (const [i] of failed) {
    const before = d.sol[i]!
    const { line: h, tracks, report } = before
    if (
      h.kind !== 'wire' ||
      !report.ok ||
      !tracks?.length ||
      h.joint ||
      report.joint ||
      h.terminal ||
      h.lightChain
    )
      continue
    const copy = tracks.map((t) => ({ ...t, p: t.p.map((p): Triple => [...p]) }))
    const ctx = { ...movingScan(d, i), i, h }
    const result = settle(ctx, copy, false, 39)
    if (!result.good) continue
    const t = hits(copy, d.world.tray)
    if (!hasWindow(h, t)) continue
    if (report.through?.some((g) => g.kind !== 'strap' && !t.some((r) => r.id === g.id))) continue
    before.tracks = copy
  }
}
// The ATX harness can move away during adjustment, making room for
// the middle of a retained IEC extension. Keep its exact plugs, terminal
// tangents and already used openings. Recheck contacts on the whole build.
function settleExtension(d: Installation, failed: Map<number, string>) {
  for (const [i] of failed) {
    const entry = d.sol[i]!,
      { line: h, tracks, report } = entry
    if (
      h.kind !== 'wire' ||
      h.family !== 'ac' ||
      !report.ok ||
      !h.fromAxis ||
      !h.toAxis ||
      h.terminal?.matrix?.length !== 16 ||
      tracks.length !== 1 ||
      tracks[0]!.p.length < 5 ||
      h.fixed?.length ||
      h.factoryHarness ||
      h.joint ||
      report.joint
    )
      continue
    const trial = { ...tracks[0]!, p: tracks[0]!.p.map((p): Triple => [...p]) }
    const result = settle({ ...movingScan(d, i), i, h }, [trial], false, 39)
    if (!result.good || [0, 1, -2, -1].some((k) => norm(trial.p.at(k)!, tracks[0]!.p.at(k)!) > 0.001))
      continue
    const steps = hits([trial], d.world.tray)
    if (
      !hasWindow(h, steps) ||
      report.through?.some((g) => g.kind !== 'strap' && !steps.some((r) => r.id === g.id))
    )
      continue
    const copy = { ...d, sol: d.sol.slice() }
    copy.sol[i] = { ...entry, tracks: [trial] }
    const check = validate(copy)
    if (check.has(i) || [...check.keys()].some((k) => !failed.has(k))) continue
    entry.tracks = [trial]
    failed = check
  }
  return failed
}
function through(sol: InstalledWire, world: RoutingWorld) {
  return sol.tracks.length ? hits(sol.tracks, world.tray) : []
}
// For a two-stage return search the real tray window first. The small
// slot gap is on the component side and does not cross the tray itself.
function preferredGate(h: Wire) {
  const via = h.routes?.[0]?.via
  return via?.at(-1) === gapId && via.length > 1 ? via.at(-2) : via?.at(-1)
}
function hasWindow(h: Wire, steps: GateVisit[]) {
  return !h.requiredWindow || steps.some((t) => t.id === h.requiredWindow && t.kind !== 'strap')
}
function associate(report: RouteReport, h: Wire) {
  const seq = (report.through || []).map((g) => g.id)
  const best = h.routes?.find((route) => {
    if (!route.via?.length) return false
    let n = 0
    for (const id of seq) if (route.via[n] === id) n++
    return n === route.via.length
  })
  if (best && !report.routeLabel) {
    report.routeLabel = best.label
    report.routeEvidence = best.evidence || []
    report.openingMatch = true
  }
}
// A thin lead can block the only accessible slot gap. Make
// one local exchange after dressing the main looms. A candidate never
// displaces fixed plugs or hoses and a failed exchange has no side effects.
function refinable({ line: h, report }: InstalledWire, paired = false) {
  return (
    h.kind === 'wire' &&
    h.from &&
    h.to &&
    h.fromAxis &&
    h.toAxis &&
    !h.unavailable &&
    !report.blockedConnector &&
    retryStraight(h, report) &&
    !h.lightChain &&
    !h.joint &&
    !report.joint &&
    !h.terminal &&
    !h.factoryHarness &&
    !report.factoryRoute &&
    // The moulded section preceding the outlet stays attached to the fan.
    (!h.fixed?.length || (Array.isArray(h.fixed.at(-1)!) && norm(h.fixed.at(-1)!, h.from) < 0.001)) &&
    (paired || !h.commonPlug || report.ok) &&
    (paired || !h.bundle || report.ok) &&
    !h.slot?.endsWith('/link')
  )
}
// Charge every millimetre exposed on the component side, with extra
// cost when the cable rises away from the tray. Retain the shorter rear
// path in a tie. A high score never relaxes clearance or a pinned exit.
function presentationCost(entry: InstalledWire, plane: number) {
  const path = entry.tracks[0]!.p
  let front = 0,
    depth = 0,
    rear = 0
  for (let j = 1; j < path.length; j++) {
    const length = norm(path[j]!, path[j - 1]!),
      z = (path[j]![2]! + path[j - 1]![2]!) / 2 - plane
    if (z > 0) {
      front += length
      depth += z * length
    } else rear += length
  }
  return { front, cost: front + 0.017 * depth + 0.11 * rear }
}
// A direct lead can be collision-free yet cut across the entire show side.
// Compare real return openings with the other branches still in place. Keep
// the original if the extra rear leg is marginal or any strand loses clearance.
function tidyCrossings(d: Installation, commit: Commit, plane: number, width: number) {
  let remaining = 10
  const families = new Set(['atx', 'usb19', 'type-e', 'usb2', 'panel', 'audio', 'sata', 'argb'])
  for (const [i, entry] of d.sol.entries()) {
    const h = entry.line
    if (!remaining) break
    if (
      !families.has(h.family ?? '') ||
      !entry.report.ok ||
      !entry.tracks.length ||
      !refinable(entry) ||
      h.requiredWindow ||
      through(entry, d.world).some((q) => q.kind !== 'strap')
    )
      continue
    const current = presentationCost(entry, plane)
    if (current.front < Math.max(120, width * 0.35)) continue
    let best: InstalledWire | undefined,
      cost = current.cost * 0.86
    for (const gate of rearReturns(h, d.world).slice(0, 2)) {
      if (!remaining) break
      remaining--
      const trial = { world: d.world, sol: d.sol.slice() }
      const result = solveOne(trial, i, gate, {
        firstSide: -1,
        seed: 3,
        steps: 180000,
        front: 2.4,
        pitch: 4.2,
        count: 2,
        sag: 0.3,
        limit: 82,
      })
      if (!result.success) continue
      const next = presentationCost(result.solution, plane)
      if (next.front >= current.front || next.cost >= cost || validate(trial).has(i)) continue
      best = result.solution
      cost = next.cost
    }
    if (best) commit(i, best)
  }
}
// Search a short inlet leg and a separate outlet leg when the direct
// path hangs across the display side or an earlier search found no path.
// Both actual crossings must survive independent wire relaxation, in order.
function pairedFeeds(d: Installation, commit: Commit, plane: number, width: number) {
  let budget = 6
  for (const [i, entry] of d.sol.entries()) {
    if (!budget) break
    const raw = entry.line
    if (
      !['eps', 'atx', 'gpu'].includes(raw.family ?? '') ||
      !refinable(entry) ||
      raw.commonPlug ||
      raw.bundle ||
      entry.report.elbow ||
      entry.report.sourceElbow ||
      (entry.report.ok && raw.requiredWindow)
    )
      continue
    const current = entry.report.ok && entry.tracks.length ? presentationCost(entry, plane) : null
    if (
      current &&
      (current.front < Math.max(120, width * 0.35) || through(entry, d.world).some((q) => q.kind !== 'strap'))
    )
      continue
    const h = withFlexibleCores(raw)
    for (const { into, out } of pairedOpenings(h, d.world).slice(0, 2)) {
      if (!budget) break
      const trial = { world: d.world, sol: d.sol.slice() }
      trial.sol[i] = { ...entry, line: h }
      const res = solveOne(trial, i, out, {
        guides: [into],
        firstSide: -1,
        count: Math.min(2, budget),
        seed: 0,
        pitch: 3.5,
        fieldScale: 0.72,
        steps: 235000,
        front: 0.4,
        behindAccess: true,
        limit: 86,
      })
      budget -= res.success ? res.n + 1 : Math.min(2, budget)
      if (!res.success) continue
      const alt = res.solution
      const steps = through(alt, d.world)
      if (!ordered(steps, { via: [into, out] }) || !hasWindow(h, steps)) continue
      const next = presentationCost(alt, plane)
      if (current && (next.front >= current.front || next.cost >= current.cost * 0.86)) continue
      if (validate(trial).has(i)) continue
      commit(i, alt)
      break
    }
  }
}
// A front-mounted PSU and a rotated GPU may share the same compartment.
// The initial slack loop can then sag all the way to the floor. Refit each
// loose branch with its sibling present, keeping the moulded exit and both
// mating frames. A tray return or a chosen guide always takes precedence.
function dressTwinLeads(d: Installation, commit: Commit, plane: number) {
  if (d.world.freeRoute) return
  let faces: ReturnType<typeof displayFaces> | undefined,
    budget = 4
  const visible = (s: InstalledWire) => Math.max(...s.tracks.map((t) => exposure(t.p, faces)))
  for (const [i, s] of d.sol.entries()) {
    const { line: h, report } = s
    if (
      h.termination !== 'gpu-twin' ||
      h.commonPlug?.pins !== 16 ||
      !report.ok ||
      !refinable(s) ||
      s.tracks.length !== h.cores ||
      h.from[2] <= plane ||
      h.to[2] <= plane ||
      h.requiredWindow ||
      h.deviceGuide ||
      h.fixed?.length ||
      h.boot ||
      h.routes?.length ||
      report.routeLabel ||
      report.elbow ||
      report.sourceElbow ||
      report.sharedExit
    )
      continue
    const before = presentationCost(s, plane)
    if (before.front < 1.75 * norm(h.from, h.to) || through(s, d.world).length) continue
    if (!budget) break
    budget--
    faces ??= displayFaces(d)
    const trial = { world: d.world, sol: d.sol.slice() }
    const result = solveOne(trial, i, '', {
      count: 2,
      pitch: 3.6,
      steps: 100000,
      sag: 0.4,
      limit: 68,
    })
    if (!result.success) continue
    const alt = result.solution
    if (
      alt.tracks.length !== s.tracks.length ||
      presentationCost(alt, plane).cost >= before.cost * 0.8 ||
      visible(alt) > visible(s) + 1 ||
      validate(trial).has(i)
    )
      continue
    commit(i, alt)
  }
}
function tidyLeads(d: Installation, commit: Commit) {
  const plane = d.world.tray?.plane
  if (!d.world.tray || !d.world.bounds || plane === undefined || !Number.isFinite(plane)) return
  const width = d.world.bounds.max[0] - d.world.bounds.min[0]
  tidyCrossings(d, commit, plane, width)
  let remaining = 5
  for (const family of ['pwm', 'panel', 'usb19', 'type-e']) {
    for (const [i, s] of d.sol.entries()) {
      const h = s.line
      if (
        h.family !== family ||
        !s.report.ok ||
        !s.tracks.length ||
        !h.routes?.length ||
        h.routes.some((r) => r.edgeReturn && r.label === s.report.routeLabel) ||
        !refinable(s) ||
        h.requiredWindow
      )
        continue
      const original = presentationCost(s, plane)
      if (original.front < Math.max(120, 0.35 * width)) continue
      const gate = h.routes.find((r) => r.via?.length)?.via?.at(-1)
      const trial = { world: d.world, sol: d.sol.slice() }
      let alt: InstalledWire | undefined
      if (remaining > 0) {
        remaining--
        const outlets = h.outlets
        const module = h.module && outlets?.length
        const exitIndex = module
          ? outlets.reduce((best, p, j) => (p.fromAxis[2] < outlets[best]!.fromAxis[2] ? j : best), 0)
          : null
        if (exitIndex !== null && outlets) trial.sol[i] = { ...s, line: { ...h, ...outlets[exitIndex] } }
        const options = new Set(h.routes.filter((r) => r.rear).flatMap((r) => r.via || []))
        const windows = (d.world.tray.windows || []).filter((g) => g.id && options.has(g.id) && g.at)
        const target =
          family === 'panel'
            ? windows.sort((a, b) => norm(a.at, h.to) - norm(b.at, h.to))[0]?.id || gate
            : undefined
        const opts = family === 'panel' ? { seed: 2, firstSide: -1, front: 1.4 } : { seed: 0, front: 1.6 }
        const result = solveOne(trial, i, target, {
          ...opts,
          steps: 225000,
          pitch: 3.2,
          count: 2,
          sag: 0.3,
          limit: 75,
        })
        if (result.success) {
          alt = result.solution
          if (exitIndex !== null) alt.exitIndex = exitIndex
        }
      }
      if (!alt || presentationCost(alt, plane).cost > original.cost * 0.84) continue
      trial.sol[i] = alt
      if (!validate(trial).has(i)) commit(i, alt)
    }
  }
}
function adjust(
  d: Installation,
  solved: RoutedWire[],
  failed: Map<number, string>,
  progress: UpdateProgress,
) {
  let changed = false
  function commit(i: number, alt: InstalledWire) {
    if (!alt.center) throw Error('Missing wire center')
    const old = d.sol[i]!,
      path = sampledPath(alt.center)
    const report = {
      ...old.report,
      ok: true,
      reason: undefined,
      advice: undefined,
      clearance: undefined,
      length: path.length,
      through: through(alt, d.world),
      routeLabel: undefined,
      routeEvidence: undefined,
      openingMatch: false,
    }
    if (Number.isInteger(alt.exitIndex))
      Object.assign(report, { exitIndex: alt.exitIndex, exit: alt.line.from, exitAxis: alt.line.fromAxis })
    associate(report, alt.line)
    const ready = { ...alt, report, path }
    d.sol[i]! = ready
    solved[i]! = ready
    changed = true
  }
  // Reserve the supply side before the general repair budget is consumed.
  for (const [i, e] of d.sol.entries()) {
    const feed = rearFeed(e.line, d.world.tray)
    if (!feed || !refinable(e) || (e.report.ok && !failed.has(i))) continue
    const h = e.line
    // Prefer the documented rear run before ranking other openings by
    // distance. A closer aperture can cut across a fan splitter's outlets.
    const preferred = preferredGate(h)
    const order = feed.candidates
      .slice()
      .sort(
        (a, b) =>
          Number(b.id === preferred) - Number(a.id === preferred) ||
          norm(h.to, a.gate!.at) - norm(h.to, b.gate!.at),
      )
    for (const w of order.slice(0, 2)) {
      const trial = { world: d.world, sol: d.sol.slice() }
      const next = solveOne(trial, i, w.id, {
        pitch: 3.5,
        count: 3,
        fieldScale: 0.55,
        behindAccess: true,
        steps: 150000,
        bias: 1.85,
        strap: 0.1,
        sag: 0.2,
        limit: 96,
      })
      if (!next.success || validate(trial).has(i)) continue
      commit(i, next.solution)
      break
    }
  }
  if (changed) failed = validate(d)
  const tuning = { steps: 185000, sag: 0.3, limit: 86 }
  let budget = 5
  for (const [i, entry] of d.sol.entries()) {
    const h = entry.line
    if (budget <= 0 || !refinable(entry)) continue
    const top = h.family === 'eps' && h.routes?.[0]?.rear && h.routes[0].via?.at(-1)
    const missingTop = top && !h.requiredWindow && !through(entry, d.world).some((t) => t.id === top)
    if (!failed.has(i) && !missingTop && entry.report.ok) continue
    if (
      !entry.report.ok &&
      !['eps', 'gpu', 'pwm', 'sata', 'usb2', 'type-e', 'usb19', 'panel', 'audio'].includes(h.family ?? '')
    )
      continue
    const gate = h.requiredWindow || top || preferredGate(h) || ''
    const opts = top
      ? { seed: 6, pitch: 3.2, front: 1.1, firstSide: -1 }
      : { seed: 1, pitch: 3.7, front: 0.4 }
    const next = { world: d.world, sol: d.sol.slice() }
    const result = solveOne(next, i, gate, { ...tuning, ...opts, count: Math.min(budget, 2) })
    budget -= result.success ? result.n + 1 : 2
    if (!result.success || !hasWindow(h, through(result.solution, d.world))) continue
    if (validate(next).has(i)) continue
    commit(i, result.solution)
  }
  for (const [i, entry] of d.sol.entries()) {
    const h = entry.line
    if (h.family !== 'gpu' || entry.report.ok || !refinable(entry) || entry.report.exitWall) continue
    for (const candidate of supplyTurns(h, d.world)) {
      const trial = { world: d.world, sol: d.sol.slice() }
      const gate = h.requiredWindow || preferredGate(h) || ''
      const result = solveOne(trial, i, gate, {
        searchLine: candidate,
        count: 2,
        pitch: 3.7,
        steps: 140000,
        fieldScale: 0.8,
        behindAccess: true,
        limit: 114,
      })
      if (!result.success || !hasWindow(h, through(result.solution, d.world)) || validate(trial).has(i))
        continue
      commit(i, result.solution)
      break
    }
  }
  repack(d, validate, commit, refinable, changed ? validate(d) : failed, (i: number) => progress('repair', i))
  tidyLeads(d, commit)
  if (d.world.tray && d.world.bounds && Number.isFinite(d.world.tray.plane)) {
    dressTwinLeads(d, commit, d.world.tray.plane)
    pairedFeeds(d, commit, d.world.tray.plane, d.world.bounds.max[0] - d.world.bounds.min[0])
  }
  for (const [i, s] of d.sol.entries()) {
    if (s.line.family !== 'eps' || !s.report.ok || !refinable(s) || s.report.elbow || s.tracks.length < 2)
      continue
    const edge = through(s, d.world).find((t) => t.kind === 'edge')
    if (!edge) continue
    const gate = [...(d.world.tray?.windows || []), ...(d.world.tray?.passages || [])].find(
      (g) => g.id === edge.id,
    )
    if (!gate || !d.world.tray || (s.line.requiredWindow && s.line.requiredWindow !== edge.id)) continue
    const next = returnFold(d, i, gate)
    if (
      !next ||
      presentationCost(next, d.world.tray.plane).cost >= presentationCost(s, d.world.tray.plane).cost * 0.9
    )
      continue
    const trial = { world: d.world, sol: d.sol.slice() }
    trial.sol[i] = next
    if (!validate(trial).has(i)) commit(i, next)
  }
  for (const [i, entry] of d.sol.entries()) {
    const { line: h, report } = entry
    if (!report.ok && h.commonPlug && (!report.blockedConnector || report.exitWall)) {
      const group = d.sol.flatMap((s, j) => (s.line.bundle === h.bundle ? [j] : []))
      const next = { ...d, sol: d.sol.slice() }
      const moved =
        h.termination === 'gpu-twin' &&
        d.world.gpuCable === 'custom' &&
        group[0] === i &&
        group.length === 2 &&
        group.every((k) => d.sol[k]!.report.exitWall)
          ? neighbours(d, group, refinable)
          : null
      if (moved) for (const j of moved) next.sol[j] = { ...d.sol[j]!, tracks: [] }
      const pair = pairedReturn(next, i, (trial, group) => {
        for (const j of moved || []) {
          if (!shiftNeighbor(trial, j, d.sol[j]!) && !reroute(trial, j, d.sol[j]!)) return false
        }
        const issues = validate(trial)
        if (![...group, ...(moved || [])].every((k) => !issues.has(k))) return false
        for (const j of moved || []) commit(j, trial.sol[j]!)
        return true
      })
      if (pair)
        for (const [k, branch] of pair) {
          commit(k, branch)
          const result = solved[k]!.report
          result.sharedReturn = true
          if (branch.sideReturn) {
            result.sideReturn = true
            result.routeLabel = '沿显卡侧边并排走线，绕过卡尾回接电源（空间推算）'
          }
          result.sharedExit = { depth: branch.line.commonPlug!.depth, straight: branch.line.toStraight! }
          if (branch.frontRise) {
            result.frontRise = true
            result.routeLabel = branch.frontRise.label
            result.routeEvidence = branch.frontRise.evidence
          }
          if (result.exitWall) {
            result.exitSpace = gpuClearances(branch.line, d.world.bounds, d.world.obstacles)[0]
            delete result.blockedConnector
            delete result.exitWall
          }
          delete result.noVerifiedElbow
          delete result.angledReferences
        }
    }
    if (d.sol[i]!.report.ok || !report.exitWall) continue
    const spaces = gpuClearances(h, d.world.bounds, d.world.obstacles)
    if (!spaces.length) continue
    report.exitSpace = spaces[0]
    report.reason = exitMessage(spaces[0]!)
    const next = flatReturn(d, i, spaces, (copy) => {
      const neighbors = new Set<number>()
      if (!validate(copy, i, neighbors).has(i)) return true
      // A previously routed motherboard lead can rest across the GPU exit.
      // Relax only contacts with this turn. Keep its original sockets and
      // every opening, and commit both paths together after a fresh scan.
      if (!neighbors.size || neighbors.size > 2) return false
      for (const j of neighbors) {
        const old = d.sol[j]!
        if (
          !old.report.ok ||
          !['atx', 'eps'].includes(old.line.family ?? '') ||
          old.line.boot ||
          old.line.joint ||
          old.line.fixed?.length ||
          old.line.factoryHarness ||
          old.line.factoryRoute ||
          !shiftNeighbor(copy, j, old)
        )
          return false
      }
      const after = validate(copy)
      if (after.has(i) || [...neighbors].some((j) => after.has(j))) return false
      for (const j of neighbors) d.sol[j]!.tracks = copy.sol[j]!.tracks
      return true
    })
    if (next) {
      commit(i, next)
      delete solved[i]!.report.blockedConnector
      delete solved[i]!.report.exitWall
      solved[i]!.report.exitSpace = next.clearance
      solved[i]!.report.flatReturn = true
    }
  }
  if (d.sol.some(({ line, report }) => line.family === 'eps' && !report.ok)) {
    repairVertical(d, validate, commit, changed ? validate(d) : failed)
  }
  dressCompactEps(d, validate, commit)
  compactSupply(d, validate, commit)
  dressFaces(d, commit, refinable, presentationCost, validate)
  return changed ? validate(d) : failed
}
export function solveInstallation(lines: ProposedWire[], world: RoutingWorld, onProgress?: RouteProgress) {
  if (!world.installed) return solveFlexible(lines, world)
  const counts = {
    total: lines.length,
    unavailable: lines.filter((h) => h.unavailable).length,
    missingPorts: lines.filter((h) => h.missingPowerPort).length,
    missingDrives: lines.reduce((n, h) => n + (h.missingDriveCount || 0), 0),
  }
  const progress = (phase: string, done = 0) => onProgress?.({ phase, done, ...counts })
  progress('prepare')
  const inputs = lines.map((h) => {
    if (h.unavailable || !h.from || !h.fromAxis || h.radius == null) return h
    const lead = free(h)
    return completeWire(lead) ? slantedAllowance(installedExit(lead, world.bounds), world) : lead
  })
  progress('route')
  const result = solveFlexible(inputs, { ...world, separateWires: true }, (solved) =>
    installResolved(lines, world, inputs, solved, progress),
  )
  progress('verify', lines.length)
  return result
}

// Reserve the long run behind the tray before assigning the remaining
// free paths. Work on a copy so a crowded hole never destroys a valid lead.
function tryRearEps(d: Installation, i: number, h: Wire, steps: GateVisit[]) {
  const pair = epsGuidePair(h, d.world)
  if (!pair || !d.world.obstacles) return
  const { entry, exit } = pair
  const via = [entry.id, exit.id]
  if (ordered(steps, { via })) return
  const world = { ...d.world, obstacles: [...d.world.obstacles, ...guideRims(entry), ...guideRims(exit)] }
  const trial = { world, sol: d.sol.slice() }
  const line = withFlexibleCores(h)
  for (const seed of [0, 5]) {
    const reply = solveOne(trial, i, exit.id, {
      searchLine: line,
      firstSide: -1,
      guides: [entry.id],
      count: 1,
      seed,
      pitch: 3.1,
      fieldScale: 0.66,
      steps: 250000,
      front: 0.4,
      behindAccess: true,
      limit: 110,
    })
    if (!reply.success || !ordered(through(reply.solution, d.world), { via })) continue
    const next = reply.solution
    next.constrained = true
    d.sol[i]! = next
    return reply
  }
}

// Keep a failed connection in its original report slot without treating a missing connector as a 3D point.
function installResolved(
  lines: ProposedWire[],
  world: RoutingWorld,
  inputs: ProposedWire[],
  solved: RoutedWire[],
  progress: UpdateProgress,
) {
  if (inputs.every(completeWire)) return install(lines, world, inputs, solved, progress)
  const slots: number[] = [],
    available: Wire[] = []
  for (const [i, input] of inputs.entries()) {
    const report = solved[i]!.report
    const lead = input.lightChain && report.chainEnd ? { ...input, ...report.chainEnd } : input
    if (completeWire(lead)) {
      slots.push(i)
      available.push(lead)
    } else if (input.kind === 'wire') {
      Object.assign(report, {
        lengthLimit: null,
        slack: null,
        available: null,
        nativeLength: input.nativeLength,
        overall: input.overall,
        lengthMode: 'free',
        connectionKey: input.connectionKey,
        requiredWindow: input.requiredWindow,
        through: [],
      })
    }
  }
  if (available.length) {
    const installed = install(
      slots.map((i) => lines[i]!),
      world,
      available,
      slots.map((i) => solved[i]!),
      progress,
    )
    slots.forEach((slot, i) => {
      solved[slot] = installed[i]!
    })
  }
  return solved
}
function install(
  lines: ProposedWire[],
  world: RoutingWorld,
  inputs: Wire[],
  solved: RoutedWire[],
  progress: UpdateProgress,
) {
  const d = physical(world, inputs, solved)
  const canTrace = world.bounds?.min && world.bounds?.max && world.obstacles
  for (const [i, entry] of d.sol.entries()) {
    const { line: h, report } = entry
    progress('route', i)
    if (h.kind !== 'wire') continue
    Object.assign(report, {
      ...(h.exitGuide && { exitGuide: h.exitGuide }),
      lengthLimit: null,
      slack: null,
      available: null,
      nativeLength: lines[i]!.nativeLength,
      overall: lines[i]!.overall,
      lengthMode: 'free',
      connectionKey: h.connectionKey,
      requiredWindow: h.requiredWindow,
    })
    let steps = through(entry, world)
    let wrong = !hasWindow(h, steps)
    const movable =
      !report.blockedConnector &&
      !h.unavailable &&
      (!h.commonPlug || report.ok) &&
      retryStraight(h, report) &&
      h.from &&
      h.to &&
      h.fromAxis &&
      h.toAxis
    if (
      canTrace &&
      movable &&
      !report.routeLabel &&
      !report.factoryRoute &&
      (wrong || !report.ok || !h.routes?.some((r) => r.via?.length && ordered(steps, r)))
    ) {
      const proposal = offer(d, i, wrong || !report.ok)
      if (proposal) {
        d.sol[i]! = proposal
        solved[i]! = proposal
        continue
      }
    }
    const rear =
      canTrace &&
      movable &&
      !report.factoryRoute &&
      !h.fixed?.length &&
      !h.joint &&
      !h.terminal &&
      !h.commonPlug &&
      !report.elbow &&
      !report.sourceElbow &&
      tryRearEps(d, i, h, steps)
    const prefer = preferredGate(h)
    const lift =
      prefer && !steps.some((s) => s.id === prefer) && ['eps', 'pwm', 'audio'].includes(h.family ?? '')
    if (
      (rear || wrong || !report.ok || lift) &&
      canTrace &&
      movable &&
      !h.terminal &&
      !h.lightChain &&
      !h.joint
    ) {
      const gate = h.requiredWindow || prefer
      const reply =
        rear ||
        solveOne(d, i, gate, {
          count: wrong ? 6 : 2,
          steps: wrong ? 115000 : 50000,
          pitch: wrong ? 3.2 : 4.1,
          firstSide: h.routes?.[0]?.rear && h.family === 'eps' ? -1 : undefined,
        })
      if (reply.success) {
        const alt = reply.solution
        const path = sampledPath(alt.center!)
        steps = through(alt, world)
        Object.assign(report, alt.report, {
          length: path.length,
          reason: undefined,
          advice: undefined,
          clearance: undefined,
          routeLabel: undefined,
          routeEvidence: undefined,
        })
        alt.report = report
        solved[i]! = { path, report, tracks: alt.tracks, center: alt.center }
      }
    }
    report.through = steps
    if (!hasWindow(h, steps)) {
      report.ok = false
      report.reason = '无法完整通过指定穿线孔 · ' + h.requiredWindow
      solved[i]!.path = null
      d.sol[i]!.tracks = []
    }
    if (report.ok) associate(report, h)
  }
  if (canTrace) {
    progress('dress')
    dress(d)
    let failed = validate(d)
    if (failed.size) {
      polish(d, failed)
      failed = validate(d)
    }
    progress('repair')
    failed = adjust(d, solved, failed, progress)
    if (failed.size) failed = settleExtension(d, failed)
    progress('verify')
    const radii = new Map<number, { radius: number; minimum: number; ratio: number }>()
    for (const w of chains(d.sol)) {
      const radius = curvature(w).r,
        minimum = bendFloor(w)
      if (!radii.has(w.line) || radius / minimum < radii.get(w.line)!.ratio)
        radii.set(w.line, { radius, minimum, ratio: radius / minimum })
    }
    for (const [i, entry] of d.sol.entries()) {
      const { report, tracks } = entry
      if (!report.ok) continue
      // The initial envelope is obsolete after relaxation and portal changes.
      report.separation = undefined
      report.strandCheck = failed.get(i) || null
      if (entry.line.kind === 'wire' && tracks.length > 0) {
        const positions = tracks[0]!.p
        if (tracks.every((t) => t.p.length === positions.length)) {
          const center =
            tracks.length === 1
              ? positions
              : positions.map((p, k) =>
                  map3(p, (_, j) => tracks.reduce((s, t) => s + t.p[k]![j], 0) / tracks.length),
                )
          const lead = entry.line.fixedCores?.length && entry.line.fixed ? polylen(entry.line.fixed) : 0
          report.length = Math.round((lead + polylen(center)) * 10) / 10
        }
      }
      if (entry.line.kind === 'wire') {
        report.clearance = undefined
        report.backRun = undefined
        const { radius = 0, minimum = 0 } = radii.get(i) || {}
        if (tracks.length > 1 && minimum > 0) {
          report.strandBend = true
          report.minBendRadius = minimum
          report.maxBendDegPer10 = Math.round(18000 / (Math.PI * minimum)) / 10
        }
        if (radius > 0) {
          report.tightestRadius = Number.isFinite(radius) ? Math.round(radius * 10) / 10 : undefined
          report.bendDegPer10 = Math.round(18000 / (Math.PI * radius)) / 10
        }
        if (!tracks.length) report.strandCheck = '缺少实际导线轨迹'
        solved[i]!.tracks = tracks
        report.through = through(entry, world)
        if (
          entry.line.family === 'audio' &&
          (report.routeLabel === gapLabel || report.through.some((t) => t.id === gapId))
        ) {
          report.routeLabel = undefined
          report.routeEvidence = undefined
          report.openingMatch = false
          associate(report, entry.line)
          if (report.through.some((t) => t.id === gapId)) report.routeLabel = gapLabel
        }
        if (!hasWindow(entry.line, report.through)) report.strandCheck = '指定孔位未整束通过'
      }
      if (report.strandCheck) {
        report.ok = false
        report.unassessed = true
        report.reason = report.strandCheck
      } else if (report.noVerifiedElbow && tracks.length === 16) {
        delete report.noVerifiedElbow
        delete report.angledReferences
      }
      if (tracks.length) {
        const longest = (set: Conductor[]) => Math.max(...set.map((t) => polylen(t.p)))
        const lead = entry.line.fixedCores?.length ? longest(entry.line.fixedCores) : 0
        report.longest = Math.round((lead + longest(tracks)) * 10) / 10
      }
    }
  }
  for (const entry of d.sol) {
    if (entry.report.elbow || entry.report.sourceElbow) continue
    const fit = cableFit(entry.line, world.gpuCable === 'custom', entry.tracks, entry.report.ok)
    if (fit) entry.report.cableFit = fit
  }
  return solved
}
