import { required } from './check.ts'
// SPDX-License-Identifier: AGPL-3.0-only
import test from 'node:test'
import assert from 'node:assert/strict'
import { routePlanner, type RouteUpdate } from '../../../packages/renderer/src/assembly/route-planner.ts'
import { createRouteProgress, progressText } from '../src/features/builder/route-progress.ts'

const lines = [
  ...[1, 2].map((id) => ({
    kind: 'wire',
    family: 'gpu',
    id: 'gpu' + id,
    unavailable: 'Missing port',
    missingPowerPort: true,
  })),
  { kind: 'wire', family: 'storage', id: 'storage', unavailable: 'Missing geometry', missingDriveCount: 11 },
]
const pending = {
  phase: 'prepare' as const,
  done: 0,
  total: 3,
  unavailable: 3,
  missingPorts: 2,
  missingDrives: 11,
}
const event = { data: { op: 'progress', progress: pending } }
class Job extends EventTarget implements Worker {
  stopped = false
  onmessage: Worker['onmessage'] = null
  onmessageerror: Worker['onmessageerror'] = null
  onerror: Worker['onerror'] = null
  private readonly jobs: Job[]
  constructor(jobs: Job[]) {
    super()
    this.jobs = jobs
  }
  postMessage() {
    this.jobs.push(this)
  }
  terminate() {
    this.stopped = true
  }
  receive({ data }: { data: unknown }) {
    required(this.onmessage).call(this, new MessageEvent('message', { data }))
  }
  messageError() {
    required(this.onmessageerror).call(this, new MessageEvent('messageerror'))
  }
  error() {
    required(this.onerror).call(this, new ErrorEvent('error'))
  }
}
function fixture() {
  const jobs: Job[] = []
  const planner = routePlanner(() => new Job(jobs))
  return { planner, jobs }
}

test('worker reports missing connectors and drives before the final result', async () => {
  const output: unknown[] = []
  const worker = {
    postMessage: (data: unknown) => output.push(structuredClone(data)),
    onmessage(_event: { data: unknown }) {
      throw Error('Worker did not start')
    },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'self')
  Object.defineProperty(globalThis, 'self', { configurable: true, value: worker })
  try {
    await import('../../../packages/renderer/src/assembly/route-worker.ts')
    worker.onmessage({ data: { lines, space: { installed: true, obstacles: [] } } })
    assert.deepEqual(output[0], event.data)
    const solved = output.at(-1)
    assert.ok(Array.isArray(solved))
    assert.equal(solved.length, lines.length)
    worker.onmessage({ data: { lines: null, space: {} } })
    assert.deepEqual(output.at(-1), { op: 'failed' })
  } finally {
    if (previous) Object.defineProperty(globalThis, 'self', previous)
    else Reflect.deleteProperty(globalThis, 'self')
  }
})

test('prepare and render share one solve. Undo to a cached build cancels stale notifications', async () => {
  const { planner, jobs } = fixture()
  const seen: RouteUpdate[] = []
  const a = planner.get(lines, { chassis: 'a' }, true, (p) => seen.push(p))
  assert.ok(jobs[0] != null)
  jobs[0].receive(event)
  const live: RouteUpdate[] = []
  assert.equal(
    planner.get(lines, { chassis: 'a' }, false, (p) => live.push(p)),
    a,
  )
  assert.equal(jobs.length, 1)
  assert.deepEqual(seen, [pending])
  assert.deepEqual([...live], [pending])
  jobs[0].receive({ data: lines.map(() => ({ report: { ok: false } })) })
  assert.ok(a && 'pending' in a)
  assert.equal(await a.pending, true)
  const solved = required(planner.get(lines, { chassis: 'a' }))
  assert.ok('solved' in solved && solved.solved)
  const b = planner.get(lines, { chassis: 'b' }, false, (p) => live.push(p))
  const cached = required(planner.get(lines, { chassis: 'a' }))
  assert.ok('solved' in cached && cached.solved)
  assert.ok(b && 'pending' in b)
  assert.equal(await b.pending, false)
  assert.ok(jobs[1] != null)
  assert.equal(jobs[1].stopped, true)
  jobs[1].receive(event)
  assert.equal(live.length, 1)
  assert.equal(jobs.length, 2)
  planner.dispose()
})

test('worker errors settle once and do not automatically repeat a failed solver', async () => {
  for (const fail of [
    (w) => w.receive({ data: { op: 'failed' } }),
    (w) => w.messageError(),
    (w) => w.error(),
  ] satisfies Array<(w: Job) => void>) {
    const { planner, jobs } = fixture()
    const a = planner.get(lines, {})
    assert.ok(jobs[0] != null)
    jobs[0].receive(event)
    fail(jobs[0])
    assert.ok(a && 'pending' in a)
    assert.equal(await a.pending, true)
    const failed = required(planner.get(lines, {}))
    assert.ok('error' in failed && failed.error)
    assert.equal(jobs.length, 1)
    planner.retry()
    const b = planner.get(lines, {})
    assert.equal(jobs.length, 2)
    planner.dispose()
    assert.ok(b && 'pending' in b)
    assert.equal(await b.pending, false)
  }
})

test('startup failure falls back once. Preparing alone never starts a synchronous solve', async () => {
  const { planner, jobs } = fixture()
  const a = planner.get(lines, {}, true)
  assert.ok(jobs[0] != null)
  jobs[0].error()
  assert.ok(a && 'pending' in a)
  assert.equal(await a.pending, true)
  assert.equal(planner.get(lines, {}, true), undefined)
  const b = planner.get(lines, {})
  assert.ok(b && 'solved' in b)
  assert.ok(b.solved)
  assert.equal(planner.get(lines, {}), b)
  assert.equal(jobs.length, 1)
  planner.dispose()
})

test('only silent startup times out. A long solve remains live after its first progress event', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { planner, jobs } = fixture()
  const a = planner.get(lines, {})
  t.mock.timers.tick(30001)
  assert.ok(a && 'pending' in a)
  assert.equal(await a.pending, true)
  const failed = required(planner.get(lines, {}))
  assert.ok('error' in failed && failed.error)
  planner.retry()
  const b = planner.get(lines, {})
  assert.ok(jobs[1] != null)
  jobs[1].receive(event)
  t.mock.timers.tick(600000)
  assert.equal(planner.get(lines, {}), b)
  assert.equal(jobs.length, 2)
  planner.dispose()
  assert.ok(b && 'pending' in b)
  assert.equal(await b.pending, false)
})

test('progress belongs to the current list. Retry counters never look like overall progress', () => {
  const store = createRouteProgress(),
    a = {},
    b = {}
  let calls = 0
  const stop = store.subscribe(() => calls++)
  store.publish(a, pending)
  assert.equal(store.read(a), pending)
  assert.equal(store.read(b), null)
  stop()
  store.publish(b, pending)
  assert.equal(store.read(a), null)
  assert.equal(calls, 1)
  assert.match(progressText(pending, false, true), /2 条显卡线.*11 块盘.*接头/)
  assert.match(progressText(pending, true, true), /2 GPU leads.*11 drive paths.*connector/)
  assert.match(progressText({ ...pending, phase: 'route', done: 1 }, true), /1 \/ 3/)
  assert.doesNotMatch(progressText({ ...pending, phase: 'repair', done: 1 }, true), /1 \/ 3/)
})
