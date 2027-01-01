import type { DatabaseSync } from 'node:sqlite'
import type { Orders } from './store.ts'
// A workstation is leased to an order, never to a phase. Persistent across
// process turnover, thread restarts, feedback and retry backoff. The terminal
// transition releases it in the same transaction that changes order state.
import { now, need } from '../util.ts'
export const capacity = 8
const seats = (db: DatabaseSync) => db.prepare('SELECT slot,job,since FROM crew_seats ORDER BY slot').all()
export const roster = (db: DatabaseSync) =>
  new Map(seats(db).map((s) => [String(s.job), { slot: Number(s.slot), since: String(s.since) }]))
export function assignSeats(store: Orders, seed: string[] = []) {
  const { lib, db } = store
  const current = roster(db)
  if (current.size === capacity && !seed.length) return current
  return lib.tx(() => {
    const occupied = roster(db)
    const used = new Set([...occupied.values()].map((s) => s.slot))
    const targets = db
      .prepare(
        `SELECT key,project,
      COALESCE(json_extract(payload,'$.workers'),0) AS busy,
      COALESCE(json_extract(payload,'$.renewal.priority'),0) AS priority,
      COALESCE(json_extract(payload,'$.created'),at) AS born
    FROM crew_orders WHERE state IN ('queued','running')
      AND NOT EXISTS(SELECT 1 FROM crew_seats WHERE job=crew_orders.key)
    ORDER BY (busy>0) DESC,priority,born,rowid`,
      )
      .all()
      .map((t) => ({ key: String(t.key), project: String(t.project) }))
    if (seed.length) {
      need(
        !occupied.size && seed.length <= capacity && new Set(seed).size === seed.length,
        '首批工位已分配或产品重复',
      )
      need(
        seed.every((id) => targets.some((t) => t.project === id)),
        '只能保留在制或已排队的产品',
      )
      targets.sort(
        (a, b) =>
          (seed.includes(a.project) ? seed.indexOf(a.project) : 99) -
          (seed.includes(b.project) ? seed.indexOf(b.project) : 99),
      )
    }
    for (const t of targets) {
      if (used.size >= capacity) break
      let slot = 1
      while (used.has(slot)) slot++
      const since = now()
      db.prepare('INSERT INTO crew_seats(slot,job,since) VALUES(?,?,?)').run(slot, t.key, since)
      store.log(t, '', 'seat', '固定工位 ' + slot + ' · 保留至本件结束或需干预', { slot, since })
      used.add(slot)
      occupied.set(t.key, { slot, since })
    }
    return occupied
  })
}
