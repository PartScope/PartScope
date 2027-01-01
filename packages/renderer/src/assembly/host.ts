import type {
  AssemblyInput,
  AssemblyOutput,
  AssemblyLights,
  AssemblyCallbacks,
  AssemblyController,
} from './types.ts'
import type { Evaluation, BuildConfig } from '@partscope/fit/types'
import type { LightStorage } from './sync.ts'
import { applyGauge } from './gauge.ts'
import { atlas } from '../studio/rgb-atlas.ts'
import { readPreference } from '../studio/rgb-preset.ts'
import { stage } from './stage.ts'

import { inputEvents, viewport } from '../studio/input-host.ts'
import { renderPool } from '../studio/render-pool.ts'
const lease = renderPool<AssemblyInput, AssemblyOutput>(
  () =>
    new Worker(new URL('./render-worker.ts', import.meta.url), {
      type: 'module',
      name: 'PartScope · Assembly',
    }),
)
function individual(result: Evaluation) {
  const storage: LightStorage = {}
  for (const row of [
    ...Object.values(result.rows),
    ...(result.fit?.storage?.units || []).map((s) => s.row),
    ...(result.fit?.fanSet || []).map((s) => s.row),
  ]) {
    const p = row?.product
    if (!p) continue
    for (const id of [p.id, 'skill-' + p.id, p.assembly?.lighting?.profile, p.data?.lighting?.profile])
      if (id) storage[id] = readPreference(id)
  }
  return storage
}

// Transfer the canvas only after the worker confirms WebGL2 and module
// support. A failed transfer gets a fresh canvas through React, once.
export function mountRig(
  canvas: HTMLCanvasElement | null,
  callbacks: AssemblyCallbacks & { fallback(): void; scale: { current: SVGSVGElement | null } },
  initial: AssemblyLights,
  local = false,
): AssemblyController {
  if (!canvas) throw Error('Missing assembly viewport')
  const main = () => {
    canvas.dataset.thread = 'main'
    return stage(canvas, callbacks, initial)
  }
  if (local || !canvas.transferControlToOffscreen || !globalThis.Worker) return main()
  let job: ReturnType<typeof lease>
  try {
    job = lease()
  } catch {
    return main()
  }
  let version = 0,
    config: BuildConfig,
    closed = false,
    ready = false,
    disconnect: (() => void) | undefined
  const queue: (() => void)[] = []
  const post = <K extends keyof AssemblyInput>(op: K, value: AssemblyInput[K]) => {
    if (closed) return
    if (!ready) {
      const command = { op, value, version }
      queue.push(() => job.postMessage(command))
      return
    }
    try {
      job.postMessage({ op, value, version })
    } catch (caughtReason) {
      const err = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      fallback(err.message)
    }
  }
  function fallback(reason: string) {
    if (closed) return
    console.warn('PartScope · 装机渲染将使用兼容模式', reason)
    dispose(true)
    callbacks.fallback()
  }
  function dispose(failed = false) {
    if (closed) return
    closed = true
    disconnect?.()
    queue.length = 0
    job.end(failed)
  }
  job.onerror = (e) => fallback(e.message)
  job.onmessage = ({ data }) => {
    if (closed) return
    const { op, value } = data
    if (op === 'boot') {
      if (!value) return fallback('OffscreenCanvas WebGL2 不可用')
      try {
        const view = viewport(canvas)
        const offscreen = canvas.transferControlToOffscreen()
        const probe = new URL(window.PS_ASSETS?.studio || './assets/studio.hdr', document.baseURI).href
        job.postMessage(
          {
            op: 'init',
            value: {
              ...view,
              canvas: offscreen,
              initial,
              profiles: atlas,
              reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
              base: document.baseURI,
              probe,
            },
          },
          [offscreen],
        )
        canvas.dataset.thread = 'worker'
        ready = true
        for (const command of queue) command()
        queue.length = 0
        disconnect = inputEvents(canvas, post)
      } catch (caughtReason) {
        const err = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

        fallback(err.message)
      }
    } else if (op === 'error') fallback(value)
    else if (op === 'stat') canvas.dataset[value.key] = value.value
    else if (op === 'fail') callbacks.fail(value)
    else if (data.version === version) {
      if (op === 'pick') callbacks.pick(value)
      if (op === 'status') callbacks.status({ ...value, config })
      if (op === 'routeProgress') callbacks.routeProgress?.(config, value)
      if (op === 'gauge') applyGauge(callbacks.scale.current, value)
    }
  }
  const api: AssemblyController = {
    dispose,
    sync(result, next) {
      version++
      config = next
      const { v, rows, fit, unplaced, counts, issues, missing } = result
      post('sync', {
        result: { v, rows, fit, unplaced, counts, issues, missing },
        config,
        storage: individual(result),
      })
    },
    view: (v) => post('view', v),
    zoom: (v) => post('zoom', v),
    focal: (v) => post('focal', v),
    explode: (v) => post('explode', v),
    spin: (v) => post('spin', v),
    refs: (v) => post('refs', v),
    measure: (v) => post('measure', v),
    panels: (v) => post('panels', v),
    focus: (v) => post('focus', v),
    lighting: (v) => post('lighting', v),
    retry: () => post('retry', undefined),
  }
  return api
}
