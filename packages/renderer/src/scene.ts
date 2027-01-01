import type {
  RecipePin,
  RecipePaint,
  RecipeOptions,
  RecipeSettings,
  OpticsStudy,
  ReliefMaps,
} from './recipes/types.ts'
import type { HardwareProduct } from '@partscope/fit/types'
import type { Group, MeshStandardMaterial } from 'three'
import { surfaceLibrary } from './studio/surface.ts'
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// Local millimetre coordinates for CPU, GPU and fan recipes.
export function geometry(
  product: HardwareProduct,
  ready: () => void,
  options: RecipeOptions = {},
  { buildComponent, sizes }: typeof import('./recipes/index.ts'),
) {
  const id = product.id,
    group = new T.Group(),
    parts: Group[] = [],
    pins: RecipePin[] = [],
    meshes: T.Mesh[] = [],
    mats = new Map<string, MeshStandardMaterial>(),
    textures: T.Texture[] = []
  const dims = product.size || (Object.hasOwn(sizes, id) ? sizes[id as keyof typeof sizes] : sizes.cpu)
  const [W, H] = dims
  let disposed = false
  const settings: RecipeSettings = {}
  const loader = new T.TextureLoader()
  const load = (src: string) => {
    const t = options.images?.[src]
      ? new T.CanvasTexture(options.images[src])
      : loader.load(product.recipe?.textures?.[src] || globalThis.window?.PS_ASSETS?.[src] || src, () => {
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
  let currentOptics: { study?: OpticsStudy; maps: ReliefMaps; ctl: AbortController } | null = null
  function clearOptics() {
    if (!currentOptics) return
    const { ctl, maps } = currentOptics
    currentOptics = null
    ctl.abort()
    surfaces.setRelief()
    for (const t of [maps.front, maps.back])
      if (t) {
        t.dispose()
        if (typeof ImageBitmap !== 'undefined' && t.image instanceof ImageBitmap) t.image.close()
      }
  }
  function refreshOptics(study: OpticsStudy | undefined) {
    if (!measured || disposed || currentOptics?.study === study) return
    const previous = currentOptics
    clearOptics()
    if (previous) ready()
    const patterns = study?.surfaces
    if (!patterns?.length) return
    const [, , width, height] = patterns[0]!.domainMm
    if (!(width > 0 && height > 0)) return
    const maps: ReliefMaps = { width, height },
      ctl = new AbortController()
    const { signal } = ctl
    currentOptics = { study, maps, ctl }
    async function loadSide({ side, url }: NonNullable<OpticsStudy['surfaces']>[number]) {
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
      loadSide(pattern).catch((error: unknown) => {
        if (!signal.aborted)
          console.warn('PartScope PCB', error instanceof Error ? error.message : String(error))
      })
  }
  function mat(c: RecipePaint) {
    if (typeof c !== 'string') return c
    if (!mats.has(c)) mats.set(c, new T.MeshStandardMaterial({ color: c, roughness: 0.56, metalness: 0.26 }))
    return mats.get(c)!
  }
  function part(name: string, lift: number, dx = 0, dy = 0) {
    const g = new T.Group()
    g.name = name
    g.userData = { lift, dx, dy }
    group.add(g)
    parts.push(g)
    return g
  }
  function add<G extends T.BufferGeometry, M extends T.Material>(
    p: T.Group,
    g: G,
    m: M,
    x: number,
    y: number,
    z: number,
  ): T.Mesh<G, M>
  function add(
    p: T.Group,
    g: T.BufferGeometry,
    m: RecipePaint | RecipePaint[],
    x: number,
    y: number,
    z: number,
  ): T.Mesh
  function add(
    p: Group,
    geo: T.BufferGeometry,
    m: RecipePaint | RecipePaint[],
    x: number,
    y: number,
    z: number,
  ) {
    const mesh = new T.Mesh(geo, Array.isArray(m) ? m.map(mat) : mat(m))
    mesh.position.set(x - W / 2, H / 2 - y, z)
    p.add(mesh)
    meshes.push(mesh)
    return mesh
  }
  function block(
    p: T.Group,
    x: number,
    y: number,
    w: number,
    h: number,
    z: number,
    d: number,
    c: RecipePaint | RecipePaint[],
    r = 0,
  ) {
    return add(
      p,
      r ? new RoundedBoxGeometry(w, h, d, 1, Math.min(r, d * 0.48)) : new T.BoxGeometry(w, h, d),
      c,
      x + w / 2,
      y + h / 2,
      z + d / 2,
    )
  }
  function pin(p: T.Group, x: number, y: number, z: number, side: number, dy: number) {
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
    const map = new Map<T.Material | T.Material[], T.Mesh[]>()
    for (const mesh of p.children) {
      if (!(mesh instanceof T.Mesh) || mesh instanceof T.InstancedMesh) continue
      if (mesh.geometry.type !== 'BoxGeometry') continue
      if (!map.has(mesh.material)) map.set(mesh.material, [])
      map.get(mesh.material)!.push(mesh)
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
      const materials: Set<T.Material> = new Set(),
        geometries: Set<T.BufferGeometry> = new Set()
      for (const o of meshes) {
        if (o instanceof T.InstancedMesh) o.dispose()
        geometries.add(o.geometry)
        const material: T.Material | T.Material[] = o.material
        for (const m of Array.isArray(material) ? material : [material]) materials.add(m)
      }
      geometries.forEach((g) => g.dispose())
      materials.forEach((m) => m.dispose())
    },
  }
}
