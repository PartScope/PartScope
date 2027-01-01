import { surveyIndex, surveyWitness, type Followup } from './view-types.ts'
import type { Source } from '../project-types.ts'
import type { Order } from './types.ts'
import type { Orders } from './store.ts'
import type { Library } from '../library.ts'
import { need, hash, now, safeId } from '../util.ts'
import { requested } from '../astra.ts'
import { evidenceKey } from './geometry/evidence.ts'

// A photo pass consumes existing layout data, never a chat screenshot.
const four = (o: Order) => o.workflow === 4 || !!o.tasks?.collect
export const viewOrder = (o: Order) =>
  !!(
    o?.id &&
    ['running', 'queued', 'blocked'].includes(o.state) &&
    (four(o)
      ? o.tasks?.layout?.state === 'done'
      : o.plugin === 'workcell' &&
        !o.prefab &&
        !o.donor &&
        o.model === requested &&
        o.tasks?.verify?.state === 'done' &&
        o.tasks?.annotate?.state === 'done' &&
        /^[a-f0-9]{64}$/.test(o.tasks.annotate.metrics?.digest || ''))
  )

export function viewPermit(store: Orders, key: string) {
  const order = store.loadSaved(key),
    { lib } = store,
    id = order.id
  need(viewOrder(order) && store.forProject(id) === key, '工单没有可接续的复核点位', 409, 'PAUSED')
  const { doc, rev } = lib.read(id)
  need(
    order.rev === rev && !doc.sandbox && !doc.approval && (!('recipe' in doc) || !doc.recipe) && !doc.optics,
    '工单不可继续实测',
    409,
    'STALE',
  )
  if (four(order)) {
    const check = () => {
      const current = store.loadSaved(key)
      need(
        four(current) &&
          viewOrder(current) &&
          current.id === id &&
          current.rev === rev &&
          lib.head(id)?.rev === rev &&
          store.forProject(id) === key,
        '主工单已暂停、签核或更换版本',
        409,
        'PAUSED',
      )
    }
    return { order, doc, rev, basis: key + '/' + rev, check }
  }
  const survey = surveyIndex(lib, id),
    witness = surveyWitness(lib, id)
  need(
    survey &&
      survey.digest === order.tasks.annotate?.metrics?.digest &&
      survey.gate === evidenceKey(doc) &&
      witness?.proof === survey.gate &&
      witness?.outcome === 'continue',
    '零件档案或资料见证已变更',
    409,
    'STALE',
  )
  const basis = hash([key, id, rev, survey.gate, survey.digest, witness])
  const check = () => {
    const current = store.loadSaved(key)
    need(
      viewOrder(current) &&
        current.id === id &&
        current.rev === rev &&
        lib.head(id)?.rev === rev &&
        store.forProject(id) === key &&
        current.tasks.annotate?.metrics?.digest === survey.digest,
      '主工单已暂停、签核或更换版本',
      409,
      'PAUSED',
    )
    const q = surveyIndex(lib, id)
    need(
      hash([key, id, rev, q?.gate, q?.digest, surveyWitness(lib, id)]) === basis,
      '多图标注的工单依据已变更',
      409,
      'STALE',
    )
  }
  return { order, doc, rev, basis, check }
}

const path = (job: string, photo: string) => 'crew/views/follow-up/1/' + safeId(job) + '/' + safeId(photo)
export function viewFollowup(lib: Library, job: string, s: Source | undefined, basis: string) {
  if (!s) return
  const v = lib.cache(path(job, s.id)) as Followup | undefined
  if (!v) return
  const { seal, ...raw } = v
  return v.photo === s.id && v.hash === s.hash && v.basis === basis && v.job === job && seal === hash(raw)
    ? v
    : undefined
}
export function recordFollowup(
  lib: Library,
  job: string,
  s: Source,
  basis: string,
  {
    stage,
    why,
    draft = null,
    terminal = false,
  }: { stage: string; why: string; draft?: string | null; terminal?: boolean },
) {
  const prev = viewFollowup(lib, job, s, basis)
  const tries = prev?.stage === stage && prev.draft === draft ? prev.tries + 1 : 1
  const done = terminal || tries >= 2
  const v = {
    job,
    photo: s.id,
    hash: s.hash,
    basis,
    stage,
    draft,
    tries,
    at: now(),
    terminal: done,
    retry: done ? 0 : Date.now() + 900000,
    why: String(why).slice(0, 320),
  }
  lib.cache(path(job, s.id), { ...v, seal: hash(v) })
  return v
}
