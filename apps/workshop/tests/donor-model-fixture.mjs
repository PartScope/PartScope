// Synthetic layout disconnected from any personal library or order.
// The public 288-land primitive and production assembly compiler are real.
import {makeUDIMMInsert} from '../engine/production/dram/udimm-card.mjs'
import {normalizeGLB} from '../engine/stock/shape.mjs'
import {hash,sha} from '../engine/util.mjs'
import {exposedShape} from '../engine/crew/prefab/geometry-edge.mjs'
import {build,localKey} from '../engine/crew/geometry/build.mjs'
import {keepouts} from '../engine/crew/donor/annotation-frame.mjs'

const W=135,H=45,D=8,m=W/2,d=1.23,w=133.35,e=H-4.7,t=H-31.25,z=.023
const identity={width:W,height:H,depth:D}
function row(id,x,y,w,h,d,kind='base',material='mask',Z=z){
 return {id,physical:true,name:'合成样件 '+id,material,kind,side:'front',x,y,z:Z,w,h,d,angle:0}
}
function add(bp,p,segments){
 bp.parts.push(p)
 const choice={item:{owner:p.id,mode:'custom'},pose:hash(p)}
 bp.choices.push(choice)
 bp.groups.push({owner:p.id,note:'离线检具合成外形',segments,pose:localKey({},p,choice,segments)})
}
function ear(sign,bp,edge){
 const owner=sign>0?'EDGE_LEFT':'EDGE_RIGHT',outer=m-sign*w/2,inner=outer+sign*3.3
 const p=row(owner,(inner+outer)/2,(e+t)/2,3.3,e-t,d)
 const slots=[H-9.5,H-16.1].map(y=>({depth:2.1,r:0,top:y-1.5,bottom:y+1.5}))
 const points=[[outer,e]]
 for(const slot of slots)points.push([outer,slot.bottom],[outer+sign*slot.depth,slot.bottom],[outer+sign*slot.depth,slot.top],[outer,slot.top])
 points.push([outer,t],[inner,t],[inner,e-.7],[inner+.13*sign,e])
 p.w+=.13;p.x+=sign*.065
 const data={owner,base:hash(edge),geometry:{outer,sign,points,slots,bores:[],join:e,seam:[outer,inner+.13*sign].sort((a,b)=>a-b)}}
 bp.rims.push({...data,digest:hash(data)})
 add(bp,p,[{type:'plate',outline:points.map(([x,y])=>[x-p.x,y-p.y]),size:[p.w,p.h,d-.0002]}])
}
async function housing(){
 const bp={partial:true,changed:false,size:[W,H,D],parts:[],choices:[],rims:[],groups:[],edge:{
  profile:'d5-udimm',version:'1.1.0',bottom:H,mask:'#263535',key:m-1.425,flip:true,
  pins:288,banks:[69,75],pitch:.85,axis:'Y 180°'}}
 const contacts=await normalizeGLB((await makeUDIMMInsert()).bytes)
 const [a,b,c]=contacts.size
 const edge={...row('EDGE',m,H-1.425,a,b,c,'contact','gold'),side:'back',angle:180}
 const base=row('EDGE_PCB',m,(H+e)/2,w,H-e,d)
 const key='fixture.standard@1.1.0',model=sha(contacts.bytes)
 bp.parts.push(edge)
 bp.choices.push({item:{owner:'EDGE',mode:'library',key},model})
 const doc={identity,stock:{placements:'synthetic',locks:[{key,model,size:contacts.size}]}}
 const lib={data:()=>[{owner:'EDGE',key,x:edge.x,y:edge.y,z:edge.z,side:edge.side,angle:edge.angle}],get:()=>contacts.bytes}
 add(bp,base,exposedShape(base,bp.edge).segments)
 ear(1,bp,base);ear(-1,bp,base)
 add(bp,row('sample-cover',m,23,125,32,1,'spreader','gold',2.4),[{type:'box',bevel:.2}])
 add(bp,row('sample-prism',m,4,103,4,2,'guard','glass',1),[{type:'box',bevel:.4}])
 bp.digest=hash(bp)
 const bytes=await build(lib,doc,bp,bp.parts)
 return {bp,bytes}
}
export async function donorFixture(){
 const original=await housing()
 const bp=original.bp
 const f={prefab:bp.digest,size:bp.size,top:t,edgeX:m,z,thickness:d,seatZ:z-d/2,face:'back',keyX:bp.edge.key,
  pcbWidth:w,pcbHeight:31.25,left:m-w/2,right:m+w/2,bottom:H,rimBottom:e}
 const pkg={choices:[],groups:[],parts:[]},source=sha('original-coupon')
 const item=row('body',m,H/2,9,7,1,'ic','resin',0)
 add(pkg,item,[{type:'box',size:[8.84,6.9,.16],at:[0,0,-.42],bevel:.02},
  {type:'box',size:[9,7,.84],at:[0,0,.08],bevel:.063}])
 const asset=await build({},{identity},pkg,pkg.parts)
 const lock={key:'synthetic.exterior@1.0.0',model:sha(asset),size:[9,7,1]}
 const parts=[[21,20,0],[93,29,90],[51,28,-11]].map(([x,y,angle],i)=>({
  ...item,id:'T'+(i+1),name:'合成贴装体',category:'ic',side:'back',level:'inferred',proof:'coupon-1',sourceHash:source,
  sourceBox:[x*10,y*10,90,70],stockKey:lock.key,stockModel:lock.model,x,y,z:f.seatZ-.5,zBasis:'center',seatZ:f.seatZ,angle}))
 const points=['upper','lower','hole'].flatMap(k=>['left','right'].map(s=>({name:k+'-'+s,px:[20,42]})))
 const zones=keepouts(f,{id:'coupon-1',hash:source,transform:{points,mmToPX:[10,0,0,0,-10,500,0,0,1]}})
 const stock={frame:f,parts,level:'inferred',zones,registration:sha('registration'),annotation:sha('annotation'),proof:sha('stock'),
  locks:[lock],bytes:new Map([[lock.key,asset]]),missing:[],unresolved:[]}
 return {stock,original}
}
