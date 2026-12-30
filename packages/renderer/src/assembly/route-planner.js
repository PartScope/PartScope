import { Vector3 } from 'three'
import { solveInstallation, sampledPath } from '@partscope/fit/loom/installed'
import { fittedLine, FlexPath } from '@partscope/fit/flex'
import { pickRetainers } from '@partscope/fit/loom-ties'

function openWorker() {
  return new Worker(new URL('./route-worker.js', import.meta.url), {
    type: 'module',
    name: 'PartScope routes',
  })
}
export function restoreRoutes(rows) {
  return rows.map(({ pieces, report, tracks, center }) => ({
    report,
    tracks,
    center,
    path: center
      ? sampledPath(center)
      : pieces &&
        new FlexPath(
          pieces.map((p) => ({
            ...p,
            at: new Vector3().copy(p.at),
            dir: new Vector3().copy(p.dir),
            ...(p.side ? { side: new Vector3().copy(p.side) } : {}),
          })),
        ),
  }))
}

// Each stage owns one solver. Orbiting, hiding panels and changing lights
// reuse the same physical solution. Undo often hits the previous entry.
export function routePlanner(create = typeof Worker === 'function' ? openWorker : null) {
  const cache = new Map()
  let worker, ticket
  function cancel() {
    worker?.terminate()
    worker = null
    ticket?.done(false)
    ticket = null
  }
  function get(lines, space, prepare = false) {
    const key = JSON.stringify([lines, space])
    if (cache.has(key)) return cache.get(key)
    if (ticket?.key === key) return ticket
    if (ticket) cancel()
    const remember = (solved) => {
      const fitted = lines.map((h, i) => fittedLine(h, solved[i].report))
      const result = { solved, fitted, retainers: pickRetainers(fitted, solved, space) }
      if (cache.size >= 2) cache.delete(cache.keys().next().value)
      cache.set(key, result)
      return result
    }
    // A browser without nested workers can still use the same solver.
    // The main thread and the rendering worker both support that path.
    if (create) {
      try {
        worker ??= create()
        let done
        const pending = new Promise((resolve) => {
          done = resolve
        })
        const active = { key, pending, done }
        ticket = active
        function fallback(event) {
          event?.preventDefault?.()
          if (ticket !== active) return
          create = null
          done(true)
          cancel()
        }
        worker.onerror = fallback
        worker.onmessageerror = fallback
        worker.onmessage = ({ data }) => {
          if (ticket !== active) return
          try {
            remember(restoreRoutes(data))
            ticket = null
            worker.onmessage = worker.onerror = worker.onmessageerror = null
            done(true)
          } catch {
            fallback()
          }
        }
        worker.postMessage({ lines, space })
        return active
      } catch {
        create = null
        cancel()
      }
    }
    if (!prepare) return remember(solveInstallation(lines, space))
  }
  return {
    get,
    dispose() {
      cancel()
      cache.clear()
    },
  }
}
