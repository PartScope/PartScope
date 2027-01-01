import type { StudioRig } from './types.ts'
import type { MeshStandardMaterial } from 'three'
import { Color } from 'three'

// A guide has one closed shell and one physical length coordinate. Every face
// samples the same centres, including bevels and the returns at the ends.
// The neutral map carries local attenuation, never the colour of an RGB zone.
// This is a diffusion approximation in linear light, not a measured BSDF.
interface GuideSpec {
  zones: string[]
  centers: number[]
  sigma: number
  colors?: string[]
}
export function guideLayout(spec: GuideSpec | undefined, channels: ReadonlyMap<string, number>) {
  if (!spec || !Array.isArray(spec.zones) || !Array.isArray(spec.centers)) return
  const { zones, centers, sigma, colors } = spec,
    n = zones.length
  if (!n || n > 48 || centers.length !== n || new Set(zones).size !== n) return
  if (!zones.every((z) => typeof z === 'string' && channels.has(z))) return
  if (!centers.every((u, i) => Number.isFinite(u) && u >= 0 && u <= 1 && (!i || u > centers[i - 1]!))) return
  if (!Number.isFinite(sigma) || sigma <= 0.0001 || sigma > 1) return
  if (
    colors != null &&
    (!Array.isArray(colors) || colors.length !== n || !colors.every((c) => /^#[0-9a-f]{6}$/i.test(c)))
  )
    return
  return { sigma, centers: new Float32Array(centers), indices: zones.map((z) => channels.get(z)!), colors }
}

export function bindGuide(material: MeshStandardMaterial, channels: ReadonlyMap<string, number>) {
  const spec = guideLayout(material.userData?.partscopeDiffuser, channels)
  if (!spec || !material.isMeshStandardMaterial || !material.emissiveMap) return
  const { sigma, centers, indices } = spec,
    n = indices.length
  const native = indices.map((_, i) => (spec.colors ? new Color(spec.colors[i]) : material.emissive.clone()))
  const lamps = native.map((c) => c.clone()),
    watts = material.emissiveIntensity
  const previous = material.onBeforeCompile,
    key = material.customProgramCacheKey()
  material.emissive.setRGB(1, 1, 1)
  material.customProgramCacheKey = () => key + '-continuous-guide-v1-' + n
  material.onBeforeCompile = function (shader, renderer) {
    previous.call(this, shader, renderer)
    shader.uniforms.psLamps = { value: lamps }
    shader.uniforms.psCentersU = { value: centers }
    shader.uniforms.psInverseWidth = { value: 1 / sigma }
    shader.fragmentShader =
      `
   uniform vec3 psLamps[${n}];
   uniform float psCentersU[${n}];
   uniform float psInverseWidth;
  ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
   #include <emissivemap_fragment>
   #ifdef USE_EMISSIVEMAP
   {
    vec3 lightSum=vec3(0.);
    float weightSum=0.;
    for(int i=0;i<${n};i++){
     float dx=(vEmissiveMapUv.x-psCentersU[i])*psInverseWidth;
     float weight=exp(-.5*dx*dx);
     lightSum+=weight*psLamps[i];
     weightSum+=weight;
    }
    totalEmissiveRadiance*=lightSum/max(.0001,weightSum);
   }
   #endif
  `,
      )
  }
  material.needsUpdate = true
  // Retain the physical gap between emitters even when the UI order is reversed.
  return (on: boolean, rig: StudioRig) => {
    material.emissiveIntensity = on ? watts : 0
    for (let i = 0; i < n; i++) {
      const ix = indices[i]!
      if (on) rig.sample(lamps[i]!, 'device', ix / Math.max(1, channels.size - 1), native[i]!, ix)
      else lamps[i]!.setRGB(0, 0, 0)
    }
  }
}
