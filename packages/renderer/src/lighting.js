// Procedural models, workbench GLBs and live frames share the same lighting,
// linear output and sampling passes. Only the original camera preset differs.
import { studio as shared } from './studio/studio.js'
export function studio(renderer, scene, camera, state, settings, ready, scale) {
  Object.assign(settings, { samples: 16, exposure: 1.04, shadowResolution: 4096 })
  return shared(renderer, scene, camera, state, settings, ready, scale)
}
