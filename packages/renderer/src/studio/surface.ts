import type { Triple } from '@partscope/fit/types'
import type { ReliefMaps } from '../recipes/types.ts'
import * as T from 'three'
import { resinGrid, bulkTextureData, resinHeader, resinFinish } from './resin.ts'
import { finishes, finishVersion } from './finishes.ts'
export { finishes }
export interface SurfaceOptions {
  source?: T.MeshStandardMaterial
  width?: number
  height?: number
  edgeContact?: boolean
  cemContact?: boolean
  stock?: T.ColorRepresentation | null
  angle?: number
  thickness?: number
  braid?: [number, number]
  cut?: number
  radial?: boolean
  direction?: number
  native?: boolean
  metalness?: number
  roughness?: number
  color?: T.ColorRepresentation
  keepColor?: boolean
}
export type SurfaceLibrary = ReturnType<typeof surfaceLibrary>

// One mipmapped linear tile per renderer. RG is signed micro-normal slope,
// B is roughness variation, A is a long-grain abrasive track. Filtering
// slopes before applying them avoids glitter at a distance. Generated only
// when a real surface compiles, never while exporting an offline GLB.
// The native transmission pass clears an otherwise transparent canvas
// to premultiplied half-white (RGB=.5, A=.5). A large case window then
// shows a white rectangle at every empty cutout. Reconstruct the opaque
// coverage before Beer-Lambert attenuation. The motion pass already
// samples our own transparent buffer and must not be corrected twice.
const calibrated = new WeakSet<T.MeshPhysicalMaterial>()
const glassChunk = T.ShaderChunk.transmission_pars_fragment.replace(
  'vec3 attenuatedColor =',
  `
 #ifndef PARTSCOPE_RESOLVED
   float clearFraction = clamp(2.0 * (1.0 - transmittedLight.a), 0.0, 1.0);
   transmittedLight.rgb = max(vec3(0.0), transmittedLight.rgb - vec3(0.5 * clearFraction));
   transmittedLight.a = 1.0 - clearFraction;
 #endif
 vec3 attenuatedColor =`,
)
// A flat viewing window is the last thin layer over the lit interior.
// Three's refraction buffer contains opaque surfaces only. Sampling it in a
// side panel would drop other transmissive parts (including RGB guides) and
// replace interior depth with glass depth in screen-space lighting.
const windows = new WeakSet<T.Material>()
export function caseWindow(material: T.Material, mesh: T.Mesh) {
  if (windows.has(material)) {
    mesh.renderOrder = 1000
    return true
  }
  if (
    !isPhysical(material) ||
    !(material.transmission >= 0.9) ||
    material.roughness > 0.15 ||
    material.transmissionMap ||
    material.emissive?.getHex() ||
    !mesh?.geometry
  )
    return false
  const geo = mesh.geometry
  if (!geo.boundingBox) geo.computeBoundingBox()
  const dims = geo
    .boundingBox!.getSize(new T.Vector3())
    .multiply(mesh.scale)
    .toArray()
    .map(Math.abs)
    .sort((a, b) => a - b)
  // Distinguish large clear panels from small windows and diffusers (metres).
  if (dims[1]! < 0.075 || dims[2]! < 0.12) return false
  windows.add(material)
  mesh.renderOrder = 1000
  const compile = material.onBeforeCompile,
    key = material.customProgramCacheKey()
  const pass = material.transmission
  material.transmission = 0
  material.transparent = true
  material.depthWrite = false
  material.forceSinglePass = true
  material.blending = T.CustomBlending
  material.blendSrc = T.OneFactor
  material.blendDst = T.OneMinusSrcAlphaFactor
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.uniforms.psPane = { value: pass }
    shader.fragmentShader =
      'uniform float psPane;\n' +
      shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
      float psCos=clamp(dot(normal,normalize(vViewPosition)),0.,1.);
      float psReflect=.04+.96*pow(1.-psCos,5.);
      float psThrough=psPane*dot(diffuseColor.rgb,vec3(.2126,.7152,.0722))*(1.-psReflect)*(1.-psReflect);
      outgoingLight=max(vec3(0.),outgoingLight-psPane*totalDiffuse);
      diffuseColor.a=clamp(1.-psThrough,0.,1.);
      #include <opaque_fragment>
    `,
      )
  }
  material.customProgramCacheKey = () => key + '-case-window-1'
  return true
}

export function caseGlass(material: T.Material) {
  if (!isPhysical(material) || !(material.transmission > 0) || calibrated.has(material)) return
  calibrated.add(material)
  const compile = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer)
    shader.fragmentShader = shader.fragmentShader.replace('#include <transmission_pars_fragment>', glassChunk)
  }
  material.customProgramCacheKey = () => key + '-case-glass-1'
}

function makeGrain() {
  const N = 256,
    noise = new Float32Array(N * N),
    data = new Uint8Array(N * N * 4)
  let seed = 786127
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    return (seed >>> 0) / 2147483648 - 1
  }
  for (let i = 0; i < N * N; i++) noise[i] = random()
  const h = (x: number, y: number) => noise[((y & 255) << 8) + (x & 255)]!
  const byte = (v: number) => Math.round(127.5 + 127.5 * Math.min(1, Math.max(-1, v)))
  for (let j = 0; j < N; j++) {
    const track = random()
    for (let i = 0; i < N; i++) {
      const q = (j * N + i) * 4
      data[q] = byte((h(i + 1, j) - h(i - 1, j)) * 0.52)
      data[q + 1] = byte((h(i, j + 1) - h(i, j - 1)) * 0.52)
      data[q + 2] = byte(h(i, j))
      data[q + 3] = byte(0.58 * track + 0.31 * h(i >> 4, j) + 0.11 * h(i, j))
    }
  }
  const tex = new T.DataTexture(data, N, N, T.RGBAFormat, T.UnsignedByteType)
  tex.name = 'PartScope · 工艺微法线与粗糙度'
  tex.generateMipmaps = true
  tex.wrapS = tex.wrapT = T.RepeatWrapping
  tex.minFilter = T.LinearMipmapLinearFilter
  tex.magFilter = T.LinearFilter
  tex.anisotropy = 4
  tex.colorSpace = T.NoColorSpace
  tex.needsUpdate = true
  return tex
}
// Grain in the bulk material is sampled by position rather than UV. A
// shared 64³ volume costs ~1.14 MiB with mip levels and is only allocated
// for a stage containing moulding compound or a finely blasted lid.
// RGB stores the signed gradient, A the intrinsic local density.
function makeBulk() {
  const size = resinGrid,
    data = bulkTextureData()
  const t = new T.Data3DTexture(data, size, size, size)
  t.name = 'PartScope · 封装体纹理'
  t.format = T.RGBAFormat
  t.type = T.UnsignedByteType
  t.minFilter = T.LinearMipmapLinearFilter
  t.magFilter = T.LinearFilter
  t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping
  t.generateMipmaps = true
  t.needsUpdate = true
  return t
}
const vertex = `
varying vec3 psLocal;
varying vec2 psUV;
uniform float psLength;
`
const position = `
 vec3 psP=transformed;
 #ifdef USE_INSTANCING
  psP=(instanceMatrix*vec4(psP,1.)).xyz;
 #endif
 psLocal=psP*psLength;
 psUV=uv;
`
// Stock parts may be scaled in their GLB and later grouped for multi-draw.
// Use the entire local-to-world basis for millimetres without moving the
// grain into world space as the batch or the part is rotated.
const stockPosition = position.replace(
  'psLocal=psP*psLength;',
  `
 mat4 psBasis=modelMatrix;
 #ifdef USE_BATCHING
  psBasis=psBasis*batchingMatrix;
 #endif
 psLocal=psP*psLength*vec3(length(psBasis[0].xyz),length(psBasis[1].xyz),length(psBasis[2].xyz));
`,
)
const header = `
varying vec3 psLocal;
varying vec2 psUV;
uniform sampler2D psMicro;
uniform vec4 psGrain;
uniform vec4 psCut;
uniform vec2 psBraid;
`
// Derive an orthonormal tangent frame from millimetre coordinates, even
// when the source asset has no UV or a UV atlas with mirrored islands.
// The label UV stays intact. The lighting lobe is normal to brush grooves.
const reliefHeader = `
uniform sampler2D psFront;
uniform sampler2D psBack;
uniform vec2 psExtent;
uniform vec2 psSides;
`
const reliefBody = `
 // Projection is in true front-board coordinates for both sides.
 // Only the horizontal solder-mask faces carry optical measurements.
 vec2 psCoord=vec2(psLocal.x,-psLocal.y)/psExtent;
 bool psReverse=cross(psDx,psDy).z<0.;
 vec3 psControl=psReverse?texture2D(psBack,psCoord).rgb:texture2D(psFront,psCoord).rgb;
 float psCertain=psControl.b*(psReverse?psSides.y:psSides.x)*step(psAbs.x+psAbs.y,psAbs.z);
 vec2 psRaw=(psControl.rg*255.-128.)/32.*psCertain;
 float psH=clamp(psRaw.x,-2.,2.)*.020;
 vec2 psHeightGrad=vec2(dFdx(psH),dFdy(psH));
 float psDet=psGx.x*psGy.y-psGx.y*psGy.x;
 float psInv=psSign/max(1.e-7,abs(psDet));
 vec2 psDelta=vec2(dot(psHeightGrad,vec2(psGy.y,-psGx.y)),dot(psHeightGrad,vec2(-psGy.x,psGx.x)))*psInv;
 psSlope-=clamp(psDelta,vec2(-.25),vec2(.25))/max(.001,psGrain.y);
 roughnessFactor+=.075*clamp(psRaw.y,-2.,2.);
`
// The original part coordinates survive orbit, rotation and explosion.
// Estimate the gradient in the screen-space tangent frame. At any point
// on the shell, the print face and the bevel sample the same 3D field.
const packageHeader =
  resinHeader +
  `
uniform float psDensity;
uniform vec3 psBody;
`
// Optional top markings on normalised stock with no UV. The atlas is
// owned by the scene. A WeakMap keeps the material JSON free of GPU data.
const etched = new WeakMap<T.Material, { map: T.Texture; code: string; rect: T.Vector4; size: T.Vector3 }>()
export function markMould(
  material: T.Material,
  {
    map,
    box,
    extent,
    code,
  }: { map: T.Texture; box: [number, number, number, number]; extent: Triple; code: string },
) {
  if (material?.userData?.finish !== 'mould') throw Error('激光字层需要对应的塑封表面')
  const before = etched.get(material)
  if (before) {
    if (before.code !== code || before.map !== map) throw Error('同一共享封装对应了不同字层')
    return
  }
  etched.set(material, { code, map, rect: new T.Vector4(...box), size: new T.Vector3(...extent) })
  material.needsUpdate = true
}
const etchHeader = `
uniform sampler2D psLaser;
uniform vec4 psWindow;
uniform vec3 psFace;
`
const laserGrain = `
  vec2 uvFace=psLocal.xy/psFace.xy+.5;
  vec2 limited=clamp(uvFace,vec2(.002),vec2(.998));
  vec4 mark=texture2D(psLaser,psWindow.xy+limited*psWindow.zw);
  float exposed=smoothstep(psFace.z-.013,psFace.z-.002,psLocal.z);
  float ink=mark.a*exposed;
  diffuseColor.rgb=mix(diffuseColor.rgb,mark.rgb,ink);
`
const packageGrain = `
 vec3 psVoxel=psLocal*(2.58/psGrain.x);
 vec4 psLayer=texture(psBulk,psVoxel)*2.-1.;
 vec4 psBlot=texture(psBulk,psVoxel.yzx*.413+vec3(.12,.33,.55))*2.-1.;
 vec4 psFine3=texture(psBulk,psVoxel.zxy*1.751+vec3(.71,.49,.79))*2.-1.;
 vec3 psField=psLayer.xyz*1.7+psBlot.zxy*.58+psFine3.yzx*.71;
 float psD=psGx.x*psGy.y-psGy.x*psGx.y;
 float psScale=psSign/max(1.e-14,abs(psD));
 vec3 psTU=normalize((psDx*psGy.y-psDy*psGx.y)*psScale);
 vec3 psTV=normalize((psDy*psGx.x-psDx*psGy.x)*psScale);
 psSlope=vec2(dot(psTU,psField),dot(psTV,psField))*mix(1.,1.72,psDensity);
 float psFiller=psLayer.a+psBlot.a*.49+psFine3.a*.58;
 psVariation=psFiller*1.57;
 if(psDensity>.9){
  vec4 field=psResinField(psLocal);
  float ink=psInkAmount(diffuseColor.rgb,psBody);
  vec2 slope=vec2(dot(psTU,field.xyz),dot(psTV,field.xyz));
  // Release-agent stipple on the unmarked resin. Laser marking roughens
  // the surface, softens the glint and leaves a fine shoulder at each edge.
  vec2 inkGrad=vec2(dFdx(ink),dFdy(ink));
  vec2 etch=vec2(dot(inkGrad,vec2(psGy.y,-psGx.y)),dot(inkGrad,vec2(-psGy.x,psGx.x)))*psScale;
  psSlope=(slope*(.595-.184*ink)+clamp(etch*.004,vec2(-.12),vec2(.12)))/max(psGrain.y,.001);
  roughnessFactor=psResinRoughness(field,ink);
  psVariation=0.;
  diffuseColor.rgb=psResinColor(diffuseColor.rgb,field,ink);
 }else{
  diffuseColor.rgb*=max(.25,1.+psFiller*(.047+.345*psDensity));
 }
`
// Surface crown at the boundary of a plated land. The independent front
// and back rows are staggered by a half pitch. This shading is restricted
// to a keyed M.2 contact mesh, including the covered shoulders within
// its 20 micrometre deposit. Do not emboss the surrounding solder mask.
const cardLip = `
 if(psAbs.z>max(psAbs.x,psAbs.y)){
  float q=fract(psLocal.y*2.+(psLocal.z>0.?0.:.5))-.5;
  float crossEdge=2.*q;
  float smoothEdge=1.-smoothstep(.025,.114,abs(psGx.x)+abs(psGy.x));
  // psCut rotates +90 degrees. -local Y is tangent U.
  float rolled=sign(q)*smoothstep(.48,.698,abs(crossEdge));
  psSlope.x-=(.028*crossEdge+.26*rolled*smoothEdge)/psGrain.y;
  roughnessFactor+=.031*abs(crossEdge);
 }
`
// 1.00 mm CEM centres are at half millimetres in the local 84.3 mm
// coordinate frame. Round only the outer edge of the 0.60 mm gold land.
// Gaps, holes, the reduced-length pads and the lead-in come from the solid.
const carrierGrid = `
 // Period and axes extracted from a blank 301 x 84 patch on GB203.
 // Work on the front sheet only. Blur at sub-pixel density.
 if(psAbs.z>max(psAbs.x,psAbs.y)&&psLocal.z>0.){
  vec2 grid=mat2(.924,-.383,.383,.924)*psLocal.xy*2.;
  vec2 g=fract(grid+.5)-.5;
  float aa=clamp(max(length(psGx),length(psGy))*1.45,.005,.31);
  float dotValue=1.-smoothstep(.115-aa,.125+aa,length(g));
  dotValue*=1.-smoothstep(.094,.32,aa);
  diffuseColor.rgb+=vec3(.0002,.106,.136)*dotValue;
  roughnessFactor+=.042*dotValue;
 }
`
const cemLip = `
 if(psAbs.z>max(psAbs.x,psAbs.y)){
   float across=fract(psLocal.x)-.5;
   float filterWidth=abs(psGx.x)+abs(psGy.x);
   float shoulder=smoothstep(.224,.3,abs(across));
   float visible=1.-smoothstep(.064,.255,filterWidth);
   psSlope.x+=(.053*across+sign(across)*.235*shoulder*visible)/psGrain.y;
   roughnessFactor+=.035*shoulder;
 }
`
const slopes = `
 vec3 psDx=dFdx(psLocal),psDy=dFdy(psLocal);
 vec3 psAbs=abs(cross(psDx,psDy));
 vec2 psQ=psAbs.z>=max(psAbs.x,psAbs.y)?psLocal.xy:(psAbs.y>psAbs.x?psLocal.xz:psLocal.yz);
 psQ=mat2(psCut.x,psCut.y,-psCut.y,psCut.x)*psQ;
 if(psBraid.x>0.)psQ=psUV*psBraid;
 vec2 psGx=dFdx(psQ),psGy=dFdy(psQ);
 vec3 psVx=dFdx(-vViewPosition),psVy=dFdy(-vViewPosition);
 float psSign=psGx.x*psGy.y>=psGy.x*psGx.y?1.:-1.;
 vec3 psU=psSign*(psVx*psGy.y-psVy*psGx.y);
 vec3 psV=psSign*(psVy*psGx.x-psVx*psGy.x);
 vec3 psBackup=abs(normal.z)<.85?vec3(0.,0.,1.):vec3(0.,1.,0.);
 psU=psU-normal*dot(psU,normal);
 psU=dot(psU,psU)>1.e-26?normalize(psU):normalize(cross(psBackup,normal));
 psV=normalize(cross(normal,psU))*(dot(cross(normal,psU),psV)>=0.?1.:-1.);
 // Work in this part's own frame so exploded parts carry their texture.
 float psR=length(psQ);
 vec2 psDir=psCut.w>.5&&psR>.0001?psQ/psR:vec2(0.,1.);
 vec4 psFine=texture2D(psMicro,psQ/psGrain.x)*2.-1.;
 vec4 psBroad=texture2D(psMicro,(psQ*.162+vec2(.931,1.28))/psGrain.x)*2.-1.;
 float psTrack=psFine.a;
 float psStep=psCut.w>.5?psR:psQ.y;
 float psW=max(abs(psGx.y),abs(psGy.y));
 if(psCut.w>.5)psW=max(length(psGx),length(psGy));
 if(psCut.z>.0001){
   float psCutMix=1.-smoothstep(.1,.55,psW/psCut.z);
   psTrack=mix(psTrack*.45,sin(6.2831853*psStep/psCut.z)*.72+psFine.b*.22,psCutMix);
 }
 vec2 psSlope=psFine.rg*(1.-psGrain.w*.75)+psBroad.rg*.26+psDir*psTrack*psGrain.w*1.66;
 float psVariation=psFine.b*.55+psBroad.b*.35+psTrack*psGrain.w*.94;
 if(psBraid.x>0.){
   vec2 thread=6.2831853*vec2(psQ.x+psQ.y,psQ.x-psQ.y)/.94;
   float visible=1.-smoothstep(.09,.48,max(length(psGx),length(psGy)));
   psSlope+=visible*vec2(sin(thread.x)+sin(thread.y),sin(thread.x)-sin(thread.y))*.82;
   psVariation+=visible*(cos(thread.x)+cos(thread.y))*.38;
 }
 //PS_OPTICAL
 normal=normalize(normal+psGrain.y*(psU*psSlope.x+psV*psSlope.y));
 roughnessFactor=clamp(roughnessFactor+psGrain.z*psVariation,.045,1.);
 #ifdef USE_ANISOTROPY
   vec3 psGrind=psU*psDir.x+psV*psDir.y;
   vec3 psAcross=normalize(psGrind-normal*dot(psGrind,normal));
   tbn=mat3(psAcross,normalize(cross(normal,psAcross)),normal);
 #endif
`

// One instance per stage or per component model. No global WebGL resources.
export function surfaceLibrary(mm = 1, relief: ReliefMaps | null = null) {
  let atlas: ReturnType<typeof makeGrain> | null = null,
    bulk: ReturnType<typeof makeBulk> | null = null
  // All solder mask variants in this scene read the same live uniforms, even
  // after a cached shader is recompiled. The scene owns the texture lifetime.
  const opticalState = relief && {
    psFront: { value: null as T.Texture | null },
    psBack: { value: null as T.Texture | null },
    psExtent: { value: new T.Vector2(1, 1) },
    psSides: { value: new T.Vector2(0, 0) },
  }
  function setRelief({ front, back, width, height }: ReliefMaps = {}) {
    if (!opticalState) return
    const { psFront, psBack, psExtent, psSides } = opticalState
    psFront.value = front || back || null
    psBack.value = back || front || null
    psExtent.value.set(width || 1, height || 1)
    psSides.value.set(front ? 1 : 0, back ? 1 : 0)
  }
  if (relief) setRelief(relief)
  const substitutions = new WeakMap<T.MeshStandardMaterial, Map<string, T.MeshStandardMaterial>>()
  function finish(
    id: string,
    color?: T.ColorRepresentation,
    options: SurfaceOptions = {},
  ): T.MeshStandardMaterial {
    const f = Object.hasOwn(finishes, id) && finishes[id as keyof typeof finishes]
    if (!f) throw Error('未配置表面 ' + id)
    const {
      source,
      angle = f.angle || 0,
      thickness = 1,
      braid,
      cut = f.cut || 0,
      radial = f.radial,
    } = options
    const strength = options.direction ?? f.direction ?? 0
    const advanced = !!(f.coat || strength || f.through || f.ior)
    const m = options.native
      ? source!.clone()
      : advanced
        ? new T.MeshPhysicalMaterial()
        : new T.MeshStandardMaterial()
    if (source && !options.native) {
      T.MeshStandardMaterial.prototype.copy.call(m, source)
      // StandardMaterial.copy resets defines even for a physical recipient.
      if (advanced) m.defines = { ...m.defines, PHYSICAL: '' }
    }
    m.color.set(color ?? f.color)
    m.metalness = options.metalness ?? f.metalness
    m.roughness = options.roughness ?? f.roughness
    m.name = source?.name || id
    m.userData = { ...m.userData, finish: id, manufacture: f.title }
    if (isPhysical(m) && !options.native) {
      m.ior = f.ior || 1.5
      m.clearcoat = f.coat || 0
      m.clearcoatRoughness = f.coatRoughness ?? 0.2
      m.anisotropy = strength
      if (f.through) {
        m.transmission = f.through
        m.thickness = thickness / mm
        m.attenuationColor.set(f.attenuation!)
        m.attenuationDistance = f.distance! / mm
        m.transparent = false
        m.opacity = 1
        m.depthWrite = true
      }
    }
    const radians = (angle * Math.PI) / 180
    const optical = !!relief && id === 'mask'
    const wrapped = id === 'mould' || id === 'lid'
    m.customProgramCacheKey = () =>
      finishVersion +
      (optical
        ? '-relief'
        : etched.has(m)
          ? '-etch1'
          : wrapped
            ? '-volume1'
            : id === 'carrier203'
              ? '-grid1'
              : options.cemContact
                ? '-cem1'
                : options.edgeContact
                  ? '-card1'
                  : '')
    m.onBeforeCompile = (s) => {
      atlas ??= makeGrain()
      s.uniforms.psMicro = { value: atlas }
      if (wrapped) {
        bulk ??= makeBulk()
        s.uniforms.psBulk = { value: bulk }
        s.uniforms.psDensity = { value: id === 'mould' ? 1 : 0.275 }
        s.uniforms.psCast = { value: new T.Vector2(...resinFinish(options.width ?? 0, options.height ?? 0)) }
        s.uniforms.psBody = { value: new T.Color(options.stock || 0) }
      }
      const print = etched.get(m)
      if (print) {
        s.uniforms.psLaser = { value: print.map }
        s.uniforms.psWindow = { value: print.rect }
        s.uniforms.psFace = { value: print.size }
      }
      if (optical) Object.assign(s.uniforms, opticalState)
      s.uniforms.psLength = { value: mm }
      s.uniforms.psGrain = {
        value: new T.Vector4(f.grainScale || 11, f.grain, f.variation, Math.min(1, strength * 1.62)),
      }
      s.uniforms.psCut = { value: new T.Vector4(Math.cos(radians), Math.sin(radians), cut, radial ? 1 : 0) }
      s.uniforms.psBraid = { value: new T.Vector2(...(braid || [0, 0])) }
      const local = options.native ? stockPosition : position
      s.vertexShader =
        vertex + s.vertexShader.replace('#include <project_vertex>', local + '\n#include <project_vertex>')
      const grain = print
        ? packageGrain.replace('float ink=psInkAmount(diffuseColor.rgb,psBody);', laserGrain)
        : packageGrain
      const body = optical
        ? reliefBody
        : wrapped
          ? grain
          : id === 'carrier203'
            ? carrierGrid
            : options.cemContact
              ? cemLip
              : options.edgeContact
                ? cardLip
                : ''
      const uniforms = (print ? etchHeader : '') + (optical ? reliefHeader : wrapped ? packageHeader : '')
      s.fragmentShader =
        uniforms +
        header +
        s.fragmentShader.replace(
          '#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\n' + slopes.replace('//PS_OPTICAL', body),
        )
    }
    if (options.native) {
      const key = m.customProgramCacheKey
      m.customProgramCacheKey = () => key() + '-native-metric'
    }
    return m
  }
  function apply(m: T.Material, id: string, opt: SurfaceOptions = {}) {
    if (!isStandard(m) || !id || !Object.hasOwn(finishes, id) || m.userData.finish === id) return m
    let cache = substitutions.get(m)
    if (!cache) {
      cache = new Map()
      substitutions.set(m, cache)
    }
    const key = id + ' ' + JSON.stringify(opt)
    if (cache.has(key)) return cache.get(key)!
    const color = opt.color ?? (m.map || opt.keepColor ? m.color : undefined)
    const fresh = finish(id, color, { source: m, ...opt })
    cache.set(key, fresh)
    return fresh
  }
  return {
    finish,
    apply,
    setRelief,
    dispose() {
      setRelief()
      atlas?.dispose()
      bulk?.dispose()
      atlas = bulk = null
    },
  }
}

// The two calibrated boards have stable authored material IDs. Dark coatings,
// coloured USB inserts and legends retain their authored tint or ink map.
const boardRoles = new Map(
  Object.entries({
    maskF: 'mask',
    maskB: 'mask',
    pcb: 'mask',
    core: 'fr4Cut',
    laminate: 'fr4Cut',
    copper: 'copper',
    tin: 'solder',
    gold: 'hardGold',
    gold2: 'groundGold',
    nickel: 'nickel',
    silver: 'steel',
    hard: 'polymer',
    nylon: 'connector',
    resin: 'mould',
    contact: 'goldPin',
    gunmetal: 'anodized',
    titan: 'anodized',
    blackmetal: 'blackAnodized',
    steel: 'steel',
    rubber: 'rubber',
    jade: 'packageBase',
    die: 'silicon',
    silicon: 'mould',
    ferrite: 'ferrite',
    choke: 'ferrite',
    mill: 'cnc',
    ceramic: 'ceramic',
    usbRed: 'connector',
    usbGreen: 'connector',
    usbPurple: 'connector',
    brushed: 'brushed',
    anodized: 'anodized',
    metal: 'pressedAl',
    champagne: 'nickelBrass',
    alloy: 'aluminium',
    ceram: 'ceramic',
    rearAlloy: 'brushed',
    stamped: 'steel',
    satinSteel: 'steel',
    ilm: 'steel',
    socket: 'connector',
    land: 'goldPin',
    organic: 'packageBase',
    mirrorDie: 'silicon',
    blackchrome: 'blackAnodized',
    metallid: 'brushed',
    graphite: 'blackAnodized',
    insideFin: 'pressedAl',
    aluFin: 'pressedAl',
    brightcut: 'cnc',
    arGlass: 'glass',
    stamp: 'steel',
    surfaceRotor: 'blade',
    smoke: 'smoke',
  }),
)
const preserve = new Set([
  'mask',
  'fr4Cut',
  'fr4',
  'mould',
  'lid',
  'ink',
  'foil',
  'paint',
  'ferrite',
  'ceramic',
  'packageBase',
  'anodized',
  'blackAnodized',
  'polymer',
  'connector',
  'blade',
  'rubber',
])
// A moulded package is an optical volume, not a top-face image. This
// entry point is shared by the inspector, live stream and released GLBs.
// Three can cross bundle boundaries, so use its material tags for narrowing.
export function isStandard(m: object): m is T.MeshStandardMaterial {
  return !!m && 'isMeshStandardMaterial' in m && m.isMeshStandardMaterial === true
}
export function isPhysical(m: object): m is T.MeshPhysicalMaterial {
  return !!m && 'isMeshPhysicalMaterial' in m && m.isMeshPhysicalMaterial === true
}
export function packageFinish<M extends object, R>(
  lib: { apply: (material: M, id: string, options: SurfaceOptions) => R },
  m: M,
): M | R {
  if (!isStandard(m) || m.transparent || m.metalness > 0.25 || (isPhysical(m) && m.transmission > 0)) return m
  const tag: unknown = m.userData?.partscopeSurface
  if (tag ? tag !== 'mould' : !/(^|[._-])(mould|epoxy|resin)$/i.test(m.name)) return m
  const mm: unknown = m.userData?.partscopeStockMM
  const [width, height] =
    Array.isArray(mm) &&
    mm.length >= 2 &&
    mm.slice(0, 2).every((n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0)
      ? [Number(mm[0]), Number(mm[1])]
      : []
  return lib.apply(m, 'mould', {
    native: true,
    keepColor: true,
    metalness: m.metalness,
    roughness: m.roughness,
    width,
    height,
  })
}
// Only add a micro-normal when the author supplied an identifiable finish
// without texture detail. The original reflectance, UV artwork and PBR
// layers (including clear coat) remain on the cloned native material.
export function stockFinish(lib: SurfaceLibrary, m: T.MeshStandardMaterial) {
  const packaged = packageFinish(lib, m)
  if (packaged !== m) return packaged
  if (
    m.userData.finish ||
    m.userData.partscopeSurface ||
    m.userData.partscopeLight ||
    m.userData.partscopeDiffuser ||
    m.userData.partscopeMark ||
    m.transparent ||
    m.opacity < 1 ||
    m.alphaTest > 0 ||
    m.alphaMap ||
    m.emissiveMap ||
    m.emissive.getHex() !== 0 ||
    m.normalMap ||
    m.bumpMap ||
    m.metalnessMap ||
    m.roughnessMap ||
    m.displacementMap ||
    (isPhysical(m) && (m.transmission > 0 || m.clearcoatNormalMap)) ||
    m.onBeforeCompile !== T.Material.prototype.onBeforeCompile
  )
    return m
  const role =
    m.name
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .at(-1) ?? ''
  let id: keyof typeof finishes | undefined
  if (m.metalness >= 0.5) {
    if (/^(polish|polished|chrome)$/.test(role)) id = 'polished'
    else if (/^(anodized|anode|oxide|goldsatin|satin|roof)$/.test(role)) id = 'satinAl'
    else if (/^(bright|edgegold|edgeal|cnc)$/.test(role)) id = 'cnc'
    else if (/^(brushed|machined|turned)$/.test(role)) id = 'brushed'
    else if (/^(steel|blacksteel|darksteel)$/.test(role)) id = 'steel'
    else if (role === 'nickel') id = 'nickel'
    else if (role === 'hub') id = 'radialHub'
  } else if (m.metalness < 0.2 && m.roughness >= 0.3) {
    if (/^(blade|vane|sterrox|lcp)$/.test(role)) id = 'rotorPA'
    else if (/^(abs|plastic|polymer)$/.test(role)) id = 'polymer'
    else if (role === 'rubber') id = 'rubber'
  }
  return id
    ? lib.apply(m, id, { native: true, keepColor: true, metalness: m.metalness, roughness: m.roughness })
    : m
}

export function glbFinish(
  lib: SurfaceLibrary,
  m: T.Material,
  owner: string,
  standard: string | undefined,
  exhibit: boolean,
  sheet?: Pick<SurfaceOptions, 'stock' | 'width' | 'height'>,
  m2 = false,
) {
  if (!isStandard(m) || (!standard && !exhibit)) return m
  // Coated display GLBs retain closed, typed material names even outside
  // the workshop. Original signed assembly data is never rewritten here.
  const stamped = /^PartScope\.(mould|lid)\.(?:face|shell)$/.exec(m.name)?.[1]
  let id =
    m.name === 'PartScope.brushedFoil' ? 'brushedFoil' : (stamped ?? standard ?? boardRoles.get(m.name))
  if (!id || m.userData?.finish || 'isShaderMaterial' in m) return m
  if (!standard) {
    if (
      /BATTERY|COIN|CR2032/.test(owner) &&
      ['steel', 'silver', 'nickel', 'metal', 'satinSteel'].includes(m.name)
    )
      id = 'battery'
    if (/VRM_CAPS|VIN_CAP|ELECTROLYTIC/.test(owner) && m.name === 'gunmetal') id = 'capacitor'
    if (m.name === 'tin' && /(PINS|HEADER)/.test(owner)) id = 'pin'
  }
  if (m.transparent && !finishes[id as keyof typeof finishes]?.through) return m
  // The translucent optical stacks in the two RGB light guides have their
  // own thickness and emission shaders; never treat a printed legend as glass.
  if (m2 && owner === 'fingers' && id === 'hardGold')
    return lib.apply(m, id, { edgeContact: true, roughness: 0.267, angle: 90, direction: 0.21 })
  const keepColor =
    preserve.has(id) ||
    ['brushed', 'aluminium', 'cnc', 'pressedAl', 'capacitor', 'nickelBrass', 'steel'].includes(id)
  return lib.apply(m, id, {
    keepColor,
    stock: m.map ? sheet?.stock : null,
    width: sheet?.width,
    height: sheet?.height,
    roughness: m.roughnessMap ? m.roughness : undefined,
    metalness: m.metalnessMap ? m.metalness : undefined,
    angle: ['rearAlloy', 'stamped'].includes(m.name) ? 90 : undefined,
    thickness: m.name === 'arGlass' ? 1.4 : 1,
  })
}
