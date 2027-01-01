import type { CardContext } from './transfer.ts'
// Supplement a failed receipt with mechanical observations from the SAME
// frame. These never become an acceptance record, approval or waiver.
import { Worker } from 'node:worker_threads'
import { need, hash } from '../../util.ts'
import { frameCheck, inspectCell } from './transfer.ts'
import { packet, surveyKey } from './contract.ts'
import { records } from './evidence.ts'
import { diagnoseData } from './guide.ts'

interface DiagnosticReport {
  parts: number
  stock: number
  axes: { count?: number; blocked?: string }
  ports: { contacts?: number; blocked?: string }
  sites: { bindings?: number; missing?: { role: string; part: string; issue: string }[]; blocked?: string }
  rotors: { owner?: string; blocked?: string }[]
  interferences: [string, string, number][]
  holes: { zone: string; failed: string[][] }[]
}
export function observations(report: DiagnosticReport) {
  const items: { kind: string; part: string; owner: string; issue: string; from: string }[] = []
  const add = (kind: string, part: string, issue: string, owner = 'model') =>
    items.push({ kind, part, owner, issue, from: 'probe' })
  const once = (kind: string, part: string, v: { blocked?: string }) => {
    if (v?.blocked) add(kind, part, v.blocked)
  }
  once('bore-axis', '安装孔', report.axes)
  once('interface', '插合面', report.ports)
  once('stock-location', '公共件', report.sites)
  for (const r of report.rotors) once('rotor', r.owner || '风扇', r)
  for (const [a, b, n] of report.interferences)
    add('interference', a, a + ' 与 ' + b + ' 有 ' + n + ' 处相交候选，核对实际接合面和装配顺序')
  for (const q of report.holes)
    add(
      'passage',
      q.zone,
      '通规待查 ' +
        q.zone +
        ' · ' +
        q.failed
          .map((pair) => pair.join('/'))
          .join('、')
          .slice(0, 440),
    )
  for (const q of report.sites.missing || []) add('stock-location', q.part, q.issue, q.role)
  return {
    items,
    summary: {
      groups: report.parts,
      stock: report.stock,
      linked: report.sites.bindings ?? null,
      bores: report.axes.count ?? null,
      contacts: report.ports.contacts ?? null,
      rotors: report.rotors.length,
      interferencePairs: report.interferences.length,
      failedPassages: report.holes.length,
    },
  }
}
export async function readOnlyChecks(ctx: CardContext, site: string) {
  const { lib, id } = ctx,
    state = lib.read(id)
  const result = await inspectCell(ctx, site)
  if (result.ok) return result
  // Structural, identity and proof failures still stop the replay. Never
  // evaluate geometry with the wrong scale or from another revision.
  try {
    const data = packet(site),
      { ledger } = data,
      { doc, rev } = state
    frameCheck(lib, state, ledger)
    const { survey, supply } = records(lib, doc)
    need(
      ledger.survey === surveyKey(survey) && ledger.supply === hash(supply) && ledger.proof === survey.proof,
      '等待当前点位与公库版本的完整静态包',
    )
    need(lib.head(id)?.rev === rev, '工单已更新，请重新预检')
    const report = await diagnoseData(
      { id, proof: survey.proof, rev, identity: doc.identity, planes: doc.align },
      survey,
      data,
      { fit: true },
    )
    if ('blocked' in report.frame) throw Error(report.frame.blocked || '请先核对板面原点')
    const { interferences, holes } = report
    need(interferences && holes, 'Missing fit report')
    return { ...result, probes: observations({ ...report, interferences, holes }) }
  } catch (caughtReason) {
    const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))
    return { ...result, probes: { items: [], summary: { unavailable: String(e.message).slice(0, 240) } } }
  }
}
type Preview = Awaited<ReturnType<typeof readOnlyChecks>>
export function previewCard(ctx: CardContext, site: string) {
  const { lib, id, signal } = ctx
  return new Promise<Preview>((ok, fail) => {
    const worker = new Worker(new URL('./preflight-thread.ts', import.meta.url), {
      execArgv: [],
      workerData: { scope: 'partscope-card-preflight/1', id, base: lib.base, site },
    })
    let settled = false
    function finish(error: Error | null, value?: Preview) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      if (error) {
        worker.terminate().catch(() => {})
        fail(error)
      } else if (value) ok(value)
      else fail(Error('Missing preflight response'))
    }
    const cancel = () => finish(new Error('显卡预检已取消'))
    const timer = setTimeout(() => finish(new Error('显卡预检超时，未更改工单')), 150000)
    timer.unref?.()
    worker.once('error', finish)
    worker.once('message', (v: { error?: string; reply?: Preview }) =>
      finish(v.error ? new Error(v.error) : null, v.reply),
    )
    worker.once('exit', (code) => {
      if (!settled) finish(new Error('显卡预检未返回结果 ' + code))
    })
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
  })
}
