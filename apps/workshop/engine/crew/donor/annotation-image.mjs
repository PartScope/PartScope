import sharp from 'sharp'
import {rectCorners} from '../../../lib/spatial.js'
import {picture} from '../evidence/reference.mjs'
import {sample} from './annotation-frame.mjs'
import {audit} from './annotation-survey.mjs'

export function regionsOf(specimen,state,selection,crop){
 const r=audit(specimen,state.parts,state.unresolved)
 const uncovered=r.uncovered.filter(p=>!state.unresolved.some(u=>p.id===u.region))
 const matches=selection==='all'?specimen.regions:selection==='open'?uncovered:r.pending
 if(!crop)return matches
 const [x,y,w,h]=crop
 return matches.filter(p=>p.center[0]>=x&&p.center[0]<=x+w&&p.center[1]>=y&&p.center[1]<=y+h)
}
export async function annotatedImage(specimen,bytes,state,options){
 const {frame,fit,zones,source}=specimen.basis
 const result=await picture(bytes,options,source)
 if(!options.overlay||options.overlay==='none')return result
 const [x,y,w,h]=result.region,[W,H]=result.display
 const X=q=>(q-x)*W/w,Y=q=>(q-y)*H/h
 function poly(corners,color,fill=.08){
  const pts=corners.map(p=>X(p[0])+','+Y(p[1])).join(' ')
  return '<polygon points="'+pts+'" stroke="'+color+'" stroke-width="1.2" fill="'+color+'" fill-opacity="'+fill+'"/>'
 }
 function caption([x,y],text,color){
  return '<text x="'+X(x)+'" y="'+Y(y)+'" font-family="Arial" font-weight="bold" font-size="12" stroke="#020407" stroke-width="2.6" paint-order="stroke" fill="'+color+'">'+text+'</text>'
 }
 const body=[]
 for(const r of zones){
  const outline=r.shape==='circle'?Array.from({length:32},(_,i)=>[r.x+r.r*Math.cos(i*Math.PI/16),r.y+r.r*Math.sin(i*Math.PI/16)]):rectCorners(r)
  body.push(poly(outline.map(p=>sample(frame,fit,p)),'#ff5463',.22))
 }
 for(const part of state.parts){
  const points=rectCorners(part).map(p=>sample(frame,fit,p))
  body.push(poly(points,'#36ffac'))
  if(options.labels&&options.overlay==='measure')body.push(caption(part.sourceBox,part.id,'#36ffac'))
 }
 if(options.overlay!=='measure'){
  const regions=regionsOf(specimen,state,options.overlay,result.region)
  for(const r of regions){
   const [a,b,w,h]=r.box
   const color=r.area>=14?'#ffe200':'#4be4ff'
   body.push(poly([[a,b],[a+w,b],[a+w,b+h],[a,b+h]],color))
   if(options.labels)body.push(caption([a,b-.5],r.id,color))
  }
 }
 const vector='<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'">'+body.join('')+'</svg>'
 return {...result,image:await sharp(result.image).composite([{input:Buffer.from(vector)}]).png().toBuffer(),
  key:'绿色为实测重投影，红色仅示禁放范围，黄色为待查光斑，蓝色为小光斑。如有重叠请放大核对裸原片。'}
}
