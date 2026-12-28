import * as T from 'three'

// During continuous motion keep the physical transmission shader, including
// the original optical/light-guide callback. The resolved linear opaque frame
// is already the input we need. Capture it before the first lens instead of
// re-submitting every opaque mesh to a second multisampled framebuffer.
// Unusual glass (maps, two-sided shells, dispersion) uses the native pass.
function compatible(m) {
  return (
    m.isMeshPhysicalMaterial &&
    m.side === T.FrontSide &&
    !m.transparent &&
    m.depthWrite &&
    !m.dispersion &&
    !m.transmissionMap &&
    !m.thicknessMap &&
    !m.alphaTest &&
    m.opacity === 1
  )
}
export function motionLenses(renderer) {
  const copy = new T.WebGLRenderTarget(1, 1, {
    type: T.HalfFloatType,
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: T.LinearMipmapLinearFilter,
  })
  const size = new T.Vector2()
  const variants = new Map()
  const leaves = []
  let copied = false,
    target
  function clear() {
    leaves.length = 0
  }
  function release(event) {
    const src = event.target
    src.removeEventListener('dispose', release)
    variants.get(src)?.dispose()
    variants.delete(src)
  }
  function variant(src) {
    if (variants.has(src)) return variants.get(src)
    const m = src.clone()
    m.transmission = 0
    m.defines = { ...m.defines, USE_TRANSMISSION: 1, PARTSCOPE_RESOLVED: 1 }
    m.transparent = true
    m.blending = T.NoBlending
    m.customProgramCacheKey = () => src.customProgramCacheKey() + '-assembly-resolve-v1'
    m.onBeforeCompile = (shader, r) => {
      src.onBeforeCompile(shader, r)
      const u = shader.uniforms
      u.transmissionSamplerMap.value = copy.texture
      u.transmissionSamplerSize.value = size
      u.transmission.value = src.transmission
      u.thickness.value = src.thickness
      u.attenuationDistance.value = src.attenuationDistance
      u.attenuationColor.value = src.attenuationColor
    }
    src.addEventListener('dispose', release)
    variants.set(src, m)
    return m
  }
  function capture() {
    if (copied) return
    copied = true
    if (copy.width !== target.width || copy.height !== target.height) {
      copy.setSize(target.width, target.height)
      size.set(target.width, target.height)
      renderer.initRenderTarget(copy)
    }
    renderer.copyTextureToTexture(target.texture, copy.texture)
    renderer.setRenderTarget(target)
  }
  return {
    // Warm new programs alongside each streamed product. A first pointer
    // movement must not synchronously compile the lens shader variants.
    warm(group, compile) {
      const staging = new T.Group()
      const seen = new Set()
      group.traverse((node) => {
        const src = node.material
        if (!node.isMesh || !src?.transmission || !compatible(src) || seen.has(src)) return
        seen.add(src)
        staging.add(new T.Mesh(node.geometry, variant(src)))
      })
      if (staging.children.length) return compile(staging)
    },
    install(world) {
      clear()
      let ok = true
      world.traverseVisible((node) => {
        if (!ok || !node.isMesh) return
        if (Array.isArray(node.material)) {
          if (node.material.some((m) => m.transmission > 0)) ok = false
          return
        }
        const src = node.material
        if (!src?.transmission) return
        if (!compatible(src) || node.onBeforeRender !== T.Object3D.prototype.onBeforeRender) {
          ok = false
          return
        }
        leaves.push({ node, src, order: node.renderOrder, before: node.onBeforeRender })
      })
      if (!ok) leaves.length = 0
    },
    // Only the resolved transmission copy needs a single-sample surface.
    get needsResolvedColor() {
      return leaves.length > 0
    },
    draw(scene, camera, surface) {
      if (!leaves.length || surface.samples) {
        renderer.render(scene, camera)
        return
      }
      target = surface
      copied = false
      try {
        for (const { node, src } of leaves) {
          const m = variant(src)
          m.emissive.copy(src.emissive)
          m.emissiveIntensity = src.emissiveIntensity
          m.color.copy(src.color)
          node.material = m
          node.renderOrder = -100000
          node.onBeforeRender = capture
        }
        renderer.render(scene, camera)
      } finally {
        for (const { node, src, order, before } of leaves) {
          node.material = src
          node.renderOrder = order
          node.onBeforeRender = before
        }
        target = null
      }
    },
    clear,
    dispose() {
      clear()
      for (const src of variants.keys()) release({ target: src })
      copy.dispose()
    },
  }
}
