// Package surface calibration. Three 1:1 blank crops in B47R macro
// b3638467… (1138 × 877, face ~18 × 14 mm) give luminance correlation
// 0.49–0.55 at dx=1 and 0.71–0.73 at dy=1. At dx=3 it turns negative.
// These observations constrain feature size, not absolute surface depth.
// The field contains no photo pixels, letters, shadows or fixed highlights.
export const resinGrid = 64
export function bulkTextureData() {
  const size = resinGrid,
    mask = size - 1,
    K = size ** 3
  let seed = 739813
  const h = new Float32Array(K),
    data = new Uint8Array(K * 4)
  for (let i = 0; i < K; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0
    h[i] = (seed >>> 0) / 2147483648 - 1
  }
  const read = (x: number, y: number, z: number) => h[(x & mask) + size * ((y & mask) + size * (z & mask))]!
  const byte = (v: number) => Math.round(127.5 + 127.5 * Math.max(-1, Math.min(1, v)))
  let i = 0
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        data[i++] = byte(0.63 * (read(x + 1, y, z) - read(x - 1, y, z)))
        data[i++] = byte(0.63 * (read(x, y + 1, z) - read(x, y - 1, z)))
        data[i++] = byte(0.63 * (read(x, y, z + 1) - read(x, y, z - 1)))
        data[i++] = byte(read(x, y, z))
      }
  return data
}
// The B47R close-up is the coarse reference. No measured tooling data for
// small packages: default to a finer, lower-amplitude grain there. Both
// the print proof and the mounted body call this same response, including
// the walls and the rolled edge. These are finish estimates, not metrology.
export function resinFinish(width: number, height: number): [number, number] {
  const mm = Math.min(width, height)
  if (!(mm > 0)) return [1.33, 0.72]
  if (mm >= 13) return [1, 1]
  if (mm < 5) return [1.77, 0.535]
  if (mm < 10) return [1.31, 0.75]
  return [1.15, 0.87]
}
export const resinHeader = `
uniform highp sampler3D psBulk;
uniform vec2 psCast;
// Screen-space derivative mips prevent unresolved glints at a distance.
// Two differently oriented solid fields break the primary tile period.
vec4 psResinField(vec3 mm){
 const mat3 turn=mat3(.8,.6,0.,-.48,.64,.6,.36,-.48,.8);
 vec3 p=mm*psCast.x*vec3(.493,.588,.545);
 vec4 d=texture(psBulk,p+vec3(.15,.01,.73))*2.-1.;
 vec4 l=texture(psBulk,turn*p*.782+vec3(.71,.46,.03))*2.-1.;
 vec4 c=texture(psBulk,p.zxy*.391+vec3(.2,.47,.38))*2.-1.;
 vec4 f=texture(psBulk,p.yzx*1.88+vec3(.31,.23,.09))*2.-1.;
 vec3 slope=d.rgb+(l.rgb*turn)*.78+.294*c.gbr+.55*f.brg;
 float level=d.a+l.a*.72+c.a*.26+f.a*.28;
 return vec4(slope,level)*psCast.y;
}
float psResinRoughness(vec4 field,float ink){
 return clamp(.455+.11*(1.-psCast.y)+field.a*.149+.015*length(field.xy)+ink*.074,.302,.765);
}
vec3 psResinColor(vec3 color,vec4 field,float ink){
 return color*max(.51,1.+.193*field.a+.044*field.z);
}
float psInkAmount(vec3 color,vec3 unmarked){
 float signal=length(color-unmarked);
 return smoothstep(.004,.029,signal)*step(.0001,dot(unmarked,unmarked));
}
`
