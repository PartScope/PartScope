import type { Pair } from '@partscope/fit/types'
import { stageGrid } from './stage-grid.ts'

// Package nodes and links are authoritative. Anchors below define only
// the reading order of the functional diagram, never physical coordinates.
import type { PowerLink, PowerNode as BaseNode, PowerStep as Step } from '@partscope/renderer/power-path'
export type { PowerLink }
export interface PowerNode extends BaseNode {
  label: string
}
export interface PowerModel {
  nodes: PowerNode[]
  links: PowerLink[]
  note?: string
}
export type PowerStep = Step<PowerNode>
type SourceNode = Pick<PowerNode, 'id'> & Partial<PowerNode>
export interface DiagramNode extends SourceNode {
  x: number
  y: number
  tone: string
  icon: string
}
export interface DiagramLink extends PowerLink {
  tone?: string
  via?: Pair[]
}
export interface Diagram {
  id: string
  name: string
  nodes: DiagramNode[]
  links: DiagramLink[]
  height?: number
  width?: number
  native?: boolean
  phone?: boolean
  combined?: boolean
}
const standard: Record<string, Pair> = {
  ac: [90, 93],
  filter: [274, 93],
  rectify: [458, 93],
  pfc: [642, 93],
  bulk: [826, 93],
  llc: [1010, 93],
  isolate: [1010, 275],
  sync: [642, 275],
  bus: [458, 275],
  low: [274, 275],
  outputs: [90, 275],
  sb: [90, 452],
  control: [458, 452],
  fan: [835, 452],
}
const anchors: Record<string, Pair[]> = {
  'bus:outputs': [
    [458, 189],
    [90, 189],
  ],
  'bus:fan': [
    [458, 346],
    [835, 346],
  ],
  'sb:control': [
    [90, 522],
    [458, 522],
  ],
  'control:llc': [
    [458, 367],
    [1106, 367],
    [1106, 93],
  ],
}
const secondary = new Set(['outputs', 'low', 'bus', 'sync'])
const functions = new Map([
  ['bridge', 'rectify'],
  ['bridge-llc', 'switch'],
  ['resonance', 'llc'],
  ['magnetic', 'isolate'],
  ['output', 'outputs'],
  ['feedback', 'control'],
  ['pfc-control', 'control'],
])
const symbol = (id: string) => functions.get(id) || id
const tone = (id: string) =>
  secondary.has(symbol(id))
    ? 'secondary'
    : id === 'sb'
      ? 'aux'
      : ['fan', 'control'].includes(symbol(id))
        ? 'signal'
        : 'primary'
export function unitDiagram(power?: { nodes: SourceNode[]; links: PowerLink[] }): Diagram | null {
  if (!power?.nodes?.length) return null
  const native = power.nodes.every((n) => Object.hasOwn(standard, n.id))
  const combined =
    native &&
    !power.nodes.some((n) => n.id === 'rectify') &&
    power.links.some((l) => l.from === 'filter' && l.to === 'pfc')
  const layout: Record<string, Pair> = combined ? { ...standard, pfc: [519, 93], bulk: [764, 93] } : standard
  function waypoints({ from, to }: PowerLink): Pair[] | undefined {
    if (!native) return
    if (to === 'sb' && ['filter', 'rectify', 'bulk', 'pfc'].includes(from))
      return [
        [layout[from]?.[0] ?? 0, 158],
        [182, 158],
        [182, 452],
      ]
    if (from === 'control' && to === 'pfc')
      return [
        [458, 367],
        [741, 367],
        [741, 211],
        [layout.pfc?.[0] ?? 642, 211],
      ]
    return anchors[from + ':' + to]
  }
  const nodes = power.nodes.map((item) => {
    const [x, y] = native ? (layout[item.id] ?? [0, 0]) : [0, 0]
    return { ...item, x, y, tone: tone(item.id), icon: symbol(item.id) }
  })
  const graph: Diagram = {
    id: 'unit',
    name: '整机能量路径',
    native,
    nodes,
    combined,
    height: 554,
    links: power.links.map((l) => ({
      ...l,
      via: waypoints(l),
      tone:
        l.kind === 'control'
          ? 'signal'
          : l.to === 'sb' || l.from === 'sb'
            ? 'aux'
            : l.from === 'bus'
              ? 'secondary'
              : tone(l.to),
    })),
  }
  return native ? graph : stageGrid(graph)
}

export function highlightRoute(graph: Diagram, id: string, whole = true) {
  const ids = new Set([id]),
    links = new Set<DiagramLink>()
  if (!id) return { ids: new Set(graph.nodes.map((n) => n.id)), links: new Set(graph.links) }
  const walk = (cur: string) => {
    const incoming = graph.links.filter((l) => l.to === cur)
    const energy = incoming.filter((l) => l.kind !== 'control')
    for (const link of energy.length ? energy : incoming) {
      links.add(link)
      if (!ids.has(link.from)) {
        ids.add(link.from)
        if (whole) walk(link.from)
      }
    }
  }
  walk(id)
  for (const link of graph.links)
    if (link.from === id) {
      ids.add(link.to)
      links.add(link)
    }
  return { ids, links }
}

export function phoneLayout(graph: Diagram): Diagram {
  if (graph.phone) return graph
  if (graph.id !== 'unit') {
    // Transpose the signal path, but keep the symbols, arrows and labels upright.
    const turn = ([x, y]: Pair): [number, number] => [276 + (y - 224) * 1.33, 62 + (x - 90) * 0.64]
    const nodes = graph.nodes.map((n) => {
      const [x, y] = turn([n.x, n.y])
      return { ...n, x, y }
    })
    return {
      ...graph,
      phone: true,
      width: 552,
      height: 714,
      nodes,
      links: graph.links.map((l) => {
        const a = graph.nodes.find((n) => n.id === l.from),
          b = graph.nodes.find((n) => n.id === l.to)
        return { ...l, via: a && b ? turnsFor(graph, l, a, b).map(turn) : [] }
      }),
    }
  }
  if (!graph.native) return stageGrid(graph, true)
  const locations: Record<string, Pair> & { pfc: Pair; bulk: Pair } = {
    ac: [90, 62],
    filter: [274, 62],
    rectify: [458, 62],
    pfc: [458, 204],
    bulk: [274, 204],
    llc: [90, 204],
    isolate: [90, 346],
    sync: [274, 346],
    bus: [458, 346],
    low: [458, 488],
    outputs: [274, 488],
    sb: [90, 488],
    control: [90, 630],
    fan: [350, 630],
  }
  if (graph.combined) {
    locations.pfc = [458, 62]
    locations.bulk = [458, 204]
  }
  const turns: Record<string, Pair[]> = {
    'filter:sb': [
      [274, 132],
      [182, 132],
      [182, 417],
      [90, 417],
    ],
    'rectify:sb': [
      [458, 132],
      [182, 132],
      [182, 417],
      [90, 417],
    ],
    'pfc:sb': [
      [458, 275],
      [182, 275],
      [182, 417],
      [90, 417],
    ],
    'control:pfc': [
      [5, 630],
      [5, 149],
      [locations.pfc[0], 149],
    ],
    'bus:fan': [
      [545, 346],
      [545, 630],
    ],
    'bulk:sb': [
      [locations.bulk[0], 275],
      [182, 275],
      [182, 417],
      [90, 417],
    ],
    'bus:outputs': [
      [458, 418],
      [274, 418],
    ],
    'control:llc': [
      [5, 630],
      [5, 204],
    ],
  }
  return {
    ...graph,
    native: false,
    phone: true,
    width: 552,
    height: 700,
    nodes: graph.nodes.map((n) => ({ ...n, x: locations[n.id]?.[0] ?? n.x, y: locations[n.id]?.[1] ?? n.y })),
    links: graph.links.map((l) => ({ ...l, via: turns[l.from + ':' + l.to] })),
  }
}
export function routePath(graph: Diagram, link: DiagramLink) {
  const a = graph.nodes.find((n) => n.id === link.from),
    b = graph.nodes.find((n) => n.id === link.to)
  if (!a || !b) return ''
  const via = turnsFor(graph, link, a, b)
  const start: Pair = via[0] || [b.x, b.y],
    end: Pair = via.at(-1) || [a.x, a.y]
  const edge = (n: DiagramNode, [x, y]: Pair, gap = 0): Pair => [
    n.x + Math.sign(x - n.x) * (73 + gap),
    n.y + Math.sign(y - n.y) * (43 + gap),
  ]
  if (a.x === b.x && a.y === b.y) return ''
  const points = [edge(a, start), ...via, edge(b, end, 4)]
  return points.map(([x, y]: [number, number], i) => (i ? 'L' : 'M') + x + ' ' + y).join(' ')
}
function turnsFor(graph: Diagram, link: DiagramLink, a: DiagramNode, b: DiagramNode): Pair[] {
  if (graph.phone && link.via) return link.via
  let via = link.via
  if (graph.id === 'dcdc' && a.id === 'plus' && b.id === 'r12') via = [[a.x, b.y]]
  if (graph.id === 'psfb' && ['l', 'r'].includes(a.id) && b.id === 'xf') via = [[b.x, a.y]]
  if (graph.id === 'clamp' && a.id === 'clamp') via = [[b.x, a.y]]
  if (graph.id === 'clamp' && b.id === 'clamp') via = [[a.x, b.y]]
  if (!via) {
    if (a.x === b.x || a.y === b.y) via = []
    else {
      // Extend stems from the source for splits, and end at a common
      // input for merges. Branches remain separate until the junction.
      const dx = b.x - a.x,
        dy = b.y - a.y
      const middle = a.x + dx / 2
      if (Math.abs(dx) >= 176)
        via = [
          [middle, a.y],
          [middle, b.y],
        ]
      else if (Math.abs(dx) > 80 && Math.abs(dy) >= 110) via = [[a.x, b.y]]
      else
        via = [
          [a.x, a.y + dy / 2],
          [b.x, a.y + dy / 2],
        ]
    }
  }
  return via
}
export const related: Record<string, string[]> = {
  ac: ['passive', 'boost'],
  filter: ['boost', 'inter'],
  rectify: ['boost', 'bridgeless', 'totem'],
  pfc: ['boost', 'inter', 'bridgeless', 'totem'],
  bulk: ['boost', 'inter'],
  llc: ['full', 'half', 'psfb'],
  isolate: ['full', 'half', 'two', 'clamp'],
  sync: ['dcdc', 'group'],
  bus: ['dcdc', 'vo'],
  low: ['dcdc', 'mag'],
  outputs: ['dcdc', 'vo'],
  sb: ['fly', 'vo'],
}
// Sort the reading suggestions by the model's own labels. A lesson never
// changes which stages appear on the product or supplies missing coordinates.
export function examplesFor(nodes: SourceNode[], part: string) {
  const choices = related[part === 'bridge-llc' ? 'llc' : symbol(part)] || []
  const label = nodes.find((n) => n.id === part)?.label || ''
  const labels: [RegExp, string][] = [
    [/图腾柱|totem/i, 'totem'],
    [/移相|PSFB/i, 'psfb'],
    [/半桥|half.bridge/i, 'half'],
    [/全桥|full.bridge/i, 'full'],
    [/主动整流|无桥/, 'bridgeless'],
    [/交错/, 'inter'],
  ]
  const match = labels.find(([re]) => re.test(label))?.[1]
  return match && choices.includes(match) ? [match, ...choices.filter((id) => id !== match)] : choices
}
