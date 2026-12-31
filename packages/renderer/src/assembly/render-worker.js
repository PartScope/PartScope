import { renderServer } from '../studio/render-server.js'
import { stage } from './stage.js'
import { atlas } from '../studio/rgb-atlas.ts'

import { Input } from '../studio/input-worker.js'
renderServer((post) => {
  const input = new Input()
  const send = (op, value) => post(op, value, version)
  const host = {
    input,
    storage: {},
    stats: new Proxy(
      {},
      {
        set(obj, key, value) {
          if (obj[key] !== value) send('stat', { key, value })
          obj[key] = value
          return true
        },
      },
    ),
  }
  let stageApi,
    version = 0
  function resize(d) {
    input.clientWidth = d.w
    input.clientHeight = d.h
    host.ratio = d.ratio
    stageApi?.resize()
  }
  return ({ data }) => {
    const { op, value } = data
    try {
      if (op === 'init') {
        const { canvas, base, probe, reduce, profiles, initial } = value
        Object.assign(host, { base, probe, reduce })
        Object.assign(atlas, profiles)
        resize(value)
        stageApi = stage(
          canvas,
          {
            pick: (k) => send('pick', k),
            fail: (msg) => send('fail', msg),
            status: ({ config: _config, ...status }) => send('status', status),
            routeProgress: (_config, progress) => send('routeProgress', progress),
            scale: { current: (frame) => send('gauge', frame) },
          },
          initial,
          host,
        )
        send('ready')
      } else if (op === 'sync') {
        version = data.version
        Object.assign(host.storage, value.storage)
        for (const row of [
          ...Object.values(value.result.rows),
          ...(value.result.fit?.storage?.units || []).map((s) => s.row),
          ...(value.result.fit?.fanSet || []).map((s) => s.row),
        ]) {
          const p = row?.product
          if (p?.lightDefinition && !atlas[p.id]) atlas[p.id] = p.lightDefinition
        }
        stageApi.sync(value.result, value.config)
      } else if (op === 'resize') resize(value)
      else if (op === 'input') input.input(value)
      else if (op === 'visibility') {
        input.ownerDocument.hidden = value
        input.ownerDocument.dispatchEvent(new Event('visibilitychange'))
      } else if (op === 'dispose') {
        stageApi?.dispose()
      } else stageApi[op]?.(value)
    } catch (e) {
      send('error', e.message)
    }
  }
})
