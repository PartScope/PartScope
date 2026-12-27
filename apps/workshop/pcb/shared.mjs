// One factory instance per board. No project shares geometry, material atlases or stock placements.
import {stored} from '../engine/stock/registry.mjs'
import {arrays} from '../engine/stock/shape.mjs'
export async function stockAdapter(context,dimensions,solids,extraPins=[]){
 const {lib}=context
 const {L,T,zShift}=dimensions
 const {plane}=solids

 const pinned=[
  'kicad.c-0402','kicad.c-0603','kicad.c-0805','kicad.r-0402','kicad.r-0603','kicad.ph-1x2-254','kicad.ph-1x4-254',
  'ps.argb-3','ps.usb2-9','ps.front-9','ps.tpm-11','ps.dash-13','ps.audio-9','ps.fan-4','ps.fan-4-gray','ps.flow-3'
 ]
 const cache=new Map()
 for(const pin of new Set([...pinned,...extraPins])){
  const [key,version='1.0.0']=pin.split('@')
  const row=stored(lib,key+'@'+version)
  if(cache.has(key)&&cache.get(key).key!==row.key)throw Error('Conflicting versions for '+key)
  cache.set(key,{...row,groups:await arrays(lib.get(row.model))})
 }
 const instances=[]
 const counts=new Map()
 const lookup=key=>cache.get(key)
 function place(p,key,x,y,height,turn,note,finish={}){
  const r=cache.get(key)
  if(!r)throw Error('Unpinned stock '+key)
  // Part-local position references the seating centre. KiCad headers use
  // pin 1 as their native XY datum, so use the bbox centre for those axes.
  p.at(plane(x,y,height-r.datum[2],turn),()=>{
   const pt=p.f.p([0,0,0]),axis=p.f.n([1,0,0])
   const n=1+(counts.get(p.id)||0)
   counts.set(p.id,n)
   const side=p.f.n([0,0,1])[2]<0?'back':'front'
   if(side!==p.base.side)throw Error('Assembly side does not match '+p.id)
   instances.push({owner:p.id,instance:p.id+'#'+n,key:r.key,x:pt[0]+L,y:pt[1]+T,z:pt[2]+zShift,angle:Math.atan2(axis[1],axis[0])*180/Math.PI,side,note})
   p.stock(r.key,r.groups,{polymer:'nylon',white:'white',charcoal:'pale',dark:'resin',pin:'silver',gold:'gold',nickel:'nickel',body:'ceramic',...finish})
  })
 }
 function passive(p,id,x,y,turn,body,photo){
  const key='kicad.'+id,r=lookup(key)
  const [w,d]=r.size,land=w*.28
  const start=p.drawn?.length||0
  p.at(plane(x,y,.093,turn),()=>{
   for(const s of [-1,1]){
    // Pads terminate just outside each end cap. Solder fillet stays within the
    // measured footprint. No SMD lands are placed on a drill centre.
    p.box('tin',s*(w*.5-land*.43),0,.003,land,d*1.027,.052,.018)
    p.box('tin',s*(w*.5+.01),0,.047,.037,d*.94,d*.235,.018)
   }
  })
  const padEnd=p.drawn?.length||0
  place(p,key,x,y,.148,turn,photo.toUpperCase()+' 近照定位，按外形匹配封装。电气参数未测。',{body,white:'ceramic'})
  if(p.drawn){
   const stock=p.drawn.at(-1)
   for(let i=start;i<padEnd;i++)p.drawn[i].padFor=stock.n
  }
 }
 return {instances,lookup,place,passive}
}
