import {geometryTools} from '../../../engine/crew/geometry/index.mjs'
import {createShape,preview,register} from '../../../engine/stock/registry.mjs'
import {z} from 'zod'
import assert from 'node:assert/strict'
export function harness(t,role,frame=()=>assert.fail('Only push may publish')){
 const handlers={}
 geometryTools({lib:t.lib,id:t.id,role,read:()=>t.lib.read(t.id),change:t.edit,frame,
  order:{key:'fixture-1',query:'PS-04',id:t.id,role},tool(name,description,schema,invoke){
   const json=z.toJSONSchema(schema,{io:'input'})
   assert.equal(json.type,'object')
   assert.equal(json.additionalProperties,false)
   assert.ok(description)
   assert.ok(!Object.hasOwn(handlers,name))
   handlers[name]=raw=>invoke(schema.parse(raw||{}))
  }})
 return handlers
}
export const pixelBox=({x,y,w,h,side})=>[((side==='back'?88-x:x)+6-w/2)*18,(5+y-h/2)*18,18*w,18*h]
export function sites(doc){
 const source=view=>doc.sources.find(s=>s.view===view).id
 return {
  parts:doc.bom.parts.map(p=>({
   ...Object.fromEntries(['id','name','kind','material','side','z','d','detail'].map(k=>[k,p[k]])),
   box:pixelBox(p),source:source(p.side==='back'?'back':p.id==='HS1'?'front':'bare'),level:'verified',
   ...(p.id==='HS1'?{marking:'PS04'}:{})
  })),
  zones:doc.bom.zones.map(q=>({id:q.id,name:q.name,kind:q.kind,z:q.z,d:q.d,box:pixelBox({...q,w:q.r*2,h:q.r*2}),
   source:source('front'),allowed:q.allowed,detail:q.reason}))
 }
}
export async function common(lib){
 const session='crew-geometry-test'
 const d=await createShape(lib,session,{id:'crew-c26',params:{kind:'passive',family:'capacitor',width:2.6,depth:1.4,height:1.08}})
 await preview(lib,session,d.ticket)
 return register(lib,session,{ticket:d.ticket,expected:d.model,review:'PS-04 校验夹具的实物尺寸、引脚数量与端面'})
}
export function custom(owner,segments){return {owner,segments,note:'合成夹具的机械校验截面与开孔'}}
export function baseGroup(doc){
 return custom('PCB',[{type:'plate',corner:1.5,bevel:.06,finish:{texture:'matte'},
  holes:doc.bom.zones.map(q=>({kind:'zone',zone:q.id,clearance:.11}))}])
}
export function mockDesign(doc){
 const hs=sites(doc).parts.find(q=>q.id==='HS1')
 const header=(owner,w,h,d,nx)=>custom(owner,[
  {type:'box',size:[w,h,d-1.2],at:[0,0,-.4],bevel:.08},
  ...Array.from({length:nx},(_,i)=>[
   {type:'box',size:[.8,.8,1],at:[(i-(nx-1)/2)*4,-7.35,(d-1)/2],
    bevel:.04,material:'gold',repeat:{count:8,step:[0,2.1,0]}},
   {type:'box',size:[1.05,1.05,.2],at:[(i-(nx-1)/2)*4,-7.35,-d/2+.1],
    bevel:.025,material:'tin',repeat:{count:8,step:[0,2.1,0]}}
  ]).flat()
 ])
 const gullWing=(x,n,pitch,span,level,vertical)=>[-1,1].map(side=>{
  const offset=-(n-1)*pitch/2
  return {type:'box',material:'tin',bevel:.02,at:vertical?[offset,side*x,level]:[side*x,offset,level],
   size:vertical?[.43,span,.18]:[span,.43,.18],repeat:{count:n,step:vertical?[pitch,0,0]:[0,pitch,0]}}
 })
 return [
  custom('HS1',[{type:'box',size:[21,21,1],at:[0,0,-2.5],bevel:.05,finish:{texture:'brushed'}},
   {type:'box',size:[.66,20.45,5],at:[-9.52,0,.5],repeat:{step:[1.36,0,0],count:15},bevel:.05},
   {type:'text',size:[.55,2,.005],at:[0,0,3.005],text:{label:'PS04',source:hs.source,box:hs.box,ink:'#eeeeee'}}]),
  custom('U1',[{type:'box',size:[14.22,14.22,1.32],at:[0,0,.09],bevel:.1},
   ...gullWing(7.55,16,.86,.9,-.66,false),...gullWing(7.55,16,.86,.9,-.66,true)]),
  custom('U2',[{type:'box',size:[7.1,7,1.12],at:[0,0,.09],bevel:.08},...gullWing(4,8,.75,1,-.56,false)]),
  header('J1',10,23,6.2,2),header('J2',7,20,3.5,1)
 ]
}
