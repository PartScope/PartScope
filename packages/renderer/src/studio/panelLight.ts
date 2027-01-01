import type { StudioRig } from './types.ts'
import type { Texture, MeshStandardMaterial, Material } from 'three'
import type { Triple, ModelComponent } from '@partscope/fit/types'
import { Color, Vector3 } from 'three'

// Evaluate the light-guide falloff in the I/O cover's own millimetre frame.
// When the stack is lifted the illuminated area therefore follows the lens.
import { isStandard } from './surface.ts'
interface Emitter {
  m: MeshStandardMaterial
  watts: number
  base: Color
  mix?: number
  native?: boolean
  texture?: Texture | null
  tint?: Color
  bound?: boolean
  custom?: { value: number }
}
interface Guides {
  first: { value: Color }
  second: { value: Color }
  third: { value: Color }
  power: { value: number }
  native: { value: number }
  emitters: Emitter[]
  mode: string
  last: boolean | null
  serial?: number
  update: (enabled: boolean, mode: string, force?: boolean, rig?: StudioRig, group?: string) => void
}
export function illuminateCover(material: Material, center: Triple, lights: Guides) {
  if (!isStandard(material)) return material
  const m = material.clone()
  const pos = new Vector3(center[0] - 11.2, center[1] - 12, center[2] + 18.3)
  const guide = m.emissiveIntensity > 1.01 && m.emissive.getHex() !== 0
  const watts = m.emissiveIntensity,
    base = m.emissive.clone()
  const t = base.g / Math.max(base.r, 0.0001)
  const mix = t > 0.87 ? 0 : t > 0.524 ? 0.54 : 1
  if (guide) lights.emitters.push({ m, watts, base, mix })
  const shaderKey = guide ? 'guide' : 'shell'
  m.customProgramCacheKey = () => 'unify-io-v4-' + shaderKey
  m.onBeforeCompile = (s) => {
    s.uniforms.centerOnPCB = { value: pos }
    s.uniforms.guideA = lights.first
    s.uniforms.guideB = lights.second
    s.uniforms.guideC = lights.third
    s.uniforms.guidePower = lights.power
    s.vertexShader =
      'varying vec3 ioPos;\nuniform vec3 centerOnPCB;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nioPos = centerOnPCB + vec3(1000.,-1000.,1000.) * position;',
      )
    s.fragmentShader =
      'varying vec3 ioPos;\nuniform vec3 guideA, guideB, guideC;\nuniform float guidePower;\n' +
      s.fragmentShader
    if (!guide)
      s.fragmentShader = s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        [
          '#include <emissivemap_fragment>',
          'float guideU = clamp((ioPos.x + 4.85)/60.,0.,1.);',
          'vec3 guideColour = mix(guideA,guideB,smoothstep(.08,.54,guideU));',
          'guideColour=mix(guideColour,guideC,smoothstep(.54,.94,guideU));',
          'float span = smoothstep(-6.2,-3.5,ioPos.x) * (1. - smoothstep(54.,56.,ioPos.x));',
          'float zoff = (42.18-ioPos.z);',
          'vec2 nearEdge = abs(ioPos.y-ioPos.x-vec2(14.03,74.26))*.7071;',
          'vec2 r = sqrt(nearEdge*nearEdge+zoff*zoff);',
          'float falloff = dot(vec2(.57,1.), exp(-r*1.286)*.99+exp(-r*.30)*.25+exp(-r*.164)*.057);',
          'float optical = 1.-.72*smoothstep(.28,.62,diffuseColor.g);',
          'totalEmissiveRadiance += guideColour * falloff * span * optical * guidePower;',
        ].join('\n'),
      )
  }
  return m
}
export const guidePresets = {
  gold: [0xc9fe25, 0xffc126, 0xff620e],
  ice: [0xa0ecff, 0x37afff, 0x597aff],
  red: [0xff5130, 0xfa2135, 0xff3b23],
  white: [0xffead3, 0xfff6f0, 0xe5f5ff],
  prism: [0x13ffd1, 0x9669ff, 0xff4476],
}
export function guides() {
  const first = { value: new Color() },
    second = { value: new Color() },
    third = { value: new Color() },
    power = { value: 1 }
  const o: Guides = {
    first,
    second,
    third,
    power,
    native: { value: 0 },
    emitters: [],
    mode: 'gold',
    last: null,
    update,
  }
  function update(enabled: boolean, mode: string, force = false, rig?: StudioRig, group = '') {
    if (!force && o.last === enabled && o.mode === mode && o.serial === rig?.serial) return
    const custom = rig?.active(group),
      native = mode === 'prism' && !custom
    o.serial = rig?.serial
    o.mode = mode
    o.last = enabled
    o.native.value = native ? 1 : 0
    power.value = enabled ? 1.39 : 0
    const colors = guidePresets[mode as keyof typeof guidePresets] || guidePresets.gold
    first.value.set(colors[0]!)
    second.value.set(colors[1]!)
    third.value.set(colors[2]!)
    if (custom && rig) {
      rig.sample(first.value, group, 0)
      rig.sample(second.value, group, 0.5)
      rig.sample(third.value, group, 1)
    }
    for (const light of o.emitters) {
      if (light.native) {
        if (!light.tint) light.tint = light.m.color.clone()
        const m = light.m
        if (!light.bound && light.texture) {
          light.bound = true
          light.custom = { value: 0 }
          m.onBeforeCompile = (shader) => {
            shader.uniforms.guideA = first
            shader.uniforms.guideB = second
            shader.uniforms.guideC = third
            shader.uniforms.overridePalette = light.custom!
            shader.fragmentShader =
              'uniform vec3 guideA,guideB,guideC;uniform float overridePalette;\n' +
              shader.fragmentShader.replace(
                '#include <emissivemap_fragment>',
                [
                  '#ifdef USE_EMISSIVEMAP',
                  'vec3 rawLight = texture2D(emissiveMap, vEmissiveMapUv).rgb;',
                  'float lum = max(rawLight.b,max(rawLight.g,rawLight.r));',
                  'float along = vEmissiveMapUv.x*.76+vEmissiveMapUv.y*.24;',
                  'vec3 colour = mix(guideA,guideB,smoothstep(0.0,0.5,along));',
                  'colour = mix(colour,guideC,smoothstep(0.5,1.0,along));',
                  'totalEmissiveRadiance *= mix(rawLight,lum*colour,overridePalette);',
                  '#endif',
                ].join('\n'),
              )
          }
          m.customProgramCacheKey = () => 'parts-emitter-tint-1'
          m.needsUpdate = true
        }
        if (light.custom) light.custom.value = native ? 0 : 1
        m.emissive.copy(light.texture || native ? light.base : second.value)
        m.emissiveIntensity = enabled ? light.watts : 0
        m.color.copy(light.tint).multiplyScalar(enabled ? 1 : 0.28)
        continue
      }
      light.m.emissive.copy(light.mix === 0 ? first.value : light.mix === 1 ? third.value : second.value)
      light.m.emissiveIntensity = enabled ? light.watts * 1.63 : 0
      if (!light.tint) light.tint = light.m.color.clone()
      light.m.color.copy(light.tint).multiplyScalar(enabled ? 1 : 0.14)
    }
  }
  o.update(true, 'gold')
  return o
}

// Local spill on the two illuminated removable panels. Work in the
// component's own coordinates, never in screen space. The unlit holographic
// foil is intentionally excluded. Its colours come from the environment.
export function xtremeGuide(source: Material, component: ModelComponent, lights: Guides) {
  const wind = component.id === 'DDR_SHROUD'
  if (!(
    (wind && source.name === 'jet') ||
    (component.id === 'M2A_COOLER' && ['flank', 'aureate', 'honey', 'jet'].includes(source.name))
  ))
    return source
  const m = source.clone(),
    p = component.center
  const origin = new Vector3(p[0] - 8.609, p[1] - 6.8, p[2] + 27.3305)
  m.customProgramCacheKey = () => (wind ? 'xtreme-wind-2' : 'xtreme-gen5-2')
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, {
      psBase: { value: origin },
      psGuideA: lights.first,
      psGuideB: lights.second,
      psGuideC: lights.third,
      psPower: lights.power,
      psNative: lights.native,
    })
    s.vertexShader =
      'varying vec3 assemblyP; uniform vec3 psBase;\n' +
      s.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nassemblyP=psBase+position*vec3(1000.,-1000.,1000.);',
      )
    const base = wind
      ? [
          'float u=clamp((assemblyP.x-199.)/66.,0.,1.);',
          'float depth=abs(assemblyP.z-60.28);',
          'float travel=max(abs(assemblyP.y-167.80)-2.37,0.);',
          'vec3 dye=mix(vec3(.032,.891,1.),vec3(.719,.504,1.),smoothstep(.05,.54,u));',
          'dye=mix(dye,vec3(.951,.002,.778),smoothstep(.48,.79,u));',
          'float falloff=smoothstep(197.87,202.2,assemblyP.x)*(1.-smoothstep(263.6,268.1,assemblyP.x))*exp(-depth*.69)*(.512*exp(-travel*.517)+.228*exp(-travel*.125)+.082*exp(-travel*.038));',
          'falloff*=.88+.09*sin(assemblyP.x*.67)+.03*cos(assemblyP.x*1.02);',
        ]
      : [
          'float u=clamp((assemblyP.x-32.)/157.,0.,1.);',
          'float depth=abs(assemblyP.z-32.34);',
          'float travel=abs(assemblyP.y-170.63);',
          'float slash=length(vec2(.707*(assemblyP.y-assemblyP.x-54.24),depth));',
          'vec3 dye=mix(vec3(.942,.323,.079),vec3(.999,.845,.337),u);',
          'dye=mix(dye,vec3(.129,.688,.761),smoothstep(.63,.96,u));',
          'float falloff=exp(-depth*.674-travel*.809)*.142;',
          'float diag=exp(-slash*1.08)*smoothstep(96.,99.,assemblyP.x)*(1.-smoothstep(113.,116.,assemblyP.x));',
          'dye=mix(dye,vec3(.892,.481,.885),smoothstep(0.01,.11,diag));',
          'falloff+=diag*.148;',
        ]
    s.fragmentShader =
      'varying vec3 assemblyP; uniform vec3 psGuideA,psGuideB,psGuideC;uniform float psPower,psNative;\n' +
      s.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        [
          '#include <emissivemap_fragment>',
          '{',
          ...base,
          'vec3 tint=mix(psGuideA,psGuideB,smoothstep(.02,.53,u));',
          'tint=mix(tint,psGuideC,smoothstep(.51,.97,u));',
          'totalEmissiveRadiance+=mix(tint,dye,psNative)*falloff*psPower;',
          '}',
        ].join('\n'),
      )
  }
  return m
}
