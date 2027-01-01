import type {
  Evaluation,
  Inventory,
  ExpansionFit,
  FittedSlot,
  InstallIssue,
  BuildConfig,
} from '@partscope/fit/types'
import { gpuList, reviseGpu } from '@partscope/fit/expansion'
import { replace } from '@partscope/fit/selection'

// Read identity and explicit choices from the saved list. Slot assignments are
// transient, so changing another component must not silently pin a free slot.
export type GpuEditor = ReturnType<typeof gpuEditor>
export type CurrentGpu = NonNullable<GpuEditor['current']>
export function gpuSelections(config: BuildConfig, result: Evaluation) {
  const { gpu, gpus } = result.fit.expansion
  const items = gpuList(config).map(({ key, id, slot }) => ({
    ...gpus?.find((item) => item.key === key),
    key,
    id,
    requested: slot,
  }))
  if (config.gpu)
    items.unshift({
      ...gpu,
      key: 'gpu',
      id: config.gpu,
      requested: config.gpuSlot,
      row: result.rows.gpu,
    })
  return items
}

export function gpuEditor(config: BuildConfig, result: Evaluation, key?: string) {
  const cards = gpuSelections(config, result)
  // The add button edits a draft until a model has actually been picked.
  const adding = key === '+' && cards.length > 0 && cards.length < 16
  const current = adding ? undefined : cards.find((item) => item.key === key) || cards[0]
  const secondary = (adding && !!config.gpu) || (!!current && current.key !== 'gpu')
  return { cards, current, adding, secondary }
}

export function changeGpuModel(index: Inventory, config: BuildConfig, editor: GpuEditor, id: string) {
  const { current, secondary } = editor
  if (!secondary) return replace(config, 'gpu', id, index)
  return reviseGpu(config, current?.key ?? null, id ? { id, slot: current?.requested } : null)
}

export function changeGpuSocket(config: BuildConfig, current: CurrentGpu, slot?: string) {
  if (current.key === 'gpu') return { ...config, gpuSlot: slot }
  return reviseGpu(config, current.key, { id: current.id, slot })
}

// A card may cover neighbouring sockets as well as its own connector.
// Riser openings and motherboard positions can have different indices.
export function gpuAtSlot(expansion: ExpansionFit, socket: FittedSlot, claim?: { key: string }) {
  return [expansion.gpu, ...(expansion.gpus || [])].find(
    (item) => item && !item.reason && (item.socket?.id === socket.id || item.key === claim?.key),
  )
}

export function extraGpuIssue(
  result: Evaluation,
  current: CurrentGpu | undefined,
): Pick<InstallIssue, 'level' | 'label' | 'text' | 'url'> | undefined {
  const extras = result.fit.expansion.gpus
  const item = current ? extras?.find((g) => g.key === current.key) : extras?.at(-1)
  if (!item) return
  const slot = item.socket?.id
  const blocked = item.reason || item.socket?.disabled
  if (blocked || result.unplaced.has(item.assetKey)) {
    // A shared GPU role can report failures for several different cards.
    // A slot-specific diagnostic may describe the blocker more precisely.
    const issue =
      slot &&
      result.issues.find(
        (i) => i.level === 'bad' && i.keys.includes('gpu') && i.label.startsWith(slot + ' · '),
      )
    if (issue) return issue
    const reason = blocked || '未通过机箱或附件安装检查'
    return { level: 'bad', label: reason, text: reason }
  }
  if (slot) return { level: 'note', label: slot, text: item.link || slot }
}
