import { msgText } from '@partscope/i18n'
export type WireRow = {
  id?: string
  ok?: boolean
  unassessed?: boolean
  connectionKey?: string
  name?: string
  reason?: string
  family?: string
  slot?: string
  slots?: readonly string[]
  through?: readonly { id: string }[]
}
export type RouteReport<Config extends object> = {
  config: Config
  error?: string
  waiting?: readonly unknown[]
  routing?: boolean
  wires?: readonly WireRow[]
  hoses?: readonly WireRow[]
}
type PlacementResult = {
  unplaced?: Iterable<string>
  rows?: Record<string, unknown>
  fit?: {
    fanSet?: readonly { blocked?: boolean; row?: object }[]
    rotors?: readonly { reason?: string; owner: string }[]
  }
}
// The solver can rule out a route, or lack enough connector information to
// check it. Keep these states distinct on the canvas, list and detail tabs.
export function routeStatus<Config extends object>(
  report: RouteReport<Config> | null | undefined,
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
export const routesFor = <Config extends object>(
  report: RouteReport<Config> | null | undefined,
  config: Config,
) => routeStatus(report, config).rows

// A cable result only knows about endpoints that made it into the installed
// scene. One unresolved seat can disappear even when its sibling is valid.
export function wiringGaps(
  result: PlacementResult,
  config: Readonly<Record<string, unknown>>,
  roles: readonly string[],
) {
  const gaps = new Set([...(result.unplaced || [])].filter((key) => roles.includes(key)))
  for (const key of roles) if (config[key] && !result.rows?.[key]) gaps.add(key)
  for (const fan of result.fit?.fanSet || []) if (fan.blocked || !fan.row) gaps.add('fan')
  for (const swap of result.fit?.rotors || []) if (swap.reason) gaps.add(swap.owner)
  return [...gaps]
}
