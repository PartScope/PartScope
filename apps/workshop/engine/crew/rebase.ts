import type { Revision } from '../project-types.ts'
import type { Orders } from './store.ts'
import type { Order } from './types.ts'
// A legacy catalogue import has a usable image but no manufacturing evidence.
// Start from its original references in a new append-only revision. Never
// let an old generated bounding box or model stand in for a measurement.
import { need } from '../util.ts'
import { enroll } from '../production/entry.ts'

export function beginRenewal(store: Orders, o: Order) {
  const lib = store.lib
  const task = o.renewal || (lib.cache('crew/renewal/1/' + o.key) as Order['renewal'])
  if (!task || task.prepared || o.plugin || !o.id) return
  need(
    store.owns(o) && !o.workers && Object.values(o.tasks).every((x) => x.state !== 'running'),
    '等工序交接后再分离原版',
  )
  const { layout, collect } = o.tasks
  need(task.revision && layout && collect, 'Incomplete renewal work order')
  const first = lib.read(o.id, task.revision)
  need(first.rev === task.revision && first.doc.id === o.id, '返工原版与任务不一致')
  const { doc, rev } = lib.read(o.id)
  need(
    !doc.sandbox && !doc.approval && !doc.factory && !doc.optics && ['ssd', 'board'].includes(doc.category),
    '仅允许返工未签核的旧图鉴条目',
  )
  const prior = first.doc
  const old = doc.renewalBase
  let record: Revision
  if (old) {
    need(old.rev === task.revision && old.order === o.key, '原版由另一返工任务接管')
    record = lib.read(o.id)
  } else {
    need(
      JSON.stringify(doc.model) === JSON.stringify(prior.model) &&
        JSON.stringify(doc.bom) === JSON.stringify(prior.bom) &&
        !doc.stock &&
        !doc.profile &&
        !doc.model?.panel &&
        !doc.model?.cell &&
        !doc.model?.geometry,
      '已有新的标注或装配成果，保留并转交复核',
    )
    need(!layout.attempts, '已有零件标注任务')
    if (doc.category === 'ssd') {
      const source = prior.sources.find((s) => s.id === prior.identity.basis)
      need(
        prior.recipe && source?.owner === 'own' && source.role === 'other' && prior.model,
        '无法识别旧配方',
      )
      const ref = doc.sources.find((q) => q.id === source.id)
      need(ref?.id === source.id, '原配方凭据已变化')
      for (const s of doc.sources)
        if (s.owner === 'own' && s.role === 'other')
          s.quarantine = '旧版模型记录。仅用于复现问题，不能作为实物依据。'
      if (doc.identity.basis === source.id) {
        Object.assign(doc.identity, { width: 0, height: 0, depth: 0, basis: '', dimensionNote: '' })
      }
      if (doc.identity.scopeNote === prior.identity.scopeNote)
        doc.identity.scopeNote = '旧图鉴批次和内部方案待复核。对照原厂资料和同版实拍，按可确认的范围重建。'
      if (doc.identity.variant === prior.identity.variant)
        doc.identity.variant = task.form + ' · 料号及硬件修订待核'
      if (doc.identity.batch === prior.identity.batch) doc.identity.batch = ''
      if (!collect.attempts && JSON.stringify(doc.board) === JSON.stringify(prior.board))
        doc.board = { mode: 'pending', source: '', proof: '', note: '' }
      doc.bom = { parts: [], zones: [], exemptions: [] }
      doc.exceptions = {}
      doc.zoneNote = ''
      doc.model = null
      doc.comparisons = {}
      delete doc.recipe
    }
    doc.entryPolicy = 1
    doc.renewalBase = { order: o.key, digest: first.digest, rev: first.rev }
    record = lib.commit(doc, rev, '隔离旧图鉴 r' + first.rev + '，保留已取原件与核对记录，启用本轮装配前复核')
  }
  enroll(lib, o.id)
  o.rev = record.rev
  o.renewal = { ...task, prepared: record.rev }
  if (collect.state === 'done' && !doc.identity.basis) {
    need(!layout.attempts, '需先复核新标定')
    collect.state = 'queued'
  }
  store.save(o)
  store.log(o, '', 'renewal-base', '旧图鉴 r' + first.rev + ' 已保留。新装配独立核查尺寸、点位与公共件。', {
    revision: record.rev,
    baseline: first.digest,
  })
  return record.rev
}
