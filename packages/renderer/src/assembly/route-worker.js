import { solveInstallation } from '@partscope/fit/loom/installed'

// Only exchange serializable route inputs and analytic segments. Meshes,
// textures, solver search trees and the GL context stay in their own threads.
self.onmessage = ({ data: { lines, space } }) => {
  const rows = solveInstallation(lines, space)
  self.postMessage(
    rows.map(({ path, report, tracks, center }) => ({
      pieces: center ? undefined : path?.pieces,
      report,
      tracks,
      center,
    })),
  )
}
