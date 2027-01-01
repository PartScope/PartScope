import { chooseLanguage } from '@partscope/i18n/scene'
import type { PreviewInput, PreviewOutput, PreviewInit, ClassicUpdate } from './preview-protocol.ts'
import type { Message, Viewport } from './messages.ts'
import type { ClassicRemote, ClassicState } from '../classic-types.ts'
import { renderServer } from './render-server.ts'
import { castingFor } from '../resources.ts'
import { recipeImages } from './recipe-images.ts'
import { Matrix4 } from 'three'
import { Input } from './input-worker.ts'
import { atlas } from './rgb-atlas.ts'
import { mountStage } from './stage.ts'

renderServer<PreviewInput, PreviewOutput>((send) => {
  const input = new Input()
  type Active = ReturnType<typeof mountStage> | NonNullable<Awaited<ReturnType<typeof openClassic>>>
  let api: Active | undefined,
    remote: Pick<Viewport, 'ratio'> | undefined,
    closed = false
  const cancel = new AbortController()
  async function openClassic(payload: Extract<PreviewInit, { mode: 'classic' }>) {
    const { signal } = cancel,
      { product, state, transform, base } = payload
    const [{ mountView }, kit, casting, decoded] = await Promise.all([
      import('../viewer.ts'),
      import('../recipes/index.ts'),
      castingFor(product, signal, base),
      recipeImages(product, base, signal),
    ])
    if (closed) {
      decoded.release()
      return
    }
    state.transform = transform
    const view: ClassicRemote = {
      ...payload,
      options: decoded.options,
      paint: (frame) => send('classicFrame', frame),
      save: async (name: string) => {
        const blob = await payload.canvas.convertToBlob({ type: 'image/png' })
        if (!closed) send('save', { blob, name })
      },
    }
    remote = view
    const viewer = mountView(
      input,
      product,
      state,
      (...v) => send('classicPick', v),
      (v) => send('classicHover', v),
      kit,
      casting,
      () => send('ready', state.hdr),
      view,
    )
    if (!viewer) {
      decoded.release()
      throw Error('WebGL2 初始化失败')
    }
    send('visibilityGroups', viewer.visibilityGroups)
    const update = ({ state: next, tipHeight }: ClassicUpdate) => {
      view.tipHeight = tipHeight
      function copy<K extends keyof ClassicState>(key: K) {
        const value = next[key]
        // A structured clone gives every site a new identity, which otherwise
        // resets a manually rotated close-up when the user edits the lighting.
        if (value && typeof value === 'object' && JSON.stringify(state[key]) === JSON.stringify(value)) return
        state[key] = value
      }
      for (const key of Object.keys(next) as (keyof ClassicState)[]) copy(key)
      viewer.resize()
      viewer.schedule()
    }
    return {
      ...viewer,
      update,
      close() {
        viewer.destroy()
        decoded.release()
      },
    }
  }
  type Command = Message<Omit<PreviewInput, 'init'>>
  const queue: Command[] = []
  function resize(view: Viewport) {
    input.clientWidth = view.w
    input.clientHeight = view.h
    if (remote) remote.ratio = view.ratio
    api?.resize()
  }
  function receive({ op, value }: Command) {
    if (!api) return
    if (op === 'resize') resize(value)
    else if (op === 'input') input.input(value)
    else if (op === 'act' && 'act' in api) api.act(...value)
    else if (op === 'arrange' && 'arrange' in api) api.arrange(value)
    else if (op === 'capture' && 'capture' in api)
      api.capture().then(
        (blob) => send('blob', blob),
        (err: unknown) => send('captureFail', err instanceof Error ? err.message : String(err)),
      )
    else if (op === 'visibility') input.ownerDocument.hidden = value
    else if ('update' in api) {
      switch (op) {
        case 'update':
          api.update(value)
          break
        case 'action':
          api.action(value)
          break
        case 'photo':
          api.photo()
          break
        case 'refreshOptics':
          api.refreshOptics(value)
          break
      }
    }
  }
  async function start(payload: PreviewInit) {
    chooseLanguage(payload.locale)
    resize(payload)
    Object.assign(atlas, payload.profiles)
    if (payload.mode === 'package') {
      const screen = { ...payload, clip: new Matrix4() }
      remote = screen
      api = mountStage(input, payload.source, payload.data, (v) => send('status', v), {
        remote: screen,
        frame: (v) => send('frame', v),
        pick: (v) => send('pick', v),
        hover: (v) => send('hover', v),
      })
    } else api = await openClassic(payload)
    if (closed) {
      api?.close()
      return
    }
    for (const msg of queue) receive(msg)
    queue.length = 0
  }
  return ({ data }) => {
    if (closed) return
    try {
      if (data.op === 'dispose') {
        closed = true
        cancel.abort()
        api?.close()
        queue.length = 0
      } else if (data.op === 'init') {
        start(data.value).catch((e: unknown) => send('error', e instanceof Error ? e.message : String(e)))
      } else if (!api) queue.push(data)
      else receive(data)
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      send('error', e.message)
    }
  }
})
