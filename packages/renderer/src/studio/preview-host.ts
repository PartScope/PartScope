import { getLocale } from '@partscope/i18n/scene'
import type { PreviewInput, PreviewOutput, PreviewPayload, PackageOptions } from './preview-protocol.ts'
import type { StageModel, StageStatus, Overlay, StageFrame, StageCommand, StagePlan } from './types.ts'
import type { Message } from './messages.ts'
import type { ClassicState, ClassicPick, ClassicProduct, ClassicView } from '../classic-types.ts'
import { classicLabels, navigationKey } from './labels.ts'
import { Matrix4, Vector3 } from 'three'
import { atlas } from './rgb-atlas.ts'
import { inputEvents, viewport } from './input-host.ts'
import { renderPool } from './render-pool.ts'
const lease = renderPool<PreviewInput, PreviewOutput>(
  () =>
    new Worker(new URL('./preview-worker.ts', import.meta.url), {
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

export function previewPort(
  canvas: HTMLCanvasElement,
  payload: PreviewPayload,
  receive: (msg: Message<PreviewOutput>) => void,
  fallback: () => void,
) {
  let job: ReturnType<typeof lease>
  try {
    job = lease()
  } catch {
    queueMicrotask(fallback)
    return { post() {}, close() {} }
  }
  let sent = false,
    closed = false,
    remove: (() => void) | undefined
  const commands: (() => void)[] = []
  function post<K extends keyof PreviewInput>(op: K, value: PreviewInput[K]) {
    if (closed) return
    if (!sent) {
      commands.push(() => job.postMessage({ op, value }))
      return
    }
    try {
      job.postMessage({ op, value })
    } catch (caughtReason) {
      const error = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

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
  function fail(reason: string) {
    if (closed) return
    close(true)
    console.warn('PartScope · 单件预览将使用兼容模式', reason)
    fallback()
  }
  job.onerror = (e) => fail(e.message)
  job.onmessage = ({ data }) => {
    const { op, value } = data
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

              canvas: off,
              base: document.baseURI,
              probe,
              profiles: atlas,
              locale: getLocale(),
              reduce: matchMedia('(prefers-reduced-motion: reduce)').matches,
              ...payload,
            },
          },
          [off],
        )
        sent = true
        canvas.dataset.thread = 'worker'
        for (const run of commands) run()
        commands.length = 0
        remove = inputEvents(canvas, post, true)
      } catch (caughtReason) {
        const err = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

        fail(err.message)
      }
    } else if (op === 'error') fail(value)
    else receive(data)
  }
  return { post, close }
}

export function isolatedPackage(
  host: HTMLElement,
  source: string,
  data: StageModel,
  report: (status: StageStatus) => void,
  { pick, hover, covered, blockers, fallback, casePose }: PackageOptions,
) {
  const canvas = document.createElement('canvas')
  canvas.className = 'studio3d'
  host.appendChild(canvas)
  let present: Overlay | null | undefined,
    frame: StageFrame | null | undefined,
    waiting: { resolve: (b: Blob) => void; reject: (reason: Error) => void } | null | undefined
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
        if (occlude && id && hidden.includes(id)) return null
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
    {
      mode: 'package',
      source: new URL(source, document.baseURI).href,
      data,
      covered,
      blockers: blockers ?? new Set<string>(),
      casePose,
    },
    ({ op, value }) => {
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
    act: (...command: StageCommand) => port.post('act', command),
    arrange: (plan: StagePlan = {}) => port.post('arrange', plan),
    overlay: (fn: Overlay | null) => {
      present = fn
      paint()
    },
    capture: () =>
      new Promise<Blob>((resolve, reject) => {
        if (waiting) {
          reject(Error('正在输出画面'))
          return
        }
        waiting = { resolve, reject }
        port.post('capture', undefined)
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
function viewState(state: ClassicState): ClassicState {
  const keys = [
    'focal',
    'ao',
    'gi',
    'rgb',
    'clay',
    'paper',
    'ev',
    'yaw',
    'photography',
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
  ] as const satisfies readonly (keyof ClassicState)[]
  const snapshot: ClassicState = {
    focal: state.focal,
    selected: state.selected,
    explode: state.explode,
    ao: state.ao,
    gi: state.gi,
    ev: state.ev,
    yaw: state.yaw,
    clay: state.clay,
    rgb: state.rgb,
    paper: state.paper,
  }
  function copy<K extends (typeof keys)[number]>(k: K) {
    snapshot[k] = state[k]
  }
  keys.forEach(copy)
  return snapshot
}
export function isolatedView(
  root: HTMLElement,
  product: ClassicProduct,
  state: ClassicState,
  onPick: ClassicPick,
  onHover: (index: number) => void,
  firstFrame: () => void,
  fallback: () => void,
  onGroups?: (groups: number[][]) => void,
): ClassicView {
  const canvas = root.querySelector('canvas'),
    paint = classicLabels(root, state)
  if (!canvas) throw Error('Missing preview canvas')
  const view = () => ({
    state: viewState(state),
    tipHeight: root.querySelector<HTMLElement>('.tip')?.offsetHeight,
  })
  let optics = product.optics
  const port = previewPort(
    canvas,
    { mode: 'classic', product, ...view(), transform: state.transform },
    ({ op, value }) => {
      switch (op) {
        case 'visibilityGroups':
          onGroups?.(value)
          break
        case 'ready':
          state.hdr = value
          firstFrame()
          break
        case 'classicFrame':
          paint(value)
          break
        case 'classicPick':
          onPick(...value)
          break
        case 'classicHover':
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
  const action = (cmd: string) => port.post('action', cmd)
  canvas.onkeydown = navigationKey(action)
  return {
    action,
    schedule: () => port.post('update', view()),
    photo: () => port.post('photo', undefined),
    refreshOptics: (next: ClassicProduct['optics']) => {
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
