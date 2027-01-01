import type { ServerResponse } from 'node:http'
import type { Reply } from '../http-types.ts'
import type { ForemanOptions } from './controller.ts'
import type { AstraChat } from '../astra.ts'
import { z } from 'zod'
const isPayload = (input: object): input is Record<string, unknown> => input !== null && !Array.isArray(input)
const controlInput = z.object({
  role: z.string().optional(),
  reason: z.string().optional(),
  note: z.string().optional(),
  session: z.string().optional(),
  context: z.unknown().optional(),
})
type OrderCard = Pick<Order, 'key' | 'id' | 'at' | 'workflow' | 'delivery' | 'renewal'> &
  Partial<Pick<Order, 'review'>>
type AtlasRelease = { id: string; type: string; revision: number; proof: string; at: string }
import type { Orders } from './store.ts'
import type { Order } from './types.ts'
import type { Library } from '../library.ts'
import { seatSettings, reserve } from './reservations.ts'
import { projectStandard, synopsis, reviewAngle, viewsFor } from './four/standard.ts'
import { ledger, workPlan } from './four/workbook.ts'
import { modelIndex } from './four/standard.ts'
import { renderSheet } from '../stock/preview.ts'
import { roster, capacity as fixedCapacity } from './seats.ts'
import { Dialogue } from './dialogue.ts'
import { checkpointSummary, pinCheckpoint, stageVersions } from './checkpoint.ts'
import { stageRoute } from './stage-download.ts'
import { limits, historyFor, restoreBudget } from './history.ts'
import { progress } from './review/progress.ts'
import { stationComparison } from '../station-references.ts'
import { comparisonRoute } from './evidence/comparison.ts'
import { evaluateFeedback, feedbackPair } from './feedback-checks.ts'
import { feedbackForDisplay, timeline } from './timeline.ts'
import { fitRoute } from './donor/fit-display.ts'
import { donorState } from './donor/index.ts'
import { picture, imageOf } from './remarks.ts'
import { plateBytes } from '../package-plates.ts'
import { Foreman } from './controller.ts'
import { fourPhases as phases, orderSummary } from './plan.ts'
import { recipes } from '../../rules/contract.ts'
import { need, safeId, normalize, text, uid, oneOf } from '../util.ts'
import { requested } from '../astra.ts'
import { skillOnly, archiveNotice } from '../production-mode.ts'
import {
  addSlot,
  fixedSlots,
  workbenchSnapshot,
  watchDeskVersion,
  proofFile,
  assigned,
  details,
  addNote,
  noteImage,
} from '../skill-slots.ts'
import { readFileSync } from 'node:fs'

function status(key: string, orders: Orders) {
  const o = orders.load(key)
  const head = o.id && orders.lib.head(o.id)
  if (o.state === 'review' && head && head.rev !== o.rev) {
    const current = orders.lib.read(o.id)
    const approved = current.doc.approval
    if (approved) {
      o.state = 'signed'
      o.rev = current.rev
      o.last = '交付人已签核'
      orders.save(o)
      orders.log(o, 'handoff', 'signed', o.last)
    } else if (o.workflow === 4) {
      o.currentRev = head.rev
    }
  }
  return o
}
export function workshopCrew(
  lib: Library,
  reply: Reply,
  config: ForemanOptions & { dialogue?: AstraChat } = {},
) {
  const foreman = new Foreman(lib, config)
  const store = foreman.store
  const desk = (o: Order) => roster(store.db).get(o.key)
  const summaries = new Map<string, { rev: number; at: string; summary: ReturnType<typeof synopsis> }>()
  const figures = new Map<string, Promise<Buffer<ArrayBuffer>>>()
  function inspect(o: OrderCard, detail = false) {
    if (o.workflow !== 4 || !o.id) return
    const rev = lib.head(o.id)?.rev
    if (!rev) return
    const prior = summaries.get(o.key)
    if (!detail && prior?.rev === rev && prior.at === o.at) return prior.summary
    const { doc } = lib.read(o.id)
    const review = detail ? o.review : store.load(o.key)?.review
    const v = projectStandard(lib, doc, review?.asset === doc.model?.hash ? review?.report : undefined)
    const summary = synopsis(v)
    if (summaries.size > 64) summaries.clear()
    summaries.set(o.key, { rev, at: o.at, summary })
    if (!detail) return summary
    const index = modelIndex(lib, doc)
    const journal = ledger(lib, doc.id)
    const production = workPlan(doc, { index, journal, verbose: true })
    const publicPlan = production.map((row) => ({
      ...row,
      history: Object.fromEntries(
        Object.entries(row.history || {}).map(([key, entries]) => [
          key,
          entries.slice(-4).map(({ session: _session, ...a }) => a),
        ]),
      ),
    }))
    const proofs = review?.asset === doc.model?.hash ? review?.report?.studio || [] : []
    return {
      ...v,
      production: publicPlan,
      proofs: proofs.map(({ angle, view, source, ids, focus, lights }, i) => ({
        angle,
        view,
        source,
        ids: (focus?.length ? focus : ids)?.slice(0, 3),
        lights,
        i,
      })),
      modelRev: doc.model?.revision,
    }
  }
  const delivery = (o: OrderCard) =>
    checkpointSummary(lib, { ...o, renewal: kind(o) }) || (!kind(o)?.prepared ? o.delivery : undefined)
  const kind = (o: OrderCard) => o.renewal || (lib.cache('crew/renewal/1/' + o.key) as Order['renewal'])
  const atlas = (id: string) => {
    const r = id ? (lib.cache('atlas/release/1/' + id) as AtlasRelease | undefined) : undefined
    return r?.id === id && r?.type === 'photo-catalogue'
      ? { revision: r.revision, proof: r.proof, at: r.at }
      : undefined
  }
  const chat = new Dialogue(foreman, config)
  const lastEvent = lib.db.prepare('SELECT MAX(seq) AS evt FROM crew_events')
  const generation = lib.db.prepare(
    'SELECT count(*) AS n,max(rowid) AS last,sum(version) AS gen FROM crew_orders',
  )
  const listeners = new Set<(version: string) => void>()
  const streams = new Set<ServerResponse>()
  const deskVersion = watchDeskVersion()
  let marker = '',
    timer: ReturnType<typeof setInterval> | undefined
  function send() {
    if (!listeners.size) return
    const { n, last, gen } = generation.get()!,
      version =
        String(n) +
        '/' +
        last +
        '/' +
        gen +
        '/' +
        chat.version.get()?.v +
        '/' +
        lastEvent.get()?.evt +
        (skillOnly(lib) ? '/' + deskVersion() : '')
    if (version !== marker) {
      marker = version
      for (const notify of listeners) notify(version)
    }
  }
  function watch(res: ServerResponse) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    })
    const notify = (v: string) => {
      if (!res.destroyed) res.write('data: ' + JSON.stringify(v) + '\n\n')
    }
    const keep = setInterval(() => {
      if (!res.destroyed) res.write(': keep\n\n')
    }, 12000)
    streams.add(res)
    listeners.add(notify)
    notify(marker)
    res.once('close', () => {
      clearInterval(keep)
      streams.delete(res)
      listeners.delete(notify)
    })
  }
  const projects = lib.db.prepare(
    "SELECT id, json_extract(content,'$.identity.name') name, json_extract(content,'$.identity.sku') sku FROM revisions JOIN (SELECT id k,MAX(rev) top FROM revisions GROUP BY id) ON k=id AND top=rev WHERE json_extract(content,'$.sandbox')=0 AND json_extract(content,'$.optics') IS NULL AND json_extract(content,'$.approval') IS NULL AND json_extract(content,'$.recipe') IS NULL",
  )
  function exact(name: string) {
    const q = normalize(name)
    const rows = projects.all().filter((v) => q && [v.name, v.sku].some((x) => x && normalize(x) === q))
    return rows.length === 1 ? String(rows[0]!.id) : ''
  }
  const route = async (
    res: ServerResponse,
    key: string | undefined,
    op: string | undefined,
    url: URL,
    p?: object,
    bytes?: Buffer,
  ) => {
    need(p === undefined || isPayload(p), 'Invalid request body')
    // A published lens belongs to the product edition. Its lifetime is not
    // limited to the time this product occupies a production slot.
    if (p === undefined && key && op === 'ink' && lib.head(key)) {
      res.setHeader('Cache-Control', 'no-store')
      return reply(res, plateBytes(lib, key, url.searchParams), 'image/webp')
    }
    if (skillOnly(lib)) {
      if (key === 'slots' && op === 'create' && p !== undefined) {
        const name = text(p.name, '产品名称', 170, true)
        const category = oneOf(
          p.category,
          Object.keys(recipes).filter((k) => k !== 'fixture'),
          '产品类型',
        )
        const focus =
          text(p.focus, '制作重点', 500) || '核对型号和版本，采集资料并配准，按品类规范建模、试装与复核。'
        // Repeated submissions reopen the same work order. Never reshuffle a full desk.
        const prior = fixedSlots().find(
          (row: { name: string; category: string }) =>
            row.category === category && normalize(row.name) === normalize(name),
        )
        if (prior && lib.head(prior.id)) return reply(res, prior)
        const existing = exact(name)
        const doc = existing && lib.read(existing).doc
        const shared = doc && doc.category === category && normalize(doc.identity.name) === normalize(name)
        const id = shared ? existing : uid(category)
        const slot = addSlot(lib, {
          id,
          slug: uid(category),
          category,
          identity: shared ? doc.identity : { name },
          focus,
        })
        return reply(res, slot)
      }
      if (!key && p === undefined && url.searchParams.get('desk') === '1') {
        const team = workbenchSnapshot(lib)
        return reply(res, {
          skillOnly: true,
          team,
          orders: [],
          capacity: team.concurrency,
          seats: team.slots.length,
          seatCapacity: team.capacity ?? team.concurrency,
        })
      }
      if (key && op && ['desk', 'sheet', 'compare', 'notes', 'attachment', 'ink', 'trial'].includes(op)) {
        const r = assigned(lib, key)
        res.setHeader('Cache-Control', 'no-store')
        if (p === undefined) {
          if (op === 'desk') return reply(res, details(r))
          if (op === 'trial') {
            const seq = Number(url.searchParams.get('seq'))
            need(Number.isSafeInteger(seq) && seq > 0, '请选择已送入预览的模型帧')
            const record = lib.cache('skill-trial/' + r.id + '/' + seq)
            need(record, '本帧没有配套交互资料，请切回最新制作帧', 404)
            return reply(res, record)
          }
          if (op === 'ink') return reply(res, plateBytes(lib, r.id, url.searchParams), 'image/webp')
          if (op === 'attachment')
            return reply(res, noteImage(r, url.searchParams.get('item') || ''), 'image/png')
          if (op === 'sheet' || op === 'compare')
            return reply(res, readFileSync(proofFile(r.id, op)), 'image/jpeg')
        } else if (op === 'notes') return reply(res, addNote(r, 'user', p.body, await picture(bytes), p))
        need(false, '操作不可用', 405)
      }
    }
    if (p === undefined) {
      if (key === 'events') return watch(res)
      if (key && op === 'section') {
        const o = store.load(key),
          view = url.searchParams.get('view')
        need(o.id && o.workflow === 4, '没有装配视图', 404)
        const { doc } = lib.read(o.id),
          m = doc.model
        need(
          view && m?.hash && m.components && viewsFor(doc.category).some((v) => v.id === view),
          '暂未生成该视角',
          404,
        )
        need(String(m.revision) === url.searchParams.get('revision'), '装配已更新，请重新打开核对图', 409)
        if (url.searchParams.has('proof')) {
          const i = Number(url.searchParams.get('proof'))
          const proof = o.review?.asset === m.hash ? o.review?.report?.studio?.[i] : undefined
          need(Number.isSafeInteger(i) && i >= 0 && proof?.picture, '该视图尚无影棚记录', 404)
          res.setHeader('Cache-Control', 'no-store')
          return reply(res, lib.get(proof.picture), 'image/jpeg')
        }
        const frame = reviewAngle(doc, view)
        need(frame.only.length, frame.absent || '缺少实体', 404)
        const k = [o.id, m.revision, view].join('/')
        if (!figures.has(k)) {
          if (figures.size >= 8) figures.delete(figures.keys().next().value!)
          figures.set(
            k,
            renderSheet(lib.get(m.hash), frame.mode, { assembly: true, detail: true, only: frame.only }),
          )
        }
        const buffer = await figures.get(k)!.catch((e: unknown) => {
          figures.delete(k)
          throw e
        })
        res.setHeader('Cache-Control', 'no-store')
        return reply(res, buffer, 'image/png')
      }
      if (key && op === 'stage-versions') return reply(res, { versions: stageVersions(lib, store.load(key)) })
      if (key && op === 'history')
        return reply(res, { ...historyFor(store.db, store.load(key).key), limits: foreman.limits || limits })
      if (key && op?.startsWith('stage-')) return stageRoute(lib, store.load(key), op, res, url, reply)
      if (key === 'compare' && !op) {
        const { body, mime } = stationComparison(store, url, comparisonRoute)
        return reply(res, body, mime)
      }
      if (key && op === 'fit') {
        const { body, mime } = fitRoute(lib, store.load(key), url)
        res.setHeader('Cache-Control', 'no-store')
        return reply(res, body, mime)
      }
      if (key && op === 'donor-image') {
        const o = store.load(key),
          grant = o.donor?.grant
        need(grant?.job === o.key && grant?.id === o.id, '工单不含授权参照', 404)
        const q = donorState(lib, o.id, grant).available.find((s) => s.id === url.searchParams.get('source'))
        need(q && q.hash === url.searchParams.get('hash'), '样板原件已更新或未授权', 404)
        const raw = lib.get(q.hash)
        need(raw?.length, '参照原图缺失')
        return reply(res, raw, raw[0] === 255 ? 'image/jpeg' : raw[0] === 82 ? 'image/webp' : 'image/png')
      }
      if (key && op === 'difference') {
        const frame = feedbackPair(lib, store.load(key), url.searchParams)
        res.setHeader('Cache-Control', 'no-store')
        return frame.bytes ? reply(res, frame.bytes, 'model/gltf-binary') : reply(res, frame)
      }
      if (key && op === 'photo') {
        const raw = chat.image(key, url.searchParams.get('item') || '', Number(url.searchParams.get('index')))
        return reply(res, raw, 'image/png')
      }
      if (key && op === 'chat') return reply(res, chat.list(key, Number(url.searchParams.get('before'))))
      if (key && op === 'timeline')
        return reply(res, timeline(store, store.load(key), Number(url.searchParams.get('before'))))
      if (key && op === 'image') {
        const bytes = imageOf(lib, store.load(key), url.searchParams.get('item') || '')
        res.setHeader('Cache-Control', 'no-store')
        return reply(res, bytes, 'image/png')
      }
      if (key === 'project') {
        const k = store.forProject(safeId(op))
        if (!k) return reply(res, { order: null })
        const o = status(k, store)
        return reply(res, {
          order: { ...orderSummary(o), seat: desk(o) },
          phases,
          active: Object.values(o.tasks)
            .filter((t) => t.state === 'running')
            .map(({ role, activity }) => ({ role, activity })),
        })
      }
      if (key) {
        status(key, store)
        const base = store.detail(key)
        const o = {
          ...base,
          seat: desk(base),
          ...seatSettings(store.db)(base.key),
          atlas: atlas(base.id),
          renewal: kind(base),
          delivery: delivery(base),
          standard: inspect(base, true),
          bounds: foreman.limits,
        }
        let validation: Order['review'] | ReturnType<typeof progress> | undefined,
          validationError: string | undefined,
          responseError: string | undefined
        let responses: Omit<ReturnType<typeof evaluateFeedback>[number], 'note'>[] | undefined
        if (!o.budget && o.state !== 'sample') restoreBudget(store.db, o)
        o.feedback = feedbackForDisplay(store, o)
        if (o.workflow === 4) validation = o.review || o.tasks.build?.metrics
        else
          try {
            validation = progress(lib, o)
          } catch (caughtReason) {
            const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
            validationError = '验收记录暂不可读 · ' + String(e.message).slice(0, 165)
          }
        if (o.workflow !== 4)
          try {
            responses = evaluateFeedback(lib, o, { preview: true }).map(({ note: _note, ...item }) => item)
          } catch {
            responseError = '无法核对当前模型，请稍后刷新'
          }
        if (o.donor) o.donor.evidence = donorState(lib, o.id, o.donor.grant)
        // The detail read keeps the operator's feedback and worker messages on
        // the same project even when a different process owns the running agent.
        return reply(res, {
          ...o,
          validation,
          validationError,
          responses,
          responseError,
          timeline: timeline(store, o),
          chat: chat.list(key),
        })
      }
      const fixed = roster(store.db),
        assignment = seatSettings(store.db)
      const orders = store.list().map((o) => ({
        ...o,
        ...assignment(o.key),
        seat: fixed.get(o.key),
        renewal: kind(o),
        atlas: atlas(o.id),
        delivery: delivery(o),
        standard: fixed.has(o.key) ? inspect(o) : o.delivery?.standard,
      }))
      orders.sort(
        (a, b) =>
          (a.reserved || a.seat?.slot || 99) - (b.reserved || b.seat?.slot || 99) ||
          Number(a.draining) - Number(b.draining),
      )
      const team = skillOnly(lib) ? workbenchSnapshot(lib) : undefined
      return reply(res, {
        orders,
        phases,
        capacity: team?.concurrency ?? foreman.width,
        model: requested,
        seats: team?.slots.length ?? fixed.size,
        seatCapacity: team?.capacity ?? team?.concurrency ?? fixedCapacity,
        skillOnly: !!team,
        team,
      })
    }
    need(!skillOnly(lib) || ['pause', 'cancel', 'saveStage'].includes(op || ''), archiveNotice, 409)
    if (!key) {
      need(
        Object.keys(p).every((k) => ['query', 'id'].includes(k)) && typeof p.query === 'string',
        '只需填写产品名称',
      )
      const id = p.id ? safeId(p.id) : exact(p.query)
      if (id) {
        const prev = store.forProject(id)
        if (prev && store.load(prev).state !== 'cancelled')
          return reply(res, { ...store.detail(prev), reused: true })
      }
      const current = foreman.submit({ query: p.query, id, source: id ? 'resume' : 'name' })
      return reply(res, current)
    }
    need(op, 'Missing operation')
    if (op === 'reserve') {
      need(
        typeof p.slot === 'number' &&
          typeof p.expected === 'string' &&
          Object.keys(p).every((k) => ['slot', 'expected'].includes(k)),
        '指定工位需要当前记录',
      )
      const state = reserve(store, safeId(key), p.slot, p.expected)
      send()
      foreman.tick()
      return reply(res, state)
    }
    if (op === 'saveStage') {
      const o = store.load(key)
      need(
        !o.workers && !['running', 'queued', 'cancelled', 'signed'].includes(o.state),
        '制作中的版本由工位保存，请使用已有阶段交付',
      )
      const delivery = pinCheckpoint(lib, o, '按需保存当前进度')
      store.log(o, '', 'checkpoint', '已保存' + delivery.scope)
      return reply(res, { delivery })
    }
    if (op === 'chat') return reply(res, await chat.post(key, p, bytes))
    if (['stopReply', 'retryReply', 'confirm', 'withdraw'].includes(op))
      return reply(res, chat.control(key, op, safeId(p.id)))
    need(!bytes || op === 'feedback', '仅反馈接受画面附件')
    const shot = bytes ? await picture(bytes) : undefined
    const input = controlInput.safeParse(p)
    need(input.success, 'Invalid order controls')
    return reply(res, foreman.control(key, op, input.data, shot))
  }
  return {
    route,
    foreman,
    start() {
      if (!skillOnly(lib)) {
        foreman.start()
        chat.start()
      }
      timer = setInterval(send, 570)
      timer.unref()
    },
    async stop() {
      clearInterval(timer)
      for (const res of streams) res.end()
      await chat.stop()
      await foreman.stop()
    },
  }
}
