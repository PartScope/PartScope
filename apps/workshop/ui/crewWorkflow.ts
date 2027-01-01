import type { DeliveryInfo } from './crewTypes.ts'
type Workflow = { workflow?: number }
type StageData = Workflow & { delivery?: DeliveryInfo | null }
type WorkflowTask = { role: string; state: string; attempts: number }
type TaskSet<T> = Workflow & { tasks: Record<string, T> }

// The task list is authoritative. History can still refer to the older roles.
export const steps = [
  { role: 'collect', name: '资料与尺寸', short: '资料', page: 'sources' },
  { role: 'layout', name: '配准与标注', short: '标注', page: 'bom' },
  { role: 'build', name: '公共件建模与预览', short: '建模', page: 'model' },
  { role: 'deliver', name: '复核与交付', short: '交付', page: 'review' },
]
export const fourStep = (p: Workflow) => p.workflow === 4
export const currentTasks = <T extends WorkflowTask>(p: TaskSet<T>) =>
  fourStep(p)
    ? steps.map((s) => p.tasks?.[s.role]).filter((task): task is T => !!task)
    : Object.values(p.tasks || {})
export const preferredRole = (p: TaskSet<WorkflowTask>) =>
  fourStep(p) ? 'build' : p.tasks?.finishModel ? 'finishModel' : 'model'
export function recipients<T extends WorkflowTask>(
  p: TaskSet<T> & { state: string },
  phases: Record<string, { label: string }>,
) {
  const active = ['running', 'queued'].includes(p.state)
  return currentTasks(p).filter(
    (t) =>
      phases[t.role] &&
      (fourStep(p) ||
        (!['identify', 'handoff'].includes(t.role) &&
          (t.attempts ||
            ['done', 'running', 'blocked'].includes(t.state) ||
            (active && t.role === preferredRole(p) && t.state === 'queued')))),
  )
}
export function stepStatus(p: { state: string; ready?: string[] }, t: WorkflowTask | undefined) {
  if (t?.state === 'done') return '已完成'
  if (t?.state === 'blocked') return '待处理'
  if (p.state === 'cancelled') return '已取消'
  if (p.state === 'paused') return '暂停中'
  if (t?.state === 'running') return '进行中'
  return t?.state === 'queued' && p.ready?.includes(t.role) ? '排队中' : '待开始'
}
export const tier = (p: StageData) =>
  p.delivery?.level && ['L1', 'L2', 'L3'].includes(p.delivery.level) ? p.delivery.level : ''
export const hasPreview = (p: StageData) => !!(tier(p) || (fourStep(p) && p.delivery?.hash))
export function needsReview(p: StageData & { state: string }) {
  // A saved review copy stays downloadable while a correction is running.
  // Its earlier status must not send the current job back to human review.
  if (['signed', 'cancelled', 'running', 'queued'].includes(p.state)) return false
  return p.state === 'review' || p.state === 'sample' || !!p.delivery?.reviewRequired
}
export function stageLink(p: StageData & { key: string }, op: string) {
  const d = p.delivery
  const href = op === 'pack' ? d?.download : d?.preview
  return (
    href || (d?.token ? '/api/crew/' + p.key + '/stage-' + op + '?token=' + encodeURIComponent(d.token) : '')
  )
}
export function queueProgress(
  row: Workflow & { count: number; donor?: { total?: number; scope?: string }; prefab?: object },
) {
  if (fourStep(row)) return row.count + ' / 4'
  // Older workflows keep their own steps in the drawer without projecting
  // their checkpoint counts onto the new four-step workflow.
  if (row.donor) return (row.donor.total ?? 0) > 6 ? '合装' : '样板'
  if (row.prefab) return '分件'
  return ''
}
