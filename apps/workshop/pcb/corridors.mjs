// Reject a cap that bridges a connector, even when it doesn't intersect the connector body.
// Check every triangle intersecting the 3D insertion corridor, including non-volume decals.
import {readHeader} from '../engine/glb.mjs'
function cut(points,i,k,sgn){
 const pts=[]
 for(let j=0;j<points.length;j++){
  const a=points[j],b=points[(j+1)%points.length],d=(a[i]-k)*sgn,e=(b[i]-k)*sgn
  if(d>=0)pts.push(a)
  if(d*e<0)pts.push(a.map((v,l)=>v+(b[l]-v)*d/(d-e)))
 }
 return pts
}
function blocked(tri,{min,max,x,y,r}){
 for(let i=0;i<3;i++){
  tri=cut(cut(tri,i,min[i],1),i,max[i],-1)
  if(!tri.length)return false
 }
 if(!r)return true
 // Clip passed axes first. Test the closest point of the projected triangle against a circle.
 let neg=false,pos=false
 for(let j=0;j<tri.length;j++){
  const a=tri[j],b=tri[(j+1)%tri.length]
  const dx=b[0]-a[0],dy=b[1]-a[1],u=x-a[0],v=y-a[1]
  const f=Math.min(1,Math.max(0,(u*dx+v*dy)/(dx*dx+dy*dy||1)))
  if((u-f*dx)**2+(v-f*dy)**2<=r*r)return true
  neg||=dx*v-dy*u<-1e-8
  pos||=dx*v-dy*u>1e-8
 }
 return tri.length>=3&&pos!==neg
}
export function checkCorridors(bytes,{access,dimensions,removed,minimumNodes,configuration}){
 const {ww,hh,L,T,zShift}=dimensions
 const {desc:g,bin}=readHeader(bytes)
 function read(n){
  const a=g.accessors[n],v=g.bufferViews[a.bufferView],type=({5123:Uint16Array,5125:Uint32Array,5126:Float32Array})[a.componentType]
  return new type(bytes.buffer,bytes.byteOffset+bin+(v.byteOffset||0)+(a.byteOffset||0),a.count*(a.type==='VEC3'?3:1))
 }
 const report=access.map(r=>({...r,hits:{},removedForInstall:{}}))
 let n=0
 for(const node of g.nodes){
  if(node.mesh===undefined)continue
  n++
  const id=node.extras?.partscopeId||node.name
  const [x,y,z]=node.translation
  const point=([x1,y1,z1])=>[(x+x1)*1e3+ww/2-L,hh/2-T-(y+y1)*1e3,(z+z1)*1e3-zShift]
  for(const prim of g.meshes[node.mesh].primitives){
   const key=prim.attributes.POSITION,a=g.accessors[key]
   const lo=point(a.min),hi=point(a.max)
   const list=report.filter(({min,max,id:key})=>key!==id&&max.every((u,i)=>Math.min(lo[i],hi[i])<=u&&Math.max(lo[i],hi[i])>=min[i]))
   if(!list.length)continue
   const p=read(key),idx=read(prim.indices)
   const get=i=>point(p.subarray(i*3,i*3+3))
   for(let t=0;t<idx.length;t+=3){
    const tri=[get(idx[t]),get(idx[t+1]),get(idx[t+2])]
    for(const r of list)if(blocked(tri,r)){
     const lid=removed(r,id,tri)
     const hit=lid?r.removedForInstall:r.hits
     hit[id]=(hit[id]||0)+1
    }
   }
  }
 }
 if(n<minimumNodes||!report.every(row=>row.r||g.nodes.some(q=>(q.extras?.partscopeId||q.name)===(row.connector||row.id))))throw Error('Missing mesh or connector')
 return {pass:report.every(r=>Object.keys(r.hits).length===0),parts:n,unit:'mm',configuration,report}
}
