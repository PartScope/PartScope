import type { ProposedWire, RoutingWorld } from '@partscope/fit/types'
import { solveInstallation } from '@partscope/fit/loom/installed'

// Only exchange serializable route inputs and analytic segments. Meshes,
// textures, solver search trees and the GL context stay in their own threads.
self.onmessage = ({
  data: { lines, space },
}: MessageEvent<{ lines: ProposedWire[]; space: RoutingWorld }>) => {
  let last: {
      phase: string
      done: number
      total: number
      unavailable: number
      missingPorts: number
      missingDrives: number
    },
    sent = 0
  try {
    // The standalone flexible-path solver has no installation stages.
    if (!space.installed) self.postMessage({ op: 'progress', progress: { phase: 'route' } })
    const rows = solveInstallation(lines, space, (progress) => {
      // Keep phase transitions and newly detected gaps even on a fast solve.
      const now = performance.now()
      if (
        last?.phase === progress.phase &&
        now - sent < 180 &&
        last.unavailable === progress.unavailable &&
        last.missingPorts === progress.missingPorts &&
        last.missingDrives === progress.missingDrives &&
        progress.done !== progress.total
      )
        return
      sent = now
      last = { ...progress }
      self.postMessage({ op: 'progress', progress })
    })
    self.postMessage(
      rows.map(({ path, report, tracks, center }) => ({
        pieces: center ? undefined : path?.pieces,
        report,
        tracks,
        center,
      })),
    )
  } catch {
    // A failed solve is not a worker startup failure. Do not repeat the
    // same expensive computation on the rendering thread.
    self.postMessage({ op: 'failed' })
  }
}
