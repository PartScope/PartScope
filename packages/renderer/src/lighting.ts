import type { StudioState, StudioSettings } from './studio/types.ts'
// Procedural models, workbench GLBs and live frames share the same lighting,
// linear output and sampling passes. Only the original camera preset differs.
import type { WebGLRenderer, PerspectiveCamera, Scene } from 'three'
import { studio as shared } from './studio/studio.ts'
export function studio(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: PerspectiveCamera,
  state: StudioState,
  settings: StudioSettings,
  ready: (available: boolean) => void,
  scale?: number,
) {
  Object.assign(settings, { samples: 16, exposure: 1.04, shadowResolution: 4096 })
  return shared(renderer, scene, camera, state, settings, ready, scale)
}
