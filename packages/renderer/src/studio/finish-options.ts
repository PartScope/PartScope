import type { MeshStandardMaterial, Object3D, Material, Mesh } from 'three'
import type { FinishMaterials, StageMesh } from './types.ts'
import { isMesh } from '../objects.ts'
// Preserve the source GLB's normal, metal/roughness, decal, occlusion and
// coating textures. Variants are sRGB factors applied to PBR materials.
import { isStandard } from './surface.ts'
function patch(m: MeshStandardMaterial, entry: FinishMaterials[string]) {
  if (entry.color) m.color.set(entry.color)
  if (Number.isFinite(entry.metalness)) m.metalness = entry.metalness!
  if (Number.isFinite(entry.roughness)) m.roughness = entry.roughness!
}
const change = (spec: FinishMaterials | null | undefined, m: Material) =>
  isStandard(m) && spec && Object.hasOwn(spec, m.name) ? spec[m.name] : null

// A viewer owns one set of materials. Keep both lit and selected states
// in sync even while a mesh is hidden or shown in clay.
export function surfaceOptions(records: Pick<StageMesh, 'original' | 'highlight'>[]) {
  const original = new Map<
    MeshStandardMaterial,
    Pick<MeshStandardMaterial, 'color' | 'metalness' | 'roughness'>
  >()
  function restore() {
    for (const [m, base] of original) {
      m.color.copy(base.color)
      m.metalness = base.metalness
      m.roughness = base.roughness
    }
    original.clear()
  }
  return (spec?: FinishMaterials | null) => {
    restore()
    if (!spec || !Object.keys(spec).length) return
    for (const row of records) {
      for (const m of [row.original, row.highlight].flat()) {
        const entry = change(spec, m)
        if (!isStandard(m) || !entry || original.has(m)) continue
        original.set(m, { color: m.color.clone(), metalness: m.metalness, roughness: m.roughness })
        patch(m, entry)
      }
    }
  }
}

// Assembly instances often share a GLB. Detach only the selected surfaces,
// then restore the cached model before it is reused. Dispose no shared maps.
export function instanceOptions(root: Object3D, spec?: FinishMaterials | null) {
  const clones = new Map<Material, Material>(),
    undo: [Mesh, Material | Material[]][] = []
  const convert = (m: Material) => {
    const entry = change(spec, m)
    if (!entry || !isStandard(m)) return m
    if (!clones.has(m)) {
      const alt = m.clone()
      alt.onBeforeCompile = m.onBeforeCompile
      alt.customProgramCacheKey = m.customProgramCacheKey
      patch(alt, entry)
      clones.set(m, alt)
    }
    return clones.get(m)!
  }
  root.traverse((o) => {
    if (!isMesh(o)) return
    const old = o.material
    const next = Array.isArray(old) ? old.map(convert) : convert(old)
    if (next === old || (Array.isArray(old) && Array.isArray(next) && old.every((v, i) => v === next[i])))
      return
    undo.push([o, old])
    o.material = next
  })
  return () => {
    for (const [o, m] of undo) o.material = m
    for (const m of clones.values()) m.dispose()
    undo.length = 0
    clones.clear()
  }
}
