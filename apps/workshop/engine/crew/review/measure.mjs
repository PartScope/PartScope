// Read the checked-in bytes, not a preview, proxy, or regenerated alternative.
// All coordinates are in the BOM's millimetre frame (+x right, +y down).
import {Box3,Matrix4,Ray,Triangle,Vector3} from 'three'
import {verifyStorage} from '../../library.mjs'
import {hash,need,round} from '../../util.mjs'
import {inspectModel,assessModel} from '../../glb.mjs'
import {validFit} from '../../fit-record.mjs'
import {verifyStock} from '../../stock/bindings.mjs'
import {readGLB} from '../../stock/shape.mjs'
import {assemble,readAssembly,worldGeometry} from '../../production/assembly.mjs'
import {verifyInterfaces} from '../../production/gauges.mjs'
import {protocol} from '../../production/contract.mjs'
import {requireCoverage} from '../coverage.mjs'
import {policy} from '../../../rules/contract.mjs'
import {excludingLocator} from '../cert/locators.mjs'

const V=(...p)=>new Vector3(...p)
const byId=(doc)=>new Map(doc.bom.parts.filter(p=>p.physical).map(p=>[p.id,p]))
function entry(doc,place,prim){
 const xyz=prim.position,idx=prim.index
 const [W,H]=[doc.identity.width,doc.identity.height]
 const box=new Box3(),v=V()
 const read=(i,out)=>out.set(W/2+xyz[3*i]*1000,H/2-xyz[3*i+1]*1000,xyz[3*i+2]*1000)
 for(let k=0;k<xyz.length/3;k++)box.expandByPoint(read(k,v))
 return {owner:place.id,read,box,idx,metal:prim.metal,color:prim.color}
}
async function surfaces(doc,data){
 const {scene}=await readGLB(data),parts=byId(doc),places=new Map()
 let primitives=0,painted=0,bump=0,masks=0,cut=0
 const styles=new Set(),thin=new Map()
 function walk(node,ancestor){
  const key=node.getExtras()?.partscopeId||node.getName()
  const owner=parts.has(key)?key:ancestor,mesh=node.getMesh()
  if(mesh){
   need(owner,'存在无法溯源的 GLB 网格')
   const world=new Matrix4().fromArray(node.getWorldMatrix())
   if(!places.has(owner))places.set(owner,{id:owner,primitives:[]})
   for(const p of mesh.listPrimitives()){
    const part=worldGeometry(p,world),mat=p.getMaterial()
    const opacity=mat.getBaseColorFactor()[3],map=mat.getBaseColorTexture()
    painted+=+!!map;bump+=+!!mat.getNormalTexture()
    masks+=+!!mat.getMetallicRoughnessTexture()
    if(mat.getAlphaMode()==='MASK')cut++
    styles.add([part.color.slice(0,3).map(v=>round(v,3)),round(part.metal),round(mat.getRoughnessFactor()),map?.getName()].join(':'))
    if(mat.getAlphaMode()==='OPAQUE'||opacity>.06)thin.set(owner,true)
    primitives++
    places.get(owner).primitives.push(part)
   }
  }
  for(const c of node.listChildren())walk(c,owner)
 }
 for(const n of scene.listChildren())walk(n)
 const sheets=[...parts.keys()].filter(id=>!thin.has(id))
 return {groups:[...places.values()],sheets,styles:styles.size,materials:{primitives,painted,bump,masks,cut}}
}
function eachFace(body,fn){
 const a=V(),b=V(),c=V()
 const {idx,read}=body
 for(let j=0;j<idx.length;j+=3){
  if(fn(read(idx[j],a),read(idx[j+1],b),read(idx[j+2],c)))return true
 }
 return false
}
function shoot(bodies,from,to,filter){
 const ray=new Ray(V(...from),V(...to).sub(V(...from)))
 const length=ray.direction.length()
 need(length>.0001,'测线的起点和终点必须不同')
 ray.direction.normalize()
 const out=[],v=V()
 for(const q of bodies){
  if(filter&&!filter(q)||!ray.intersectBox(q.box,v))continue
  if(!q.box.containsPoint(ray.origin)&&ray.origin.distanceTo(v)>length+1e-5)continue
  eachFace(q,(a,b,c)=>{
   if(ray.intersectTriangle(a,b,c,false,v)){
    const d=v.distanceTo(ray.origin)
    if(d<=length+.00001)out.push({id:q.owner,d:round(d),at:v.toArray().map(x=>round(x)),metal:round(q.metal,2)})
   }
   return false
  })
 }
 out.sort((a,b)=>a.d-b.d)
 return out.filter((x,i)=>!i||x.id!==out[i-1].id||Math.abs(x.d-out[i-1].d)>.001)
}
// Intersect the actual slab before projection. Projecting a whole sloping
// triangle can falsely report a screw or cable outside the inspected depth.
function circle(a,b,c,r,z0,z1){
 const clip=(list,z,sign)=>{
  const out=[]
  for(let k=0;k<list.length;k++){
   const p=list[k],q=list[(k+1)%list.length],inside=sign*(p.z-z)>=0
   if(inside)out.push(p)
   if(inside!==(sign*(q.z-z)>=0))out.push(p.clone().lerp(q,(z-p.z)/(q.z-p.z)))
  }
  return out
 }
 const pts=clip(clip([a,b,c],z0,1),z1,-1)
 let lo=false,hi=false
 for(let k=0;k<pts.length;k++){
  const p=pts[k],q=pts[(k+1)%pts.length],dx=q.x-p.x,dy=q.y-p.y
  const t=Math.min(1,Math.max(0,-(p.x*dx+p.y*dy)/(dx*dx+dy*dy||1)))
  if((p.x+dx*t)**2+(p.y+dy*t)**2<r*r)return true
  const d=p.x*q.y-p.y*q.x
  if(d<0)lo=true
  if(d>0)hi=true
 }
 return pts.length>2&&lo!==hi
}
function intrusion(p,z){
 const t=Math.min(policy.maxCollisionMM,z.d*.12,(z.r||Math.min(z.w,z.h))*.12)
 const h=z.d*.5-t,angle=(z.angle||0)*Math.PI/180,co=Math.cos(angle),sn=Math.sin(angle)
 const r=z.r?z.r-t:Math.hypot(z.w,z.h)*.5
 const box=new Box3(V(z.x-r,z.y-r,z.z-h),V(z.x+r,z.y+r,z.z+h))
 if(!box.intersectsBox(p.box))return false
 const local=v=>{const x=v.x-z.x,y=v.y-z.y;v.set(co*x+sn*y,co*y-sn*x,v.z-z.z)}
 const rect=z.r?null:new Box3(V(t-z.w/2,t-z.h/2,-h),V(z.w/2-t,z.h/2-t,h))
 const tri=new Triangle()
 return eachFace(p,(a,b,c)=>{
  if(Math.max(a.z,b.z,c.z)<z.z-h||Math.min(a.z,b.z,c.z)>z.z+h||
     Math.max(a.x,b.x,c.x)<z.x-r||Math.min(a.x,b.x,c.x)>z.x+r||
     Math.max(a.y,b.y,c.y)<z.y-r||Math.min(a.y,b.y,c.y)>z.y+r)return false
  local(a);local(b);local(c)
  return z.r?circle(a,b,c,r,-h,h):rect.intersectsTriangle(tri.set(a,b,c))
 })
}
function inspectZones(doc,allBodies,issues){
 const parts=byId(doc),examples=[],fit=validFit(doc)
 let holes=0,rays=0,tested=0,blocked=0,centres=0
 for(const z of doc.bom.zones){
  const exceptions=new Set(z.allowed),hits=new Set(),bore=z.kind==='bore'
  const passage=fit?.passages?.find(q=>q.zone===z.id)
  const mate=passage?.shaft
  const bodies=excludingLocator(allBodies,z,passage?.locator)
  // Allowed means intentional engagement. A substrate exempted for its
  // annular ring must still have a real drilled opening down the middle.
  if(bore){
   holes++
   for(const [cx,cy] of [[0,0],[.16,0],[-.16,0],[0,.16],[0,-.16]]){
    const pt=[z.x+z.r*cx,z.y+z.r*cy]
    const found=shoot(bodies,[...pt,z.z-z.d/2],[...pt,z.z+z.d/2],
     q=>q.owner!==mate?.id&&(parts.get(q.owner)?.kind==='base'||!exceptions.has(q.owner)))
    rays++
    for(const q of found)hits.add(q.id)
   }
  }
  for(const q of bodies){
   if(exceptions.has(q.owner)||mate?.id===q.owner||hits.has(q.owner))continue
   if(intrusion(q,z))hits.add(q.owner)
   tested++
  }
  // A keepout wholly enclosed in a solid has no face inside the test
  // cylinder/box. Cast a line through its centre and use parity per solid.
  const from=[z.x,z.y,z.z],to=[z.x,z.y,doc.identity.depth+z.d+10]
  for(const q of bodies)if(!exceptions.has(q.owner)&&q.owner!==mate?.id&&!hits.has(q.owner)&&q.box.containsPoint(V(...from))){
   centres++
   const above=shoot([q],from,to),below=shoot([q],from,[z.x,z.y,-to[2]])
   if(above.length%2&&below.length%2)hits.add(q.owner)
  }
  if(hits.size){
   blocked++
   const ids=[...hits].slice(0,12)
   examples.push({zone:z.id,kind:z.kind,ids})
   if(issues.length<56)issues.push(z.id+' '+z.name+' 被实际网格占用 · '+ids.join('、'))
  }
 }
 return {zones:doc.bom.zones.length,holes,rays,centres,tested,blocked,examples:examples.slice(0,12)}
}
// Re-use the same full-depth test on a read-back scene at transfer time.
export function measuredZones(doc,groups){
 const issues=[],bodies=groups.flatMap(g=>g.primitives.map(p=>entry(doc,g,p)))
 return {metrics:inspectZones(doc,bodies,issues),issues}
}
function solidChecks(groups,issues){
 let triangles=0,zero=0
 const seen=new Set()
 for(const {owner,idx,read} of groups){
  const a=V(),b=V(),c=V()
  for(let i=0;i<idx.length;i+=3){
   read(idx[i],a);read(idx[i+1],b);read(idx[i+2],c)
   const area=b.sub(a).cross(c.sub(a)).lengthSq()
   need(Number.isFinite(area),'三角形出现非有限坐标 '+owner)
   if(area<1e-17)zero++
   else seen.add(owner)
   triangles++
  }
 }
 if(triangles===zero)issues.push('实体表面均退化为线段')
 const empty=[...new Set(groups.map(p=>p.owner))].filter(k=>!seen.has(k))
 if(empty.length)issues.push('分件没有有效三角形 · '+empty.slice(0,8).join('、'))
 return {triangles,zero,owners:seen.size}
}
export async function measure(lib,doc,lines){
 const data=lib.get(doc.model.hash)
 if(lines){
  const {groups}=await surfaces(doc,data),bodies=groups.flatMap(g=>g.primitives.map(p=>entry(doc,g,p)))
  return lines.map(({from,to})=>{
   const results=shoot(bodies,from,to)
   return {from,to,total:results.length,hits:results.slice(0,32)}
  })
 }
 const issues=[],metrics={}
 const missing=verifyStorage(lib,doc)
 need(!missing.length,'缺少实物原件、配准、模型或其版本已发生变化 · '+missing[0]?.hash)
 const current=await inspectModel(data),previous=lib.data(doc.model.data)
 need(hash(current)===hash(previous),'实际 GLB 与保存的检测数据不一致，需重新检入')
 requireCoverage(doc,current)
 const verified=assessModel(doc,current)
 issues.push(...verified.errors.map(t=>t.message))
 Object.assign(metrics,{size:current.size,triangles:current.triangles,normalMissing:current.normalMissing,
  noPBR:current.noPBR,images:current.images,objects:Object.keys(verified.mapped).length})
 if(doc.stock){
  const s=await verifyStock(lib,doc,data)
  need(s.digest===doc.stock.digest&&s.samples===doc.model.stock?.samples&&s.instances===doc.model.stock?.instances,'版本锁或装配实例与实测不一致')
  metrics.stock={instances:s.instances,samples:s.samples,lock:s.digest}
 }
 if(doc.model.geometry){
  const {verifyGeometryReceipt}=await import('../geometry/receipt.mjs')
  const independent=await verifyGeometryReceipt(lib,doc)
  need(independent.ok,'工坊实物装配复测未通过 · '+independent.issues.slice(0,6).join('；'))
  metrics.geometry=independent.metrics
 }
 if(doc.model.cell){
  const {verifyCellReceipt}=await import('../cert/index.mjs')
  const independent=await verifyCellReceipt(lib,doc)
  need(independent.ok,'专业显卡车间独立复测未通过 · '+independent.issues.slice(0,6).join('；'))
  metrics.cell=independent.metrics
 }
 if(doc.model.panel){
  const {verifyPanelReceipt}=await import('../panel/receipt.mjs')
  const independent=await verifyPanelReceipt(lib,doc)
  need(independent.ok,'板卡车间独立复测未通过 · '+independent.issues.slice(0,6).join('；'))
  metrics.panel=independent.metrics
 }
 const fit=validFit(doc)
 if(doc.model.clearance&&!fit)issues.push('净空凭据已过期')
 if(fit){
  const blocked=fit.passages?.filter(r=>r.failed.length)||[]
  metrics.fit={intersections:fit.intersections.length,blocked:blocked.length,candidates:fit.candidates}
  if(fit.intersections.length||blocked.length)issues.push('装配净空报告存在未消除的穿插或堵孔')
 }
 if(doc.factory?.protocol===protocol&&!doc.model.geometry){
  const plan=lib.data(doc.factory.plan),witness=lib.data(doc.factory.receipt.witness)
  const {signatures}=await assemble(lib,doc,plan)
  const read=await readAssembly(lib,doc,data,signatures)
  const rows=verifyInterfaces(read,plan,witness.offset)
  need(rows.length&&rows.length===plan.gauges.length&&hash(rows)===hash(witness.tests),'接口复测与已记录量规不一致')
  metrics.gauges=rows.map(({id,type,rays,contacts,pitch})=>({id,type,rays,contacts,pitch}))
  if(rows.some(r=>r.deviations?.length))issues.push('量规发现露件或越界')
 }
 const {groups,materials,sheets,styles}=await surfaces(doc,data)
 if(sheets.length)issues.push('实体实际透明或缺少材质 · '+sheets.slice(0,6).join('、'))
 if(groups.length>1&&styles===1&&new Set(doc.bom.parts.filter(p=>p.physical).map(p=>p.material)).size>1&&!materials.painted)
  issues.push('清单声明了多种材料，模型实际只有一套相同的纯色表面')
 const bodies=groups.flatMap(g=>g.primitives.map(p=>entry(doc,g,p)))
 const topology=solidChecks(bodies,issues)
 if(topology.triangles!==current.triangles)issues.push('实际场景与 GLB 三角面数量不符')
 const zones=inspectZones(doc,bodies,issues)
 Object.assign(metrics,{materials:{...materials,styles},topology,zones})
 return {issues,metrics}
}
