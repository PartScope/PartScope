import type { OrderInput, Order } from './types.ts'
import type { Library } from '../library.ts'
import { installReservations } from './reservations.ts'
import { initInbox } from './inbox.ts'
import { need, requireValue, normalize, now, safeId, text, uid } from '../util.ts'
import { requested } from '../astra.ts'
import { table, orderSummary, asFour } from './plan.ts'
// The owning server renews the lease while its app-server threads work.
// Losing a lease invalidates every mutating tool in that process.
function parseOrder(raw: unknown): Order {
  need(typeof raw === 'string', '工单缺少内容')
  const o: unknown = JSON.parse(raw)
  need(
    o &&
      typeof o === 'object' &&
      'key' in o &&
      typeof o.key === 'string' &&
      'tasks' in o &&
      o.tasks &&
      typeof o.tasks === 'object',
    '无效的工单记录',
  )
  return o as Order
}
export class Orders {
  readonly lib: Library
  readonly db: Library['db']
  readonly owner: string
  constructor(lib: Library) {
    this.lib = lib
    this.db = lib.db
    this.owner = uid('foreman')
    initInbox(this.db)
    this.db.exec(`
   CREATE TABLE IF NOT EXISTS crew_orders(
    key TEXT PRIMARY KEY, project TEXT NOT NULL DEFAULT '', query TEXT NOT NULL, state TEXT NOT NULL, at TEXT NOT NULL,
    owner TEXT NOT NULL DEFAULT '', until_ms INTEGER NOT NULL DEFAULT 0, version INTEGER NOT NULL, payload TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS crew_project ON crew_orders(project,at DESC);
   CREATE TABLE IF NOT EXISTS crew_events(seq INTEGER PRIMARY KEY, job TEXT NOT NULL, at TEXT NOT NULL, role TEXT NOT NULL,
    kind TEXT NOT NULL, note TEXT NOT NULL, detail TEXT NOT NULL);
   CREATE INDEX IF NOT EXISTS crew_log ON crew_events(job,seq);
   CREATE TABLE IF NOT EXISTS crew_seats (
     slot INTEGER PRIMARY KEY CHECK(slot BETWEEN 1 AND 8),
     job TEXT NOT NULL UNIQUE REFERENCES crew_orders(key) ON DELETE CASCADE, since TEXT NOT NULL);
   CREATE TRIGGER IF NOT EXISTS crew_leave_seat AFTER UPDATE OF state ON crew_orders
    WHEN NEW.state NOT IN ('running','queued') AND EXISTS (SELECT 1 FROM crew_seats WHERE job=NEW.key)
    BEGIN
     INSERT INTO crew_events(job,at,role,kind,note,detail)
       SELECT job,NEW.at,'','unseat','释放固定工位 '||slot,json_object('slot',slot,'state',NEW.state) FROM crew_seats WHERE job=NEW.key;
     DELETE FROM crew_seats WHERE job=NEW.key;
    END;
  `)
    installReservations(lib)
  }
  load(key: string) {
    return asFour(this.loadSaved(key))
  }
  // View leases must check the evidence and phase of the saved workflow.
  loadSaved(key: string) {
    const row = requireValue(
      this.db.prepare('SELECT payload,version FROM crew_orders WHERE key=?').get(safeId(key)),
      '没有此建模任务',
      404,
    )
    return { ...parseOrder(row.payload), version: Number(row.version) }
  }
  forProject(id: string) {
    const value = this.db
      .prepare('SELECT key FROM crew_orders WHERE project=? ORDER BY at DESC LIMIT 1')
      .get(safeId(id))?.key
    return typeof value === 'string' ? value : undefined
  }
  list() {
    return this.db
      .prepare(
        "SELECT payload FROM crew_orders ORDER BY CASE WHEN state IN ('running','queued') THEN 0 ELSE 1 END, at DESC LIMIT 140",
      )
      .all()
      .map((row) => orderSummary(parseOrder(row.payload)))
  }
  events(key: string, after = 0, limit = 110) {
    const q = this.db
      .prepare(
        'SELECT seq,at,role,kind,note,detail FROM crew_events WHERE job=? AND seq>? ORDER BY seq DESC LIMIT ?',
      )
      .all(safeId(key), Math.max(0, Number(after) || 0), limit)
    return q.reverse().map((e) => ({ ...e, detail: JSON.parse(String(e.detail)) as unknown }))
  }
  detail(key: string) {
    const o = this.load(key)
    return { ...o, events: this.events(key) }
  }
  log(o: Pick<Order, 'key'>, role: string, kind: string, note: string, detail: unknown = {}) {
    const stamp = now()
    this.db
      .prepare('INSERT INTO crew_events(job,at,role,kind,note,detail) VALUES(?,?,?,?,?,?)')
      .run(o.key, stamp, role, kind, String(note || '').slice(0, 800), JSON.stringify(detail))
  }
  save(o: Order, admin = false) {
    const { version, ...payload } = o
    need(typeof version === 'number' && Number.isInteger(version), '无效任务版本')
    payload.at = now()
    const q = this.db
      .prepare(
        `UPDATE crew_orders SET at=?,project=?,state=?,payload=?,version=version+1 WHERE key=? AND version=? AND (owner=? OR until_ms<? OR ?=1)`,
      )
      .run(payload.at, o.id, o.state, JSON.stringify(payload), o.key, version, this.owner, Date.now(), +admin)
    need(q.changes, '工作流已在其他窗口更新。请刷新当前记录。', 409, 'CREW_STALE')
    Object.assign(o, { at: payload.at, version: version + 1 })
    return o
  }
  enqueue(input: OrderInput) {
    const query = text(input.query, '产品名称', 210, true).replace(/\s+/g, ' ')
    need(query.length > 1, '请填写完整产品名称')
    const id = input.id ? safeId(input.id) : ''
    const source = id ? this.lib.read(id) : null
    if (source) {
      need(!source.doc.sandbox && !source.doc.optics && !source.doc.approval, '请选择未签核的正式制作工单')
    }
    const normalized = normalize(query)
    return this.lib.tx(() => {
      const match = this.db
        .prepare(
          "SELECT key FROM crew_orders WHERE (query=? OR (project<>'' AND project=?)) AND state NOT IN ('cancelled','signed') ORDER BY at DESC LIMIT 1",
        )
        .get(normalized, id)
      if (match) return { ...this.load(String(match.key)), reused: true }
      const at = now(),
        key = uid('run')
      const o: Order = {
        key,
        id,
        query,
        created: at,
        at,
        name: source?.doc.identity.name || query,
        rev: source?.rev || 0,
        model: requested,
        source: input.source || 'name',
        workflow: 4,
        tasks: table(),
        state: 'queued',
        last: '工单已保存，等待识别型号',
        workers: 0,
        round: 0,
        feedback: [],
        usage: { total: 0, cached: 0, output: 0 },
        review: null,
      }
      // New work always uses the same four-stage harness.
      if (typeof input.prepare === 'function') input.prepare(o)
      this.db
        .prepare('INSERT INTO crew_orders(key,project,query,state,at,version,payload) VALUES(?,?,?,?,?,1,?)')
        .run(key, id, normalized, o.state, at, JSON.stringify(o))
      this.log(o, '', 'new', o.last)
      return { ...o, version: 1 }
    })
  }
  // An explicit one-shot rolling transfer can only claim the observed
  // owner and revision. Prevent independent upgraders bouncing a job back.
  transfer(key: string, previous: string, version: number, includeStarting = false, scope = 'workcell') {
    if (!previous || previous === this.owner) return false
    return this.lib.tx(() => {
      const r = this.db.prepare('SELECT owner,version FROM crew_orders WHERE key=?').get(key)
      if (!r || r.owner !== previous || r.version !== version) return false
      const o = this.load(key)
      if (
        !['running', 'queued'].includes(o.state) ||
        (scope === 'catalogue' ? !!o.plugin : scope !== 'workcell' || o.plugin !== 'workcell')
      )
        return false
      const active = Object.values(o.tasks).filter((t) => t.state === 'running')
      if (o.workers !== active.length || active.length > 1) return false
      if (
        active.some(
          (t) =>
            !includeStarting ||
            t.thread ||
            t.calls ||
            t.reading ||
            Date.now() - Date.parse(t.started ?? '') > 275 ||
            t.activity !== '启动独立线程',
        )
      )
        return false
      if (
        this.db
          .prepare("SELECT 1 FROM crew_events WHERE job=? AND kind='transfer' AND at>=? LIMIT 1")
          .get(key, new Date(Date.now() - 60000).toISOString())
      )
        return false
      const moved = this.db
        .prepare('UPDATE crew_orders SET owner=?,until_ms=? WHERE key=? AND version=? AND owner=?')
        .run(this.owner, Date.now() + 45000, key, version, previous)
      if (moved.changes) {
        // The scheduler may have reserved a start without ever connecting
        // to the worker. Undo only that reservation in this same transaction.
        const task = active[0]
        if (task) {
          task.state = 'queued'
          task.tries = Math.max(0, task.tries - 1)
          task.attempts = Math.max(0, task.attempts - 1)
          task.activity = ''
          o.workers = 0
          if (o.budget) o.budget.starts = Math.max(0, o.budget.starts - 1)
          this.save(o)
        }
        this.log(o, task?.role || '', 'transfer', '执行工位已交接，沿用当前返工清单与剩余次数', {
          reservation: task?.session,
        })
      }
      return !!moved.changes
    })
  }
  claim(key: string) {
    const stamp = Date.now()
    return !!this.db
      .prepare(
        "UPDATE crew_orders SET owner=?,until_ms=? WHERE key=? AND state IN ('queued','running') AND (owner=? OR until_ms<?)",
      )
      .run(this.owner, stamp + 45000, key, this.owner, stamp).changes
  }
  owns(o: Order) {
    const row = this.db.prepare('SELECT version,owner,state FROM crew_orders WHERE key=?').get(o.key)
    return (
      row?.owner === this.owner &&
      row.version === o.version &&
      ['queued', 'running'].includes(String(row.state))
    )
  }
  renew() {
    this.db
      .prepare("UPDATE crew_orders SET until_ms=? WHERE owner=? AND state IN ('queued','running')")
      .run(Date.now() + 45000, this.owner)
  }
  release(key: string) {
    this.db.prepare("UPDATE crew_orders SET owner='',until_ms=0 WHERE key=? AND owner=?").run(key, this.owner)
  }
  active() {
    return this.db
      .prepare("SELECT key FROM crew_orders WHERE state IN ('queued','running') ORDER BY at ASC")
      .all()
      .map((r) => String(r.key))
  }
  markEvent(o: Order, role: string, kind: string, note: string, details: unknown = {}) {
    o.last = note
    this.lib.tx(() => {
      this.save(o)
      this.log(o, role, kind, note, details)
    })
  }
}
