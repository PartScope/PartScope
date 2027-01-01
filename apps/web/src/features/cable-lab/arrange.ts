// SPDX-License-Identifier: AGPL-3.0-only
import { formatMessage, msgText } from '@partscope/i18n'
import { modelText } from './translation.ts'
import type { Bounds, Triple, CableTray, RoutingWorld } from '@partscope/fit/types'
import type {
  LabScene,
  LabLine,
  LabWire,
  Seated,
  Bank,
  LabOptions,
  Attempt,
  Socket,
  Trace,
  SolveResult,
} from './types.ts'
import { add, mapPoint } from './types.ts'
import { topology, assign, config, groupName, keyOf } from './wiring.ts'
import { portals, solveOne } from '@partscope/fit/loom/corridor'
import { chains, scan, norm, blocks, obstacles } from '@partscope/fit/loom/contact'
import { audit } from '@partscope/fit/loom/relax'
import { service } from '@partscope/fit/loom/clearance'
import { hits } from '@partscope/fit/loom/native'
const sort = (a: { score: number }, b: { score: number }) => a.score - b.score
const dot = (a: Triple, b: Triple) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const diff = (a: Triple, b: Triple) => add(a, b, -1)
const boxTouch = (a: Bounds, b: Bounds, d = 0.04) =>
  !([0, 1, 2] as const).some((k) => a.min[k] >= b.max[k] - d || a.max[k] <= b.min[k] + d)
function splitLocation(d: LabScene, g: Seated, choice = 0) {
  // Abstract two-way passive adapter. The two fan plugs insert on one edge.
  // Clearance reserves the complete housing, both keyed connectors and strain relief.
  const t = d.world.tray,
    boxes = obstacles(d).concat(service(d.world))
  const bs = blocks(chains(d.sol))
  const a = g.members.map((s) => s.line.from)
  if (!a.length || !t.windows[0]) return
  const avg = mapPoint((j) => a.reduce((v, p) => v + p[j], 0) / a.length)
  const b = g.seat.to,
    mid = mapPoint((i) => avg[i] * 0.57 + b[i] * 0.43)
  const lower = d.world.bounds.min,
    upper = d.world.bounds.max
  const back = t.windows[0].at[2],
    z = (back + lower[2]) / 2
  const opts: { p: Triple; score: number; axis: Triple; side: Triple }[] = []
  for (let axis of [
    [0, 1, 0],
    [0, -1, 0],
    [-1, 0, 0],
    [1, 0, 0],
  ] satisfies Triple[]) {
    const side: Triple = [axis[1], -axis[0], 0]
    for (let x = lower[0] + 26; x < upper[0] - 25; x += 13)
      for (let y = lower[1] + 42; y < upper[1] - 40; y += 14) {
        const p: Triple = [x, y, z]
        if (Math.abs(y - mid[1]) > 219 || Math.abs(x - mid[0]) > 240) continue
        const toward = add(p, axis, 20),
          away = add(p, axis, -20)
        let score =
          a.reduce((v, x) => v + norm(x, toward), 0) / a.length + norm(b, away) * 1.2 + 0.18 * norm(p, mid)
        const rail = Math.min(...t.anchors.map((q) => norm(q.at, p)), 85)
        const opposite = dot(axis, diff(avg, b))
        score += 0.64 * rail - 0.33 * opposite
        opts.push({ p, score, axis, side })
      }
  }
  const examined: { p: Triple; score: number; axis: Triple; side: Triple }[] = []
  for (const option of opts.sort(sort)) {
    const { p, axis, side } = option
    if (examined.some((q) => norm(q.p, p) < 26)) continue
    const dim: Triple = axis[0] ? [19, 14.3, 4.65] : [14.3, 19, 4.65]
    const keep = { min: add(p, dim, -1), max: add(p, dim) }
    const clearance = {
      min: mapPoint((k) => keep.min[k] - Math.abs(axis[k]) * 9 - 1.5),
      max: mapPoint((k) => keep.max[k] + Math.abs(axis[k]) * 9 + 1.5),
    }
    if (boxes.some((o) => boxTouch(o, clearance))) continue
    if (bs.some((o) => boxTouch(o, clearance, -o.w.r))) continue
    examined.push(option)
    if (examined.length <= choice) continue
    const anchor = add(p, axis, 1.1)
    const ends = [-6.7, 6.7].map((d) => add(anchor, side, d))
    const core = add(p, axis, -5.4)
    const pad: Triple = axis[0] ? [6.5, 13, 3.72] : [13, 6.5, 3.72]
    const volume = {
      min: add(core, pad, -1),
      max: add(core, pad),
      label: groupName(g.id),
      owner: 'adapter-' + g.id,
    }
    return {
      ...option,
      ends,
      anchor,
      from: add(p, axis, -11.9),
      fromAxis: mapPoint((k) => -axis[k]),
      core,
      volume,
    }
  }
}
export function integrate(d: LabScene, plan: ReturnType<typeof topology>, choice = 0) {
  const { errors } = plan
  const groups = plan.groups.filter((g): g is Seated => !!g.seat)
  const changed: LabWire[] = []
  for (const g of groups)
    for (const s of g.members) {
      s.connection = g.id
      if (g.split) {
        s.tracks = []
        s.report = { ok: false }
        s.line.plugs = []
        continue
      }
      let port: Socket | undefined
      if (g.controlOnly) {
        const v = g.ports?.[keyOf(s)]
        if (!v) throw Error('Missing assigned hub port')
        port = { ...v, id: g.label + ' · ' + v.label }
        s.hubPort = v.id
      }
      if (assign(s, g, port)) changed.push(s)
    }
  const control = d.sol.find((s) => s.line.control)
  const feed = d.sol.find((s) => s.line.family === 'sata' && s.line.id.includes('NA-FH1'))
  const active = groups.find((g) => g.controlOnly)
  if (!active) d.sol = d.sol.filter((s) => s !== control && s !== feed)
  else if (!control || !feed) errors.push(msgText('cable.hubMissing'))
  else if (assign(control, active)) changed.push(control)
  for (const g of groups.filter((g) => g.split)) {
    const location = splitLocation(d, g, choice)
    if (!location) {
      errors.push(msgText('cable.noClearance', modelText(groupName(g.id))))
      continue
    }
    const { ends, axis, volume, from, fromAxis } = location
    d.world.obstacles.push(volume)
    ;(d.adapters ??= []).push({ ...location, id: g.id, tach: g.tach, header: g.header })
    for (const [j, s] of g.members.entries()) {
      const at = ends[j]
      if (!at) throw Error('Missing splitter port')
      const label =
        g.label +
        ' · ' +
        (j ? formatMessage('zh-CN', 'cable.secondaryOutput') : formatMessage('zh-CN', 'cable.rpmOutput'))
      assign(s, g, { id: label, at, up: [0, 0, 1], axis, amps: g.seat.amps })
      s.line.feedback = !j
      changed.push(s)
    }
    const h: LabLine = {
      id: g.label + ' → ' + g.seat.id,
      adapter: g.id,
      owner: 'chassis',
      family: 'pwm',
      kind: 'wire',
      usage: 'chassis',
      header: g.seat.id,
      amps: g.amps,
      from,
      fromAxis,
      fromStraight: 4,
      to: g.seat.to,
      toAxis: g.seat.toAxis,
      toStraight: 5,
      radius: 1.65,
      termination: 'pwm',
      plugs: g.seat.plugs,
      lengthMode: 'free',
      length: Infinity,
    }
    const branch: LabWire = {
      line: h,
      connection: g.id,
      limit: { radius: 9.9 },
      tracks: [],
      report: { ok: false },
    }
    d.sol.push(branch)
    changed.push(branch)
  }
  // A relocated plug may occupy a path from the original pose. Replan that path too.
  const plugs = obstacles(d).filter((q) => {
    const wire = q.own != null ? d.sol[q.own] : undefined
    return wire && !q.inline && changed.includes(wire)
  })
  for (let q of scan(chains(d.sol), plugs)) {
    if (!q.box || q.gap >= -0.0001) continue
    const s = d.sol[q.a.line]
    if (s && !changed.includes(s) && s.line.kind === 'wire') changed.push(s)
  }
  return changed
}
export const defaultPortal = (s: LabWire, t: CableTray) =>
  s.report?.through?.findLast((p) =>
    t.windows.some((w) => w.id === p.id && w.axis === 2 && !w.id?.includes('slant')),
  )?.id || ''
function apertureDistance(h: LabLine, p: ReturnType<typeof portals>[number]) {
  const sw = mapPoint((k) => (k === 2 ? 0 : Math.max(0, p.size[k] / 2 - 3)))
  return Math.hypot(...mapPoint((k) => Math.max(0, Math.abs(h.to[k] - p.at[k]) - sw[k])))
}
export function gatesFor(s: LabWire, world: RoutingWorld) {
  const h = s.line
  const r = h.flatFan ? 1.35 : h.radius
  const gates = portals(world).filter((w) => Math.min(w.size[0], w.size[1]) >= r * 2)
  return gates
    .map((z) => {
      const small = z.size[1] < 19
      const low = z.at[1] < 0
      const boardIsLow = h.to[1] < 0
      const wideIO = small && (h.family === 'usb19' || h.family === 'type-e')
      const score =
        apertureDistance(h, z) +
        (z.open ? 108 : 0) +
        (wideIO ? 50 : 0) +
        (low === boardIsLow ? 0 : 16) +
        (small && h.family === 'panel' && low ? -31 : 0)
      return { ...z, score }
    })
    .sort(sort)
}
function guidesFor(d: LabScene, s: LabWire, id: string, prefer: boolean) {
  const tray = d.world.tray
  const gate = portals(d.world).find((q) => q.id === id),
    h = s.line
  if (!gate || !prefer) return []
  const y0 = h.from[1],
    y1 = gate.at[1]
  const tags = tray.anchors
    .filter((k) => k.axis === 1 && k.style === 'strap')
    .filter((k) => (k.at[1] - y0) * (k.at[1] - y1) < 0 && Math.abs(k.at[1] - y1) > 27)
    .sort((a, b) => (a.at[1] - b.at[1]) * Math.sign(y1 - y0))
  const cross = tray.anchors.find(
    (t) => t.axis === 0 && t.style === 'strap' && (t.at[0] - h.from[0]) * (t.at[0] - gate.at[0]) < 0,
  )
  if (h.control && cross && Math.abs(y0 - cross.at[1]) < 110) return cross.id ? [cross.id] : []
  if (['audio', 'usb19', 'type-e', 'panel'].includes(h.family) && Math.abs(y1 - y0) > 116)
    return tags.flatMap((t) => (t.id ? [t.id] : []))
  return []
}
function choices(d: LabScene, s: LabWire, requested: string | undefined) {
  const h = s.line
  const all = gatesFor(s, d.world).filter((q) => !q.open)
  if (requested && requested !== 'auto') return [requested]
  const wanted = defaultPortal(s, d.world.tray)
  if (h.to[2] < d.world.tray.plane && h.flatFan && !h.rear && !h.deck) return ['']
  if (h.flatFan && (h.rear || h.deck) && !h.hub && !s.line.adapter)
    return ['', ...all.slice(0, 2).map((x) => x.id)]
  if (h.flatFan && h.hub && h.rear) return ['', 'upper-bypass']
  if (h.flatFan && h.hub && !h.deck) return ['']
  const bothInBack = h.from[2] < d.world.tray.plane && h.to[2] < d.world.tray.plane
  if (bothInBack) return ['']
  if (h.family === 'gpu' || h.family === 'atx' || h.family === 'eps')
    return [wanted, ...all.map((x) => x.id)].slice(0, 3)
  return [...all.slice(0, 3).map((x) => x.id), wanted].filter(Boolean)
}
export function execute(d: LabScene, s: LabWire, requested: string | undefined, opts: LabOptions = {}) {
  const i = d.sol.indexOf(s),
    possible = choices(d, s, requested)
  const trace: Attempt[] = []
  for (const id of new Set(possible)) {
    const guides = guidesFor(d, s, id, true)
    for (const ties of guides.length ? [guides, []] : [[]]) {
      const trial = solveOne(d, i, id, { ...opts, count: opts.count || (ties.length ? 3 : 6), guides: ties })
      if (trial.success) {
        const w = d.sol[i]
        if (!w) throw Error('Missing routed wire')
        w.connection = s.connection
        return { ok: true, id, w, trial, trace }
      }
      trace.push([id, trial.error, trial.log])
    }
  }
  // Read the original fit diagnostic before localizing it. Retry selection is locale independent.
  const failure = trace[0]?.[1]
  return {
    ok: false,
    id: requested,
    why: failure || msgText('cable.noPath'),
    openingTooNarrow: failure === formatMessage('zh-CN', 'cable.openingTooNarrow'),
    trace,
  }
}
function failures(d: LabScene) {
  const a = (d.check = audit(d))
  const steps = scan(chains(d.sol), service(d.world)).filter((p) => p.box && p.gap < -0.0001)
  const errors: string[] = []
  if (steps.length) errors.push(msgText('cable.blockedBackplate'))
  if (!a.bends) errors.push(msgText('cable.tightBend'))
  if (a.inter + a.intr + a.hard) errors.push(msgText('cable.collision'))
  for (const wire of d.sol) {
    if (!wire.tracks?.length) errors.push(msgText('cable.wireDisconnected', modelText(wire.line.id)))
  }
  return errors
}
export function solve(base: LabScene, bank: Bank, prefs = config(), opts: LabOptions = {}): SolveResult {
  const d: LabScene = {
    ...base,
    sol: structuredClone(base.sol),
    world: { ...base.world, obstacles: [...base.world.obstacles] },
    adapters: [],
  }
  const plan = topology(d, bank, prefs)
  const { errors, alerts } = plan
  const trace: Trace = []
  if (errors.length) return { errors, alerts }
  const changed = integrate(d, plan, opts.adapter ?? 0)
  const forced = new Map<LabWire, string>()
  for (const [k, id] of Object.entries(prefs.windows || {})) {
    if (!id || id === 'auto') continue
    const s = d.sol.find((x) => keyOf(x) === k)
    if (!s) {
      errors.push(msgText('cable.connectionRemoved'))
      continue
    }
    const list = portals(d.world).map((p) => p.id)
    if (!list.includes(id)) {
      errors.push(msgText('cable.missingOpening', id))
      continue
    }
    forced.set(s, id)
    if ((opts.fresh || !s.report.through?.some((t) => t.id === id)) && !changed.includes(s)) changed.push(s)
  }
  if (errors.length) return { errors, alerts }
  const tasks = changed.map((s) => ({ s, socket: keyOf(s), prior: s.tracks, requested: forced.get(s) }))
  for (const item of tasks) {
    item.s.tracks = []
    delete item.s.report.joint
  }
  const rank = (item: (typeof tasks)[number]) =>
    (item.requested ? 0 : 30) +
    (item.s.line.flatFan ? 0 : item.s.line.control ? 3 : 5) +
    ((item.s.line.cores ?? 0) >= 8 ? -8 : 0)
  tasks.sort((a, b) => rank(a) - rank(b))
  if (opts.reverse) tasks.reverse()
  for (const [j, item] of tasks.entries()) {
    const { s, requested } = item
    opts.progress?.(s.line.id, j + 1, tasks.length)
    const z = execute(d, s, requested, opts)
    trace.push({
      line: s.line.id,
      id: z.id,
      ok: z.ok,
      why: z.why,
      debug: opts.debugTrace ? z.trace : undefined,
    })
    if (!z.ok) {
      const label = portals(d.world).find((g) => g.id === requested)?.label
      const pin = s.line.slot && !s.line.control ? s.line.slot : s.line.id
      errors.push(
        label
          ? msgText('cable.via', modelText(pin), modelText(label), modelText(z.why ?? ''))
          : modelText(pin) + ' · ' + modelText(z.why ?? ''),
      )
      return { d: undefined, trace, errors, alerts, openingTooNarrow: z.openingTooNarrow }
    }
  }
  if (!errors.length) {
    for (const [s, id] of forced) {
      const w = d.sol.find((t) => keyOf(t) === keyOf(s))
      if (!w?.tracks || !hits(w.tracks, d.world.tray).some((t) => t.id === id))
        errors.push(msgText('cable.lockedOpening', modelText(s.line.id)))
    }
    errors.push(...failures(d))
  }
  return { d: errors.length ? undefined : d, trace, errors, alerts }
}
