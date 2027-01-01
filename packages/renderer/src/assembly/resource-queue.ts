import type { ModelOptions } from './types.ts'
// One live resource per SKU. Clone only transforms if a kit is installed
// twice. Abort stale loads before they allocate textures for an old layout.
interface ResourceKey {
  id: string
  _bundle?: { version: string }
  modelUrl?: string
  viewerUrl?: string
  removeILM?: boolean
  assembly?: { hash?: string }
}
interface Resource<P extends ResourceKey> {
  p: P
  group: unknown
  dispose(): void
}
type Task<P, A> = AbortController & { product: P; decoded?: A }
export function resourceQueue<P extends ResourceKey, A extends Resource<P>>(
  readModel: (p: P, signal: AbortSignal, draw: () => void, options: ModelOptions) => Promise<A>,
  update: () => void,
  draw: () => void,
  compile: (group: A['group'], id: string) => Promise<void>,
  options: ModelOptions = {},
) {
  const pending = new Map<string, Task<P, A>>(),
    loaded = new Map<string, A>(),
    errors = new Map<string, P>()
  let queue: P[] = [],
    closing = false,
    active = 0,
    decoding = 0,
    frame = 0
  // A shader can be compiling for hundreds of milliseconds without using
  // the loader. Keep fetching in that interval. Bound in-flight GLBs and
  // compiled groups separately, especially in the main-thread fallback.
  const slots = options.worker ? (options.compact ? 2 : 4) : 2
  const limit = slots + (options.worker ? 2 : 1)
  function publish() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    if (!closing) update()
  }
  function schedule() {
    while (!closing && active < limit && decoding < slots && queue.length) {
      const p = queue.shift()!
      if (pending.has(p.id) || loaded.has(p.id) || errors.has(p.id)) continue
      const ctrl: Task<P, A> = Object.assign(new AbortController(), { product: p })
      pending.set(p.id, ctrl)
      active++
      decoding++
      readModel(p, ctrl.signal, draw, options)
        .finally(() => {
          decoding--
          schedule()
        })
        .then(async (asset) => {
          try {
            globalThis.__partscopeLoad?.(p.id, 'appearance')
            if (!ctrl.signal.aborted && !closing) {
              ctrl.decoded = asset
              await compile(asset.group, p.id)
            }
            globalThis.__partscopeLoad?.(p.id, 'compiled')
            if (ctrl.signal.aborted || closing) asset.dispose()
            else loaded.set(p.id, asset)
          } catch (e) {
            asset.dispose()
            throw e
          }
        })
        .catch((error: unknown) => {
          if (!ctrl.signal.aborted) {
            errors.set(p.id, p)
            console.warn(
              'PartScope · 无法完成三维试装',
              p.id,
              error instanceof Error ? error.message : String(error),
            )
          }
        })
        .finally(() => {
          active--
          if (pending.get(p.id) === ctrl) pending.delete(p.id)
          if (!closing) {
            schedule()
            if (!pending.size) publish()
            else if (!frame) frame = requestAnimationFrame(publish)
            globalThis.__partscopeLoad?.(p.id, 'mounted')
          }
        })
    }
  }
  return {
    loaded,
    errors,
    // Geometry and anchors are immutable while the shader is compiling.
    prepared: (id: string) => loaded.get(id) || pending.get(id)?.decoded,
    sync(list: P[]) {
      const required = new Map(list.map((p) => [p.id, p]))
      const stale = (p: P) => {
        const next = required.get(p.id)
        return (
          !next ||
          next._bundle?.version !== p._bundle?.version ||
          next.modelUrl !== p.modelUrl ||
          next.viewerUrl !== p.viewerUrl ||
          next.removeILM !== p.removeILM ||
          next.assembly?.hash !== p.assembly?.hash
        )
      }
      for (const [id, ctrl] of pending)
        if (stale(ctrl.product)) {
          ctrl.abort()
          pending.delete(id)
        }
      for (const [id, asset] of loaded)
        if (stale(asset.p)) {
          asset.dispose()
          loaded.delete(id)
        }
      for (const [id, failed] of errors) if (stale(failed)) errors.delete(id)
      queue = [...required.values()]
      schedule()
      publish()
    },
    retry() {
      errors.clear()
    },
    dispose() {
      closing = true
      if (frame) cancelAnimationFrame(frame)
      frame = 0
      queue.length = 0
      pending.forEach((c) => c.abort())
      loaded.forEach((a) => a.dispose())
      loaded.clear()
    },
  }
}
