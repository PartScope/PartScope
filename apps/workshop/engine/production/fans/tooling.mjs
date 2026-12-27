import {Shape,Path,ExtrudeGeometry,BufferGeometry,Float32BufferAttribute,Color} from 'three'
import {toCreasedNormals,mergeVertices} from 'three/addons/utils/BufferGeometryUtils.js'
import {solids} from '../solids.mjs'
import {need} from '../../util.mjs'

export const pi=Math.PI,rad=pi/180,TAU=2*pi
export function xy(a,r){return [Math.cos(a)*r,Math.sin(a)*r]}
export const turn=([x,y],a)=>[x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a)]
export const circlePath=(x,y,r)=>new Path().absarc(x,y,r,0,TAU,true)
export function fillet(points,def=.15,cls=Shape){
 const shape=new cls(),n=points.length
 let first=true
 for(let i=0;i<n;i++){
  const [x,y,r=def]=points[i]
  const edge=([u,v])=>{
   const t=Math.min(.492,r/Math.hypot(u-x,v-y))
   return [x+(u-x)*t,y+(v-y)*t]
  }
  const start=edge(points[(i+n-1)%n]),end=edge(points[(i+1)%n])
  if(first)shape.moveTo(...start);else shape.lineTo(...start)
  first=false
  if(r>0)shape.quadraticCurveTo(x,y,...end)
 }
 shape.closePath()
 return shape
}
export const paint=(hex,rough,metal=0)=>[new Color(hex).toArray(),metal,rough]
export function indexed(p,indices,smooth){
 const g=new BufferGeometry().setAttribute('position',new Float32BufferAttribute(p,3)).setIndex(indices)
 if(smooth){g.computeVertexNormals();return g}
 const h=toCreasedNormals(g,.73)
 g.dispose()
 return h
}
// Repeated profiles in the mould remain a single material batch in the GLB.
export function dieTool(styles){
 const {add,write}=solids()
 const push=(id,g)=>{
  need(styles[id],'风扇工艺缺少材质 '+id)
  const m=g.index?g:mergeVertices(g,.000001)
  if(g!==m)g.dispose()
  // ExtrudeGeometry may emit zero-area triangles at exact tangent points.
  add(id,m,styles[id],([a,b,c],v)=>{
   if(a===b||a===c||b===c)return false
   const x=v[b*3]-v[a*3],y=v[b*3+1]-v[a*3+1],z=v[b*3+2]-v[a*3+2]
   const u=v[c*3]-v[a*3],w=v[c*3+1]-v[a*3+1],d=v[c*3+2]-v[a*3+2]
   return (y*d-z*w)**2+(z*u-x*d)**2+(x*w-y*u)**2>1e-15
  })
 }
 function stamp(id,shape,z,depth,bevel=.08,angle=0,repeat=1,segments=12,transform=null){
  const g=new ExtrudeGeometry(shape,{depth:depth-bevel*2,bevelEnabled:bevel>0,bevelSegments:3,
   bevelSize:bevel,bevelThickness:bevel,steps:1,curveSegments:segments}).translate(0,0,z-depth/2+bevel)
  const h=toCreasedNormals(g,.84)
  for(let i=0;i<repeat;i++){
   const copy=h.clone().rotateZ(angle+TAU*i/repeat)
   if(transform)transform(copy)
   push(id,copy)
  }
  g.dispose();h.dispose()
 }
 // Cross-section winds counter-clockwise in (r,z). A pole is a single
 // vertex, avoiding the degenerate ring often left by LatheGeometry.
 function revolve(id,section,n=144){
  const p=[],q=[],rows=[]
  for(const [r,z] of section){
   const a=[]
   for(let i=0;i<(r===0?1:n);i++){
    a.push(p.length/3);p.push(...xy(i*TAU/n,r),z)
   }
   rows.push(a)
  }
  for(let j=0;j<rows.length;j++){
   const a=rows[j],b=rows[(j+1)%rows.length]
   for(let i=0;i<n;i++){
    const f=(row,k)=>row[k%row.length]
    if(a.length>1)q.push(f(a,i),f(a,i+1),f(b,i))
    if(b.length>1)q.push(f(a,i+1),f(b,i+1),f(b,i))
   }
  }
  push(id,indexed(p,q,false))
 }
 return {push,stamp,revolve,write}
}
