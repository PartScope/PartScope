import type { PanelProvenance, ProjectChange, Project, Revision } from '../../project-types.ts'
import { surveyWitness, surveyIndex, type SurveyIndex } from '../view-types.ts'
type ReplayContext = Pick<JobContext, 'lib' | 'id' | 'role'> &
  Partial<Pick<JobContext, 'signal' | 'valid' | 'event'>> & { order?: { id: string } }
type Replay = Awaited<ReturnType<typeof runReadOnlyReplay>>
import type { JobContext } from '../types.ts'
// Read-only replay in an in-memory overlay of the HOST workshop. No
// database, executable, code path, quarantine flag or approval is imported
// from the cell. A successful replay can be published to one new revision
// in the model worker's write queue. No intermediate BOM becomes visible.
import type { Library } from '../../library.ts'
import { Worker } from 'node:worker_threads'
import { createHash } from 'node:crypto'
import { need, requireValue, sha, hash } from '../../util.ts'
import { readHeader } from '../../glb.ts'
import { edit } from '../../project.ts'
import { audit } from '../../audit.ts'
import { verifyStorage } from '../../library.ts'
import { stockProblems } from '../../stock/bindings.ts'
import { firstGates, verification } from '../witness.ts'
import { panelNoteReplay } from '../coordinate.ts'
import { packetAt, attestPanel } from './envelope.ts'
import { panelSeal, verifyPanelReceipt } from './receipt.ts'

function overlay(parent: Library, state: Revision) {
  let active = structuredClone(state)
  const id = state.doc.id
  const lib: Library = Object.create(parent),
    objects = new Map<string, Buffer<ArrayBuffer>>(),
    cached = new Map<string, unknown>()
  // Registry lookup wraps SELECTs in BEGIN IMMEDIATE to seed an empty
  // database. Here unseeded versions must fail instead of being installed.
  lib.tx = (fn) => fn()
  const bindId = (k: string) => requireValue(k === id, '跨工单访问已拒绝')
  lib.read = (key: string, rev?: number) => {
    bindId(key)
    need(rev === undefined || rev === active.rev, '复算快照版本失效')
    return structuredClone(active)
  }
  lib.head = (key: string) => {
    bindId(key)
    return { rev: active.rev, digest: active.digest }
  }
  lib.commit = (doc, rev: number, note: string) => {
    bindId(doc.id)
    lib.compare(id, rev)
    const digest = hash(doc)
    if (digest !== active.digest)
      active = { doc: structuredClone(doc), rev: rev + 1, digest, note, at: active.at }
    return lib.read(id)
  }
  lib.present = (key: string) => objects.has(key) || parent.present(key)
  lib.get = (key: string) => objects.get(key) ?? parent.get(key)
  lib.put = (bytes) => {
    const key = sha(bytes)
    if (!parent.present(key)) objects.set(key, Buffer.from(bytes))
    return key
  }
  const cache = (key: string, val?: unknown) => {
    if (val !== undefined) cached.set(key, val)
    else return cached.has(key) ? cached.get(key) : parent.cache(key)
  }
  Object.assign(lib, { cache, cachedBoards: new Map() })
  return { lib, objects }
}
function valid(ctx: ReplayContext) {
  ctx.signal?.throwIfAborted()
  ctx.valid?.()
  need(
    ctx.role === 'model' && ctx.id && (!ctx.order?.id || ctx.order.id === ctx.id),
    '仅允许本工单的建模工序检入',
  )
}
function hostVersion(lib: Library, id: string, proof?: string) {
  const key = 'crew/' + id + '/'
  const survey = surveyIndex(lib, id),
    supply = lib.cache(key + 'supplies') as SurveyIndex | undefined
  const witness = surveyWitness(lib, id)
  need(witness?.proof === proof && witness?.outcome === 'continue', '独立复核已失效')
  need(
    proof &&
      survey &&
      supply &&
      [survey, supply].every((r) => r?.gate === proof && /^[a-f0-9]{64}$/.test(r.digest)),
    '主库标注或公共库匹配已更新',
  )
  return { hostSurvey: survey.digest, hostSupply: supply.digest, witness: hash(witness) }
}
function stillCurrent(lib: Library, id: string, stamp: PanelProvenance) {
  const latest = hostVersion(lib, id, stamp.proof)
  need(stamp.witness === latest.witness, '检入前独立复核版本变化，请重验')
  need(
    stamp.hostSurvey === latest.hostSurvey && stamp.hostSupply === latest.hostSupply,
    '检入前标注或公共库匹配已更新',
  )
}
function immutable(doc: Project) {
  const {
    bom: _bom,
    model: _model,
    profile: _profile,
    stock: _stock,
    zoneNote: _zoneNote,
    ...unchanged
  } = doc
  return hash(unchanged)
}
// Ignore metadata-only edits, repacking, arbitrary timestamps and filenames.
// Fingerprint the mesh data actually referenced by the visible scene.
function physicalDigest(bytes: Buffer) {
  const { desc: g, bin } = readHeader(bytes)
  const digest = createHash('sha256')
  const add = (v: unknown[]) => digest.update(JSON.stringify(v))
  const buffer = (i?: number) => {
    need(i !== undefined, 'Missing buffer index')
    const v = requireValue(g.bufferViews?.[i], 'Missing buffer view'),
      p = bin + (v.byteOffset || 0)
    digest.update(bytes.subarray(p, p + v.byteLength))
  }
  for (const n of requireValue(g.nodes, 'Missing nodes')) {
    need(n.mesh !== undefined, 'Missing mesh index')
    add([n.translation, n.scale, n.rotation, n.matrix])
    for (const p of requireValue(g.meshes?.[n.mesh], 'Missing mesh').primitives) {
      need(p.material !== undefined && p.indices !== undefined, 'Missing primitive data')
      const mat = requireValue(g.materials?.[p.material], 'Missing material')
      add([
        mat.pbrMetallicRoughness,
        mat.extensions,
        mat.normalTexture,
        mat.occlusionTexture,
        mat.emissiveTexture,
        mat.emissiveFactor,
        mat.alphaMode,
      ])
      for (const i of [
        p.indices,
        ...Object.entries(p.attributes)
          .sort()
          .map(([, i]) => i),
      ])
        buffer(g.accessors?.[i]?.bufferView)
    }
  }
  for (const im of g.images || []) buffer(im.bufferView)
  return digest.digest('hex')
}
function locks(q: Project, attestation: ReturnType<typeof attestPanel>) {
  need(q.stock, 'Missing stock')
  const faults: string[] = []
  for (const entry of q.stock.locks) {
    if ((attestation.locks.get(entry.key) || attestation.previous.get(entry.key)) !== entry.model)
      faults.push(entry.key)
  }
  need(!faults.length, '所用的库件指纹与锁定版本不同 ' + faults.join('、').slice(0, 190))
}
export async function runReadOnlyReplay(ctx: ReplayContext, site: string) {
  valid(ctx)
  const { id, lib: main } = ctx
  const state = main.read(id)
  const { lib, objects } = overlay(main, state)
  const gate = firstGates(lib, id)
  need(gate.ok && verification(lib, id), '生产证据或独立复核已失效 ' + gate.issues.slice(0, 2).join('、'))
  const packet = packetAt(site, id)
  const { sealed, bom, entries, profile, zoneNote, bytes } = packet
  const proof = requireValue(gate.metrics.proof, 'Missing proof')
  const host = hostVersion(main, id, proof)
  const attestation = attestPanel(lib, state, packet, proof)
  need(!verifyStorage(lib, state.doc).length, '当前原件、模型或附件不完整')
  const { checkStructure, measurePanel } = await import('./gauges.ts')
  checkStructure({ ...state.doc, bom }, bytes)
  const { checkMatingProfile } = await import('./mate.ts')
  checkMatingProfile(id, packet.board)
  const act = async (op: string, args: ProjectChange = {}, data?: Buffer) => {
    valid(ctx)
    return (
      await edit(lib, id, op, { ...args, rev: requireValue(lib.head(id), 'Missing revision').rev }, data)
    ).doc
  }
  await act('bom', { bom, zoneNote })
  const q = await act('stockBatch', { entries, expected: state.doc.stock?.digest || '' })
  locks(q, attestation)
  await act('model', { filename: id + '.glb' }, bytes)
  const draft = await act('profile', {}, profile)
  need(immutable(state.doc) === immutable(draft), '非装配字段发生变化')
  need(
    !draft.approval &&
      draft.model &&
      draft.stock &&
      draft.profile &&
      draft.model.proof === proof &&
      draft.model.hash === sealed.files['model.glb'] &&
      draft.stock.count === entries.length,
    '装配版本或项目状态异常',
  )
  const measured = measurePanel(draft, bytes)
  const same =
    state.doc.model &&
    (draft.model.hash === state.doc.model.hash ||
      physicalDigest(bytes) === physicalDigest(lib.get(state.doc.model.hash)))
  const provenance = {
    proof,
    ...host,
    parent: state.digest,
    rev: state.rev,
    input: sealed.input,
    ledger: sealed.survey,
    inventory: sealed.supply,
    model: sealed.files['model.glb'],
    source: hash(sealed),
    features: attestation.seen.parts.length,
    zones: attestation.seen.zones.length,
  }
  draft.model.panel = panelSeal(draft, measured, provenance)
  const assessment = audit(lib, draft)
  const issues = assessment.issues.filter((q) => !['review', 'release'].includes(q.stage))
  need(
    !issues.length,
    '工坊验收未过 ' +
      issues
        .slice(0, 5)
        .map((v) => v.message)
        .join('、'),
  )
  const check = await verifyPanelReceipt(lib, draft)
  need(check.ok, check.issues[0] || 'Panel verification failed')
  valid(ctx)
  stillCurrent(main, id, provenance)
  const metrics = {
    ...check.metrics,
    proof,
    ...host,
    hash: draft.model.hash,
    previous: state.rev,
    changed: !same,
    noteReplay: !!same && panelNoteReplay(main, state, draft),
    evidence: attestation.seen.parts.length,
    zones: attestation.seen.zones.length,
    versions: draft.stock.locks.length,
    paths: draft.profile.paths,
    modes: draft.profile.modes,
    muxes: draft.profile.muxes,
    seal: draft.model.panel.digest,
  }
  return {
    metrics,
    parent: state.digest,
    job: attestation.job,
    seq: attestation.seq,
    draft,
    pending: [...objects],
  }
}

function inThread(ctx: ReplayContext, site: string, inspect: true): Promise<Pick<Replay, 'metrics'>>
function inThread(ctx: ReplayContext, site: string, inspect: false): Promise<Replay>
function inThread(ctx: ReplayContext, site: string, inspect: boolean): Promise<Pick<Replay, 'metrics'>> {
  valid(ctx)
  const { id, lib, signal } = ctx
  return new Promise((ok, fail) => {
    const worker = new Worker(new URL('./host-thread.ts', import.meta.url), {
      execArgv: [],
      workerData: { scope: 'partscope-panel-check/1', id, base: lib.base, site, inspect },
    })
    let settled = false
    function finish(error: Error | null, value?: Pick<Replay, 'metrics'>) {
      if (settled) return
      settled = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      if (error) {
        worker.terminate().catch(() => {})
        fail(error)
      } else if (value) ok(value)
      else fail(new Error('Missing replay result'))
    }
    const cancel = () => finish(new Error('主板回验已取消'))
    const timer = setTimeout(() => finish(new Error('主板回验超时，尚未写入')), 120000)
    timer.unref?.()
    worker.once('error', finish)
    worker.once('message', (v: { error?: string; reply?: Replay | Pick<Replay, 'metrics'> }) =>
      finish(v.error ? new Error(v.error) : null, v.reply),
    )
    worker.once('exit', (code) => {
      if (!settled) finish(new Error('主板回验线程未返回有效结果 ' + code))
    })
    signal?.addEventListener('abort', cancel, { once: true })
    if (signal?.aborted) cancel()
  })
}

function storeVerified(ctx: ReplayContext, result: Replay) {
  valid(ctx)
  const { lib: main, id } = ctx
  const { metrics, parent, draft, job, seq, pending } = result
  const current = main.read(id)
  need(
    metrics.changed ||
      !current.doc.model?.panel ||
      (metrics.noteReplay && panelNoteReplay(main, current, draft)),
    duplicateReason,
    409,
    'UNCHANGED_ASSEMBLY',
  )
  need(
    current.rev === metrics.previous && current.digest === parent && !current.doc.approval,
    '检入前主项目已发生变化',
  )
  need(
    current.doc.id === draft.id && immutable(current.doc) === immutable(draft) && !draft.approval,
    '非装配字段发生变化',
  )
  need(
    draft.model?.panel && draft.model.hash === metrics.hash && draft.model.panel.digest === metrics.seal,
    '检入对象与独立回验结果不一致',
  )
  const { lib: confirm, objects } = overlay(main, current)
  need(verification(confirm, id), '检入前独立复核状态变化')
  const frame = main.cache(`render/live/2/${id}`)
  need(
    frame?.job === job &&
      frame.seq === seq &&
      frame.phase === 'ready' &&
      frame.model?.hash === draft.model.hash,
    '检入前出现新预览',
  )
  stillCurrent(main, id, draft.model.panel.provenance)
  for (const [key, b] of pending) {
    const bytes = Buffer.from(b.buffer, b.byteOffset, b.byteLength)
    need(sha(bytes) === key, '回验对象的指纹不一致')
    objects.set(key, bytes)
  }
  need(
    !stockProblems(confirm, draft).length && !verifyStorage(confirm, draft).length,
    '资料或锁定版本在复算期间发生变化',
  )
  valid(ctx)
  for (const [key, b] of objects) need(main.put(b) === key, '写入的对象与回验不符')
  stillCurrent(main, id, draft.model.panel.provenance)
  const saved = main.commit(
    draft,
    current.rev,
    metrics.noteReplay
      ? '校正坐标说明后原样复算 · 仍须独立复测与逐项对照'
      : '主板车间检入 · 静态装配、公共件与 BoardUX 已复算，等待独立画面对照',
  )
  ctx.event?.({ type: 'revision', rev: saved.rev, label: saved.note })
  return saved.rev
}
const failure = (error: unknown) => {
  const e = error instanceof Error ? error : undefined
  return {
    ok: false as const,
    issues: [
      String(e?.message || '车间复算未通过')
        .replace(/[A-Za-z]:[\\/][^\r\n'"]+/g, '车间静态文件')
        .slice(0, 720),
    ],
    metrics: e && 'code' in e && e.code === 'UNCHANGED_ASSEMBLY' ? { code: e.code, retryable: false } : {},
  }
}
export const duplicateReason = '静态装配没有发生实质变化，未检入重复版本'
export async function inspectPanel(ctx: ReplayContext, site: string) {
  try {
    const { metrics } = await inThread(ctx, site, true)
    valid(ctx)
    return {
      ok: true as const,
      issues: [],
      metrics: { ...metrics, readOnly: true, eligible: !!(metrics.changed || metrics.noteReplay) },
    }
  } catch (e) {
    return failure(e)
  }
}
export async function preflightPanel(ctx: ReplayContext, site: string) {
  const replay = await inspectPanel(ctx, site)
  if (!replay.ok || replay.metrics.eligible) return replay
  return {
    ...replay,
    ok: false,
    issues: [duplicateReason + '。没有实物依据请保留原有实体，说明缺口，勿为检入制造网格差异。'],
  }
}
export async function importPanel(
  ctx: ReplayContext & Pick<JobContext, 'serialize'>,
  site: string,
  { requireNoteReplay = false } = {},
) {
  try {
    need(typeof ctx.serialize === 'function', '检入需要主工坊串行写入队列')
    const result = await inThread(ctx, site, false)
    valid(ctx)
    const { metrics } = result
    if (requireNoteReplay) need(metrics.noteReplay && !metrics.changed, '本轮不能按说明更正原样重验')
    const rev = await ctx.serialize(() => storeVerified(ctx, result))
    return { ok: true, issues: [], metrics: { ...metrics, rev, progress: 1 } }
  } catch (e) {
    return failure(e)
  }
}
