// SPDX-License-Identifier: MIT
// WebGL 2 port of AMD FidelityFX Super Resolution 1.0 (FP32 EASU + RCAS).
// https://github.com/GPUOpen-Effects/FidelityFX-FSR/blob/master/ffx-fsr/ffx_fsr1.h
// Copyright (c) 2021 Advanced Micro Devices, Inc. All rights reserved.
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files(the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and / or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions :
// The above copyright notice and this permission notice shall be included in
// all copies or substantial portions of the Software.
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
// THE SOFTWARE.

// Read the 12 texels directly. GLSL ES 3.00 has no textureGather. Coordinates
// are in the full input viewport and UVs at output pixel centres, so there is
// no extra half-texel offset for a sub-viewport or an allocated guard band.
const input = `
varying vec2 coord;
uniform highp sampler2D source;
vec4 fetchTap(ivec2 p) {
 return texelFetch(source, clamp(p,ivec2(0),textureSize(source,0)-ivec2(1)),0);
}
float luma(vec4 c) {return dot(c.rgb,vec3(.5,1.,.5));}
`
export const easu =
  input +
  `
void edge(inout vec2 dir, inout float strength, float weight, float n,float w,float m,float e,float s) {
 vec2 delta=vec2(e-w,s-n);
 vec2 scale=max(abs(vec2(e,s)-m),abs(vec2(w,n)-m));
 vec2 slope=clamp(abs(delta)/max(scale,vec2(1e-6)),0.,1.);
 dir+=weight*delta;
 strength+=weight*dot(slope,slope);
}
void tap(inout vec4 sum,inout float total,vec2 offset,mat2 kernel,float lobe,float clipRadius,vec4 color) {
 vec2 v=kernel*offset;
 float r2=min(dot(v,v),clipRadius);
 float base=.4*r2-1.;
 float window=lobe*r2-1.;
 float weight=(1.5625*base*base-.5625)*window*window;
 sum+=weight*color;
 total+=weight;
}
void main(){
 vec2 samplePos=coord*vec2(textureSize(source,0))-.5;
 ivec2 p=ivec2(floor(samplePos));
 vec2 t=fract(samplePos);
 //   b c
 // e f g h
 // i j k l
 //   n o
 vec4 b=fetchTap(p+ivec2(0,-1)), c=fetchTap(p+ivec2(1,-1));
 vec4 e=fetchTap(p+ivec2(-1,0)), f=fetchTap(p), g=fetchTap(p+ivec2(1,0)), h=fetchTap(p+ivec2(2,0));
 vec4 i=fetchTap(p+ivec2(-1,1)), j=fetchTap(p+ivec2(0,1)), k=fetchTap(p+ivec2(1,1)), l=fetchTap(p+ivec2(2,1));
 vec4 n=fetchTap(p+ivec2(0,2)), o=fetchTap(p+ivec2(1,2));
 vec2 dir=vec2(0.);
 float strength=0.;
 edge(dir,strength,(1.-t.x)*(1.-t.y),luma(b),luma(e),luma(f),luma(g),luma(j));
 edge(dir,strength,t.x*(1.-t.y),luma(c),luma(f),luma(g),luma(h),luma(k));
 edge(dir,strength,(1.-t.x)*t.y,luma(f),luma(i),luma(j),luma(k),luma(n));
 edge(dir,strength,t.x*t.y,luma(g),luma(j),luma(k),luma(l),luma(o));
 float d2=dot(dir,dir);
 dir=d2<1./32768.?vec2(1.,0.):dir*inversesqrt(d2);
 strength*=.25*strength;
 float stretch=1./max(abs(dir.x),abs(dir.y));
 vec2 axis=mix(vec2(1.),vec2(stretch,.5),strength);
 mat2 kernel=mat2(dir.x,-dir.y,dir.y,dir.x);
 kernel[0]*=axis;kernel[1]*=axis;
 float lob=mix(.5,.21,strength);
 float bound=1./lob;
 vec4 sum=vec4(0.);
 float total=0.;
 tap(sum,total,vec2(0.,-1.)-t,kernel,lob,bound,b);
 tap(sum,total,vec2(1.,-1.)-t,kernel,lob,bound,c);
 tap(sum,total,vec2(-1.,0.)-t,kernel,lob,bound,e);
 tap(sum,total,-t,kernel,lob,bound,f);
 tap(sum,total,vec2(1.,0.)-t,kernel,lob,bound,g);
 tap(sum,total,vec2(2.,0.)-t,kernel,lob,bound,h);
 tap(sum,total,vec2(-1.,1.)-t,kernel,lob,bound,i);
 tap(sum,total,vec2(0.,1.)-t,kernel,lob,bound,j);
 tap(sum,total,vec2(1.,1.)-t,kernel,lob,bound,k);
 tap(sum,total,vec2(2.,1.)-t,kernel,lob,bound,l);
 tap(sum,total,vec2(0.,2.)-t,kernel,lob,bound,n);
 tap(sum,total,vec2(1.,2.)-t,kernel,lob,bound,o);
 // Carry coverage through the same reconstruction and de-ringing window.
 vec4 lo=min(min(f,g),min(j,k)),hi=max(max(f,g),max(j,k));
 vec4 pixel=clamp(sum/max(1e-6,total),lo,hi);
 gl_FragColor=vec4(min(pixel.rgb,vec3(pixel.a)), pixel.a);
}
`

// Contrast-adaptive five-tap sharpening in display space. Attenuate at
// cutouts to avoid sharpening against transparent black in exported PNGs.
export const rcas =
  input +
  `
uniform float gain;
void main(){
 ivec2 p=ivec2(gl_FragCoord.xy);
 vec4 e=fetchTap(p);
 vec4 b=fetchTap(p+ivec2(0,-1)),d=fetchTap(p+ivec2(-1,0));
 vec4 f=fetchTap(p+ivec2(1,0)),h=fetchTap(p+ivec2(0,1));
 vec4 lo=min(min(b,d),min(f,h)),hi=max(max(b,d),max(f,h));
 vec3 hitMin=min(lo.rgb,e.rgb)/max(4.*hi.rgb,vec3(1e-6));
 vec3 hitMax=(1.-max(hi.rgb,e.rgb))/min(4.*lo.rgb-4.,vec3(-1e-6));
 vec3 limit=max(-hitMin,hitMax);
 float lobe=clamp(max(limit.r,max(limit.g,limit.b)),-.1875,0.)*gain;
 vec4 ring=vec4(luma(b),luma(d),luma(f),luma(h));
 float minL=min(luma(e),min(min(ring.x,ring.y),min(ring.z,ring.w)));
 float maxL=max(luma(e),max(max(ring.x,ring.y),max(ring.z,ring.w)));
 float noise=abs(dot(ring,vec4(.25))-luma(e))/max(1e-6,maxL-minL);
 lobe*=(1.-.5*min(noise,1.))*smoothstep(.6,1.,min(lo.a,e.a));
 vec3 rgb=(e.rgb+lobe*(b+d+f+h).rgb)/(1.+4.*lobe);
 gl_FragColor=vec4(clamp(rgb,vec3(0.),vec3(e.a)), e.a);
}
`
