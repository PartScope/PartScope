// Re-run the same read-only checks for a paused card from an older
// controller. Keep the observations with the exact pinned version, not in
// acceptance records. Refuse to inspect or relabel another worker's frame.
import { Library } from '../engine/library.ts'
import { Orders } from '../engine/crew/store.ts'
import { checkpointSummary, pinCheckpoint } from '../engine/crew/checkpoint.ts'
import { previewCard } from '../engine/crew/cert/preflight.ts'
import { resolve } from 'node:path'
import { need, requireValue, safeId, now } from '../engine/util.ts'

const lib = new Library(process.env.PARTSCOPE_LIBRARY || '../../storage/workshop'),
  store = new Orders(lib)
try {
  for (const arg of process.argv.slice(2)) {
    const id = safeId(arg),
      o = store.load(requireValue(store.forProject(id), 'Missing work order ' + id)),
      h = checkpointSummary(lib, o)
    need(o.plugin === 'workcell' && o.state === 'blocked' && !o.workers, '仅允许补充已停止的工坊预览记录')
    const read = () => lib.cache(`render/live/2/${id}`)
    const v = read()
    need(
      h &&
        v?.phase === 'ready' &&
        v.seq === h.seq &&
        v.model &&
        v.model.hash === h.hash &&
        lib.head(id)?.rev === v.rev,
      '当前保存版本与最后一帧不同',
    )
    const { hash } = v.model
    const result = await previewCard(
      { lib, id, role: 'model' },
      resolve(process.env.PARTSCOPE_CELLS || '../crew-cells', id),
    )
    need('probes' in result, '未获得独立几何观察')
    const { summary, items } = result.probes
    if ('unavailable' in summary) throw Error(summary.unavailable)
    const main = lib.tx(() => {
      const latest = read()
      need(
        store.load(o.key).version === o.version &&
          lib.head(id)?.rev === v.rev &&
          latest?.job === v.job &&
          latest.seq === v.seq &&
          latest.model?.hash === hash &&
          checkpointSummary(lib, o)?.token === h.token,
        '工单已变化，停止旧版导出',
      )
      const metrics = requireValue(o.tasks.model?.metrics, 'Missing model metrics')
      metrics.preflight = { at: now(), frame: v.seq, job: v.job, asset: hash, items, mechanical: summary }
      const next = pinCheckpoint(lib, o, o.halt?.reason || h.reason)
      need(next.hash === h.hash, '不能把观察写到其他装配上')
      return next
    })
    console.log(id, main.seq, main.pending, summary, items.length)
  }
} finally {
  lib.close()
}
