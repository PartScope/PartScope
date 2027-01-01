import type { SkillLighting } from '@partscope/fit/types'
import type { StudioRig } from './types.ts'
import type { Object3D, MeshStandardMaterial } from 'three'
import { Vector3 } from 'three'

// Strip paths are expressed in the part's local frame in mm. Multiple runs on a
// single controller share a phase, but each has its own range of editable cells.
interface StripRun {
  points: Vector3[]
  lengths: number[]
  count: number
  offset: number
}
export function lightRuns(layout?: SkillLighting) {
  const lines = layout?.strips
  if (!Array.isArray(lines) || !lines.length || lines.length > 8) return
  const parts = new Map<string, StripRun>()
  let total = 0
  for (const line of lines) {
    const { owners, path, count } = line || {}
    if (
      !Array.isArray(owners) ||
      !owners.length ||
      owners.length > 8 ||
      !Number.isInteger(count) ||
      count < 2 ||
      total + count > 48 ||
      !Array.isArray(path) ||
      path.length < 2 ||
      path.length > 8 ||
      !path.every(
        (p) =>
          Array.isArray(p) && p.length === 3 && p.every((n) => Number.isFinite(n) && Math.abs(n) < 10000),
      )
    )
      return
    const points = path.map((p) => new Vector3().fromArray(p))
    const lengths = [0]
    for (let j = 1; j < points.length; j++) {
      const d = points[j]!.distanceTo(points[j - 1]!)
      if (d < 0.001) return
      lengths.push(lengths[j - 1]! + d)
    }
    const run = { points, lengths, count, offset: total }
    for (const id of owners) {
      if (typeof id !== 'string' || !id || parts.has(id)) return
      parts.set(id, run)
    }
    total += count
  }
  return { parts, total }
}

// Use the coordinates before assembly, including instanced mesh translations.
// Project at each vertex so that the same colour reaches the LEDs and window
// across a bend, even when the two share a material with another strip.
export function stripSurface(mesh: Object3D, material: MeshStandardMaterial, run: StripRun) {
  const { points, lengths, count, offset } = run
  const m = material.clone(),
    original = material.emissive.clone()
  const lamps = Array.from({ length: count }, () => original.clone())
  const local = points.map((p) =>
    p
      .clone()
      .multiplyScalar(0.001)
      .sub(mesh.position)
      .applyQuaternion(mesh.quaternion.clone().invert())
      .divide(mesh.scale),
  )
  const fractions = lengths.map((d) => d / lengths.at(-1)!)
  const key = material.customProgramCacheKey()
  m.customProgramCacheKey = () => key + '-strip-' + count + '-' + points.length
  // The static GLB tint previews a powered diffuser. A driven guide needs a
  // neutral substrate so its old colour cannot leak into red or lights-off.
  m.color.setScalar(0.065)
  m.emissive.setRGB(1, 1, 1)
  m.onBeforeCompile = function (shader, renderer) {
    material.onBeforeCompile.call(this, shader, renderer)
    Object.assign(shader.uniforms, {
      psPath: { value: local },
      psArc: { value: fractions },
      psStrip: { value: lamps },
    })
    shader.vertexShader =
      `
      uniform vec3 psPath[${points.length}];
      uniform float psArc[${points.length}];
      varying float psU;
    ` +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      float bestD=1.e12;
      psU=0.;
      for(int i=1;i<${points.length};i++){
        vec3 d=psPath[i]-psPath[i-1];
        vec3 q=position-psPath[i-1];
        float t=clamp(dot(d,q)/max(dot(d,d),1.e-14),0.,1.);
        float r=dot(q-t*d,q-t*d);
        if(r<bestD){bestD=r;psU=mix(psArc[i-1],psArc[i],t);}
      }
    `,
      )
    shader.fragmentShader =
      `
      uniform vec3 psStrip[${count}];
      varying float psU;
    ` +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
      #include <emissivemap_fragment>
      float psIndex=clamp(psU,0.,1.)*${count - 1}.;
      int psFirst=min(int(psIndex),${count - 2});
      totalEmissiveRadiance*=mix(psStrip[psFirst],psStrip[psFirst+1],psIndex-float(psFirst));
    `,
      )
  }
  return {
    material: m,
    updateGuide(on: boolean, rig: StudioRig) {
      m.emissiveIntensity = on ? material.emissiveIntensity : 0
      if (on)
        for (let i = 0; i < count; i++) rig.sample(lamps[i]!, 'device', i / (count - 1), original, offset + i)
    },
  }
}
