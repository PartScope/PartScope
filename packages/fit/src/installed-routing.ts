import { hasWireEndpoints } from './wire-state.ts'
import type { BuildConfig, Wire, CableTray, ProposedWire } from './types.ts'
import type { RoutingWorld } from './routes.ts'
// One physical installation feeds both the worker and the synchronous viewer.
import { prepareRibbons } from './pump-ribbon.ts'
import { expandFanChains } from './fan-orientation.ts'
import { serializeFanLines } from './fan-wiring.ts'
import { bracketGap, bracketRoutes, gapId } from './paths/bracket-gap.ts'
import { aperture } from './threading.ts'
import { xpanderAdvice } from './paths/tower-anchors.ts'
import { suggestions as compact } from './paths/sandwich.ts'
import { suggestions as bottom } from './paths/mf-flux.ts'
import { suggestions as wide } from './paths/define.ts'
import { suggestions as upright } from './paths/vertical.ts'
import { suggestions as towers } from './paths/tower.ts'

const providers = [bottom, wide, towers, compact, upright]
const xyz = (p?: number[]) => p?.length === 3 && p.every(Number.isFinite)
export function openings(tray?: CableTray) {
  return [...(tray?.windows || []), ...(tray?.passages || [])]
    .filter((z) => !z.guideOnly && !z.tieSlot && aperture(z, false))
    .map((z) => ({
      id: z.id,
      label: z.label || z.id,
      kind: z.open ? 'edge' : 'window',
      size: z.gate!.size,
      axis: z.axis,
    }))
}
function editable(h: ProposedWire) {
  return (
    h.kind === 'wire' &&
    !h.unavailable &&
    xyz(h.from) &&
    xyz(h.to) &&
    !h.slot?.endsWith('/link') &&
    !h.slot?.endsWith('/bridge')
  )
}
// Use a stable socket/seat key even after the target header changes.
export function assignKeys<T extends ProposedWire>(lines: T[]): (T & Pick<Wire, 'connectionKey'>)[] {
  const seen = new Map<string | undefined, number>()
  return lines.map((h) => {
    if (!editable(h)) return h
    const id = h.adapter || (h.control ? 'hub' : h.slot) || h.id
    const n = (seen.get(id) || 0) + 1
    seen.set(id, n)
    return { ...h, connectionKey: n === 1 ? id : id + ' #' + n }
  })
}
export function planInstallation(input: ProposedWire[], world: RoutingWorld, config: BuildConfig = {}) {
  const chassis = config.chassis
  const issues: string[] = []
  if (world.tray) {
    const gap = bracketGap(world, input.filter(hasWireEndpoints))
    const passages = (world.tray.passages || []).filter((g) => g.id !== gapId)
    if (gap) passages.push(gap)
    if (gap || passages.length !== world.tray.passages?.length) world.tray = { ...world.tray, passages }
  }
  const windows = openings(world.tray)
  const choices = config.routing || {}
  const lines = assignKeys(expandFanChains(input, world))
  const fanLines = serializeFanLines(lines)
  const fanTurns = lines.flatMap((h) => h.fanTurns || [])
  for (const turn of fanTurns) if (turn.reason) issues.push(turn.reason)
  const pins = choices.windows || {}
  for (const [key, id] of Object.entries(pins)) {
    const h = lines.find((h) => h.connectionKey === key)
    if (!h) issues.push(key + ' · 当前配置没有可供指定的引线')
    else if (!windows.some((w) => w.id === id)) issues.push(key + ' · 当前布局没有该穿线孔')
    else h.requiredWindow = id
  }
  const complete = lines.filter(hasWireEndpoints)
  for (const [index, line] of complete.entries()) {
    if (!xyz(line.from) || !xyz(line.to) || line.unavailable) continue
    const state = { line, lines: complete, index, world, chassis, config }
    if (config.freeRoute) {
      delete line.routes
      continue
    }
    const options = providers.flatMap((get) => get(state) || [])
    const viaSlot = bracketRoutes(line, world, options)
    if (options.length || viaSlot.length) line.routes = [...viaSlot, ...options].slice(0, 8)
  }
  world.installed = true
  // Include the cable choice in the serialised scene used by both workers.
  if (config.gpuCable === 'custom') world.gpuCable = 'custom'
  else delete world.gpuCable
  if (config.freeRoute) world.freeRoute = true
  else delete world.freeRoute
  world.chassis = chassis
  return {
    lines: prepareRibbons(lines, world),
    world,
    meta: { fanLines, fanTurns, windows, routingIssues: issues, xpanderAdvice: xpanderAdvice(config, lines) },
  }
}
