import { renderServer } from './render-server.js'
import { castingFor } from '../resources.js'
import { recipeImages } from './recipe-images.js'
import { Matrix4 } from 'three'
import { Input } from './input-worker.js'
import { atlas } from './rgb-atlas.js'
import { mountStage } from './stage.js'

renderServer((send) => {
  const input = new Input()
  let api,
    remote,
    loading,
    closed = false
  const cancel = new AbortController()
  async function openClassic(payload) {
    const { signal } = cancel,
      { product, state, transform, base } = payload
    const [{ mountView }, kit, casting, decoded] = await Promise.all([
      import('../viewer.js'),
      import('../recipes/index.js'),
      castingFor(product, signal, base),
      recipeImages(product, base, signal),
    ])
    if (closed) {
      decoded.release()
      return
    }
    state.transform = transform
    remote.options = decoded.options
    remote.paint = (frame) => send('frame', frame)
    remote.save = async (name) => {
      const blob = await remote.canvas.convertToBlob({ type: 'image/png' })
      if (!closed) send('save', { blob, name })
    }
    const viewer = mountView(
      input,
      product,
      state,
      (...v) => send('pick', v),
      (v) => send('hover', v),
      kit,
      casting,
      () => send('ready', state.hdr),
      remote,
    )
    if (!viewer) {
      decoded.release()
      throw Error('WebGL2 初始化失败')
    }
    send('visibilityGroups', viewer.visibilityGroups)
    const update = ({ state: next, tipHeight }) => {
      remote.tipHeight = tipHeight
      for (const [key, value] of Object.entries(next)) {
        // A structured clone gives every site a new identity, which otherwise
        // resets a manually rotated close-up when the user edits the lighting.
        if (value && typeof value === 'object' && JSON.stringify(state[key]) === JSON.stringify(value))
          continue
        state[key] = value
      }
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
  const queue = []
  function resize(view) {
    input.clientWidth = view.w
    input.clientHeight = view.h
    remote.ratio = view.ratio
    api?.resize()
  }
  function receive({ op, value }) {
    if (op === 'resize') resize(value)
    else if (op === 'input') input.input(value)
    else if (op === 'act') api.act(value.key, value.value)
    else if (op === 'arrange') api.arrange(value)
    else if (op === 'capture')
      api.capture().then(
        (blob) => send('blob', blob),
        (err) => send('captureFail', err.message),
      )
    else if (op === 'visibility') input.ownerDocument.hidden = value
    else api[op]?.(value)
  }
  async function start(payload) {
    remote = { ...payload, clip: new Matrix4() }
    resize(payload)
    Object.assign(atlas, payload.profiles)
    if (payload.mode === 'package') {
      api = mountStage(input, payload.source, payload.data, (v) => send('status', v), {
        remote,
        pick: (v) => send('pick', v),
        hover: (v) => send('hover', v),
      })
      api.overlay((v) => send('frame', v))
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
        loading = start(data.value)
        loading.catch((e) => send('error', e.message))
      } else if (!api) queue.push(data)
      else receive(data)
    } catch (e) {
      send('error', e.message)
    }
  }
})
