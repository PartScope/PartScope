import type { BuildConfig, HardwareRole, PrimaryRole } from '@partscope/fit/types'
import { roles as primaryRoles } from '@partscope/fit/inventory'
import { msgText } from '@partscope/i18n'
export type WireRow = {
  kind?: string
  header?: string
  id?: string
  ok?: boolean
  unassessed?: boolean
  connectionKey?: string
  name?: string
  reason?: string
  family?: string
  slot?: string
  slots?: readonly string[]
  through?: readonly { id?: string }[]
}
export type RouteReport<Config extends object, Row extends WireRow = WireRow> = {
  config: Config
  error?: string
  waiting?: readonly unknown[]
  routing?: boolean
  wires?: readonly Row[]
  hoses?: readonly Row[]
}
type PlacementResult = {
  unplaced?: Iterable<string>
  rows?: Partial<Record<HardwareRole, object>>
  fit?: {
    fanSet?: readonly { blocked?: boolean; row?: object }[]
    rotors?: readonly { reason?: string; owner: string }[]
  }
}
// The solver can rule out a route, or lack enough connector information to
// check it. Keep these states distinct on the canvas, list and detail tabs.
export function routeStatus<Config extends object, Row extends WireRow = WireRow>(
  report: RouteReport<Config, Row> | null | undefined,
  config: Config,
) {
  const current = !!report && report.config === config
  const error = current ? report.error : undefined
  const waiting = !current || !!report.waiting?.length || !!report.routing
  const rows = waiting || error ? [] : [...(report.hoses || []), ...(report.wires || [])]
  const issues = rows.filter((row) => !row.ok)
  const pending = issues.filter((l) => l.unassessed).length
  const disconnected = issues.length - pending
  const connected = rows.length - issues.length
  const summary = [
    disconnected && msgText('phrases.disconnected', disconnected),
    pending && msgText('phrases.toVerify2', pending),
  ]
    .filter(Boolean)
    .join(' · ')
  return { rows, waiting, error, issues, pending, disconnected, connected, summary }
}
export const routesFor = <Config extends object, Row extends WireRow = WireRow>(
  report: RouteReport<Config, Row> | null | undefined,
  config: Config,
) => routeStatus(report, config).rows

// A cable result only knows about endpoints that made it into the installed
// scene. One unresolved seat can disappear even when its sibling is valid.
const primary = (key: string): key is PrimaryRole => primaryRoles.some((role) => role === key)
export function wiringGaps(result: PlacementResult, config: BuildConfig, roles: readonly string[]) {
  const gaps = new Set([...(result.unplaced || [])].filter((key) => roles.includes(key)))
  for (const key of roles) if (primary(key) && config[key] && !result.rows?.[key]) gaps.add(key)
  for (const fan of result.fit?.fanSet || []) if (fan.blocked || !fan.row) gaps.add('fan')
  for (const swap of result.fit?.rotors || []) if (swap.reason) gaps.add(swap.owner)
  return [...gaps]
}
