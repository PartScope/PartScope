import type { Library } from '../library.ts'
import { need, sha } from '../util.ts'
import { beginStream, endStream, liveFrame, liveSnapshot, setPhase } from '../live.ts'
import { verifyLock, record } from './flow.ts'
import { assemble, inspect } from './assembly.ts'
import { bindFit } from '../fit-record.ts'

// There is one assembly path for CLI, the workshop and agent tools. Intermediate
// meshes are disposable. Only the binary which passed the gauges can be saved.
interface BuildOptions {
  commit?: boolean
  expected?: string
  notify?: (frame: { id: string; job: string; seq: number; label: string; instances: number }) => void
}
export async function build(
  lib: Library,
  id: string,
  rev: number,
  { commit = false, notify = () => {}, expected }: BuildOptions = {},
) {
  lib.compare(id, rev)
  const { doc } = lib.read(id)
  need(!doc.approval, '已签核的模型需先解除签核，原交付不会被覆盖', 409, 'REVIEWED')
  const { plan } = verifyLock(lib, doc)
  need(doc.factory?.freeze, 'Missing assembly lock')
  const { offset } = doc.factory.freeze
  const token = crypto.randomUUID(),
    key = `factory/build/${id}` as const
  lib.tx(() => {
    const lock = lib.cache(key)
    need(!lock || Date.now() - lock.at > 900000, '已有同型号装配任务在运行', 409, 'BUSY')
    need(liveSnapshot(lib, id).phase !== 'writing', '不能覆盖进行中的实时预览', 409, 'BUSY')
    lib.compare(id, rev)
    lib.cache(key, { token, at: Date.now() })
  })
  let job: string | undefined
  try {
    const stream = beginStream(lib, id, '已核对照片、料号与公共模型')
    job = stream.job
    let state: Awaited<ReturnType<typeof liveFrame>> | undefined
    let output: Parameters<typeof record>[2] | undefined
    for (const [phase, label] of plan.phases.entries()) {
      lib.compare(id, rev)
      setPhase(lib, id, job, label)
      const frame = await assemble(lib, doc, plan, { phase })
      lib.compare(id, rev)
      if (phase === plan.phases.length - 1) {
        setPhase(lib, id, job, '回读网格，逐触点核对接口与机械净空')
        const checked = await inspect(lib, doc, plan, offset, frame)
        output = { ...checked, offset, data: frame.data }
      }
      state = await liveFrame(lib, id, job, frame.data, {
        label,
        parts: doc.bom.parts,
        internal: true,
        summary: output?.summary,
      })
      notify({ id, job, seq: state.seq, label, instances: state.model.components.length })
    }
    lib.compare(id, rev)
    need(output && state, 'Missing final assembly')
    const { summary, stock, meta, tests, unique, data } = output
    const digest = sha(data),
      deviations = tests.flatMap((t) => ('deviations' in t ? t.deviations || [] : []))
    if (expected) need(digest === expected, '装配与核对过的模型不一致，禁止检入', 409, 'MISMATCH')
    let saved = rev
    if (commit) {
      verifyLock(lib, doc)
      need(
        liveSnapshot(lib, id).job === job && state.model.hash === digest,
        '实时预览已更新，未写入工程',
        409,
        'STALE',
      )
      doc.model = {
        hash: lib.put(data),
        bytes: data.length,
        name: id + '.glb',
        data: lib.putJSON(meta),
        stock,
        summary,
      }
      bindFit(doc, output.fit)
      record(lib, doc, output)
      doc.comparisons = {}
      saved = lib.commit(
        doc,
        rev,
        deviations.length
          ? '检入实物对照模型，保留偏差并阻止分发'
          : '按锁定版本装配并通过接口与碰撞检查，等待实物复核',
      ).rev
    }
    endStream(
      lib,
      id,
      job,
      false,
      deviations.length
        ? '实物存在边界偏差，保留本机对照，禁止分发'
        : commit
          ? '已检入，等待实物复核'
          : '量规通过，草稿未检入',
    )
    return {
      id,
      rev: saved,
      job,
      hash: digest,
      deviations,
      checkedIn: commit,
      review: 'pending',
      unique,
      instances: stock.instances,
      contacts: tests.reduce((a, b) => a + (b.contacts ?? 0), 0),
      triangles: summary.triangles,
      bytes: data.length,
      frames: state.seq,
      preview: '#live/' + id,
      workshop: '#workshop/' + id + '/model',
    }
  } catch (e) {
    if (job)
      try {
        endStream(lib, id, job, true, '核对未通过，保留最近有效预览')
      } catch {}
    throw e
  } finally {
    lib.tx(() => {
      if (lib.cache(key)?.token === token) lib.cache(key, null)
    })
  }
}
