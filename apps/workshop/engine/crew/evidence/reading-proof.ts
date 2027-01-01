import { z } from 'zod'
import type { Source, Project, Fact } from '../../project-types.ts'
// Readings remain observations on the native raster. The quote is a
// machine-checkable image locator, never a fabricated document transcript.
import type { Library } from '../../library.ts'
import { need, uid } from '../../util.ts'
interface ReadingSource {
  readonly db: Pick<Library['db'], 'prepare'>
  cache(key: string): unknown
}
const reading = z.object({
  kind: z.enum(['label', 'mechanical']),
  authority: z.string().optional(),
  doc: z.string(),
  sku: z.string(),
  source: z.string(),
  file: z.string(),
  page: z.number(),
  raster: z.string(),
  box: z.array(z.number()).length(4),
  angle: z.number(),
  region: z.string(),
  feature: z.string(),
  first: z.string(),
  second: z.string(),
  thread: z.string(),
  model: z.string(),
  seal: z.string(),
})
const prefix = '区域盲读记录/1 '
export const opticalDocument = (s: Source) =>
  s?.format === 'pdf' &&
  (s.owner === 'maker' ||
    (s.owner === 'review' && s.role === 'drawing' && s.url?.startsWith('https://') && s.origin?.length > 3))
export const visualReading = (f: Pick<Fact, 'quote'>) =>
  typeof f?.quote === 'string' && f.quote.startsWith(prefix)
export const tagReading = (body: Omit<z.output<typeof reading>, 'seal'>) =>
  prefix + JSON.stringify({ ...body, seal: uid('reading') })
export function checkedReading(doc: Project, f: Fact) {
  need(visualReading(f), '缺少区域盲读记录')
  const { seal, ...p } = reading.parse(JSON.parse(f.quote.slice(prefix.length)))
  const source = doc.sources.find((s) => s.id === f.source && !s.quarantine)
  const origin = doc.sources.find((s) => s.id === p.source && !s.quarantine)
  need(
    source?.format === 'image' &&
      origin &&
      p.doc === doc.id &&
      p.sku === doc.identity.sku &&
      Array.isArray(p.box) &&
      p.box.length === 4 &&
      p.box.every((n, i) => n === f.box?.[i]) &&
      p.feature === f.field &&
      p.first === p.second &&
      p.first &&
      typeof seal === 'string' &&
      p.model === 'gpt-6.3-astra' &&
      /^[0-9a-f]{16}$/.test(p.thread) &&
      typeof p.region === 'string' &&
      p.region.length > 0 &&
      f.level === 'observed',
    '读图依据、框或独立复读信息不匹配',
  )
  if (p.kind === 'label') {
    need(
      !source.parent &&
        p.page === 1 &&
        source.id === origin.id &&
        p.first === doc.identity.sku &&
        p.first === f.value &&
        f.field === '实物料号 · ' + origin.id,
      '实物料号与原图不一致',
    )
  } else {
    need(
      p.kind === 'mechanical' &&
        opticalDocument(origin) &&
        source.parent?.source === origin.id &&
        source.parent.page === p.page &&
        p.first + ' mm' === f.value &&
        f.field.startsWith('板边机械基准 · '),
      '机械图纸读数的原件页或数值不匹配',
    )
  }
  return { p, source, origin, seal }
}
export const authority = (s: Source) => s.id
const labelField = (f: Fact) => /^实物料号(?:\s*·|$)/.test(f.field)
const context = (doc: Project, f: Fact, origin: Source) =>
  JSON.stringify([
    doc.id,
    doc.identity.sku,
    f.id,
    f.source,
    origin.id,
    f.field,
    f.value,
    f.box,
    f.page,
    f.batch,
    f.quote,
  ])
const receipt = (doc: Project, seal: string) => 'crew/readings/1/' + doc.id + '/' + seal

// Older jobs can be in flight when the host is upgraded. Their existing
// append-only work logs and original revision must independently document
// a successful isolated read. Never manufacture a replacement event or
// restore an unlogged observation by trusting the JSON printed in a quote.
function archivedRun(
  lib: Pick<ReadingSource, 'db'>,
  doc: Project,
  f: Fact,
  { p, origin }: ReturnType<typeof checkedReading>,
) {
  try {
    const db = lib.db
    const starts = db
      .prepare(
        "SELECT e.job,e.seq FROM crew_events e JOIN crew_orders o ON o.key=e.job WHERE o.project=? AND e.role IN ('facts','collect') AND e.kind='thread' AND json_extract(e.detail,'$.thread')=? AND json_extract(e.detail,'$.model')=? LIMIT 2",
      )
      .all(doc.id, p.thread, p.model)
    if (starts.length !== 1 || !starts[0]) return false
    const { job, seq } = starts[0]
    if (typeof job !== 'string' || typeof seq !== 'number') return false
    const prev = db
      .prepare(
        "SELECT kind FROM crew_events WHERE job=? AND role IN ('facts','collect') AND seq<? ORDER BY seq DESC LIMIT 1",
      )
      .get(job, seq)
    if (prev?.kind !== 'reading') return false
    const rows = db
      .prepare(
        "SELECT kind,detail FROM crew_events WHERE job=? AND role IN ('facts','collect') AND seq>? AND kind IN ('start','reading','thread','result','revision') ORDER BY seq LIMIT 12",
      )
      .all(job, seq)
    const end = rows.findIndex((e) => e.kind !== 'revision')
    const rowEnd = rows[end]
    if (end <= 0 || rowEnd?.kind !== 'result' || typeof rowEnd.detail !== 'string') return false
    const result = z.object({ name: z.string(), ok: z.boolean() }).parse(JSON.parse(rowEnd.detail))
    if (result.name !== 'evidence_reading' || result.ok !== true) return false
    const revision = db.prepare('SELECT content FROM revisions WHERE id=? AND rev=?')
    for (const row of rows.slice(0, end)) {
      if (typeof row.detail !== 'string') continue
      const { rev } = z.object({ rev: z.number() }).parse(JSON.parse(row.detail))
      if (!Number.isInteger(rev) || rev < 2) continue
      const snap = revision.get(doc.id, rev),
        before = revision.get(doc.id, rev - 1)
      if (typeof snap?.content !== 'string' || typeof before?.content !== 'string') continue
      const then: Project = JSON.parse(snap.content),
        previous: Project = JSON.parse(before.content)
      const candidate = then.facts.find((v) => v.id === f.id && v.status === 'candidate')
      if (!candidate || previous.facts.some((v) => v.id === f.id)) continue
      const original = then.sources.find((s) => s.id === p.source)
      if (original && context(then, candidate, original) === context(doc, f, origin)) return true
    }
  } catch {}
  return false
}
export function recordReading(lib: Library, doc: Project, f: Fact) {
  const { seal, p, origin } = checkedReading(doc, f)
  need(p.authority && f.status === 'candidate', '仅能登记已落盘的本轮原始盲读候选')
  const key = receipt(doc, seal),
    proof = context(doc, f, origin)
  const stored = lib.cache(key)
  need(
    !stored || (typeof stored === 'object' && 'proof' in stored && stored.proof === proof),
    '同一盲读记录已关联其他候选',
  )
  if (!stored) lib.cache(key, { proof })
}
export function registeredReading(lib: ReadingSource, doc: Project, f?: Fact) {
  need(f, 'Missing reading')
  const v = checkedReading(doc, f)
  const entry = lib.cache(receipt(doc, v.seal))
  need(
    (entry && typeof entry === 'object' && 'proof' in entry && entry.proof === context(doc, f, v.origin)) ||
      archivedRun(lib, doc, f, v),
    '独立读图任务与本机归档不匹配，请恢复工单日志或重新复读',
  )
  return v
}
// Return only the proof bound to this exact project and source. Archived
// work logs are replayed by registeredReading when the original host worker
// predates the local index. A transfer never writes to the source library.
export function readingStamp(lib: ReadingSource, doc: Project, f: Fact) {
  need(f.status === 'accepted', '只能同步已复核的读数')
  const { seal, origin } = registeredReading(lib, doc, f)
  return { key: receipt(doc, seal), proof: context(doc, f, origin) }
}
export function readingIssues(lib: ReadingSource, doc: Project) {
  const issues: string[] = []
  for (const f of doc.facts) {
    if (f.status !== 'accepted') continue
    if (!visualReading(f)) {
      if (
        labelField(f) ||
        (/^板边机械基准(?:\s*·|$)/.test(f.field) &&
          doc.sources.find((s) => s.id === f.source)?.format === 'image')
      )
        issues.push(f.id + ' 缺少独立读图凭据')
      continue
    }
    try {
      const { p } = registeredReading(lib, doc, f)
      if (p.kind === 'label')
        need(
          verifiedLabel(
            lib,
            doc,
            doc.sources.find((s) => s.id === f.source),
          ),
          '同图料号未全部核准或互相冲突',
        )
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      issues.push(f.id + ' ' + e.message)
    }
  }
  return issues
}
export function verifiedLabel(lib: ReadingSource, doc: Project, source?: Pick<Source, 'id'>) {
  if (!source) return null
  const rows = doc.facts.filter((f) => f.source === source.id && f.status !== 'rejected' && labelField(f))
  if (!rows.length) return null
  for (const f of rows) {
    if (f.status !== 'accepted' || f.value !== doc.identity.sku) return null
    try {
      if (registeredReading(lib, doc, f).p.kind !== 'label') return null
    } catch {
      return null
    }
  }
  return rows[0]?.id ?? null
}
