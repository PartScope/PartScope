import type { z } from 'zod'
import type { GrantRef } from './types.ts'
import type { Order, CrewTask } from '../types.ts'
// Read-only projection. A fitted exterior has its own evidence and review,
// never additional measurements on the original gold target's PCB.
import type { Library } from '../../library.ts'
import { need, requireValue, hash, sha } from '../../util.ts'
import { loadState } from './state.ts'
import { priorReturn, viewNotes } from './fit-history.ts'
import { address, surveyRecord, assemblyRecord, checkRecord as reviewRecord } from './fit-io.ts'
import { verifySurvey } from './finish.ts'
import { comparisons, loadComparison } from '../evidence/comparison.ts'
import { prefabSnapshot } from '../prefab/stream.ts'

const checkRecord = <T extends { proof: string; session: string }>(
  lib: Library,
  g: GrantRef,
  key: string,
  task: CrewTask,
  schema: z.ZodType<T>,
) => {
  const saved = requireValue(schema.safeParse(lib.cache(address(g, key))).data, '工位记录暂不可用', 409)
  const { proof, ...record } = saved
  need(
    proof === task?.metrics?.proof && proof === hash(record) && task.session === record.session,
    '装配记录与当前工位不符',
    409,
  )
  return saved
}
function readings(lib: Library, o: Order) {
  const g = o.donor?.grant
  need(
    g && o.tasks.finishSurvey?.state === 'done' && o.tasks.donorInspect?.state === 'done',
    '本单尚无可核实的整条测量',
    404,
  )
  const state = loadState(lib, o.id, g, o.key)
  const { doc } = lib.read(o.id)
  const r = checkRecord(lib, g, 'survey', o.tasks.finishSurvey, surveyRecord)
  need(lib.present(r.script), '测量记录未完整归档', 409)
  const sources: {
    id: string
    hash: string
    label: string
    view: string
    group: string
    width?: number
    height?: number
  }[] = doc.sources
    .filter((q) => q.format === 'image' && !q.quarantine)
    .map((q) => ({ ...q, group: q.view === 'drawing' ? 'mechanical' : 'target' }))
  for (const q of Object.values(state.records))
    sources.push({ ...q, label: q.sku, group: 'donor', view: q.role })
  for (const q of comparisons(lib, o))
    sources.push({
      ...q,
      id: 'lead-' + q.hash.slice(0, 16),
      label: q.title,
      group: 'lead',
      view: 'detail',
      width: q.size[0],
      height: q.size[1],
    })
  const photos = r.sources.map((v) => {
    const { id, hash, label, view, width, height, group } = requireValue(
      sources.find((s) => s.id === v.id && s.hash === v.hash && lib.present(s.hash)),
      '本次定位所用原片发生变更',
      409,
    )
    need(width && height, 'Missing reference dimensions')
    return { id, hash, label, view, width, height, group }
  })
  const notes = verifySurvey(r.artifact, { basis: r.artifact.basis, photos })
  need(notes.readings.length === o.tasks.finishSurvey.metrics?.regions, '原片定位数量发生变更', 409)
  return { g, r, photos, notes }
}
export function fitSummary(lib: Library, o: Order) {
  const { g, r, photos, notes } = readings(lib, o)
  const base = requireValue(o.tasks.donorModel?.metrics, 'Missing donor model metrics')
  const stream = prefabSnapshot(lib, o.id)
  const summary = {
    rev: g.rev,
    returned: priorReturn(lib, g, o, r.proof),
    at: r.at,
    proof: r.proof,
    photos,
    readings: notes.readings,
    fit: notes.fit,
    limits: notes.limits,
    contacts: o.tasks.donorInspect?.metrics?.contacts,
    locked: base.locked,
    stamp: stream?.seq,
    parts: stream?.model.components.length,
  }
  if (o.tasks.finishModel?.state !== 'done') return summary
  const model = checkRecord(lib, g, 'assembly', o.tasks.finishModel, assemblyRecord)
  need(
    stream &&
      model.survey === r.proof &&
      model.basis === notes.basis &&
      model.report.final &&
      model.receipt.base === base.hash &&
      model.step.seq === stream?.seq &&
      model.receipt.asset === stream.model.hash &&
      lib.present(model.script) &&
      lib.present(model.shell),
    '已复算模型与当前帧不符',
    409,
  )
  const complete = {
    ...summary,
    model: {
      frame: stream.seq,
      hash: stream.model.hash,
      at: model.at,
      items: model.report.parts,
      limits: model.report.limits,
    },
  }
  if (o.tasks.finishInspect?.state !== 'done') return complete
  const q = checkRecord(lib, g, 'check', o.tasks.finishInspect, reviewRecord)
  need(
    q.grant === g.proof &&
      q.assembly === model.proof &&
      q.review.model === stream.model.hash &&
      q.review.outcome === 'sample' &&
      new Set([r.session, model.session, q.session]).size === 3,
    '独立复检与当前帧不符',
    409,
  )
  return { ...complete, review: viewNotes(lib, q, stream.seq) }
}
export function fitRoute(lib: Library, o: Order, url: URL) {
  const summary = fitSummary(lib, o)
  if (!url.searchParams.has('asset')) return { body: summary }
  const key = requireValue(url.searchParams.get('asset'), 'Missing image key', 404),
    record = summary.photos.find((s) => s.hash === key)
  need(
    record ||
      ('review' in summary && summary.review.views.some((s) => s.hash === key)) ||
      summary.returned?.views.some((s) => s.hash === key),
    '当前合装记录未引用此图片',
    404,
  )
  const bytes = record?.group === 'lead' ? loadComparison(lib, o, key).bytes : lib.get(key)
  const type =
    bytes[0] === 255
      ? 'jpeg'
      : bytes[0] === 137
        ? 'png'
        : bytes.toString('ascii', 8, 12) === 'WEBP'
          ? 'webp'
          : null
  need(type && sha(bytes) === key, '合装原件未通过校验', 409)
  return { body: bytes, mime: 'image/' + type }
}
