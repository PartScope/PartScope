import type { Triple } from '@partscope/fit/types'
import type { Insets } from './studio/types.ts'

export interface PowerLink {
  from: string
  to: string
  kind?: string
  label?: string
  grade?: string
}
export interface PowerNode {
  id: string
  parts: string[]
  label?: string
  side?: string
  direction?: Triple
  up?: Triple
  hide?: string[]
  description?: string
  grade?: string
}
export interface PowerStep<N extends PowerNode = PowerNode> {
  node: N
  trail: string[]
  routes: string[][]
  whole: boolean
  parts: string[]
  hide: string[]
  inputs: PowerLink[]
  outputs: PowerLink[]
}
// Show the incoming electrical path even when a converter has several
// outputs. A fan-control loop cannot make traversal recurse indefinitely.
export function powerStep<N extends PowerNode>(
  graph: { nodes: N[]; links: PowerLink[] } | undefined,
  key: string,
  whole = false,
): PowerStep<N> | null {
  if (!graph) return null
  const node = graph.nodes.find((q) => q.id === key)
  if (!node) return null
  const ids = new Set<string>(),
    routes: string[][] = []
  const upstream = (id: string, tail: string[] = []) => {
    if (tail.includes(id) || routes.length >= 24) return
    const incoming = graph.links.filter((link) => link.to === id)
    // Regulation and sensing are not extra power stages. Follow a control
    // signal if it is the sole input, while keeping its signal designation.
    const feed = incoming.filter((link) => link.kind !== 'control')
    const parents = feed.length ? feed : incoming
    const path = [id, ...tail]
    if (!parents.length) routes.push(path)
    else for (const link of parents) upstream(link.from, path)
    ids.add(id)
  }
  upstream(key)
  const trail = [...ids]
  const nodes = whole
    ? trail.map((id) => graph.nodes.find((q) => q.id === id)).filter((part): part is N => part !== undefined)
    : [node]
  const parts = Array.from(new Set(nodes.flatMap((n) => n.parts)))
  const hide = Array.from(new Set(nodes.flatMap((n) => n.hide || []))).filter((id) => !parts.includes(id))
  return {
    node,
    trail,
    routes,
    whole,
    parts,
    hide,
    inputs: graph.links.filter((l) => l.to === key),
    outputs: graph.links.filter((l) => l.from === key),
  }
}
export function powerPose(
  step: PowerStep,
  def: { views: Record<string, { hidden?: string[] }> },
  padding: Insets,
  clay: boolean,
) {
  const { node, parts, hide, whole } = step
  const hidden = new Set([...(def.views.inside?.hidden || []), ...hide])
  for (const id of parts) hidden.delete(id)
  const side = node.side === 'back' ? -1 : 1
  return {
    view: 'inside',
    frame: parts,
    hidden,
    lit: new Set(parts),
    padding,
    clay,
    direction: node.direction || ([0.18, -0.32, side] satisfies Triple),
    up: node.up || ([0, 1, 0] satisfies Triple),
    yaw: side < 0 ? 170 : 0,
    fit: whole ? 1.24 : 1.62,
  }
}
