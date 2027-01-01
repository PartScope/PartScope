interface FanGlow {
  value: number
  ring: { value: T.Color[] }
  rim: { value: T.Color[] }
}
import type { WebGLProgramParametersWithUniforms, Group } from 'three'
import type { RecipeKit, FanModel, FanPalette } from './types.ts'
import type { Pair, Triple } from '@partscope/fit/types'
import { wiredSlide } from './fan-slide.ts'
import * as T from 'three'
import { TAU } from './kit.ts'

// The two coated panes form a shallow mirrored cavity. Evaluate virtual
// images at increasing optical depth. The eye vector is transformed to
// each pane's frame, so the rim stack moves with the observer at grazing
// angles and is clipped by its own aperture. Standard PBR is retained.
const tint = `
uniform vec3 psRing[8];
uniform vec3 psRim[12];
vec3 guideTint(vec2 p){
 float u=fract(atan(p.x,p.y)/6.283185307+1.)*8.;
 int a=int(floor(u))%8;
 return mix(psRing[a],psRing[(a+1)%8],smoothstep(.0,1.,fract(u)));
}
vec3 rimTint(float u){
 float t=fract(u)*12.;
 int a=int(floor(t))%12;
 return mix(psRim[a],psRim[(a+1)%12],smoothstep(.03,.97,fract(t)));
}
`
function feed(shader: WebGLProgramParametersWithUniforms, active: FanGlow) {
  shader.uniforms.cavityPower = active
  shader.uniforms.psRing = active.ring
  shader.uniforms.psRim = active.rim
}
function pane(round: boolean, active: FanGlow) {
  const m = new T.MeshPhysicalMaterial({
    color: round ? '#161521' : '#13121c',
    metalness: 0.59,
    roughness: 0.167,
    clearcoat: 0.74,
    ior: 1.48,
    clearcoatRoughness: 0.084,
  })
  m.name = round ? 'Mirror · axle' : 'Mirror · rail'
  m.userData.nativePhysical = true
  m.customProgramCacheKey = () => (round ? 'optical-cap-2' : 'optical-rail-2')
  m.onBeforeCompile = (shader) => {
    feed(shader, active)
    const varying = 'varying vec2 aperture; varying vec3 eyeRay;\n'
    shader.vertexShader =
      varying +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `
   #include <project_vertex>
   aperture=position.xy;
   eyeRay=vec3(dot(-mvPosition.xyz,normalize(modelViewMatrix[0].xyz)),
               dot(-mvPosition.xyz,normalize(modelViewMatrix[1].xyz)),
               dot(-mvPosition.xyz,normalize(modelViewMatrix[2].xyz)));
  `,
      )
    shader.fragmentShader =
      varying +
      'uniform float cavityPower;\n' +
      tint +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
   #include <emissivemap_fragment>
   vec2 slope=eyeRay.xy/max(.001,abs(eyeRay.z));
   slope=slope/sqrt(2.31+1.31*dot(slope,slope));
   vec3 reflected=vec3(0.);
   float atten=1.;
   for(int l=0;l<8;l++){
    float i=float(l);
    vec2 p=aperture-slope*(.29+i*${round ? '3.17' : '2.47'});
    ${
      round
        ? `
      float distanceToLED=length(p)-16.61+i*.413;
      vec3 hue=guideTint(p);
      float light=.14*exp(-.25*abs(distanceToLED))+
                  1.34*(1.-smoothstep(.115,.34+fwidth(distanceToLED),abs(distanceToLED)));
    `
        : `
      vec2 v=abs(p);
      float peak=5.51-1.98*smoothstep(36.,40.,v.x);
      float distanceToLED=max(v.y-peak+i*.24,v.x-52.32);
      vec3 hue=rimTint((p.x+52.32)/104.64*.5+(p.y>0.?0.:.5));
      float light=.17*exp(-.41*abs(distanceToLED))+
                 1.36*(1.-smoothstep(.22,.47+fwidth(distanceToLED),abs(distanceToLED)));
    `
    }
    reflected+=hue*light*atten;
    atten*=.727;
   }
   totalEmissiveRadiance+=cavityPower*reflected;
  `,
      )
  }
  return m
}
function diffuser(control: FanGlow) {
  const m = new T.MeshPhysicalMaterial({
    color: '#d9dde3',
    roughness: 0.356,
    metalness: 0.013,
    clearcoat: 0.11,
    clearcoatRoughness: 0.33,
    ior: 1.51,
  })
  m.name = 'Polycarbonate diffuser'
  m.userData.nativePhysical = true
  m.onBeforeCompile = (shader) => {
    feed(shader, control)
    shader.vertexShader =
      'varying vec3 polycarbonate;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\npolycarbonate=position;',
      )
    shader.fragmentShader =
      'varying vec3 polycarbonate;uniform float cavityPower;\n' +
      tint +
      shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `
    #include <emissivemap_fragment>
    float d=length(polycarbonate.xy);
    float spread=dot(vViewPosition,vec3(1.,.24,0.))*32.+.34;
    float gain=(1.36-.56*smoothstep(21.,51.,d))*(.84+.19*smoothstep(-6.,8.,polycarbonate.z));
    totalEmissiveRadiance+=guideTint(polycarbonate.xy)*cavityPower*gain;
  `,
      )
  }
  return m
}
export function mirrors(k: RecipeKit, f: FanModel, p: Group, m: FanPalette) {
  const { mat, pcb, W, H, add, box, cylinder, ring, tube, path, slab, part, settings } = k
  const slide = wiredSlide(f)
  const shoulder = slide ? 3.52 : 0.49
  const x = W / 2,
    y = H / 2,
    base = settings.axial!.cap + 1.31
  const cells = (n: number) => ({ value: Array.from({ length: n }, () => new T.Color()) })
  const glow = { value: 1, ring: cells(8), rim: cells(12) },
    center = pane(true, glow),
    panel = pane(false, glow),
    blade = diffuser(glow)
  const rim = mat('#898991', 0.87, 0.281)
  const mirrors = part('edge-mirrors', 0, 0, 0)
  mirrors.userData.target = 8
  const emitters: T.MeshStandardMaterial[] = [],
    spill: T.PointLight[] = []
  ring(p, rim, x, y, base - 0.17, 18.067, f.hub - 0.239, 1.48, 0.223)
  cylinder(p, m.wall, x, y, base - 0.12, 18.11, 1.11, 128)
  const optic = add(p, new T.CircleGeometry(17.78, 128), center, x, y, base + 1)
  optic.name = 'Mirror cap'
  optic.userData.target = 7
  ring(p, m.wall, x, y, base + 0.709, 17.757, 18.59, 0.491, 0.104).userData.target = 7
  for (const sign of [-1, 1]) {
    for (const other of [-1, 1]) {
      const t = sign > 0 ? W : 0,
        z = other > 0 ? H : 0
      const point = ([a, b]: Pair): [number, number] => [t - sign * a, z - other * b]
      const shape = path(
        [
          [shoulder, 5.5],
          [4.87, 1.69],
          [27.58, 1.65],
          [27.58, 4.81],
          [5.34, 28.69],
          [shoulder, 29.1],
        ].map(([a, b]) => point([a!, b!])),
      )
      k.bore(shape, ...point([7.5, 8.5]), 2.38)
      // The old full-width lug fills the open end of the lower slide.
      // Reuse only castings with the relieved cheek and actual keyway.
      slab(pcb, m.frame, shape, -10.67, 21.34, 0.24).userData.blank = slide ? 'rail-lug' : 'lug'
      const track: [number, number][] = [
        [2.22, 34.54],
        [2.22, 30.62],
        [2.58, 28.04],
        [27.93, 3.08],
        [29.83, 2.24],
        [39.5, 2.24],
        [58.71, 2.24],
      ]
      const g = mat('#b0b6c1', 0.14, 0.291)
      g.userData.nativePhysical = true
      const start = sign > 0 ? (other > 0 ? 3 : 0) : other > 0 ? 6 : 9,
        reverse = sign === other
      const u0 = start + (reverse ? 0 : 2)
      g.customProgramCacheKey = () => 'ps-rim-' + start
      g.onBeforeCompile = (s) => {
        feed(s, glow)
        s.vertexShader =
          'varying float rimU;\n' +
          s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nrimU=uv.x;')
        s.fragmentShader =
          'varying float rimU;uniform float cavityPower;\n' +
          tint +
          s.fragmentShader.replace(
            '#include <emissivemap_fragment>',
            '#include <emissivemap_fragment>\ntotalEmissiveRadiance=rimTint((' +
              u0 +
              '.0+' +
              (reverse ? '2.' : '-2.') +
              '*rimU)/12.)*cavityPower*1.84;',
          )
      }
      emitters.push(g)
      for (const side of [-1, 1]) {
        const pts = track.map((x): Triple => [...point(x), side * 12.104])
        tube(mirrors, g, pts, 0.453, 60).name = 'Rim optic'
        tube(
          mirrors,
          k.alu,
          pts.map((v): [number, number, number] => [v[0] - 0.79 * sign, v[1] - 0.79 * other, side * 11.93]),
          0.385,
          60,
        ).name = 'Rim channel'
      }
    }
    // The longitudinal window seats between two separate metal trims.
    const lm = add(mirrors, new T.PlaneGeometry(104.5, 15.56), panel, x, y + sign * 60.626, 0)
    lm.rotation.x = (sign * Math.PI) / 2
    lm.name = 'Reflective side glass'
    box(mirrors, m.frame, x, y + sign * 57.611, -9.729, 110.66, 5.58, 19.458, 0.636).name = 'Mirror casing'
    for (const side of [-1, 1]) {
      box(mirrors, k.alu, x, y + sign * 59.316, side > 0 ? 7.842 : -11.99, 110.29, 3.01, 4.148, 0.412).name =
        'Mirror casing'
      box(mirrors, rim, x, y + sign * 60.616, side > 0 ? 8.19 : -8.78, 104.89, 0.73, 0.59, 0.236)
    }
    for (const side of [-1, 1])
      box(mirrors, m.wall, x + side * 53.83, y + sign * 59.9, -8.48, 3, 1.76, 16.96, 0.178)
  }
  // Emitters are represented optically as light sources and a continuous
  // diffuser. No guessed assembly of 40 packages inside the sealed frame.
  for (let i = 0; i < 4; i++) {
    const a = (TAU * (i + 0.31)) / 4
    const led = new T.PointLight(Math.cos(a) < 0 ? '#ed67ff' : '#41d8ff', 0, 0, 2)
    led.position.set(32 * Math.cos(a), 32 * Math.sin(a), 15.63)
    pcb.add(led)
    spill.push(led)
  }
  k.settings.light = (on, scale: number, rig) => {
    glow.value = on ? 1 : 0
    blade.color.setHex(on ? 0x616675 : 0xd9dde3)
    glow.ring.value.forEach((c, i) => rig?.sample(c, 'inner', i / 7, null, i))
    glow.rim.value.forEach((c, i) => rig?.sample(c, 'outer', i / 11, null, i))
    for (const [i, led] of spill.entries()) {
      led.color.copy(glow.ring.value[(10 - i * 2) % 8]!).lerp(glow.rim.value[(15 - i * 3) % 12]!, 0.36)
      led.intensity = on ? 73.38 * scale * scale : 0
    }
    for (const g of emitters) g.color.setHex(on ? 0x787b89 : 0xb0b6c1)
  }
  return { mirrors, blade }
}
