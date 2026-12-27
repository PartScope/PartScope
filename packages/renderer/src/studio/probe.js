import * as T from 'three'
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js'
// Discard a superseded environment before decoding its 16 MiB of pixels.
// Construct exactly the same DataTexture as Three's HDRLoader.load().
export function loadProbe(src, onReady, onError) {
  const ctl = new AbortController()
  fetch(src, { signal: ctl.signal })
    .then((r) => {
      if (!r.ok) throw Error('HDR ' + r.status)
      return r.arrayBuffer()
    })
    .then((bytes) => {
      if (ctl.signal.aborted) return
      const { data, width, height, type, colorSpace, minFilter, magFilter, generateMipmaps, flipY } =
        new HDRLoader().parse(bytes)
      const texture = new T.DataTexture(data, width, height, T.RGBAFormat, type)
      Object.assign(texture, { colorSpace, minFilter, magFilter, generateMipmaps, flipY, needsUpdate: true })
      try {
        onReady(texture)
      } finally {
        texture.dispose()
      }
    })
    .catch((e) => {
      if (!ctl.signal.aborted) onError(e)
    })
  return () => ctl.abort()
}

export async function warmScene(renderer, scene, camera, target, group = scene) {
  if (!renderer.extensions.has('KHR_parallel_shader_compile')) return
  // The beauty pass writes linear radiance to an offscreen target. Compiling
  // for a display canvas here would create an unused tone-mapped variant.
  const saved = renderer.getRenderTarget()
  let task
  try {
    scene.updateMatrixWorld(true)
    camera.updateMatrixWorld(true)
    renderer.setRenderTarget(target)
    if (group !== scene) group.updateMatrixWorld(true)
    task = renderer.compileAsync(group, camera, scene)
  } finally {
    renderer.setRenderTarget(saved)
  }
  await task
}
