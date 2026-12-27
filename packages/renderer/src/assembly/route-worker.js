import { solveFlexible } from '@partscope/fit/flex'

// Only exchange serializable route inputs and analytic segments. Meshes,
// textures, solver search trees and the GL context stay in their own threads.
self.onmessage = ({ data: { lines, space } }) => {
  const rows = solveFlexible(lines, space)
  self.postMessage(rows.map(({ path, report }) => ({ pieces: path?.pieces, report })))
}
