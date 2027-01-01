import type { Triple } from '@partscope/fit/types'
import type { StudioState, StudioSettings, FrameTrace } from './types.ts'
import type { PerspectiveCamera } from 'three'
import { filmOutput, subpixelSamples } from './antialias.ts'
import * as T from 'three'
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js'
import { loadProbe, warmScene } from './probe.ts'
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js'
RectAreaLightUniformsLib.init()

// Linear HDR buffer, spiral depth gather, screen-space diffuse bounce,
// bilateral resolve and emissive bloom in a single linear lighting pipeline.
const vertexShader = `
varying vec2 coord;
void main(){coord=uv;gl_Position=vec4(position.xy,0.,1.);}
`
const common = `
varying vec2 coord;
uniform sampler2D colorTex;
uniform highp sampler2D depthTex;
uniform vec2 unit;
uniform float n,f,localScale;
uniform bool ortho;
float viewDepth(float d){
 return (ortho?mix(n,f,d):n*f/(f-d*(f-n)))/localScale;
}
ivec2 depthPixel(vec2 uv){
 ivec2 size=textureSize(depthTex,0);
 return clamp(ivec2(uv*vec2(size)),ivec2(0),size-1);
}
float distanceAt(vec2 uv){
 return viewDepth(texelFetch(depthTex,depthPixel(uv),0).x);
}
`
const indirect =
  common +
  `
uniform vec2 slopes;
uniform float phase;
// The indirect pass runs below the depth buffer's resolution. Reconstruct
// both XY and Z at the same depth texel, including the tangent stencil.
vec3 vp(ivec2 pixel){
 vec2 uv=(vec2(pixel)+.5)*unit;
 float z=viewDepth(texelFetch(depthTex,pixel,0).x);
 return vec3((uv*2.-1.)*slopes*(ortho?1./localScale:z),-z);
}
vec3 tangent(ivec2 pixel,ivec2 d,vec3 p){
 ivec2 last=textureSize(depthTex,0)-1;
 if(any(greaterThan(pixel+d,last)))return p-vp(max(pixel-d,ivec2(0)));
 if(any(lessThan(pixel-d,ivec2(0))))return vp(pixel+d)-p;
 vec3 a=vp(pixel+d)-p;
 vec3 b=p-vp(pixel-d);
 return abs(a.z)<abs(b.z)?a:b;
}
void main(){
 ivec2 pixel=depthPixel(coord);
 vec3 p=vp(pixel);
 if(-p.z>f*.98/localScale){gl_FragColor=vec4(0.);return;}
 vec3 N=normalize(cross(tangent(pixel,ivec2(1,0),p),tangent(pixel,ivec2(0,1),p)));
 float seed=fract(phase+52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
 float theta=seed*6.283;
 vec2 dir=vec2(sin(theta),cos(theta));
 vec3 bounce=vec3(0.);
 float occ=0.;
 float span=clamp(56./((ortho?1./localScale:-p.z)*slopes.y*2.*unit.y),9.,95.);
 for(int j=0;j<40;j++){
   dir=mat2(-.73737,-.67549,.67549,-.73737)*dir;
   float r=(float(j)+seed)/40.;
   vec2 uv=coord+dir*(1.6+span*r*r)*unit;
   vec3 delta=vp(depthPixel(uv))-p;
   float dist=length(delta);
   float gain=max(0.,dot(delta,N)/max(.01,dist)-.085)*(1.-smoothstep(2.,77.,dist));
   occ+=gain;
   bounce+=min(textureLod(colorTex,uv,0.).rgb,vec3(6.))*gain;
 }
 gl_FragColor=vec4(bounce/40.,clamp(occ*.072,0.,.67));
}`
const blur = `
varying vec2 coord;uniform sampler2D source;
uniform vec2 axis;
void main(){
 vec3 sum=vec3(0.);
 for(int i=-6;i<7;i++){
  float k=float(i);
  vec3 v=texture2D(source,coord+axis*k).rgb;
  #ifdef THRESHOLD
   float lum=max(max(v.r,v.g),v.b);
   #ifdef OPTICAL
   float chroma=(lum-min(v.b,min(v.r,v.g)))/max(lum,.001);
   v=min(v,vec3(4.7))*smoothstep(1.45,3.8,lum)*(.26+.74*smoothstep(.22,.73,chroma));
   #else
   float chroma=(max(v.b,v.r)-min(v.r,v.g))/max(lum,.001);
   v=min(v,vec3(2.25))*smoothstep(.74,1.6,lum)*smoothstep(.29,.70,chroma)*smoothstep(.46,.85,v.b/max(lum,.001));
   #endif
  #endif
  sum+=v*exp(-k*k*.063);
 }
 gl_FragColor=vec4(sum/6.97,1.);
}
`
const combine =
  common +
  `
uniform sampler2D scatter,halo;
uniform sampler2D history;
uniform float past;
uniform bool sweep;
uniform bool useAO,useGI,useGlow;
uniform float haloGain;
void main(){
 vec4 sampleColor=texture2D(colorTex,coord);
 vec3 c=sampleColor.rgb;
 if(sweep){
  vec2 p=(coord-vec2(.33,.75))*vec2(.93,.79);
  vec3 paper=vec3(.625,.632,.645)*(1.-min(.43,dot(p,p)*.61));
  c+=paper*(1.-sampleColor.a);
  sampleColor.a=1.;
 }
 if(sampleColor.a>.001&&(useAO||useGI)){
  float center=distanceAt(coord);
  vec4 b=vec4(0.);float total=0.;
  for(int x=-1;x<=1;x++)for(int y=-1;y<=1;y++){
   vec2 uv=coord+unit*vec2(float(x),float(y))*2.5;
   float k=1./(1.+abs(distanceAt(uv)-center)*.74);
   b+=textureLod(scatter,uv,0.)*k;total+=k;
  }
  b/=max(total,.001);
  if(useAO)c*=1.-b.a*.86;
  if(useGI)c+=b.rgb*(.28+min(c,vec3(.6))*.66);
 }
 vec3 bloom=useGlow?texture2D(halo,coord).rgb*haloGain:vec3(0.);
 #ifdef OPTICAL
 c+=bloom*.209;
 #else
 c+=bloom*.35;
 #endif
 float alpha=min(1.,sampleColor.a+max(max(bloom.r,bloom.g),bloom.b)*.34);
 #ifdef OPTICAL
 c*=vec3(1.003,1.,.987);
 c+=vec3(.0011,.00114,.00118)*sampleColor.a*(1.-smoothstep(.0,.12,max(max(c.r,c.g),c.b)));
 #else
 c*=vec3(1.012,1.,.975);
 c+=vec3(.0011,.00114,.00118)*sampleColor.a*(1.-smoothstep(.0,.14,max(max(c.r,c.g),c.b)));
 #endif
 gl_FragColor=vec4(c,alpha);
 if(past>0.)gl_FragColor=mix(gl_FragColor,texture2D(history,coord),past);
}`
export function studio(
  renderer: T.WebGLRenderer,
  scene: T.Scene,
  camera: PerspectiveCamera | T.OrthographicCamera,
  state: StudioState,
  settings: StudioSettings,
  ready: (success: boolean) => void,
  scale = 1,
) {
  const exhibit = settings.exhibit
  const hdr = renderer.extensions.has('EXT_color_buffer_float')
  let closed = false,
    ibl: T.WebGLRenderTarget | undefined
  const generator = new T.PMREMGenerator(renderer)
  generator.compileEquirectangularShader()
  const source = settings.probe || globalThis.window?.PS_ASSETS?.studio || './assets/studio.hdr'
  const abortProbe = loadProbe(
    source,
    (t) => {
      if (!closed) {
        // Compress only exceptional hot pixels in the probe before convolution.
        const d = t.image.data as Uint16Array
        for (let i = 0; i < d.length; i += 4) {
          const k = Math.max(d[i]!, d[i + 1]!, d[i + 2]!)
          if (k < 0x4800) continue
          const v = T.DataUtils.fromHalfFloat(k)
          const response = (8 + 18 * (1 - Math.exp((8 - v) / 18))) / v
          for (let j = i; j < i + 3; j++)
            d[j]! = T.DataUtils.toHalfFloat(T.DataUtils.fromHalfFloat(d[j]!) * response)
        }
        ibl = generator.fromEquirectangular(t)
        scene.environment = ibl.texture
        scene.environmentIntensity = exhibit ? 0.425 : 0.44
        ready(true)
      }
      generator.dispose()
    },
    () => {
      if (!closed) {
        generator.dispose()
        fill.intensity = 3.3
        ready(false)
      }
    },
  )
  const key = new T.DirectionalLight(0xfff7ef, 1.83)
  key.position.set(-0.76, 0.49, 0.77)
  key.castShadow = true
  const span = settings.shadowRadius || 0.305
  Object.assign(key.shadow.camera, {
    left: -span,
    right: span,
    top: span,
    bottom: -span,
    near: 0.37,
    far: 1.98,
  })
  key.shadow.camera.updateProjectionMatrix()
  const shadowResolution = Math.min(renderer.capabilities.maxTextureSize, settings.shadowResolution || 3072)
  key.shadow.mapSize.set(shadowResolution, shadowResolution)
  key.shadow.bias = -0.000034 * Math.min(1, span / 0.18)
  key.shadow.normalBias = 0.000095 * Math.min(1, span / 0.18)
  key.shadow.radius = 4.5
  const box = (pos: Triple, size: [number, number], power: number, color: number) => {
    const sizeFactor = settings.lightScale || 1
    const b = new T.RectAreaLight(color, power, size[0] * sizeFactor, size[1] * sizeFactor)
    b.position.set(...pos).multiplyScalar(sizeFactor)
    b.lookAt(0, 0, 0)
    scene.add(b)
    return b
  }
  const fill = box([0.31, -0.08, 0.26], [0.34, 0.24], 2.12, 0xe6efff)
  const strip = box([0.21, 0.41, -0.33], [0.75, 0.072], 6.4, 0xe0eaff)
  const softbox = box([-0.27, 0.31, 0.48], [0.47, 0.235], 2.48, 0xfff8ee)
  const kicker = box([-0.44, -0.17, 0.11], [0.034, 0.475], 5.25, 0xf9f9ff)
  if (exhibit) {
    key.color.set(0xfff3e3)
    key.intensity = 1.74
    key.position.set(-0.66, 0.64, 0.81)
    key.shadow.normalBias = 0.000072
    key.shadow.radius = 3.6
    fill.color.set(0xe3eeff)
    fill.intensity = 2.7
    strip.intensity = 8.7
    strip.color.set(0xe7f0ff)
    softbox.width = 0.41 * (settings.lightScale || 1)
    softbox.height = 0.26 * (settings.lightScale || 1)
    softbox.intensity = 3.56
    kicker.width = 0.059 * (settings.lightScale || 1)
    kicker.height = 0.64 * (settings.lightScale || 1)
    kicker.intensity = 6.72
  }
  scene.add(key, key.target)
  type Lamp = [T.DirectionalLight | T.RectAreaLight, T.Vector3]
  const lamps = [key, fill, strip, softbox, kicker].map((light): Lamp => [light, light.position.clone()])
  if (exhibit) {
    const catches = [
      box([0.25, -0.26, 0.54], [0.125, 0.74], 3.6, 0xf7fbff),
      box([-0.33, 0.19, 0.23], [0.39, 0.05], 6.48, 0xfff5e7),
    ]
    lamps.push(...catches.map((light): Lamp => [light, light.position.clone()]))
  }
  // A tall neutral card on either side keeps a narrow rear gold bank
  // readable during free orbit. Their reflection slides under the same
  // light controls as the key. No emissive colour on the contacts.
  const cards: T.RectAreaLight[] = []
  function goldCards(enabled?: boolean) {
    if (enabled && !cards.length)
      for (const side of [-1, 1]) {
        const panel = settings.cemEdge
          ? box([-0.054 * side, 0.056, 0.512 * side], [0.356, 0.59], 0.72, 0xfffcf4)
          : box([-0.069 * side, 0.047, 0.505 * side], [0.249, 0.621], 0.697, 0xfff9ed)
        lamps.push([panel, panel.position.clone()])
        cards.push(panel)
      }
    for (const panel of cards) panel.visible = !!enabled
  }
  goldCards(settings.m2Edge || settings.cemEdge)
  const verticalAxis = new T.Vector3(0, 1, 0)
  let lastYaw: number | undefined,
    macroFill = false
  const inspectionFill = new T.Vector3(0.13, -0.024, 0.31)
  const buffer = (withDepth = false) =>
    new T.WebGLRenderTarget(1, 1, {
      type: hdr ? T.HalfFloatType : T.UnsignedByteType,
      depthBuffer: withDepth,
      depthTexture: withDepth ? new T.DepthTexture(1, 1, T.UnsignedIntType) : null,
    })
  const main = buffer(true),
    live = settings.motion ? buffer(true) : null,
    light = buffer(),
    a = buffer(),
    b = buffer(),
    history = [buffer(), buffer()]
  main.samples = Math.min(settings.msaa ?? 4, renderer.capabilities.maxSamples)
  const quad = new FullScreenQuad(),
    unit = new T.Vector2(),
    slopes = new T.Vector2(),
    xaxis = new T.Vector2(),
    yaxis = new T.Vector2()
  // Keep the sampling radius local to the part at macro scale.
  const shared = {
    localScale: { value: settings.mm ? scale * Math.min(0.38, span * 1.6) : scale },
    colorTex: { value: main.texture },
    depthTex: { value: main.depthTexture },
    unit: { value: unit },
    ortho: { value: 'isOrthographicCamera' in camera },
    n: { value: camera.near },
    f: { value: camera.far },
  }
  function shader(fragmentShader: string, uniforms: Record<string, T.IUniform<unknown>>, defines = {}) {
    return new T.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { ...shared, ...uniforms },
      defines: exhibit ? { OPTICAL: 1, ...defines } : defines,
      depthTest: false,
      depthWrite: false,
    })
  }
  const ssgi = shader(indirect, { slopes: { value: slopes }, phase: { value: 0 } })
  const horizontal = shader(
    blur,
    { source: { value: main.texture }, axis: { value: xaxis } },
    { THRESHOLD: 1 },
  )
  const vertical = shader(blur, { source: { value: a.texture }, axis: { value: yaxis } })
  const final = shader(combine, {
    scatter: { value: light.texture },
    halo: { value: b.texture },
    useAO: { value: true },
    useGI: { value: true },
    useGlow: { value: true },
    haloGain: { value: 1 },
    history: { value: null },
    past: { value: 0 },
    sweep: { value: false },
  })
  const film = shader(filmOutput, { source: { value: null }, edgeWeight: { value: 0 } })
  const pass = (target: T.WebGLRenderTarget | null, shader: T.ShaderMaterial) => {
    renderer.setRenderTarget(target)
    quad.material = shader
    quad.render(renderer)
  }
  // Accumulate only a static pose. No motion vectors or frame reuse across
  // camera, light, texture or selection changes. Sample a finite key disk.
  let pending = 0,
    download: string | null = null
  function save(filename: string) {
    if (settings.save) return settings.save(filename)
    const a = document.createElement('a')
    renderer.domElement.toBlob((blob) => {
      if (!blob) return
      const url = URL.createObjectURL(blob)
      a.href = url
      a.download = filename
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
    }, 'image/png')
  }
  function photo(filename: string) {
    if (pending) download = filename
    else save(filename)
  }
  const offsets = subpixelSamples(settings.samples || 12),
    samples = offsets.length,
    baseKey = key.position.clone(),
    u = new T.Vector3(),
    v = new T.Vector3()
  let keyMoved = false
  function render(interactive: boolean, index = 0) {
    cancelAnimationFrame(pending)
    pending = 0
    if (closed) return
    const trace = (globalThis as typeof globalThis & { __partscopePerf?: FrameTrace }).__partscopePerf
    const start = trace ? performance.now() : 0
    const { ao, gi, rgb } = state
    renderer.toneMappingExposure = (settings.exposure ?? (exhibit ? 1.04 : 1.045)) * 2 ** (state.ev || 0)
    if (lastYaw !== state.yaw || macroFill !== !!state.wifiView) {
      lastYaw = state.yaw
      macroFill = !!state.wifiView
      const angle = T.MathUtils.degToRad((lastYaw || 0) + (settings.keyAngle || 0))
      scene.environmentRotation.set(0.12, -0.57 + angle, 0)
      for (const [lamp, pos] of lamps) {
        lamp.position
          .copy(macroFill && lamp === fill ? inspectionFill : pos)
          .applyAxisAngle(verticalAxis, angle)
        lamp.lookAt(0, 0, 0)
      }
      baseKey.copy(key.position)
    }
    settings.light?.(!!rgb && !state.clay && settings.rig?.on !== false, scale, settings.rig)
    settings.syncLights?.()
    if (state.clay && settings.diffuser) settings.diffuser.visible = false
    const w = renderer.domElement.width,
      h = renderer.domElement.height
    if (!w || !h) return
    if (trace) {
      trace.scene = scene
      trace.renderer = renderer
      trace.camera = camera
    }
    if (!hdr) {
      renderer.setRenderTarget(null)
      renderer.render(scene, camera)
      if (trace) trace.capture(start, index, interactive, renderer.info.render, w, h)
      return
    }
    if (main.width !== w || main.height !== h) {
      main.setSize(w, h)
      light.setSize(Math.ceil(w * 0.75), Math.ceil(h * 0.75))
      for (const r of history) r.setSize(w, h)
      a.setSize(Math.ceil(w / 4), Math.ceil(h / 4))
      b.setSize(a.width, a.height)
      unit.set(1 / w, 1 / h)
      xaxis.set(6.8 / w, 0)
      yaxis.set(0, 6.8 / h)
    }
    const surface = interactive && live && settings.motion?.needsResolvedColor ? live : main
    if (surface === live) live.setSize(w, h)
    shared.colorTex.value = surface.texture
    shared.depthTex.value = surface.depthTexture
    horizontal.uniforms.source!.value = surface.texture
    shared.ortho.value = 'isOrthographicCamera' in camera
    shared.n.value = camera.near
    shared.f.value = camera.far
    slopes.set(1 / camera.projectionMatrix.elements[0], 1 / camera.projectionMatrix.elements[5])
    const proj = camera.projectionMatrix.elements,
      ix = 'isOrthographicCamera' in camera ? 12 : 8,
      iy = ix === 12 ? 13 : 9,
      px = proj[ix],
      py = proj[iy]
    const angle = index * 2.399963
    const radius = 0.108 * Math.sqrt(((index * 7) % samples) / samples)
    u.crossVectors(verticalAxis, baseKey).normalize()
    v.crossVectors(baseKey, u).normalize()
    key.position
      .copy(baseKey)
      .addScaledVector(u, radius * Math.cos(angle))
      .addScaledVector(v, radius * Math.sin(angle))
    if (!interactive) {
      proj[ix] += offsets[index]![0] / w
      proj[iy] += offsets[index]![1] / h
    }
    ssgi.uniforms.phase!.value = (index * 0.618034) % 1
    if (settings.accumulateShadows && (index || keyMoved)) renderer.shadowMap.needsUpdate = true
    keyMoved = !!index
    renderer.setRenderTarget(surface)
    if (surface === live) settings.motion?.draw(scene, camera, surface)
    else renderer.render(scene, camera)
    if (trace) trace.capture(start, index, interactive, renderer.info.render, w, h)
    proj[ix] = px
    proj[iy] = py
    key.position.copy(baseKey)
    if (ao || gi) pass(light, ssgi)
    const enabled = !!(
      rgb &&
      !state.clay &&
      settings.light &&
      settings.rig?.on !== false &&
      state.lighting?.bloom !== 0
    )
    if (enabled) {
      pass(a, horizontal)
      pass(b, vertical)
    }
    final.uniforms.useAO!.value = ao
    final.uniforms.useGI!.value = gi
    final.uniforms.useGlow!.value = enabled
    final.uniforms.haloGain!.value = (state.lighting?.bloom ?? 100) * 0.01
    final.uniforms.past!.value = index / (index + 1)
    final.uniforms.sweep!.value = !!state.paper
    final.uniforms.history!.value = history[1 - (index % 2)]!.texture
    pass(history[index % 2]!, final)
    film.uniforms.source!.value = history[index % 2]!.texture
    film.uniforms.edgeWeight!.value = interactive ? (surface.samples ? 0.36 : 0.68) : 0
    pass(null, film)
    if (trace) trace.finish()
    if (!interactive && index < samples - 1) pending = requestAnimationFrame(() => render(false, index + 1))
    else if (!interactive) {
      settings.finished?.()
      if (download) {
        save(download)
        download = null
      }
    }
  }
  function incidence(normal: T.Vector3) {
    const p = lamps[0]![1]
      .clone()
      .applyAxisAngle(verticalAxis, T.MathUtils.degToRad(state.yaw || 0))
      .normalize()
    return normal.dot(p)
  }
  return {
    render,
    setCamera(next: PerspectiveCamera | T.OrthographicCamera) {
      camera = next
    },
    suspend() {
      cancelAnimationFrame(pending)
      pending = 0
    },
    hdr,
    photo,
    incidence,
    goldCards,
    warm: (group?: T.Object3D) => warmScene(renderer, scene, camera, hdr ? main : null, group),
    dispose() {
      closed = true
      abortProbe()
      scene.environment = null
      cancelAnimationFrame(pending)
      generator.dispose()
      key.shadow.dispose()
      for (const r of [
        main,
        live,
        light,
        a,
        b,
        ssgi,
        horizontal,
        vertical,
        final,
        film,
        quad,
        ibl,
        ...history,
      ])
        r?.dispose()
    },
  }
}
