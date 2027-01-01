import { z } from 'zod'
import { at } from '../../coordinates.ts'
import type { Ledger } from './contract.ts'
import type { References } from './evidence.ts'
import type { JobContext } from '../types.ts'
import type { Project, Revision, ProjectChange } from '../../project-types.ts'
// The worker's project database and JavaScript are never opened here.
// Operate on a disposable in-memory revision and stock snapshot of the
// trusted host, then commit its contents with one compare-and-swap.
import type { Library } from '../../library.ts'
import { DatabaseSync } from 'node:sqlite'
import fs from 'node:fs'
import { resolve, join } from 'node:path'
import { need, requireValue, hash, sha } from '../../util.ts'
import { verifyStorage } from '../../library.ts'
import { edit } from '../../project.ts'
import { inspectModel } from '../../glb.ts'
import { liveBytes } from '../../live.ts'
import { audit } from '../../audit.ts'
import { requireEntry } from '../../production/entry.ts'
import { stockProblems } from '../../stock/bindings.ts'
import {
  spec,
  packet,
  blocked,
  proofFormat,
  stop,
  surveyKey,
  surveySchema,
  supplySchema,
} from './contract.ts'
import { records, resolveReceipt } from './evidence.ts'
import { measureCard, seal, certIssues } from './receipt.ts'

export type CardContext = Pick<JobContext, 'lib' | 'id' | 'role'> &
  Partial<Pick<JobContext, 'valid' | 'signal' | 'event' | 'serialize'>> & { order?: { id: string } }
const priorPhysical = z.looseObject({ measures: z.looseObject({ physical: z.string() }) })
const replayReceipt = priorPhysical.extend({
  digest: z.string(),
  schema: z.string(),
  ledger: z.looseObject({ id: z.string(), asset: z.string() }),
  frame: z.looseObject({ asset: z.string() }),
})
export function workspace(main: Library, state: Revision) {
  const id = state.doc.id,
    lib: Library = Object.create(main),
    objects = new Map<string, Buffer<ArrayBuffer>>(),
    cache = new Map<string, unknown>()
  const gate = `production/gate/1/${id}` as const
  // Do not silently enrol a project in the temporary database.
  need(main.cache(gate)?.id === id, '当前项目未启用生产前置检查')
  let now = structuredClone(state)
  const store = new DatabaseSync(':memory:')
  store.exec('CREATE TABLE stock(key TEXT PRIMARY KEY,id TEXT,version TEXT,record TEXT,digest TEXT,at TEXT)')
  const insert = store.prepare('INSERT INTO stock VALUES(?,?,?,?,?,?)')
  for (const r of main.db.prepare('SELECT key,id,version,record,digest,at FROM stock').iterate()) {
    const { key, id, version, record, digest, at } = r
    need(
      key !== undefined &&
        id !== undefined &&
        version !== undefined &&
        record !== undefined &&
        digest !== undefined &&
        at !== undefined,
      'Invalid stock record',
    )
    insert.run(key, id, version, record, digest, at)
  }
  Object.assign(lib, {
    db: store,
    cachedBoards: new Map<string, import('../../project-types.ts').BoardMap>(),
  })
  lib.read = (key: string, rev?: number) => {
    if (key === 'optics-' + id) return main.read(key, rev)
    need(key === id && (rev == null || rev === now.rev), '禁止跨项目或历史状态混用')
    return structuredClone(now)
  }
  lib.head = (key: string) => {
    need(key === id, '工单不匹配')
    return { rev: now.rev, digest: now.digest }
  }
  lib.commit = (doc: Project, rev: number, note: string) => {
    need(doc.id === id, '临时库只允许当前工单')
    lib.compare(id, rev)
    const digest = hash(doc)
    if (now.digest !== digest) now = { rev: rev + 1, doc: structuredClone(doc), digest, note, at: now.at }
    return lib.read(id)
  }
  lib.put = (b: Uint8Array) => {
    const digest = sha(b)
    if (!main.present(digest)) objects.set(digest, Buffer.from(b))
    return digest
  }
  lib.get = (k: string) => objects.get(k) ?? main.get(k)
  lib.present = (k: string) => objects.has(k) || main.present(k)
  const cached = (k: string, v?: unknown) => {
    if (v !== undefined) {
      cache.set(k, v)
      return
    }
    return cache.has(k) ? cache.get(k) : main.cache(k)
  }
  Object.assign(lib, { cache: cached })
  const flush = () => {
    for (const [k, b] of objects) need(sha(b) === k, '暂存期间装配对象变化')
    for (const [k, b] of objects) need(main.put(b) === k, '装配对象写入失败')
  }
  return {
    lib,
    flush,
    close() {
      store.close()
    },
  }
}
function valid(ctx: CardContext) {
  ctx.signal?.throwIfAborted()
  ctx.valid?.()
  need(
    ctx.role === 'model' && ctx.id && (!ctx.order?.id || ctx.order.id === ctx.id),
    '仅本工单建模工序可以检入专业显卡版本',
  )
  spec(ctx.id)
}
export function frameCheck(
  lib: Library,
  state: Revision,
  ledger: Pick<Ledger, 'rev' | 'asset' | 'proof' | 'source'> & { id: string },
) {
  const { doc, rev, digest } = state,
    id = doc.id
  need(
    id === ledger.id && ledger.source === digest && ledger.rev === rev && !doc.approval,
    '工单修订已变化或已有签核，不覆盖旧版本',
  )
  const f = lib.cache(`render/live/2/${id}`)
  need(
    f?.id === id &&
      f.proof === ledger.proof &&
      f.phase === 'ready' &&
      f.rev === rev &&
      f.base === (doc.model?.hash || '') &&
      f.model?.hash === ledger.asset,
    '需要把当前完整的静态 GLB 先作为最终预览帧送达工坊',
  )
  need(f.job && f.seq > 0 && sha(liveBytes(lib, id, f.model.hash)) === ledger.asset, '工坊实时预览帧已变化')
  return { rev, source: digest, asset: ledger.asset, job: f.job, seq: f.seq }
}
function fixed(doc: Project) {
  const {
    bom: _bom,
    model: _model,
    stock: _stock,
    zoneNote: _zoneNote,
    comparisons: _comparisons,
    ...rest
  } = doc
  return hash(rest)
}
// Replaying the same original is useful only for a superseded receipt. It
// must still pass both whole-model checks and is never a geometry repair.
export function replayMode(lib: Library, doc: Project, asset: string) {
  if (doc.model?.hash !== asset) return false
  const ref = doc.model.cell
  need(ref && certIssues(lib, doc).length, '此版本模型已经检入，不能重复交件')
  const { digest, ...prior } = replayReceipt.parse(lib.data(ref))
  need(
    prior.schema === proofFormat &&
      hash(prior) === digest &&
      prior.ledger?.id === doc.id &&
      prior.ledger.asset === asset &&
      prior.frame?.asset === asset &&
      prior.measures?.physical &&
      sha(lib.get(asset)) === asset,
    '原始收据或模型损坏。只允许对原工单完全相同的 GLB 重验',
  )
  return true
}
export function checkPhysical(
  prior: z.output<typeof priorPhysical> | undefined,
  checks: { physical: string },
  replay: boolean,
) {
  if (!prior) return
  const same = prior.measures.physical === checks.physical
  if (replay) need(same, '同一原件重放时实际表面发生变化')
  else need(!same, '实际装配未变化，不能仅重写标签或文件头')
}

// Only read the bounded static inputs on an already failed pack. They
// cannot replace host records or grant acceptance. A refreshed worker may
// have the right measurements and stock, while the previous export still
// carries their old hashes. In that case the modeller needs to re-export.
function original(site: string, filename: string): unknown {
  const file = join(resolve(site), filename),
    prior = fs.lstatSync(file)
  need(prior.isFile() && prior.nlink === 1 && fs.realpathSync(file) === file, '静态工位输入路径无效')
  const fd = fs.openSync(file, 'r')
  try {
    const stat = fs.fstatSync(fd)
    need(
      stat.isFile() &&
        stat.dev === prior.dev &&
        stat.ino === prior.ino &&
        stat.size > 0 &&
        stat.size <= 16 * 1024 ** 2,
      '静态工位输入已变化',
    )
    const b = Buffer.alloc(stat.size)
    for (let offset = 0; offset < b.length;)
      offset += requireValue(fs.readSync(fd, b, offset, b.length - offset, offset), '静态工位输入不完整')
    const after = fs.fstatSync(fd)
    need(
      stat.size === after.size && stat.mtimeMs === after.mtimeMs && stat.ctimeMs === after.ctimeMs,
      '静态工位输入已变化',
    )
    return JSON.parse(b.toString('utf8').replace(/^\uFEFF/, ''))
  } finally {
    fs.closeSync(fd)
  }
}
export function checkExportInputs(
  site: string,
  ledger: Pick<Ledger, 'id' | 'sku' | 'source' | 'rev' | 'survey' | 'supply' | 'proof'>,
  refs: References,
  state: Revision,
) {
  const { doc, rev, digest } = state
  if (
    doc.id !== ledger.id ||
    doc.category !== 'gpu' ||
    doc.identity.sku !== ledger.sku ||
    spec(doc.id).sku !== ledger.sku ||
    ledger.source !== digest ||
    ledger.rev !== rev
  )
    return
  const { survey, supply, verification } = refs
  const points = surveyKey(survey),
    stock = hash(supply)
  const changed = [ledger.survey !== points && '点位', ledger.supply !== stock && '供应'].filter(Boolean)
  if (
    !changed.length ||
    verification.outcome !== 'continue' ||
    ![survey.proof, supply.proof, verification.proof].every((h) => h === ledger.proof)
  )
    return
  try {
    const copy = surveySchema.parse(original(site, 'survey.json'))
    if (surveyKey(copy) !== points || hash(supplySchema.parse(original(site, 'supply.json'))) !== stock)
      return
    // The exporter omits the derived mm field. If the copy supplies one,
    // a disagreement with the host must still go through normal rejection.
    for (const key of ['parts', 'zones'] as const)
      for (const [i, p] of copy[key].entries()) {
        const mm = at(survey[key], i).mm
        if (p.mm && (!mm || Math.hypot(p.mm[0] - mm[0], p.mm[1] - mm[1]) >= 0.00012)) return
      }
  } catch {
    return
  } // unreadable or conflicting input: retain the original guard
  stop(
    'model',
    '当前工位与主库的实测点位和供应记录均一致，但静态交付包的' +
      changed.join('和') +
      '版本过期。请按当前输入复核映射，重新导出 cert/ledger.json、cert/assembly.glb 并同步最终预览帧。',
  )
}
async function stage(ctx: CardContext, site: string) {
  valid(ctx)
  const { lib: main, id } = ctx,
    state = main.read(id),
    { ledger, bytes } = packet(site)
  const frame = frameCheck(main, state, ledger)
  const replay = replayMode(main, state.doc, ledger.asset)
  const overlay = workspace(main, state)
  try {
    const { lib } = overlay
    const gate = requireEntry(lib, id)
    need(gate?.proof === ledger.proof && !gate.blocked && !gate.pending, '资料、规格、配准或实物版次已更新')
    const refs = records(lib, state.doc)
    need(!verifyStorage(lib, state.doc).length, '原始库存、资料或已有模型损坏')
    checkExportInputs(site, ledger, refs, state)
    const meta = await inspectModel(bytes)
    const trial = resolveReceipt(state.doc, ledger, refs, meta)
    const act = async (op: string, p: ProjectChange, b?: Buffer) => {
      valid(ctx)
      return (await edit(lib, id, op, { ...p, rev: requireValue(lib.head(id), 'Missing revision').rev }, b))
        .doc
    }
    const zoneNote =
      '实物装配重新测量 · 双面点位、安装孔、插合区域与两枚风扇的完整回转按车间实测记录验收。未经确认的内部结构不作补绘。'
    await act('bom', { bom: trial.bom, zoneNote })
    await act('stockBatch', { expected: state.doc.stock?.digest || '', entries: trial.entries })
    const filename = id + '.glb'
    const candidate = await act('model', { filename }, bytes)
    const checks = await measureCard(lib, candidate, ledger, refs, ctx.signal)
    const prior = state.doc.model?.cell
    if (prior) checkPhysical(priorPhysical.parse(lib.data(prior)), checks, replay)
    const cell = lib.putJSON(seal(candidate, ledger, refs, checks, frame))
    // project.edit independently verifies this receipt before binding the
    // fit certificate. It may never accept booleans from the producer.
    const draft = await act('model', { filename, cell }, bytes)
    need(
      draft.model &&
        draft.model.cell === cell &&
        draft.model.hash === ledger.asset &&
        !draft.approval &&
        fixed(state.doc) === fixed(draft),
      '交接期间出现未授权的工单变动',
    )
    draft.comparisons = {}
    const faults = [
      ...certIssues(lib, draft),
      ...audit(lib, draft)
        .issues.filter((i) => !['review', 'release'].includes(i.stage))
        .map((q) => q.message),
    ]
    need(!faults.length, faults.slice(0, 6).join('、'))
    const commit = () => {
      valid(ctx)
      const current = main.read(id)
      need(
        current.rev === state.rev &&
          current.digest === state.digest &&
          hash(frameCheck(main, current, ledger)) === hash(frame),
        '复算期间发生新修订或新预览',
      )
      need(hash(records(main, current.doc)) === hash(refs), '复算期间实物标记或独立证据复核已更新')
      if (replay) need(replayMode(main, current.doc, ledger.asset), '重验依据已改变')
      const lockErrors = stockProblems(main, draft)
      need(!lockErrors.length, '公共模型版本已更新 ' + lockErrors.slice(0, 5).join('、'))
      need(
        !verifyStorage(lib, draft).length && !certIssues(lib, draft).length,
        '复验时原始证据、照片或装配收据失效',
      )
      valid(ctx)
      overlay.flush()
      const result = main.commit(
        draft,
        state.rev,
        replay
          ? '专业显卡车间 · 同一 GLB 原件重新实测，几何未改，仍需独立初审'
          : '专业显卡车间 · 装配、物料、实测和公共件已复核，等待独立画面初审',
      )
      ctx.event?.({ type: 'revision', rev: result.rev, label: result.note })
      return result.rev
    }
    return {
      metrics: {
        ...checks.metrics,
        cell,
        hash: ledger.asset,
        previous: state.rev,
        replay,
        proof: ledger.proof,
      },
      commit,
      close: overlay.close,
    }
  } catch (e) {
    overlay.close()
    throw e
  }
}
export async function inspectCell(ctx: CardContext, site: string) {
  let staged: Awaited<ReturnType<typeof stage>> | undefined
  try {
    staged = await stage(ctx, site)
    return {
      ok: true as const,
      issues: [],
      message: '静态交付包可检入，未更改工单',
      metrics: { ...staged.metrics, readOnly: true },
    }
  } catch (e) {
    return blocked(e)
  } finally {
    staged?.close()
  }
}
export async function importCell(ctx: CardContext, site: string) {
  let staged: Awaited<ReturnType<typeof stage>> | undefined
  try {
    need(typeof ctx.serialize === 'function', '需要主工坊的串行检入队列')
    staged = await stage(ctx, site)
    const rev = await ctx.serialize(staged.commit)
    return {
      ok: true,
      issues: [],
      message: staged.metrics.replay
        ? '同一 GLB 已重新实测，未修复任何几何缺陷，请继续独立复核。'
        : '实体与物料已一并检入，请继续独立实物初审。',
      metrics: { ...staged.metrics, rev, progress: 1 },
    }
  } catch (e) {
    return blocked(e)
  } finally {
    staged?.close()
  }
}
