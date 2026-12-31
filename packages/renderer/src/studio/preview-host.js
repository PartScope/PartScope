import { classicLabels, navigationKey } from './labels.js'
import { Matrix4, Vector3 } from 'three'
import { atlas } from './rgb-atlas.ts'
import { inputEvents, viewport } from './input-host.js'
import { renderPool } from './render-pool.js'
const lease = renderPool(
  () =>
    new Worker(new URL('./preview-worker.js', import.meta.url), {
      type: 'module',
      name: 'PartScope · Catalog',
    }),
)
export const canIsolate = () =>
  !!(
    globalThis.OffscreenCanvas &&
    globalThis.Worker &&
    HTMLCanvasElement.prototype.transferControlToOffscreen
  )

export function previewPort(canvas, mode, payload, receive, fallback) {
  let job
  try {
    job = lease()
  } catch {
    queueMicrotask(fallback)
    return { post() {}, close() {} }
  }
  let sent = false,
    closed = false,
    remove
  const commands = []
  function post(op, value) {
    if (closed) return
    if (!sent) {
      commands.push({ op, value })
      return
    }
    try {
      job.postMessage({ op, value })
    } catch (error) {
      fail(error.message)
    }
  }
  function close(failed = false) {
    if (closed) return
    closed = true
    remove?.()
    commands.length = 0
    job.end(failed)
  }
  function fail(reason) {
    if (closed) return
    close(true)
    console.warn('PartScope · 单件预览将使用兼容模式', reason)
    fallback()
  }
  job.onerror = (e) => fail(e.message)
  job.onmessage = ({ data: { op, value } }) => {
    if (closed) return
    if (op === 'boot') {
      if (!value) return fail('OffscreenCanvas WebGL2 不可用')
      try {
        const view = viewport(canvas)
        const off = canvas.transferControlToOffscreen()
        const probe = new URL(window.PS_ASSETS?.studio || './assets/studio.hdr', document.baseURI).href
        job.postMessage(
          {
            op: 'init',
            value: {
              ...view,
              mode,
              canvas: off,
              base: document.baseURI,
              probe,
              profiles: atlas,
              reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
              ...payload,
            },
          },
          [off],
        )
        sent = true
        canvas.dataset.thread = 'worker'
        for (const msg of commands) job.postMessage(msg)
        commands.length = 0
        remove = inputEvents(canvas, post, true)
      } catch (err) {
        fail(err.message)
      }
    } else if (op === 'error') fail(value)
    else receive(op, value)
  }
  return { post, close }
}

export function isolatedPackage(
  host,
  source,
  data,
  report,
  { pick, hover, covered, blockers, fallback, casePose },
) {
  const canvas = document.createElement('canvas')
  canvas.className = 'studio3d'
  host.appendChild(canvas)
  let present, frame, waiting
  const point = new Vector3(),
    shift = new Vector3(),
    direction = new Vector3(),
    matrix = new Matrix4()
  const paint = () => {
    if (!present || !frame) return
    const { width, height, shifts, hidden, world, w, h, eye, clip } = frame
    matrix.fromArray(clip)
    present(
      (pt, id, occlude) => {
        if (occlude && hidden.includes(id)) return null
        point.set((pt[0] - width * 0.5) * 0.001, (height * 0.5 - pt[1]) * 0.001, pt[2] * 0.001)
        if (id && shifts[id]) point.add(shift.fromArray(shifts[id]))
        point.applyMatrix4(matrix)
        if (!Number.isFinite(point.x) || point.z < -1 || point.z > 1) return null
        return [(point.x + 1) * w * 0.5, (1 - point.y) * h * 0.5]
      },
      w,
      h,
      direction.fromArray(eye),
      world,
    )
  }
  const port = previewPort(
    canvas,
    'package',
    { source: new URL(source, document.baseURI).href, data, covered, blockers, casePose },
    (op, value) => {
      if (op === 'frame') {
        frame = value
        paint()
      }
      if (op === 'pick') pick(value)
      if (op === 'hover') hover(value)
      if (op === 'status') report(value)
      if (op === 'blob' || op === 'captureFail') {
        if (op === 'blob') waiting?.resolve(value)
        else waiting?.reject(Error(value))
        waiting = null
      }
    },
    fallback,
  )
  return {
    act: (key, value) => port.post('act', { key, value }),
    arrange: (plan) => port.post('arrange', plan),
    overlay: (fn) => {
      present = fn
      paint()
    },
    capture: () =>
      new Promise((resolve, reject) => {
        if (waiting) {
          reject(Error('正在输出画面'))
          return
        }
        waiting = { resolve, reject }
        port.post('capture')
      }),
    close: () => {
      port.close()
      canvas.remove()
      waiting?.reject(Error('视图已关闭'))
      waiting = null
      frame = null
    },
  }
}

// Do not transfer board plans, event handlers, or the host's evolving DOM state.
function viewState(state) {
  const keys = [
    'focal',
    'ao',
    'gi',
    'rgb',
    'clay',
    'paper',
    'ev',
    'yaw',
    'lighting',
    'identify',
    'explode',
    'diagram',
    'vramMode',
    'selected',
    'site',
    'screen',
    'spinning',
    'spinRatio',
    'dieCut',
    'deckCut',
    'fanLimit',
    'uncovered',
    'hiddenParts',
    'bearingLift',
    'branch',
    'bare',
    'wifiView',
  ]
  return Object.fromEntries(keys.map((k) => [k, state[k]]))
}
export function isolatedView(root, product, state, onPick, onHover, firstFrame, fallback, onGroups) {
  const canvas = root.querySelector('canvas'),
    paint = classicLabels(root, state)
  const view = () => ({ state: viewState(state), tipHeight: root.querySelector('.tip')?.offsetHeight })
  let optics = product.optics
  const port = previewPort(
    canvas,
    'classic',
    { product, ...view(), transform: state.transform },
    (op, value) => {
      switch (op) {
        case 'visibilityGroups':
          onGroups?.(value)
          break
        case 'ready':
          state.hdr = value
          firstFrame()
          break
        case 'frame':
          paint(value)
          break
        case 'pick':
          onPick(...value)
          break
        case 'hover':
          onHover(value)
          break
        case 'save': {
          const link = document.createElement('a')
          const url = URL.createObjectURL(value.blob)
          link.href = url
          link.download = value.name
          link.click()
          setTimeout(() => URL.revokeObjectURL(url), 30000)
          break
        }
      }
    },
    fallback,
  )
  const action = (cmd) => port.post('action', cmd)
  canvas.onkeydown = navigationKey(action)
  return {
    action,
    schedule: () => port.post('update', view()),
    photo: () => port.post('photo'),
    refreshOptics: (next) => {
      if (next === optics) return
      optics = next
      port.post('refreshOptics', next)
    },
    destroy: () => {
      canvas.onkeydown = null
      port.close()
    },
  }
}
