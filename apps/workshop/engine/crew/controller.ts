import { readHandoffs, saveHandoff } from './handoffs.ts'
import type {
  Order,
  CrewOptions,
  OrderInput,
  CrewTask,
  JobAssignment,
  CrewEvent,
  CrewResult,
  Feedback,
  Usage,
} from './types.ts'
import type { Library } from '../library.ts'
import { need, Problem, uid, now, text } from '../util.ts'
import { skillOnly, archiveNotice } from '../production-mode.ts'
import { externalActive } from './view-capacity.ts'
import { beginRenewal } from './rebase.ts'
import { feedbackForDisplay } from './timeline.ts'
import { messagesForStage, hasPending, checkInbox } from './inbox.ts'
import { chatFrame } from './dialogue.ts'
import { Orders } from './store.ts'
import { assignSeats, capacity } from './seats.ts'
import { pinCheckpoint, checkpointSummary } from './checkpoint.ts'
import { limits, budgetFor, renewBudget, noteResult, describeHalt } from './history.ts'
import { phases, roles, candidates, invalidate, stageFeedback, dispatchReturns, fourRole } from './plan.ts'
import { execute } from './worker.ts'
const label = (r?: string) => phases[r ?? '']?.label || '工作流'
const archiveNoticeForScope = 'Current work saved. Waiting for an eligible workstation.'
const trimmed = (v?: string, n = 600) => String(v || '').slice(0, n)
const failed = (error: unknown): CrewResult => {
  const e = error instanceof Error ? error : new Error(String(error))
  const code = 'code' in e && typeof e.code === 'string' ? e.code : ''
  return (e?.name === 'SyntaxError' && /does not provide an export|requested module/i.test(e.message)) ||
    ['ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(code)
    ? {
        ok: false,
        issues: ['执行工位的工具版本不一致，已保留资料和当前模型。请在更新后的工坊重试此工序。'],
        metrics: { code: 'WORKER_BUILD', retryable: false },
      }
    : {
        ok: false,
        issues: [trimmed(e instanceof Problem ? e.message : e?.message || '本轮未产生成果')],
        metrics: { code: code || 'ERROR' },
      }
}
function finished(t: CrewTask | undefined, result: CrewResult) {
  need(t, 'Unknown workflow step')
  delete t.returnBatch
  delete t.priorReceipt
  Object.assign(t, {
    state: 'done',
    finished: now(),
    issues: [],
    message: trimmed(result.message, 1550),
    metrics: result.metrics || {},
    activity: '',
    after: 0,
  })
}
type JobState = {
  order: Order
  running: Map<string, AbortController>
  chain: Promise<void>
  lost?: boolean
  readers?: number
  noReadyAt?: number
}
export interface ForemanOptions {
  width?: number
  backoff?: number
  limits?: Partial<typeof limits>
  allowed?: string[]
  supervisor?: boolean
  onEvent?: (e: { key: string; id: string; role: string; kind: string; note: string }) => void
  onError?: (error: unknown) => void
  accept?: (o: Order) => boolean
  execute?: (input: JobAssignment, options: CrewOptions) => CrewResult | Promise<CrewResult>
  driver?: CrewOptions
}
export class Foreman {
  readonly lib: Library
  readonly store: Orders
  readonly opts: ForemanOptions
  readonly jobs: Map<string, JobState>
  readonly pending: Map<string, Promise<void>>
  readonly listeners: Set<(key: string) => void>
  readonly width: number
  readonly limits: typeof limits
  readonly allowed: string[]
  readers: number
  stopped: boolean
  active: boolean
  ticking?: boolean
  timer?: NodeJS.Timeout
  beat?: NodeJS.Timeout
  constructor(lib: Library, options: ForemanOptions = {}) {
    this.lib = lib
    this.store = new Orders(lib)
    this.opts = options
    this.jobs = new Map()
    this.pending = new Map()
    this.listeners = new Set()
    this.width = Math.max(1, Math.min(capacity, Math.trunc(Number(options.width)) || capacity))
    this.limits = { ...limits, ...options.limits }
    this.readers = 0
    this.allowed = (options.allowed || roles).map(fourRole)
    this.stopped = false
    this.active = false
  }
  start() {
    if (skillOnly(this.lib)) return this
    if (this.active) return this
    this.active = true
    this.timer = setInterval(() => this.tick(), 1100)
    this.timer.unref()
    this.beat = setInterval(() => this.store.renew(), 9000)
    this.beat.unref()
    this.tick()
    return this
  }
  emit(key: string) {
    for (const f of this.listeners) {
      try {
        f(key)
      } catch {}
    }
  }
  notify(o: Order, r: string, kind: string, note: string, detail?: unknown) {
    this.store.markEvent(o, r, kind, note, detail)
    this.emit(o.key)
    this.opts.onEvent?.({ key: o.key, id: o.id, role: r, kind, note })
  }
  // Human UI may start a blank name or resume an existing product. The
  // engineering plugin is never selected by a URL or an agent tool.
  submit(input: OrderInput) {
    need(!skillOnly(this.lib), archiveNotice, 409)
    need(!this.stopped, '工坊正在关闭')
    need(input && typeof input.query === 'string', '请输入产品名称')
    const o = this.store.enqueue(input)
    if (o.reused) return o
    this.emit(o.key)
    queueMicrotask(() => this.tick())
    return o
  }
  control(
    key: string,
    op: string,
    input: { reason?: string; note?: string; session?: string; role?: string; context?: unknown } = {},
    image?: Buffer,
    chatId?: string,
  ) {
    need(op === 'pause' || op === 'cancel' || !skillOnly(this.lib), archiveNotice, 409)
    const live = this.jobs.get(key)
    const o = live?.order || this.store.load(key)
    if (op === 'pause' || op === 'cancel') {
      need(!['cancelled', 'signed'].includes(o.state), '工单已结束')
      o.state = op === 'pause' ? 'paused' : 'cancelled'
      for (const t of Object.values(o.tasks))
        if (t.state === 'running') {
          t.state = 'queued'
          t.tries = Math.max(0, t.tries - 1)
          t.activity = ''
          t.after = 0
        }
      o.workers = 0
      const note =
        op === 'pause'
          ? input.reason
            ? text(input.reason, '暂停原因', 480)
            : '用户暂停，保留当前修订和预览'
          : '已取消，未删除资料和草稿'
      o.pauseReason = note
      o.last = note
      this.store.save(o, true)
      this.store.log(o, '', op, note)
      this.abort(key)
      this.emit(key)
      return o
    }
    need(!['signed', 'cancelled'].includes(o.state), '此工单已结束')
    need(!o.id || !this.lib.read(o.id).doc.approval, '已签核资产不能自动改写')
    const role = fourRole(input.role || 'build'),
      t = o.tasks[role]
    if (op === 'feedback') {
      need(t && roles.includes(role), '请选择需要调整的步骤')
      const note = text(input.note, '复核意见', 1800, true)
      const context = input.context || image ? chatFrame(this.lib, o, input.context, image) : undefined
      o.feedback.push({
        at: now(),
        role,
        note,
        ...(chatId ? { chatId } : {}),
        rev: context?.rev || o.rev,
        context,
        model: context?.hash || o.delivery?.hash,
        by: this.opts.supervisor ? 'supervisor' : 'user',
        id: uid('remark'),
        priorAttempt: t.attempts,
      })
      const running = Object.values(o.tasks).find((x) => x.state === 'running')
      // A message for a later step cannot discard an active one.
      if (running && roles.indexOf(running.role) < roles.indexOf(role) && t.state !== 'done') {
        t.feedback = note
        o.last = label(role) + '已收到待处理意见'
        this.store.save(o, true)
        this.store.log(o, role, op, note)
        this.emit(key)
        return o
      }
      if (running) {
        running.state = 'queued'
        running.tries = Math.max(0, running.tries - 1)
        running.activity = ''
        this.abort(key)
      }
      invalidate(o, role, note)
    } else if (op === 'retry') {
      need(
        o.state === 'blocked' && t?.state === 'blocked' && !o.workers,
        '该阻塞已更新，请查看当前步骤',
        409,
        'STALE',
      )
      need(!input.session || input.session === t.session, '步骤已重新执行，请刷新后再试', 409, 'STALE')
      invalidate(o, role, t.feedback ?? '')
    } else need(op === 'resume' && ['paused', 'blocked'].includes(o.state), '目前没有暂停的步骤')
    if (op !== 'resume' || o.state === 'blocked') renewBudget(o)
    for (const x of Object.values(o.tasks))
      if (['blocked', 'queued'].includes(x.state)) {
        x.state = 'queued'
        x.after = 0
        x.tries = 0
      }
    if (Object.values(o.tasks).every((a) => a.state === 'done'))
      invalidate(o, 'deliver', '重新打开已保存的交付')
    o.state = 'queued'
    o.workers = 0
    o.pauseReason = ''
    o.round = 0
    o.last =
      op === 'feedback'
        ? '复核意见已送达 · ' + label(role)
        : '保留已完成内容，从' + label(candidates(o)[0]) + '继续'
    this.store.save(o, true)
    this.store.log(o, op === 'resume' ? '' : role, op, op === 'feedback' ? (t?.feedback ?? '') : o.last)
    this.emit(key)
    queueMicrotask(() => this.tick())
    return o
  }
  saveStage(o: Order, reason: string) {
    try {
      const h = pinCheckpoint(this.lib, o, reason)
      o.delivery = h
      return h
    } catch (e) {
      this.opts.onError?.(e)
      const older = checkpointSummary(this.lib, o)
      if (older) o.delivery = older
      return older
    }
  }
  endBudget(s: JobState, role: string, kind: string) {
    const o = s.order,
      t = o.tasks[role]
    need(t, 'Unknown workflow step')
    o.halt = describeHalt(kind, role, 0, this.limits)
    t.state = 'blocked'
    t.activity = ''
    t.after = 0
    if (!t.issues.length) t.issues = [o.halt.reason]
    o.workers = 0
    o.state = 'blocked'
    const h = this.saveStage(o, o.halt.reason)
    this.notify(o, role, 'blocked', o.halt.reason + (h ? ' · 已保存' + h.scope : ' · 阶段保存需重试'), {
      halt: o.halt,
    })
  }
  abort(key: string) {
    const state = this.jobs.get(key)
    if (state) for (const c of state.running.values()) c.abort()
  }
  ready(s: Pick<JobState, 'running'>, role: string, checkAllowed = true) {
    return !s.running.size && (!checkAllowed || this.allowed.includes(role))
  }
  tick() {
    if (this.stopped || !this.active || this.ticking || skillOnly(this.lib)) return
    this.ticking = true
    try {
      for (const [key, s] of this.jobs)
        if (!this.store.owns(s.order)) {
          this.abort(key)
          if (!s.running.size) {
            this.jobs.delete(key)
            this.store.release(key)
          }
        }
      const used = Number(
        this.lib.db
          .prepare(
            "SELECT COALESCE(sum(json_extract(payload,'$.workers')),0) AS n FROM crew_orders WHERE state='running' AND owner<>? AND until_ms>?",
          )
          .get(this.store.owner, Date.now())?.n ?? 0,
      )
      let free = Math.max(
        0,
        this.width - this.pending.size - used - this.readers - externalActive(this.lib.db),
      )
      // Keep the same orders across phase boundaries, yield and backoff.
      const seats = assignSeats(this.store)
      for (const key of this.store.active()) {
        if (this.jobs.has(key) || !seats.has(key)) continue
        if (this.opts.allowed || this.opts.accept) {
          const pending = this.store.load(key)
          if (this.opts.accept && !this.opts.accept(pending)) continue
          if (this.opts.allowed && !pending.workers) {
            // Don't reclaim a queue for a role we were never asked to run.
            const probe = { order: pending, running: new Map<string, AbortController>() }
            const next = candidates(pending, Infinity).filter((r) => this.ready(probe, r, false))
            if (next.length && !next.some((r) => this.allowed.includes(r))) continue
          }
        }
        if (!this.store.claim(key)) continue
        const order = this.store.load(key)
        if (!order.workers) {
          try {
            beginRenewal(this.store, order)
          } catch (caughtReason) {
            const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

            order.state = 'blocked'
            order.halt = { kind: 'renewal', reason: e.message }
            this.notify(order, '', 'blocked', '原装配已保留 · ' + e.message)
            this.store.release(key)
            continue
          }
        }
        const pinned = checkpointSummary(this.lib, order)
        if (pinned) order.delivery = pinned
        budgetFor(order)
        let recovery = false
        for (const t of Object.values(order.tasks))
          if (t.state === 'running') {
            t.state = 'queued'
            t.tries = Math.max(0, t.tries - 1)
            t.activity = ''
            t.recovered = true
            recovery = true
          }
        order.workers = 0
        const state: JobState = { order, running: new Map(), chain: Promise.resolve() }
        this.jobs.set(key, state)
        if (recovery) {
          const b = budgetFor(order)
          b.recoveries++
          if (b.recoveries >= this.limits.recoveries) {
            const held = Object.values(order.tasks).find((t) => t.recovered)
            if (held) {
              this.endBudget(state, held.role, 'recovery')
              continue
            }
          }
          this.notify(order, '', 'restore', '服务已恢复，重新核对中断工序')
        }
      }
      let more = true
      while (free && more) {
        more = false
        for (const s of [...this.jobs.values()].sort(
          (u, v) =>
            u.running.size - v.running.size ||
            (seats.get(u.order.key)?.slot || 99) - (seats.get(v.order.key)?.slot || 99),
        )) {
          const o = s.order
          if (!free || s.lost || !seats.has(o.key) || !this.store.owns(o)) continue
          if (s.running.size && seats.size >= this.width) continue
          const role = candidates(o).find((r) => this.ready(s, r))
          const future =
            !role && !s.running.size ? candidates(o, Infinity).filter((r) => this.ready(s, r, false)) : []
          if (role) {
            delete s.noReadyAt
            if (budgetFor(o).starts >= this.limits.starts) {
              if (!s.running.size) this.endBudget(s, role, 'starts')
              continue
            }
            free--
            more = true
            this.launch(s, role)
          } else if (!s.running.size && !future.length) {
            const blocked = Object.values(o.tasks).find((t) => t.state === 'blocked')
            if (blocked) this.endBudget(s, blocked.role, 'blocked')
            else if (roles.every((r) => o.tasks[r]?.state === 'done')) {
              o.state = 'review'
              o.workers = 0
              this.saveStage(o, '等待人工复核')
              this.notify(o, 'deliver', 'review', '四步已完成，等待人工复核')
            } else {
              const next = roles.find((r) => o.tasks[r] && o.tasks[r]?.state !== 'done')
              s.noReadyAt ??= Date.now()
              if (next && Date.now() - s.noReadyAt >= this.limits.noReadyMs)
                this.endBudget(s, next, 'deadlock')
            }
          } else if (!s.running.size && !future.some((r) => this.allowed.includes(r))) {
            o.state = 'queued'
            this.saveStage(o, archiveNoticeForScope)
            this.notify(o, '', 'yield', archiveNoticeForScope)
            this.store.release(o.key)
            this.jobs.delete(o.key)
          }
        }
      }
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
      this.opts.onError?.(e)
      if (!this.opts.onError) console.error('自动工单', e.message)
    } finally {
      this.ticking = false
    }
  }
  launch(s: JobState, role: string) {
    const o = s.order,
      t = o.tasks[role],
      controller = new AbortController(),
      session = uid('crew')
    need(t, 'Unknown workflow step')
    const { signal } = controller
    const at = now(),
      store = this.store
    budgetFor(o).starts++
    delete t.recovered
    delete t.cutoff
    t.lastPulse = at
    o.state = 'running'
    s.running.set(role, controller)
    o.workers = s.running.size + (s.readers || 0)
    Object.assign(t, {
      session,
      state: 'running',
      started: at,
      finished: null,
      after: 0,
      attempts: t.attempts + 1,
      tries: t.tries + 1,
      calls: 0,
      thread: '',
      reading: false,
      reader: '',
      activity: '启动独立线程',
      usage: {},
      lastError: '',
    })
    this.notify(o, role, 'start', label(role) + ' · 第 ' + t.attempts + ' 轮', { session })
    const valid = () => {
      signal.throwIfAborted()
      need(
        !this.stopped && s.running.get(role) === controller && this.store.owns(o),
        '工单已在其他位置暂停',
        409,
        'PAUSED',
      )
    }
    let responseAt = Date.now()
    const event = (v: CrewEvent) => {
      if (signal.aborted || s.running.get(role) !== controller || !store.owns(o)) return
      if (v.type !== 'usage') {
        responseAt = Date.now()
        t.lastPulse = now()
      }
      const action = v.type
      if (action === 'thread') {
        if (t.reading) {
          t.reader = v.thread
          t.activity = '盲读工位已连接'
        } else {
          t.thread = v.thread
          t.activity = '独立线程已连接'
        }
      } else if (action === 'usage') {
        const use = {
          total: Number(v.totalTokens) || 0,
          cached: Number(v.cachedInputTokens) || 0,
          output: Number(v.outputTokens) || 0,
        }
        const stream = t.reading ? 'readingUsage' : 'usage'
        for (const k of Object.keys(use) as (keyof Usage)[])
          o.usage[k] += Math.max(0, use[k] - (t[stream]?.[k] || 0))
        t[stream] = use
        store.save(o)
        return
      } else if (action === 'call') {
        t.activity = '正在调用 ' + v.name
        t.tool = v.name
        store.save(o)
        this.emit(o.key)
        return
      } else if (action === 'result' || action === 'work') {
        if (v.ok) {
          t.calls++
          t.lastError = ''
        }
        t.activity =
          (v.ok ? '已完成 ' : '需重试 ') +
          ((
            { commandExecution: '检查与构建', fileChange: '更新资产', imageView: '查看原图' } as Record<
              string,
              string
            >
          )[v.name ?? ''] || v.name)
        if (!v.ok && v.summary) t.lastError = trimmed(v.summary, 380)
      } else if (action === 'search') t.activity = '检索公开资料'
      else if (action === 'note') t.activity = trimmed(v.text, 216)
      else if (action === 'revision') {
        o.rev = v.rev ?? o.rev
        t.activity = 'r' + v.rev + ' · ' + (v.label || '已保存工单')
      } else if (action === 'frame') {
        t.activity = '预览帧 ' + v.seq + ' · ' + v.label
        if (!o.delivery?.level && o.id && v.hash) this.saveStage(o, '首次可查看的三维进度，仍在制作')
      }
      this.notify(o, role, action, label(role) + ' · ' + t.activity, v)
    }
    const serialize = <T>(fn: () => T | Promise<T>) => {
      const q = s.chain.then(() => {
        valid()
        return fn()
      })
      s.chain = q.then(
        () => {},
        () => {},
      )
      return q
    }
    const attach = (id: unknown, name: string, url: unknown, rev: unknown) => {
      valid()
      need(!o.id, '不能更换现有工单')
      Object.assign(o, { id, name, url, rev })
      this.notify(o, role, 'attach', '已建档 · ' + name)
    }
    const reading = async <T>(fn: () => Promise<T>) => {
      valid()
      // The parent is waiting for exactly this blocking tool response. Give its
      // station to the isolated reader temporarily. Holding a second station here
      // would deadlock a full queue when all eight products need a blind check.
      need(!t.reading, '本工序正在盲读，请在当前读数返回后再提交下一批', 409, 'BUSY')
      t.reading = true
      t.readingUsage = {}
      t.reader = ''
      this.lib.tx(() => {
        store.save(o)
        store.log(o, role, 'reading', '原工序等待，独立线程在本工位盲读')
      })
      this.emit(o.key)
      let done = false
      const releaseReading = () => {
        if (done) return
        done = true
        signal.removeEventListener('abort', releaseReading)
        if (t.session === session) t.reading = false
        if (!signal.aborted && store.owns(o)) {
          store.save(o)
          this.emit(o.key)
        }
      }
      signal.addEventListener('abort', releaseReading, { once: true })
      if (signal.aborted) releaseReading()
      try {
        return await fn()
      } finally {
        releaseReading()
      }
    }
    const confirmRemarks = (feedback: Feedback[]) => {
      valid()
      let changed = false
      for (const record of o.feedback) {
        if (record.by !== 'user' || record.role !== role || record.chatId || record.sentAt || !record.id)
          continue
        if (!feedback.some((v) => v?.id === record.id && v.note === record.note)) continue
        record.sentAt = now()
        record.attempt = t.attempts
        changed = true
      }
      if (changed) {
        store.save(o)
        this.emit(o.key)
      }
    }
    const history = feedbackForDisplay(store, o)
    const ctx: JobAssignment = {
      lib: this.lib,
      conversation: true,
      reading,
      confirmRemarks,
      handoffs: readHandoffs(this.lib, o),
      id: o.id,
      order: o,
      role,
      session,
      signal,
      event,
      serialize,
      valid,
      attach,
      feedback: stageFeedback(history, role, t),
    }
    // Race a stalled provider even if its driver ignores abort. Revoke
    // mutation authority before a late response can affect another turn.
    const start = Date.now()
    let timeout: ReturnType<typeof describeHalt> | undefined, watch: NodeJS.Timeout, release: () => void
    const expired = new Promise<CrewResult>((resolve) => {
      release = () => resolve({ ok: false, issues: ['执行已中断'], metrics: { code: 'INTERRUPTED' } })
      signal.addEventListener('abort', release, { once: true })
      watch = setInterval(
        () => {
          const stamp = Date.now()
          const kind =
            stamp - start >= this.limits.turnMs
              ? 'duration'
              : stamp - responseAt >= this.limits.idleMs
                ? 'idle'
                : null
          if (!kind || signal.aborted || timeout || !store.owns(o)) return
          timeout = describeHalt(kind, role, 0, this.limits)
          controller.abort()
        },
        Math.max(10, Math.min(5000, Math.floor(Math.min(this.limits.idleMs, this.limits.turnMs) / 3))),
      )
      watch.unref?.()
    })
    const running = Promise.resolve()
      .then(() => {
        valid()
        ctx.conversation = true
        messagesForStage(ctx)
        return (this.opts.execute || execute)(ctx, this.opts.driver || {})
      })
      .catch(failed)
    const task = Promise.race([running, expired])
      .then((result) => {
        if (!this.store.owns(o) || s.running.get(role) !== controller) return
        if (timeout)
          this.complete(s, role, {
            ok: false,
            issues: [timeout.reason],
            metrics: { code: 'STALLED', timeout: timeout.kind },
          })
        else if (!signal.aborted) this.complete(s, role, result)
      })
      .catch((error: unknown) => {
        if (signal.aborted) return
        const e = error instanceof Error ? error : new Error(String(error))
        if (this.opts.onError) this.opts.onError(e)
        else console.error('工序回写失败', role, e.message)
        // A failed completion write must not leave a phantom thread renewing
        // its own lease. Release only after the other writes have settled.
        this.abort(o.key)
        s.lost = true
      })
      .finally(() => {
        clearInterval(watch)
        signal.removeEventListener('abort', release)
        this.pending.delete(session)
        s.running.delete(role)
        if (!s.running.size && (s.lost || !this.store.owns(o) || this.stopped)) {
          this.store.release(o.key)
          this.jobs.delete(o.key)
        }
        this.tick()
      })
    this.pending.set(session, task)
  }
  complete(s: JobState, role: string, result: CrewResult) {
    const o = s.order,
      t = o.tasks[role]
    need(t, 'Unknown workflow step')
    // A turn can finish while a chat message is still being delivered. Let
    // the successor consume that message, never mark it checked on this turn.
    o.workers = Math.max(0, s.running.size - 1)
    if (o.id) o.rev = this.lib.head(o.id)?.rev || o.rev
    const b = budgetFor(o)
    b.recoveries = 0
    t.finished = now()
    t.activity = ''
    t.message = trimmed(result.message, 1550)
    t.issues = (result.issues || []).slice(0, 30).map((v) => trimmed(v))
    t.metrics = result.metrics || {}
    if (o.id && result.message) t.handoff = saveHandoff(this.lib, o, t, result)
    if (result.ok && hasPending(this.lib.db, o.key, role)) {
      t.state = 'queued'
      t.tries = Math.max(0, t.tries - 1)
      t.after = 0
      t.finished = null
      this.notify(o, role, 'note', '收到新意见，交给当前步骤处理')
      return
    }
    const recurrence = noteResult(o, role, result)
    if (result.ok) {
      finished(t, result)
      if (t.session) checkInbox(this.lib.db, o.key, role, t.session)
      for (const f of o.feedback)
        if (
          f.role === role &&
          !f.reworkedAt &&
          (f.by === 'deliver' || f.by === 'supervisor' || (f.by === 'user' && f.sentAt))
        ) {
          f.reworkedAt = now()
          f.reworkedRev = o.rev
        }
      if (role === 'collect' && t.metrics.handoffs?.length) {
        const pending = t.metrics.handoffs.filter(
          (f) => ['layout', 'build'].includes(f.role) && f.source && f.next,
        )
        const step = pending.some((f) => f.role === 'layout') ? 'layout' : 'build'
        if (pending.length && o.tasks[step]?.state === 'done') {
          const note = pending
            .map((f) => f.key + ' · ' + f.source + ' · ' + f.next)
            .join('\n')
            .slice(0, 1750)
          invalidate(o, step, note)
          this.notify(o, role, 'note', '新增实物资料已交给' + label(step) + '，只更新对应部件。')
        }
      }
      if (role === 'build') this.saveStage(o, '已保存装配预览')
      if (role === 'deliver') {
        o.review = { ...t.metrics, at: now() }
        o.state = 'review'
        // Save the usable version first. Only an explicit, photo-backed local
        // correction can cause one incremental pass within the same four steps.
        const fixes = t.metrics.compared ? t.metrics.rework || [] : []
        const adjust = fixes.length && b.returns < Math.min(1, this.limits.returns)
        this.saveStage(o, adjust ? '已保存复核版本，局部修正中' : '四步已完成，等待交付前人工复核')
        if (adjust) {
          b.returns++
          o.round++
          dispatchReturns(o, role, fixes, now())
          this.notify(
            o,
            role,
            'rework',
            '按实拍修正 ' + [...new Set(fixes.map((f) => f.part))].join('、') + '，保留当前版本',
            { fixes },
          )
          return
        }
        const standard = t.metrics.standard
        const status = standard?.open
          ? '结构待补 ' + standard.open + ' 项'
          : standard?.release === 'unverified'
            ? '实物依据或视角待补'
            : t.metrics.compared
              ? '已做实拍对照'
              : '实拍对照待补'
        this.notify(o, role, 'review', '预览已保存 · ' + status + '，待人工复核', { message: t.message })
      } else this.notify(o, role, 'done', label(role) + '完成', { message: t.message })
      return
    }
    const notes = t.issues.join(' · ') || '本次处理暂未完成'
    if (t.metrics.advance) {
      t.state = 'queued'
      t.tries = 0
      t.after = 0
      this.notify(o, role, 'advance', notes, { stage: t.metrics.stage })
      return
    }
    const { code, retryable } = t.metrics
    const timeout = t.metrics.timeout || (code === 'TIMEOUT' ? 'duration' : undefined)
    const fixes = (t.metrics.rework || []).filter((q) => roles.includes(fourRole(q.role)))
    const repeated = recurrence.repeat >= this.limits.repeat
    const exhausted = fixes.length > 0 && b.returns >= this.limits.returns
    const terminal =
      retryable === false ||
      ['AUTH', 'PERMISSION', 'REVIEWED', 'DENIED', 'WORKER_BUILD', 'BLOCKED'].includes(code || '')
    if (!timeout && !terminal && fixes.length && !exhausted && !repeated) {
      b.returns++
      o.round++
      // A failed producer waiting for an earlier stage has released its worker.
      t.state = 'queued'
      t.tries = 0
      t.after = 0
      dispatchReturns(o, role, fixes, now())
      this.notify(
        o,
        role,
        'rework',
        '仅调整 ' + [...new Set(fixes.map((q) => label(fourRole(q.role))))].join('、') + ' · ' + notes,
        { fixes },
      )
      return
    }
    if (!terminal && (timeout || (!exhausted && !repeated)) && t.tries < 2) {
      t.state = 'queued'
      t.after = Date.now() + Math.max(0, this.opts.backoff ?? 2500)
      t.feedback = notes
      this.notify(o, role, 'retry', label(role) + '保留进度重试 · ' + notes)
      return
    }
    t.state = 'blocked'
    o.state = 'blocked'
    t.after = 0
    const kind = timeout || (terminal ? 'blocked' : repeated ? 'repeat' : exhausted ? 'returns' : 'blocked')
    const halt = describeHalt(kind, role, recurrence.repeat, this.limits)
    o.halt = { ...halt, owner: recurrence.owner, code, reason: kind === 'blocked' ? notes : halt.reason }
    const saved = this.saveStage(o, o.halt.reason)
    this.notify(
      o,
      role,
      'blocked',
      label(role) + ' · ' + notes + (saved?.hash ? ' · 可查看已保存模型' : ''),
      { halt: o.halt },
    )
  }
  async stop() {
    this.stopped = true
    clearInterval(this.timer)
    clearInterval(this.beat)
    for (const key of this.jobs.keys()) this.abort(key)
    await Promise.allSettled(this.pending.values())
    for (const k of this.jobs.keys()) this.store.release(k)
    this.jobs.clear()
  }
}
