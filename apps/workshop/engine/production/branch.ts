import { z } from 'zod'
import { stockSchema } from '../stock/registry.ts'
import type { Library } from '../library.ts'
// Local, one-way merge from an isolated modelling worker into a review
// workshop. Only a fast-forward is legal. Never import an active release,
// chat, incidental projects, isolated credentials or staging tickets.
import { hash, need, requireValue, safeId, sha, atomic } from '../util.ts'
import { objects } from '../library.ts'
import { join } from 'node:path'
import { existsSync, readFileSync, unlinkSync } from 'node:fs'
import { liveBytes } from '../live.ts'
import { publicPackets } from '../stock/public-packet.ts'
const revisionRow = z.object({
  id: z.string(),
  rev: z.number().int(),
  at: z.string(),
  note: z.string(),
  content: z.string(),
  digest: z.string(),
  parent: z.string(),
})
const stockRow = z.object({
  key: z.string(),
  id: z.string(),
  version: z.string(),
  record: z.string(),
  digest: z.string(),
  at: z.string(),
})
const stale = (message: string) => requireValue(false, message, 409, 'STALE')
function checkLine(a: Library, b: Library, id: string) {
  const origin = a.head(id),
    tip = b.head(id)
  need(origin, '工单不存在 ' + id)
  if (tip && (tip.rev > origin.rev || a.read(id, tip.rev).digest !== tip.digest))
    stale(id + ' 已在目标工坊修改，停止合并')
  return { id, start: tip?.rev || 0, end: origin.rev, parent: tip?.digest || '' }
}
function passPreview(a: Library, b: Library, id: string, end: number) {
  const key: `render/live/2/${string}` = `render/live/2/${id}`,
    frame = a.cache(key)
  if (!frame || frame.rev > end) return
  const prev = b.cache(key)
  if (prev && prev.at >= frame.at && prev.job === frame.job && prev.seq >= frame.seq) return
  if (prev && prev.job !== frame.job && prev.job !== b.cache('merge/preview/' + id))
    stale(id + ' 目标工坊有另一个预览')
  const list = new Set([
    ...(frame.history || []),
    ...(frame.steps || []).map((q) => q.model.hash),
    ...(frame.model ? [frame.model.hash] : []),
  ])
  const dir = join(b.base, 'previews', id)
  for (const h of list) {
    need(/^[0-9a-f]{64}$/.test(h), '预览指纹不符')
    const dest = join(dir, h + '.glb')
    if (!existsSync(dest) || sha(readFileSync(dest)) !== h) atomic(dest, liveBytes(a, id, h))
  }
  b.tx(() => {
    if (prev?.job !== b.cache(key)?.job) stale(id + ' 预览刚被接管')
    b.cache(key, frame)
    b.cache('merge/preview/' + id, frame.job)
    b.cache('render/latest', id)
  })
  // Prune only previews previously copied from this branch.
  for (const old of prev?.history || [])
    if (!list.has(old) && /^[0-9a-f]{64}$/.test(old)) {
      try {
        unlinkSync(join(dir, old + '.glb'))
      } catch {}
    }
  return { job: frame.job, seq: frame.seq, label: frame.label, phase: frame.phase, frames: list.size }
}
export function mergeBranch(
  a: Library,
  b: Library,
  ids: string[],
  { preview = true, includeStandards = false } = {},
) {
  need(a.base !== b.base && (ids.length || includeStandards), '请提供独立建模分支和项目编号')
  const lines = [...new Set(ids)].map((id) => checkLine(a, b, safeId(id)))
  const blobs = new Set<string>(),
    stockKeys = new Set<string>(),
    rows: z.output<typeof revisionRow>[] = [],
    entries: z.output<typeof stockRow>[] = []
  const take = (d: string) => {
    if (!blobs.has(d)) {
      if (b.present(d)) b.get(d)
      else need(b.put(a.get(d)) === d, '复制资料失败')
      blobs.add(d)
    }
  }
  for (const line of lines) {
    const { id, start, end } = line
    let parent = line.parent
    for (let n = start + 1; n <= end; n++) {
      const source = a.db.prepare('SELECT * FROM revisions WHERE id=? AND rev=?').get(id, n)
      need(source, '修订链不完整 ' + id + ' ' + n)
      const row = revisionRow.parse(source)
      const { doc } = a.read(id, n)
      need(
        doc?.id === id && row.parent === parent && row.digest === hash(doc),
        '修订链不完整 ' + id + ' ' + n,
      )
      for (const d of objects(doc)) take(d)
      for (const lock of doc.stock?.locks || []) stockKeys.add(lock.key)
      parent = row.digest
      rows.push(row)
    }
  }
  if (includeStandards)
    for (const r of a.db.prepare("SELECT key FROM stock WHERE id LIKE 'local.standard-%'").all())
      stockKeys.add(z.string().parse(r.key))
  if (includeStandards) for (const { key } of publicPackets(a)) stockKeys.add(key)
  for (const key of stockKeys) {
    const source = a.db.prepare('SELECT * FROM stock WHERE key=?').get(key)
    need(source, '工单关联的库件缺失或已损坏 ' + key)
    const row = stockRow.parse(source)
    const item = stockSchema.parse(JSON.parse(row.record))
    need(
      item &&
        key === item.key &&
        item.id === row.id &&
        item.version === row.version &&
        hash(item) === row.digest,
      '工单关联的库件缺失或已损坏 ' + key,
    )
    const prev = b.db.prepare('SELECT * FROM stock WHERE key=?').get(key)
    if (prev) {
      const p = stockSchema.parse(JSON.parse(stockRow.parse(prev).record))
      need(
        hash(p) === prev.digest &&
          (
            [
              'id',
              'key',
              'version',
              'revision',
              'footprint',
              'model',
              'original',
              'pins',
              'pitch',
              'size',
              'datum',
              'license',
            ] as const
          ).every((k) => JSON.stringify(p[k]) === JSON.stringify(item[k])),
        '同名库件的几何、证据或许可有差异 ' + key,
        409,
        'COLLISION',
      )
      continue
    }
    for (const d of [item.original, item.model, item.preview]) if (d) take(d)
    entries.push(row)
  }
  b.tx(() => {
    for (const l of lines) b.compare(l.id, l.start)
    const insert = b.db.prepare('INSERT INTO revisions VALUES(?,?,?,?,?,?,?)')
    const add = b.db.prepare('INSERT INTO stock VALUES(?,?,?,?,?,?)')
    for (const r of entries) add.run(r.key, r.id, r.version, r.record, r.digest, r.at)
    for (const r of rows) insert.run(r.id, r.rev, r.at, r.note, r.content, r.digest, r.parent)
    for (const l of lines) if (l.end > l.start) b.log(l.id, 'branch', l.start + ' → ' + l.end)
  })
  const projects = lines.map(({ id, start, end }) => ({
    id,
    start,
    end,
    preview: preview ? passPreview(a, b, id, end) : undefined,
  }))
  return { projects, newStock: entries.length, blobs: blobs.size }
}
