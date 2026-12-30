// One physical installation feeds both the worker and the synchronous viewer.
import { expandFanChains } from './fan-orientation.js'
import { serializeFanLines } from './fan-wiring.js'
import { aperture } from './threading.js'
import { xpanderAdvice } from './paths/tower-anchors.js'
import { suggestions as compact } from './paths/sandwich.js'
import { suggestions as bottom } from './paths/mf-flux.js'
import { suggestions as wide } from './paths/define.js'
import { suggestions as upright } from './paths/vertical.js'
import { suggestions as towers } from './paths/tower.js'

const providers = [bottom, wide, towers, compact, upright]
const xyz = (p) => p?.length === 3 && p.every(Number.isFinite)
export function openings(tray) {
  return [...(tray?.windows || []), ...(tray?.passages || [])]
    .filter((z) => !z.guideOnly && !z.tieSlot && aperture(z, false))
    .map((z) => ({
      id: z.id,
      label: z.label || z.id,
      kind: z.open ? 'edge' : 'window',
      size: z.gate.size,
      axis: z.axis,
    }))
}
function editable(h) {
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
export function assignKeys(lines) {
  const seen = new Map()
  return lines.map((h) => {
    if (!editable(h)) return h
    const id = h.adapter || (h.control ? 'hub' : h.slot) || h.id
    const n = (seen.get(id) || 0) + 1
    seen.set(id, n)
    return { ...h, connectionKey: n === 1 ? id : id + ' #' + n }
  })
}
// The gap exists only beside a populated coplanar slot. A riser or a
// header on the other side of the card cannot inherit this opening.
function bracketOpening(world, input) {
  const tray = world.tray
  const audio = input.find((h) => h.family === 'audio' && xyz(h.to) && xyz(h.from) && h.toAxis?.[2] > 0.5)
  if (!tray || !audio || tray.passages?.some((g) => g.id === 'pcie-bracket-gap')) return
  const boxes = world.obstacles || []
  const board = boxes.find((q) => q.label === '主板')
  const card = boxes.filter(
    (q) =>
      q.host === 'gpu' &&
      q.max[1] < audio.to[1] &&
      q.max[2] > 0 &&
      q.max[2] - q.min[2] > 80 &&
      q.max[0] - q.min[0] > audio.radius * 4,
  )
  if (!board || !card.length) return
  const cap = Math.max(...card.map((q) => q.max[1])),
    low = Math.min(...card.map((q) => q.min[1]))
  const slot = boxes
    .filter(
      (q) =>
        /PCIe/i.test(q.label) &&
        q.max[0] - q.min[0] > 75 &&
        q.min[1] < cap &&
        q.max[1] > low &&
        q.max[2] > board.max[2],
    )
    .sort((a, b) => b.max[2] - a.max[2])[0]
  if (!slot || audio.to[0] > slot.min[0] + audio.radius || audio.from[1] >= cap) return
  const wall = Math.min(...card.map((q) => q.min[0])),
    edge = Math.min(...card.map((q) => q.min[2])),
    pcb = board.max[2]
  if (slot.min[0] - wall < 2 * audio.radius || edge - pcb < 2 * audio.radius || cap - low < 9) return
  const at = [(slot.min[0] + wall) / 2, cap - 6.5, (edge + pcb) / 2],
    size = [slot.min[0] - wall, 4, edge - pcb]
  const g = {
    id: 'pcie-bracket-gap',
    axis: 1,
    label: 'PCIe 插槽与挡板之间',
    owner: 'gpu',
    open: true,
    at,
    size,
    gate: { at, size },
  }
  world.tray = { ...tray, passages: [...(tray.passages || []), g] }
}
export function planInstallation(input, world, config = {}) {
  const chassis = config.chassis
  const issues = []
  bracketOpening(world, input)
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
  for (const [index, line] of lines.entries()) {
    if (!xyz(line.from) || !xyz(line.to) || line.unavailable) continue
    const state = { line, lines, index, world, chassis, config }
    if (config.freeRoute) {
      delete line.routes
      continue
    }
    const options = providers.flatMap((get) => get(state) || [])
    if (options.length) line.routes = options.slice(0, 8)
  }
  world.installed = true
  // Include the cable choice in the serialised scene used by both workers.
  if (config.gpuCable === 'custom') world.gpuCable = 'custom'
  else delete world.gpuCable
  if (config.freeRoute) world.freeRoute = true
  else delete world.freeRoute
  world.chassis = chassis
  return {
    lines,
    world,
    meta: { fanLines, fanTurns, windows, routingIssues: issues, xpanderAdvice: xpanderAdvice(config, lines) },
  }
}
