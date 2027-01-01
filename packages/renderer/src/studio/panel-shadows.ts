import * as T from 'three'
import { isMesh, isRenderable, isInstancedMesh } from '../objects.ts'
import { isPhysical, isStandard } from './surface.ts'
import { panelFragment, panelLens } from './panel-shader.ts'

type Binding = {
  material: T.Material
  compile: T.Material['onBeforeCompile']
  key: T.Material['customProgramCacheKey']
  lit: T.Material['onBeforeCompile']
  program: T.Material['customProgramCacheKey']
}

function solid(m: T.Material) {
  return (
    m.visible &&
    m.opacity > 0 &&
    !(isPhysical(m) && m.transmission > 0) &&
    !(m.transparent && !m.alphaTest && (!m.depthWrite || m.opacity < 0.95))
  )
}

// A finish can replace a part's cutout without moving its mesh. Do not
// invalidate the atlas for base colour, LEDs, normal maps or roughness.
function silhouette(m: T.Material): number | string {
  if (!solid(m)) return 0
  if (!isStandard(m) || !m.alphaTest || (!m.alphaMap && !m.map)) return 1
  const projection = (map: T.Texture | null) => {
    if (!map) return ''
    if (map.matrixAutoUpdate) map.updateMatrix()
    return [map.uuid, map.version, map.channel, ...map.matrix.elements].join('/')
  }
  return [m.alphaTest, projection(m.map), projection(m.alphaMap)].join(':')
}

function shape(o: T.Mesh) {
  const material = Array.isArray(o.material) ? o.material.map(silhouette).join(';') : silhouette(o.material)
  const position = o.geometry.attributes.position
  return {
    geometry: o.geometry,
    material,
    positionVersion: position && ('data' in position ? position.data.version : position.version),
    indexVersion: o.geometry.index?.version,
    instances: isInstancedMesh(o) ? o.instanceMatrix.version : 0,
    count: isInstancedMesh(o) ? o.count : o.geometry.drawRange.count,
    first: o.geometry.drawRange.start,
  }
}

// Render only opaque depth from the panels, in the same traversal order
// that WebGLLights uses for the rectangular emitters. The depth texture
// never depends on the viewer, image dimensions, exposure or AA phase.
export function panelShadows(renderer: T.WebGLRenderer, scene: T.Scene, resolution: number) {
  const eye = new T.PerspectiveCamera(T.MathUtils.radToDeg(2 * Math.atan(panelLens.tangent)), 1)
  const depth = new T.MeshDepthMaterial({ colorWrite: false, side: T.DoubleSide })
  const skip = new T.MeshDepthMaterial({ visible: false })
  const masks = new Map<T.Material, T.MeshDepthMaterial>()
  const atlas = new T.WebGLRenderTarget(1, 1, {
    format: T.RedFormat,
    minFilter: T.NearestFilter,
    magFilter: T.NearestFilter,
    depthTexture: new T.DepthTexture(1, 1, T.UnsignedIntType),
  })
  const tiles = new T.Vector4(1, 1, 1, -1)
  const lens = new T.Vector4()
  const local = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const uniforms = {
    psScene: { value: local.texture },
    psLens: { value: lens },
    psDepth: { value: atlas.depthTexture },
    psTiles: { value: tiles },
  }
  const hooks = new WeakMap<T.Material, Binding>()
  const positions = new WeakMap<T.Object3D, T.Matrix4>()
  const shapes = new WeakMap<T.Mesh, ReturnType<typeof shape>>()
  let previous: T.Mesh[] = []
  let previousLights: T.RectAreaLight[] = []
  let dirty = true
  function shadowMaterial(m: T.Material) {
    if (!solid(m)) return skip
    if (!isStandard(m) || !m.alphaTest || (!m.map && !m.alphaMap)) return depth
    let mask = masks.get(m)
    if (!mask) {
      mask = depth.clone()
      masks.set(m, mask)
    }
    if (!!mask.alphaMap !== !!m.alphaMap || !!mask.map !== !!m.map) mask.needsUpdate = true
    mask.alphaTest = m.alphaTest
    mask.alphaMap = m.alphaMap
    mask.map = m.map
    return mask
  }
  function record(o: T.Object3D, checkMotion: boolean) {
    const from = positions.get(o)
    if (!from) {
      positions.set(o, o.matrixWorld.clone())
      dirty = true
    } else if (checkMotion && !from.equals(o.matrixWorld)) {
      from.copy(o.matrixWorld)
      dirty = true
    }
  }
  function capture(panels: T.RectAreaLight[], casters: T.Mesh[]) {
    const cols = Math.ceil(Math.sqrt(panels.length)),
      rows = Math.ceil(panels.length / cols)
    const tile = Math.min(Math.round(resolution / 3), Math.floor(renderer.capabilities.maxTextureSize / cols))
    atlas.setSize(tile * cols, tile * rows)
    tiles.set(tile, cols, panels.length, 0)
    const saved = renderer.getRenderTarget(),
      auto = renderer.autoClear,
      shadows = renderer.shadowMap.enabled
    const background = scene.background
    const replaced = new Map<T.Mesh, T.Mesh['material']>()
    const hidden = new Map<T.Object3D, number>()
    try {
      // Preserve parent transforms, skinning, cutouts and instanced draws.
      // Do not hide a child mesh just because its parent is not a caster.
      for (const o of casters) {
        const m = o.material
        replaced.set(o, m)
        o.material = o.customDepthMaterial ?? (Array.isArray(m) ? m.map(shadowMaterial) : shadowMaterial(m))
      }
      scene.traverseVisible((o) => {
        if ((isRenderable(o) || 'isSprite' in o) && !(isMesh(o) && replaced.has(o))) {
          hidden.set(o, o.layers.mask)
          o.layers.mask = 0
        }
      })
      renderer.shadowMap.enabled = false
      renderer.autoClear = false
      scene.background = null
      renderer.setRenderTarget(atlas)
      renderer.clear(false, true, false)
      for (const [i, panel] of panels.entries()) {
        eye.position.setFromMatrixPosition(panel.matrixWorld)
        eye.quaternion.setFromRotationMatrix(panel.matrixWorld)
        const distance = eye.position.length()
        eye.near = panelLens.near * distance
        eye.far = panelLens.far * distance
        eye.updateProjectionMatrix()
        atlas.viewport.set((i % cols) * tile, Math.floor(i / cols) * tile, tile, tile)
        renderer.setRenderTarget(atlas)
        renderer.render(scene, eye)
      }
      dirty = false
    } finally {
      for (const [o, m] of replaced) o.material = m
      for (const [o, mask] of hidden) o.layers.mask = mask
      scene.background = background
      renderer.shadowMap.enabled = shadows
      renderer.autoClear = auto
      renderer.setRenderTarget(saved)
    }
  }
  function prepare(enabled: boolean, interactive: boolean, index: number) {
    if (index === 0) lens.set(0, 0, 0, 0)
    if (!enabled) {
      tiles.w = -1
      return
    }
    if (index === 0) {
      scene.updateMatrixWorld()
      const casters: T.Mesh[] = [],
        panels: T.RectAreaLight[] = []
      scene.traverseVisible((o) => {
        if (o instanceof T.RectAreaLight) {
          if (o !== previousLights[panels.length]) dirty = true
          record(o, true)
          panels.push(o)
        } else if (
          isMesh(o) &&
          o.castShadow &&
          (Array.isArray(o.material) ? o.material.some(solid) : solid(o.material))
        ) {
          if (o !== previous[casters.length]) dirty = true
          const last = shapes.get(o),
            next = shape(o)
          if (
            !last ||
            last.material !== next.material ||
            last.geometry !== next.geometry ||
            last.positionVersion !== next.positionVersion ||
            last.indexVersion !== next.indexVersion ||
            last.instances !== next.instances ||
            last.first !== next.first ||
            last.count !== next.count
          ) {
            dirty = true
            shapes.set(o, next)
          }
          record(o, !interactive || renderer.shadowMap.needsUpdate)
          casters.push(o)
        }
      })
      if (panels.length !== previousLights.length || casters.length !== previous.length) dirty = true
      if (dirty && panels.length) capture(panels, casters)
      previous = casters
      previousLights = panels
    }
    tiles.w = previousLights.length ? (index * 0.618034) % 1 : -1
  }
  // Keep material callbacks local to the current renderer and draw. Warm-up,
  // batching and the editor share the original material objects.
  function bind(material: T.Material) {
    const compile = material.onBeforeCompile,
      key = material.customProgramCacheKey
    const cached = hooks.get(material)
    if (cached && compile === cached.compile && key === cached.key) return cached
    const id = material.customProgramCacheKey() + '-panel-shadow-1'
    const binding: Binding = {
      material,
      compile,
      key,
      program: () => id,
      lit(shader, r) {
        compile.call(this, shader, r)
        Object.assign(shader.uniforms, uniforms)
        shader.fragmentShader = panelFragment(shader.fragmentShader)
      },
    }
    hooks.set(material, binding)
    return binding
  }
  function shade<V>(root: T.Object3D, draw: () => V) {
    const bindings = new Set<Binding>()
    function visit(m: T.Material) {
      if (isStandard(m)) bindings.add(bind(m))
    }
    root.traverseVisible((o) => {
      if (!isMesh(o)) return
      if (Array.isArray(o.material)) o.material.forEach(visit)
      else visit(o.material)
    })
    try {
      for (const b of bindings) {
        b.material.onBeforeCompile = b.lit
        b.material.customProgramCacheKey = b.program
      }
      return draw()
    } finally {
      for (const b of bindings) {
        b.material.onBeforeCompile = b.compile
        b.material.customProgramCacheKey = b.key
      }
    }
  }
  function reflect(
    projection: T.Matrix4,
    width: number,
    height: number,
    draw: (target: T.WebGLRenderTarget) => void,
  ) {
    local.setSize(Math.ceil(width / 2), Math.ceil(height / 2))
    draw(local)
    const p = projection.elements
    lens.set(0.5 * p[0], 0.5 * p[5], 0.5 - 0.5 * p[8], 0.5 - 0.5 * p[9])
  }
  return {
    shade,
    prepare,
    reflect,
    dispose() {
      local.dispose()
      atlas.dispose()
      depth.dispose()
      skip.dispose()
      for (const m of masks.values()) m.dispose()
      masks.clear()
      previous = []
      previousLights = []
    },
  }
}
