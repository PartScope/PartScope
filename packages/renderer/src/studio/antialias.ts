// Columns and rows each occur once. Opposite pairs keep the image
// centered even if the next interaction interrupts accumulation.
const patterns: Readonly<Partial<Record<number, readonly number[]>>> = {
  4: [1, 3, 0, 2],
  8: [1, 4, 7, 2, 5, 0, 3, 6],
  10: [1, 4, 7, 0, 3, 6, 9, 2, 5, 8],
  12: [2, 5, 11, 8, 4, 1, 10, 7, 3, 0, 6, 9],
  16: [6, 2, 14, 8, 5, 11, 15, 3, 12, 0, 4, 10, 7, 1, 13, 9],
}
export function subpixelSamples(count: number): [number, number][] {
  const rows = patterns[count]
  if (!rows) return [[0, 0]]
  const points: [number, number][] = []
  for (let i = 0; i < count / 2; i++) {
    const column = i % 2 === 0 ? i / 2 : (count - 1 - i) / 2
    const x = (2 * column + 1 - count) / count
    const y = (2 * rows[column]! + 1 - count) / count
    points.push([x, y], [-x, -y])
  }
  return points
}

// Apply an edge-directed reconstruction to single-frame previews. Work
// in linear premultiplied light. Coverage matters even on black geometry.
export const filmOutput = `
varying vec2 coord;
uniform sampler2D source;
uniform vec2 unit;
uniform float edgeWeight;
float contrastAt(vec4 c){
 float luma=dot(max(c.rgb,vec3(0.)),vec3(.2126,.7152,.0722));
 return sqrt(luma/(1.+luma))+.25*c.a;
}
vec4 resolved(vec4 center){
 if(edgeWeight==0.)return center;
 vec2 x=vec2(unit.x,0.),y=vec2(0.,unit.y);
 float n=contrastAt(texture2D(source,coord+y));
 float s=contrastAt(texture2D(source,coord-y));
 float w=contrastAt(texture2D(source,coord-x));
 float e=contrastAt(texture2D(source,coord+x));
 float m=contrastAt(center);
 float hi=max(m,max(max(n,s),max(w,e)));
 float lo=min(m,min(min(n,s),min(w,e)));
 float span=hi-lo;
 if(span<max(.035,hi*.09))return center;
 // Follow the tangent of a diagonal edge. Keep thin isolated strokes
 // and axis-aligned markings at their original contrast.
 vec2 normal=vec2(e-w,n-s);
 float small=min(abs(normal.x),abs(normal.y));
 float large=max(abs(normal.x),abs(normal.y));
 if(large<.15*span)return center;
 vec2 stepUV=vec2(-normal.y,normal.x)/large*unit;
 vec4 a=texture2D(source,coord+.52*stepUV);
 vec4 b=texture2D(source,coord-.52*stepUV);
 float amount=smoothstep(.02,.42,small/large)*edgeWeight;
 return mix(center,.5*(a+b),amount);
}
void main(){
 gl_FragColor=resolved(texture2D(source,coord));
 // WebGL composites premultiplied pixels. Tone mapping an already
 // attenuated edge makes threaded highlights and silhouettes too bright.
 float coverage=gl_FragColor.a;
 if(coverage>0.)gl_FragColor.rgb/=coverage;
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
 if(coverage>0.)gl_FragColor.rgb*=coverage;
}
`
