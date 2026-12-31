// SPDX-License-Identifier: AGPL-3.0-only
import type { WireRow, RouteReport } from './route-summary.ts'
import type { WiringFailure } from './wiring-text.ts'
type Wiring = {
  targets?: Record<string, string>
  headers?: Record<string, string>
  rpm?: Record<string, string>
  turns?: Record<string, number>
  windows?: Record<string, string>
}
type FanPlan = { groups: readonly { id: string; direct?: boolean; members: readonly { slot: string }[] }[] }
type Trial = RouteReport<{ routing?: Wiring }> & {
  routingIssues?: readonly string[]
  fanTurns?: readonly { slot: string; quarter: number; reason?: string }[]
}
// Keep the editor's transient choices separate from undo history, URLs and autosave.
const fields = ['targets', 'headers', 'rpm', 'turns', 'windows'] as const
export function choiceCount(routing?: Wiring) {
  return fields.reduce((n, k) => n + Object.keys(routing?.[k] || {}).length, 0)
}
export function sameWiring(a?: Wiring, b?: Wiring) {
  return (
    choiceCount(a) === choiceCount(b) &&
    fields.every((k) =>
      Object.entries<string | number>(a?.[k] ?? {}).every(([id, value]) => b?.[k]?.[id] === value),
    )
  )
}
export function setChoice(
  routing: Wiring | undefined,
  field: 'turns',
  id: string,
  value: number | '' | null | undefined,
): Wiring
export function setChoice(
  routing: Wiring | undefined,
  field: Exclude<keyof Wiring, 'turns'>,
  id: string,
  value: string | null | undefined,
): Wiring
export function setChoice(
  routing: Wiring | undefined,
  field: keyof Wiring,
  id: string,
  value: string | number | null | undefined,
): Wiring {
  const next = { ...routing }
  function update<T extends number | string>(old: Record<string, T> | undefined, val: T | null | undefined) {
    const choices = { ...old }
    if (val == null || val === '') delete choices[id]
    else choices[id] = val // 0° is an explicit choice.
    return Object.keys(choices).length ? choices : undefined
  }
  if (value === '') value = null
  if (field === 'turns') {
    if (value != null && typeof value !== 'number') throw TypeError('Expected a fan rotation')
    next.turns = update(next.turns, value)
  } else {
    if (value != null && typeof value !== 'string') throw TypeError('Expected a connection ID')
    next[field] = update(next[field], value)
  }
  if (!next[field]) delete next[field]
  return next
}
// Dropping the last member removes that adapter's return cable. Do not keep
// an invisible header, RPM source or opening reservation on a deleted group.
export function reconcileGroups(routing: Wiring, previous: FanPlan, current: FanPlan) {
  let next = routing
  for (const group of previous.groups) {
    const changed = current.groups.find((g) => g.id === group.id)
    if (!changed) {
      for (const field of ['rpm', 'headers', 'windows'] as const) {
        // A former direct lead can still have a valid opening on its fan end.
        if (field === 'windows' && group.direct) continue
        next = setChoice(next, field, group.id, null)
      }
    } else if (next.rpm?.[group.id] && !changed.members.some((f) => f.slot === next.rpm?.[group.id])) {
      next = setChoice(next, 'rpm', group.id, null)
    }
  }
  return next
}
export function readyWiring<Config extends object>(
  report: RouteReport<Config> | undefined | null,
  config: Config,
) {
  return !!report && report.config === config && !report.error && !report.waiting?.length && !report.routing
}
function wireId(row: WireRow) {
  return row.connectionKey || [row.family, row.slot, row.name].join('/')
}
// Compare with the actual baseline. An existing, unrelated unresolved endpoint
// must not prevent adjusting another line. Requested constraints still have to
// be present and satisfied in the new trace, even on a previously failed line.
export function wiringFailures(previous: Trial, report: Trial, choices?: Wiring) {
  if (report.error) return [{ code: 'error', detail: String(report.error) }]
  const failures: WiringFailure[] = (report.routingIssues || []).map((detail) => ({ code: 'issue', detail }))
  if (!choiceCount(choices)) return failures // Reset must allow inspecting any failed automatic routes.
  const old = new Set((previous.wires || []).filter((row) => !row.ok).map(wireId))
  const before = previous.config?.routing || {},
    verified = new Set<string>()
  for (const row of report.wires || []) {
    const id = row.connectionKey
    const pinned = id && choices?.windows?.[id]
    const involved = [id, row.slot, ...(row.slots || [])].filter((key): key is string => !!key)
    const changed = fields.some((field) =>
      involved.some((key) => choices?.[field]?.[key] !== before[field]?.[key]),
    )
    if (id) verified.add(id)
    if (!row.ok && (!old.has(wireId(row)) || changed || pinned)) {
      failures.push({ code: row.unassessed ? 'unchecked' : 'failed', row, detail: row.reason })
    } else if (pinned && !row.through?.some((p) => p.id === pinned)) {
      failures.push({ code: 'opening', row, id: pinned })
    }
  }
  for (const key of Object.keys(choices?.windows || {})) {
    if (!verified.has(key)) failures.push({ code: 'missing', id: key })
  }
  for (const [slot, quarter] of Object.entries<number>(choices?.turns ?? {})) {
    const turn = report.fanTurns?.find((entry) => entry.slot === slot)
    if (turn?.quarter !== quarter) failures.push({ code: 'angle', id: slot, detail: turn?.reason })
  }
  return failures
}
