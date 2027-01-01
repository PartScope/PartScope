// Local CLI orchestration. It deliberately calls the very same capability
// surface as the agent. There are no registry writes or meshes in this file.
import type { Library } from '../library.ts'
import { writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { need, requireValue, safeId } from '../util.ts'
import { materialize } from './intake.ts'
import { toolsFor, history } from '../stock/tools.ts'
import { sha256 } from './contract.ts'
import { z } from 'zod'
import {
  activeStatus,
  candidatesSchema,
  generatedDraft,
  proofSchema,
  readOrder,
  recipeSchema,
  remoteDraft,
  reviewsSchema,
  stockInfo,
  type KitFlags,
} from './work-orders.ts'
function write(path: string, info: object) {
  writeFileSync(path, JSON.stringify(info, null, 2) + '\n')
}
export async function kitCLI(lib: Library, args: string[], flags: KitFlags) {
  const [op, file] = args
  need(op && file, 'Missing assembly operation or recipe')
  const item = recipeSchema.parse(readOrder(file)),
    id = safeId(item.plan.id)
  const rev = Number(flags.rev)
  need(Number.isSafeInteger(rev) && rev > 0, '请指定工程的当前修订 --rev')
  const job = safeId(flags.session || 'pilot-' + id),
    out = flags.out
  if (op === 'inspect' || op === 'prepare' || op === 'admit') need(out, '请指定核对图目录 --out')
  const host = toolsFor(lib, {
    project: id,
    session: job,
    allowRemote: !flags.offline && !!item.upstream,
    allowFactory: true,
    recipeRev: rev,
    allowCheckin: op === 'checkin',
  })
  let current = rev
  const invoke = async (name: string, input: object = {}) => {
    const r = await host.invoke(
      'model_' + name,
      name.startsWith('assembly_') && name !== 'assembly_status' ? { rev: current, ...input } : input,
    )
    if (!r.ok) need(false, r.data.error || '工具调用未通过', 422, r.data.code)
    if ('rev' in r.data && typeof r.data.rev === 'number') current = r.data.rev
    return r
  }
  const act = async (...a: Parameters<typeof invoke>) => (await invoke(...a)).data
  const sheet = async (key: string) => {
    const proof = await invoke('preview', { key, view: 'sheet' })
    need(proof.png, 'Missing stock preview')
    return { data: proofSchema.parse(proof.data), png: proof.png }
  }
  lib.compare(id, rev)
  const plan = materialize(item.plan)
  if (['check', 'submit'].includes(op)) {
    const validated = await act('assembly_check', { plan })
    if (op === 'check') return validated
    return act('assembly_submit', { plan })
  }
  const status = activeStatus.parse(await act('assembly_status'))
  need(status.plan && !status.issues.length, '工程取证状态无效或已修改，请先核对清单')
  const d = lib.read(id).doc
  const { planType } = await import('./contract.ts')
  const { hash } = await import('../util.ts')
  need(
    d.factory && hash(planType.parse(plan)) === hash(lib.data(d.factory.plan)),
    '输入资料并非当前装配清单，不能继续',
    409,
    'MISMATCH',
  )
  if (op === 'rescan') return act('assembly_rescan')
  if (op === 'prepare') {
    need(out, '请指定核对图目录 --out')
    mkdirSync(out, { recursive: true })
    type Candidates = z.output<typeof candidatesSchema>
    const drafts: Candidates['drafts'] = [],
      reused: Candidates['reused'] = [],
      unresolved: Candidates['unresolved'] = []
    for (const row of status.inventory.rows) {
      if (row.matches.length) {
        reused.push({ family: row.family, count: row.instances, candidates: row.matches.map((m) => m.key) })
        continue
      }
      const from = item.upstream?.[row.family]
      if (from && !flags.offline) {
        const entry = requireValue(
          row.remote.find((q) => q.candidate === from),
          '上游型号不属于该封装的检索结果',
        )
        const draft = remoteDraft.parse(await act('download', { candidate: entry.candidate }))
        const proof = await sheet(draft.ticket || draft.key)
        need(proof.data.sha256 === draft.sha256, '上游核对图与模型不一致')
        writeFileSync(join(out, safeId(row.family.toLowerCase()) + '.png'), proof.png)
        if (draft.ticket)
          drafts.push({ ...draft, ticket: draft.ticket, family: row.family, preview: proof.data.preview })
        continue
      }
      const request = item.requests?.[row.family]
      if (!request || (row.remote?.length && !item.exclusions?.[row.family]?.trim())) {
        unresolved.push({
          family: row.family,
          candidates: row.remote,
          reason: !request ? '需补充候选或模板参数' : '先核对上游封装，记录未采纳的具体原因',
        })
        continue
      }
      need(request.family === row.family, '缺件请求与封装不符')
      const draft = generatedDraft.parse(await act('assembly_generate', request))
      const proof = await sheet(draft.ticket)
      need(proof.data.sha256 === draft.sha256, '核对图版本与模型不一致')
      const base = join(out, safeId(row.family.toLowerCase()))
      writeFileSync(base + '.png', proof.png)
      drafts.push({ ...draft, preview: proof.data.preview })
    }
    const report = { id, rev, job, plan: status.plan, drafts, reused, unresolved }
    write(join(out, 'candidates.json'), report)
    return report
  }
  if (op === 'admit') {
    need(out, '请指定核对图目录 --out')
    const report = candidatesSchema.parse(readOrder(join(out, 'candidates.json'))),
      reviews = reviewsSchema.parse(readOrder(join(out, 'reviews.json')))
    need(
      report.rev === rev && report.job === job && report.id === id && report.plan === status.plan,
      '核对结果不属于当前会话或工程',
    )
    need(!report.unresolved.length, '还有尚未分析的候选')
    const additions: { ticket: string; expected: string; review: string }[] = []
    for (const draft of report.drafts) {
      const r = reviews[draft.family]
      need(
        r?.expected === draft.sha256 &&
          r?.preview === draft.preview &&
          r.review &&
          r.review.trim().length >= 12,
        '未核实的核对图或缺少适用范围说明 ' + draft.family,
      )
      sha256.parse(r.expected)
      const old = await host.invoke('model_info', { key: draft.key })
      if (old.ok) {
        need(stockInfo.parse(old.data).sha256 === r.expected, '公共库已有其它模型，不能覆盖')
        continue
      }
      const actual = stockInfo.parse(await act('info', { key: draft.ticket }))
      need(actual.viewed && actual.sha256 === r.expected, '候选版本变化，请先核实其核对图')
      additions.push({ ticket: draft.ticket, expected: r.expected, review: r.review })
    }
    for (const request of additions) await act('add', request)
    return activeStatus.parse(await act('assembly_rescan')).inventory
  }
  if (op === 'lock') {
    const bindings = item.bindings || status.inventory.suggested
    need(bindings.length === status.inventory.families, '存在多个精确候选或缺件，请明确选择版本')
    return z
      .object({ freeze: z.looseObject({ lock: sha256 }) })
      .parse(await act('assembly_lock', { bindings })).freeze
  }
  if (op === 'preview' || op === 'checkin')
    return act('assembly_' + op, op === 'checkin' && flags.expected ? { expected: flags.expected } : {})
  if (op === 'inspect') {
    need(out, '请指定核对图目录 --out')
    mkdirSync(out, { recursive: true })
    const images: object[] = []
    for (const view of ['hero', 'top', 'bottom', 'side']) {
      const r = await invoke('assembly_image', { view, ...(flags.page ? { seq: Number(flags.page) } : {}) })
      need(r.png, 'Missing assembly image')
      writeFileSync(join(out, 'assembly-' + view + '.png'), r.png)
      images.push(r.data)
    }
    return images
  }
  if (op === 'log') return history(lib, job)
  return status
}
