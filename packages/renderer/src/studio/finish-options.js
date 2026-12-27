// Preserve the source GLB's normal, metal/roughness, decal, occlusion and
// coating textures. Variants are sRGB factors applied to PBR materials.
function patch(m, entry) {
  if (entry.color) m.color.set(entry.color)
  if (Number.isFinite(entry.metalness)) m.metalness = entry.metalness
  if (Number.isFinite(entry.roughness)) m.roughness = entry.roughness
}
const change = (spec, m) =>
  m?.isMeshStandardMaterial && spec && Object.hasOwn(spec, m.name) ? spec[m.name] : null

// A viewer owns one set of materials. Keep both lit and selected states
// in sync even while a mesh is hidden or shown in clay.
export function surfaceOptions(records) {
  const original = new Map()
  function restore() {
    for (const [m, base] of original) {
      m.color.copy(base.color)
      m.metalness = base.metalness
      m.roughness = base.roughness
    }
    original.clear()
  }
  return (spec) => {
    restore()
    if (!spec || !Object.keys(spec).length) return
    for (const row of records) {
      for (const m of [row.original, row.highlight].flat()) {
        const entry = change(spec, m)
        if (!entry || original.has(m)) continue
        original.set(m, { color: m.color.clone(), metalness: m.metalness, roughness: m.roughness })
        patch(m, entry)
      }
    }
  }
}

// Assembly instances often share a GLB. Detach only the selected surfaces,
// then restore the cached model before it is reused. Dispose no shared maps.
export function instanceOptions(root, spec) {
  const clones = new Map(),
    undo = []
  const convert = (m) => {
    const entry = change(spec, m)
    if (!entry) return m
    if (!clones.has(m)) {
      const alt = m.clone()
      alt.onBeforeCompile = m.onBeforeCompile
      alt.customProgramCacheKey = m.customProgramCacheKey
      patch(alt, entry)
      clones.set(m, alt)
    }
    return clones.get(m)
  }
  root.traverse((o) => {
    if (!o.isMesh) return
    const old = o.material
    const next = Array.isArray(old) ? old.map(convert) : convert(old)
    if (next === old || (Array.isArray(old) && old.every((v, i) => v === next[i]))) return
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
