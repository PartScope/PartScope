import type { BoardProfile, ActiveEdge, BoardSession } from '@partscope/fit/types'
// A SlimSAS socket is a connector, not a speed. Keep the route, current
// protocol and physical connector identity independent. In SATA mode, each
// outgoing port still needs its own wire, but consumes no PCIe lanes.
export function slimKeys(def: BoardProfile) {
  return (def?.routes?.slim || []).filter((k) => def.edges[k]?.part && def.wires[k]?.length)
}
export function signalWidth(def: BoardProfile, edge: ActiveEdge) {
  if (!edge || edge.off) return 0
  if (edge.speed === 'SATA') {
    const run = def.wires[edge.key]?.find(
      (w) => !w.pcie && (w.width === undefined || w.width === edge.lanes) && (!w.speed || w.speed === 'SATA'),
    )
    return run?.paths.length || 1
  }
  return edge.lanes || 0
}
export const connectorName = (edge: ActiveEdge) => edge.title.split(' · ')[0]
export function portCaption(def: BoardProfile, edge: ActiveEdge) {
  if (edge.off) return '空置'
  if (edge.speed === 'SATA') return 'SATA ×' + signalWidth(def, edge)
  return edge.lanes ? '×' + edge.lanes : edge.sub
}
export function slimBank(s: BoardSession) {
  const { def, edges } = s
  const keys = slimKeys(def)
  if (!keys.length) return null
  const ports = keys.map((k) => edges[k]!)
  const dual = keys.filter((k) =>
    def.controls.some((c) => c.key === k && c.options.some(([v]) => v === 'sata')),
  )
  const outgoing = ports.filter((e) => !e.off)
  const pci = outgoing.reduce((n, e) => n + (e.lanes || 0), 0)
  const sata = outgoing.filter((e) => e.speed === 'SATA').reduce((n, e) => n + signalWidth(def, e), 0)
  const empty = ports.length - outgoing.length
  const summary = [
    pci ? 'PCIe ×' + pci : '',
    sata ? 'SATA ' + sata + ' 路' : '',
    empty ? '空置 ' + empty + ' 口' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const source = def.references?.find(([title]) => /框图|block diagram/i.test(title))
  const description =
    (dual.length
      ? dual.map((k) => connectorName(edges[k]!)).join('、') +
        ' 可独立切换 PCIe 或 SATA，其他接口仅支持 PCIe。'
      : '') + '接口编号与端口组以厂商框图为准。'
  return { keys, ports, dual, pci, sata, empty, summary, description, source }
}
export function expansionKeys(def: BoardProfile, keys: string[]) {
  const storage = new Set([...keys, ...def.drives.map((d) => d.key)])
  const root = def.hubs[0]!.key
  return (def.routes.cpu || []).filter(
    (k) =>
      def.edges[k]?.parent === root &&
      (storage.has(k) || ['peg', 'peg2', 'pcie'].includes(def.edges[k].trace)),
  )
}
