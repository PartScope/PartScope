interface Attribution {
  digest: string
  by: string
}
interface EventDetail {
  text?: string
  message?: string
  seq?: number
  parts?: number
  hash?: string
  label?: string
  partial?: boolean
  goal?: string
  feedback?: string
  session?: string
  issues?: string[]
  fixes?: { role: string; issue?: string; detail?: string }[]
}
export interface TimelineItem {
  id: string
  at: string
  seq: number
  role: string
  kind: string
  text: string
  legacyRole?: string
  detail?: EventDetail
}
interface EventRow {
  seq: number
  at: string
  role: string
  kind: string
  note: string
  detail: string
}
interface Investigation {
  id: string
  state: string
  feedback: string
  goal: string
  session: string
  message: string
}
import type { SQLOutputValue } from 'node:sqlite'
import type { Order, Feedback } from './types.ts'
import type { Orders } from './store.ts'
// Read-only projection of the order journal. The feedback stream stays
// separate: a later task starting is not evidence that a remark was delivered.
import { hash, need, requireValue, safeId } from '../util.ts'
import { fourRole } from './plan.ts'

const origin = (key: string, seq: number) => 'crew/feedback-origin/1/' + key + '/' + seq
const roleAt = (o: Order, r: string) => (o.workflow === 4 || o.tasks?.collect ? fourRole(r) : r)
const asRole = <T extends { role: string }>(o: Order, item: T): T & { legacyRole?: string } => {
  const role = roleAt(o, item.role)
  return role === item.role ? item : { ...item, role, legacyRole: item.role }
}
const matches = (o: Order, f: Feedback, e: Record<string, SQLOutputValue>) =>
  f.at === e.at &&
  f.note === e.note &&
  (f.legacyRole ? f.legacyRole === e.role : f.role === e.role || f.role === roleAt(o, String(e.role)))
const credited = (f?: Feedback) => typeof f?.by === 'string' && !!f.by.trim()
const fingerprint = (o: Order, event: Record<string, SQLOutputValue>) =>
  hash({ project: o.id, order: o.key, event })
const original = (store: Orders, key: string, seq: number) =>
  store.db
    .prepare(
      "SELECT seq,job,at,role,kind,note,detail FROM crew_events WHERE job=? AND seq=? AND kind='feedback'",
    )
    .get(key, seq)

// Local, explicit migration only. There is no route or agent tool for this.
// The separate stamp contains no message body, worker ID or delivery claim.
export function confirmFeedback(store: Orders, key: string, seq: number, expectedDigest: string) {
  const o = store.load(safeId(key))
  need(o.key === key && o.id && Number.isSafeInteger(seq) && seq > 0, '需要原始工单及反馈序号')
  const event = requireValue(original(store, key, seq), '原始反馈不存在')
  const digest = fingerprint(o, event)
  need(digest === expectedDigest, '当前工单或原始反馈指纹不符')
  const targets = (o.feedback || []).filter((f) => matches(o, f, event))
  need(targets.length === 1 && !credited(targets[0]), '仅可确认未署名且唯一的历史反馈')
  const address = origin(key, seq),
    prior = store.lib.cache(address) as Attribution | undefined
  need(!prior || (prior.by === 'user' && prior.digest === digest), '已有不同的归属记录')
  if (!prior) store.lib.cache(address, { digest, by: 'user' })
  return { seq, digest }
}
export function feedbackForDisplay(store: Pick<Orders, 'lib' | 'db'>, o: Order) {
  const rows = o.feedback || []
  const display = (f: Feedback) => asRole(o, { ...f })
  if (rows.every(credited)) return rows.map(display)
  const confirmed = new Set<undefined | Feedback>()
  const events = store.db
    .prepare("SELECT seq,job,at,role,kind,note,detail FROM crew_events WHERE job=? AND kind='feedback'")
    .all(o.key)
  for (const event of events) {
    const stamp = store.lib.cache(origin(o.key, Number(event.seq))) as Attribution | undefined
    if (stamp?.by !== 'user' || stamp.digest !== fingerprint(o, event)) continue
    const targets = rows.filter((f) => matches(o, f, event))
    if (targets.length === 1) confirmed.add(targets[0])
  }
  return rows.map((f) => display(credited(f) ? f : { ...f, by: confirmed.has(f) ? 'user' : 'legacy' }))
}

const short = (s: unknown, max = 1800) => (typeof s === 'string' && s.length <= max && s.trim() ? s : '')
function parse(s: string): EventDetail {
  try {
    const value: unknown = JSON.parse(s)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as EventDetail
  } catch {}
  return {}
}
function completion(o: Order, e: EventRow, d: EventDetail, last: Map<string, number>) {
  const text = short(d.message)
  if (!text || !Object.hasOwn(o.tasks || {}, e.role)) return text
  const t = o.tasks[e.role]!,
    full = short(t.message)
  // The controller saves only the first 540 characters in the event and
  // keeps the current completion in the task. Never backfill a prior attempt.
  if (
    t.state !== 'done' ||
    !full.startsWith(text) ||
    full.length <= text.length ||
    last.get(e.role) !== e.seq
  )
    return text
  if (t.finished) {
    const elapsed = Date.parse(e.at) - Date.parse(t.finished)
    if (!Number.isFinite(elapsed) || elapsed < 0 || elapsed > 5000) return text
  }
  return full
}

function investigation(store: Orders, o: Order, e: EventRow, d: EventDetail) {
  // A possibly repeated investigation of the same topic can reuse the cache
  // key. Only a matching attempt may expand an abbreviated result.
  const text = short(e.note)
  if (e.kind !== 'finding' || text.length !== 800 || !d.session || !short(d.feedback) || !short(d.goal))
    return text
  try {
    const snapshot = store.lib.cache('crew/lead/' + o.key + '/' + hash([d.feedback, d.goal]).slice(0, 18)) as
      Investigation | undefined
    if (
      snapshot?.id === o.id &&
      snapshot.state === 'done' &&
      snapshot.feedback === d.feedback &&
      snapshot.goal === d.goal &&
      snapshot.session === d.session &&
      short(snapshot.message, 3000).startsWith(text)
    )
      return snapshot.message
  } catch {}
  return text
}

function message(store: Orders, o: Order, e: EventRow, last: Map<string, number>) {
  const { seq, at, role, kind } = e,
    d = parse(e.detail)
  let text = short(e.note),
    detail: EventDetail | undefined
  if (kind === 'note') text = short(d.text, 2600)
  else if (kind === 'done') text = completion(o, e, d, last)
  else if (kind === 'review' && role === 'deliver' && short(d.message)) text = short(d.message)
  else if (kind === 'frame') {
    detail = {}
    if (typeof d.seq === 'number' && Number.isSafeInteger(d.seq) && d.seq >= 0) detail.seq = d.seq
    if (typeof d.parts === 'number' && Number.isSafeInteger(d.parts) && d.parts >= 0) detail.parts = d.parts
    if (typeof d.hash === 'string' && /^[a-f0-9]{64}$/.test(d.hash)) detail.hash = d.hash
    if (short(d.label, 420)) detail.label = d.label
    if (typeof d.partial === 'boolean') detail.partial = d.partial
    if (!text) text = detail.label ?? ''
  } else if (kind === 'issue' && Array.isArray(d.issues)) {
    const issues = d.issues.filter((s) => short(s, 960)).slice(0, 6)
    if (issues.length) detail = { issues }
  } else if (kind === 'rework' && Array.isArray(d.fixes)) {
    const fixes = d.fixes
      .filter((q) => short(q?.role, 60) && short(q?.issue || q?.detail, 960))
      .map((q) => asRole(o, { role: q.role, issue: q.issue || q.detail }))
    if (fixes.length) detail = { fixes }
  } else if (['research', 'finding', 'investigationError'].includes(kind)) {
    text = investigation(store, o, e, d)
    detail = {}
    if (short(d.goal, 1100)) detail.goal = d.goal
    if (short(d.feedback, 60) && o.feedback?.some((x) => x.at === d.feedback)) detail.feedback = d.feedback
  }
  if (!text) return null
  const item: TimelineItem = { id: 'event-' + seq, at, seq, role: role || 'workflow', kind, text }
  if (detail && Object.keys(detail).length) item.detail = detail
  return asRole(o, item)
}

export function timeline(store: Orders, o: Order, before: number | string = 0, limit: number | string = 48) {
  const key = safeId(o.key),
    db = store.db
  const cursor = Number.isSafeInteger(+before) && +before > 0 ? +before : Number.MAX_SAFE_INTEGER
  const n = Number.isSafeInteger(+limit) && +limit > 0 ? Math.min(120, +limit) : 48
  const last = new Map(
    db
      .prepare("SELECT role,max(seq) seq FROM crew_events WHERE job=? AND kind='done' GROUP BY role")
      .all(key)
      .map((x) => [String(x.role), Number(x.seq)]),
  )
  // Filter in SQLite first. A lengthy run of tool calls must neither empty
  // the visible page nor consume the pagination cursor. Use one visible row
  // of lookahead so older pages end precisely at the last real message.
  const rows: Iterable<Record<string, SQLOutputValue>> = db
    .prepare(
      `SELECT seq,at,role,kind,note,
  CASE WHEN length(detail)<=24000 OR (kind='rework' AND length(detail)<=320000) THEN detail ELSE '{}' END detail
  FROM crew_events WHERE job=? AND seq<? AND kind IN
   ('note','done','issue','rework','advance','scopeDone','review','blocked','research','finding','investigationError','frame')
  ORDER BY seq DESC`,
    )
    .iterate(key, cursor)
  const items: TimelineItem[] = []
  let older = 0
  for (const e of rows) {
    const item = message(
      store,
      o,
      {
        seq: Number(e.seq),
        at: String(e.at),
        role: String(e.role),
        kind: String(e.kind),
        note: String(e.note),
        detail: String(e.detail),
      },
      last,
    )
    if (!item) continue
    if (items.length === n) {
      older = items.at(-1)!.seq
      break
    }
    items.push(item)
  }
  return { items: items.reverse(), before: older }
}
