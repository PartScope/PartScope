import type { ProposedWire, RoutingWorld, RouteProgress, RoutedWire, PathPiece } from '@partscope/fit/types'
import { Vector3 } from 'three'
import { solveInstallation, sampledPath } from '@partscope/fit/loom/installed'
import { fittedProposal, FlexPath } from '@partscope/fit/flex'
import { pickRetainers } from '@partscope/fit/loom-ties'

function openWorker() {
  return new Worker(new URL('./route-worker.ts', import.meta.url), {
    type: 'module',
    name: 'PartScope routes',
  })
}
export type RoutePacket = Pick<RoutedWire, 'report' | 'tracks' | 'center'> & { pieces?: PathPiece[] | null }
export type RouteUpdate = Parameters<RouteProgress>[0]
interface Ticket {
  key: string
  pending: Promise<boolean>
  done: (rebuild: boolean) => void
  notify?: RouteProgress
  progress?: RouteUpdate
  startup?: ReturnType<typeof setTimeout>
}
export interface RouteSolution {
  solved: RoutedWire[]
  fitted: ProposedWire[]
  retainers: ReturnType<typeof pickRetainers>
}
export function restoreRoutes(rows: RoutePacket[]): RoutedWire[] {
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
  const cache = new Map<string, RouteSolution>()
  let worker: null | Worker,
    ticket: Ticket | null = null,
    failed: undefined | string
  function cancel(rebuild = false) {
    const active = ticket
    ticket = null
    clearTimeout(active?.startup)
    worker?.terminate()
    worker = null
    active?.done(rebuild)
  }
  function get(lines: ProposedWire[], space: RoutingWorld, prepare = false, onProgress?: RouteProgress) {
    const key = JSON.stringify([lines, space])
    if (ticket?.key === key) {
      ticket.notify = onProgress
      if (ticket.progress) onProgress?.(ticket.progress)
      return ticket
    }
    if (ticket) cancel()
    if (failed === key) return { error: '管线计算失败，清单已保留。' }
    failed = undefined
    if (cache.has(key)) return cache.get(key)
    const remember = (solved: RoutedWire[]) => {
      const fitted = lines.map((h, i) => fittedProposal(h, solved[i]!.report))
      const result = { solved, fitted, retainers: pickRetainers(fitted, solved, space) }
      if (cache.size >= 2) cache.delete(cache.keys().next().value!)
      cache.set(key, result)
      return result
    }
    // A browser without nested workers can still use the same solver.
    // The main thread and the rendering worker both support that path.
    if (create) {
      try {
        worker ??= create()
        let done!: (retry: boolean) => void
        const pending = new Promise<boolean>((resolve) => {
          done = resolve
        })
        const active: Ticket = { key, pending, done, notify: onProgress }
        ticket = active
        function fail() {
          if (ticket !== active) return
          failed = key
          cancel(true)
        }
        function fallback(event: Event) {
          event?.preventDefault?.()
          if (ticket !== active) return
          if (active.progress) return fail()
          create = null
          cancel(true)
        }
        worker.onerror = fallback
        worker.onmessageerror = fail
        worker.onmessage = ({
          data,
        }: MessageEvent<RoutePacket[] | { op: 'progress'; progress: RouteUpdate } | { op: 'failed' }>) => {
          if (ticket !== active) return
          clearTimeout(active.startup)
          if (!Array.isArray(data) && data?.op === 'progress' && data.progress?.phase) {
            active.progress = data.progress
            active.notify?.(data.progress)
            return
          }
          if (!Array.isArray(data) || data.length !== lines.length) return fail()
          try {
            remember(restoreRoutes(data))
            ticket = null
            worker!.onmessage = worker!.onerror = worker!.onmessageerror = null
            done(true)
          } catch {
            fail()
          }
        }
        // prepare arrives before the search. Only time out a silent startup,
        // never a long, valid collision repair on a densely populated build.
        active.startup = setTimeout(fail, 30000)
        worker.postMessage({ lines, space })
        return active
      } catch {
        create = null
        cancel()
      }
    }
    if (!prepare) {
      try {
        return remember(solveInstallation(lines, space, onProgress))
      } catch {
        failed = key
        return { error: '管线计算失败，清单已保留。' }
      }
    }
  }
  return {
    get,
    cancel,
    retry() {
      failed = undefined
    },
    dispose() {
      cancel()
      cache.clear()
    },
  }
}
