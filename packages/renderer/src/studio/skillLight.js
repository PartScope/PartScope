import { bindGuide } from './volumeLight.js'
// A zone is one editable simulation channel. Several surfaces (package,
// diffuser and exit window) keep their own native colour and flux.
export function lampProfile(model, atlas) {
  const layout = model?.skill?.lighting
  const zones = layout?.zones || []
  if (!zones.length) return
  const id = 'skill-' + model.id
  const count = zones.length
  if ((atlas[id]?.groups[0].count ?? (atlas[id] ? 1 : 0)) === count && atlas[id].notes === layout.notes)
    return id
  atlas[id] = {
    location: layout.location || '灯光模拟',
    groups: [
      {
        id: 'device',
        name: '灯光分区',
        count: count > 1 ? count : null,
        layout: layout.shape === 'ring' ? 'ring' : 'line',
      },
    ],
    inks: layout.inks || ['#ffe4b1', '#e9ac5e'],
    packages: null,
    positions: null,
    controls: null,
    sources: layout.sources || [],
    basis: layout.basis || 'window',
    summary: count + ' 个可调分区',
    notes: layout.notes,
  }
  return id
}
export function nativeLights() {
  const entries = new Map(),
    channels = new Map()
  let enabled, serial
  function reset(model) {
    entries.clear()
    channels.clear()
    enabled = serial = undefined
    for (const [i, z] of (model?.skill?.lighting?.zones || []).entries()) channels.set(z.id, i)
  }
  function bind(material, anisotropy) {
    for (const k of ['map', 'normalMap', 'metalnessMap', 'roughnessMap', 'aoMap', 'emissiveMap']) {
      const t = material[k]
      if (t && t.anisotropy < anisotropy) {
        t.anisotropy = anisotropy
        t.needsUpdate = true
      }
    }
    const zone = material.userData?.partscopeLight
    if (
      !material.emissive ||
      !material.emissiveIntensity ||
      !material.emissive.getHex() ||
      entries.has(material)
    )
      return
    if (material.userData?.partscopeDiffuser) {
      const updateGuide = bindGuide(material, channels)
      // An older or incomplete optical definition keeps the native colour.
      entries.set(material, { updateGuide, static: !updateGuide, watts: material.emissiveIntensity })
    } else if (!channels.size || channels.has(zone))
      entries.set(material, {
        index: channels.get(zone) || 0,
        base: material.emissive.clone(),
        watts: material.emissiveIntensity,
      })
  }
  function update(on, rig) {
    if (on === enabled && rig.serial === serial) return
    enabled = on
    serial = rig.serial
    for (const [m, v] of entries) {
      if (v.updateGuide) {
        v.updateGuide(on, rig)
        continue
      }
      m.emissiveIntensity = on ? v.watts : 0
      if (on && !v.static)
        rig.sample(m.emissive, 'device', v.index / Math.max(1, channels.size - 1), v.base, v.index)
    }
  }
  return {
    reset,
    bind,
    update,
    get linked() {
      return channels.size > 0 && Array.from(entries.values()).some((v) => !v.static)
    },
  }
}
