// SPDX-License-Identifier: AGPL-3.0-only
import type { TrialReport, SplitterOption } from './types.ts'
import type { BuildConfig, RoutingSettings } from '@partscope/fit/types'
import type { WireRow } from './route-summary.ts'
import { fanWiringState } from '@partscope/fit/fan-wiring'
import { sanitize } from '@partscope/fit/selection'
import { sameWiring, setChoice, readyWiring, wiringFailures } from './wiring-draft.ts'

// Only propose an extra part when it resolves an actual header shortage.
// Treat a rail of daisy-chained fans as one lead. Never steal hub members,
// manual assignments or a partly populated splitter from the build.
export function splitterTrials(config: BuildConfig, report: TrialReport) {
  if (!readyWiring(report, config) || report.routingIssues?.length) return []
  const routing = config.routing
  const plan = fanWiringState(report.fanLines, routing)
  if (!plan.errors.length) return []
  const automatic = plan.groups.filter(
    (g) =>
      g.direct &&
      !g.locked &&
      g.members[0] &&
      !g.members[0].explicit &&
      !g.members[0].problem &&
      !routing?.headers?.[g.id] &&
      !routing?.rpm?.[g.id],
  )
  const failed = automatic.filter((g) => g.error && !g.header)
  if (failed.length !== 1 || !failed[0]) return []
  const lost = failed[0]
  if (!lost.members[0]) return []
  const id = ['A', 'B', 'C'].find(
    (k) =>
      !plan.groups.some((g) => g.id === k) &&
      !Object.values(routing?.targets || {}).includes(k) &&
      !routing?.headers?.[k] &&
      !routing?.rpm?.[k] &&
      !routing?.windows?.[k],
  )
  if (!id) return []
  const options: SplitterOption[] = []
  for (const partner of automatic) {
    if (
      !partner.members[0] ||
      !partner.header ||
      partner.error ||
      partner.members[0].pins !== lost.members[0].pins
    )
      continue
    const slots = [partner.id, lost.id]
    const choices = slots.reduce<RoutingSettings | undefined>(
      (v, slot) => setChoice(v, 'targets', slot, id),
      routing,
    )
    const candidate = sanitize({ ...config, routing: choices }, config)
    if (!sameWiring(candidate.routing, choices)) continue
    const next = fanWiringState(report.fanLines, candidate.routing)
    const group = next.groups.find((g) => g.id === id && g.split)
    if (next.errors.length || !group?.header || group.members.length !== 2) continue
    const unknown = !group.capacity || group.members.some((f) => !((f.amps ?? 0) > 0))
    options.push({ kind: 'splitter', candidate, group, unknown })
  }
  return options
    .sort((a, b) => Number(a.unknown) - Number(b.unknown) || (a.group.amps ?? 0) - (b.group.amps ?? 0))
    .slice(0, 6)
}

// The two former direct leads remain. The upstream trunk is the only
// extra connection. A missing header in the original may lack a key.
function keys(rows: readonly WireRow[] | undefined) {
  return (rows || [])
    .map((r) =>
      JSON.stringify([r.kind, r.family, r.slot || r.connectionKey || r.name, [...(r.slots || [])].sort()]),
    )
    .sort()
}
export function completeSplitterTrial(before: TrialReport, after: TrialReport, option: SplitterOption) {
  const { candidate, group } = option
  if (!readyWiring(after, candidate) || after.screws?.checks?.some((c) => c.basis === 'contact')) return false
  if (wiringFailures(before, after, candidate.routing).length) return false
  const wires = after.wires || [],
    trunk = wires.find((w) => w.slot === 'adapter/' + group.id)
  if (!trunk || trunk.header !== group.header || trunk.connectionKey !== group.id) return false
  if (!group.members.every((f) => wires.some((w) => w.slot === f.slot && w.family === 'pwm'))) return false
  if ([...wires, ...(after.hoses || [])].some((r) => !r.ok || r.unassessed)) return false
  return (['wires', 'hoses'] as const).every((k) => {
    const needed = keys(before[k]),
      actual = keys(after[k]?.filter((w) => w !== trunk))
    return needed.length === actual.length && needed.every((s, i) => s === actual[i])
  })
}
