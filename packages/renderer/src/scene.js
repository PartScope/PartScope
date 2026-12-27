import { surfaceLibrary } from './studio/surface.js'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Local millimetre coordinates for CPU, GPU and fan recipes.
export function geometry(product, ready, options = {}, { buildComponent, sizes } = {}) {
  const id = product.id,
    group = new T.Group(),
    parts = [],
    pins = [],
    meshes = [],
    mats = new Map(),
    textures = []
  const dims = product.size || sizes[id] || sizes.cpu
  const [W, H] = dims
  let disposed = false
  const settings = {}
  const loader = new T.TextureLoader()
  const load = (src) => {
    const t = options.images?.[src]
      ? new T.CanvasTexture(options.images[src])
      : loader.load(product.recipe?.textures?.[src] || globalThis.window?.PS_ASSETS?.[src], () => {
          if (!disposed) ready()
        })
    t.colorSpace = T.SRGBColorSpace
    t.anisotropy = 8
    textures.push(t)
    return t
  }
  const measured =
    product.kind === 'gpu' && !options.workshop && (product.optics || import.meta.env?.MODE === 'studio')
  const surfaces = surfaceLibrary(1, measured ? {} : null),
    finish = surfaces.finish
  let currentOptics
  function clearOptics() {
    if (!currentOptics) return
    const { ctl, maps } = currentOptics
    currentOptics = null
    ctl.abort()
    surfaces.setRelief()
    for (const t of [maps.front, maps.back])
      if (t) {
        t.dispose()
        t.image?.close?.()
      }
  }
  function refreshOptics(study) {
    if (!measured || disposed || currentOptics?.study === study) return
    const previous = currentOptics
    clearOptics()
    if (previous) ready()
    const patterns = study?.surfaces
    if (!patterns?.length) return
    const [, , width, height] = patterns[0].domainMm
    if (!(width > 0 && height > 0)) return
    const maps = { width, height },
      ctl = new AbortController()
    const { signal } = ctl
    currentOptics = { study, maps, ctl }
    async function loadSide({ side, url }) {
      if (side !== 'front' && side !== 'back') return
      const response = await fetch(options.base ? new URL(url, options.base) : url, { signal })
      if (!response.ok) throw Error('PCB ' + side + ' · ' + response.status)
      const data = await response.blob()
      if (signal.aborted) return
      // Control channels are linear byte measurements. No browser colour conversion.
      const image = await createImageBitmap(data, {
        imageOrientation: 'none',
        colorSpaceConversion: 'none',
        premultiplyAlpha: 'none',
      })
      if (signal.aborted || maps[side]) {
        image.close()
        return
      }
      const map = new T.Texture(image)
      map.colorSpace = T.NoColorSpace
      map.flipY = false
      map.anisotropy = 4
      map.name = 'PCB · ' + side
      map.needsUpdate = true
      maps[side] = map
      surfaces.setRelief(maps)
      ready()
    }
    for (const pattern of patterns)
      loadSide(pattern).catch((error) => {
        if (!signal.aborted) console.warn('PartScope PCB', error.message)
      })
  }
  function mat(c) {
    if (typeof c !== 'string') return c
    if (!mats.has(c)) mats.set(c, new T.MeshStandardMaterial({ color: c, roughness: 0.56, metalness: 0.26 }))
    return mats.get(c)
  }
  function part(name, lift, dx = 0, dy = 0) {
    const g = new T.Group()
    g.name = name
    g.userData = { lift, dx, dy }
    group.add(g)
    parts.push(g)
    return g
  }
  function add(p, geo, m, x, y, z) {
    const mesh = new T.Mesh(geo, Array.isArray(m) ? m.map(mat) : mat(m))
    mesh.position.set(x - W / 2, H / 2 - y, z)
    p.add(mesh)
    meshes.push(mesh)
    return mesh
  }
  function block(p, x, y, w, h, z, d, c, r = 0) {
    return add(
      p,
      r ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, d * 0.48)) : new T.BoxGeometry(w, h, d),
      c,
      x + w / 2,
      y + h / 2,
      z + d / 2,
    )
  }
  function pin(p, x, y, z, side, dy) {
    pins.push({ p, pos: new T.Vector3(x - W / 2, H / 2 - y, z), side, dy })
  }
  const pcb = part('base', 0)
  buildComponent({
    finish,
    id,
    product,
    W,
    H,
    add,
    part,
    block,
    pcb,
    pin,
    pins,
    meshes,
    textures,
    settings,
    load,
    options,
  })
  // Merge repeated PCB details per material to bound draw calls.
  for (const p of parts) {
    const map = new Map()
    for (const mesh of p.children) {
      if (!mesh.isMesh || mesh.isInstancedMesh) continue
      if (mesh.geometry.type !== 'BoxGeometry') continue
      if (!map.has(mesh.material)) map.set(mesh.material, [])
      map.get(mesh.material).push(mesh)
    }
    for (const [m, objs] of map)
      if (objs.length > 5) {
        const merged = mergeGeometries(
          objs.map((o) => {
            o.updateMatrix()
            return o.geometry.applyMatrix4(o.matrix)
          }),
        )
        objs.forEach((o) => {
          p.remove(o)
          o.geometry.dispose()
        })
        add(p, merged, m, W / 2, H / 2, 0)
      }
  }
  refreshOptics(product.optics)
  return {
    group,
    parts,
    pins,
    W,
    H,
    settings,
    refreshOptics,
    dispose() {
      disposed = true
      clearOptics()
      surfaces.dispose()
      textures.forEach((t) => t.dispose())
      const materials = new Set(),
        geometries = new Set()
      for (const o of meshes) {
        if (o.isInstancedMesh) o.dispose()
        geometries.add(o.geometry)
        ;[o.material].flat().forEach((m) => materials.add(m))
      }
      geometries.forEach((g) => g.dispose())
      materials.forEach((m) => m.dispose())
    },
  }
}
