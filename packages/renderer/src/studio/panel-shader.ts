import * as T from 'three'
import { localReflection } from './local-reflection.ts'

// All panels face the origin. Their local basis is already available in
// view space in the LTC shader, including the softbox's roll. The clip
// planes scale with light distance, so the same projection works on a die
// and a full assembly without another matrix or sampler per panel.
export const panelLens = { near: 0.08, far: 2.5, tangent: 0.85 } as const
const declarations = `
#if NUM_RECT_AREA_LIGHTS > 0
uniform highp sampler2D psDepth;
uniform vec4 psTiles;
const float psTan = ${panelLens.tangent};
const float psA = ${panelLens.far / (panelLens.far - panelLens.near)};
const float psB = psA * ${panelLens.near};

float psBlocker(ivec2 base, vec2 uv, vec2 offset, vec2 slope, float depth) {
  vec2 texel = floor(uv + offset);
  if (any(lessThan(texel,vec2(0.))) || any(greaterThanEqual(texel,vec2(psTiles.x)))) return 0.;
  float z = texelFetch(psDepth, base + ivec2(texel), 0).r;
  return depth + dot(slope,texel + .5 - uv) - z;
}

float psTransmission(RectAreaLight area, int index, vec3 p, vec3 N, float phase) {
  vec2 size = vec2(length(area.halfWidth),length(area.halfHeight));
  vec3 x = area.halfWidth / size.x, y = area.halfHeight / size.y;
  vec3 z = cross(x,y);
  vec3 fromLight = p - area.position;
  float d = -dot(z,fromLight);
  float D = dot(z,area.position - viewMatrix[3].xyz);
  if(dot(N,fromLight) > abs(dot(N,area.halfWidth))+abs(dot(N,area.halfHeight))) return 1.;
  if (d <= ${panelLens.near} * D || d >= ${panelLens.far} * D) return 1.;
  vec2 uv = vec2(dot(x,fromLight),dot(y,fromLight))/(2.*psTan*d)+.5;
  if(any(greaterThan(abs(uv-.5),vec2(.5)))) return 1.;
  uv *= psTiles.x;
  ivec2 base = ivec2(index % int(psTiles.y),index / int(psTiles.y))*int(psTiles.x);
  float stepZ = psB*D/d;
  // The receiver plane is linear in projected depth. Follow its slope for
  // neighbouring taps to avoid self-shadowing flat metal at grazing angles.
  float plane = dot(N,fromLight);
  vec2 slope = -2.*psTan*stepZ/psTiles.x * vec2(dot(N,x),dot(N,y))
    / ((plane<0. ? -1. : 1.)*max(.096,abs(plane)/d));
  float depth = psA-stepZ - stepZ*.61/psTiles.x;
  float a = 6.2831853*fract(phase + float(index)*.381966);
  vec2 dir = vec2(cos(a),sin(a));
  mat2 turn = mat2(-.73737,-.67549,.67549,-.73737);
  float blockers = 0., distanceSum = 0.;
  vec2 aperture = size * (psTiles.x/(2.*psTan*d));
  vec2 search = clamp(aperture*.115, vec2(3.), vec2(.031*psTiles.x));
  for (int j=0;j<8;j++) {
    float t = float(j)/7.;
    float behind = psBlocker(base,uv,dir*(t*1.8+search*t*t*t),slope,depth);
    if(behind>0.){distanceSum+=behind;blockers++;}
    dir = turn*dir;
  }
  if (blockers==0.) return 1.;
  // Perspective depth difference times emitter extent yields the projected
  // penumbra. Thin strips must keep their anisotropic footprint.
  vec2 radius = size * (psTiles.x/(2.*psTan*psB*D)) * (distanceSum/blockers);
  radius = clamp(radius, vec2(1.35), vec2(psTiles.x*.062));
  float exposed = 0.;
  for(int j=0;j<12;j++){
    dir=turn*dir;
    vec2 delta=dir*radius*sqrt((float(j)+.5)/12.);
    exposed += step(psBlocker(base,uv,delta,slope,depth),0.);
  }
  return 1.-(1.-exposed/12.)*smoothstep(0.,2.,blockers);
}
#else
uniform vec4 psTiles;
#endif
`

// Keep the LTC integral and blocker search in a real loop. Unrolling the
// search once per light bloats every PBR program, especially on ANGLE.
const lights = T.ShaderChunk.lights_fragment_begin.replace(
  /RectAreaLight rectAreaLight;\s+#pragma unroll_loop_start[\s\S]*?#pragma unroll_loop_end/,
  `
  int psCount = psTiles.w<0. ? NUM_RECT_AREA_LIGHTS : min(NUM_RECT_AREA_LIGHTS,int(psTiles.z));
  for(int psIndex=0; psIndex<psCount; psIndex++){
    RectAreaLight rectAreaLight = rectAreaLights[psIndex];
  if (psTiles.w >= 0.) {
    float psOpen = psTransmission(rectAreaLight, psIndex, geometryPosition, nonPerturbedNormal, psPhase);
    rectAreaLight.color *= psOpen;
    vec3 psIncident = normalize(rectAreaLight.position - geometryPosition);
    float psDiffuse = max(.0,dot(geometryNormal, psIncident));
    float psAlign = max(0.,dot(psReflected,psIncident));
    float psSpecular = psAlign*psAlign*psAlign*psAlign + psDiffuse*(.08+.44*material.roughness);
    psAccess += vec4(psDiffuse,psSpecular,psDiffuse*psOpen,psSpecular*psOpen);
  }
    RE_Direct_RectArea(rectAreaLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
`,
)
const before = `
  vec4 psAccess = vec4(0.);
  float psPhase = fract(psTiles.w+52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
  vec3 psReflected = reflect(isOrthographic ? vec3(0.,0.,-1.) : -normalize(vViewPosition),normal);
`
// Environment lighting is a separate integral from the LTC lobes. Estimate
// hemisphere and reflection-lobe visibility separately. Retain bounce in
// occluded directions, without attenuating LEDs, light maps or transmission.
const maps = T.ShaderChunk.lights_fragment_maps
  .replace(
    'irradiance += getIBLIrradiance( geometryNormal );',
    'irradiance += psDiffuseSky * getIBLIrradiance( geometryNormal );',
  )
  .replace(
    'radiance += iblRadiance;',
    'radiance += psTraceRadiance(psGlossSky * iblRadiance, geometryPosition, nonPerturbedNormal, psReflected, material.roughness, psPhase);',
  )
  .replace('clearcoatRadiance += getIBLRadiance(', 'clearcoatRadiance += psGlossSky * getIBLRadiance(')
const sky = `
float psDiffuseSky=1., psGlossSky=1.;
#if NUM_RECT_AREA_LIGHTS > 0
  vec2 psVisible = (psAccess.zw+.04)/(psAccess.xy+.04);
  psDiffuseSky = mix(.38,1.,psVisible.x);
  psGlossSky = mix(.19,1.,psVisible.y);
#endif
`
// At normal incidence, notably in an orthographic inspection view, V has
// no tangent component. The isotropic integral admits any tangent here.
const physical = T.ShaderChunk.lights_physical_pars_fragment.replace(
  'T1 = normalize( V - N * dot( V, N ) );',
  `T1 = V - N * dot( V, N );
  if(dot(T1,T1)<1.e-8) T1=cross(abs(N.z)>.95 ? vec3(0.,1.,0.) : vec3(0.,0.,1.),N);
  T1=normalize(T1);`,
)
export function panelFragment(fragment: string) {
  if (fragment.includes('uniform vec4 psTiles;')) return fragment
  return fragment
    .replace('#include <lights_physical_pars_fragment>', physical + declarations + localReflection)
    .replace('#include <lights_fragment_begin>', before + lights)
    .replace('#include <lights_fragment_maps>', sky + maps)
}
