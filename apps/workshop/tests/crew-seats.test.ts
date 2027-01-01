import type { CrewResult } from '../engine/crew/types.ts'
import { required } from './assertions.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as breathe } from 'node:timers/promises'
import { temporary } from './support.ts'
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { Foreman } from '../engine/crew/controller.ts'
import { reserve, seatSettings } from '../engine/crew/reservations.ts'
import { assignSeats, roster } from '../engine/crew/seats.ts'

test('seats survive API and worker restarts, backoff and handoff; only one vacant seat is filled', async (t) => {
  const tmp = temporary('fixed-desks'),
    lib = new Library(tmp.dir)
  const st = new Orders(lib)
  const two = new Library(tmp.dir),
    other = new Orders(two)
  t.after(() => {
    two.close()
    lib.close()
    tmp.dispose()
  })
  const submitted = Array.from({ length: 15 }, (_, i) =>
    st.enqueue({
      query: 'item ' + i,
      prepare(o) {
        o.renewal = { priority: i === 11 ? 1 : i === 10 ? 2 : 3 }
      },
    }),
  )
  const saved = assignSeats(st)
  assert.equal(saved.size, 8)
  assert.ok(submitted[11] != null)
  assert.equal(required(saved.get(submitted[11].key)).slot, 1)
  assert.ok(submitted[10] != null)
  assert.equal(required(saved.get(submitted[10].key)).slot, 2)
  const held = submitted[0]
  assert.ok(held?.tasks.collect != null)
  held.tasks.collect.after = Date.now() + 60000
  st.save(held)
  assert.deepEqual(assignSeats(other), saved)
  const arriving = other.enqueue({ query: 'another urgent item' })
  assert.deepEqual(assignSeats(st), saved)
  for (const s of ['blocked', 'review', 'sample', 'paused', 'cancelled', 'signed']) {
    const k: string | undefined = [...saved.keys()].find((key) => key !== held.key)
    assert.ok(k != null)
    const prev = saved.get(k),
      q = other.load(k)
    q.state = s
    other.save(q)
    assert.equal(roster(st.db).size, 7)
    const seated = assignSeats(st)
    assert.equal(seated.size, 8)
    assert.ok(!seated.has(k))
    if (s === 'blocked') assert.equal(required(seated.get(arriving.key)).slot, required(prev).slot)
    saved.delete(k)
    for (const [k, seat] of saved) assert.deepEqual(seated.get(k), seat)
    assert.deepEqual(assignSeats(other), seated)
  }
})

test('named seats survive blocked evidence, retries and host replacement. Handoff waits for the last save', (t) => {
  const tmp = temporary('pinned-seats'),
    lib = new Library(tmp.dir)
  const st = new Orders(lib),
    two = new Library(tmp.dir),
    other = new Orders(two)
  t.after(() => {
    two.close()
    lib.close()
    tmp.dispose()
  })
  const batch = Array.from({ length: 11 }, (_, i) => st.enqueue({ query: 'job ' + i }))
  const [out, b, next] = [batch[0], batch[1], batch[8]]
  assert.ok(out != null)
  const slot = required(assignSeats(st).get(out.key)).slot
  out.state = 'running'
  out.workers = 1
  st.save(out)
  assert.throws(() => reserve(other, required(next).key, slot, required(b).key), /变更/)
  assert.throws(() => reserve(other, required(b).key, slot), /已有工位/)
  assert.ok(next != null)
  assert.ok(slot != null)
  const request = reserve(other, next.key, slot, out.key)
  assert.ok('pending' in request && request.pending)
  assert.equal(seatSettings(st.db)(out.key).draining, true)
  assert.equal(required(assignSeats(st).get(out.key)).slot, slot)
  st.save(out)
  assert.equal(required(roster(st.db).get(out.key)).slot, slot)
  out.workers = 0
  st.save(out)
  assert.equal(required(roster(st.db).get(next.key)).slot, slot)
  assert.equal(seatSettings(two.db)(next.key).pending, false)
  for (const state of ['blocked', 'queued', 'running', 'blocked']) {
    assert.ok(next != null)
    next.state = state
    st.save(next)
    assert.equal(assignSeats(other).size, 8)
    assert.equal(required(assignSeats(other).get(next.key)).slot, slot)
  }
  reserve(other, next.key, 0)
  assert.equal(required(assignSeats(st).get(out.key)).slot, slot)
  assert.ok(b != null)
  assert.equal(reserve(other, b.key, 2, b.key).reserved, 2)
  b.state = 'review'
  st.save(b)
  assert.equal(seatSettings(st.db)(b.key).reserved, 2)
  b.state = 'signed'
  st.save(b)
  assert.ok(!seatSettings(st.db)(b.key).reserved)
  assert.equal(assignSeats(st).size, 8)
})

test('a large queue advances a fixed product through stages before admitting later tickets', async (t) => {
  const tmp = temporary('fixed-queue'),
    lib = new Library(tmp.dir)
  const pending = new Map<string, (result: CrewResult) => void>(),
    history: string[][] = [],
    errors: unknown[] = []
  const engine = new Foreman(lib, {
    execute: (ctx) =>
      new Promise<CrewResult>((resolve) => {
        pending.set(ctx.order.key, resolve)
        history.push([ctx.order.key, ctx.role])
        ctx.signal.addEventListener('abort', () => resolve({ ok: false, issues: ['aborted'] }), {
          once: true,
        })
      }),
    onError: (e) => errors.push(e),
  })
  t.after(async () => {
    await engine.stop()
    lib.close()
    tmp.dispose()
  })
  const batch = Array.from({ length: 12 }, (_, i) => engine.submit({ query: 'item ' + i }))
  assert.ok(batch[0] != null)
  const first = batch[0].key
  engine.start()
  await breathe()
  assert.equal(history.length, 8)
  const original = roster(lib.db)
  assert.equal(original.size, 8)
  required(pending.get(first))({ ok: true, issues: [], message: 'done' })
  await breathe()
  await breathe()
  assert.deepEqual(history.at(-1), [first, 'layout'])
  assert.equal(history.length, 9)
  assert.deepEqual(roster(lib.db), original)
  assert.ok(batch[8] != null)
  assert.equal(required(engine.store.load(batch[8].key).tasks.collect).attempts, 0)
  engine.control(first, 'pause')
  await breathe()
  await breathe()
  assert.deepEqual(history.at(-1), [batch[8].key, 'collect'])
  assert.equal(required(roster(lib.db).get(batch[8].key)).slot, required(original.get(first)).slot)
  assert.deepEqual(errors, [])
})
