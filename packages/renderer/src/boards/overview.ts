import type { BoardSession, ActiveEdge } from '@partscope/fit/types'
// BoardUX profiles can supply editorial copy. When absent, report active
// endpoint widths only. A shared upstream link isn't an extra device lane.
import { slimKeys, expansionKeys } from './connector-view.ts'
export function cpuOverview({ def, mode, edges }: BoardSession) {
  const root = def.hubs[0]?.key || 'cpu'
  const active = Object.values(edges).filter(
    (e): e is ActiveEdge & { lanes: number } =>
      e.parent === root &&
      !e.off &&
      Number.isInteger(e.lanes) &&
      e.lanes != null &&
      e.lanes > 0 &&
      /^(G[1-9]|PCI)$/.test(e.speed),
  )
  const bars = active.map((e): [string, number] => [e.key, e.lanes])
  const total = active.reduce((n, e) => n + e.lanes, 0)
  const platform = def.controls
    .find((c) => c.key === 'platform')
    ?.options.find(([value]) => value === mode.when.platform)?.[1]
  const name = platform || def.platform
  const note = active.map((e) => e.title + ' ×' + e.lanes).join('、')
  const gen = {
    cpu: name,
    line: total ? '直连 PCIe ×' + total : '直连设备',
    caption: def.hubs.length > 1 ? '不含芯片组上行' : 'SoC 直连设备',
    bars,
    note: note ? '当前处理器直连 ' + note + '。' : def.notes?.cpu || '选择设备查看上行链路。',
  }
  const given = mode.summary
  if (!given) return gen
  const keys = slimKeys(def),
    shown = keys.length ? new Set(expansionKeys(def, keys)) : null
  return {
    ...gen,
    ...given,
    bars: Array.isArray(given.bars) ? given.bars : shown ? bars.filter(([k]) => shown.has(k)) : bars,
  }
}
export function slotInfo({ edges, def }: BoardSession) {
  const { peg, peg2, lower } = edges
  if (!peg || peg.off) return '主槽已停用。'
  if (!peg2 && !lower) return '主槽 ×' + peg.lanes + '。'
  const other = peg2?.off ? (lower?.part === peg2.part && !lower.off ? lower : null) : peg2
  const status = other
    ? '第二槽' +
      (other.parent === def.hubs[0]?.key ? '由 CPU 提供' : '由芯片组提供') +
      ' ×' +
      other.lanes +
      '。'
    : '第二条长槽停用。'
  return '主槽 ×' + peg.lanes + '，' + status
}
