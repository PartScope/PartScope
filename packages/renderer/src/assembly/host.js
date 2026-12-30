import { applyGauge } from './gauge.js'
import { atlas } from '../studio/rgb-atlas.js'
import { readPreference } from '../studio/rgb-preset.js'
import { stage } from './stage.js'

import { inputEvents, viewport } from '../studio/input-host.js'
import { renderPool } from '../studio/render-pool.js'
const lease = renderPool(
  () =>
    new Worker(new URL('./render-worker.js', import.meta.url), {
      type: 'module',
      name: 'PartScope · Assembly',
    }),
)
function individual(result) {
  const storage = {}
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
export function mountRig(canvas, callbacks, initial, local = false) {
  const main = () => {
    canvas.dataset.thread = 'main'
    return stage(canvas, callbacks, initial)
  }
  if (local || !canvas.transferControlToOffscreen || !globalThis.Worker) return main()
  let job
  try {
    job = lease()
  } catch {
    return main()
  }
  let version = 0,
    config,
    closed = false,
    ready = false,
    disconnect
  const queue = []
  const post = (op, value) => {
    if (closed) return
    if (!ready) {
      queue.push({ op, value, version })
      return
    }
    try {
      job.postMessage({ op, value, version })
    } catch (err) {
      fallback(err.message)
    }
  }
  function fallback(reason) {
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
        for (const command of queue) job.postMessage(command)
        queue.length = 0
        disconnect = inputEvents(canvas, post)
      } catch (err) {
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
  const api = {
    dispose,
    sync(result, next) {
      version++
      config = next
      const { v, rows, fit, unplaced } = result
      post('sync', { result: { v, rows, fit, unplaced }, config, storage: individual(result) })
    },
  }
  for (const op of [
    'view',
    'zoom',
    'focal',
    'explode',
    'spin',
    'refs',
    'measure',
    'panels',
    'focus',
    'lighting',
    'retry',
  ])
    api[op] = (value) => post(op, value)
  return api
}
