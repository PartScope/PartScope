// Independent rig inspection against full-resolution GLB triangles. Physical
// millimetres are used even when source accessors are normalized or indexed.
// Report intersections for human classification. Contact is often intentional.
import {Box3,BufferAttribute,BufferGeometry,Matrix4,Vector3} from 'three'
import {MeshBVH} from 'three-mesh-bvh'
import {guardedPairDistance,verifiedIntersection} from './witness-distance.mjs'
import {componentIO} from './precision.mjs'
const V=(p=[])=>new Vector3(...p)
const trim=n=>+n.toFixed(4)
const vector=a=>a.toArray().map(trim)
const nameOf=node=>{
 for(let p=node;p;p=p.getParentNode())if(p.getExtras().partscopeId)return p.getExtras().partscopeId
 return node.getName()
}
export async function fixture(bytes,shift=[0,0,0],hide=[]){
 const doc=await componentIO().readBinary(bytes)
 const scene=doc.getRoot().getDefaultScene()||doc.getRoot().listScenes()[0]
 const groups=new Map(),geos=new Map(),omit=new Set(hide.map(s=>s.toLowerCase()))
 const offset=shift?.isMatrix4?shift:new Matrix4().makeTranslation(...shift)
 scene.traverse(node=>{
  if(!node.getMesh())return
  const id=nameOf(node)
  if(!id||omit.has(id.toLowerCase()))return
  const m=new Matrix4().fromArray(node.getWorldMatrix())
  for(const i of [12,13,14])m.elements[i]*=1000
  m.premultiply(offset)
  for(const prim of node.getMesh().listPrimitives()){
   if(prim.getMode()!==4||prim.getMaterial()?.getExtras().partscopeMark==='sample')continue
   if(!geos.has(prim)){
    const p=prim.getAttribute('POSITION'),g=new BufferGeometry(),pt=[]
    const v=new Float32Array(3*p.getCount())
    for(let i=0;i<p.getCount();i++){
     p.getElement(i,pt)
     v[i*3]=pt[0]*1000;v[i*3+1]=pt[1]*1000;v[i*3+2]=pt[2]*1000
    }
    g.setAttribute('position',new BufferAttribute(v,3))
    const indices=prim.getIndices()?.getArray()
    // A GLB can share one index accessor across independent instances. Each
    // BVH partitions it in place, even if their world-space triangles differ.
    if(indices)g.setIndex(new BufferAttribute(indices.slice(),1))
    g.computeBoundingBox()
    geos.set(prim,g)
   }
   const g=geos.get(prim),bounds=g.boundingBox.clone().applyMatrix4(m)
   if(!groups.has(id))groups.set(id,{id,bounds:new Box3(),meshes:[]})
   const part=groups.get(id)
   part.bounds.union(bounds)
   const material=prim.getMaterial()
   // Preserve transparent label sheets for rendering and general inspection.
   // Cable contours distinguish a coplanar decal from a solid metal flange.
   const maskedSheet=material?.getAlphaMode()==='MASK' && !!material.getBaseColorTexture() &&
    (g.getIndex()?.count ?? g.getAttribute('position').count)===6 &&
    bounds.max.z-bounds.min.z<.001
   part.meshes.push({g,bounds,m,inv:m.clone().invert(),...(maskedSheet?{maskedSheet:true}:{})})
  }
 })
 return [...groups.values()]
}
function tree(g){return g.boundsTree??=new MeshBVH(g,{maxLeafSize:12})}
// With a single leaf, three-mesh-bvh's distance cast enters its range
// callback without first initializing the pruning box for the other tree.
// Traverse the larger mesh first in this case. A shallow no-tree view is
// used for nonuniform scales, so the metric stays in the first mesh.
const leaves=new WeakMap()
function single(bvh){
 if(!leaves.has(bvh)) {
  bvh.traverse((depth,isLeaf)=>{leaves.set(bvh,!!isLeaf);return true})
 }
 return leaves.get(bvh)
}
function pairDistance(x,y,a,b,s,limit){
 const lhs=tree(x.g), rhs=tree(y.g)
 let other=y.g
 if(single(lhs)&&!single(rhs)){
  const scale=V().setFromMatrixScale(y.m)
  if(scale.x>0&&Math.max(Math.abs(scale.x-scale.y),Math.abs(scale.x-scale.z))<=1e-7){
   return rhs.closestPointToGeometry(x.g,y.inv.clone().multiply(x.m),b,a,0,limit/scale.x)
  }
  other=Object.create(y.g,{boundsTree:{value:null}})
 }
 return lhs.closestPointToGeometry(other,x.inv.clone().multiply(y.m),a,b,0,limit/s)
}
// Restrict this clearance to a named pair of exposed surfaces. A bounding
// box can extend through the tray plane while the contact fits in a vent.
// BVH distance is expressed in the first mesh's local coordinates. Convert
// the witnesses back to mm, never treat an anisotropic scale as rigid.
export function nearestSurface(frame,part,maxDistance=2){
 let best
 const margin=new Box3()
 if(!frame||!part)return
 for(const x of frame.meshes){
  margin.copy(x.bounds).expandByScalar(maxDistance)
  if(!margin.intersectsBox(part.bounds))continue
  const {x:s,y:sy,z:sz}=V().setFromMatrixScale(x.m)
  if(!s||Math.max(Math.abs(s-sy),Math.abs(s-sz))>1e-7)return
  for(const y of part.meshes){
   if(!margin.intersectsBox(y.bounds))continue
   const a={},b={}
   const closest=guardedPairDistance(pairDistance,x,y,a,b,s,maxDistance)
   if(!closest)continue
   const first=a.point.applyMatrix4(x.m),second=b.point.applyMatrix4(y.m)
   const distance=first.distanceTo(second)
   if(distance>maxDistance||!Number.isFinite(distance))continue
   best={frame:frame.id,part:part.id,gap:trim(distance),trayPoint:vector(first),partPoint:vector(second)}
   if(!distance)return best
   maxDistance=distance
  }
 }
 return best
}
export function trayReview(h,body,board){
 const tray=body.find(p=>p.id===h.mounts.board.owner)
 if(!tray||!Number.isFinite(h.mounts.board.trayZ))return []
 return board.filter(p=>p.bounds.min.z<h.mounts.board.trayZ+2)
  .map(p=>nearestSurface(tray,p)).filter(Boolean).sort((a,b)=>a.gap-b.gap)
}
export function scanBoxes(parts,boxes,epsilon=.02){
 const hits=[]
 for(const [name,b]of Object.entries(boxes)){
  if(!b)continue
  const bounds=new Box3(V(b.min),V(b.max)).expandByScalar(-epsilon)
  const mixed=parts.filter(p=>bounds.intersectsBox(p.bounds)&&p.meshes.some(piece=>
   bounds.intersectsBox(piece.bounds)&&tree(piece.g).intersectsBox(bounds,piece.inv)))
  if(mixed.length)hits.push({name,hits:mixed.map(p=>p.id)})
 }
 return hits
}
// Clip only the triangles touching the tested volume. A long bent lead
// otherwise paints a large empty area from the switch to the header.
export function contactRegion(part,b){
 const volume=new Box3(V(b.min),V(b.max)),result=new Box3(),samples=[]
 const clip=(poly,key,edge,sign)=>{
  const out=[]
  let prev=poly.at(-1)
  for(const point of poly){
   const a=(prev[key]-edge)*sign>=0,c=(point[key]-edge)*sign>=0
   if(a!==c)out.push(prev.clone().lerp(point,(edge-prev[key])/(point[key]-prev[key])))
   if(c)out.push(point)
   prev=point
  }
  return out
 }
 for(const {g,bounds,m,inv} of part.meshes){
  if(!bounds.intersectsBox(volume))continue
  const local=volume.clone().applyMatrix4(inv)
  tree(g).shapecast({
   intersectsBounds:bounds=>bounds.intersectsBox(local),
   intersectsTriangle:tri=>{
    let poly=[tri.a,tri.b,tri.c].map(p=>p.clone().applyMatrix4(m))
    for(const k of ['x','y','z']){
     poly=clip(clip(poly,k,volume.min[k],1),k,volume.max[k],-1)
     if(!poly.length)return false
    }
    for(const pt of poly){result.expandByPoint(pt);samples.push(pt)}
    return false
   }
  })
 }
 if(!result.isEmpty()){
  const center=result.getCenter(V())
  const point=samples.reduce((a,p)=>p.distanceToSquared(center)<a.distanceToSquared(center)?p:a)
  return {min:vector(result.min),max:vector(result.max),point:vector(point)}
 }
}
export function scanMeshes(housing,parts){
 const hits=[]
 for(const a of housing)for(const b of parts){
  if(!a.bounds.intersectsBox(b.bounds))continue
  for(const x of a.meshes){
   if(!x.bounds.intersectsBox(b.bounds))continue
   const hit=b.meshes.find(y=>{
    if(!x.bounds.intersectsBox(y.bounds))return false
    tree(y.g)
    return tree(x.g).intersectsGeometry(y.g,x.inv.clone().multiply(y.m))&&verifiedIntersection(x,y)
   })
   if(!hit)continue
   const overlap=x.bounds.clone().intersect(hit.bounds)
   hits.push({frame:a.id,part:b.id,region:{min:vector(overlap.min),max:vector(overlap.max)}})
   break
  }
 }
 return hits
}
