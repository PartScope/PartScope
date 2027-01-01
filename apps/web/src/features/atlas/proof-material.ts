import { resinGrid, bulkTextureData, resinHeader, resinFinish } from '@partscope/renderer/studio/resin'

// Single quad for a material proof. Same millimetre field / slopes as the
// mounted package, neutral camera and an independently movable strip light.
// The unlit print stays available underneath for verification.
const vertex = `#version 300 es
precision highp float;
out vec2 st;
void main(){
 st=vec2(gl_VertexID==1?2.:0.,gl_VertexID==2?2.:0.);
 gl_Position=vec4(st*2.-1.,0.,1.);
}`
const fragment = `#version 300 es
precision highp float;
precision highp int;
in vec2 st;
out vec4 pixel;
uniform vec3 psBody;
uniform sampler2D inkImage;
uniform float angle;
uniform vec2 extent;
${resinHeader}
const float PI=3.14159265359;
vec3 lit(vec3 N,vec3 L,vec3 base,float rough,float k,float energy){
 vec3 V=vec3(0.,0.,1.);
 vec3 H=normalize(L+V);
 float nh=max(.001,dot(N,H));
 float nv=max(.001,N.z);
 float nl=max(0.,dot(N,L));
 float vh=max(.001,H.z);
 float a=rough*rough;
 float a2=a*a;
 float v=nl*sqrt(nv*nv*(1.-a2)+a2);
 float l=nv*sqrt(nl*nl*(1.-a2)+a2);
 float f=.044+.956*pow(1.-vh,5.);
 float denom=nh*nh*(a2-1.)+1.;
 float D=a2/(PI*denom*denom);
 return (base*.96/PI+f*D*.5/max(.001,v+l)*k)*nl*energy;
}
void main(){
 vec3 albedo=texture(inkImage,st).rgb;
 float ink=psInkAmount(albedo,psBody);
 vec4 field=psResinField(vec3((st-.5)*extent,.48));
 float r=psResinRoughness(field,ink);
 vec2 size=vec2(dFdx(st.x),dFdy(st.y))*extent;
 vec2 etch=clamp(.004*vec2(dFdx(ink),dFdy(ink))/size,vec2(-.12),vec2(.12));
 vec2 slope=field.xy*(.595-.184*ink)+etch;
 vec3 N=normalize(vec3(slope,1.));
 float a=angle;
 vec2 dir=vec2(cos(a),sin(a));
 vec3 L=normalize(vec3(dir+(vec2(.5)-st)*.16,.382));
 vec3 F=normalize(vec3(-dir.y,-dir.x,.55));
 vec3 albedo2=psResinColor(albedo,field,ink);
 float spec=1.-.65*ink;
 vec3 radiance=albedo2*.17+vec3(.00355,.0033,.00459);
 radiance+=vec3(1.005,.94,1.077)*lit(N,L,albedo2,r,spec,5.92);
 radiance+=vec3(.834,.91,1.)*lit(N,F,albedo2,.64,spec,.139);
 // Smooth shoulder on the brightest microscopic glints. Convert once.
 radiance*=.78+1.02*smoothstep(.024,.157,radiance);
 vec3 color=radiance/(1.+max(radiance-.28,vec3(0.))*1.16);
 color=mix(12.92*color,1.055*pow(max(color,0.),vec3(1./2.4))-.055,step(vec3(.0031308),color));
 pixel=vec4(color,1.);
}`
const srgbToLinear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
export function materialProof(
  c: HTMLCanvasElement,
  img: HTMLImageElement,
  sheet: { stock: string; width: number; height: number },
) {
  const scale = Math.min(1, 2560 / Math.max(img.naturalWidth, img.naturalHeight))
  c.width = Math.round(img.naturalWidth * scale)
  c.height = Math.round(img.naturalHeight * scale)
  const gl = c.getContext('webgl2', {
    alpha: false,
    depth: false,
    stencil: false,
    antialias: false,
    preserveDrawingBuffer: true,
  })
  if (!gl) return
  const program = gl.createProgram()
  const print = gl.createTexture(),
    volume = gl.createTexture()
  let disposed = false,
    queued = 0
  const release = () => {
    if (disposed) return
    disposed = true
    cancelAnimationFrame(queued)
    gl.deleteTexture(volume)
    gl.deleteTexture(print)
    gl.deleteProgram(program)
    gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  const render = (degrees: number) => {
    if (disposed) return
    gl.uniform1f(gl.getUniformLocation(program, 'angle'), (degrees * Math.PI) / 180)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
  try {
    for (const [type, src] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)
      if (!shader) throw Error('Could not create the lighting shader')
      gl.shaderSource(shader, src)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw Error(gl.getShaderInfoLog(shader) ?? 'Lighting shader compilation failed')
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw Error(gl.getProgramInfoLog(program) ?? 'Lighting shader linking failed')
    gl.useProgram(program)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, print)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, img)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.uniform1i(gl.getUniformLocation(program, 'inkImage'), 0)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_3D, volume)
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      resinGrid,
      resinGrid,
      resinGrid,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      bulkTextureData(),
    )
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.generateMipmap(gl.TEXTURE_3D)
    gl.uniform1i(gl.getUniformLocation(program, 'psBulk'), 1)
    const stock = [1, 3, 5].map((i) => srgbToLinear(parseInt(sheet.stock.slice(i, i + 2), 16) / 255))
    gl.uniform3fv(gl.getUniformLocation(program, 'psBody'), stock)
    gl.uniform2fv(gl.getUniformLocation(program, 'psCast'), resinFinish(sheet.width, sheet.height))
    gl.uniform2f(gl.getUniformLocation(program, 'extent'), sheet.width, sheet.height)
    gl.viewport(0, 0, c.width, c.height)
    render(0)
    if (gl.getError() !== gl.NO_ERROR) throw Error('预览无法使用本机图形设备')
    return {
      release,
      update(angle: number) {
        cancelAnimationFrame(queued)
        queued = requestAnimationFrame(() => render(angle))
      },
    }
  } catch (e) {
    release()
    throw e
  }
}
