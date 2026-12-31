import { legacyRoles } from './display-roles.ts'
import { assemblyLight } from './assemblyLight.js'
import { nativeLights } from './skillLight.js'
import { caseGlass, caseWindow, glbFinish, packageFinish } from './surface.js'
import { illuminateCover, guides, xtremeGuide } from './panelLight.js'

// The catalog and the assembly bench must interpret a package identically.
// Resolve primitive roles on the original glTF, before any transform-only
// copies are made for a second DIMM or fan.
export function boardOptics(data) {
  const isUnify = data.id === 'unify-x' || data.sku === 'MEG X870E UNIFY-X MAX'
  const isXtreme = data.id === 'z890-xtreme' || data.sku === 'Z890 AORUS XTREME AI TOP'
  const exhibit = isUnify || isXtreme
  return { isUnify, isXtreme, exhibit }
}

export function productOptics({ data, surfaces, gltf, parts, aniso, m2Edge = false, spill }) {
  const { isUnify, isXtreme, exhibit } = boardOptics(data)
  const bound = assemblyLight(),
    lenses = exhibit ? guides() : null,
    storageLens = isXtreme ? guides() : null,
    mirrorLens = isXtreme ? guides() : null
  const native = nativeLights()
  const emitterMaterials = new Set()
  const inks = new Map((data.print?.sheets || []).filter((s) => s.model).map((s) => [s.model, s]))
  native.reset(data)
  bound.reset(data.lighting)
  const mainLayer = lenses
  const known = Object.hasOwn(legacyRoles, data.assetId) ? legacyRoles[data.assetId] : null
  const finish = isXtreme ? 'prism' : 'gold'
  const zones = (data.skill?.lighting?.zones || []).map((z) => z.id)
  function bind(o, owner, stockModel) {
    const note = (key, u = 0.5) => spill?.push({ mesh: o, key, u })
    const roles = data.finishes?.[stockModel]
    let windowPane = false
    if (data.skill) {
      const customize = (m) => {
        const surface = native.surface(o, packageFinish(surfaces, m), owner, aniso)
        if (surface !== m) emitterMaterials.add(m)
        if (data.skill.category === 'chassis') {
          if (caseWindow(surface, o)) windowPane = true
          else caseGlass(surface)
        }
        if (spill && zones.length) {
          const zone = zones.indexOf(surface.userData?.partscopeLight)
          if (surface.userData?.partscopeDiffuser || (zone >= 0 && data.skill.lighting?.strips))
            note('device')
          else if (zone >= 0) note('device', zone / Math.max(1, zones.length - 1))
        }
        if (surface.userData?.partscopeMark === 'sample') {
          surface.opacity = surface.userData.partscopeOpacity ?? 1
          surface.depthWrite = false
        }
        return surface
      }
      o.material = Array.isArray(o.material) ? o.material.map(customize) : customize(o.material)
    } else if (exhibit || roles || data.atlas) {
      const primitive = o.userData.ioPrimitive ?? gltf.parser.associations.get(o)?.primitives ?? 0
      const assign = (m, i = 0) => {
        const index = gltf.parser.associations.get(m)?.materials
        if (known?.[index] && known.length === gltf.parser.json.materials?.length) m.name = known[index]
        for (const key of ['map', 'normalMap', 'roughnessMap', 'aoMap', 'metalnessMap']) {
          const t = m[key]
          if (t && t.anisotropy < aniso) {
            t.anisotropy = aniso
            t.needsUpdate = true
          }
        }
        const role =
          data.lighting?.profile === 'sl-inf' && owner === 'hub' ? 'radialHub' : roles?.[primitive + i]
        const result = glbFinish(surfaces, m, owner, role, exhibit, inks.get(stockModel), !!m2Edge)
        const lit = bound.bind(result, owner, primitive + i, stockModel)
        if (result !== lit) {
          emitterMaterials.add(result)
          if (spill) {
            const b = data.lighting?.surfaces?.find((x) => x.part === owner && x.primitive === primitive + i)
            if (b) note(b.group)
          }
        }
        return lit
      }
      o.material = Array.isArray(o.material) ? o.material.map(assign) : assign(o.material)
    }
    if (isUnify && owner === 'IO_ARMOR' && parts.has(owner)) {
      const convert = (m) => {
        emitterMaterials.add(m)
        return illuminateCover(m, parts.get(owner).center, lenses)
      }
      o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material)
    }
    if (isXtreme && parts.has(owner)) {
      const lenses = owner === 'DDR_SHROUD' ? mainLayer : owner === 'IO_ARMOR' ? mirrorLens : storageLens
      const convert = (m) => {
        if (m.name === 'windFabric') {
          m.alphaToCoverage = true
          m.alphaTest = 0.33
        }
        if (m.transparent) m.depthWrite = false
        if (
          !m.name.startsWith('prism') &&
          !(
            m.emissiveMap &&
            m.emissiveIntensity > 0 &&
            ['IO_ARMOR', 'M2A_COOLER', 'DDR_SHROUD'].includes(owner)
          )
        ) {
          const lit = xtremeGuide(m, parts.get(owner), lenses)
          if (lit !== m) emitterMaterials.add(m)
          return lit
        }
        if (!lenses.emitters.some((e) => e.m === m))
          lenses.emitters.push({
            m,
            native: true,
            texture: m.emissiveMap,
            base: m.emissive.clone(),
            watts: m.emissiveIntensity,
          })
        return m
      }
      o.material = Array.isArray(o.material) ? o.material.map(convert) : convert(o.material)
    }
    if (exhibit && spill) {
      for (const material of [].concat(o.material)) {
        if (mainLayer.emitters.some((e) => e.m === material)) note(isXtreme ? 'dimm' : 'io')
        if (storageLens?.emitters.some((e) => e.m === material)) note('storage')
        if (mirrorLens?.emitters.some((e) => e.m === material)) note('io')
      }
    }
    o.castShadow = !windowPane && !o.material?.transmission && !(isXtreme && o.material?.transparent)
    o.receiveShadow = true
  }
  function prime(enabled, recipe = finish) {
    for (const layer of [lenses, storageLens, mirrorLens]) layer?.update(enabled, recipe, true)
  }
  function update(enabled, rig, recipe = finish) {
    if (exhibit) {
      lenses.update(enabled, recipe, false, rig, isXtreme ? 'dimm' : 'io')
      storageLens?.update(enabled, recipe, false, rig, 'storage')
      mirrorLens?.update(enabled, recipe, false, rig, 'io')
    } else {
      bound.update(enabled, rig)
      native.update(enabled, rig)
    }
  }
  function dispose() {
    for (const material of emitterMaterials) material.dispose()
    emitterMaterials.clear()
    native.reset()
    bound.reset()
    for (const layer of [lenses, storageLens, mirrorLens]) if (layer) layer.emitters.length = 0
  }
  return {
    bind,
    prime,
    update,
    dispose,
    get linked() {
      return (
        native.linked ||
        bound.linked ||
        [lenses, storageLens, mirrorLens].some((layer) => layer?.emitters.length)
      )
    },
  }
}
