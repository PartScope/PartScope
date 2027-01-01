import {
  surveyIndex,
  surveyWitness,
  type SurveyData,
  type SurveyIndex,
  type SurveyPoint,
  type AnnotationResult,
  type AnnotationPoint,
  type ImageSource,
} from './view-types.ts'
import type { GeometryDraft, GeometryRecord } from './geometry/types.ts'
import type { PrefabDraft } from './prefab/geometry.ts'
import type { VisibleDraft } from './prefab/visible.ts'
import type { Order } from './types.ts'
type Job = ReturnType<typeof orderOf>
type SourceLookup = ReturnType<typeof sourceIndex>
import type { Project, BomPart, Zone, Revision } from '../project-types.ts'
// This is a read model. In particular, do not call entryStatus, instantiate
// Orders, or read files out of an agent workspace from an HTTP request.
import type { Library } from '../library.ts'
import { hash, need, round, safeId, Problem } from '../util.ts'
import { project } from '../../lib/spatial.ts'
import { partAt } from '../assembly.ts'
import { evidenceKey, sourceOf } from './geometry/evidence.ts'
import { policy } from '../../rules/contract.ts'
import { phases } from './plan.ts'
import { donorOverlay } from './donor/overlay.ts'
import { attachViews, labelViews } from './annotation-views.ts'
import { projectViews } from './annotation-projection.ts'
export { thumbnail } from './annotation-media.ts'

const str = (v: unknown) => (typeof v === 'string' ? v : '')
const notes = (v?: string[]) => (Array.isArray(v) ? v.filter((s) => typeof s === 'string') : [])
const point = (p: number[]) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)
const digest = (v: unknown) => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)

export function orderOf(lib: Library, id: string) {
  const db = lib.db
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='crew_orders'").get()) return null
  const row = db
    .prepare(
      'SELECT key,state,version,at,payload FROM crew_orders WHERE project=? ORDER BY at DESC,rowid DESC LIMIT 1',
    )
    .get(id)
  if (!row) return null
  need(
    typeof row.payload === 'string' &&
      typeof row.key === 'string' &&
      typeof row.state === 'string' &&
      typeof row.at === 'string',
    'Invalid work order',
  )
  const o: Order = JSON.parse(row.payload)
  need(o.id === id && o.key === row.key, '调度记录与本工单不符')
  const tasks = o.tasks || {},
    roles = Object.getOwnPropertyNames(phases).filter((k) => tasks[k])
  const running = roles.filter((k) => tasks[k]?.state === 'running')
  const next =
    running[0] ||
    roles.find((k) => tasks[k]?.state === 'blocked') ||
    roles.find((k) => tasks[k]?.state === 'queued') ||
    null
  const order = {
    workflow: o.workflow,
    key: row.key,
    state: row.state,
    version: row.version,
    at: row.at,
    rev: o.rev,
    role: next,
    label: (next && phases[next]?.label) || '',
    running,
    annotate: tasks.layout?.state || tasks.annotate?.state,
    prepAnnotate: tasks.prepAnnotate?.state,
  }
  return { order, tasks, cell: o.plugin === 'workcell', prefab: o.prefab, donor: o.donor }
}

function sourceIndex(lib: Library, doc: Project, res: AnnotationResult) {
  const refs = new Map<string, ImageSource>()
  return (id: string) => {
    if (refs.has(id)) return refs.get(id)!
    const s = sourceOf(doc, id),
      a = doc.align[id]
    need(
      a && s.width && s.height && ['front', 'back'].includes(a.side) && lib.present(s.hash),
      '原片或配准面已失效 ' + s.id,
    )
    res.sources.push({
      id: s.id,
      label: s.label,
      hash: s.hash,
      display: s.display,
      side: a.side,
      width: s.width,
      height: s.height,
      view: s.view,
      owner: s.owner,
      rms: a.rms,
      maxCheck: a.maxCheck,
    })
    const image: ImageSource = { ...s, width: s.width, height: s.height }
    refs.set(id, image)
    return image
  }
}

function survey(
  lib: Library,
  doc: Project,
  job: Job,
  res: AnnotationResult,
  get: SourceLookup,
  record: SurveyIndex,
) {
  const { proof, id } = res
  need(record && record.gate === proof && digest(record.digest), '工位标注所用依据已变化，请等待重新测量')
  const witness = surveyWitness(lib, id)
  need(witness?.proof === proof && witness.outcome === 'continue', '该版资料未通过独立复审')
  if (job) {
    const task = job.tasks.annotate
    need(
      job.cell && task?.state === 'done' && task.metrics?.digest === record.digest,
      '当前工单尚未确认这版标注',
    )
  }
  const data = lib.data(record.digest) as SurveyData
  need(data.proof === proof && Array.isArray(data.parts) && Array.isArray(data.zones), '点位与本版工单不符')
  const ids = new Set<string>()
  const one = (p: SurveyPoint, category: string): AnnotationPoint => {
    const s = get(p.source),
      a = doc.align[s.id]
    need(a && str(p.id) && !ids.has(p.id) && str(p.label) && p.side === a.side, '点位编号或拍摄面与实物不符')
    ids.add(p.id)
    need(
      point(p.px) && point(p.mm) && p.px[0] >= 0 && p.px[0] <= s.width && p.px[1] >= 0 && p.px[1] <= s.height,
      '定位超出原片 ' + p.id,
    )
    const [x, y] = project(a.H, p.px)
    need(
      x >= -1 &&
        y >= -1 &&
        x <= doc.identity.width + 1 &&
        y <= doc.identity.height + 1 &&
        Math.abs(round(x) - p.mm[0]) < 0.0001 &&
        Math.abs(round(y) - p.mm[1]) < 0.0001,
      '点位与配准矩阵不符 ' + p.id,
    )
    // A measured centre is not an outline. Never turn a note into a radius.
    return {
      id: p.id,
      label: p.label,
      category,
      side: a.side,
      source: s.id,
      sourceHash: s.hash,
      mode: 'native',
      px: p.px,
      mm: p.mm,
      box: null,
      size: null,
      rotation: null,
      radius: null,
      note: str(p.note),
    }
  }
  res.parts = data.parts.map((p) => one(p, 'part'))
  res.zones = data.zones.map((p) => one(p, 'zone'))
  res.digest = record.digest
  res.missing = notes(data.missing)
  res.state = 'current'
}

function boxes(
  doc: Project,
  res: AnnotationResult,
  get: SourceLookup,
  parts: BomPart[],
  zones: Zone[] = [],
  captures: GeometryRecord[] = [],
  allowed: string[] | null = null,
) {
  const images = new Map(captures.map((v) => [v.id, v]))
  const one = (p: BomPart | Zone, zone: boolean): AnnotationPoint => {
    need(!allowed || allowed.includes(p.proof), '照片不属于当前预制范围')
    const s = get(p.proof),
      a = doc.align[s.id],
      v = zone ? images.get(p.id) : undefined
    need(a, 'Missing alignment')
    if (zone) need(v && (!v.source || v.source === s.id), '禁区缺少对应原图测量框 ' + p.id)
    const box = zone ? v?.box : 'sourceBox' in p ? p.sourceBox : undefined
    need(Array.isArray(box) && box.length === 4, '没有原片框 ' + p.id)
    const fit = partAt(doc, s, box)
    // The exposed edge is measured against a mechanical datum. Its functional
    // centre may differ from the centre of the approved photo rectangle.
    const edge = !!allowed && ['EDGE', 'EDGE_PCB', 'EDGE_LEFT', 'EDGE_RIGHT'].includes(p.id)
    need(
      (zone || edge || ('side' in p && (p.side === 'both' || p.side === a.side))) &&
        point([p.x, p.y]) &&
        (edge ||
          Math.hypot(fit.x - p.x, fit.y - p.y) <= (res.workflow === 4 ? policy.maxCenterErrorMM : 0.001)),
      '实体与原片框已失配 ' + p.id,
    )
    const [u, v0, w, h] = box as [number, number, number, number]
    const radius = 'r' in p ? p.r : undefined
    need(radius || (p.w && p.h), 'Missing dimensions')
    return {
      id: p.id,
      label: p.name,
      category: zone ? 'zone' : 'part',
      kind: p.kind,
      side: a.side,
      source: s.id,
      sourceHash: s.hash,
      mode: 'native',
      px: [round(u + w / 2), round(v0 + h / 2)],
      mm: [p.x, p.y],
      box,
      size: radius ? null : [p.w!, p.h!],
      rotation: p.angle ?? null,
      radius: radius ?? null,
      z: p.z,
      depth: p.d,
      parent: 'parent' in p ? p.parent || null : null,
      level: 'level' in p ? p.level : undefined,
      note: str('reason' in p ? p.reason : p.detail),
    }
  }
  const batch = (rows: (BomPart | Zone)[], zone: boolean) =>
    rows.flatMap((p) => {
      try {
        return [one(p, zone)]
      } catch (e) {
        if (res.workflow !== 4) throw e
        res.missing.push(p.id + ' · ' + (e instanceof Problem ? e.message : '该项位置需复查'))
        return []
      }
    })
  res.parts = batch(parts, false)
  res.zones = batch(zones, true)
}

function partial(
  lib: Library,
  doc: Project,
  job: Job,
  res: AnnotationResult,
  get: SourceLookup,
  v: PrefabDraft,
) {
  const review = lib.cache(`crew/prefab/witness/1/${doc.id}`)
  // Same non-mutating basis as prefab/geometry.ts. Prefab data is deliberately
  // separate from the regular BOM, even after an exterior preview was built.
  const basis = hash({
    id: doc.id,
    identity: doc.identity,
    align: doc.align,
    facts: doc.facts.filter((f) => f.status === 'accepted'),
    sources: doc.sources.map((s) => [s.id, s.hash, s.quarantine, s.width, s.height, s.batch]),
  })
  need(
    v?.version === 1 &&
      v.id === doc.id &&
      v.basis === basis &&
      digest(v.proof) &&
      !doc.approval &&
      !doc.model,
    '预制所属工单或照片版本已变更',
  )
  need(
    review?.approved &&
      review.proof === v.proof &&
      review.allowed?.length &&
      hash([...review.allowed].sort()) === hash(v.allowed) &&
      (!job || job.prefab?.proof === v.proof),
    '预制范围未获当前工单确认',
  )
  res.proof = v.proof
  res.missing = [...new Set([...notes(v.limits), ...notes(job?.prefab?.missing)])]
  res.digest = hash({ proof: v.proof, parts: v.parts, limits: res.missing })
  boxes(doc, res, get, v.parts, [], [], v.allowed)
  if (v.parts.length) res.state = 'draft'
}

function geometry(
  lib: Library,
  doc: Project,
  job: Job,
  res: AnnotationResult,
  get: SourceLookup,
  draft: GeometryDraft | undefined,
) {
  let captures = draft?.zones
  if (res.workflow === 4) captures = draft?.zones || []
  else if (doc.model?.geometry) {
    const { digest: seal, ...r } = lib.data(doc.model.geometry) as ReturnType<
      typeof import('./geometry/receipt.ts').certificate
    >
    need(
      r.schema === 'PartScope/crew-geometry/1' &&
        hash(r) === seal &&
        r.authority?.id === doc.id &&
        r.authority.source === res.proof &&
        r.authority.bom === hash(doc.bom),
      '正式标注凭据与当前工单不符',
    )
    captures = r.recipe.zones
  } else need(draft?.schema === 'PartScope/crew-draft/1', '工坊标注清单版本不符')
  const measured = (p: BomPart) => p.physical && p.level !== 'unknown' && p.sourceBox
  const parts = doc.bom.parts.filter(measured)
  const zones = doc.bom.zones
  res.missing = doc.bom.parts
    .filter((p) => !measured(p))
    .map((p) => p.id + ' · ' + p.name + ' 未形成实测定位')
  boxes(doc, res, get, parts, zones, captures)
  res.digest = res.workflow === 4 ? 'r' + res.rev : hash({ bom: doc.bom, proof: res.proof, captures })
  if (parts.length || zones.length)
    res.state =
      doc.model?.geometry || job?.tasks.layout?.state === 'done' || job?.tasks.annotate?.state === 'done'
        ? 'current'
        : 'draft'
}

function readOverlay(lib: Library, id: string, rev: number | null, head: Revision) {
  const { doc } = head
  if (rev != null)
    need(String(rev) === String(head.rev), '工单版本已更新，请刷新标注', 409, 'STALE', { rev: head.rev })
  const res: AnnotationResult = {
    schema: 'PartScope/annotations/1',
    id,
    rev: head.rev,
    order: null,
    kind: 'none',
    state: 'empty',
    proof: null,
    digest: null,
    issues: [],
    missing: [],
    sources: [],
    parts: [],
    zones: [],
    observations: [],
  }
  try {
    const job = orderOf(lib, id)
    res.order = job?.order || null
    res.workflow = job?.order.workflow || doc.model?.workflow
    if (res.workflow !== 4) res.proof = evidenceKey(doc)
    const get = sourceIndex(lib, doc, res)
    const record = surveyIndex(lib, id)
    if (res.workflow === 4) {
      res.kind = 'geometry'
      geometry(lib, doc, job, res, get, lib.cache('crew/geometry/1/' + id) as GeometryDraft | undefined)
    } else if (job?.cell || (!job && record)) {
      res.kind = 'cell'
      if (
        record &&
        job?.cell &&
        ['running', 'queued', 'blocked'].includes(job.tasks.annotate?.state || '') &&
        !doc.approval
      ) {
        // Keep the gallery navigable while the primary reference is changing.
        // No previous coordinates or reviewed detail layer leaks into the gap.
        res.state = 'draft'
        res.rebasing = true
        res.missing = ['主表正在重新核对。当前仅可查看本版原片，旧点位暂不显示。']
      } else if (record) survey(lib, doc, job, res, get, record)
    } else if (doc.model?.geometry || doc.bom.parts.length || doc.bom.zones.length) {
      const draft = lib.cache('crew/geometry/1/' + id) as GeometryDraft | undefined
      if (draft || doc.model?.geometry) {
        res.kind = 'geometry'
        geometry(lib, doc, job, res, get, draft)
      }
    } else {
      const v = lib.cache('crew/prefab/geometry/1/' + id) as PrefabDraft | undefined
      if (job?.prefab?.kind === 'visible') {
        const proof = job.prefab.proof,
          witness = lib.cache(`crew/prefab/witness/1/${id}`)
        const sub = lib.cache('crew/visible/1/' + id + '/' + proof) as VisibleDraft | undefined
        res.kind = 'prefab'
        if (sub) {
          need(
            witness?.approved &&
              witness?.proof === proof &&
              witness.allowed?.length &&
              sub.signature ===
                hash({
                  digest: head.digest,
                  proof,
                  allowed: witness.allowed,
                  limits: [...job.prefab.limits, ...witness.limits],
                }),
            '分件证据或已核准表面发生变化',
          )
          res.proof = proof
          res.missing = [...new Set([...job.prefab.missing, ...job.prefab.limits, ...witness.limits])]
          boxes(
            doc,
            res,
            get,
            sub.bom.parts.filter((p) => p.physical),
            sub.bom.zones,
            sub.zones,
            witness.allowed,
          )
          res.digest = hash({ proof, bom: sub.bom, captures: sub.zones })
          if (res.parts.length || res.zones.length) res.state = 'draft'
        }
      } else if (v) {
        res.kind = 'prefab'
        partial(lib, doc, job, res, get, v)
        if (job?.donor) res.donor = donorOverlay(lib, id, job)
      }
    }
    attachViews(lib, doc, res)
  } catch (e) {
    // Never return a partially validated set of points over newer photographs.
    delete res.donor
    Object.assign(res, {
      state: 'stale',
      digest: null,
      parts: [],
      zones: [],
      sources: [],
      observations: [],
      missing: [],
      issues: [e instanceof Problem ? e.message : '标注记录不可读取，请等待重新核对'],
    })
  }
  res.version = hash({
    project: head.digest,
    rev: head.rev,
    order: res.order,
    kind: res.kind,
    state: res.state,
    digest: res.digest,
    issues: res.issues,
    sources: res.sources,
    observations: res.observations,
    rebasing: res.rebasing,
    donor: res.donor?.version,
  })
  return res
}

export function annotations(lib: Library, id: string, rev: number | null = null) {
  return readOverlay(lib, id, rev, lib.read(safeId(id)))
}

export async function annotationsWithViews(lib: Library, id: string, rev: number | null = null) {
  const head = lib.read(safeId(id)),
    res = readOverlay(lib, id, rev, head)
  const initial = res.version
  if (await projectViews(lib, head.doc, res)) {
    // A secondary review can arrive during decoding, even without changing
    // the project revision. Never mix snapshots from two different sessions.
    need(annotations(lib, id, head.rev).version === initial, '视图标注已有新复核，请重新载入', 409, 'STALE')
    if (res.sources.some((s) => s.canProject)) {
      labelViews(res)
      res.version = hash({ initial, sources: res.sources, observations: res.observations })
    }
  }
  return res
}
