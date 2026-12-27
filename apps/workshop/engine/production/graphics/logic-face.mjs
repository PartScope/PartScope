// Visible package faces surveyed on a specific sample, not generic land maps.
// Reading the film, silicon outline and contact frame are separate operations.
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'
import {Shape} from 'three'
import {weld} from '@gltf-transform/functions'
import {io,readGLB}from '../../stock/shape.mjs'
import {solids}from '../solids.mjs'
import {need,sha} from '../../util.mjs'
import {inspectStock}from './pcie-gauge.mjs'
import survey from './face-survey.json' with {type:'json'}

const variants={
 'gb203-400-face':{key:'gb203',mpn:'GB203-400-A1',count:144,ref:'iXBT · ROG Astral RTX 5080 OC',hash:'97aad733c877c7fbba2dfbdaab6138bfb06de0395bd580d302f3a6dc4e1e35f9'},
 'gb202-300-face':{key:'gb202',mpn:'GB202-300-A1',count:223,ref:'AORUS RTX 5090 WATERFORCE · 原始拆解',hash:'b64b5a1120e59402c8f99e4d911c2a4f695c24fa0c7c61be06e42c343f9b3c69'}
}
export const faceIds=Object.keys(variants)
const HEIGHT=1.745
const base=1.096
function input(id){
 const v=variants[id],s=survey[v.key]
 need(s?.hits.length===v.count&&s.digest===v.hash&&sha(Buffer.from(JSON.stringify(s.hits)))===v.hash,'封装观测值与复核记录不同',422,'SURVEY')
 return s
}
export const faces=faceIds.map(id=>{
 const v=variants[id],s=input(id),size=[...s.size,HEIGHT]
 return {id,version:'1.0.0',mechanical:true,group:'semiconductor',mount:'smd',mpn:[v.mpn],
  title:v.mpn+' · 核心封装上表面 · '+v.count+' 处可辨贴片',
  footprint:v.mpn+'-VISIBLE-FACE-'+s.size.join('x'),size,pins:null,pitch:null,
  fit:{die:s.die,standOff:.278,passives:v.count,photo:s.photo,registration:v.hash,orientation:s.turn*90},
  sources:[{title:v.ref+' · 正面微距',url:s.source}],
  note:'按单一样品照片配准。板上方向、贴片分组和空位按可见证据，尺寸与层高为估计。仅核对可见外形，不含背面焊球图、网络或位号。模糊区留空。',
  make:()=>body(id),validate:bytes=>inspectStock(bytes,size,{type:id,contacts:null,pitch:null})}
})
const colors={
 organic:[[.012,.091,.107],.025,.464], blue:[[.009,.085,.136],.025,.455],
 edge:[[.021,.135,.148],.025,.432],Si:[[.004,.007,.009],.39,.146],
 border:[[.172,.193,.201],.69,.295],ceramic:[[.471,.38,.253],.025,.486],
 end:[[.63,.61,.565],.93,.289],fiducial:[[.832,.536,.171],.97,.245]
}
async function body(id){
 const f=solids(),s=input(id),[w,h]=s.size,[a,b]=s.die,night=id==='gb203-400-face'
 f.rect('package edge',0,0,.465,w,h,.93,.167,colors.edge)
 f.rect(night?'fine carrier':'blue carrier',0,0,1.013,w-.106,h-.106,.166,.057,night?colors.organic:colors.blue)
 // A short fillet at the foot of the die. It never overlaps the tiny parts.
 f.rect('die shoulder',0,0,base+.0835,a+1.34,b+1.34,.167,.079,colors.border)
 f.rect('silicon',0,0,1.504,a,b,.482,.078,colors.Si)
 const small=(name,x,y,z,w,h,d,r,style)=>f.add(name,new RoundedBoxGeometry(w,h,d,1,r).translate(x,-y,z+d/2),style)
 for(const [,x,y,w,h]of s.hits){
  const cross=w>h,depth=Math.min(w,h)>.48?.354:.198
  const t=Math.min(w,h),l=Math.max(w,h),end=l*.219
  small('micro ceramic',x,y,base+.016,cross?l-2*end:t,cross?t:l-2*end,depth-.023,.022,colors.ceramic)
  for(const sign of [-1,1]){
   const arm=(l-end)*.5*sign
   small('post-reflow alloy',x+(cross?arm:0),y+(cross?0:arm),base,cross?end:t+.014,cross?t+.014:end,depth,.026,colors.end)
  }
 }
 for(const [shape,x,y,d]of s.landmarks){
  const key='package index',z=base+.006
  if(shape==='round')f.circle(key,x,y,z,d,.012,colors.fiducial)
  if(shape==='square')small(key,x,y,base,d,d,.012,.003,colors.fiducial)
  if(shape==='cross'){
   small(key,x,y,base,d,.147,.012,.003,colors.fiducial)
   for(const t of [-1,1])small(key,x,y+t*(d+.147)/4,base,.147,(d-.147)/2,.012,.003,colors.fiducial)
  }
  if(shape==='corner'){
   const p=new Shape()
   p.moveTo(x+d/2,-y+d/2);p.lineTo(x-d/2,-y+d/2);p.lineTo(x+d/2,-y-d/2);p.closePath()
   f.solid(key,p,.012,z,colors.fiducial)
  }
 }
 const packed=await f.write(),{doc}=await readGLB(packed.bytes)
 await doc.transform(weld())
 return {...packed,bytes:Buffer.from(await io().writeBinary(doc))}
}
export function faceGauge(io,g,plan){
 const target=plan.parts.find(p=>p.id===g.owner),s=input(g.type),rays=io.total()
 need(target&&target.side==='front'&&g.contacts===null&&g.pitch===null,'仅提供封装外形，不可作为焊盘或引脚模型',422,'GAUGE')
 const angle=(+target.angle||0)*Math.PI/180,c=Math.cos(angle),sn=Math.sin(angle)
 const probe=(x,y,z,metal=false)=>{
  const a=target.x+c*x-sn*y,b=target.y+sn*x+c*y,origin=target.z-HEIGHT/2
  const hit=io.segment([a,b,origin+HEIGHT+.1],[a,b,origin-.035])
  need(hit&&hit.id===target.id&&hit.metal===metal&&Math.abs(hit.z-origin-z)<.014,
    g.type+' · 顶面量规不符 '+x+', '+y+' mm',422,'GAUGE')
 }
 const [dx,dy]=s.die.map(n=>n/2)
 probe(0,0,HEIGHT)
 for(const d of [-1,1]){
  for(const [x,y] of [[dx-.25,0],[0,dy-.25]])probe(x*d,y*d,HEIGHT)
  for(const [x,y] of [[dx+.31,0],[0,dy+.31]])probe(x*d,y*d,1.263,true)
  for(const [x,y] of [[dx+.91,0],[0,dy+.91]])probe(x*d,y*d,base)
 }
 for(const [,x,y,w,h]of s.hits){
  const t=Math.min(w,h)>.48?.354:.198
  probe(x,y,base+t-.007)
  for(const d of [-1,1])probe(x+(w>h?d*.39*w:0),y+(w>h?0:d*.39*h),base+t,true)
 }
 for(const [type,x,y]of s.landmarks)if(type!=='corner')probe(x,y,base+.012,true)
 // Check actual negative space in the package rows, including the wide
 // interrupted row under the GB203 die. Never fill an unobserved bank.
 let gaps=0
 for(const [x,y]of g.type==='gb203-400-face'?[[-10.6,-10.1],[-10.6,4.3],[11.2,-10.25],[11.2,8.88]]:[[-8.42,18.5],[-6.33,18.5],[-4.9,-19.4]]){
  probe(x,y,base);gaps++
 }
 return {id:g.id,type:g.type,owner:g.owner,mechanical:true,contacts:null,pitch:null,checks:{die:s.die,passives:s.hits.length,joins:s.hits.length*2,gaps,bodyHeight:HEIGHT,registration:s.digest},rays:io.total()-rays}
}
