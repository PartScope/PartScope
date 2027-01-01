import { attachments } from './inbox.ts'
import type { Feedback, Order, JobContext } from './types.ts'
import type { Defect } from './review/records.ts'
import type { FrameModel, Project } from '../project-types.ts'
interface Request {
  key: string
  at: string
  note: string
  kind: string
  rev?: number
  receipt?: string | null
  context?: string
  picture?: string
  photos?: string[]
  anchor?: string
}
interface Target {
  id: string
  label: string
}
interface Expected extends Target {
  triangles: number
  seq?: number
  asset?: string
  saved?: boolean
  previous?: boolean
}
interface Response {
  stamp: string
  proof: string
  at: string
  outcome: string
  review: string
  limits: string
  views: string[]
}
interface Relay {
  at: string
  received: string
  followup?: { at: string; text: string }
}
interface Baseline {
  at: string
  revision: number
  sku: string
  model: Pick<FrameModel, 'id' | 'hash' | 'dimensions' | 'components'>
}
type Item = { id: string; kind?: string; name?: string; label?: string }
// Feedback is a requirement on an *artifact*. A chat response, completed
// worker turn or a BOM placeholder does not satisfy it.
import type { Library } from '../library.ts'
import { z } from 'zod'
import { hash, need, requireValue, now } from '../util.ts'
import { readHeader } from '../glb.ts'
import { mounting, seatingFor } from '../mounted.ts'
import { liveSnapshot, livePresentation, liveBytes, fromBOM } from '../live.ts'
import { feedbackForDisplay } from './timeline.ts'
import { binding, get, currentDefects } from './review/state.ts'
const digest = z.string().regex(/^[a-f0-9]{64}$/)
const ref = (o: Order, r: Feedback) => r.id || 'old-' + hash([o.key, r.at, r.role, r.note]).slice(0, 20)
export function changes(lib: Library, o: Order): Request[] {
  if (!o?.key || !o.id || !lib?.db) return []
  const store = { db: lib.db, lib }
  const remarks = feedbackForDisplay(store, o)
    .filter((r) => (r.role === 'model' || r.role === 'build') && r.by === 'user' && !r.chatId)
    .map((r) => ({
      key: ref(o, r),
      at: r.at,
      note: r.note,
      context: r.context?.part?.id,
      receipt: r.sentAt,
      kind: 'feedback',
      rev: r.rev,
      picture: typeof r.context?.image === 'string' ? r.context.image : r.context?.image?.hash,
      anchor: r.context?.hash || r.model,
    }))
  const rows = lib.db
    .prepare(
      "SELECT id,at,note,receipt,delivery,rev,media FROM crew_messages WHERE job=? AND route IN ('model','build') AND mode IN ('auto','edit') AND delivery IN ('queued','sent','checked') ORDER BY seq",
    )
    .all(o.key)
  // A verbatim relay carries the original topic into visual review. Only
  // the supervisor's tagged message and matching event can create one.
  const forwarded = lib.db
    .prepare(
      `SELECT m.id,m.at,m.note,m.receipt,m.rev FROM crew_messages m
  JOIN crew_events e ON e.job=m.job AND e.role=m.route AND e.kind='guide' AND e.note=m.note AND json_extract(e.detail,'$.id')=m.id
  WHERE m.job=? AND m.mode='guide' AND m.route IN ('model','build') AND m.target=m.route AND m.note LIKE '工坊调度 · 转达用户原话「%'
  AND m.delivery IN ('queued','sent','checked') ORDER BY m.seq`,
    )
    .all(o.key)
  const external = forwarded.flatMap((r) => {
    const note = String(r.note).match(/^工坊调度 · 转达用户原话「([^」]+)」。/u)?.[1]
    return note
      ? [
          {
            key: String(r.id),
            at: String(r.at),
            note,
            receipt: typeof r.receipt === 'string' ? r.receipt : null,
            kind: 'relay',
            rev: Number(r.rev),
          },
        ]
      : []
  })
  return [
    ...remarks,
    ...external,
    ...rows.map((r) => ({
      key: String(r.id),
      at: String(r.at),
      note: String(r.note),
      receipt: typeof r.receipt === 'string' ? r.receipt : null,
      kind: 'chat',
      rev: Number(r.rev),
      photos: attachments(String(r.media)).map((x) => x.hash),
      anchor: attachments(String(r.media))[0]?.context?.hash,
    })),
  ]
}
const keyOf = (o: Order, item: Request) =>
  'crew/response-check/1/' + o.key + '/' + hash([item.key, item.at, item.note, item.photos, item.picture])
const norm = (s?: string) =>
  String(s || '')
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[\s./＿_—·-]/g, '')
const missing =
  /没有|缺[了少失]?|漏[掉做画建了]?|加上|加个|补[上齐充做]?|看不到|没[有做画建]|找不到|不见了|\b(missing|absent|add)\b/i
export function targets(item: Pick<Request, 'note' | 'context'>, parts: Item[]) {
  const out = new Map<string, Target>(),
    s = norm(item.note)
  const include = (p: Item | undefined) => p && out.set(p.id, { id: p.id, label: p.name || p.label || p.id })
  const moved =
    /位置|错位|偏[移了差]|移位|偏斜|跑偏|歪[了斜]|装反|放反|平放|装歪|摆错|错[了误]|misalign|displac|off.?cent[er]{2}/i.test(
      item.note,
    )
  if (!missing.test(item.note) && !moved) return []
  const candidates = [...parts]
  const card = candidates.find((p) => p.id === 'DIMM2_CARD')
  const socket = candidates.find((p) => p.id === 'DIMM2')
  if ((card || (socket && /DIMM[.·]2/i.test(item.note))) && /DIMM2(?![0-9])/i.test(s)) {
    include(card || { id: 'DIMM2_CARD', name: 'DIMM.2 扩展卡' })
    include(socket || { id: 'DIMM2', name: 'DIMM.2 专用槽' })
  }
  if (moved && item.context) include(candidates.find((p) => p.id === item.context))
  if (/IO[后口区的]*[档挡背]板|后置[档挡]板|IOSHIELD/.test(s)) {
    include(
      candidates.find((p) => norm(p.id) === 'IOSHIELD') ||
        candidates.find((p) => /IO[后口区的]*[档挡背]板|后置[档挡]板/.test(norm(p.name || p.label))) || {
          id: 'IO_SHIELD',
          name: 'I/O 挡板',
        },
    )
  }
  if (/芯片组|南桥|PCH/.test(s) && !/(?:芯片组|南桥|PCH)(?:的)?(?:散热|装甲|上盖|螺丝|盖板|标注)/.test(s)) {
    const chips = candidates.filter(
      (p) =>
        ['ic', 'chip', 'chipset'].includes(p.kind ?? '') &&
        /芯片组|南桥|PCH|CHIPSET/.test(norm(p.id) + ' ' + norm(p.name || p.label)),
    )
    if (chips.length) for (const p of chips) include(p)
    else if (/没有芯片组|缺少芯片组|漏[了掉]?南桥/.test(s)) include({ id: 'PCH', name: '芯片组实体' })
  }
  for (const t of String(item.note).match(/[A-Za-z][A-Za-z0-9_.-]{1,95}/g) || []) {
    if ((t.length >= 4 || /^[A-Za-z]{1,2}\d+$/.test(t)) && /[_0-9]/.test(t))
      include(parts.find((p) => p.id.toUpperCase() === t.toUpperCase()))
  }
  return [...out.values()]
}
// Only traverse the active scene. An unused mesh, empty ancestor, hidden
// material or degenerate plane in the parts table cannot prove a solid.
export function visibleMeshes(bytes: Buffer) {
  const g = readHeader(bytes).desc,
    found = new Map<string, number>(),
    seen = new Set<number>()
  const walk = (i: number, labels: string[] = []) => {
    if (seen.has(i) || labels.length > 128) return
    seen.add(i)
    const n = g.nodes?.[i]
    if (!n || n.scale?.includes(0)) return
    const names = [
      ...new Set(
        [...labels, n.name, n.extras?.partscopeId].filter((k): k is string => typeof k === 'string' && !!k),
      ),
    ]
    const mesh = n.mesh == null ? undefined : g.meshes?.[n.mesh]
    for (const p of mesh?.primitives || []) {
      const a = p.attributes.POSITION == null ? undefined : g.accessors?.[p.attributes.POSITION],
        b = p.indices == null ? a : g.accessors?.[p.indices]
      const m = p.material == null ? undefined : g.materials?.[p.material]
      if (
        !a ||
        !b ||
        b.count < 3 ||
        (p.mode ?? 4) !== 4 ||
        (m?.alphaMode === 'BLEND' && m.pbrMetallicRoughness?.baseColorFactor?.[3] === 0)
      )
        continue
      const v = a.max?.map((u, j) => u - (a.min?.[j] ?? NaN))
      if (!v || v.length !== 3 || !v.every((d) => Number.isFinite(d) && d > 1e-9)) continue
      for (const id of names) found.set(id, (found.get(id) || 0) + Math.floor(b.count / 3))
    }
    for (const c of n.children || []) walk(c, names)
  }
  for (const i of g.scenes?.[g.scene ?? 0]?.nodes || []) walk(i)
  return found
}
const recent = new WeakMap<Library, Map<string, Map<string, number>>>()
function meshIndex(lib: Library, id: string, asset: string, live: boolean) {
  let idx = recent.get(lib)
  if (!idx) {
    idx = new Map()
    recent.set(lib, idx)
  }
  const key = id + '/' + asset
  if (idx.has(key)) return idx.get(key)!
  const bytes = live ? liveBytes(lib, id, asset) : lib.get(asset)
  const data = visibleMeshes(bytes)
  if (idx.size >= 6) idx.delete(idx.keys().next().value!)
  idx.set(key, data)
  return data
}
const fingerprint = (item: Request, doc: Project) =>
  hash([item.key, item.note, item.picture, item.photos, doc.model?.hash, binding(doc)])
function accepted(lib: Library, o: Order, item: Request, doc: Project) {
  if (!doc.model?.hash) return null
  const v = lib.cache(keyOf(o, item)) as Response | undefined
  if (!v || v.stamp !== fingerprint(item, doc)) return null
  const { proof, ...r } = v
  if (hash(r) !== proof || !v.views?.length || v.outcome !== 'matched') return null
  for (const k of v.views) {
    const f = get(lib, doc.id, 'frame', k)
    if (!f || f.binding !== binding(doc) || f.model !== doc.model.hash || !lib.present(f.image)) return null
  }
  return { at: v.at, outcome: v.outcome, review: v.review, limits: v.limits, views: v.views.length }
}
// A relay receipt belongs to the second message, never to a legacy
// remark. Require a verbatim, unambiguous quote and its delivery record
// in the matching active session. Never infer delivery from a later frame.
function relays(lib: Library, o: Order, items: Request[]) {
  const found = new Map<string, Relay>(),
    legacy = items.filter((x) => x.kind === 'feedback' && !x.receipt && x.note)
  if (!legacy.length) return found
  const rows = lib.db
    .prepare(
      `SELECT m.id,m.at,m.receipt,m.session,m.note,e.seq FROM crew_messages m
   JOIN crew_events e ON e.job=m.job AND e.kind='guide' AND e.role=m.route AND e.note=m.note
   AND json_extract(e.detail,'$.id')=m.id
   WHERE m.job=? AND m.mode='guide' AND m.route IN ('model','build') AND m.target=m.route AND m.delivery IN ('sent','checked')
   AND m.session<>'' AND m.receipt>=m.at AND m.note LIKE '工坊调度 · 工单原始反馈「%' ORDER BY m.seq DESC`,
    )
    .all(o.key)
  for (const r of rows) {
    const at = String(r.at),
      forwarded = String(r.note)
    if (typeof r.receipt !== 'string') continue
    const matches = items.filter(
      (x) => x.at < at && x.note && forwarded.startsWith('工坊调度 · 工单原始反馈「' + x.note + '」'),
    )
    if (matches.length !== 1 || !matches[0] || !legacy.includes(matches[0]) || found.has(matches[0].key))
      continue
    const start = lib.db
      .prepare(
        "SELECT detail,seq FROM crew_events WHERE job=? AND role IN ('model','build') AND kind='start' AND at<=? ORDER BY seq DESC LIMIT 1",
      )
      .get(o.key, r.receipt)
    if (!start || typeof start.detail !== 'string') continue
    let s: { session?: string }
    try {
      s = JSON.parse(start.detail)
    } catch {
      continue
    }
    if (s?.session !== r.session) continue
    const next = lib.db
      .prepare(
        "SELECT at,kind,detail FROM crew_events WHERE job=? AND role IN ('model','build') AND seq>? AND at>=? AND kind IN ('start','note','done','issue','retry','guide') ORDER BY seq LIMIT 1",
      )
      .get(o.key, Math.max(Number(start.seq), Number(r.seq)), r.receipt)
    const relay: Relay = { at, received: r.receipt }
    if (next?.kind === 'note') {
      try {
        const { text }: { text?: unknown } = JSON.parse(String(next.detail))
        if (typeof text === 'string' && text.trim())
          relay.followup = { at: String(next.at), text: text.trim().slice(0, 460) }
      } catch {}
    }
    found.set(matches[0].key, relay)
  }
  return found
}
// Defects stay open until a later, independent check. Show which version
// was actually inspected even if a replacement is already in live preview.
const revisions = new WeakMap<Library, Map<string, number | null>>()
function defectRevision(lib: Library, id: string, t: Defect) {
  if (!t.model) return null
  if (t.rev) return t.rev
  let cache = revisions.get(lib)
  if (!cache) {
    cache = new Map()
    revisions.set(lib, cache)
  }
  const key = id + '/' + t.id
  if (cache.has(key)) return cache.get(key)
  const row = lib.db
    .prepare(
      "SELECT rev FROM revisions WHERE id=? AND at<=? AND json_extract(content,'$.model.hash')=? ORDER BY rev DESC LIMIT 1",
    )
    .get(id, t.at, t.model)
  if (cache.size >= 256) cache.delete(cache.keys().next().value!)
  cache.set(key, typeof row?.rev === 'number' ? row.rev : null)
  return typeof row?.rev === 'number' ? row.rev : null
}
// Compare only the revision stored with the operator's message, and only
// within this product. A live screenshot of another build has its own hash.
// It must never silently resolve to a different committed model.
const beforeCache = new WeakMap<Library, Map<string, Baseline | null>>()
function messageFrame(lib: Library, o: Order, item: Request) {
  const revision = item.rev
  if (revision === undefined || !Number.isSafeInteger(revision) || revision < 1) return
  let cache = beforeCache.get(lib)
  if (!cache) {
    cache = new Map()
    beforeCache.set(lib, cache)
  }
  const key = o.id + '/' + revision
  if (!cache.has(key)) {
    if (cache.size >= 8) cache.delete(cache.keys().next().value!)
    try {
      const { doc, at } = lib.read(o.id, revision)
      const { sku, width, height, depth } = doc.identity
      const value =
        doc.model?.hash && !doc.sandbox && doc.bom?.parts && width && height
          ? {
              at,
              revision,
              sku,
              model: {
                id: o.id,
                hash: doc.model.hash,
                dimensions: { width, height, depth },
                components: fromBOM(doc.bom.parts),
              },
            }
          : null
      cache.set(key, value)
    } catch {
      return
    }
  }
  const frame = cache.get(key)
  if (!frame || frame.at > item.at || (item.anchor && item.anchor !== frame.model.hash)) return
  return frame
}
function beforeFeedback(
  lib: Library,
  o: Order,
  item: Request,
  doc: Project,
  asset: string | undefined,
  expected: Expected[],
) {
  if (!asset || !expected.some((p) => p.triangles && !p.previous)) return
  const frame = messageFrame(lib, o, item)
  if (
    !frame ||
    frame.model.hash === asset ||
    frame.sku !== doc.identity.sku ||
    !lib.present(frame.model.hash)
  )
    return
  // No registration is inferred between different physical extents.
  if ((['width', 'height', 'depth'] as const).some((k) => frame.model.dimensions[k] !== doc.identity[k]))
    return
  return { rev: frame.revision, asset: frame.model.hash }
}
function feedbackPreview(lib: Library, o: Order) {
  // A separate assembly pass (e.g. a removable transport cover) must not
  // replace the complete cartridge when comparing this feedback. Never
  // count archived frames against the current revision.
  if (seatingFor(o.id)) {
    const presentation = livePresentation(lib, o.id)
    if (!('historical' in presentation) || !presentation.historical) return presentation
  }
  return liveSnapshot(lib, o.id, null, false)
}
export function feedbackPair(lib: Library, o: Order, params: URLSearchParams) {
  const key = params.get('item'),
    item = requireValue(
      changes(lib, o).find((t) => t.key === key),
      '这条修改意见不属于当前工单',
      404,
    )
  const before = requireValue(messageFrame(lib, o, item), '原留言未保留可对齐的检入版本', 409, 'STALE')
  need(params.get('before') === before.model.hash, '反馈原件不匹配', 409, 'STALE')
  const check = requireValue(
    evaluateFeedback(lib, o, { preview: true }).find((x) => x.key === key),
    '反馈内容已更新',
    409,
    'STALE',
  )
  need(
    check.baseline?.asset === before.model.hash && check.asset === params.get('after'),
    '模型已更新，重新打开对比即可查看最新版本',
    409,
    'STALE',
  )
  const snap = feedbackPreview(lib, o)
  const model = check.seq ? snap.model : snap.saved
  need(model?.hash === check.asset, '预览已更新，请重新打开对比', 409, 'STALE')
  if (params.get('blob') === 'before') {
    const bytes = lib.get(before.model.hash)
    readHeader(bytes)
    return { bytes }
  }
  const meshes = meshIndex(lib, o.id, before.model.hash, false)
  const parts = check.expected
    .filter((p) => p.triangles && !p.previous)
    .map((p) => ({ id: p.id, label: p.label, prior: meshes.get(p.id) || 0, now: p.triangles }))
  return { before: before.model, after: model, parts, rev: check.rev, seq: check.seq, prior: before.revision }
}
export function evaluateFeedback(lib: Library, o: Order, { preview = false } = {}) {
  const items = changes(lib, o)
  if (!items.length) return []
  const { doc, rev } = lib.read(o.id)
  const forwarded = preview ? relays(lib, o, items) : null
  const defects = preview ? currentDefects(lib, doc) : []
  const snap = preview ? feedbackPreview(lib, o) : null
  const live = snap?.draft && snap.model && snap.source === 'live' ? snap.model : null
  const asset = live ? live.hash : doc.model?.hash
  const physical = new Set(
    (live ? live.components : doc.bom.parts.filter((p) => p.physical !== false)).map((p) => p.id),
  )
  const parts = live
    ? [...live.components, ...doc.bom.parts.filter((p) => !physical.has(p.id))]
    : doc.bom.parts
  let meshes: Map<string, number> | undefined
  return items.map((item) => {
    const required = targets(item, parts)
    if (required.length && asset && !meshes) meshes = meshIndex(lib, o.id, asset, !!live)
    const expected = required.map((t): Expected => {
      if (physical.has(t.id)) return { ...t, triangles: meshes?.get(t.id) || 0 }
      // Earlier drafts are navigation aids only. They can never satisfy
      // geometryFeedback, deliveryFeedback, or the formal review.
      if (live && snap) {
        const frames: Record<string, number> = snap.partFrames ?? {}
        const older = snap.steps.find((v) => v.seq === frames[t.id])
        if (older) {
          try {
            const triangles = meshIndex(lib, o.id, older.hash, true).get(t.id)
            if (triangles) return { ...t, triangles, seq: older.seq, asset: older.hash, previous: true }
          } catch {} // Replaced while reading the history.
        }
        if (snap.saved?.components.some((p) => p.id === t.id)) {
          const triangles = meshIndex(lib, o.id, snap.saved.hash, false).get(t.id)
          if (triangles) return { ...t, triangles, asset: snap.saved.hash, saved: true, previous: true }
        }
      }
      return { ...t, triangles: 0 }
    })
    const absent = expected.filter((t) => !t.triangles)
    const check = seatingFor(o.id) && expected.some((p) => p.id === 'DIMM2_CARD')
    const mounted = check ? mounting(o.id, live ? live.components : doc.bom.parts) : undefined
    const position =
      check && !absent.length && !expected.some((p) => p.previous) && mounted?.pose !== 'mounted'
        ? (mounted && 'reason' in mounted && mounted.reason) || '扩展卡未就位'
        : undefined
    const inspection = (!live && !absent.length && !position && accepted(lib, o, item, doc)) || null
    const relay = forwarded?.get(item.key)
    const baseline = preview ? beforeFeedback(lib, o, item, doc, asset, expected) : undefined
    const reviewIssues = defects
      .filter((x) => expected.some((t) => t.id === x.part))
      .map((x) => ({
        part: x.part,
        role: x.role,
        issue: x.issue,
        at: x.at,
        stage: x.stage,
        rev: defectRevision(lib, o.id, x),
        older: !!x.model && x.model !== asset,
        unchanged: x.blocked,
      }))
      .sort((a, b) => Number(a.older) - Number(b.older) || b.at.localeCompare(a.at))
    return {
      key: item.key,
      at: item.at,
      kind: item.kind,
      note: item.note,
      receipt: item.receipt,
      asset,
      expected,
      rev,
      seq: live && snap ? snap.seq : null,
      ...(relay ? { relay } : {}),
      ...(baseline ? { baseline } : {}),
      ...(reviewIssues.length ? { reviewIssues } : {}),
      ...(position ? { position } : {}),
      status:
        live && (absent.length || expected.some((t) => t.previous))
          ? 'partial'
          : position
            ? 'unseated'
            : absent.length
              ? 'missing'
              : inspection
                ? 'verified'
                : live
                  ? 'preview'
                  : asset
                    ? 'pending'
                    : 'waiting',
      inspection,
    }
  })
}
export function geometryFeedback(lib: Library, o: Order) {
  const issues = evaluateFeedback(lib, o).flatMap((t) =>
    t.position
      ? [t.position]
      : t.expected
          .filter((q) => !q.triangles)
          .map((q) => '反馈「' + t.note.slice(0, 80) + '」尚缺 ' + q.label + ' 的实体网格 (' + q.id + ')'),
  )
  return issues.length
    ? { ok: false, issues, metrics: { rework: [{ role: 'model', issue: issues.join('。').slice(0, 460) }] } }
    : null
}
export function deliveryFeedback(lib: Library, o?: Order) {
  const items = o ? evaluateFeedback(lib, o) : []
  const issues = items
    .filter((t) => t.status !== 'verified')
    .map((t) => '缺少逐条反馈复验 ' + t.key + ' ' + t.note.slice(0, 110))
  return { ok: !issues.length, issues, count: items.length }
}
export function feedbackTools(ctx: JobContext, observed: Set<string>) {
  const { lib, order: o } = ctx
  if (ctx.role !== 'visual' || !changes(lib, o).length) return
  ctx.tool(
    'review_feedback',
    '查看当前用户建模反馈与缺件验收对象。每条均需当前 GLB 的独立视图。',
    z.strictObject({}),
    () => evaluateFeedback(lib, o),
  )
  ctx.tool(
    'review_response',
    '逐项核对意见。仅使用本会话实际读到的 review_frame，缺件逐个用 detail 观察。与真实需求不符则退回工序。',
    z.strictObject({
      key: z.string().min(1).max(96),
      views: z.array(digest).min(1).max(32),
      outcome: z.enum(['matched', 'return']),
      review: z.string().trim().min(15).max(740),
      limits: z.string().trim().min(4).max(400),
    }),
    (p) => {
      const item = requireValue(
        changes(lib, o).find((q) => q.key === p.key),
        '需要当前任务上的原意见',
      )
      need(ctx.session && ctx.session !== o.tasks?.model?.session, '需要独立检查工位')
      const doc = ctx.read().doc
      const checked = evaluateFeedback(lib, o).find((v) => v.key === p.key)
      need(doc.model && checked, 'Missing feedback model')
      const asset = doc.model.hash
      const views = [...new Set(p.views)]
      const frames = views.map((v) => {
        const f = get(lib, o.id, 'frame', v)
        need(
          observed.has(v) && f && f.binding === binding(doc) && f.model === asset && lib.present(f.image),
          '需要本轮刚查看过的实拍对照图',
        )
        return f
      })
      if (p.outcome === 'matched') {
        need(checked.status !== 'missing', '存在未修复的缺件')
        need(!checked.position, checked.position || '装配错位')
        need(
          frames.every((f) => !f.issues?.length),
          '请核实视角、证据和可见程度，存在问题的视图不能用于通过复验',
        )
        for (const x of checked.expected)
          need(
            frames.some(
              (f) => f.view === 'detail' && f.query?.part === x.id && (f.camera?.partPixels ?? 0) >= 1600,
            ),
            '请对 ' + x.id + ' 的可见实体做特写',
          )
      }
      const data = { ...p, views, at: now(), session: ctx.session, stamp: fingerprint(item, doc) }
      lib.cache(keyOf(o, item), { ...data, proof: hash(data) })
      return { ok: p.outcome === 'matched', key: p.key, views: views.length, asset: doc.model.hash }
    },
  )
}
export const feedbackInstruction =
  '请用 review_feedback 读所有尚无匹配结论的用户意见。对每条意见单独核查，缺失实体逐件用 review_frame 选 detail、part 和真实原片检查，说明可证实的修改和仍属推断的边界。用 review_response 提交该意见和本轮实际核对的 frame。若不满足则调用 review_rework 明确退回，不得因为一般视图已通过而略过。'
