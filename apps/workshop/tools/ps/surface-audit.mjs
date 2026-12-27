// Optical diagnostics, separate from dimensional acceptance. Work on the
// actual exported primitive, including library parts. Do not modify the GLB.
// A planar patch is an edge-connected set of coplanar triangles, never a
// single face of a low-sided cylinder or the two halves of a curved quad.
import {Vector3} from 'three'
import {componentIO} from './precision.mjs'
const radians=180/Math.PI
const flat=Math.cos(.025/radians), tilted=Math.cos(6/radians), smooth=Math.cos(15/radians)
const round=n=>+n.toFixed(3)
const dot=(t,i,j)=>t[i*4]*t[j*4]+t[i*4+1]*t[j*4+1]+t[i*4+2]*t[j*4+2]
function representative(parent,i){
 while(parent[i]!==i){
  parent[i]=parent[parent[i]]
  i=parent[i]
 }
 return i
}
export function diagnoseSurface(p,n,t,idx){
 const num=(idx?.length??p.length/3)/3
 const f=new Float64Array(3*num),area=new Float64Array(num),angle=new Float32Array(num)
 const incident=new Int32Array(p.length/3).fill(-1),prev=new Int32Array(3*num)
 const parent=new Int32Array(num)
 let flips=0,abrupt=0,inverted=0,distorted=0,maxAngle=0,patches=0,mm2=0,smoothTriangles=0
 const c=new Vector3(),a=new Vector3(),b=new Vector3(),face=new Vector3()
 const at=k=>idx?idx[k]:k
 for(let i=0;i<num;i++){
  parent[i]=i
  const k=i*3,u=at(k),v=at(k+1),w=at(k+2)
  c.fromArray(p,u*3)
  a.fromArray(p,v*3).sub(c)
  b.fromArray(p,w*3).sub(c)
  face.crossVectors(a,b)
  const l=face.length()
  if(l<2e-13)continue
  area[i]=l*5e5 // square millimetres, local model space
  face.multiplyScalar(1/l).toArray(f,k)
  a.fromArray(n,u*3);b.fromArray(n,v*3);c.fromArray(n,w*3)
  const da=face.dot(a),db=face.dot(b),dc=face.dot(c)
  const worst=Math.min(da,db,dc)
  if(Math.max(da,db,dc)<-.1)inverted++
  if(worst<tilted)angle[i]=Math.acos(Math.max(-1,worst))*radians
  if(t&&Math.min(a.dot(b),b.dot(c),c.dot(a))>smooth){
   smoothTriangles++
   if(t[4*u+3]!==t[4*v+3]||t[4*v+3]!==t[4*w+3])flips++
   else if(Math.min(dot(t,u,v),dot(t,u,w),dot(t,w,v))<.6)abrupt++
  }
  for(let j=k;j<k+3;j++){
   const start=at(j),end=at(j===k+2?k:j+1)
   // Well-formed adjacent triangles traverse the common edge oppositely.
   // Cap the search on fan-shaped meshes with very high vertex valence.
   let hops=0
   for(let h=incident[end];h>=0&&hops++<64;h=prev[h]){
    if(at(h%3===2?h-2:h+1)!==start)continue
    const other=Math.floor(h/3),x=other*3
    if(face.x*f[x]+face.y*f[x+1]+face.z*f[x+2]>flat){
     const src=representative(parent,other),dst=representative(parent,i)
     if(src!==dst)parent[src]=dst
    }
    break
   }
   prev[j]=incident[start]
   incident[start]=j
  }
 }
 // Do not count degenerate caps and tiny seam fragments. A continuously
 // varying normal on a true fillet is expected, not a failed flat face.
 const count=new Uint32Array(num),sizes=new Float64Array(num)
 for(let i=0;i<num;i++)if(area[i]){
  const root=representative(parent,i)
  parent[i]=root
  count[root]++;sizes[root]+=area[i]
 }
 // A straight run of a swept tube is itself a flat strip. Its normals
 // interpolate between just two generators. Do not report this deliberate
 // smoothing as a panel. Reuse the no-longer-needed incidence storage.
 const bands=prev
 bands.fill(-1)
 const agrees=(a,b)=>n[3*a]*n[3*b]+n[3*a+1]*n[3*b+1]+n[3*a+2]*n[3*b+2]>.99998
 for(let i=0;i<num;i++){
  const root=parent[i],k=3*root
  if(count[root]<4||sizes[root]<.2||bands[k+2]!==-1)continue
  for(let j=3*i;j<3*i+3;j++){
   const v=at(j)
   if(bands[k]===-1)bands[k]=v
   else if(!agrees(v,bands[k])){
    if(bands[k+1]===-1)bands[k+1]=v
    else if(!agrees(v,bands[k+1])){bands[k+2]=v;break}
   }
  }
 }
 let planeTriangles=0
 for(let i=0;i<num;i++){
  const root=parent[i]
  if(count[root]<4||sizes[root]<.2)continue
  if(i===root)patches++
  planeTriangles++
  if(angle[i]&&bands[3*root+2]!==-1){
   distorted++;mm2+=area[i]
   maxAngle=Math.max(maxAngle,angle[i])
  }
 }
 return {triangles:num,patches,planeTriangles,distorted,mm2:round(mm2),maxAngle:round(maxAngle),
  smoothTriangles,flips,abrupt,inverted}
}
export async function auditSurfaces(bytes){
 const doc=await componentIO().readBinary(bytes)
 const seen=new Map(),details=[]
 let skipped=0
 const root=doc.getRoot()
 for(const s of root.getDefaultScene()?[root.getDefaultScene()]:root.listScenes())s.traverse(visit)
 function visit(node){
  const mesh=node.getMesh()
  if(!mesh)return
  let ancestor=node
  while(ancestor&&!ancestor.getExtras().partscopeId)ancestor=ancestor.getParentNode()
  const owner=ancestor?.getExtras().partscopeId||node.getName()||mesh.getName()
  for(const prim of mesh.listPrimitives()){
   const attr=k=>prim.getAttribute(k)?.getArray()
   const p=attr('POSITION'),n=attr('NORMAL'),t=attr('TANGENT')
   if(!p||!n||prim.getMode()!==4||!(n instanceof Float32Array)||t&&!(t instanceof Float32Array)){skipped++;continue}
   let data=seen.get(prim)
   if(!data){
    data=diagnoseSurface(p,n,t,prim.getIndices()?.getArray())
    seen.set(prim,data)
   }
   details.push({owner,material:prim.getMaterial()?.getName()||node.getName(),...data})
  }
 }
 const sum=k=>details.reduce((val,row)=>val+row[k],0)
 const total={primitives:details.length,skipped,triangles:sum('triangles'),patches:sum('patches'),
  planeTriangles:sum('planeTriangles'),distorted:sum('distorted'),mm2:round(sum('mm2')),
  flips:sum('flips'),abrupt:sum('abrupt'),inverted:sum('inverted')}
 return {total,details}
}
export function surfaceReport({total,details}){
 const worst=list=>[...new Set(list.map(q=>q.owner))].slice(0,5)
 const planar=worst(details.filter(x=>x.distorted).sort((a,b)=>b.mm2-a.mm2))
 const tangents=worst(details.filter(x=>x.flips+x.abrupt).sort((a,b)=>b.flips+b.abrupt-a.flips-a.abrupt))
 const winding=worst(details.filter(x=>x.inverted).sort((a,b)=>b.inverted-a.inverted))
 return {...total,planar,tangents,winding}
}
