// Chat records are immutable events. Whether an event still asks for action
// is derived from the matching step, not the job's general activity.
export function failureStatus(
  order: {
    workflow?: number
    state: string
    tasks: Record<string, { state: string; started?: string; finished?: string | null }>
  },
  e: { kind: string; at?: string; role?: string; legacyRole?: string },
) {
  const task = e.role ? order.tasks?.[e.role] : undefined
  if (
    order.workflow === 4 &&
    (e.legacyRole || (e.role && !task)) &&
    ['issue', 'rework', 'blocked'].includes(e.kind)
  )
    return { label: '历史记录', past: true }
  if (e.kind === 'rework') return { label: '已退回', alert: task?.state === 'blocked' }
  if (e.kind === 'investigationError') return { label: '当次取证未完成', alert: false }
  if (e.kind === 'issue') {
    const later = e.at && task?.started && task.started > e.at
    if (later || (task && task.state !== 'blocked')) {
      if (later && task.state === 'running')
        return { label: '已重试 · 进行中', past: true, since: task.started }
      if (later && task.state === 'done')
        return { label: '重试后已完成', past: true, since: task.finished || task.started }
      if (task?.state === 'queued') return { label: '已重新排队', past: true }
      return { label: '此前记录', past: true }
    }
    if (order.state === 'cancelled' || order.state === 'signed' || order.state === 'review')
      return { label: '此前记录', past: true }
    return { label: '待处理', alert: true }
  }
  if (e.kind === 'blocked') {
    const later = Object.values(order.tasks || {}).some((t) => t.started && e.at && t.started > e.at)
    if (later || order.state !== 'blocked') return { label: '此前暂停', past: true }
    return { label: '待处理', alert: true }
  }
  return {}
}
export function mergeAlerts<T extends { seq?: number; at: string; kind: string; text?: string }>(items: T[]) {
  // A single failed task produces both an issue and the queue's summary.
  // Keep the detailed issue visible, including across timeline page joins.
  const rows: T[] = []
  for (const e of items) {
    const prev = rows.at(-1)
    if (
      e.kind === 'blocked' &&
      prev?.kind === 'issue' &&
      e.seq != null &&
      prev.seq != null &&
      e.seq > prev.seq &&
      Date.parse(e.at) - Date.parse(prev.at) < 5000
    ) {
      const reason = e.text?.split(' · ').slice(1).join(' · ').trim()
      if (reason && prev.text?.includes(reason)) continue
    }
    rows.push(e)
  }
  return rows
}
