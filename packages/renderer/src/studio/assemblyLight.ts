import type { ModelData } from '@partscope/fit/types'
import type { LedProfile, StudioRig } from './types.ts'
import * as T from 'three'
import { lightProfile } from './rgb-atlas.ts'

// A signed projection identifies material primitives, never arbitrary shader code.
// Coordinates are local millimetres. Effects stay on their owner during explosion.
import { isStandard, isPhysical } from './surface.ts'
const snippets: Record<string, string> = {
  led: 'totalEmissiveRadiance+=psLed[0]*2.65;',
  bar: `
   float power=0.;
   vec3 flow=vec3(0.);
   for(int i=0;i<PS_N;i++){
     float dx=(psPart.x-psCenters[i])*.137;
     float w=exp(-.5*dx*dx);
     flow+=psLed[i]*w;
     power+=w;
   }
   float edge=min(1.,power);
   float gain=1.23+.96*edge+.18*min(2.,power);
   totalEmissiveRadiance+=flow*gain/max(.48,power);
 `,
  impeller: `
   float r=length(psPart.xy);
   float p=fract(atan(psPart.y,psPart.x)*.15915494+.5);
   vec3 light=psTint(p);
   float edge=smoothstep(15.6,20.,r)*(1.-smoothstep(17.,65.,r));
   totalEmissiveRadiance+=light*edge*(1.48+smoothstep(16.,25.,r)*.41);
 `,
  hubRing: 'totalEmissiveRadiance+=psTint(fract(atan(psPart.y,psPart.x)*.15915494+.5))*2.98;',
  rim: `
   float index=psPart.y>0.?.25+psPart.x/218.:.75-psPart.x/218.;
   totalEmissiveRadiance+=psTint(index)*3.5;
 `,
  sideGuide: `
   float index=psPart.y>0.?.25+psPart.x/218.:.75-psPart.x/218.;
   totalEmissiveRadiance+=psTint(index)*2.53;
 `,
}
// Faceted acrylic uses the *mesh* normals to couple light into the
// observer direction. Keep the sparse measured emitters in their true
// positions. The broad kernel models light travelling down the guide.
snippets.cutBar = `
   vec3 dye=vec3(0.);
   float energy=0.;
   for(int i=0;i<PS_N;i++){
     float r=abs(psPart.x-psCenters[i]);
     float w=.70*exp(-.0052*r*r)+.30*exp(-.035*r);
     dye+=psLed[i]*w;
     energy+=w;
   }
   float nv=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
   float window=.075+.76*pow(nv,3.)+.14*pow(nv,13.);
   float diffuse=1.-exp(-1.56*energy);
   totalEmissiveRadiance+=dye*(window*diffuse/max(energy,.001));
 `
function mirror(round: boolean) {
  return `
  vec2 aperture=${round ? 'psPart.xy' : 'psPart.xz'};
  vec2 ray=${round ? 'psEye.xy/max(.15,abs(psEye.z))' : 'psEye.xz/max(.15,abs(psEye.y))'};
  ray*=inversesqrt(2.21+1.21*dot(ray,ray));
  float bounces=1.;
  vec3 image=vec3(0.);
  for(int i=0;i<8;i++){
   float n=float(i);
   vec2 p=aperture-ray*(.27+${round ? '3.22' : '3.48'}*n);
   ${
     round
       ? `
   float sd=abs(length(p)-15.64+n*.52);
   float u=fract(atan(p.y,p.x)*.15915494+.5);
   `
       : `
   float edge=mix(8.13,5.52,clamp((abs(p.x)-39.45)/2.81,0.,1.));
   float sd=abs(abs(p.y)-edge+n*.54);
   float u=psPart.y>0.?.25+p.x/218.:.75-p.x/218.;
   `
   }
   float width=.18+.026*n;
   float strength=.13*exp(-sd*1.31)+1.96*exp(-sd*sd/(width*width));
   image+=psTint(u)*strength*bounces;
   bounces*=.749;
  }
  totalEmissiveRadiance+=image;
 `
}
snippets.hubMirror = mirror(true)
snippets.sideMirror = mirror(false)
export function assemblyLight() {
  type Surface = NonNullable<ModelData['lighting']>['surfaces'][number]
  const bindings = new Map<string, Surface>(),
    lights: { sources: { index?: number }[]; colors: T.Color[]; count: number; group: string }[] = []
  let profile: LedProfile | null | undefined,
    defs: ModelData['lighting'],
    last = -1,
    power: undefined | boolean
  function reset(t?: ModelData['lighting']) {
    bindings.clear()
    lights.length = 0
    last = -1
    power = undefined
    defs = t
    profile = lightProfile(t?.profile)
    if (!profile || !t) return
    for (const b of t.surfaces) bindings.set(b.part + '#' + b.primitive, b)
  }
  function bind(m: T.Material, owner: string, index: number, stock?: string) {
    const rule = bindings.get(owner + '#' + index)
    if (
      !profile ||
      !defs ||
      !rule ||
      stock !== rule.model ||
      !Object.hasOwn(snippets, rule.kind) ||
      !isStandard(m)
    )
      return m
    const { kind, group } = rule
    const cut = kind === 'bar' && defs.profile === 'royal-gold',
      mode = cut ? 'cutBar' : kind
    const count = profile.groups.find((g) => g.id === group)?.count
    if (!count) return m
    const sources =
      kind === 'bar'
        ? defs.surfaces.filter((s) => s.kind === 'led' && s.group === group)
        : kind === 'led'
          ? [rule]
          : Array.from({ length: count }, (_, index) => ({ index, x: rule.x }))
    if (!sources.length || sources.length > 40) return m
    const centers = new Float32Array(sources.map((s) => s.x - rule.x || 0))
    const colors = sources.map(() => new T.Color(0))
    lights.push({ group, sources, colors, count })
    const mat = m.clone()
    const isMirror = kind === 'hubMirror' || kind === 'sideMirror'
    mat.emissive.set(0)
    mat.transparent = false
    mat.opacity = 1
    mat.depthWrite = true
    if (isPhysical(mat)) {
      mat.transmission = isMirror ? 0.092 : kind === 'led' ? 0 : kind === 'bar' ? 0.16 : 0.12
      mat.thickness = kind === 'bar' ? 0.002 : 0.00042
      mat.attenuationDistance = 0.0017
      mat.ior = 1.49
      mat.clearcoat = isMirror ? 0.52 : 0.13
      mat.clearcoatRoughness = isMirror ? 0.096 : 0.29
    }
    mat.color.set(
      isMirror ? '#303644' : kind === 'impeller' ? '#90939d' : kind === 'bar' ? '#abb1bc' : '#c6cacf',
    )
    mat.roughness = isMirror ? 0.13 : cut ? 0.19 : kind === 'bar' ? 0.34 : 0.39
    if (cut) {
      mat.color.set('#778091')
      mat.flatShading = true
    }
    mat.metalness = isMirror ? 0.54 : 0
    const cache = m.customProgramCacheKey(),
      n = colors.length
    mat.customProgramCacheKey = () => cache + '-assembly-' + mode + '-' + n
    mat.onBeforeCompile = (shader, renderer) => {
      m.onBeforeCompile(shader, renderer)
      const vars = 'varying vec3 psPart; varying vec3 psEye;\n'
      shader.vertexShader =
        vars +
        shader.vertexShader.replace(
          '#include <project_vertex>',
          `
    #include <project_vertex>
    psPart=position*1000.;
    psEye=(-mvPosition.xyz)*mat3(modelViewMatrix);
   `,
        )
      shader.uniforms.psLed = { value: colors }
      shader.uniforms.psCenters = { value: centers }
      shader.fragmentShader =
        vars +
        `
    #define PS_N ${n}
    uniform vec3 psLed[PS_N];
    uniform float psCenters[PS_N];
    vec3 psTint(float u){
     float k=fract(u)*float(PS_N);
     int i=min(int(floor(k)),PS_N-1);
     return mix(psLed[i],psLed[(i+1)%PS_N],smoothstep(.05,.95,fract(k)));
    }
   ` +
        shader.fragmentShader.replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n{' + snippets[mode] + '}\n',
        )
    }
    return mat
  }
  function update(enabled: boolean, rig: StudioRig) {
    if (!profile || (last === rig.serial && power === enabled)) return
    power = enabled
    last = rig.serial
    for (const { group, sources, colors, count } of lights)
      for (let i = 0; i < sources.length; i++) {
        const k = sources[i]!.index ?? i
        if (enabled && rig.spec === profile)
          rig.sample(colors[i]!, group, k / Math.max(1, count - 1), null, k)
        else colors[i]!.set(0)
      }
  }
  return {
    bind,
    reset,
    update,
    get linked() {
      return lights.length > 0
    },
  }
}
