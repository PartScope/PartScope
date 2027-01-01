import type { FramePart, FrameModel } from '../project-types.ts'
import { surveyIndex, type SurveyIndex } from './view-types.ts'
import type { CellManifest } from './refresh.ts'
type RelayContext = Pick<JobContext, 'lib' | 'id' | 'event' | 'role' | 'valid'>
type Model = { hash: string }
interface Step<M extends Model> {
  seq: number
  at: string
  model: M
  label: string
}
interface Stream<M extends Model> {
  job: string
  phase?: string
  history?: string[]
  steps?: Step<M>[]
}
type Frame<M extends Model> = Step<M> & { job: string }
type Live<M extends Model> = Omit<Step<M>, 'model'> &
  Stream<M> & {
    id: string
    rev: number
    proof?: string
    base: string
    model?: M
  }
interface RelayReader<M extends Model> {
  head: Library['head']
  cache: (key: `render/live/2/${string}`) => Live<M> | undefined
}
type HostRevision = { digest: string; doc: { model?: Model | null } }
import type { Library } from '../library.ts'
import type { JobContext } from './types.ts'
// A local rebuild can restart at seq=1. Local and central databases also
// have independent revision numbers, but must agree on the document digest.
import { need, requireValue, sha } from '../util.ts'
import { liveBytes, liveSnapshot, beginStream, liveFrame, endStream } from '../live.ts'
import { readHeader } from '../glb.ts'
import { verification } from './witness.ts'
export const frameToken = (frame?: { job: string; seq?: number; model?: Model | null }) =>
  frame?.model ? [frame.job, frame.seq, frame.model.hash].join('/') : null
export function candidate<M extends Model>(
  local: RelayReader<M>,
  id: string,
  manifest: Pick<CellManifest, 'gate' | 'source' | 'baseJob' | 'base'>,
  main: HostRevision,
  seen?: string | null,
) {
  const item = local.cache(`render/live/2/${id}`)
  if (
    !item?.model ||
    !item.seq ||
    !['writing', 'ready'].includes(item.phase || '') ||
    frameToken(item) === seen
  )
    return
  if (item.id !== id || item.proof !== manifest.gate || item.base !== (main.doc.model?.hash || '')) return
  const head = local.head(id)
  if (!head || item.rev !== head.rev || head.digest !== main.digest || manifest.source !== main.digest) return
  if (manifest.baseJob && item.job === manifest.baseJob && item.seq <= (manifest.base ?? 0)) return
  const entry = item.steps?.at(-1)
  if (!entry || entry.seq !== item.seq || entry.model?.hash !== item.model.hash) return
  // beginStream(resume) retains the last frame and gives the *next*
  // stage a new label. Never pair that pending label with earlier bytes.
  if (item.phase === 'writing') return { ...item, model: item.model, at: entry.at, label: entry.label }
  return { ...item, model: item.model }
}
// beginStream(resume) assigns a new job ID even when the step history is
// continuous. Match the cursor by both sequence and hash. A small set of
// fresh partials can all arrive during one poll (plate → ports → chipset).
export function unreplayed<M extends Model>(
  item: Step<M> & Stream<M>,
  seen: string | null,
  started?: string,
): Frame<M>[] {
  const rows = item.steps || [],
    floor = Date.parse(started || '')
  const [, seq, digest] = String(seen || '').split('/')
  if (
    item.phase === 'writing' &&
    ((item.seq === Number(seq) && item.model.hash === digest) || Date.parse(item.at) < floor)
  )
    return []
  if (!Number.isFinite(floor) || rows.length < 2) return [item]
  const index = rows.findLastIndex((v) => v.seq === Number(seq) && v.model?.hash === digest)
  const batch: Frame<M>[] = []
  for (let i = index + 1; i < rows.length - 1; i++) {
    const r = rows[i]!
    if (
      !r.model?.hash ||
      !(Date.parse(r.at) >= floor) ||
      !(r.seq < item.seq && r.seq > 0) ||
      !item.history?.includes(r.model.hash)
    )
      continue
    batch.push({ job: item.job, seq: r.seq, model: r.model, label: r.label, at: r.at })
  }
  return [...batch, item]
}
export function readRelay(local: Library, id: string, item: Frame<FrameModel>) {
  const bytes = liveBytes(local, id, item.model.hash)
  const { desc } = readHeader(bytes)
  need(
    desc.meshes?.length && item.model.components.length > 0 && sha(bytes) === item.model.hash,
    '分件几何不存在或内容已变',
  )
  const parts = item.model.components.map((p) => ({ ...p, name: p.label }))
  return { parts, bytes, label: String(item.label || '独立工位预览').slice(0, 138) }
}
export async function pushValidated(ctx: RelayContext, bytes: Buffer, parts: FramePart[], label: string) {
  const { id, lib, role, event, valid } = ctx
  valid()
  need(role === 'model' && verification(lib, id), '此工序还没有已审核的建模依据')
  const { job } = beginStream(lib, id, label, { resume: true })
  try {
    await liveFrame(lib, id, job, bytes, { label, parts, guard: valid })
    valid()
    const frame = endStream(lib, id, job, false, label)
    need(frame.model, 'No frame was published')
    event({
      type: 'frame',
      label,
      seq: frame.seq,
      parts: frame.model.components.length,
      hash: frame.model.hash,
    })
    return { seq: frame.seq, hash: frame.model.hash, parts: frame.model.components.length }
  } catch (e) {
    try {
      endStream(lib, id, job, true)
    } catch {}
    throw e
  }
}
export async function recoverRelay(ctx: RelayContext, local: Library, manifest: CellManifest) {
  const { lib, id, valid } = ctx
  valid()
  const main = lib.read(id)
  need(verification(lib, id) && manifest.id === id, '工单证据已变')
  const record = surveyIndex(lib, id),
    supplies = lib.cache('crew/' + id + '/supplies') as SurveyIndex | undefined
  need(record?.gate === manifest.gate && supplies?.gate === manifest.gate, '标注或库件锁仍未复核')
  const item = requireValue(candidate<FrameModel>(local, id, manifest, main), '独立副本尚无同版可恢复预览')
  need(item.phase === 'ready', '请等待构建完成')
  const prior = liveSnapshot(lib, id, null, false)
  if (prior.model?.hash === item.model.hash && prior.rev === main.rev && prior.phase === 'ready')
    return { reused: true, seq: prior.seq, hash: prior.model.hash }
  const { bytes, parts, label } = readRelay(local, id, item)
  return pushValidated(
    {
      ...ctx,
      valid() {
        valid()
        need(
          lib.head(id)?.digest === main.digest &&
            frameToken(local.cache(`render/live/2/${id}`)) === frameToken(item),
          '构建已更新，未同步旧帧',
          409,
          'STALE',
        )
      },
    },
    bytes,
    parts,
    label,
  )
}
