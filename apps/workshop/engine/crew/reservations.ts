import type { DatabaseSync } from 'node:sqlite'
import type { Orders } from './store.ts'
// Operator reservations are separate from a live lease. The outgoing agent
// owns its current turn until it commits. A queued replacement cannot preempt
// a tool call, receive that turn's output or occupy a second seat.
import type { Library } from '../library.ts'
import { need, now } from '../util.ts'

export function installReservations(lib: Library) {
  const db = lib.db
  if (
    String(
      db.prepare("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='crew_leave_seat'").get()
        ?.sql || '',
    ).includes("'blocked','review'")
  )
    return
  lib.tx(() => {
    db.exec(`
   CREATE TABLE IF NOT EXISTS crew_reserved(
    slot INTEGER PRIMARY KEY CHECK(slot BETWEEN 1 AND 8),
    job TEXT NOT NULL UNIQUE REFERENCES crew_orders(key) ON DELETE CASCADE,
    since TEXT NOT NULL);
   DROP TRIGGER IF EXISTS crew_leave_seat;
   CREATE TRIGGER crew_leave_seat AFTER UPDATE OF state ON crew_orders
    WHEN NEW.state NOT IN ('running','queued') AND
       (NEW.state NOT IN ('blocked','review') OR NOT EXISTS(SELECT 1 FROM crew_reserved WHERE job=NEW.key))
    BEGIN
     INSERT INTO crew_events(job,at,role,kind,note,detail)
       SELECT job,NEW.at,'','unseat','释放工位 '||slot,json_object('slot',slot,'state',NEW.state) FROM crew_seats WHERE job=NEW.key;
     DELETE FROM crew_reserved WHERE job=NEW.key;
     DELETE FROM crew_seats WHERE job=NEW.key;
     INSERT OR IGNORE INTO crew_seats(slot,job,since)
      SELECT slot,job,NEW.at FROM crew_reserved WHERE NOT EXISTS
        (SELECT 1 FROM crew_seats WHERE slot=crew_reserved.slot);
    END;
   CREATE TRIGGER IF NOT EXISTS crew_reserved_handoff AFTER UPDATE OF payload ON crew_orders
    WHEN COALESCE(json_extract(NEW.payload,'$.workers'),0)=0 AND
     EXISTS (SELECT 1 FROM crew_seats s JOIN crew_reserved r ON r.slot=s.slot WHERE s.job=NEW.key AND r.job<>NEW.key)
    BEGIN
     INSERT INTO crew_events(job,at,role,kind,note,detail)
       SELECT s.job,NEW.at,'','unseat','已保存当前工序，交回指定工位 '||s.slot,
       json_object('slot',s.slot,'successor',r.job) FROM crew_seats s JOIN crew_reserved r ON r.slot=s.slot WHERE s.job=NEW.key;
     INSERT INTO crew_events(job,at,role,kind,note,detail)
       SELECT r.job,NEW.at,'','seat','已接手指定工位 '||s.slot,
       json_object('slot',s.slot,'previous',s.job) FROM crew_seats s JOIN crew_reserved r ON r.slot=s.slot WHERE s.job=NEW.key;
     UPDATE crew_seats SET job=(SELECT job FROM crew_reserved WHERE slot=crew_seats.slot),since=NEW.at WHERE job=NEW.key;
    END;
  `)
  })
}
export const reservations = (db: DatabaseSync) =>
  new Map(
    db
      .prepare('SELECT slot,job,since FROM crew_reserved ORDER BY slot')
      .all()
      .map((x) => [String(x.job), { slot: Number(x.slot), since: String(x.since) }]),
  )
export function seatSettings(db: DatabaseSync) {
  const locks = reservations(db),
    rows = db.prepare('SELECT * FROM crew_seats ORDER BY slot').all()
  const held = new Map(rows.map((x) => [String(x.job), Number(x.slot)]))
  const changes = new Map([...locks].map(([key, x]) => [x.slot, key]))
  return (key: string) => {
    const slot = held.get(key),
      lock = locks.get(key)
    return {
      reserved: lock?.slot,
      draining: !!slot && changes.has(slot) && changes.get(slot) !== key,
      pending: !!lock && !slot,
    }
  }
}
export function reserve(store: Orders, key: string, slot: number, expected?: string) {
  const { db, lib } = store
  need(Number.isInteger(slot) && slot >= 0 && slot <= 8, '请选择 1–8 号工位，或解除指定')
  return lib.tx(() => {
    const job = store.load(key),
      at = now()
    const held = db.prepare('SELECT * FROM crew_seats WHERE job=?').get(key)
    const fixed = db.prepare('SELECT * FROM crew_reserved WHERE job=?').get(key)
    if (!slot) {
      need(fixed, '工位指定已解除', 409)
      db.prepare('DELETE FROM crew_reserved WHERE job=?').run(key)
      db.prepare(
        "DELETE FROM crew_seats WHERE job=? AND EXISTS (SELECT 1 FROM crew_orders WHERE key=? AND state NOT IN ('running','queued'))",
      ).run(key, key)
      store.log(job, '', 'unpin', '解除指定工位 ' + fixed.slot, { slot: fixed.slot })
      return { reserved: 0 }
    }
    need(['queued', 'running', 'blocked', 'review'].includes(job.state), '只能指定在制、排队或待补证的工单')
    need((!held || held.slot === slot) && (!fixed || fixed.slot === slot), '已有工位，请在原位固定此件', 409)
    const old = db
      .prepare(
        "SELECT s.job AS key, o.state, json_extract(o.payload,'$.workers') AS busy FROM crew_seats s JOIN crew_orders o ON s.job=o.key WHERE s.slot=?",
      )
      .get(slot)
    const lock = db.prepare('SELECT * FROM crew_reserved WHERE slot=?').get(slot)
    const current = lock?.job || old?.key || ''
    need(expected === undefined || expected === current, '此工位已发生变更，请重新选择', 409, 'SEAT_CHANGED')
    if (lock?.job === key) return seatSettings(db)(key)
    if (lock) store.log({ key: String(lock.job) }, '', 'unpin', '指定工位 ' + slot + ' 已改派', { slot })
    db.prepare('INSERT OR REPLACE INTO crew_reserved(slot,job,since) VALUES(?,?,?)').run(slot, key, at)
    const wait = !!(old && old.key !== key && old.busy)
    if (!wait && !held) {
      if (old)
        store.log({ key: String(old.key) }, '', 'unseat', '交回指定工位 ' + slot + '，保留进度', { slot })
      db.prepare('INSERT OR REPLACE INTO crew_seats(slot,job,since) VALUES(?,?,?)').run(slot, key, at)
    }
    store.log(job, '', 'pin', '指定工位 ' + slot + (wait ? ' · 现有工序保存后接手' : ' · 补证期间保留'), {
      slot,
      wait,
    })
    return seatSettings(db)(key)
  })
}
