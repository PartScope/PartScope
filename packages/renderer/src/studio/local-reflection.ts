// Cache just the first linear-light sample of a still shot. Keeping depth in
// the fourth channel lets the physical shader trace against the same view
// without reading its own framebuffer or recursively amplifying reflections.
export const captureRadiance = `
void main() {
  float depth = texelFetch(depthTex,depthPixel(coord),0).x;
  vec3 c = texture2D(colorTex,coord).rgb;
  gl_FragColor = depth<1. ? vec4(min(c,vec3(6.)), viewDepth(depth)*localScale) : vec4(0.);
}
`

// The projected ray advances in approximately logarithmic pixel strides.
// Stop at the first plausible surface and filter its radiance by the
// footprint of the material's rough specular cone at the hit distance.
export const localReflection = `
uniform highp sampler2D psScene;
uniform vec4 psLens;
vec3 psTraceRadiance(vec3 remote, vec3 p, vec3 N, vec3 R, float rough, float seed){
  if (psLens.x<=0. || rough>=.72 || R.z>.95 || dot(R,N)<=0.) return remote;
  vec2 size=vec2(textureSize(psScene,0));
  vec2 speed=psLens.xy*(R.xy-p.xy*(R.z/p.z))/-p.z*size;
  float pixel=1./max(length(speed),1.);
  float footprint=(-p.z)/(size.y*psLens.y);
  float t=max(pixel*(1.4+.75*seed),footprint*1.8);
  float lastT=0.;
  for(int j=0;j<16;j++){
    vec3 q=p+R*t;
    if(q.z>=-.001||t>-.68*p.z) break;
    vec2 uv=psLens.zw-psLens.xy*q.xy/q.z;
    if(any(greaterThanEqual(abs(uv-.5),vec2(.5)))) break;
    float surface=texelFetch(psScene,ivec2(uv*size),0).a;
    float gap=-q.z-surface;
    if(surface>0.&&gap>0.){
      float tolerance=footprint*2.5+min(t*.25,.015);
      if(gap>tolerance) break;
      float lo=lastT,hi=t;
      for(int i=0;i<4;i++){
        float mid=(lo+hi)*.5;
        vec3 b=p+R*mid;
        vec2 sampleUV=psLens.zw-psLens.xy*b.xy/b.z;
        float z=texelFetch(psScene,ivec2(sampleUV*size),0).a;
        if(z>0.&&z<=-b.z)hi=mid;
        else lo=mid;
      }
      q=p+R*hi;
      uv=psLens.zw-psLens.xy*q.xy/q.z;
      vec4 hit=texelFetch(psScene,ivec2(uv*size),0);
      vec3 worldHit = vec3((uv-psLens.zw)*hit.a/psLens.xy,-hit.a);
      float rise=dot(worldHit-p,N);
      float visibility=smoothstep(1.1,3.4,rise/footprint);
      visibility*=1.-smoothstep(.0,tolerance,abs(hit.a+q.z));
      visibility*=1.-smoothstep(.43,.50,max(abs(uv.x-.5),abs(uv.y-.5)));
      visibility*=1.-smoothstep(.38,.72,rough);
      float lod=clamp(log2(1.+rough*rough*hi/footprint),0.,6.);
      vec3 reflected=textureLod(psScene,uv,lod).rgb;
      return mix(remote,reflected,.88*visibility);
    }
    lastT=t;
    t=t*1.46+pixel;
  }
  return remote;
}
`
