import type { Foreman } from './controller.ts'
import type { AnnotationSource } from './view-types.ts'
import type { ViewOptions } from './view-worker.ts'
interface BatchItem {
  id: string
  hash: string
  draft: string | null
  priority: number
}
const codeOf = (e: unknown) => (e && typeof e === 'object' && 'code' in e ? String(e.code) : '')
import type { Orders } from './store.ts'
import type { Order } from './types.ts'
// Supplementary measurements are guests of the running workshop. This
// queue never starts a project, claims a main task or edits its payload.
import { need } from '../util.ts'
import { annotationsWithViews } from './annotations.ts'
import { basisFor, draftFor, viewsFor } from './multiview.ts'
import { viewOrder, viewPermit, viewFollowup, recordFollowup } from './view-policy.ts'
import { roomForViews, reserveView } from './view-capacity.ts'
import { measureViews } from './view-worker.ts'

const limit = (value: number | string | undefined, min: number, max: number, fallback: number) => {
  if (value == null) return fallback
  const n = Number(value)
  return Number.isInteger(n) ? Math.max(min, Math.min(max, n)) : min
}
export function viewSettings(
  options?: boolean | number | PoolOptions,
  env: { PARTSCOPE_VIEW_WORKERS?: string } = process.env,
) {
  const v: PoolOptions = (typeof options === 'object' && options) || {}
  const workers =
    options === false
      ? 0
      : limit(typeof options === 'number' ? options : (v.workers ?? env.PARTSCOPE_VIEW_WORKERS), 0, 2, 2)
  return { workers, batch: limit(v.batch, 1, 4, 4) }
}
const focus =
  '只定位本批当前工单的原件，先对应已有编号。分开的护罩、背盖、框架、风扇、接口或芯片局部仅按可见部位另记，不推定被挡零件。'
const rank = (s: AnnotationSource) =>
  s.view === 'bare'
    ? 0
    : s.role === 'teardown' && s.view === 'detail'
      ? 1
      : s.registered
        ? 2
        : s.role === 'teardown'
          ? 3
          : ['front', 'back'].includes(s.view)
            ? 4
            : 5

// This is also a read-only planning interface. Disjoint originals with
// confirmed observations or certified re-projections are never resubmitted.
export async function photoBatch(store: Orders, key: string, count = 4) {
  const permit = viewPermit(store, key),
    { doc, rev, order } = permit
  const data = await annotationsWithViews(store.lib, doc.id, rev)
  permit.check()
  const current =
    data.workflow === 4
      ? data.kind === 'geometry' && data.digest === 'r' + rev
      : data.kind === 'cell' && !!data.digest && data.digest === order.tasks.annotate?.metrics?.digest
  need(
    data.order?.key === key && data.state === 'current' && data.parts.length && current,
    '本单定位尚未形成稳定原件表',
    409,
    'STALE',
  )
  const basis = basisFor(store.lib, doc),
    photos = new Map(doc.sources.map((s) => [s.id, s]))
  const review: BatchItem[] = [],
    measure: BatchItem[] = []
  let next = Infinity
  for (const row of data.sources) {
    if (row.mode !== 'reference' || row.canProject || row.verified) continue
    const s = photos.get(row.id)
    need(s, 'Missing source photograph', 409, 'STALE')
    const d = draftFor(store.lib, doc, s, basis)
    const hold = viewFollowup(store.lib, key, s, basis.proof)
    if (hold && hold.draft === (d?.seal || null)) {
      if (hold.terminal) continue
      if (hold.retry > Date.now()) {
        next = Math.min(next, hold.retry)
        continue
      }
    }
    const list = d ? review : measure
    list.push({ id: s.id, hash: s.hash, draft: d?.seal || null, priority: rank(row) })
  }
  const stage = review.length ? 'review' : 'measure'
  const items = (review.length ? review : measure)
    .sort((a, b) => a.priority - b.priority)
    .slice(0, limit(count, 1, 4, 4))
  return { order, stage, items, counts: data.photoCounts, permit, basis, next }
}

export type PoolOptions = Pick<ViewOptions, 'start' | 'trace'> & {
  onError?: (e: unknown) => void
  projects?: string[]
  workers?: number
  batch?: number
}
type ViewJob = {
  controller: AbortController
  lease: { renew: () => void }
  guard: () => void
  work?: Promise<void>
}
export class ViewPool {
  readonly foreman: Foreman
  readonly lib: Foreman['lib']
  readonly store: Foreman['store']
  readonly options: PoolOptions
  readonly width: number
  readonly batch: number
  readonly running: Map<string, ViewJob>
  readonly after: Map<string, number>
  active: boolean
  working: Promise<void> | null
  heartbeat?: NodeJS.Timeout
  timer?: NodeJS.Timeout
  refresh?: (key: string) => void
  constructor(foreman: Foreman, options?: boolean | number | PoolOptions) {
    this.foreman = foreman
    this.store = foreman.store
    this.lib = foreman.lib
    this.options = (typeof options === 'object' && options) || {}
    const { workers, batch } = viewSettings(options)
    this.width = foreman.allowed.includes('layout') ? Math.min(workers, foreman.width - 1) : 0
    this.batch = batch
    this.running = new Map()
    this.after = new Map()
    this.active = false
    this.working = null
  }
  start() {
    if (this.active || !this.width) return this
    this.active = true
    this.heartbeat = setInterval(() => this.renew(), 8000)
    this.heartbeat.unref()
    this.timer = setInterval(() => this.tick(), 5500)
    this.timer.unref()
    this.refresh = (key: string) => {
      const job = this.running.get(key)
      if (job)
        try {
          job.guard()
        } catch (e) {
          job.controller.abort(e)
        }
    }
    this.foreman.listeners.add(this.refresh)
    return this
  }
  renew() {
    for (const j of this.running.values()) {
      if (j.controller.signal.aborted) continue
      try {
        j.guard()
        j.lease.renew()
      } catch (e) {
        j.controller.abort(e)
      }
    }
  }
  report(e: unknown) {
    try {
      this.options.onError?.(e)
    } catch {}
  }
  accepts(o: Order) {
    return (
      this.active &&
      this.foreman.active &&
      !this.foreman.stopped &&
      viewOrder(o) &&
      (!this.foreman.opts.accept || this.foreman.opts.accept(o)) &&
      (!this.options.projects || this.options.projects.includes(o.id))
    )
  }
  tick() {
    if (!this.active || !this.width) return Promise.resolve()
    if (!this.working)
      this.working = this.scan()
        .catch((e: unknown) => this.report(e))
        .finally(() => {
          this.working = null
        })
    return this.working
  }
  async scan() {
    const f = this.foreman
    if (!f.active || f.stopped || this.running.size >= this.width || !roomForViews(f, this.width)) return
    // Give the next job a turn before the last one monopolizes the pool.
    const rows = this.lib.db
      .prepare(
        `SELECT key FROM crew_orders WHERE state IN ('running','queued','blocked')
   AND ((json_extract(payload,'$.workflow')=4 AND json_extract(payload,'$.tasks.layout.state')='done')
    OR (json_extract(payload,'$.plugin')='workcell' AND json_extract(payload,'$.tasks.annotate.state')='done'))
   ORDER BY at ASC`,
      )
      .all()
      .map((r) => ({ key: String(r.key) }))
    const keep = new Set(rows.map((r) => r.key))
    for (const k of this.after.keys()) if (!keep.has(k)) this.after.delete(k)
    rows.sort((a, b) => (this.after.get(a.key) || 0) - (this.after.get(b.key) || 0))
    for (const { key } of rows) {
      if (!this.active || f.stopped || this.running.size >= this.width || !roomForViews(f, this.width)) break
      if (this.running.has(key) || Date.now() < (this.after.get(key) || 0)) continue
      try {
        if (!this.accepts(this.store.loadSaved(key))) continue
        const plan = await photoBatch(this.store, key, this.batch)
        if (!this.accepts(plan.order)) continue
        if (!plan.items.length) {
          this.after.set(key, Math.min(Date.now() + 60000, plan.next))
          continue
        }
        const lease = reserveView(f, this.width, plan.order, plan.permit.check)
        if (lease) this.launch(plan, lease)
        else this.after.set(key, Date.now() + 8000)
      } catch (e) {
        this.after.set(key, Date.now() + 30000)
        if (!['PAUSED', 'STALE'].includes(codeOf(e))) this.report(e)
      }
    }
  }
  launch(plan: Awaited<ReturnType<typeof photoBatch>>, lease: NonNullable<ReturnType<typeof reserveView>>) {
    const { order, permit, basis, items } = plan,
      { key } = order
    const controller = new AbortController()
    const guard = () => {
      controller.signal.throwIfAborted()
      need(this.accepts(order), '多图工位正在退出', 409, 'PAUSED')
      lease.assert()
      permit.check()
    }
    const active: ViewJob = { controller, lease, guard }
    this.running.set(key, active)
    active.work = Promise.resolve()
      .then(async () => {
        guard()
        const ids = items.map((item) => item.id)
        let error: unknown
        try {
          await measureViews(this.store, key, ids, focus, {
            signal: controller.signal,
            guard,
            start: this.options.start,
            trace: this.options.trace,
          })
        } catch (e) {
          error = e
        }
        guard()
        const done = new Set(viewsFor(this.lib, permit.doc).map((v) => v.id))
        const unresolved: string[] = []
        this.lib.tx(() => {
          guard()
          for (const item of items)
            if (!done.has(item.id)) {
              const s = permit.doc.sources.find((q) => q.id === item.id)
              need(s, 'Missing source photograph', 409, 'STALE')
              const d = draftFor(this.lib, permit.doc, s, basis)
              const hold = viewFollowup(this.lib, key, s, basis.proof)
              if (hold?.terminal && hold.draft === (d?.seal || null)) continue
              // A new draft that survived a failed turn has not yet had its
              // independent review. Pick that up immediately on the next round.
              if (d && d.seal !== item.draft && error) continue
              recordFollowup(this.lib, key, s, basis.proof, {
                stage: d ? 'review' : 'measure',
                draft: d?.seal,
                why: d ? '独立复核还没有确认本张照片' : '本张照片还没有可靠的实测框',
              })
              unresolved.push(s.id)
            }
          if (unresolved.length || error)
            this.store.log(
              order,
              order.workflow === 4 ? 'layout' : 'annotate',
              'investigationError',
              '多图工位保留已完成的原件和待审框。未能确认的部分将按剩余复核次数处理。',
              { stage: 'views', photos: unresolved },
            )
        })
        if (error) this.report(error)
      })
      .catch((e: unknown) => {
        if (
          !controller.signal.aborted &&
          this.active &&
          !['PAUSED', 'STALE', 'LOST_VIEW'].includes(codeOf(e))
        )
          this.report(e)
      })
      .finally(() => {
        this.running.delete(key)
        this.after.set(key, Date.now() + 4500)
        try {
          lease.release()
        } catch (e) {
          this.report(e)
        }
      })
  }
  async stop() {
    this.active = false
    clearInterval(this.timer)
    clearInterval(this.heartbeat)
    if (this.refresh) this.foreman.listeners.delete(this.refresh)
    for (const j of this.running.values()) j.controller.abort()
    await this.working
    await Promise.allSettled([...this.running.values()].map((j) => j.work))
    this.after.clear()
  }
}
