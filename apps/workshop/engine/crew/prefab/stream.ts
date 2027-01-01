import type { PrefabFrame, FramePart, FrameModel } from '../../project-types.ts'
import type { JobContext } from '../types.ts'
import type { Library } from '../../library.ts'
import { join } from 'node:path'
import { existsSync, readFileSync, readdirSync, unlinkSync } from 'node:fs'
import { inspectModel, readHeader } from '../../glb.ts'
import { safeId, need, requireValue, sha, atomic, now, text } from '../../util.ts'
import { prefabKey, scopeFor } from './gate.ts'
import { fromBOM } from '../../live.ts'
const dir = (lib: Library, id: string) => join(lib.base, 'prefabs', safeId(id))
const fileFor = (lib: Library, id: string, h: string) =>
  join(dir(lib, id), requireValue(/^[a-f0-9]{64}$/.test(h), '分件指纹无效') && h + '.glb')
// Downstream assembly and independent inspection must always be able to
// replay the exact, approved base, even after a long stream of drafts.
export function retainSteps<
  T extends Pick<PrefabFrame, 'seq'> & { model: Pick<FrameModel, 'bytes' | 'hash'> },
>(frames: T[], base?: { seq?: number; hash?: string }) {
  const steps = [...frames]
  const keep = steps.find((t) => base?.hash && t.seq === base.seq && t.model.hash === base.hash)
  while (
    steps.length > 1 &&
    (steps.length > 12 || steps.reduce((s, v) => s + v.model.bytes, 0) > 176 * 1024 * 1024)
  ) {
    const drop = steps[0] === keep ? 1 : 0
    if (drop >= steps.length - 1) break
    steps.splice(drop, 1)
  }
  return steps
}
export async function pushPrefab(
  ctx: Pick<JobContext, 'lib' | 'id' | 'prefab' | 'order' | 'event' | 'read' | 'valid'>,
  bytes: Buffer,
  parts: FramePart[],
  label: string,
) {
  const { lib, id, prefab } = ctx
  need(prefab, 'Missing prefab context')
  const { doc, rev, digest } = ctx.read()
  need(Buffer.isBuffer(bytes) && bytes.length < 96 * 1024 * 1024, '预制帧须为有限大小的 GLB')
  const summary = await inspectModel(bytes)
  const { desc } = readHeader(bytes),
    ids = new Set((desc.nodes || []).map((n) => n.extras?.partscopeId || n.name))
  const components = fromBOM(parts)
  need(
    components.length > 0 &&
      components.length <= 2000 &&
      components.every(
        (p) =>
          ids.has(p.id) &&
          [p.size, p.center, p.explode].every(
            (t) => t?.length === 3 && t.every((v) => Number.isFinite(v) && Math.abs(v) < 10000),
          ),
      ),
    '分件未保留实体标识和坐标',
  )
  const hash = sha(bytes),
    file = fileFor(lib, id, hash)
  ctx.valid()
  const scope = scopeFor(lib, id, prefab.proof)
  const { width, height, depth } = doc.identity
  const frame = {
    model: {
      id,
      components,
      hash,
      dimensions: { width, height, depth },
      bytes: bytes.length,
      triangles: summary.triangles,
    },
    label: text(label || '已核实的外观分件', '分件说明', 180, true),
    at: now(),
  }
  const state = lib.tx(() => {
    ctx.valid()
    need(lib.head(id)?.digest === digest, '分件原档有更新', 409, 'STALE_SCOPE')
    if (!existsSync(file) || sha(readFileSync(file)) !== hash) atomic(file, bytes)
    const prior = lib.cache(prefabKey(id))
    const same = prior && prior.proof === scope.proof
    const seq = (same ? prior.seq : 0) + 1
    const steps = retainSteps(
      [...(same ? prior.steps : []), { ...frame, seq }],
      ctx.order?.tasks?.donorModel?.metrics,
    )
    const value = {
      proof: scope.proof,
      job: 'prefab-' + scope.proof.slice(0, 16),
      digest,
      rev,
      id,
      seq,
      limits: scope.limits,
      missing: scope.missing,
      steps,
      ...frame,
    }
    lib.cache(prefabKey(id), value)
    const keep = new Set(steps.map((v) => v.model.hash))
    for (const name of readdirSync(dir(lib, id)))
      if (/^[0-9a-f]{64}\.glb$/.test(name) && !keep.has(name.slice(0, -4))) {
        try {
          unlinkSync(join(dir(lib, id), name))
        } catch {}
      }
    return value
  })
  ctx.event({
    type: 'frame',
    label: '分件 · ' + frame.label,
    seq: state.seq,
    parts: components.length,
    hash,
    partial: true,
  })
  return { seq: state.seq, parts: components.length, hash }
}
function active(lib: Library, id: string) {
  const data = lib.cache(prefabKey(safeId(id)))
  if (!data || lib.head(id)?.digest !== data.digest || !existsSync(fileFor(lib, id, data.model.hash))) return
  return data
}
export function prefabSnapshot(lib: Library, id: string, seq?: number | null) {
  const state = active(lib, id)
  if (!state) return
  const { steps, ...s } = state
  const chosen = seq ? steps.find((t) => t.seq === +seq) : undefined
  if (seq) need(chosen, '请重新选择分件预览帧', 409, 'STALE')
  return {
    ...s,
    model: (chosen || s).model,
    steps: steps.map(({ model, ...q }) => ({ ...q, hash: model.hash, parts: model.components.length })),
  }
}
export function prefabPath(lib: Library, id: string | undefined, hash: string | null) {
  need(id && hash, 'Missing preview identity')
  const p = active(lib, id)
  need(
    p?.steps.some((t) => t.model.hash === hash),
    '本帧分件依据已更新',
    409,
    'STALE',
  )
  const file = fileFor(lib, id, hash)
  need(existsSync(file) && sha(readFileSync(file)) === hash, '分件内容不完整', 409, 'CORRUPT')
  return file
}
