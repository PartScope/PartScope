// Work entirely on the GPU. A single autofocus texel keeps the focus plane
// coherent across thin fins, drilled holes and transparent parts. No readPixels
// or CPU raycast through high-poly assemblies on orbit.
export const meter = `
uniform vec2 slopes;
uniform float focalLength, fStop, focusShift, aim;
void main() {
 float sum=0., count=0.;
 // Sample the central subject first. Expand only across an empty centre.
 for(int ring=0;ring<3;ring++){
  float radius=ring==0?.032:(ring==1?.12:.34);
  for(int j=-3;j<=3;j++)for(int i=-3;i<=3;i++){
   vec2 p=vec2(float(i),float(j))/3.;
   float d=texelFetch(depthTex,depthPixel(.5+radius*p),0).x;
   if(d>=1.)continue;
   float weight=1./(.23+dot(p,p));
   sum+=viewDepth(d)*localScale*weight;
   count+=weight;
  }
  if(count>0.)break;
 }
 float z=count>0.?sum/count:clamp(aim,n,f);
 float span=2.*min(slopes.x,slopes.y)*z;
 float focus=clamp(z+span*.005*focusShift,max(n,z*.27),f);
 // Signed circle of confusion, radius in sensor pixels at reciprocal depth.
 // At 1:1 and closer an uncorrected full-frame aperture swallows the part.
 float lens=min(focalLength,.23*focus);
 float aperture=lens/max(fStop,1.);
 float radius=.25*aperture/(slopes.y*unit.y)*focus/(focus-lens);
 gl_FragColor=vec4(1./focus,radius,z,span);
}
`

// Integrate a thin layer of illuminated air along each camera ray. Stop at
// geometry, use the directional key's actual depth comparison, and keep the
// optical thickness independent of whether the part measures 4 or 60 cm.
export const atmosphere = `
uniform highp sampler2DShadow keyDepth;
uniform sampler2D focusTex;
uniform vec2 slopes;
uniform mat4 viewToLight;
uniform vec3 lightDir, edgeDir;
uniform float phase,density;
void main(){
 vec4 lens=texelFetch(focusTex,ivec2(0),0);
 vec3 ray=vec3((coord*2.-1.)*slopes,-1.);
 float span=max(.001,lens.w);
 float start=max(n,lens.z-.46*span);
 float end=min(distanceAt(coord)*localScale,lens.z+.77*span);
 if(end<=start){ gl_FragColor=vec4(0.,0.,0.,1.);return; }
 float stepZ=(end-start)/10.;
 float tau=stepZ*length(ray)/span*density;
 vec3 eye=normalize(ray);
 // Soft forward lobes from the key and the cool rim light.
 vec3 key=vec3(.26,.244,.222)*(.42+.58*pow(max(dot(eye,lightDir),0.),3.));
 vec3 rim=vec3(.094,.165,.268)*(.1+.9*pow(max(dot(eye,edgeDir),0.),4.));
 float jitter=fract(phase+52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
 vec3 sum=vec3(0.);
 float transmission=1.;
 for(int i=0;i<10;i++){
  vec3 p=ray*(start+(float(i)+jitter)*stepZ);
  vec3 q=(viewToLight*vec4(p,1.)).xyz;
  float sun=texture(keyDepth,q);
  if(any(lessThan(q,vec3(0.)))||any(greaterThan(q,vec3(1.))))sun=1.;
  vec3 offset=(p+vec3(.0,.0,lens.z))/span;
  float optical=tau*exp(-2.8*dot(offset,offset));
  float absorbed=1.-exp(-optical);
  sum+=transmission*absorbed*(sun*key+rim);
  transmission*=1.-absorbed;
 }
 gl_FragColor=vec4(sum,transmission);
}
`

// Gather the linear, premultiplied scene through a nine-blade iris. Near
// samples must cover the point they shade. A defocused background must never
// pull a sharp foreground legend into its own blur circle.
export const iris = `
uniform highp sampler2D depthTex;
uniform sampler2D focusTex;
uniform float n,f;
uniform bool depthOfField,fastLens;
float coc(float d,vec2 lens){
 return lens.y*(mix(1./n,1./f,d)-lens.x);
}
vec4 defocus(vec4 center){
 if(!depthOfField)return center;
 vec2 lens=texelFetch(focusTex,ivec2(0),0).xy;
 float z=texture2D(depthTex,coord).x;
 float c=z<1.?coc(z,lens):0.;
 float limit=min(18.,.013/unit.y);
 float radius=min(abs(c),limit);
 // Dilate a silhouette into transparent pixels too. Treating the far
 // plane as an in-focus surface would cut the outer half of every disc.
 if(z>=1.){
  vec2 probe=vec2(1.,0.);
  for(int i=0;i<8;i++){
   vec2 off=unit*probe;
   float a=texture2D(depthTex,coord+off*limit*.80).x;
   float b=texture2D(depthTex,coord+off*limit*.24).x;
   if(a<1.)radius=max(radius,min(abs(coc(a,lens)),limit));
   if(b<1.)radius=max(radius,min(abs(coc(b,lens)),limit));
   probe=mat2(.707107,.707107,-.707107,.707107)*probe;
  }
 }
 if(radius<.48)return center;
 float count=fastLens?16.:(radius<3.?20.:48.);
 vec4 sum=vec4(0.);
 float weight=0.;
 float seed=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.005837))));
 float start=.698132*seed;
 vec2 dir=vec2(cos(start),sin(start));
 for(int i=0;i<48;i++){
  if(float(i)>=count)break;
  float angle=2.399963*float(i)+start;
  float blade=.939693/cos(mod(angle+.349066,.698132)-.349066);
  float r=radius*sqrt((float(i)+seed)/count)*blade;
  vec2 uv=coord+dir*unit*r;
  dir=mat2(-.73737,.67549,-.67549,-.73737)*dir;
  float d=texture2D(depthTex,uv).x;
  float other=coc(d,lens);
  float w=d<1. && d<z && other>c+.35?smoothstep(r-.6,r+.6,abs(other)):1.;
  vec4 tap=texture2D(source,uv);
  if(z>=1.){
   // Preserve an existing ground shadow. Only material within its own
   // circle of confusion contributes coverage outside the silhouette.
   tap=d<1.?mix(center,tap,smoothstep(r-.6,r+.6,abs(other))):center;
   w=1.;
  }
  sum+=tap*w;
  weight+=w;
 }
 return mix(center,sum/max(weight,.001),smoothstep(.48,1.28,radius)*step(.01,weight));
}
`
