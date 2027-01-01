import type { DatabaseSync } from 'node:sqlite'
import type { Foreman } from './controller.ts'
import type { Order } from './types.ts'
// The secondary photo queue never claims, advances or re-versions a main
// order. A short lease consumes one ordinary worker slot through both turns.
import { need, uid } from '../util.ts'

const ttl = 45000
export function externalActive(db: DatabaseSync) {
  if (!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='crew_view_leases'").get())
    return 0
  return Number(
    db.prepare('SELECT count(*) AS n FROM crew_view_leases WHERE expires>?').get(Date.now())?.n ?? 0,
  )
}

function install(db: DatabaseSync) {
  db.exec(`CREATE TABLE IF NOT EXISTS crew_view_leases(
  project TEXT PRIMARY KEY, job TEXT UNIQUE NOT NULL, token TEXT UNIQUE NOT NULL,
  owner TEXT NOT NULL, expires INTEGER NOT NULL)`)
}

// Count other processes from the main queue, local workers from the
// in-memory scheduler, and readers from whichever snapshot is larger.
export function roomForViews(foreman: Foreman, limit: number) {
  const active = externalActive(foreman.lib.db)
  const rows = foreman.lib.db
    .prepare(
      "SELECT owner,COALESCE(sum(json_extract(payload,'$.workers')),0) AS n FROM crew_orders WHERE state='running' AND until_ms>? GROUP BY owner",
    )
    .all(Date.now())
  let local = foreman.pending.size + foreman.readers,
    foreign = 0
  for (const row of rows)
    if (row.owner === foreman.store.owner) local = Math.max(local, Number(row.n))
    else foreign += Number(row.n)
  // Leave the next slot available to the main pipeline or a blind reading.
  return Math.max(0, Math.min(limit - active, foreman.width - 1 - foreign - local - active))
}

export function reserveView(foreman: Foreman, limit: number, order: Order, validate: () => void) {
  const { lib, store } = foreman,
    db = lib.db
  const token = uid('view-slot')
  return lib.tx(() => {
    install(db)
    const now = Date.now()
    db.prepare('DELETE FROM crew_view_leases WHERE expires<=?').run(now)
    if (!roomForViews(foreman, limit)) return
    validate()
    const held = db
      .prepare('INSERT OR IGNORE INTO crew_view_leases(project,job,token,owner,expires) VALUES(?,?,?,?,?)')
      .run(order.id, order.key, token, store.owner, now + ttl)
    if (!held.changes) return
    const owns = () =>
      Number(
        db
          .prepare('SELECT expires FROM crew_view_leases WHERE token=? AND owner=? AND project=? AND job=?')
          .get(token, store.owner, order.id, order.key)?.expires,
      ) > Date.now()
    return {
      assert() {
        need(owns(), '多图工位已由其他进程接管', 409, 'LOST_VIEW')
      },
      renew() {
        const stamp = Date.now()
        need(
          db
            .prepare('UPDATE crew_view_leases SET expires=? WHERE token=? AND owner=? AND expires>?')
            .run(stamp + ttl, token, store.owner, stamp).changes,
          '多图工位租约已失效',
          409,
          'LOST_VIEW',
        )
      },
      release() {
        db.prepare('DELETE FROM crew_view_leases WHERE token=? AND owner=?').run(token, store.owner)
      },
    }
  })
}
