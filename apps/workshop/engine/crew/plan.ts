import type { CrewTask, Order, Feedback } from './types.ts'
import { need } from '../util.ts'
// Dependencies are data. A role can never mark a successor complete.
// Only these four steps are scheduled. Earlier role names are retained for
// reading saved orders, opening old photos and routing in-flight feedback.
export const blueprint: [string, string, string, string[]][] = [
  ['collect', '资料与尺寸', '确认型号，归档资料，核对规格及三维尺寸', []],
  ['layout', '配准与标注', '在可用实拍上配准，标注零件、安装孔与禁区', ['collect']],
  ['build', '公共件建模与预览', '检索公共件，装配实物，增量输出可操作的 GLB', ['layout']],
  ['deliver', '复核与交付', '核对实拍和模型，交付可用版本与未核实项', ['build']],
]
export const fourRoles = blueprint.map((v) => v[0])
export const roles = fourRoles
const families: Record<string, string[]> = {
  collect: ['identify', 'official', 'teardown', 'boardview', 'facts', 'donorSource'],
  layout: [
    'register',
    'verify',
    'annotate',
    'prepVerify',
    'prepAnnotate',
    'donorRegister',
    'donorAnnotate',
    'finishSurvey',
  ],
  build: ['stock', 'model', 'prepStock', 'prepModel', 'donorStock', 'donorModel', 'finishModel'],
  deliver: ['inspection', 'visual', 'handoff', 'donorInspect', 'finishInspect'],
}
const aliases = new Map(fourRoles.flatMap((k) => [k, ...families[k]!].map((a) => [a, k])))
export const fourRole = (r: string) => aliases.get(r) || r
export const fourTable = () => Object.fromEntries(fourRoles.map((role) => [role, taskFor(role)]))
export const fourPhases = Object.fromEntries(
  blueprint.map(([role, label, work, deps]) => [role, { label, work, deps }]),
)
export function asFour(o: Order) {
  if (!o.workflow && !Object.keys(o.tasks || {}).length) return o
  if (o.workflow === 4 || o.tasks?.collect) return { ...o, workflow: 4 }
  const previous = Object.values(o.tasks),
    tasks = fourTable()
  for (const r of fourRoles) {
    const rows = previous.filter((t) => families[r]!.includes(t.role))
    const recent =
      rows
        .filter((t) => t.state === 'running' || t.state === 'blocked')
        .sort((a, b) => Number(b.state === 'running') - Number(a.state === 'running'))[0] ||
      rows.filter((t) => t.finished).sort((a, b) => String(b.finished).localeCompare(String(a.finished)))[0]
    const inherited =
      r === 'collect'
        ? ['identify', 'facts'].every((k) => o.tasks[k]?.state === 'done')
        : r === 'layout'
          ? o.tasks.annotate?.state === 'done'
          : r === 'build'
            ? o.tasks.model?.state === 'done'
            : o.tasks.handoff?.state === 'done'
    const state =
      recent?.state === 'running'
        ? 'running'
        : inherited
          ? 'done'
          : recent?.state === 'blocked'
            ? 'blocked'
            : 'queued'
    Object.assign(tasks[r]!, {
      state,
      activity: recent?.activity || '',
      message: recent?.message || '',
      issues: state === 'blocked' ? recent?.issues || [] : [],
      feedback: recent?.feedback || '',
      calls: state === 'running' ? recent?.calls || 0 : 0,
      attempts: rows.some((t) => t.attempts) ? 1 : 0,
      started: recent?.started,
      finished: state === 'done' ? recent?.finished : null,
      session: recent?.session,
      metrics: {
        inherited,
        previous: rows.filter((t) => t.attempts || t.state === 'done').map((t) => t.role),
      },
    })
  }
  const {
    plugin: _plugin,
    prefab: _prefab,
    donor: _donor,
    tasks: _old,
    budget: _budget,
    halt: _halt,
    ...base
  } = o
  return {
    ...base,
    workflow: 4,
    tasks,
    round: 0,
    feedback: (o.feedback || []).map((f) => ({
      ...f,
      ...(fourRole(f.role) !== f.role ? { legacyRole: f.role } : {}),
      role: fourRole(f.role),
    })),
  }
}
function reopen(o: Order, role: string, note: string) {
  const key = fourRole(role)
  need(fourRoles.includes(key), '请选择四步中的一个工序')
  const task = o.tasks[key]
  need(task, '找不到指定工序')
  Object.assign(task, {
    state: 'queued',
    tries: 0,
    issues: [],
    after: 0,
    finished: null,
    feedback: note,
    activity: '',
  })
  // Preserve completed steps and the last good mesh. Only a changed
  // assembly needs a new preview before the reviewer sees the revision.
  if (key === 'layout' && o.tasks.build?.state === 'done')
    Object.assign(o.tasks.build, { state: 'queued', tries: 0, after: 0, feedback: '仅更新改动的点位和装配' })
  if (key !== 'deliver' && o.tasks.deliver?.state === 'done')
    Object.assign(o.tasks.deliver, { state: 'queued', tries: 0, after: 0 })
  o.review = null
  o.state = 'queued'
}

// Historical labels keep old chat links readable. They do not add work,
// new dependencies, or separate orders to the four-step scheduler.
const previousNames = {
  identify: '型号确认',
  official: '官方资料',
  teardown: '拆解取证',
  boardview: '点位核查',
  facts: '规格核对',
  register: '图像配准',
  verify: '证据复审',
  annotate: '零件标注',
  stock: '公共件装配',
  model: '几何建模',
  inspection: '装配检验',
  visual: '实拍对照',
  handoff: '交付前复核',
  prepVerify: '分件范围复核',
  prepAnnotate: '外观定位',
  prepStock: '分件选型',
  prepModel: '分件预制',
  donorSource: '银色样板取证',
  donorRegister: '样板配准',
  donorAnnotate: '样板零件标注',
  donorStock: '内部选型',
  donorModel: '内部装配',
  donorInspect: '参照复核',
  finishSurvey: '整条外观复核',
  finishModel: '整条合装',
  finishInspect: '整条独立检验',
}
export const phases = { ...fourPhases }
for (const [key, label] of Object.entries(previousNames))
  Object.defineProperty(phases, key, { value: { label, work: '历史工序', deps: [] }, enumerable: false })
export const prepRoles = Object.keys(previousNames).filter((k) => k.startsWith('prep'))
export const donorRoles = Object.keys(previousNames).filter((k) => /^(donor|finish)/.test(k))
export const taskFor = (role: string): CrewTask => ({
  role,
  state: 'queued',
  tries: 0,
  attempts: 0,
  calls: 0,
  issues: [],
})
export const table = fourTable
export const orderRoles = (o: Order) => fourRoles.filter((k) => !!o.tasks?.[k])
export function candidates(o: Order, at = Date.now()) {
  if (!['queued', 'running'].includes(o.state) || Object.values(o.tasks).some((t) => t.state === 'running'))
    return []
  const role = fourRoles.find((k) => o.tasks[k]?.state !== 'done')
  if (!role) return []
  const t = o.tasks[role]
  return t?.state === 'queued' && !((t.after ?? 0) > at) ? [role] : []
}
export { reopen as invalidate }
export function dispatchReturns(
  o: Order,
  origin: string,
  items: (Pick<Feedback, 'role'> & Partial<Feedback> & { issue: string })[],
  at: string,
) {
  const queued = new Set<string>()
  for (const q of items) {
    const role = fourRole(q.role)
    if (!queued.has(role)) {
      reopen(o, role, q.issue)
      o.tasks[role]!.returnBatch = { at, by: origin }
      queued.add(role)
    }
    o.feedback.push({ ...q, role, note: q.issue, by: origin, rev: o.rev, at })
  }
  if (!queued.has(origin) && origin === 'deliver') reopen(o, origin, '复核已修改部分')
}
export function stageFeedback(history: Feedback[], role: string, t: CrewTask) {
  const own = history.filter((x) => fourRole(x.role) === fourRole(role) && !x.reworkedAt).slice(-10)
  const notes = new Set(own.map((x) => x.note))
  const pending = [...new Set([t.feedback, ...t.issues].filter((x): x is string => !!x && !notes.has(x)))]
  return [...own, ...pending.map((note): Feedback => ({ role, note, at: t.started || '' }))]
}
export const orderSummary = (o: Order) => summary(asFour(o))
const summary = (o: Order) => ({
  workflow: 4,
  key: o.key,
  id: o.id,
  ...(o.renewal
    ? { renewal: { form: o.renewal.form, priority: o.renewal.priority, prepared: o.renewal.prepared } }
    : {}),
  query: o.query,
  created: o.created,
  at: o.at,
  state: o.state,
  round: o.round,
  rev: o.rev,
  delivery: o.delivery,
  halt: o.halt,
  pauseReason: o.state === 'paused' ? o.pauseReason || o.last : undefined,
  nextTry:
    orderRoles(o)
      .map((r) => o.tasks[r]?.after ?? 0)
      .filter((v) => v > Date.now())
      .sort((a, b) => a - b)[0] ?? null,
  ready: candidates(o),
  name: o.name,
  model: o.model,
  description: o.description || '',
  last: o.last,
  usage: o.usage,
  workers: o.workers,
  count: fourRoles.filter((role) => o.tasks[role]?.state === 'done').length,
  total: fourRoles.length,
  running: orderRoles(o).filter((r) => o.tasks[r]?.state === 'running'),
  blockers: orderRoles(o).flatMap((r) =>
    o.tasks[r]?.state === 'blocked' ? [{ role: r, issue: o.tasks[r]!.issues[0] }] : [],
  ),
})
export const changeScopes: Record<string, string[]> = {
  collect: [
    'identity',
    'source',
    'page',
    'addLink',
    'sourceInfo',
    'scan',
    'fetch',
    'board',
    'fact',
    'resolve',
  ],
  layout: ['align', 'dropAlign', 'frameNote', 'page', 'bom', 'reconcile'],
  build: [],
  deliver: [],
}
