// Preserve the registration, seams and authored normal field of small hard
// surface features. Never reverse a damaged reduced face or average it out.
// A retained triangle may inherit original oblique normals. A NEW triangle
// must agree with its vertex normals, with tighter tolerances on prominent surfaces.
import {MeshoptSimplifier} from 'meshoptimizer'
import {simplifyPrimitive} from '@gltf-transform/functions'

function vectorArray(attribute){
 const data=attribute.getArray()
 if(data instanceof Float32Array)return data
 const result=new Float32Array(attribute.getCount()*3),p=[]
 for(let i=0;i<attribute.getCount();i++){
  attribute.getElement(i,p)
  result.set(p,3*i)
 }
 return result
}

// This is the cosine of the largest deviation at a face corner. Zero area
// triangles are especially dangerous on an embossed letter or a thin fin.
function facing(p,n,a,b,c) {
 const dx=p[b]-p[a],dy=p[b+1]-p[a+1],dz=p[b+2]-p[a+2]
 const ex=p[c]-p[a],ey=p[c+1]-p[a+1],ez=p[c+2]-p[a+2]
 const x=dy*ez-dz*ey,y=dz*ex-dx*ez,z=dx*ey-dy*ex
 const len=Math.sqrt(x*x+y*y+z*z)
 if(!(len>0))return -2
 const na=n[a]*x+n[a+1]*y+n[a+2]*z,nb=n[b]*x+n[b+1]*y+n[b+2]*z,nc=n[c]*x+n[c+1]*y+n[c+2]*z
 const min=Math.min(na,nb,nc)/len
 if(min>.93)return min
 const mm2=len*5e5
 if(min<.015||(na+nb+nc)/(3*len)<.29)return -1
 // A bevel on an individual solder bead can be represented by a broader
 // arc. Keep lighting on the large, usually planar surfaces more precise.
 return min>=Math.min(.93,.015+mm2*1.2)?1:min
}

// A material may cover thousands of independent mechanical pieces. Try two
// constrained reductions. Restore any shell that would vanish or that fails
// the normal check, including the vertices on split UV and hard-normal seams.
function shells(indices,p) {
 const parent=MeshoptSimplifier.generatePositionRemap(p,3)
 const find=i=>{
   while(i!==parent[i]){
     parent[i]=parent[parent[i]]
     i=parent[i]
   }
   return i
 }
 for(let i=0;i<indices.length;i+=3){
   const a=find(indices[i])
   parent[find(indices[i+1])]=a
   parent[find(indices[i+2])]=a
 }
 for(let i=0;i<parent.length;i++)parent[i]=find(i)
 return parent
}
export function simplifySurface(indices,p,n,count,error,stats){
 if(indices.length<30||count>=indices.length)return indices
 const parent=shells(indices,p)
 const sizes=new Uint32Array(parent.length),selected=new Uint8Array(parent.length)
 for(let i=0;i<indices.length;i+=3)sizes[parent[indices[i]]]++
 const candidates=[indices]
 const target=Math.max(12,count)
 for(let pass=1;pass<=2;pass++){
  const weight=pass===1?.005:.001
  // Each material is reduced independently. A primitive's open perimeter
  // may actually meet another material on the same continuous surface.
  // Keep its original samples on both passes to avoid cracks at that seam.
  const [reduced]=MeshoptSimplifier.simplifyWithAttributes(
    indices,p,3,n,3,[weight,weight,weight],null,
    pass===1?target:Math.max(target,Math.floor(indices.length*.066)*3),error,
    pass===1?['LockBorder']:['LockBorder','Regularize'])
  if(!reduced.length||reduced.length>=indices.length)break
  candidates.push(reduced)
  // Negative counts mark rejected components. Never mix triangles from
  // different passes on a shell, even if just one corner needs a repair.
  const counts=new Int32Array(parent.length)
  let bad=0
  for(let i=0;i<reduced.length;i+=3){
   const a=reduced[i],b=reduced[i+1],c=reduced[i+2],part=parent[a]
   if(parent[b]!==part||parent[c]!==part)return indices
   if(counts[part]<0)continue
   if(facing(p,n,3*a,3*b,3*c)<.93){counts[part]=-1; bad++;continue}
   counts[part]++
  }
  for(let i=0;i<counts.length;i++){
   if(counts[i]>0 && counts[i]<sizes[i]){selected[i]=pass;sizes[i]=counts[i]}
  }
  if(!bad)break
  if(pass===1)stats.retry++
 }
 if(candidates.length===1){stats.preserved++;return indices}
 const mixed=new Uint32Array(indices.length)
 let used=0
 for(const [pass,source]of candidates.entries()){
  for(let i=0;i<source.length;i+=3){
   if(selected[parent[source[i]]]!==pass)continue
   mixed[used++]=source[i]
   mixed[used++]=source[i+1]
   mixed[used++]=source[i+2]
  }
 }
 return mixed.slice(0,used)
}

export function reduceFitPrimitive(prim,ratio,stats) {
 const n=prim.getAttribute('NORMAL')
 if(!n||prim.getMode()!==4||!prim.getIndices()||prim.getIndices().getCount()<30)return
 const normals=vectorArray(n)
 const simplifier={
  ...MeshoptSimplifier,
  simplify(indices,positions,stride,count,error){
   if(stride!==3||positions.length!==normals.length)throw Error('Mismatched normal field')
   return [simplifySurface(indices,positions,normals,count,error,stats),0]
  }
 }
 simplifyPrimitive(prim,{simplifier,ratio,error:.0016})
}
// Joining instances can move a very thin triangulation sliver far from
// the local origin. Preserve its own coordinate frame when one Float32
// step on a 500 mm assembly could cross its opposite edge (glTF metres).
export function keepFrame(mesh){
 for(const prim of mesh.listPrimitives()){
  if(prim.getMode()!==4)continue
  const pos=prim.getAttribute('POSITION')
  if(!pos)continue
  const p=pos.getArray()
  if(!(p instanceof Float32Array))return true
  const ids=prim.getIndices()?.getArray()
  const end=ids?.length??pos.getCount()
  for(let i=0;i<end;i+=3){
   const a=3*(ids?ids[i]:i),b=3*(ids?ids[i+1]:i+1),c=3*(ids?ids[i+2]:i+2)
   const dx=p[b]-p[a],dy=p[b+1]-p[a+1],dz=p[b+2]-p[a+2]
   const ex=p[c]-p[a],ey=p[c+1]-p[a+1],ez=p[c+2]-p[a+2]
   const x=dy*ez-dz*ey,y=dz*ex-dx*ez,z=dx*ey-dy*ex
   if(x*x+y*y+z*z<1e-14*Math.max(dx*dx+dy*dy+dz*dz,ex*ex+ey*ey+ez*ez))return true
  }
 }
 return false
}

// Inspect the final decoded asset, after vertex reordering and encoding.
// 'low' includes intentional hard edges and is a review signal only.
export function surveyFit(doc,onZeroArea){
 let triangles=0,degenerate=0,back=0,low=0,area=0,nonUnit=0,invalid=0
 for(const mesh of doc.getRoot().listMeshes())for(const prim of mesh.listPrimitives()){
  if(prim.getMode()!==4)continue
  const pos=prim.getAttribute('POSITION'),normal=prim.getAttribute('NORMAL')
  const p=vectorArray(pos),n=normal?vectorArray(normal):null,ids=prim.getIndices()?.getArray()
  const count=ids?.length??pos.getCount()
  if(n)for(let i=0;i<n.length;i+=3){
   const l=n[i]*n[i]+n[i+1]*n[i+1]+n[i+2]*n[i+2]
   if(!(Math.abs(Math.sqrt(l)-1)<=.002))nonUnit++
  }
  for(let i=0;i<count;i+=3){
   triangles++
   const a=3*(ids?ids[i]:i),b=3*(ids?ids[i+1]:i+1),c=3*(ids?ids[i+2]:i+2)
   const dx=p[b]-p[a],dy=p[b+1]-p[a+1],dz=p[b+2]-p[a+2]
   const ex=p[c]-p[a],ey=p[c+1]-p[a+1],ez=p[c+2]-p[a+2]
   const x=dy*ez-dz*ey,y=dz*ex-dx*ez,z=dx*ey-dy*ex
   const len=Math.sqrt(x*x+y*y+z*z)
   if(!Number.isFinite(len)){invalid++;continue}
   if(!len){degenerate++;onZeroArea?.(mesh,prim,i/3);continue}
   if(!n)continue
   const na=n[a]*x+n[a+1]*y+n[a+2]*z,nb=n[b]*x+n[b+1]*y+n[b+2]*z,nc=n[c]*x+n[c+1]*y+n[c+2]*z
   if(Math.max(na,nb,nc)<-.1*len){back++;area+=len/2}
   if(Math.min(na,nb,nc)<.55*len)low++
  }
 }
 return {triangles,degenerate,back,low,area,nonUnit,invalid}
}
export function assertFitSurface(doc,stage) {
 // Count a shared primitive once. Report its owners separately so an
 // author can repair the source without flattening every instance.
 const faults=new Map()
 const r=surveyFit(doc,(mesh,prim,face)=>{
  const entry=faults.get(prim)
  if(entry)entry.count++
  else if(faults.size<8)faults.set(prim,{mesh,firstFace:face,count:1})
 })
 if(r.invalid||r.nonUnit||r.degenerate||r.back){
  const report={...r,stage}
  if(faults.size){
   const root=doc.getRoot(),meshes=root.listMeshes(),owners=new Map()
   for(const {mesh} of faults.values())owners.set(mesh,new Set())
   for(const node of root.listNodes()){
    const ids=owners.get(node.getMesh())
    if(!ids||ids.size>=8)continue
    let owner=node
    while(owner&&!owner.getExtras().partscopeId)owner=owner.getParentNode()
    const id=owner?.getExtras().partscopeId||node.getName()
    if(id)ids.add(id)
   }
   report.zeroArea=[...faults].map(([prim,{mesh,firstFace,count}])=>({
    mesh:meshes.indexOf(mesh),primitive:mesh.listPrimitives().indexOf(prim),
    firstFace,count,owners:[...owners.get(mesh)]
   }))
  }
  throw Error('Invalid assembly surfaces: '+JSON.stringify(report))
 }
 return r
}
