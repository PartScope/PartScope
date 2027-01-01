import type { Pair } from '@partscope/fit/types'
import type { Diagram, DiagramLink, DiagramNode } from './routes.ts'
// The catalogue can split a stage into several nodes. Keep their identities
// and numbering. Only the visual grid follows the main conversion path.
type Path = { cell: number; step: number; cost: number; prev: Path | null }
export function stageGrid(graph: Diagram, phone = false): Diagram {
  const columns = phone ? 3 : 6
  const main = (n: DiagramNode) => n.tone === 'primary' || n.tone === 'secondary'
  const order = [...graph.nodes.filter(main), ...graph.nodes.filter((n) => !main(n))]
  const rows = Math.ceil(order.length / columns)
  const stride = 2 * columns + 1
  const cells = new Map<string, number>()
  const coords = (k: number): [number, number] => [9 + (k % stride) * 92, 9 + Math.floor(k / stride) * 73]
  for (const [i, node] of order.entries()) {
    const row = Math.floor(i / columns)
    const width = Math.min(order.length - row * columns, columns)
    const col = Math.round(((i % columns) * (columns - 1)) / Math.max(1, width - 1))
    cells.set(node.id, (row * 2 + 1) * stride + 1 + 2 * (row % 2 ? columns - col - 1 : col))
  }
  const occupied = new Set(cells.values())
  const lanes = new Map<string, number>()
  const trace = (link: DiagramLink): Pair[] => {
    const start = cells.get(link.from),
      end = cells.get(link.to)
    if (start == null || end == null || start === end) return []
    // Odd cells hold components. The even rows and columns leave space
    // for bends, including a return lane around the perimeter.
    const queue: Path[] = [{ cell: start, step: 0, cost: 0, prev: null }]
    const seen = new Set<string>()
    while (queue.length) {
      queue.sort((a, b) => b.cost - a.cost)
      const path = queue.pop()
      if (!path) break
      const { cell, step, cost } = path
      if (cell === end) {
        const via: Pair[] = []
        for (let cur = path; cur.prev; cur = cur.prev) {
          const a = cur.prev.cell,
            b = cur.cell
          lanes.set(a + '/' + b, 1)
          if (cur.prev.step && cur.prev.step !== cur.step) via.push(coords(a))
        }
        return via.reverse()
      }
      const key = cell + '/' + step
      if (seen.has(key)) continue
      seen.add(key)
      for (const next of [1, -1, stride, -stride]) {
        const dest: number = cell + next
        if (next === -step || dest < 0 || dest >= stride * (2 * rows + 1)) continue
        if (Math.abs((dest % stride) - (cell % stride)) > 1) continue
        if (occupied.has(dest) && dest !== end) continue
        const penalty = lanes.has(dest + '/' + cell) ? 16 : lanes.has(cell + '/' + dest) ? 5 : 0
        queue.push({
          cell: dest,
          step: next,
          cost: cost + 1 + penalty + (step && step !== next ? 2 : 0),
          prev: path,
        })
      }
    }
    return []
  }
  // Reserve short power runs before tracing secondary branches and feedback.
  const priority = (link: DiagramLink) => {
    const [x, y] = coords(cells.get(link.from) ?? 0),
      [u, v] = coords(cells.get(link.to) ?? 0)
    return (link.kind === 'control' ? 1e5 : 0) + Math.abs(x - u) + Math.abs(y - v)
  }
  const paths = new Map([...graph.links].sort((a, b) => priority(a) - priority(b)).map((l) => [l, trace(l)]))
  const nodes = graph.nodes.map((n) => {
    const [x, y] = coords(cells.get(n.id) ?? 0)
    return { ...n, x, y }
  })
  return {
    ...graph,
    phone,
    width: columns * 184 + 18,
    height: rows * 146 + 18,
    nodes,
    links: graph.links.map((l) => ({ ...l, via: paths.get(l) })),
  }
}
