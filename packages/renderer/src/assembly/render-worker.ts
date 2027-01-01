import type { AssemblyInput, AssemblyOutput, AssemblyHost } from './types.ts'
import type { Viewport } from '../studio/messages.ts'
import type { LedProfile } from '../studio/types.ts'
import { renderServer } from '../studio/render-server.ts'
import { stage } from './stage.ts'
import { atlas } from '../studio/rgb-atlas.ts'

import { Input } from '../studio/input-worker.ts'
renderServer<AssemblyInput, AssemblyOutput>((post) => {
  const input = new Input()
  const send = <K extends keyof AssemblyOutput>(op: K, value: AssemblyOutput[K]) => post(op, value, version)
  const host: AssemblyHost = {
    input,
    storage: {},
    stats: new Proxy<Record<string, string>>(
      {},
      {
        set(obj, key: string, value: string) {
          if (obj[key] !== value) send('stat', { key, value })
          obj[key] = value
          return true
        },
      },
    ),
  }
  let stageApi: ReturnType<typeof stage> | undefined,
    version = 0
  function resize(d: Viewport) {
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
            routeProgress: (_config: unknown, progress) => send('routeProgress', progress),
            scale: { current: (frame) => send('gauge', frame) },
          },
          initial,
          host,
        )
        send('ready', undefined)
      } else if (op === 'sync') {
        version = data.version ?? 0
        Object.assign(host.storage, value.storage)
        for (const row of [
          ...Object.values(value.result.rows),
          ...(value.result.fit?.storage?.units || []).map((s) => s.row),
          ...(value.result.fit?.fanSet || []).map((s) => s.row),
        ]) {
          if (!row) continue
          const p: (typeof row.product & { lightDefinition?: LedProfile }) | undefined = row?.product
          if (p?.lightDefinition && !atlas[p.id]) atlas[p.id] = p.lightDefinition
        }
        stageApi?.sync(value.result, value.config)
      } else if (op === 'resize') resize(value)
      else if (op === 'input') input.input(value)
      else if (op === 'visibility') {
        input.ownerDocument.hidden = value
        input.ownerDocument.dispatchEvent(new Event('visibilitychange'))
      } else if (op === 'dispose') {
        stageApi?.dispose()
      } else if (stageApi) {
        switch (op) {
          case 'focal':
          case 'zoom':
            stageApi[op](value)
            break
          case 'spin':
          case 'refs':
          case 'explode':
            stageApi[op](value)
            break
          case 'view':
          case 'panels':
          case 'measure':
            stageApi[op](value)
            break
          case 'lighting':
            stageApi.lighting(value)
            break
          case 'focus':
            stageApi.focus(value)
            break
          case 'retry':
            stageApi.retry()
            break
        }
      }
    } catch (caughtReason) {
      const e = caughtReason instanceof Error ? caughtReason : new Error(String(caughtReason))

      send('error', e.message)
    }
  }
})
