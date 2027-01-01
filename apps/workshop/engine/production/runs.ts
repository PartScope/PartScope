import { Worker } from 'node:worker_threads'
import { join, dirname, resolve } from 'node:path'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { need, requireValue, safeId, sha, uid, now, explain } from '../util.ts'
import { appendFacts } from '../project.ts'
import { Library } from '../library.ts'
import { archiveKit, materialize } from './intake.ts'
import { kitCLI } from './kit.ts'
import { lightingOrder, bindLight } from './lighting.ts'
import { printOrder, buildPrint } from './lettering.ts'
import { planType } from './contract.ts'
import { status } from './flow.ts'

import { z } from 'zod'
import {
  buildResult,
  candidatesSchema,
  inventorySchema,
  jobsSchema,
  planReport,
  readOrder as read,
  recipeSchema,
  reviewsSchema,
  revision,
  runSummary,
  type RunSummary,
  type RunTask,
  type KitFlags,
} from './work-orders.ts'
type RunEvent = { stage: string; note: string; at: string }
function save(path: string, data: object) {
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
}
function file(root: string, name: string) {
  need(typeof name === 'string' && name.length > 0, '未指定输入文件')
  return resolve(root, name)
}
export function overview(lib: Library) {
  return lib.db
    .prepare('SELECT data FROM factory_runs ORDER BY at DESC LIMIT 40')
    .all()
    .map((x) => runSummary.parse(JSON.parse(z.string().parse(x.data))))
}
// The preview/checkin stages always call the same tools as the agent.
// No input is executable. Operational state survives process restarts.
function tracker(lib: Library, id: string, job: string) {
  const events: RunEvent[] = []
  const trace = { id, job, started: now(), at: now(), state: 'running', events }
  const write = lib.db.prepare('INSERT OR REPLACE INTO factory_runs VALUES(?,?,?,?,?)')
  function mark(stage: string, note: string, details: object = {}, state = 'running') {
    const at = now()
    const record = { stage, note, at, ...details }
    trace.events.push(record)
    const current = Object.assign(trace, record, { state })
    write.run(job, id, state, at, JSON.stringify(trace))
    return current
  }
  lib.tx(() => {
    const existing = lib.db
      .prepare("SELECT job,at FROM factory_runs WHERE project=? AND state='running'")
      .all(id)
    for (const item of existing) {
      need(typeof item.at === 'string' && typeof item.job === 'string', 'Invalid previous run')
      need(Date.now() - Date.parse(item.at) > 3600000, '该项目已有运行中的工作流 ' + item.job, 409, 'BUSY')
      lib.db
        .prepare(
          "UPDATE factory_runs SET state='stopped',data=json_set(data,'$.state','stopped') WHERE job=?",
        )
        .run(item.job)
    }
    mark('start', '检查输入文件与当前修订')
  })
  return mark
}
// An optional re-use of raw candidate extractions from a verified LOCAL
// staging library. Never import checks, decisions or approved facts.
function replayObservations(lib: Library, id: string, rev: number, path: string, expected?: string) {
  need(existsSync(join(path, 'workshop.sqlite')), '未找到候选资料库')
  const other = new Library(path)
  try {
    const old = other.read(id)
    need(expected === old.digest, '候选资料库修订已变更')
    const { doc } = lib.read(id, rev)
    need(
      doc.identity.sku === old.doc.identity.sku && doc.identity.batch === old.doc.identity.batch,
      '只允许复用同一批次的候选',
    )
    let count = 0
    for (const fact of old.doc.facts) {
      if (fact.method !== 'ai' || fact.status !== 'candidate' || fact.agent?.model !== 'gpt-6.3-astra')
        continue
      const src = old.doc.sources.find((s) => s.id === fact.source && !s.quarantine)
      const match =
        src && doc.sources.find((s) => s.hash === src.hash && !s.quarantine && s.batch === src.batch)
      need(match, '候选原件与本次归档不匹配')
      count += appendFacts(lib, doc, [{ ...fact, source: match.id }], 'ai', fact.agent)
    }
    return count ? lib.commit(doc, rev, '复用同一原件的 ' + count + ' 条隔离会话候选，仅待确认').rev : rev
  } finally {
    other.close()
  }
}
export async function runOne(lib: Library, entry: RunTask) {
  const { id, out, job } = entry
  const mark = tracker(lib, id, job)
  const result = (stage: string, note: string, details: object = {}, state = 'waiting') => {
    const log = mark(stage, note, details, state)
    save(join(out, 'run.json'), log)
    return log
  }
  try {
    const recipe = recipeSchema.parse(read(entry.recipe))
    const print = entry.print && printOrder.parse(read(entry.print))
    if (print)
      need(
        print.project === id && entry.expected === print.assembly,
        '印刷订单未对应工单的样品和精确装配版本',
      )
    const lighting = entry.lighting && lightingOrder.parse(read(entry.lighting))
    if (lighting)
      need(lighting.project === id && lighting.assembly === entry.expected, '灯组与工单的装配版本不符')
    async function finish(rev: number, asset: string) {
      const extra = {}
      if (lighting) {
        mark('lighting', '核对光窗、灯珠位置与控制区', { rev, asset })
        const check = bindLight(lib, rev, lighting, {
          write: entry.checkin,
          expected: entry.lightingExpected,
        })
        Object.assign(extra, {
          lighting: check.digest,
          leds: check.leds,
          windows: check.windows,
          rev: check.rev,
        })
        rev = check.rev
      }
      if (!print) return extra
      mark('print', '核对字位、排印文字并统一封装侧壁材料', { rev, asset })
      const r = await buildPrint(lib, rev, print, {
        directory: join(out, 'print'),
        write: entry.checkin,
        expected: entry.printExpected,
      })
      return {
        ...extra,
        rev: r.rev,
        print: r.model,
        coated: r.coatings.length,
        printed: r.textures.filter((x) => x.redrawn).length,
        layers: r.textures.length,
      }
    }
    let rev = entry.rev
    const step = (op: string, extra: Pick<KitFlags, 'expected' | 'page'> = {}) =>
      kitCLI(lib, [op, entry.recipe], { session: job, offline: entry.offline, out, rev, ...extra })
    const p = planType.parse(materialize(recipe.plan)),
      fingerprint = sha(Buffer.from(JSON.stringify(p)))
    need(id === p.id, '工单与项目不一致')
    lib.compare(id, rev)
    const old = rev ? lib.read(id).doc : null
    if (old?.factory && old.factory.plan !== fingerprint) {
      need(
        entry.replace === true && rev === entry.rev,
        '工单与现有清单不同，请指定明确的返工修订',
        409,
        'MISMATCH',
      )
    }
    if (entry.origin && (!old?.factory || entry.replace)) {
      const raw = z
        .object({ id: z.string(), identity: z.object({ sku: z.string() }) })
        .parse(read(entry.origin))
      need(raw.id === id && raw.identity.sku === p.sku, '资料清单与产品不一致')
      mark('intake', '核对原始照片、图纸和批次', { rev })
      rev = (await archiveKit(lib, entry.origin, rev, { offline: entry.offline })).rev
    }
    need(rev > 0, '没有导入原件')
    if (entry.observations && !old?.factory) {
      mark('observations', '按原件指纹整理同批次的 AI 候选', { rev })
      rev = replayObservations(lib, id, rev, entry.observations, entry.digest)
    }
    if (entry.retained && !old?.factory) {
      mark('versions', '核对前次工单中保留的原版封装、四视图和原始模型', { rev })
      const { retainParts } = await import('./retained.ts')
      const details = await retainParts(
        lib,
        entry,
        fingerprint,
        read(requireValue(entry.review, '请提供对应的核对记录')),
      )
      mark('restored', '复用了 ' + details.preserved + ' 个有记录的原版零件', { rev, ...details })
    }
    if (!old?.factory || old.factory.plan !== fingerprint) {
      mark('evidence', '验证照片配准、参考资料、点位与接插件', { rev })
      const info = planReport.parse(await step('check'))
      mark('inventory', '检索已入库的精确版本', {
        rev,
        total: info.report.count,
        families: info.report.families,
      })
      rev = revision.parse(await step('submit')).rev
    }
    let s = status(lib, id)
    need(s.rev === rev && !s.issues.length && s.plan === fingerprint, s.issues[0] || '清单已变更，停止运行')
    if (s.ready) {
      need(s.receipt, 'Missing checked assembly receipt')
      if (entry.expected) need(s.receipt.asset === entry.expected, '已检入的版本与工单预期不符')
      return result(
        'current',
        print ? '复用装配并复核排印层' : '已检入相同清单，复用原修订',
        {
          rev,
          asset: s.receipt.asset,
          total: s.receipt.instances,
          versions: s.receipt.unique,
          deviations: s.receipt.deviations,
          ...(await finish(rev, s.receipt.asset)),
        },
        'checked',
      )
    }
    if (!s.freeze) {
      mark('prepare', '核对精确封装并生成缺件的四视图', { rev, total: p.parts.length })
      // A parallel job may have admitted a shared footprint after submit.
      // Refresh through the agent API, then repeat candidate verification.
      // At least one more family must resolve on each retry. Never substitute
      // a similarly named part or bypass the inventory/approval checks.
      let candidates: z.output<typeof candidatesSchema> | undefined
      while (!candidates) {
        try {
          candidates = candidatesSchema.parse(await step('prepare'))
        } catch (e) {
          if ((e != null && typeof e === 'object' && 'code' in e ? e.code : undefined) !== 'REUSE') throw e
          const old = requireValue(s.inventory, 'Missing inventory').rows.filter(
            (r) => r.matches.length,
          ).length
          const fresh = revision.parse(await step('rescan'))
          rev = fresh.rev
          s = status(lib, id)
          need(
            !s.issues.length && s.plan === fingerprint && s.rev === rev,
            '复核时工程已变更',
            409,
            'MISMATCH',
          )
          if (
            requireValue(s.inventory, 'Missing refreshed inventory').rows.filter((r) => r.matches.length)
              .length <= old
          )
            throw e
          mark('refresh', '并行工单已完成零件入库，刷新候选并核实复用', { rev })
        }
      }
      const { drafts, reused, unresolved } = candidates
      const matched = reused.reduce((sum, r) => sum + r.count, 0)
      mark('candidates', '完成 ' + matched + ' 个点位的复用检查', {
        rev,
        matched,
        generated: drafts.length,
        pending: unresolved.length,
      })
      if (unresolved.length)
        return result('missing', '仍需补充上游候选或结构依据', { rev, pending: unresolved.length })
      if (drafts.length) {
        const reviews =
          entry.review && existsSync(entry.review)
            ? reviewsSchema.parse(read(entry.review))
            : recipe.reviews || {}
        const unknown = drafts.filter(
          (d) =>
            reviews[d.family]?.expected !== d.sha256 ||
            reviews[d.family]?.preview !== d.preview ||
            (reviews[d.family]?.review?.trim().length ?? 0) < 12,
        )
        if (unknown.length)
          return result('review', '核对图缺少对应的复核记录', {
            rev,
            pending: unknown.length,
            missing: unknown.map((d) => d.family).slice(0, 28),
          })
        save(join(out, 'reviews.json'), reviews)
        mark('admit', '按已核对的几何与预览指纹加库', { rev })
        await step('admit')
        rev = requireValue(lib.head(id), 'Missing current revision').rev
      }
      s = status(lib, id)
      const inventory = inventorySchema.parse(s.inventory)
      if (inventory.missing || (!recipe.bindings && inventory.suggested.length !== inventory.families))
        return result('choose', '存在多个候选或缺少零件，请核对版本', { rev })
      mark('lock', '按物料、封装和尺寸锁定版本', { rev })
      await step('lock')
      rev = requireValue(lib.head(id), 'Missing current revision').rev
    }
    mark('assemble', '通过公共库模型生成分阶段装配', { rev })
    const preview = buildResult.parse(await step('preview'))
    const { hash: asset, instances: total, unique: versions, deviations, contacts, frames } = preview
    mark('gauge', '回读模型并复核触点、间隙与孔位', {
      rev,
      total,
      versions,
      contacts,
      asset,
      deviations,
      frames,
    })
    await step('inspect', { page: frames })
    if (entry.expected)
      need(entry.expected === asset, '与经复核的装配指纹不一致，保留预览但不检入', 409, 'MISMATCH')
    if (!entry.checkin) return result('preview', '预览完成，未检入或签核', { rev, asset }, 'preview')
    if (!entry.expected) return result('review', '已输出装配检查图，等待精确装配指纹', { rev, asset })
    mark('checkin', '对照装配指纹并重新执行量规检查', { rev })
    const final = buildResult.parse(await step('checkin', { expected: asset }))
    return result(
      'checked',
      p.coverage ? '已检入正面外形预览，等待背面证据' : '已检入本机，等待实物复核',
      {
        rev: final.rev,
        asset: final.hash,
        deviations: final.deviations,
        ...(await finish(final.rev, final.hash)),
      },
      'checked',
    )
  } catch (e) {
    const issue = explain(e)
    return result(
      'stop',
      String(issue.message).slice(0, 300),
      { rev: lib.head(id)?.rev || 0, code: issue.code },
      'failed',
    )
  }
}

function worker(base: string, entry: RunTask) {
  return new Promise<RunSummary>((resolve, reject) => {
    const w = new Worker(new URL('./run-worker.ts', import.meta.url), { workerData: { base, entry } })
    w.once('error', reject)
    w.once('message', (r: unknown) => {
      if (r && typeof r === 'object' && 'error' in r && typeof r.error === 'string')
        return reject(new Error(r.error))
      const parsed = runSummary.safeParse(r)
      if (parsed.success) resolve(parsed.data)
      else reject(parsed.error)
    })
    w.once('exit', () => reject(Error('装配线程中止')))
  })
}
export async function runPacket(
  lib: Library,
  path?: string,
  flags: { workers?: number | string; out?: string; offline?: boolean; checkin?: boolean } = {},
) {
  need(path, 'Missing job packet')
  const config = jobsSchema.parse(read(path)),
    root = dirname(resolve(path))
  need(
    config.format === 'PartScope/runs/1' && config.jobs?.length > 0 && config.jobs.length <= 200,
    '工作流文件格式无效',
  )
  const count = Number(flags.workers || config.workers || 2)
  need(Number.isInteger(count) && count >= 1 && count <= 4, '工作线程数应为 1 到 4')
  const used = new Set<string>()
  const batch = uid('batch')
  const queue = config.jobs.map((e): RunTask => {
    const id = safeId(e.id)
    need(!used.has(id), '同一批工作流不能重复装配同一项目')
    used.add(id)
    need(Number.isInteger(e.rev) && e.rev >= 0, '请写明当前修订，新项目用 0')
    const job = uid('flow')
    const out = resolve(flags.out || join(root, 'runs'), batch, id)
    mkdirSync(out, { recursive: true })
    return {
      id,
      job,
      out,
      lighting: e.lighting && file(root, e.lighting),
      lightingExpected: e.lightingExpected,
      print: e.print && file(root, e.print),
      printExpected: e.printExpected,
      recipe: file(root, e.recipe),
      origin: e.origin && file(root, e.origin),
      review: e.review && file(root, e.review),
      retained: e.retained && { ...e.retained, library: file(root, e.retained.library) },
      observations: e.observations && file(root, e.observations),
      digest: e.digest,
      expected: e.expected,
      rev: e.rev,
      offline: flags.offline || !e.online,
      replace: e.replace === true,
      checkin: flags.checkin === true,
    }
  })
  const results: RunSummary[] = []
  async function next() {
    for (let task: RunTask | undefined; (task = queue.shift());) {
      try {
        results.push(await worker(lib.base, task))
      } catch (caughtReason) {
        const err = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

        const item = {
          id: task.id,
          job: task.job,
          at: now(),
          state: 'failed',
          stage: 'worker',
          note: String(err.message).slice(0, 420),
        }
        lib.db
          .prepare('INSERT OR REPLACE INTO factory_runs VALUES(?,?,?,?,?)')
          .run(item.job, item.id, item.state, item.at, JSON.stringify(item))
        results.push(item)
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(count, queue.length) }, next))
  const summary = {
    batch,
    completed: results.filter((r) => r.state === 'checked' || r.state === 'preview').length,
    failed: results.filter((r) => r.state === 'failed').length,
    waiting: results.filter((r) => r.state === 'waiting').length,
    jobs: results,
  }
  save(resolve(flags.out || join(root, 'runs'), batch, 'summary.json'), summary)
  return summary
}
