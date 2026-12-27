// Upright, edge-recessed CEM contact field. The Workstation PCB is not
// drilled like either reverse DIP on the two horizontal graphics boards.
// X points to the auxiliary side, s increases into the card from the mouth.
import {ExtrudeGeometry,Path,Shape} from 'three'
import {solids} from '../solids.mjs'
import {reverseTerminals} from './power.mjs'
import {weld} from '@gltf-transform/functions'
import {io,readGLB} from '../../stock/shape.mjs'
const polymer=[[.012,.013,.016],.02,.50],nickel=[[.677,.682,.671],.93,.32]
const steel=[[.52,.54,.56],.925,.32],gold=[[.779,.602,.284],.95,.245]
const opening=(points,solid=false)=>{
 const s=solid?new Shape():new Path()
 points.forEach(([x,z],i)=>s[i?'lineTo':'moveTo'](x,z))
 s.closePath()
 return s
}
// Fits obtained by registering the short unpopulated board on two surfaces,
// then verifying the slot arrangement on the actual 600 W GN sample. These
// are projected geometry for illustration, not layout data for manufacture.
export const feFit={
 turns:45,at:[42.467,-49.962],datum:8.225,
 slots:[[-6.49,.74,.89,2.64],[6.49,.74,.89,2.64],[-2.6,7.94,1.11,5.41],[.4,7.94,1.11,5.41]],
 pins:[-2.25,-.75,.75,2.25].map(y=>[2.78,y+7.94,.79]),
 standOff:0,
 mouth:-10.82
}
export const feSize=[13.40,21.64,21.25]
export async function feBody(){
 const f=solids()
 const block=(name,x,s,z,w,d,h,style,r=.04)=>f.rect(name,x,s,z,w,d,h,r,style)
 const facade=(shape,depth,start,r=.027)=>{
  const g=new ExtrudeGeometry(shape,{depth:depth-2*r,curveSegments:8,steps:1,bevelEnabled:true,bevelOffset:-r,bevelSize:r,bevelThickness:r,bevelSegments:3})
  f.add('polymer',g.rotateX(Math.PI/2).translate(0,-start-r,0),polymer)
 }
 // The end view rotates the standardized 18.85 field to stand perpendicular
 // to the PCB. The extra three slots on the board are not a 2x6 grid.
 const outer=opening([[-5.625,0],[5.625,0],[5.625,18.85],[-5.625,18.85],[-5.625,13.725],[-4.125,13.725],[-4.125,5.125],[-5.625,5.125]],true)
 const cavity=({x,z,key})=>{
  const r=1.27,c=.65
  const poly=[[-r,-r],[r,-r]]
  if(key===1)poly.push([r,r-c],[r-c,r])
  else poly.push([r,r])
  if(key===-1)poly.push([-r+c,r],[-r,r-c])
  else poly.push([-r,r])
  return opening(poly.map(([u,v])=>[z-5.625+v,9.425-x-u]))
 }
 for(const p of reverseTerminals.slice(0,12))outer.holes.push(cavity(p))
 outer.holes.push(opening([[2.65,4.725],[4.4,4.725],[4.4,14.125],[2.65,14.125]]))
 facade(outer,6.60,0)
 block('polymer',3.525,5.525,9.425,1.75,2.15,9.40,polymer,.012)
 block('polymer',0,8.62,9.425,11.25,4.04,18.85,polymer,.096)
 block('polymer',0,12.51,10.08,10.3,3.74,17.54,polymer,.113)
 // Opaque carrier closes the unobserved conductor fan-out. No invented
 // internal wiring from the 12 standardized pins to the two solder buses.
 block('polymer',-.52,16.32,9.43,8.85,3.88,16.14,polymer,.13)
 for(const d of [-1,1]){
  block('polymer',d*5.998,11.56,3.05,1.404,3.28,4.65,polymer,.137)
  block('steel',d*6.49,11.56,-.6,.418,2.22,3.6,steel,.043)
 }
 const wedge=[[-4.125,.41],[-5.525,2.08],[-5.525,2.95],[-4.485,2.95],[-4.235,3.11],[-4.125,3.31]]
 const prism=section=>[...section.map((_,i)=>i).reverse(),...[]]
 const indices=[[...prism(wedge)],[6,7,8,9,10,11]]
 for(let i=0;i<6;i++){const j=(i+1)%6;indices.push([i,j,j+6,i+6])}
 f.poly('polymer',[8.725,10.125].flatMap(z=>wedge.map(([x,y])=>[x,-y,z])),indices,polymer)
 for(const {x,z,bar} of reverseTerminals){
  const X=z-5.625,Z=9.425-x
  const h=bar/2,small=bar<.5
  const pts=[[small?1.70:2.15,h*.56],[small?2:2.75,h],[small?4.45:6.60,h]]
  const vertices=pts.flatMap(([s,h])=>[[-h,-h],[h,-h],[h,h],[-h,h]].map(([u,v])=>[X+u,-s,Z+v]))
  const faces=[[3,2,1,0],[8,9,10,11]]
  for(let i=0;i<4;i++)for(const t of [0,4]){const j=(i+1)%4;faces.push([i+t,j+t,j+t+4,i+t+4])}
  f.poly('pin',vertices,faces,small?gold:nickel)
 }
 for(const x of [-2.6,.4]){
  block('nickel',x,18.76,.21,.88,4.99,5.22,nickel,.063)
  block('nickel',x,17.97,3.27,.88,3.6,.9,nickel,.085)
 }
 for(let n=0;n<4;n++)block('tin',2.78,16.51+n*1.5,.29,.45,.45,5.38,nickel,.028)
 block('polymer',2.78,19.9,3.32,1.46,3.48,3.52,polymer,.13)
 for(const x of [-3.15,-1.6,.0,1.6,3.15])block('polymer',x,18.45,11.63,.84,.65,10.04,polymer,.11)
 // Shallow reinforcing end lips enter neither the keyed cavities nor
 // the locking recess. The rim above the bus feet defines the rear datum.
 block('polymer',-.38,20.66,5.87,8.86,1.96,1.35,polymer,.14)
 block('polymer',-.38,18.98,5.87,8.86,1.42,1.35,polymer,.14)
 const out=await f.write()
 const {doc}=await readGLB(out.bytes);await doc.transform(weld())
 return {...out,bytes:Buffer.from(await io().writeBinary(doc))}
}
export function feGauge(io,g,plan){
 const p=plan.parts.find(p=>p.id===g.owner)
 const check=(ok,label)=>{if(!ok)throw Error('12V-2×6 斜装立式 · '+label)}
 check(p?.side==='front'&&g.contacts===16&&g.pitch===3,'触点数、间距或装配面')
 const q=Number(p.angle||0)*Math.PI/180,C=Math.cos(q),S=Math.sin(q),Z=p.z-8.225
 const point=(x,s,z)=>[p.x+C*x-S*(s-10.82),p.y+S*x+C*(s-10.82),Z+z]
 const cast=(a,b)=>io.segment(point(...a),point(...b))
 const begin=io.total()
 const hit=(x,s,z,m,d)=>{
  const v=cast([x,s,z],[x,7,z])
  check(v?.id===p.id&&v.metal===m&&Math.abs(v.depth+s-d)<.039,'插入净空、针端或斜角 '+[x,s,z,d,v?.depth])
 }
 for(let n=0;n<16;n++){
  const aux=n>11,x=aux?3.225:n<6?.775:-2.225,z=aux?6.425+2*(n-12):1.925+3*(n%6)
  hit(x,-.4,z,true,aux?1.70:2.15)
  for(const d of [-1,1]){
   const t=d*(aux?.17:.34)
   hit(x+t,-.32,z,false,aux?4.45:6.60)
   hit(x,-.32,z+t,false,aux?4.45:6.60)
   if(!aux){
    for(const [i,j]of [[1,0],[0,1]]){
     hit(x+i*d*1.22,-.3,z+j*d*1.22,false,6.6)
     hit(x+i*d*1.32,-.3,z+j*d*1.32,false,0)
    }
    const notch=n===8?0:n===1||n===7?1:-1
    hit(x+.992,-.3,z+d*.992,false,notch===d?0:6.6)
    hit(x-.967,-.3,z+d*.967,false,6.6)
   }
  }
 }
 const toes=[[-6.49,11.56],[6.49,11.56],[-2.60,18.76],[.40,18.76],...[16.51,18.01,19.51,21.01].map(y=>[2.78,y])]
 for(const [x,y]of toes){
  const t=cast([x,y,-2.6],[x,y,.1])
  check(t?.id===p.id&&t.metal&&Math.abs(t.depth-.2)<.015,'插脚位置 '+[x,y])
 }
 for(const z of [9.13,9.61])hit(-5.39,-.2,z,false,1.92)
 return {id:g.id,type:g.type,owner:p.id,contacts:16,pitch:3,rays:io.total()-begin,keys:11,checks:{auxiliary:4,power:12,feet:8}}
}
