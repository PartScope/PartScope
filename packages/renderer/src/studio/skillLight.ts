import type { LedProfile, StudioRig } from './types.ts'
import type { ModelData } from '@partscope/fit/types'
import type { MeshStandardMaterial, Object3D, Color } from 'three'
import { lightRuns, stripSurface } from './stripLight.ts'
import { bindGuide } from './volumeLight.ts'
// A zone is one editable simulation channel. Several surfaces (package,
// diffuser and exit window) keep their own native colour and flux.
export function lampProfile(model: ModelData | undefined, atlas: Record<string, LedProfile>) {
  const layout = model?.skill?.lighting
  const zones = layout?.zones || []
  if (!layout || !zones.length) return
  const id = 'skill-' + model.id
  if (atlas[id]?.layoutRef === layout) return id
  const runs = lightRuns(layout)
  const count = runs?.total ?? zones.length
  atlas[id] = {
    layoutRef: layout,
    controller: runs && layout.controller,
    lengths: runs && layout.strips?.map((line) => line.count),
    location: layout.location || '灯光模拟',
    groups: [
      {
        id: 'device',
        name: (runs && layout.groupName) || '灯光分区',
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
    summary: (runs && layout.summary) || count + ' 个可调分区',
    notes: layout.notes,
  }
  return id
}
export function nativeLights() {
  type Entry = {
    updateGuide?: (on: boolean, rig: StudioRig) => void
    static?: boolean
    watts?: number
    base?: Color
    index?: number
  }
  const entries = new Map<MeshStandardMaterial, Entry>(),
    channels = new Map<string, number>()
  let enabled: undefined | boolean, serial: number | undefined, runs: ReturnType<typeof lightRuns>
  function reset(model?: ModelData) {
    runs = lightRuns(model?.skill?.lighting)
    entries.clear()
    channels.clear()
    enabled = serial = undefined
    for (const [i, z] of (model?.skill?.lighting?.zones || []).entries()) channels.set(z.id, i)
  }
  function bind(material: MeshStandardMaterial, anisotropy: number) {
    for (const k of ['map', 'normalMap', 'metalnessMap', 'roughnessMap', 'aoMap', 'emissiveMap'] as const) {
      const t = material[k]
      if (t && t.anisotropy < anisotropy) {
        t.anisotropy = anisotropy
        t.needsUpdate = true
      }
    }
    const zone = String(material.userData?.partscopeLight ?? '')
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
  function surface(mesh: Object3D, material: MeshStandardMaterial, owner: string, anisotropy: number) {
    const run = runs?.parts.get(owner)
    if (
      run &&
      channels.has(material.userData?.partscopeLight) &&
      material.emissive?.getHex() &&
      material.emissiveIntensity
    ) {
      const strip = stripSurface(mesh, material, run)
      entries.set(strip.material, strip)
      return strip.material
    }
    bind(material, anisotropy)
    return material
  }
  function update(on: boolean, rig: StudioRig) {
    if (on === enabled && rig.serial === serial) return
    enabled = on
    serial = rig.serial
    for (const [m, v] of entries) {
      if (v.updateGuide) {
        v.updateGuide(on, rig)
        continue
      }
      m.emissiveIntensity = on ? (v.watts ?? 0) : 0
      if (on && !v.static && v.index != null)
        rig.sample(m.emissive, 'device', v.index / Math.max(1, channels.size - 1), v.base, v.index)
    }
  }
  return {
    reset,
    bind,
    surface,
    update,
    get linked() {
      return channels.size > 0 && Array.from(entries.values()).some((v) => !v.static)
    },
  }
}
