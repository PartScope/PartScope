import { isStandard } from './surface.ts'
import type { PixelDisplay, PixelSetting, PixelProgram } from './types.ts'
import { isMesh } from '../objects.ts'
import type { Group, MeshStandardMaterial, Texture, Color } from 'three'
import { DataTexture, NearestFilter, SRGBColorSpace } from 'three'
import { displaySpec, screenProgram, frameDelay, paintPixels, pixelTime } from './pixel-program.ts'

// One low-resolution texture drives every emitter and diffusion mesh, even
// across physical panels. A stationary caption generates no animation frames.
// A brightness change never recompiles materials or rebuilds the rig.
export function pixelDisplay(wake: () => void) {
  let bindings: { mat: MeshStandardMaterial; old: Texture | null; emission: Color; intensity: number }[] = [],
    map: undefined | DataTexture,
    object: undefined | Group,
    signature: string | undefined,
    current: PixelDisplay | undefined,
    state: PixelProgram | undefined,
    timer: ReturnType<typeof setTimeout> | 0 = 0,
    previous: undefined | number,
    frozen: undefined | number
  function cancel() {
    clearTimeout(timer)
    timer = 0
  }
  function clear() {
    cancel()
    for (const { mat, old, emission, intensity } of bindings) {
      mat.emissiveMap = old
      mat.emissive.copy(emission)
      mat.emissiveIntensity = intensity
      if (!old) mat.needsUpdate = true
    }
    bindings = []
    map?.dispose()
    object = map = signature = current = previous = frozen = state = undefined
  }
  function install(root: Group | null, display?: PixelDisplay) {
    const s = displaySpec(display)
    const key = s && JSON.stringify([s.columns, s.rows, s.materials])
    if (signature === key && root === object) return
    clear()
    if (!root || !s) return
    object = root
    signature = key
    const materials = new Set<MeshStandardMaterial>()
    root.traverse((node) => {
      if (!isMesh(node) || !node.geometry?.attributes.uv) return
      for (const m of [node.material].flat())
        if (isStandard(m) && m.emissive && s.materials.includes(m.name)) materials.add(m)
    })
    if (!materials.size) return
    map = new DataTexture(new Uint8Array(4 * s.columns * s.rows), s.columns, s.rows)
    map.colorSpace = SRGBColorSpace
    map.flipY = false
    map.minFilter = map.magFilter = NearestFilter
    map.generateMipmaps = false
    for (const mat of materials) {
      bindings.push({
        mat,
        old: mat.emissiveMap,
        emission: mat.emissive.clone(),
        intensity: mat.emissiveIntensity,
      })
      if (!mat.emissiveMap) mat.needsUpdate = true
      mat.emissiveMap = map
    }
  }
  function set(value?: PixelSetting | null) {
    if (
      !map ||
      !value ||
      !displaySpec(value.spec) ||
      value.spec.columns !== map.image.width ||
      value.spec.rows !== map.image.height
    )
      return
    const program = screenProgram(value.spec, value.program)
    if (!program.paused || !state?.paused) frozen = undefined
    current = value.spec
    state = program
    previous = undefined
  }
  function frame(live = true, visible = true) {
    if (!map || !state || !current) return false
    const delay = frameDelay(state)
    const lit = !!(live && state.enabled && state.brightness)
    if (!lit || !delay || !visible) cancel()
    const elapsed = Date.now()
    const instant = state.paused ? (frozen ??= elapsed) : elapsed
    const { step, date } = pixelTime(state, instant)
    if (lit && previous !== step) {
      paintPixels(map.image.data as Uint8Array, current, state, step, date)
      map.needsUpdate = true
      previous = step
    }
    for (const { mat, intensity } of bindings) {
      mat.emissive.setRGB(1, 1, 1)
      mat.emissiveIntensity = lit ? (Math.max(0.05, intensity) * state.brightness) / 82 : 0
    }
    if (!timer && delay && lit && visible)
      timer = setTimeout(
        () => {
          timer = 0
          wake()
        },
        Math.max(6, delay - (elapsed % delay)),
      )
    return lit
  }
  return {
    install,
    set,
    frame,
    clear,
    cancel,
    get count() {
      return bindings.length
    },
  }
}
